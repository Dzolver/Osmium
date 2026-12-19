import { emitTagClick } from '../../tags/tagEvents';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FontPicker } from '../Common/FontPicker';
import { NOTE_FONT_PROPERTY, resolveFont, type FontOption } from '../../../shared/fonts';
import { extractFrontmatter } from '../../../shared/parser/markdownParser';
import { setFrontmatter } from '../../../shared/parser/frontmatterEdit';
import {
  AlertTriangle,
  BookOpen,
  BookOpenCheck,
  CheckSquare,
  Code2,
  Columns2,
  Columns3,
  Eye,
  GitFork,
  History,
  List,
  Mic,
  MicOff,
  Palette,
  SeparatorHorizontal,
  Star,
  Table,
  Tag,
  Underline,
  ZoomIn,
  ZoomOut,
  ImagePlus,
  Flag,
  CalendarClock,
} from 'lucide-react';
import type {
  EditorViewMode,
  ParsedNote,
  TextSelectionLock,
  ThemeMode,
  UserProfile,
  VaultEntry,
} from '../../../shared/types';
import { getPosixDirname, GRAPH_MUTED_SWATCHES } from '../../../shared/constants';
import { BookReadingView } from './BookReadingView';
import { MilestoneDialog } from '../Chronology/MilestoneDialog';
import {
  analyzeMilestones,
  dateEnd,
  ordinalToDate,
  resolveWhen,
  type ChronologyIndex,
} from '../../../shared/chronology/chronology';
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor';
import { ReadingView } from './ReadingView';

interface NoteWorkspaceProps {
  /** Save pasted/dropped images for this note; resolves to their vault paths. */
  onAddImages?: (notePath: string, files: File[]) => Promise<string[]>;
  notePath: string;
  content: string;
  parsedNote?: ParsedNote;
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  allTags: Array<{ tag: string; count: number }>;
  viewMode: EditorViewMode;
  themeMode: ThemeMode;
  editorZoom: number;
  isStarred: boolean;
  scrollToLine: number | null;
  autoStartDictation?: boolean;
  syncActive?: boolean;
  /** View-only collaborator: the note can't be edited. */
  readOnly?: boolean;
  /** Chronology (0.12): milestone cards, the milestone picker and "As of". */
  chronologyIndex?: ChronologyIndex | null;
  localProfile?: UserProfile | null;
  isMasterOfVault?: boolean;
  activeLocks?: TextSelectionLock[];
  onLockSelection?: (from: number, to: number) => void;
  onUnlockSelection?: (lockId: string) => void;
  onLockedEditBlocked?: (lock: TextSelectionLock) => void;
  onSyncError?: (message: string) => void;
  onOpenHistory?: (path: string) => void;
  onDictationStarted?: () => void;
  onViewModeChange: (mode: EditorViewMode) => void;
  onZoomChange: (nextZoom: number) => void;
  onToggleStar: (path: string) => void;
  onRenameTitle: (oldPath: string, newTitle: string) => void;
  onChangeContent: (next: string) => void;
  onNavigateLink: (target: string, heading?: string) => void;
  onOpenLocalGraph: (path: string) => void;
  /** Default editor font (Settings → General), shown as the "Default" option. */
  defaultFont?: FontOption;
}

