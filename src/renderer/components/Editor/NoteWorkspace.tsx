import React, { useEffect, useMemo, useRef, useState } from 'react';
import { NOTE_FONT_PROPERTY, resolveFont, type FontOption } from '../../../shared/fonts';
import { extractFrontmatter } from '../../../shared/parser/markdownParser';
import { setFrontmatter } from '../../../shared/parser/frontmatterEdit';
import { AlertTriangle } from 'lucide-react';
import type {
  EditorViewMode,
  ParsedNote,
  TextSelectionLock,
  ThemeMode,
  UserProfile,
  VaultEntry,
} from '../../../shared/types';
import { getPosixDirname } from '../../../shared/constants';
import type { SheetBook } from '../../../shared/sheet/model';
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
import { DictationBar } from '../../dictation/DictationBar';
import { useDictation } from '../../dictation/useDictation';
import { useSpeechModels } from '../../dictation/useSpeechModels';
import { findSpeechModel } from '../../../shared/speechModels';
import { NoteToolbar } from './NoteToolbar';
import { NoteDetailsForm } from './NoteDetailsForm';
import { ReadingView } from './ReadingView';

interface NoteWorkspaceProps {
  /** Save pasted/dropped images for this note; resolves to their vault paths. */
  onAddImages?: (notePath: string, files: File[]) => Promise<string[]>;
  onAddSheet?: (notePath: string, source: SheetBook | File) => Promise<string | null>;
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
  openRecorder?: boolean;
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
  onExport?: (path: string) => void;
  onRecorderOpened?: () => void;
  /** Settings → Notes. */
  onOpenNoteSettings: () => void;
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
  onAddSheet,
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
  openRecorder,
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
  onExport,
  onRecorderOpened,
  onOpenNoteSettings,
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

  useEffect(() => {
    setTitleDraft(titleFromPath);
  }, [titleFromPath, notePath]);

  // Dictation (0.15). The recorder opens with a Record button; only pressing it (or Dictate) records.
  const dictation = useDictation({
    onInterim: (text) => editorHandleRef.current?.setDictationPreview(text || null),
    onFinal: (text, pause) => editorHandleRef.current?.insertDictation(text, pause),
    onStopped: () => {
      editorHandleRef.current?.insertDictation('', Infinity);
      editorHandleRef.current?.setDictationPreview(null);
    },
  });
  const { active: speechModel } = useSpeechModels();
  const [recorderOpen, setRecorderOpen] = useState(false);
  const dictating = dictation.state === 'recording' || dictation.state === 'starting';

  const startDictation = () => {
    setRecorderOpen(true);
    if (viewMode === 'reading' || viewMode === 'book') onViewModeChange('live');
    editorHandleRef.current?.prepareDictation();
    void dictation.start();
  };
  const toggleDictation = () => {
    if (dictating) void dictation.stop();
    else startDictation();
  };

  // Another note in this tab: what is still being said doesn't belong there.
  useEffect(
    () => () => {
      dictation.cancel();
      setRecorderOpen(false);
    },
    [notePath]
  );

  useEffect(() => {
    if (!openRecorder) return;
    onRecorderOpened?.();
    setRecorderOpen(true);
  }, [openRecorder]);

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
      if (next === content) return;
      if (editorHandleRef.current) editorHandleRef.current.editText(() => next);
      else onChangeContent(next);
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
      <NoteToolbar
        editor={editorHandleRef}
        viewMode={viewMode}
        onViewModeChange={onViewModeChange}
        readOnly={readOnly}
        noteFont={noteFont}
        defaultFont={defaultFont}
        onNoteFont={changeNoteFont}
        onEditStyles={onOpenNoteSettings}
        dictating={dictating}
        onToggleDictation={toggleDictation}
        canAddImages={Boolean(onAddImages)}
        onAddMilestone={chronologyIndex ? () => setMilestoneRequest({}) : undefined}
        asOf={
          chronologyIndex && content.includes('@@')
            ? {
                year: asOfYear,
                onChange: setAsOfYear,
                onToggle: () => setAsOfYear((v) => (v === '' ? String(lastMilestoneYear ?? 0) : '')),
              }
            : null
        }
        zoom={editorZoom}
        onZoom={adjustZoom}
        onResetZoom={() => onZoomChange(1)}
        isStarred={isStarred}
        onToggleStar={() => onToggleStar(notePath)}
        onOpenHistory={() => onOpenHistory?.(notePath)}
        onExport={() => onExport?.(notePath)}
        onOpenLocalGraph={() => onOpenLocalGraph(notePath)}
      />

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

      {/* Tags, places, dates and other properties as a form (0.14); source mode shows them as text */}
      {viewMode !== 'source' && (
        <NoteDetailsForm
          key={notePath}
          notePath={notePath}
          content={content}
          allTags={allTags}
          chronologyIndex={chronologyIndex}
          readOnly={readOnly || viewMode !== 'live'}
          onEdit={(change) => editorHandleRef.current?.editText(change)}
          onEditAsText={() => onViewModeChange('source')}
        />
      )}

      {/* Main Editor, Reading View, or Dual Page Book Mode */}
      <div className="note-body">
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
          notePath={notePath}
          content={content}
          entries={entries}
          notes={notes}
          editorZoom={editorZoom}
          onZoomDelta={adjustZoom}
          onNavigateLink={onNavigateLink}
        />
      ) : (
        <MarkdownEditor
          onAddSheet={onAddSheet ? (source) => onAddSheet(notePath, source) : undefined}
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
      {(recorderOpen || dictation.state !== 'idle') && !readOnly && (
        <DictationBar
          state={dictation.state}
          error={dictation.error}
          level={dictation.level}
          seconds={dictation.seconds}
          modelName={findSpeechModel(speechModel).name}
          onStart={startDictation}
          onStop={() => void dictation.stop()}
          onClose={() => {
            dictation.clearError();
            setRecorderOpen(false);
          }}
          onOpenSettings={onOpenNoteSettings}
        />
      )}
      </div>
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

      <div className="note-foot">
        {folder && <span>{folder.split('/').join(' / ')} /</span>}
        <input
          className="note-name"
          aria-label="Note name"
          title="Rename this note"
          size={Math.max(4, titleDraft.length)}
          readOnly={readOnly}
          value={titleDraft}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
            else if (e.key === 'Escape') {
              setTitleDraft(titleFromPath);
              const input = e.currentTarget;
              requestAnimationFrame(() => input.blur());
            }
          }}
        />
        <span className="count">
          {(parsedNote?.wordCount ?? 0).toLocaleString()} words
          {editorZoom !== 1 && `, text at ${Math.round(editorZoom * 100)}%`}
        </span>
      </div>
    </div>
  );
};
