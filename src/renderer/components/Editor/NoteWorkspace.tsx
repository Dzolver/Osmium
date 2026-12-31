import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NOTE_FONT_PROPERTY, resolveFont, type FontOption } from '../../../shared/fonts';
import { cleanLook, handFont, isLookProperty, LOOK_KEYS, type PageLook } from '../../../shared/paper';
import { usePage } from '../../paper/usePage';
import '../../paper/paper.css';
import { extractFrontmatter } from '../../../shared/parser/markdownParser';
import { setFrontmatter } from '../../../shared/parser/frontmatterEdit';
import { AlertTriangle, FileDown, ListOrdered, Maximize2, NotebookText, Minimize2, Quote, Scissors, SlidersHorizontal } from 'lucide-react';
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
import { DEFAULT_LAYOUT, layoutText, type BookLayout } from '../../../shared/book/paper';
import { bookPageVars, cleanBookPage, DEFAULT_BOOK_PAGE, type BookPage } from '../../../shared/book/page';
import { PageSettings } from '../../book/PageSettings';
import { BookRail } from '../../book/BookRail';
import type { BookActions } from '../../book/useBooks';
import type { Book } from '../../../shared/book/book';
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor';
import { DictationBar } from '../../dictation/DictationBar';
import { useDictation } from '../../dictation/useDictation';
import { useSpeechModels } from '../../dictation/useSpeechModels';
import { findSpeechModel } from '../../../shared/speechModels';
import { NoteToolbar } from './NoteToolbar';
import { NoteDetailsForm } from './NoteDetailsForm';
import { ReadingView } from './ReadingView';

function remembered(key: string, usual: boolean): boolean {
  try {
    return (localStorage.getItem(key) ?? String(usual)) === 'true';
  } catch {
    return usual;
  }
}

interface NoteWorkspaceProps {
  /** The book this note is a chapter of (0.33). */
  book?: Book | null;
  bookActions?: BookActions;
  bookPage?: BookPage;
  onBookPage?: (p: BookPage) => void;
  onShowShelf?: () => void;
  onExportBook?: (b: Book) => void;
  /** Only the page: panels around it are hidden. */
  focused?: boolean;
  onFocused?: (on: boolean) => void;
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
  book = null,
  bookActions,
  bookPage = DEFAULT_BOOK_PAGE,
  onBookPage,
  onShowShelf,
  onExportBook,
  focused = false,
  onFocused,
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

  // "Insert a list that builds itself" opens its form; from a reading view, once the editor is there.
  useEffect(() => {
    const onAdd = (e: Event) => {
      if ((e as CustomEvent<{ path: string }>).detail?.path !== notePath || readOnly) return;
      if (viewMode === 'reading' || viewMode === 'book') onViewModeChange('live');
      setTimeout(() => editorHandleRef.current?.insertList(), viewMode === 'live' || viewMode === 'source' ? 0 : 250);
    };
    window.addEventListener('osmium:add-list', onAdd);
    return () => window.removeEventListener('osmium:add-list', onAdd);
  }, [notePath, viewMode, readOnly]);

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
  // Per-note font, paper and quill: properties of the note (the font falls back to the default editor font).
  const { noteFont, noteLook } = useMemo(() => {
    try {
      const fm = extractFrontmatter(content).frontmatter;
      return { noteFont: resolveFont(fm[NOTE_FONT_PROPERTY]), noteLook: cleanLook(fm) };
    } catch {
      return { noteFont: null, noteLook: {} };
    }
  }, [content]);
  const sheet = usePage(noteLook);
  const changeLook = (look: PageLook) => {
    try {
      const fm = extractFrontmatter(content).frontmatter;
      const next = setFrontmatter(content, Object.fromEntries(Object.entries(look).filter(([, v]) => v)), LOOK_KEYS.filter((k) => !look[k] && isLookProperty(k, fm[k])));
      if (next === content) return;
      if (editorHandleRef.current) editorHandleRef.current.editText(() => next);
      else onChangeContent(next);
    } catch {
      // Invalid YAML frontmatter: leave the note untouched.
    }
  };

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