export const NoteWorkspace: React.FC<NoteWorkspaceProps> = ({
  onAddImages,
  notePath,
  content,
  parsedNote,
  entries,
  notes,
  allTags,
  viewMode,
  themeMode,
  editorZoom,
  isStarred,
  scrollToLine,
  autoStartDictation,
  syncActive = false,
  readOnly = false,
  chronologyIndex = null,
  localProfile = null,
  isMasterOfVault = false,
  activeLocks = [],
  onLockSelection,
  onUnlockSelection,
  onLockedEditBlocked,
  onSyncError,
  onOpenHistory,
  onDictationStarted,
  onViewModeChange,
  onZoomChange,
  onToggleStar,
  onRenameTitle,
  onChangeContent,
  onNavigateLink,
  onOpenLocalGraph,
  defaultFont,
}) => {
  const titleFromPath =
    parsedNote?.title ?? notePath.split('/').pop()?.replace(/\.md$/i, '') ?? '';
  const [titleDraft, setTitleDraft] = useState(titleFromPath);
  const [showProperties, setShowProperties] = useState(true);
  const [showColorMenu, setShowColorMenu] = useState(false);
  const [showTableMenu, setShowTableMenu] = useState(false);

  const [dictating, setDictating] = useState(false);
  const [dictationInterim, setDictationInterim] = useState('');
  const [dictationStatus, setDictationStatus] = useState('');

  const editorHandleRef = useRef<MarkdownEditorHandle | null>(null);
  const [milestoneRequest, setMilestoneRequest] = useState<{ replaceLineFrom?: number } | null>(null);
  const [asOfYear, setAsOfYear] = useState('');
  const asOf = useMemo(() => {
    if (!chronologyIndex || asOfYear === '') return null;
    const y = Number(asOfYear);
    return Number.isFinite(y) ? dateEnd({ year: y }, chronologyIndex.calendar) : null;
  }, [asOfYear, chronologyIndex]);
  const lastMilestoneYear = useMemo(() => {
    if (!chronologyIndex || !content.includes('@@')) return null;
    const ms = analyzeMilestones(content, chronologyIndex.calendar, chronologyIndex.eras);
    const dated = ms.filter((m) => m.at !== null);
    return dated.length ? ordinalToDate(dated.at(-1)!.at!, chronologyIndex.calendar).year : null;
  }, [content, chronologyIndex]);
  useEffect(() => setAsOfYear(''), [notePath]);

  // The command palette's "Add milestone" opens the dialog in this note.
  useEffect(() => {
    const onAdd = (e: Event) => {
      if ((e as CustomEvent<{ path: string }>).detail?.path === notePath) setMilestoneRequest({});
    };
    window.addEventListener('osmium:add-milestone', onAdd);
    return () => window.removeEventListener('osmium:add-milestone', onAdd);
  }, [notePath]);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const dictatingRef = useRef(false);
  dictatingRef.current = dictating;
  const audioCleanupRef = useRef<(() => Promise<void>) | null>(null);
  const transcribeQueueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    setTitleDraft(titleFromPath);
  }, [titleFromPath, notePath]);

  // Listen for local offline neural speech engine status updates
  useEffect(() => {
    return window.osmium.onDictationEvent((ev) => {
      if (ev.type === 'interim') {
        setDictationInterim(ev.text ?? '');
      } else if (ev.type === 'status') {
        if (ev.message) setDictationStatus(ev.message);
      } else if (ev.type === 'error') {
        setDictating(false);
        setDictationStatus(ev.message ?? 'Offline dictation error');
      }
    });
  }, []);

  const stopDictation = async () => {
    setDictating(false);
    setDictationInterim('');
    if (audioCleanupRef.current) {
      const fn = audioCleanupRef.current;
      audioCleanupRef.current = null;
      await fn();
    }
    await window.osmium.stopDictation();
  };

  const startDictation = async () => {
    if (viewMode === 'reading' || viewMode === 'book') {
      onViewModeChange('live');
    }
    setDictationStatus('Loading offline neural speech model...');

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      setDictating(false);
      setDictationStatus(
        err instanceof Error
          ? `Microphone access failed: ${err.message}`
          : 'No microphone detected.'
      );
      return;
    }

    const res = await window.osmium.startDictation();
    if (!res.ok) {
      stream.getTracks().forEach((t) => t.stop());
      setDictating(false);
      setDictationStatus(res.message || 'Offline neural speech model failed to initialize.');
      return;
    }

    const audioCtx = new AudioContext();
    const source = audioCtx.createMediaStreamSource(stream);
    const processor = audioCtx.createScriptProcessor(2048, 1, 1);
    const silentGain = audioCtx.createGain();
    silentGain.gain.value = 0;

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(audioCtx.destination);

    const TARGET_RATE = 16000;
    const preRoll: Float32Array[] = [];
    let speechChunks: Float32Array[] = [];
    let isSpeaking = false;
    let silenceSamples = 0;
    let speechSamples = 0;

    const downsample16k = (input: Float32Array, inRate: number): Float32Array => {
      if (inRate === TARGET_RATE) return new Float32Array(input);
      const ratio = inRate / TARGET_RATE;
      const outLen = Math.max(1, Math.round(input.length / ratio));
      const out = new Float32Array(outLen);
      for (let i = 0; i < outLen; i++) {
        const start = Math.floor(i * ratio);
        const end = Math.min(input.length, Math.floor((i + 1) * ratio));
        let sum = 0;
        let count = 0;
        for (let k = start; k < end; k++) {
          sum += input[k];
          count++;
        }
        out[i] = count > 0 ? sum / count : input[Math.min(input.length - 1, start)];
      }
      return out;
    };

    const enqueueTranscription = (chunks: Float32Array[]) => {
      const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
      if (totalLen < 2400) return; // < 150ms ignore noise clicks
      const merged = new Float32Array(totalLen);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }

      transcribeQueueRef.current = transcribeQueueRef.current.then(async () => {
        setDictationInterim('Transcribing...');
        try {
          const text = await window.osmium.transcribeAudio(Array.from(merged));
          setDictationInterim('');
          if (text && text.trim()) {
            editorHandleRef.current?.insertTextAtCursor(text.trim());
          }
        } catch {
          setDictationInterim('');
        }
      });
    };

    processor.onaudioprocess = (e) => {
      if (!dictatingRef.current) return;
      const raw = e.inputBuffer.getChannelData(0);
      const pcm = downsample16k(raw, audioCtx.sampleRate);

      let sumSq = 0;
      for (let i = 0; i < pcm.length; i++) {
        sumSq += pcm[i] * pcm[i];
      }
      const rms = Math.sqrt(sumSq / pcm.length);

      if (!isSpeaking) {
        preRoll.push(pcm);
        if (preRoll.length > 3) preRoll.shift();

        if (rms > 0.012) {
          isSpeaking = true;
          silenceSamples = 0;
          speechChunks = [...preRoll];
          speechSamples = speechChunks.reduce((a, c) => a + c.length, 0);
          setDictationInterim('Hearing voice...');
        }
      } else {
        speechChunks.push(pcm);
        speechSamples += pcm.length;

        if (rms < 0.009) {
          silenceSamples += pcm.length;
        } else {
          silenceSamples = 0;
        }

        // Flush on ~420ms pause (6720 samples) or ~5.5s continuous speech (88000 samples)
        if (silenceSamples >= 6720 || speechSamples >= 88000) {
          const toSend = speechChunks;
          speechChunks = [];
          speechSamples = 0;
          silenceSamples = 0;
          isSpeaking = false;
          enqueueTranscription(toSend);
        }
      }
    };

    audioCleanupRef.current = async () => {
      if (speechChunks.length > 0 && speechSamples >= 2400) {
        const remaining = speechChunks;
        speechChunks = [];
        enqueueTranscription(remaining);
      }
      processor.disconnect();
      source.disconnect();
      silentGain.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      await audioCtx.close().catch(() => {});
      await transcribeQueueRef.current;
    };

    setDictating(true);
    setDictationStatus('Listening offline (Local Neural AI)... Speak naturally.');
  };

  const toggleDictation = () => {
    if (dictating) {
      void stopDictation();
    } else {
      void startDictation();
    }
  };

  useEffect(() => {
    if (autoStartDictation) {
      onDictationStarted?.();
      void startDictation();
    }
  }, [autoStartDictation]);

  useEffect(() => {
    return () => {
      if (dictatingRef.current) {
        void stopDictation();
      }
    };
  }, [notePath]);

  const commitTitle = () => {
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== titleFromPath) {
      onRenameTitle(notePath, trimmed);
    } else {
      setTitleDraft(titleFromPath);
    }
  };

  const adjustZoom = (delta: number) => {
    const next = Math.round(Math.min(2.2, Math.max(0.6, editorZoom + delta)) * 100) / 100;
    onZoomChange(next);
  };

  const folder = getPosixDirname(notePath);
  const fmEntries = Object.entries(parsedNote?.frontmatter ?? {}).filter(
    ([k]) => k.toLowerCase() !== 'tags' && k.toLowerCase() !== 'tag'
  );

  // Per-note font: the note's `font` property (falls back to the default editor font).
  const noteFont = useMemo(() => {
    try {
      return resolveFont(extractFrontmatter(content).frontmatter[NOTE_FONT_PROPERTY]);
    } catch {
      return null;
    }
  }, [content]);

  const changeNoteFont = (font: FontOption | null) => {
    try {
      const next = font
        ? setFrontmatter(content, { [NOTE_FONT_PROPERTY]: font.family })
        : setFrontmatter(content, {}, [NOTE_FONT_PROPERTY]);
      if (next !== content) onChangeContent(next);
    } catch {
      // Invalid YAML frontmatter: leave the note untouched.
    }
  };

  return (
    <div
      style={
        {
          display: 'flex',
          flexDirection: 'column',
          flex: 1,
          minHeight: 0,
          ...(noteFont ? { '--note-font': noteFont.stack } : {}),
        } as React.CSSProperties
      }
    >
      {/* Note Header Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 18px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-editor)',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ minWidth: 160, flex: 1 }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 2 }}>
            {folder ? `${folder} / ` : 'Vault Root / '}
            <span style={{ color: 'var(--text-secondary)' }}>{titleFromPath}.md</span>
          </div>
          <input
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                (e.target as HTMLInputElement).blur();
              } else if (e.key === 'Escape') {
                setTitleDraft(titleFromPath);
                (e.target as HTMLInputElement).blur();
              }
            }}
            style={{
              width: '100%',
              background: 'transparent',
              border: 'none',
              outline: 'none',
              fontSize: 18,
              fontWeight: 600,
              color: 'var(--text-primary)',
              padding: 0,
            }}
          />
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            position: 'relative',
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
            minWidth: 0,
            maxWidth: '100%',
          }}
        >
          {/* Authoring Tools: Bullets, Underline, Color, Tables, Columns, Page Break */}
          {viewMode !== 'reading' && viewMode !== 'book' && (
            <div
              style={{
                display: 'flex',
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                padding: 2,
                gap: 2,
                marginRight: 4,
                position: 'relative',
              }}
            >
              <button
                className="icon-btn"
                title="Toggle Bullet List (- )"
                onClick={() => editorHandleRef.current?.toggleBulletList()}
              >
                <List size={14} />
              </button>
              <button
                className="icon-btn"
                title="Toggle Checklist (- [ ])"
                onClick={() => editorHandleRef.current?.toggleTaskList()}
              >
                <CheckSquare size={14} />
              </button>
              <button
                className="icon-btn"
                title="Underline Selection"
                onClick={() => editorHandleRef.current?.toggleUnderline()}
              >
                <Underline size={14} />
              </button>

              {/* Text Color Picker Popover */}
              <div style={{ position: 'relative' }}>
                <button
                  className={`icon-btn ${showColorMenu ? 'active' : ''}`}
                  title="Colored Text"
                  onClick={() => {
                    setShowColorMenu((v) => !v);
                    setShowTableMenu(false);
                  }}
                >
                  <Palette size={14} />
                </button>
                {showColorMenu && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 'calc(100% + 6px)',
                      left: 0,
                      zIndex: 1100,
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-strong)',
                      borderRadius: 'var(--radius-md)',
                      padding: 8,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      boxShadow: '0 10px 28px rgba(10, 12, 16, 0.5)',
                    }}
                  >
                    {GRAPH_MUTED_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        onClick={() => {
                          editorHandleRef.current?.applyTextColor(hex);
                          setShowColorMenu(false);
                        }}
                        style={{
                          width: 18,
                          height: 18,
                          borderRadius: '50%',
                          background: hex,
                          border: '1px solid rgba(0,0,0,0.3)',
                        }}
                      />
                    ))}
                    <input
                      type="color"
                      title="Custom color"
                      onChange={(e) => {
                        editorHandleRef.current?.applyTextColor(e.target.value);
                        setShowColorMenu(false);
                      }}
                      style={{
                        width: 22,
                        height: 22,
                        padding: 0,
                        border: 'none',
                        background: 'transparent',
                        cursor: 'pointer',
                      }}
                    />
                  </div>
                )}
              </div>

              {/* Insert Table Picker Popover */}
              <div style={{ position: 'relative' }}>
                <button
                  className={`icon-btn ${showTableMenu ? 'active' : ''}`}
                  title="Insert Draggable Table"
                  onClick={() => {
                    setShowTableMenu((v) => !v);
                    setShowColorMenu(false);
                  }}
                >
                  <Table size={14} />
                </button>
                {showTableMenu && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 'calc(100% + 6px)',
                      right: 0,
                      zIndex: 1100,
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-strong)',
                      borderRadius: 'var(--radius-md)',
                      padding: 8,
                      width: 170,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      boxShadow: '0 10px 28px rgba(10, 12, 16, 0.5)',
                    }}
                  >
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', padding: '0 4px' }}>
                      Insert Table
                    </div>
                    {[
                      [2, 2],
                      [3, 3],
                      [4, 3],
                      [4, 4],
                    ].map(([r, c]) => (
                      <button
                        key={`${r}x${c}`}
                        className="context-menu-item"
                        onClick={() => {
                          editorHandleRef.current?.insertTable(r, c);
                          setShowTableMenu(false);
                        }}
                      >
                        {r} Rows × {c} Columns
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                className="icon-btn"
                title="Insert 2 Vertical Columns"
                onClick={() => editorHandleRef.current?.insertColumns(2)}
              >
                <Columns2 size={14} />
              </button>
              <button
                className="icon-btn"
                title="Insert 3 Vertical Columns"
                onClick={() => editorHandleRef.current?.insertColumns(3)}
              >
                <Columns3 size={14} />
              </button>
              <button
                className="icon-btn"
                title="Insert Page Break (---pagebreak---)"
                onClick={() => editorHandleRef.current?.insertPageBreak()}
              >
                <SeparatorHorizontal size={14} />
              </button>
            </div>
          )}

          {/* Insert image(s) from a file picker */}
          {onAddImages && viewMode !== 'reading' && viewMode !== 'book' && (
            <>
              <button
                className="low-btn"
                style={{ padding: '4px 8px', fontSize: 12 }}
                title="Insert image (or paste / drop one into the note). Right-click an image for layout and size."
                onClick={() => imageInputRef.current?.click()}
              >
                <ImagePlus size={13} color="var(--accent-sage)" />
                <span>Image</span>
              </button>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  if (files.length) editorHandleRef.current?.addImages(files);
                }}
              />
            </>
          )}

          {/* Milestones (0.12) */}
          {chronologyIndex && viewMode !== 'reading' && viewMode !== 'book' && (
            <>
              <button
                className="low-btn"
                style={{ padding: '4px 8px', fontSize: 12 }}
                title="Add a dated milestone (or type @@ at the start of a line)"
                disabled={readOnly}
                onClick={() => setMilestoneRequest({})}
              >
                <Flag size={13} color="var(--accent-teal)" />
                <span>Milestone</span>
              </button>
              {content.includes('@@') && (
                <span className="as-of-control" title="Fold milestones after a year, to read the note as it stood then">
                  <button
                    className={`icon-btn ${asOfYear !== '' ? 'active' : ''}`}
                    aria-label="As of a year"
                    aria-pressed={asOfYear !== ''}
                    title="As of: fold milestones after a year, to read the note as it stood then"
                    onClick={() => setAsOfYear((v) => (v === '' ? String(lastMilestoneYear ?? 0) : ''))}
                  >
                    <CalendarClock size={14} />
                  </button>
                  {asOfYear !== '' && (
                    <input
                      className="low-input"
                      aria-label="As of year"
                      inputMode="numeric"
                      style={{ width: 70, fontSize: 12, padding: '2px 6px' }}
                      value={asOfYear}
                      onChange={(e) => setAsOfYear(e.target.value.replace(/[^0-9]/g, ''))}
                    />
                  )}
                </span>
              )}
            </>
          )}

          {/* Voice Dictation Toggle */}
          <button
            className={`low-btn ${dictating ? 'danger' : ''}`}
            style={{ padding: '4px 8px', fontSize: 12 }}
            title="Voice Dictation Mode (Ctrl+Shift+D)"
            onClick={toggleDictation}
          >
            {dictating ? <MicOff size={13} /> : <Mic size={13} color="var(--accent-teal)" />}
            <span>{dictating ? 'Stop' : 'Dictate'}</span>
          </button>

          {/* Per-note font */}
          <FontPicker
            compact
            value={noteFont}
            defaultLabel={`Default (${defaultFont?.family ?? 'Inter'})`}
            title="Font for this note (saved in its properties)"
            onChange={changeNoteFont}
          />

          {/* Editor Zoom Controls */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-sm)',
              padding: 2,
              gap: 2,
              marginRight: 4,
            }}
          >
            <button
              className="icon-btn"
              title="Zoom Out (Ctrl+-)"
              onClick={() => adjustZoom(-0.1)}
            >
              <ZoomOut size={13} />
            </button>
            <button
              onClick={() => onZoomChange(1)}
              title="Reset Zoom (Ctrl+0)"
              style={{
                fontSize: 11,
                color: 'var(--text-secondary)',
                padding: '0 5px',
                minWidth: 40,
              }}
            >
              {Math.round(editorZoom * 100)}%
            </button>
            <button
              className="icon-btn"
              title="Zoom In (Ctrl+=)"
              onClick={() => adjustZoom(0.1)}
            >
              <ZoomIn size={13} />
            </button>
          </div>

          <button
            className="icon-btn"
            title={isStarred ? 'Remove Star' : 'Star Note'}
            onClick={() => onToggleStar(notePath)}
          >
            <Star
              size={15}
              color={isStarred ? 'var(--accent-amber)' : 'var(--text-secondary)'}
              fill={isStarred ? 'var(--accent-amber)' : 'none'}
            />
          </button>

          <button
            className="icon-btn"
            title="Edit / Version History"
            onClick={() => onOpenHistory?.(notePath)}
          >
            <History size={15} />
          </button>

          <button
            className="icon-btn"
            title="Open Local Graph"
            onClick={() => onOpenLocalGraph(notePath)}
          >
            <GitFork size={15} />
          </button>

          <div
            style={{
              display: 'flex',
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-sm)',
              padding: 2,
              gap: 2,
            }}
          >
            <button
              className={`icon-btn ${viewMode === 'live' ? 'active' : ''}`}
              title="Live Preview"
              onClick={() => onViewModeChange('live')}
            >
              <Eye size={14} />
            </button>
            <button
              className={`icon-btn ${viewMode === 'source' ? 'active' : ''}`}
              title="Source Mode"
              onClick={() => onViewModeChange('source')}
            >
              <Code2 size={14} />
            </button>
            <button
              className={`icon-btn ${viewMode === 'reading' ? 'active' : ''}`}
              title="Reading View"
              onClick={() => onViewModeChange('reading')}
            >
              <BookOpen size={14} />
            </button>
            <button
              className={`icon-btn ${viewMode === 'book' ? 'active' : ''}`}
              title="Dual Page Book Reading Mode"
              onClick={() => onViewModeChange('book')}
            >
              <BookOpenCheck size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* Voice Dictation Live Status Bar */}
      {(dictating || dictationStatus) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '6px 18px',
            background: dictating
              ? 'color-mix(in srgb, var(--accent-teal) 14%, var(--bg-elevated))'
              : 'var(--bg-elevated)',
            borderBottom: '1px solid var(--border-subtle)',
            fontSize: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: dictating ? 'var(--accent-rose)' : 'var(--text-muted)',
                flexShrink: 0,
              }}
            />
            <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
              {dictationStatus || 'Dictation idle'}
            </span>
            {dictationInterim && (
              <span
                style={{
                  color: 'var(--text-secondary)',
                  fontStyle: 'italic',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                &ldquo;{dictationInterim}&rdquo;
              </span>
            )}
          </div>
          {dictating ? (
            <button className="low-btn danger" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => void stopDictation()}>
              Stop Dictation
            </button>
          ) : (
            <button
              style={{ fontSize: 11, color: 'var(--text-muted)' }}
              onClick={() => setDictationStatus('')}
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* YAML Error Banner if malformed */}
      {parsedNote?.frontmatterError && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '6px 18px',
            background: 'color-mix(in srgb, var(--accent-rose) 15%, transparent)',
            borderBottom: '1px solid color-mix(in srgb, var(--accent-rose) 40%, transparent)',
            color: 'var(--accent-rose)',
            fontSize: 12,
          }}
        >
          <AlertTriangle size={14} />
          <span>Malformed YAML frontmatter: {parsedNote.frontmatterError}</span>
        </div>
      )}

      {/* Properties & Tags Strip */}
      {showProperties && ((parsedNote?.tags.length ?? 0) > 0 || fmEntries.length > 0) && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 6,
            padding: '7px 18px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'color-mix(in srgb, var(--bg-elevated) 55%, transparent)',
            fontSize: 12,
          }}
        >
          {fmEntries.map(([key, val]) => (
            <span
              key={key}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '2px 8px',
                borderRadius: 4,
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <span style={{ color: 'var(--accent-blue)', fontWeight: 500 }}>{key}:</span>
              <span style={{ color: 'var(--text-primary)' }}>
                {Array.isArray(val) ? val.join(', ') : String(val)}
              </span>
            </span>
          ))}

          {(parsedNote?.tags ?? []).map((t) => (
            <span
              key={t}
              className="tag-pill"
              title={`#${t}: click to see notes with this tag`}
              onClick={(e) => emitTagClick(t, e.clientX, e.clientY)}
            >
              <Tag size={10} />#{t}
            </span>
          ))}

          <button
            style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text-muted)' }}
            onClick={() => setShowProperties(false)}
          >
            Hide properties
          </button>
        </div>
      )}

      {/* Main Editor, Reading View, or Dual Page Book Mode */}
      {viewMode === 'book' ? (
        <BookReadingView
          notePath={notePath}
          content={content}
          entries={entries}
          notes={notes}
          editorZoom={editorZoom}
          onZoomDelta={adjustZoom}
          onNavigateLink={onNavigateLink}
        />
      ) : viewMode === 'reading' ? (
        <ReadingView
          content={content}
          entries={entries}
          notes={notes}
          editorZoom={editorZoom}
          onZoomDelta={adjustZoom}
          onNavigateLink={onNavigateLink}
        />
      ) : (
        <MarkdownEditor
          onAddImages={onAddImages ? (files) => onAddImages(notePath, files) : undefined}
          notePath={notePath}
          content={content}
          mode={viewMode}
          themeMode={themeMode}
          editorZoom={editorZoom}
          entries={entries}
          notes={notes}
          allTags={allTags}
          scrollToLine={scrollToLine}
          editorHandleRef={editorHandleRef}
          syncActive={syncActive}
          readOnly={readOnly}
          localProfile={localProfile}
          isMasterOfVault={isMasterOfVault}
          activeLocks={activeLocks}
          onLockSelection={onLockSelection}
          onUnlockSelection={onUnlockSelection}
          onLockedEditBlocked={onLockedEditBlocked}
          onSyncError={onSyncError}
          onZoomDelta={adjustZoom}
          onChange={onChangeContent}
          onNavigateLink={onNavigateLink}
          chronologyIndex={chronologyIndex}
          asOf={asOf}
          onRequestMilestone={(lineFrom) => setMilestoneRequest({ replaceLineFrom: lineFrom })}
        />
      )}
      {milestoneRequest && chronologyIndex && (
        <MilestoneDialog
          index={chronologyIndex}
          onClose={() => {
            setMilestoneRequest(null);
          }}
          onInsert={(line, dateText) => {
            const byName = new Map(chronologyIndex.eras.map((e) => [e.name.toLowerCase(), e]));
            const when = resolveWhen(dateText, chronologyIndex.calendar, byName);
            editorHandleRef.current?.insertMilestone(line, when.ok ? when.from : 0, milestoneRequest.replaceLineFrom);
            setMilestoneRequest(null);
          }}
        />
      )}

      {/* Footer Status Bar */}
      <div
        style={{
          height: 24,
          minHeight: 24,
          padding: '0 14px',
          borderTop: '1px solid var(--border-subtle)',
          background: 'var(--bg-primary)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 11.5,
          color: 'var(--text-muted)',
        }}
      >
        <span>
          {parsedNote?.wordCount ?? 0} words · {parsedNote?.charCount ?? content.length} chars
        </span>
        <span>
          Right-click selected text for Fix Grammar / Summarize · Zoom: {Math.round(editorZoom * 100)}%
        </span>
      </div>
    </div>
  );
};