  const [railOn, setRail] = useState(() => remembered('osmium.book.rail', true));
  // With little room, the list of chapters lies over the page, and only while you want it.
  const [tight, setTight] = useState(false);
  const [railOver, setRailOver] = useState(false);
  const rail = tight ? railOver : railOn;
  const watched = useRef<ResizeObserver | null>(null);
  const watchRoom = useCallback((el: HTMLDivElement | null) => {
    watched.current?.disconnect();
    watched.current = el ? new ResizeObserver(([e]) => setTight(e.contentRect.width < 640)) : null;
    if (el) watched.current!.observe(el);
  }, []);
  useEffect(() => setRailOver(false), [notePath, tight]);
  const [smart, setSmart] = useState(() => remembered('osmium.book.smart', true));
  const [details, setDetails] = useState(false);
  const [pageOpen, setPageOpen] = useState(false);
  const [pages, setPages] = useState(0);
  // Shown at once, written into the book's note when the slider stops.
  const [draft, setDraft] = useState<BookLayout | null>(null);
  const layout = draft ?? book?.layout ?? DEFAULT_LAYOUT;
  const writeLayout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setLayout = (l: BookLayout) => {
    setDraft(l);
    if (writeLayout.current) clearTimeout(writeLayout.current);
    writeLayout.current = setTimeout(() => book && void bookActions?.setLayout(book, l), 500);
  };
  const saved = book ? layoutText(book.layout) : '';
  useEffect(() => setDraft((d) => (d && layoutText(d) === saved ? null : d)), [saved]);
  const chapter = book?.chapters.find((c) => c.path === notePath) ?? null;
  const go = (step: 1 | -1) => {
    const next = book?.chapters[(chapter?.number ?? 0) - 1 + step];
    if (book && next) void bookActions?.openChapter(book, next.path, notePath, step > 0 ? 'start' : 'end');
  };
  const keep = (key: string, set: (v: boolean) => void) => (v: boolean) => {
    set(v);
    try {
      localStorage.setItem(key, String(v));
    } catch {
      /* until the window closes */
    }
  };

  // The page of a book has its own zoom; the text size of notes doesn't change it.
  const textZoom = chapter ? 1 : editorZoom;
  const zoomBy = chapter ? (d: number) => onBookPage?.(cleanBookPage({ ...bookPage, zoom: bookPage.zoom + d })) : adjustZoom;

  const page = (
    <div
      className={chapter ? `chapter-pane${focused ? ' focused' : ''}${bookPage.guides ? ' guides' : ''}` : undefined}
      style={
        {
          display: 'flex',
          flexDirection: 'column',
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          ...(noteFont ? { '--note-font': noteFont.stack } : {}),
          ...(chapter ? bookPageVars(layout, bookPage) : {}),
        } as React.CSSProperties
      }
    >
      {book && chapter && (
        <div className="chapter-bar">
          <button type="button" className={`icon-btn${rail && !focused ? ' active' : ''}`} aria-pressed={rail} aria-label="Chapters" title="Chapters" disabled={focused} onClick={() => (tight ? setRailOver(!rail) : keep('osmium.book.rail', setRail)(!rail))}><ListOrdered size={16} /></button>
          <button type="button" className={`icon-btn${focused ? ' active' : ''}`} aria-pressed={focused} aria-label="Only the page" title={focused ? 'Show everything again' : 'Only the page'} onClick={() => onFocused?.(!focused)}>{focused ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
          {!focused && (
            <>
              <button type="button" className="icon-btn" aria-label="Cut out the selected passage" title="Move the selected passage to “Cut passages”" disabled={readOnly || viewMode !== 'live'} onMouseDown={(e) => e.preventDefault()} onClick={() => void bookActions?.cutOut(book, notePath)}><Scissors size={16} /></button>
              <button type="button" className={`icon-btn${smart ? ' active' : ''}`} aria-pressed={smart} aria-label="Curly quotes and long dashes" title="Curly quotes and long dashes while typing" onClick={() => keep('osmium.book.smart', setSmart)(!smart)}><Quote size={16} /></button>
              <button type="button" data-page-settings className={`icon-btn${pageOpen ? ' active' : ''}`} aria-expanded={pageOpen} aria-label="Page: paper, margins, line spacing and text size" title="Paper, margins, line spacing and text size" onClick={() => setPageOpen((v) => !v)}><NotebookText size={16} /></button>
              <button type="button" className={`icon-btn${details ? ' active' : ''}`} aria-pressed={details} aria-label="Details" title="Tags, dates and other details" onClick={() => setDetails((v) => !v)}><SlidersHorizontal size={16} /></button>
              <button type="button" className="icon-btn" aria-label="Export the book" title="Export the book" onClick={() => onExportBook?.(book)}><FileDown size={16} /></button>
            </>
          )}
          <span>{(parsedNote?.wordCount ?? 0).toLocaleString()} words{viewMode === 'live' && pages > 0 && `, ${pages} ${pages === 1 ? 'page' : 'pages'}`}</span>
          {pageOpen && !focused && <PageSettings layout={layout} onLayout={setLayout} page={bookPage} onPage={(p) => onBookPage?.(p)} readOnly={readOnly} onClose={() => setPageOpen(false)} />}
        </div>
      )}
      <NoteToolbar
        editor={editorHandleRef}
        viewMode={viewMode}
        onViewModeChange={onViewModeChange}
        readOnly={readOnly}
        noteFont={noteFont}
        defaultFont={sheet.look.quill ? (resolveFont(handFont(sheet.look.quill)) ?? defaultFont) : chapter ? (resolveFont('literata') ?? defaultFont) : defaultFont}
        onNoteFont={changeNoteFont}
        look={noteLook}
        onLook={changeLook}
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
      {viewMode !== 'source' && (!chapter || details) && (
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
      <div
        className={`note-body${sheet.className}${viewMode === 'book' ? ' booked' : ''}`}
        style={{ ...sheet.style, ...(sheet.look.quill && !noteFont ? { '--note-font': 'var(--hand-font)' } : {}) } as React.CSSProperties}
      >
      {viewMode === 'book' ? (
        <BookReadingView
          notePath={notePath}
          content={content}
          entries={entries}
          notes={notes}
          layout={chapter ? layout : { ...layout, size: layout.size * editorZoom }}
          chapter={chapter}
          onNavigateLink={onNavigateLink}
        />
      ) : viewMode === 'reading' ? (
        <ReadingView
          notePath={notePath}
          content={content}
          entries={entries}
          notes={notes}
          editorZoom={textZoom}
          onZoomDelta={zoomBy}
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
          editorZoom={textZoom}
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
          onZoomDelta={zoomBy}
          onChange={onChangeContent}
          onNavigateLink={onNavigateLink}
          chronologyIndex={chronologyIndex}
          asOf={asOf}
          chapter={
            chapter && book && bookActions
              ? { number: chapter.number, title: chapter.title, smart, onRename: (t) => void bookActions.renameChapter(notePath, t), onSplit: (rest, at) => void bookActions.addChapter(book, notePath, rest, at), onGo: go, onPages: setPages }
              : null
          }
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
          {(chapter ? bookPage.zoom : editorZoom) !== 1 && `, ${chapter ? 'page' : 'text'} at ${Math.round((chapter ? bookPage.zoom : editorZoom) * 100)}%`}
        </span>
      </div>
    </div>
  );
  if (!chapter || !book || !bookActions) return page;
  return (
    <div ref={watchRoom} className={`book-write${tight ? ' tight' : ''}`}>
      {rail && !focused && (
        <BookRail
          book={book}
          active={notePath}
          readOnly={readOnly}
          onOpen={(p) => void bookActions.openChapter(book, p, notePath)}
          onAdd={() => void bookActions.addChapter(book, null)}
          onOrder={(paths) => bookActions.order(book, paths)}
          onRemove={(p) => void bookActions.removeChapter(book, p, p === notePath)}
          onJoin={(p) => void bookActions.joinChapter(book, p)}
          onShelf={() => onShowShelf?.()}
        />
      )}
      {page}
    </div>
  );
};
