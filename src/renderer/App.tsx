import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Columns2,
  Rows2,
  FolderTree,
  GitFork,
  SquareTerminal,
  Hash,
  Mic,
  PanelLeft,
  PanelRight,
  Search,
  Settings,
  Star,
  UserCheck,
  X,
  Images,
  CalendarClock,
  LibraryBig,
} from 'lucide-react';
import { TAG_CLICK_EVENT, type TagClickDetail } from './tags/tagEvents';
import { Brand } from './brand/Brand';
import { TagNotesPopover } from './tags/TagNotesPopover';
import { CommandPalette } from './commands/CommandPalette';
import { shortcutKeys, type Command } from './commands/commands';
import { NewNoteModal } from './components/Modals/NewNoteModal';
import { NOTE_TEMPLATES, templateContent, type TemplateId } from '../shared/noteTemplates';
import { WelcomeTour } from './tour/WelcomeTour';
import { addPane, dropEmpty, layoutPanes, maySplit, moveEdge, MOST_ACROSS, MOST_DOWN, MOST_PANES, removePane, splitTab, type PaneEdge, type Side } from './panes';
import { MenuButton, MenuItem } from './components/Common/MenuButton';
import { PaneDrop } from './components/Common/PaneDrop';
import { ErrorBoundary } from './components/Common/ErrorBoundary';
import { closeTabsInColumn, moveTab, type CloseMode } from './tabOps';
import {
  DEFAULT_SYNC_PREFERENCES,
  getPosixBasename,
  getPosixDirname,
  stripMdExtension,
} from '../shared/constants';
import { MIN_SYNC_APP_VERSION } from '../shared/sync/syncProtocol';
import { DEFAULT_THEME_SETTINGS, isColorSafeTheme, resolveTheme } from '../shared/themes';
import { DEFAULT_EDITOR_FONT_ID, resolveFont } from '../shared/fonts';
import { NotePeek } from './components/Common/NotePeek';
import { TabBar } from './components/Common/TabBar';
import { Tooltips } from './components/Common/Tooltips';
import { noteGraphColor } from '../shared/graph/noteColor';
import { shownColor } from '../shared/colorVision';
import { applyThemeToDocument } from './theme/applyTheme';
import { setColorVision } from '../shared/colorVision';
import { cleanNoteMargins, cleanTextStyles, noteMarginVars, textStyleVars } from '../shared/textStyles';
import { cleanBookPage } from '../shared/book/page';
import { clampUiScale, DEFAULT_UI_SCALE, stepUiScale } from '../shared/uiScale';
import type {
  AppConfig,
  EditorViewMode,
  GraphNode,
  GraphSettings,
  SortMode,
  SyncPreferences,
  SyncSessionState,
  ThemeSettings,
  UnlinkedMention,
  UpdaterStatus,
  VaultColumnSession,
  VaultConfig,
  VaultEntry,
  VaultSnapshot,
} from '../shared/types';
import { emptyBook, isSheetPath, MAX_SHEET_BYTES, type SheetBook } from '../shared/sheet/model';
import { editSheet } from './sheet/sheetEdits';
import { flushSheets, goToPlace, messageOf, sheetsChanged, sheetTask } from './sheet/sheetStore';
import { flushBoards, MoodboardCanvas } from './components/Canvas/MoodboardCanvas';
import { flushMaps } from './map/mapFile';
import { safeNoteName } from '../shared/strata/noteEdits';
import { mapEnv } from './map/mapEnv';
import { listEnv } from './autolist/listEnv';
import { worldTime } from './map/worldTime';
import type { MapSpot } from './map/MapSearch';
import { isMapPath } from '../shared/map/mapTypes';
import { AttachmentViewer } from './components/Editor/AttachmentViewer';
import { NoteWorkspace } from './components/Editor/NoteWorkspace';
import { GraphView } from './components/Graph/GraphView';
import { RightInspector } from './components/Inspector/RightInspector';
import { KanbanBoard } from './components/Kanban/KanbanBoard';
import { QuickSwitcherModal } from './components/Modals/QuickSwitcherModal';
import { ProfileModal } from './components/Modals/ProfileModal';
import { RenameModal } from './components/Modals/RenameModal';
import { SettingsModal } from './components/Modals/SettingsModal';
import { StartScreen } from './start/StartScreen';
import { VaultCloud } from './start/VaultCloud';
import { buildCity, DEFAULT_CITY, packCity, unpackCity, type CityTower } from '../shared/vaultCity';
import { motionAllowed } from './theme/motion';
import { WhatsNew } from './whatsnew/WhatsNew';
import type { VaultKind } from './start/NewVaultDialog';
import { JoinSyncModal } from './components/Sync/JoinSyncModal';
import { NoteHistoryModal } from './components/Sync/NoteHistoryModal';
import { SyncSessionModal } from './components/Sync/SyncSessionModal';
import { FileExplorer } from './components/Sidebar/FileExplorer';
import { SearchPanel } from './components/Sidebar/SearchPanel';
import { TagsPanel } from './components/Sidebar/TagsPanel';
import { McpApprovalModal } from './components/Plugins/McpApprovalModal';
import { UpdatePill } from './components/Common/UpdatePanel';
import { UpdateToast } from './components/Common/UpdateToast';
import { ImageRemovedModal as RemovedImagePrompt, type RemovedImage } from './components/Modals/ImageRemovedModal';
import { prepareImage } from './images/compressImage';
import { BooksView } from './book/BooksView';
import './book/book.css';
import { useBooks } from './book/useBooks';
import { GalleryView } from './components/Gallery/GalleryView';
import { ChronologyView } from './components/Chronology/ChronologyView';
import { useChronology } from './components/Chronology/useChronology';
import { EmptyNotesModal } from './components/Modals/EmptyNotesModal';
import type { GalleryGrid } from '../shared/galleryGrid';
import { AboutMenu } from './components/Common/AboutMenu';
import { TerminalPanel } from './components/Terminal/TerminalPanel';
import { loadTerminalLayout, saveTerminalLayout, type TerminalDock } from './components/Terminal/terminalDock';
import { getEditorView } from './components/Editor/editorRegistry';
import type { ExportPreset, McpActiveContext, McpApprovalDecision, McpUiRequest } from '../shared/mcp';

type LeftTab = 'files' | 'search' | 'tags' | 'starred';

interface OpenTab {
  id: string;
  kind: 'file' | 'graph' | 'gallery' | 'chronology' | 'books';
  path?: string;
  title: string;
}

interface WorkspaceColumn {
  id: string;
  tabs: OpenTab[];
  activeTabId: string | null;
  /** Below the one before it, and its share of the room (see panes.ts). */
  under?: boolean;
  w?: number;
  h?: number;
}

// three.js is large; load the 3D city only when someone opens it.
const SheetView = React.lazy(() => import('./sheet/SheetView').then((m) => ({ default: m.SheetView })));
const StrataView = React.lazy(() =>
  import('./components/Strata/StrataView').then((m) => ({ default: m.StrataView }))
);

const GRAPH_TAB_ID = '__osmium_global_graph__';
const GALLERY_TAB_ID = '__osmium_gallery__';
const CHRONOLOGY_TAB_ID = '__osmium_chronology__';
const BOOKS_TAB_ID = '__osmium_books__';

function createTabFromId(tabId: string, entries: VaultEntry[]): OpenTab | null {
  if (tabId === GRAPH_TAB_ID) {
    return { id: GRAPH_TAB_ID, kind: 'graph', title: 'Graph View' };
  }
  if (tabId === GALLERY_TAB_ID) {
    return { id: GALLERY_TAB_ID, kind: 'gallery', title: 'Gallery' };
  }
  if (tabId === CHRONOLOGY_TAB_ID) {
    return { id: CHRONOLOGY_TAB_ID, kind: 'chronology', title: 'Chronology' };
  }
  if (tabId === BOOKS_TAB_ID) return { id: BOOKS_TAB_ID, kind: 'books', title: 'Books' };
  const entry = entries.find((e) => e.path === tabId);
  if (!entry || entry.kind === 'folder') return null;
  return {
    id: entry.path,
    kind: 'file',
    path: entry.path,
    title: entry.kind === 'markdown' ? entry.basename : entry.name,
  };
}

const NewMapDialog = React.lazy(() => import('./map/NewMapDialog').then((m) => ({ default: m.NewMapDialog })));
const ExportDialog = React.lazy(() => import('./export/ExportDialog').then((m) => ({ default: m.ExportDialog })));
const MapView = React.lazy(() => import('./map/MapView').then((m) => ({ default: m.MapView })));

const CITY_KEY = 'osmium.start.city';

export const App: React.FC = () => {
  const [appConfig, setAppConfig] = useState<AppConfig>({
    recentVaults: [],
    lastVaultPath: null,
    theme: DEFAULT_THEME_SETTINGS,
    editorZoom: 1,
    uiScale: DEFAULT_UI_SCALE,
  });
  const [booting, setBooting] = useState(true);
  const [bootPhase, setBootPhase] = useState('Opening…');
  const [updaterStatus, setUpdaterStatus] = useState<UpdaterStatus>({
    state: 'idle',
    currentVersion: '0.1.0',
  });

  const [snapshot, setSnapshot] = useState<VaultSnapshot | null>(null);
  // Chronology (0.12): lifespans, eras and milestones, rebuilt from notes as they change.
  const chronologyIndex = useChronology(snapshot?.notes, snapshot?.config.chronology);
  // The maps know the eras and which note lives when (0.34). Another vault starts without a year.
  useEffect(() => worldTime.forget(), [snapshot?.vaultPath]);
  useEffect(() => (worldTime.learn(chronologyIndex), listEnv.learn(chronologyIndex)), [chronologyIndex]);
  const snapshotRef = useRef<VaultSnapshot | null>(null);
  snapshotRef.current = snapshot;
  useEffect(() => mapEnv.set(snapshot?.notes ?? {}, snapshot?.entries ?? []), [snapshot]);
  const [showVaultPicker, setShowVaultPicker] = useState(false);
  const [showQuickSwitcher, setShowQuickSwitcher] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [showTour, setShowTour] = useState<false | 'osmium' | 'world'>(false);
  /** The folder for a new map while its dialog is open. */
  const [newMapIn, setNewMapIn] = useState<string | null>(null);
  const [exporting, setExporting] = useState<ExportPreset | null>(null);
  /** A note to point out on a map, after "Show on map". */
  const [mapFocus, setMapFocus] = useState<{ map: string; what: MapSpot; at: number } | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'general' | 'notes'>('general');
  // Next time Settings opens on General again, unless a button asks for another tab.
  useEffect(() => {
    if (!showSettings) setSettingsTab('general');
  }, [showSettings]);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [terminalLayout, setTerminalLayout] = useState(loadTerminalLayout);
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [syncModalTab, setSyncModalTab] = useState<'overview' | 'review' | undefined>(undefined);
  /** Vaults whose leftover collaborator changes we've already pointed out this run. */
  const pendingPromptedRef = useRef<Set<string>>(new Set());
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [profilePromptReason, setProfilePromptReason] = useState<string | undefined>(undefined);
  const [showJoinSyncModal, setShowJoinSyncModal] = useState(false);
  const [pendingSyncLinkUrl, setPendingSyncLinkUrl] = useState<string | null>(null);
  const [historyNotePath, setHistoryNotePath] = useState<string | null>(null);
  const [pendingRecorderPath, setPendingRecorderPath] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<VaultEntry | null>(null);
  const [syncState, setSyncState] = useState<SyncSessionState>({
    mode: 'idle',
    role: 'none',
    sessionId: null,
    vaultId: null,
    vaultName: null,
    port: null,
    lanUrls: [],
    tunnelUrl: null,
    tunnelStatus: 'off',
    shareUrl: null,
    lanShareUrl: null,
    tunnelShareUrl: null,
    minAppVersion: MIN_SYNC_APP_VERSION,
    peers: [],
    locksByNote: {},
    syncPrefs: { ...DEFAULT_SYNC_PREFERENCES },
    isMasterOfVault: false,
    needsOwnershipClaim: false,
    vaultOwnerName: null,
  });

  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [leftWidth, setLeftWidth] = useState(268);
  const [rightWidth, setRightWidth] = useState(300);
  const [leftTab, setLeftTab] = useState<LeftTab>('files');
  const [sortMode, setSortMode] = useState<SortMode>('name-asc');
  const [searchQuery, setSearchQuery] = useState('');

  const [columns, setColumns] = useState<WorkspaceColumn[]>([
    { id: 'col-1', tabs: [], activeTabId: null },
  ]);
  const [activeColumnId, setActiveColumnId] = useState<string>('col-1');

  const [fileContents, setFileContents] = useState<Record<string, string>>({});
  const [viewMode, setViewMode] = useState<EditorViewMode>('live');
  const [scrollToLine, setScrollToLine] = useState<number | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  // Tab bar: right-click menu and drag-to-reorder.
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; colId: string; tabId: string } | null>(null);
  const dragTab = useRef<{ colId: string; tabId: string } | null>(null);
  const [dropMark, setDropMark] = useState<{ colId: string; index: number } | null>(null);
  // A clicked #tag: list the notes that carry it.
  const [tagPopover, setTagPopover] = useState<TagClickDetail | null>(null);
  useEffect(() => {
    const onTag = (e: Event) => setTagPopover((e as CustomEvent<TagClickDetail>).detail);
    window.addEventListener(TAG_CLICK_EVENT, onTag);
    return () => window.removeEventListener(TAG_CLICK_EVENT, onTag);
  }, []);
  const [showCleanup, setShowCleanup] = useState(false);
  const [galleryFocus, setGalleryFocus] = useState<{ path: string; nonce: number } | null>(null);
  /** Images the user just removed from the last note using them (asks: move or delete). */
  const [removedImages, setRemovedImages] = useState<RemovedImage[]>([]);
  const userEditedAtRef = useRef(new Map<string, number>());
  const imageRefsRef = useRef<Map<string, Set<string>> | null>(null);

  const saveTimersRef = useRef<Map<string, NodeJS.Timeout>>(new Map());
  /** Notes being written to disk right now. */
  const savingRef = useRef(new Set<string>());
  const sessionTimerRef = useRef<NodeJS.Timeout | null>(null);
  const toastTimerRef = useRef<NodeJS.Timeout | null>(null);
  const restoringSessionRef = useRef(false);

  const themeSettings = appConfig.theme ?? DEFAULT_THEME_SETTINGS;
  const editorZoom = appConfig.editorZoom ?? 1;
  const uiScale = clampUiScale(appConfig.uiScale);
  const graphNodeHoverPreview = appConfig.graphNodeHoverPreview ?? true;
  const updateFeedUrl = appConfig.updateFeedUrl ?? '';
  const resolvedTheme = useMemo(() => {
    const t = resolveTheme(themeSettings);
    // Before the first render with this theme, so views draw saved colors correctly straight away.
    setColorVision(t.appearance.style === 'eink' ? null : t.preset.colorVision, t.preset.mode);
    return t;
  }, [themeSettings]);
  const editorFont = useMemo(
    () => resolveFont(appConfig.editorFont ?? DEFAULT_EDITOR_FONT_ID) ?? resolveFont(DEFAULT_EDITOR_FONT_ID)!,
    [appConfig.editorFont]
  );

  // Text styles and margins for every note. The font for normal text is kept in `editorFont`.
  const textStyles = useMemo(() => {
    const styles = cleanTextStyles(appConfig.textStyles);
    const body = editorFont.id === DEFAULT_EDITOR_FONT_ID ? undefined : editorFont.id.startsWith('system:') ? editorFont.family : editorFont.id;
    const { font: _unused, ...rest } = styles.body ?? {};
    const merged = { ...rest, ...(body ? { font: body } : {}) };
    const { body: _old, ...others } = styles;
    return Object.keys(merged).length ? { ...others, body: merged } : others;
  }, [appConfig.textStyles, editorFont]);
  const noteMargins = useMemo(() => cleanNoteMargins(appConfig.noteMargins), [appConfig.noteMargins]);
  useEffect(() => {
    const vars = { ...textStyleVars(textStyles), ...noteMarginVars(noteMargins) };
    for (const [name, value] of Object.entries(vars)) document.documentElement.style.setProperty(name, value);
    window.dispatchEvent(new Event('resize')); // the editor measures its lines again
  }, [textStyles, noteMargins]);
  const bookPage = useMemo(() => cleanBookPage(appConfig.bookPage), [appConfig.bookPage]);
  useEffect(() => {
    window.dispatchEvent(new Event('resize'));
  }, [bookPage]);
  const saveNoteLookTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingNoteLook = useRef<Partial<AppConfig>>({});
  /** Shown at once, saved when the slider stops. */
  const updateNoteLook = (patch: Partial<Pick<AppConfig, 'editorFont' | 'textStyles' | 'noteMargins' | 'bookPage'>>) => {
    setAppConfig((prev) => ({ ...prev, ...patch }));
    pendingNoteLook.current = { ...pendingNoteLook.current, ...patch };
    if (saveNoteLookTimer.current) clearTimeout(saveNoteLookTimer.current);
    saveNoteLookTimer.current = setTimeout(() => {
      const next = pendingNoteLook.current;
      pendingNoteLook.current = {};
      void window.osmium.saveAppConfig(next);
    }, 300);
  };

  useEffect(() => {
    document.documentElement.style.setProperty('--ui-scale', String(uiScale));
  }, [uiScale]);

  // With a large interface (or a small window) there isn't room for both sidebars and the note:
  // close the right one when that happens. It can be opened again with its button.
  useEffect(() => {
    let narrow = false;
    const check = () => {
      const now = window.innerWidth < 940;
      if (now && !narrow) setRightOpen(false);
      narrow = now;
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  // Apply live CSS variables for the theme, custom overrides and appearance mode
  useEffect(() => {
    applyThemeToDocument(resolvedTheme.colors, resolvedTheme.appearance, resolvedTheme.preset);
  }, [resolvedTheme]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2800);
  }, []);

  const activeColumn = useMemo(
    () => columns.find((c) => c.id === activeColumnId) ?? columns[0],
    [columns, activeColumnId]
  );

  const activeTab = useMemo(
    () => activeColumn?.tabs.find((t) => t.id === activeColumn.activeTabId) ?? null,
    [activeColumn]
  );

  const activeFilePath = activeTab?.kind === 'file' ? activeTab.path ?? null : null;

  const loadFileContent = useCallback(async (relPath: string) => {
    try {
      const text = await window.osmium.readFile(relPath);
      setFileContents((prev) => ({ ...prev, [relPath]: text }));
    } catch {
      // Ignore missing/unreadable
    }
  }, []);

  // Persist open tabs, active column, and view mode to vault config for seamless session restore
  useEffect(() => {
    if (!snapshot || restoringSessionRef.current) return;
    if (sessionTimerRef.current) clearTimeout(sessionTimerRef.current);

    sessionTimerRef.current = setTimeout(() => {
      const colSessions: VaultColumnSession[] = columns.map((col) => ({
        id: col.id,
        tabs: col.tabs.map((t) => t.id),
        activeTabId: col.activeTabId,
        ...(col.under ? { under: true } : {}),
        ...(col.w ? { w: col.w } : {}),
        ...(col.h ? { h: col.h } : {}),
      }));
      const flatTabs = Array.from(
        new Set(columns.flatMap((col) => col.tabs.map((t) => t.id)))
      );
      const nextConfig: VaultConfig = {
        ...snapshot.config,
        lastOpenTabs: flatTabs,
        activeTabPath: activeColumn?.activeTabId ?? null,
        columns: colSessions,
        activeColumnId,
        editorViewMode: viewMode,
      };
      setSnapshot((prev) => (prev ? { ...prev, config: nextConfig } : prev));
      void window.osmium.saveVaultConfig(nextConfig);
    }, 320);

    return () => {
      if (sessionTimerRef.current) clearTimeout(sessionTimerRef.current);
    };
  }, [columns, activeColumnId, viewMode, snapshot?.vaultPath]);

  const openFileTab = useCallback(
    async (relPath: string, line?: number, targetColumnId?: string) => {
      const entry = snapshot?.entries.find((e) => e.path === relPath);
      const title = entry
        ? entry.kind === 'markdown'
          ? entry.basename
          : entry.name
        : stripMdExtension(getPosixBasename(relPath));

      if (
        relPath.toLowerCase().endsWith('.md') ||
        relPath.toLowerCase().endsWith('.canvas') ||
        relPath.toLowerCase().endsWith('.kanban')
      ) {
        await loadFileContent(relPath);
      }

      const colId = targetColumnId ?? activeColumnId;
      setColumns((prev) =>
        prev.map((col) => {
          if (col.id !== colId) return col;
          const exists = col.tabs.some((t) => t.id === relPath);
          return {
            ...col,
            tabs: exists
              ? col.tabs
              : [...col.tabs, { id: relPath, kind: 'file', path: relPath, title }],
            activeTabId: relPath,
          };
        })
      );
      setActiveColumnId(colId);

      if (line) {
        setScrollToLine(null);
        setTimeout(() => setScrollToLine(line), 20);
      } else {
        setScrollToLine(null);
      }
    },
    [snapshot, loadFileContent, activeColumnId]
  );

  const openGlobalGraphTab = useCallback(() => {
    setColumns((prev) =>
      prev.map((col) => {
        if (col.id !== activeColumnId) return col;
        const exists = col.tabs.some((t) => t.id === GRAPH_TAB_ID);
        return {
          ...col,
          tabs: exists
            ? col.tabs
            : [...col.tabs, { id: GRAPH_TAB_ID, kind: 'graph', title: 'Graph View' }],
          activeTabId: GRAPH_TAB_ID,
        };
      })
    );
  }, [activeColumnId]);

  const openGalleryTab = useCallback(
    (focusPath?: string) => {
      setColumns((prev) =>
        prev.map((col) => {
          if (col.id !== activeColumnId) return col;
          const exists = col.tabs.some((t) => t.id === GALLERY_TAB_ID);
          return {
            ...col,
            tabs: exists ? col.tabs : [...col.tabs, { id: GALLERY_TAB_ID, kind: 'gallery', title: 'Gallery' }],
            activeTabId: GALLERY_TAB_ID,
          };
        })
      );
      if (focusPath) setGalleryFocus({ path: focusPath, nonce: Date.now() });
    },
    [activeColumnId]
  );

  const openBooksTab = useCallback(() => {
    setColumns((prev) =>
      prev.map((col) =>
        col.id !== activeColumnId
          ? col
          : { ...col, tabs: col.tabs.some((t) => t.id === BOOKS_TAB_ID) ? col.tabs : [...col.tabs, { id: BOOKS_TAB_ID, kind: 'books', title: 'Books' }], activeTabId: BOOKS_TAB_ID }
      )
    );
  }, [activeColumnId]);
  /** Opens a note in the tab of another one, so writing a book doesn't fill the tab bar. */
  const openInTabOf = async (path: string, from: string | null) => {
    if (from === null) return openFileTab(path);
    await loadFileContent(path);
    const tab: OpenTab = { id: path, kind: 'file', path, title: stripMdExtension(getPosixBasename(path)) };
    setColumns((prev) =>
      prev.map((col) => {
        const at = col.tabs.findIndex((t) => t.id === from);
        if (at < 0 || col.activeTabId !== from) return col;
        const tabs = col.tabs.some((t) => t.id === path) ? col.tabs.filter((t) => t.id !== from || from === path) : col.tabs.map((t) => (t.id === from ? tab : t));
        return { ...col, tabs, activeTabId: path };
      })
    );
    setScrollToLine(null);
  };

  const openChronologyTab = useCallback(() => {
    setColumns((prev) =>
      prev.map((col) => {
        if (col.id !== activeColumnId) return col;
        const exists = col.tabs.some((t) => t.id === CHRONOLOGY_TAB_ID);
        return {
          ...col,
          tabs: exists ? col.tabs : [...col.tabs, { id: CHRONOLOGY_TAB_ID, kind: 'chronology', title: 'Chronology' }],
          activeTabId: CHRONOLOGY_TAB_ID,
        };
      })
    );
  }, [activeColumnId]);

  const without = (col: WorkspaceColumn, tabId: string): WorkspaceColumn => {
    const idx = col.tabs.findIndex((t) => t.id === tabId);
    if (idx < 0) return col;
    const tabs = col.tabs.filter((t) => t.id !== tabId);
    return { ...col, tabs, activeTabId: col.activeTabId === tabId ? tabs[Math.min(idx, tabs.length - 1)]?.id ?? null : col.activeTabId };
  };
  const closeTab = useCallback((colId: string, tabId: string) => setColumns((prev) => dropEmpty(prev.map((c) => (c.id === colId ? without(c, tabId) : c)))), []);
  const closeTabAcrossColumns = useCallback((tabId: string) => setColumns((prev) => dropEmpty(prev.map((c) => without(c, tabId)))), []);

  // ---- Split view ----

  /** A tab is being dragged: every pane shows where it can go. */
  const [dragging, setDragging] = useState(false);
  const panesRef = useRef<HTMLElement>(null);
  const placed = useMemo(() => layoutPanes(columns), [columns]);
  // The pane in use was closed: go on in the nearest one.
  useEffect(() => {
    if (!columns.some((c) => c.id === activeColumnId)) setActiveColumnId(columns[0].id);
  }, [columns, activeColumnId]);
  const splitAt = (from: string, tabId: string | null, beside: string, side: Side) => {
    if (!tabId) return;
    if (!maySplit(columns, beside, side)) {
      showToast(`At most ${MOST_ACROSS} views fit beside and ${MOST_DOWN} below each other, ${MOST_PANES} in all.`);
      return;
    }
    const id = `col-${Date.now()}`;
    setColumns((prev) => splitTab(prev, from, tabId, beside, side, id));
    setActiveColumnId(id);
  };
  const splitView = (side: Side) => splitAt(activeColumn.id, activeColumn.activeTabId, activeColumn.id, side);
  /** Opens a file next to what is on screen; in another pane that is there when there's no more room. */
  const openBeside = async (path: string, side: Side = 'right') => {
    const other = columns.find((c) => c.id !== activeColumn.id);
    if (!maySplit(columns, activeColumn.id, side)) return openFileTab(path, undefined, other?.id);
    if (!activeColumn.tabs.length) return openFileTab(path);
    const id = `col-${Date.now()}`;
    setColumns((prev) => addPane(prev, activeColumn.id, side, { id, tabs: [], activeTabId: null }));
    await openFileTab(path, undefined, id);
  };
  const closePane = (id: string) => setColumns((prev) => removePane(prev, id));
  const dragEdge = (e: React.PointerEvent, edge: PaneEdge) => {
    e.preventDefault();
    const handle = e.currentTarget as HTMLElement;
    const box = panesRef.current!.getBoundingClientRect();
    const begin = columns;
    handle.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => setColumns((prev) => (prev.length === begin.length ? moveEdge(prev, edge, edge.across ? (m.clientX - box.left) / box.width : (m.clientY - box.top) / box.height) : prev));
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('lostpointercapture', up);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('lostpointercapture', up);
  };

  const applyVaultOpened = useCallback(async (snap: VaultSnapshot) => {
    restoringSessionRef.current = true;
    setSnapshot(snap);
    setFileContents({});
    setShowVaultPicker(false);
    setRefreshToken((n) => n + 1);

    const cfg = await window.osmium.getAppConfig();
    setAppConfig(cfg);

    if (snap.config.editorViewMode) {
      setViewMode(snap.config.editorViewMode);
    }

    // Restore saved columns & tabs if present
    let restoredCols: WorkspaceColumn[] = [];
    const filesToLoad = new Set<string>();

    if (snap.config.columns && snap.config.columns.length > 0) {
      for (const savedCol of snap.config.columns.slice(0, MOST_PANES)) {
        const tabs: OpenTab[] = [];
        for (const tid of savedCol.tabs) {
          const tab = createTabFromId(tid, snap.entries);
          if (tab) {
            tabs.push(tab);
            if (
              tab.path &&
              (tab.path.toLowerCase().endsWith('.md') ||
                tab.path.toLowerCase().endsWith('.canvas') ||
                tab.path.toLowerCase().endsWith('.kanban'))
            ) {
              filesToLoad.add(tab.path);
            }
          }
        }
        const activeId =
          savedCol.activeTabId && tabs.some((t) => t.id === savedCol.activeTabId)
            ? savedCol.activeTabId
            : tabs[0]?.id ?? null;
        restoredCols.push({ id: savedCol.id, tabs, activeTabId: activeId, under: savedCol.under, w: savedCol.w, h: savedCol.h });
      }
      restoredCols = dropEmpty(restoredCols);
    } else if (snap.config.lastOpenTabs && snap.config.lastOpenTabs.length > 0) {
      const tabs: OpenTab[] = [];
      for (const tid of snap.config.lastOpenTabs) {
        const tab = createTabFromId(tid, snap.entries);
        if (tab) {
          tabs.push(tab);
          if (
            tab.path &&
            (tab.path.toLowerCase().endsWith('.md') ||
              tab.path.toLowerCase().endsWith('.canvas') ||
              tab.path.toLowerCase().endsWith('.kanban'))
          ) {
            filesToLoad.add(tab.path);
          }
        }
      }
      if (tabs.length > 0) {
        const activeId =
          snap.config.activeTabPath && tabs.some((t) => t.id === snap.config.activeTabPath)
            ? snap.config.activeTabPath
            : tabs[0].id;
        restoredCols = [{ id: 'col-1', tabs, activeTabId: activeId }];
      }
    }

    if (restoredCols.length === 0) {
      const firstNote =
        snap.entries.find((e) => e.path.endsWith('Aethelgard Index.md')) ??
        snap.entries.find((e) => e.kind === 'markdown');
      if (firstNote) {
        filesToLoad.add(firstNote.path);
        restoredCols = [
          {
            id: 'col-1',
            tabs: [
              {
                id: firstNote.path,
                kind: 'file',
                path: firstNote.path,
                title: firstNote.basename,
              },
            ],
            activeTabId: firstNote.path,
          },
        ];
      } else {
        restoredCols = [{ id: 'col-1', tabs: [], activeTabId: null }];
      }
    }

    const loadedContents: Record<string, string> = {};
    await Promise.all(
      Array.from(filesToLoad).map(async (p) => {
        try {
          loadedContents[p] = await window.osmium.readFile(p);
        } catch {
          // Ignore unreadable
        }
      })
    );

    setFileContents(loadedContents);
    setColumns(restoredCols);
    const desiredActiveCol =
      snap.config.activeColumnId &&
      restoredCols.some((c) => c.id === snap.config.activeColumnId)
        ? snap.config.activeColumnId
        : restoredCols[0].id;
    setActiveColumnId(desiredActiveCol);

    setTimeout(() => {
      restoringSessionRef.current = false;
    }, 50);
  }, []);

  // Startup sequence: check updates with the loading screen -> if no update, restore last vault session
  useEffect(() => {
    const unsubUpdater = window.osmium.onUpdaterStatus((status) => setUpdaterStatus(status));

    (async () => {
      try {
        const cfg = await window.osmium.getAppConfig();
        setAppConfig(cfg);
        const status = await window.osmium.getUpdaterStatus();
        setUpdaterStatus(status);
        // First run ever: the welcome tour instead of "What's new".
        const firstRun = !cfg.lastSeenVersion && !cfg.tourSeen;
        if (firstRun) setShowTour('osmium');
        const shouldShowUpdateWindow = !firstRun && cfg.lastSeenVersion !== status.currentVersion;
        // The update check runs in the background and never delays opening the vault.
        void window.osmium.checkForUpdates().catch(() => {});

        if (cfg.lastVaultPath) {
          setBootPhase('Opening your vault…');
          try {
            const snap = await window.osmium.openVault(cfg.lastVaultPath);
            await applyVaultOpened(snap);
            if (cfg.startScreen) setShowVaultPicker(true);
            setBooting(false);
            if (shouldShowUpdateWindow) setShowWhatsNew(true);
            return;
          } catch {
            // Fall back to vault picker
          }
        }
        setShowVaultPicker(true);
        if (shouldShowUpdateWindow) setShowWhatsNew(true);
      } finally {
        setBooting(false);
      }
    })();

    return () => {
      unsubUpdater();
    };
  }, [applyVaultOpened]);

  // Real-time Sync & Deep Link Subscriptions
  useEffect(() => {
    void window.osmium.getSyncState().then(setSyncState).catch(() => {});
    void window.osmium.getPendingSyncLink().then((url) => {
      if (url) {
        setPendingSyncLinkUrl(url);
        setShowJoinSyncModal(true);
      }
    });

    const unsubState = window.osmium.onSyncStateChanged((next) => setSyncState(next));
    const unsubLink = window.osmium.onSyncLinkOpened((url) => {
      setPendingSyncLinkUrl(url);
      setShowJoinSyncModal(true);
    });
    const unsubToast = window.osmium.onSyncToast((msg) => showToast(msg));
    const unsubNoteText = window.osmium.onSyncNoteTextUpdated(({ notePath, text }) => {
      setFileContents((prev) => (prev[notePath] === text ? prev : { ...prev, [notePath]: text }));
    });
    const unsubPrefs = window.osmium.onSharedPrefsReceived(async ({ graph, theme }) => {
      if (theme) {
        // A color-blind safe theme is an accessibility choice: the host's theme never replaces it.
        setAppConfig((prev) => (isColorSafeTheme(prev.theme) ? prev : { ...prev, theme }));
      }
      if (graph) {
        setSnapshot((prev) =>
          prev ? { ...prev, config: { ...prev.config, graph } } : prev
        );
      }
    });

    return () => {
      unsubState();
      unsubLink();
      unsubToast();
      unsubNoteText();
      unsubPrefs();
    };
  }, [showToast]);

  // Detect images removed from the last note that used them, by an edit made in this window.
  useEffect(() => {
    if (!snapshot) {
      imageRefsRef.current = null;
      return;
    }
    const next = new Map<string, Set<string>>();
    for (const e of snapshot.entries) {
      if (e.kind !== 'attachment' || e.attachmentCategory !== 'image') continue;
      next.set(e.path, new Set((snapshot.backlinksByTarget[e.path] ?? []).map((l) => l.sourcePath)));
    }
    const prev = imageRefsRef.current;
    imageRefsRef.current = next;
    if (!prev) return;
    const now = Date.now();
    const found: RemovedImage[] = [];
    for (const [img, refs] of next) {
      const before = prev.get(img);
      if (!before || before.size === 0 || refs.size > 0) continue;
      const editedNote = [...before].find((n) => now - (userEditedAtRef.current.get(n) ?? 0) < 15_000);
      if (editedNote) found.push({ imagePath: img, fromNote: editedNote });
    }
    // Images that are used again (undo, paste elsewhere) drop out of the queue.
    setRemovedImages((q) => {
      const stillUnused = q.filter((r) => next.has(r.imagePath) && (next.get(r.imagePath)?.size ?? 0) === 0);
      const add = found.filter((f) => !stillUnused.some((r) => r.imagePath === f.imagePath));
      return add.length || stillUnused.length !== q.length ? [...stillUnused, ...add] : q;
    });
  }, [snapshot]);

  // App settings changed outside this window (Claude changed the appearance or default font).
  useEffect(() => {
    return window.osmium.onAppConfigChanged((cfg) => setAppConfig(cfg));
  }, []);

  // Vault settings changed outside this window (Claude via MCP): apply them immediately.
  useEffect(() => {
    return window.osmium.onVaultConfigChanged((config) => {
      setSnapshot((prev) => (prev ? { ...prev, config } : prev));
      setRefreshToken((n) => n + 1);
    });
  }, []);

  // Sheets on screen follow their files.
  useEffect(() => {
    if (snapshot) sheetsChanged(snapshot.entries);
  }, [snapshot]);

  // Listen to external filesystem watcher events
  useEffect(() => {
    const syncIsLive = syncState.mode === 'hosting' || syncState.mode === 'connected';
    return window.osmium.onVaultUpdated(async ({ snapshot: nextSnap, events }) => {
      setSnapshot(nextSnap);
      setRefreshToken((n) => n + 1);

      for (const ev of events) {
        const isMd = ev.path.toLowerCase().endsWith('.md');
        if (
          ev.eventType === 'change' &&
          fileContents[ev.path] !== undefined &&
          !saveTimersRef.current.has(ev.path) &&
          !savingRef.current.has(ev.path) &&
          !(syncIsLive && isMd && !ev.external)
        ) {
          const asked = Date.now();
          const latest = await window.osmium.readFile(ev.path).catch(() => null);
          // Typed or saved since then: what was read is older than what is on screen.
          const typed = saveTimersRef.current.has(ev.path) || savingRef.current.has(ev.path) || (userEditedAtRef.current.get(ev.path) ?? 0) >= asked;
          if (latest !== null && !typed) {
            setFileContents((prev) => ({ ...prev, [ev.path]: latest }));
          }
        } else if (ev.eventType === 'unlink') {
          closeTabAcrossColumns(ev.path);
        }
      }
      if (events.some((e) => e.external)) {
        showToast('Synced external vault changes');
      }
    });
  }, [fileContents, syncState.mode, showToast, closeTabAcrossColumns]);

  const handleUpdateTheme = async (nextTheme: ThemeSettings) => {
    setAppConfig((prev) => ({ ...prev, theme: nextTheme }));
    const nextCfg = await window.osmium.saveAppConfig({ theme: nextTheme });
    setAppConfig(nextCfg);
  };

  const handleUpdateZoom = useCallback(async (nextZoom: number) => {
    const clamped = Math.round(Math.min(2.2, Math.max(0.6, nextZoom)) * 100) / 100;
    setAppConfig((prev) => ({ ...prev, editorZoom: clamped }));
    const nextCfg = await window.osmium.saveAppConfig({ editorZoom: clamped });
    setAppConfig(nextCfg);
  }, []);

  // Interface size: applied at once, saved when the changes stop.
  const uiScaleRef = useRef(uiScale);
  uiScaleRef.current = uiScale;
  const uiScaleSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleUpdateUiScale = useCallback(
    (next: number, announce = true) => {
      const scale = clampUiScale(next);
      if (scale !== uiScaleRef.current) {
        uiScaleRef.current = scale;
        void window.osmium.setUiScale(scale);
        setAppConfig((prev) => ({ ...prev, uiScale: scale }));
        if (uiScaleSaveTimer.current) clearTimeout(uiScaleSaveTimer.current);
        uiScaleSaveTimer.current = setTimeout(() => void window.osmium.saveAppConfig({ uiScale: scale }), 400);
      }
      if (announce) showToast(`Interface size: ${Math.round(scale * 100)}%`);
    },
    [showToast]
  );

  // Ctrl + mouse wheel over the interface resizes it. Over a note, a graph, a board or Strata the
  // wheel already has a job there (those handlers call preventDefault), so this stays out of the way.
  useEffect(() => {
    let acc = 0;
    let last = 0;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.defaultPrevented || e.deltaY === 0) return;
      e.preventDefault();
      if (e.timeStamp - last > 400 || Math.sign(acc) !== Math.sign(e.deltaY)) acc = 0;
      last = e.timeStamp;
      // One wheel notch is about 100; trackpads send many small steps.
      acc += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      if (Math.abs(acc) < 50) return;
      handleUpdateUiScale(stepUiScale(uiScaleRef.current, acc < 0 ? 1 : -1));
      acc = 0;
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, [handleUpdateUiScale]);

  const handleUpdateHoverPreview = async (enabled: boolean) => {
    setAppConfig((prev) => ({ ...prev, graphNodeHoverPreview: enabled }));
    const nextCfg = await window.osmium.saveAppConfig({ graphNodeHoverPreview: enabled });
    setAppConfig(nextCfg);
  };

  const handleUpdateFeedUrl = async (nextUrl: string) => {
    setAppConfig((prev) => ({ ...prev, updateFeedUrl: nextUrl }));
    const nextCfg = await window.osmium.saveAppConfig({ updateFeedUrl: nextUrl });
    setAppConfig(nextCfg);
  };

  const splitRef = useRef(splitView);
  splitRef.current = splitView;
  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setShowPalette((v) => !v);
      } else if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        if (snapshot) setNewNote((v) => v ?? { folder: '', template: 'blank' });
      } else if (mod && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        if (snapshot) setShowQuickSwitcher(true);
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setLeftOpen(true);
        setLeftTab('search');
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        if (snapshot) openChronologyTab();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        if (snapshot) openGalleryTab();
      } else if (mod && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        if (snapshot) openGlobalGraphTab();
      } else if (mod && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setViewMode((m) => (m === 'reading' ? 'live' : 'reading'));
      } else if (e.ctrlKey && (e.key === '`' || e.code === 'Backquote')) {
        e.preventDefault();
        setTerminalOpen((v) => !v);
      } else if (mod && !e.altKey && e.code === 'Backslash') {
        e.preventDefault();
        splitRef.current(e.shiftKey ? 'down' : 'right');
      } else if (mod && e.key === ',') {
        e.preventDefault();
        setShowSettings((v) => !v);
      } else if (mod && e.altKey && (e.code === 'Equal' || e.code === 'NumpadAdd')) {
        e.preventDefault();
        void handleUpdateZoom(editorZoom + 0.1);
      } else if (mod && e.altKey && (e.code === 'Minus' || e.code === 'NumpadSubtract')) {
        e.preventDefault();
        void handleUpdateZoom(editorZoom - 0.1);
      } else if (mod && !e.altKey && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        handleUpdateUiScale(stepUiScale(uiScaleRef.current, 1));
      } else if (mod && !e.altKey && (e.key === '-' || e.key === '_')) {
        e.preventDefault();
        handleUpdateUiScale(stepUiScale(uiScaleRef.current, -1));
      } else if (mod && !e.altKey && !e.shiftKey && e.key === '0') {
        e.preventDefault();
        handleUpdateUiScale(DEFAULT_UI_SCALE);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [snapshot, openGlobalGraphTab, openGalleryTab, openChronologyTab, editorZoom, handleUpdateZoom, handleUpdateUiScale]);

  const handleOpenExistingVault = async () => {
    const folder = await window.osmium.pickVaultFolder();
    if (!folder) return;
    await flushSheets();
    const snap = await window.osmium.openVault(folder);
    await applyVaultOpened(snap);
  };

  const handleCreateVault = async (kind: VaultKind, withSample: boolean) => {
    const folder = await window.osmium.pickVaultFolder();
    if (!folder) return;
    await flushSheets();
    const snap = await window.osmium.createVault(folder, withSample);
    await applyVaultOpened(snap);
    if (kind === 'world') setShowTour('world');
  };

  const handleOpenRecentVault = async (vaultPath: string) => {
    try {
      await flushSheets();
      const snap = await window.osmium.openVault(vaultPath);
      await applyVaultOpened(snap);
    } catch {
      showToast('Could not open vault folder');
    }
  };

  const [newNote, setNewNote] = useState<{ folder: string; template: TemplateId } | null>(null);
  const [skipTemplates, setSkipTemplates] = useState(() => {
    try {
      return localStorage.getItem('osmium.newNote.skipTemplates') === '1';
    } catch {
      return false;
    }
  });
  /** The New Note buttons: ask for a name and template, unless the user turned that off. */
  const startNewNote = (folder = '') => {
    if (!snapshot) return;
    if (skipTemplates) void handleCreateNote(folder);
    else setNewNote({ folder, template: 'blank' });
  };

  const handleCreateNote = async (folderPath = '', title = 'Untitled', template: TemplateId = 'blank') => {
    const rel = folderPath ? `${folderPath}/${title}.md` : `${title}.md`;
    const res = await window.osmium.createNote(rel, template === 'blank' ? undefined : templateContent(template, title));
    setSnapshot(res.snapshot);
    setRefreshToken((n) => n + 1);
    const content = await window.osmium.readFile(res.path);
    setFileContents((prev) => ({ ...prev, [res.path]: content }));
    const newTab: OpenTab = {
      id: res.path,
      kind: 'file',
      path: res.path,
      title: stripMdExtension(getPosixBasename(res.path)),
    };
    setColumns((prev) =>
      prev.map((col) =>
        col.id === activeColumnId
          ? { ...col, tabs: [...col.tabs, newTab], activeTabId: res.path }
          : col
      )
    );
  };

  const handleCreateVoiceNote = async () => {
    if (!snapshot) return;
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(
      now.getHours()
    )}-${pad(now.getMinutes())}`;
    const res = await window.osmium.createNote(`Voice Note ${stamp}.md`);
    setSnapshot(res.snapshot);
    setRefreshToken((n) => n + 1);
    const content = await window.osmium.readFile(res.path);
    setFileContents((prev) => ({ ...prev, [res.path]: content }));
    const newTab: OpenTab = {
      id: res.path,
      kind: 'file',
      path: res.path,
      title: stripMdExtension(getPosixBasename(res.path)),
    };
    setColumns((prev) =>
      prev.map((col) =>
        col.id === activeColumnId
          ? { ...col, tabs: [...col.tabs, newTab], activeTabId: res.path }
          : col
      )
    );
    setViewMode('live');
    setPendingRecorderPath(res.path);
  };

  const handleCloseWhatsNew = async () => {
    setShowWhatsNew(false);
    const nextCfg = await window.osmium.saveAppConfig({
      lastSeenVersion: updaterStatus.currentVersion,
    });
    setAppConfig(nextCfg);
  };

  const handleCreateFolder = async (parentFolder = '') => {
    const rel = parentFolder ? `${parentFolder}/New Folder` : 'New Folder';
    const snap = await window.osmium.createFolder(rel);
    setSnapshot(snap);
  };

  const handleCreateCanvas = async (folderPath = '') => {
    const rel = folderPath ? `${folderPath}/Moodboard.canvas` : 'Moodboard.canvas';
    const res = await window.osmium.createCanvas(rel);
    setSnapshot(res.snapshot);
    setRefreshToken((n) => n + 1);
    const content = await window.osmium.readFile(res.path);
    setFileContents((prev) => ({ ...prev, [res.path]: content }));
    const newTab: OpenTab = {
      id: res.path,
      kind: 'file',
      path: res.path,
      title: getPosixBasename(res.path),
    };
    setColumns((prev) =>
      prev.map((col) =>
        col.id === activeColumnId
          ? { ...col, tabs: [...col.tabs, newTab], activeTabId: res.path }
          : col
      )
    );
  };

  const handleShowOnMap = async (note: string) => {
    const all = await window.osmium.getMapIndex();
    const low = note.toLowerCase();
    // The most detailed map first: a town before the world it is in.
    const found = all.filter((m) => m.notes.some((n) => n.toLowerCase() === low)).sort((a, b) => b.names.length - a.names.length)[0];
    if (!found) return showToast('This note isn’t on a map yet. Open a map and use Notes to put it there.');
    await openFileTab(found.path);
    setMapFocus({ map: found.path, what: { kind: 'note', name: note }, at: Date.now() });
  };

  const handleCreateSheet = async (folderPath = '') => {
    try {
      const bytes = await sheetTask({ do: 'create', book: emptyBook() });
      const res = await window.osmium.createSheet(folderPath ? `${folderPath}/Sheet.xlsx` : 'Sheet.xlsx', bytes);
      setSnapshot(res.snapshot);
      setRefreshToken((n) => n + 1);
      await openFileTab(res.path);
    } catch (err) {
      showToast(messageOf(err));
    }
  };

  const handleCreateKanban = async (folderPath = '') => {
    const rel = folderPath ? `${folderPath}/Board.kanban` : 'Board.kanban';
    const res = await window.osmium.createKanban(rel);
    setSnapshot(res.snapshot);
    setRefreshToken((n) => n + 1);
    const content = await window.osmium.readFile(res.path);
    setFileContents((prev) => ({ ...prev, [res.path]: content }));
    const newTab: OpenTab = {
      id: res.path,
      kind: 'file',
      path: res.path,
      title: getPosixBasename(res.path),
    };
    setColumns((prev) =>
      prev.map((col) =>
        col.id === activeColumnId
          ? { ...col, tabs: [...col.tabs, newTab], activeTabId: res.path }
          : col
      )
    );
  };

  const syncIsLive = syncState.mode === 'hosting' || syncState.mode === 'connected';

  // Collaborator changes held from an earlier session (or a crash): point them out once.
  useEffect(() => {
    const count = syncState.pendingChanges?.length ?? 0;
    const vaultKey = syncState.vaultId ?? '';
    if (syncState.mode === 'hosting' || count === 0 || !vaultKey) return;
    if (pendingPromptedRef.current.has(vaultKey)) return;
    pendingPromptedRef.current.add(vaultKey);
    showToast(`${count} collaborator change${count === 1 ? '' : 's'} waiting for your review (see "to review" at the top)`);
  }, [syncState.mode, syncState.vaultId, syncState.pendingChanges?.length, showToast]);

  const handleSaveUserProfile = async (input: {
    displayName: string;
    handle: string;
    avatarColor: string;
  }) => {
    const nextCfg = await window.osmium.saveUserProfile(input);
    setAppConfig(nextCfg);
    setProfilePromptReason(undefined);
    showToast('Profile saved');
  };

  /** The profile was asked for on the way to a live session: go on to it once it is saved. */
  const shareAfterProfile = useRef(false);
  /** Writes what is still being typed to disk. */
  const flushEverything = async () => {
    await Promise.all([flushBoards(), flushSheets(), flushMaps()]);
    for (const [relPath, timer] of Array.from(saveTimersRef.current.entries())) {
      clearTimeout(timer);
      saveTimersRef.current.delete(relPath);
      const pendingText = fileContents[relPath];
      if (pendingText !== undefined) await window.osmium.writeFile(relPath, pendingText).catch(() => {});
    }
  };
  const bookActions = useBooks({
    snapshot,
    onSnapshot: (s) => {
      setSnapshot(s);
      setRefreshToken((n) => n + 1);
    },
    openHere: openInTabOf,
    onWritten: (path, text) => setFileContents((prev) => (path in prev ? { ...prev, [path]: text } : prev)),
    flush: flushEverything,
    rename: (from, to) => handleRenameEntry(from, to, true),
    remove: async (path) => {
      const entry = snapshot?.entries.find((e) => e.path === path);
      if (entry) await handleDeleteEntry(entry);
    },
    addImages: (note, files) => handleAddImages(note, files),
    toast: showToast,
  });
  /** Only the page of a chapter; what was open around it comes back afterwards. */
  const [pageOnly, setPageOnly] = useState<{ left: boolean; right: boolean } | null>(null);
  const focusPage = (on: boolean) => {
    if (on === (pageOnly !== null)) return;
    if (pageOnly) {
      setLeftOpen(pageOnly.left);
      setRightOpen(pageOnly.right);
      setPageOnly(null);
    } else {
      setPageOnly({ left: leftOpen, right: rightOpen });
      setLeftOpen(false);
      setRightOpen(false);
    }
  };
  const writingChapter = activeFilePath !== null && bookActions.byChapter.has(activeFilePath);
  useEffect(() => {
    if (pageOnly && !writingChapter) focusPage(false);
  }, [writingChapter]);
  const startExport = (preset: ExportPreset) => {
    // The notes of a live session belong to its host.
    if (syncState.mode === 'connected') showToast('Only the host can export during a live session.');
    else setExporting(preset);
  };

  const handleClickSSS = async () => {
    if (!snapshot) return;
    if (!appConfig.userProfile) {
      setProfilePromptReason(
        'Set up your local profile before you start or join a live session.'
      );
      shareAfterProfile.current = true;
      setShowProfileModal(true);
      return;
    }
    if ((syncState.mode === 'idle' || syncState.mode === 'offline' || syncState.mode === 'error') && syncState.isMasterOfVault) {
      // Flush any pending unsaved local typing before loading virtual MasterDocStore
      await flushEverything();
      try {
        await window.osmium.startSyncSession({ enableTunnel: false });
        showToast('The live session is on. Copy the invite link to share it.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not start sync session');
      }
    }
    setShowSyncModal(true);
  };

  const handleClaimOwnership = async () => {
    try {
      const snap = await window.osmium.claimVaultOwnership();
      setSnapshot(snap);
      showToast('This vault is yours now. Press Share live to start.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not claim ownership');
    }
  };

  const handleForkAsOwner = async () => {
    const targetFolder = await window.osmium.pickVaultFolder();
    if (!targetFolder) return;
    try {
      const snap = await window.osmium.forkVaultAsNewOwner(targetFolder);
      await applyVaultOpened(snap);
      setShowSyncModal(false);
      showToast('The copy is your own vault now');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Fork failed');
    }
  };

  const handleContentChange = (relPath: string, nextContent: string) => {
    userEditedAtRef.current.set(relPath, Date.now());
    setFileContents((prev) => ({ ...prev, [relPath]: nextContent }));
    if (syncIsLive && relPath.toLowerCase().endsWith('.md')) {
      return; // Handled cleanly via Yjs CRDT delta channel with zero duplicate disk bounce
    }
    const existingTimer = saveTimersRef.current.get(relPath);
    if (existingTimer) clearTimeout(existingTimer);

    const timer = setTimeout(async () => {
      saveTimersRef.current.delete(relPath);
      savingRef.current.add(relPath);
      const nextSnap = await window.osmium.writeFile(relPath, nextContent).finally(() => savingRef.current.delete(relPath));
      setSnapshot(nextSnap);
      setRefreshToken((n) => n + 1);
    }, 220);

    saveTimersRef.current.set(relPath, timer);
  };

  // ---- Images in notes (0.10) ----

  /** Compress pasted/dropped images and save them to the attachments folder. */
  /** A sheet pasted or dropped into a note becomes a file next to it. */
  const handleAddSheet = async (notePath: string, source: SheetBook | File): Promise<string | null> => {
    try {
      const dir = getPosixDirname(notePath);
      const file = source instanceof File ? source.name : `${stripMdExtension(getPosixBasename(notePath))} sheet.xlsx`;
      if (source instanceof File && source.size > MAX_SHEET_BYTES) throw new Error('Sheets can be up to 60 MB.');
      const bytes = source instanceof File ? new Uint8Array(await source.arrayBuffer()) : await sheetTask({ do: 'create', book: source });
      const res = await window.osmium.createSheet(dir ? `${dir}/${file}` : file, bytes);
      setSnapshot(res.snapshot);
      setRefreshToken((n) => n + 1);
      showToast(`Sheet saved as ${getPosixBasename(res.path)}`);
      return res.path;
    } catch (err) {
      showToast(messageOf(err));
      return null;
    }
  };

  const handleAddImages = async (notePath: string, files: File[]): Promise<string[]> => {
    const paths: string[] = [];
    let before = 0;
    let after = 0;
    for (const file of files) {
      try {
        const prepared = await prepareImage(file);
        const res = await window.osmium.saveImageAttachment(prepared.bytes, notePath);
        paths.push(res.path);
        setSnapshot(res.snapshot);
        before += prepared.originalBytes;
        after += prepared.bytes.length;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not add the image');
      }
    }
    if (paths.length > 0) {
      const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
      showToast(
        `${paths.length === 1 ? 'Image added' : `${paths.length} images added`} · ${kb(after)}${after < before ? ` (was ${kb(before)})` : ''}`
      );
      setRefreshToken((n) => n + 1);
    }
    return paths;
  };

  /** Append an image embed to the end of a note (used by "move to another note"). */
  const appendImageToNote = async (imagePath: string, notePath: string) => {
    const embed = `![[${imagePath}]]`;
    const current = fileContents[notePath] ?? (await window.osmium.readFile(notePath));
    if (current.includes(embed)) return;
    const next = `${current.replace(/\s*$/, '')}\n\n${embed}\n`;
    if (fileContents[notePath] !== undefined) {
      handleContentChange(notePath, next);
    } else {
      const snap = await window.osmium.writeFile(notePath, next);
      setSnapshot(snap);
      setRefreshToken((n) => n + 1);
    }
  };

  const handleMoveRemovedImage = async (imagePath: string, notePath: string) => {
    await appendImageToNote(imagePath, notePath);
    setRemovedImages((q) => q.filter((r) => r.imagePath !== imagePath));
    showToast(`Image moved to “${snapshot?.notes[notePath]?.title ?? notePath}”`);
  };

  const handleDeleteRemovedImage = async (imagePath: string) => {
    const snap = await window.osmium.deleteImagePermanently(imagePath);
    setSnapshot(snap);
    setRefreshToken((n) => n + 1);
    setRemovedImages((q) => q.filter((r) => r.imagePath !== imagePath));
    showToast('Image deleted');
  };

  const handleNavigateLink = async (target: string, heading?: string) => {
    if (!snapshot) return;
    const clean = target.trim().toLowerCase();
    const match = snapshot.entries.find((e) => {
      if (e.kind === 'folder') return false;
      return (
        e.path.toLowerCase() === clean ||
        e.path.toLowerCase() === `${clean}.md` ||
        e.name.toLowerCase() === clean ||
        (e.kind === 'markdown' && e.basename.toLowerCase() === clean)
      );
    });

    if (match) {
      let targetLine: number | undefined;
      if (heading && match.kind === 'markdown') {
        const note = snapshot.notes[match.path];
        const foundH = note?.headings.find(
          (h) => h.text.toLowerCase() === heading.toLowerCase()
        );
        if (foundH) targetLine = foundH.line;
      }
      if (heading && isSheetPath(match.path)) goToPlace(match.path, heading);
      await openFileTab(match.path, targetLine);
      if (heading && isMapPath(match.path)) setMapFocus({ map: match.path, what: { kind: 'place', name: heading }, at: Date.now() });
    } else {
      const folder = activeFilePath ? getPosixDirname(activeFilePath) : '';
      await handleCreateNote(folder, target.trim());
      showToast(`Created note "${target.trim()}"`);
    }
  };

  const remapTabsPath = (oldPath: string, newPath: string) => {
    setColumns((prev) =>
      prev.map((col) => {
        const nextTabs = col.tabs.map((t) => {
          if (t.path === oldPath) {
            return {
              ...t,
              id: newPath,
              path: newPath,
              title: newPath.toLowerCase().endsWith('.md')
                ? stripMdExtension(getPosixBasename(newPath))
                : getPosixBasename(newPath),
            };
          }
          if (t.path && t.path.startsWith(`${oldPath}/`)) {
            const remapped = `${newPath}/${t.path.slice(oldPath.length + 1)}`;
            return { ...t, id: remapped, path: remapped };
          }
          return t;
        });
        let nextActive = col.activeTabId;
        if (nextActive === oldPath) nextActive = newPath;
        else if (nextActive && nextActive.startsWith(`${oldPath}/`)) {
          nextActive = `${newPath}/${nextActive.slice(oldPath.length + 1)}`;
        }
        return { ...col, tabs: nextTabs, activeTabId: nextActive };
      })
    );
  };

  const handleRenameEntry = async (
    oldPath: string,
    newPath: string,
    updateLinks: boolean
  ) => {
    try {
      const nextSnap = await window.osmium.renameEntry(oldPath, newPath, updateLinks);
      setSnapshot(nextSnap);
      setRenameTarget(null);
      setRefreshToken((n) => n + 1);
      remapTabsPath(oldPath, newPath);

      const nextContents: Record<string, string> = {};
      for (const tabPath of Object.keys(fileContents)) {
        const mapped =
          tabPath === oldPath
            ? newPath
            : tabPath.startsWith(`${oldPath}/`)
              ? `${newPath}/${tabPath.slice(oldPath.length + 1)}`
              : tabPath;
        const text = await window.osmium.readFile(mapped).catch(() => null);
        if (text !== null) nextContents[mapped] = text;
      }
      setFileContents(nextContents);
      showToast(updateLinks ? 'Renamed & updated vault links' : 'Renamed');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Rename failed');
    }
  };

  const handleRenameTitleInline = async (oldPath: string, newTitle: string) => {
    const dir = getPosixDirname(oldPath);
    const newPath = dir ? `${dir}/${newTitle}.md` : `${newTitle}.md`;
    await handleRenameEntry(oldPath, newPath, true);
  };

  const handleMoveEntry = async (oldPath: string, targetFolder: string) => {
    try {
      const nextSnap = await window.osmium.moveEntry(oldPath, targetFolder, true);
      setSnapshot(nextSnap);
      setRefreshToken((n) => n + 1);

      const fileName = getPosixBasename(oldPath);
      const newPath = targetFolder ? `${targetFolder}/${fileName}` : fileName;
      remapTabsPath(oldPath, newPath);

      const nextContents: Record<string, string> = {};
      for (const tabPath of Object.keys(fileContents)) {
        const mapped =
          tabPath === oldPath
            ? newPath
            : tabPath.startsWith(`${oldPath}/`)
              ? `${newPath}/${tabPath.slice(oldPath.length + 1)}`
              : tabPath;
        const text = await window.osmium.readFile(mapped).catch(() => null);
        if (text !== null) nextContents[mapped] = text;
      }
      setFileContents(nextContents);
      showToast('Moved & updated links');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Move failed');
    }
  };

  const handleDeleteEntry = async (entry: VaultEntry) => {
    const nextSnap = await window.osmium.deleteEntry(entry.path);
    setSnapshot(nextSnap);
    setRefreshToken((n) => n + 1);
    closeTabAcrossColumns(entry.path);
    showToast(`Moved "${entry.name}" to Trash`);
  };

  /** Empty-note cleanup: move the chosen notes to the system trash. */
  const handleTrashNotes = async (paths: string[]) => {
    let last: VaultSnapshot | null = null;
    for (const p of paths) {
      try {
        closeTabAcrossColumns(p);
        last = await window.osmium.deleteEntry(p);
      } catch {
        /* already gone */
      }
    }
    if (last) setSnapshot(last);
    setRefreshToken((n) => n + 1);
    showToast(`Moved ${paths.length} empty ${paths.length === 1 ? 'note' : 'notes'} to Trash`);
  };

  const handleUpdateGraphSettings = async (nextGraph: GraphSettings) => {
    if (!snapshot) return;
    const nextConfig: VaultConfig = {
      ...snapshot.config,
      graph: nextGraph,
    };
    setSnapshot({ ...snapshot, config: nextConfig });
    await window.osmium.saveVaultConfig(nextConfig);
  };

  const handleSaveGalleryGrid = async (galleryGrid: GalleryGrid) => {
    // Use the latest config so a delayed save never overwrites newer settings.
    const cur = snapshotRef.current;
    if (!cur) return;
    const nextConfig: VaultConfig = { ...cur.config, galleryGrid };
    setSnapshot((prev) => (prev ? { ...prev, config: { ...prev.config, galleryGrid } } : prev));
    await window.osmium.saveVaultConfig(nextConfig);
  };

  const handleToggleStar = async (relPath: string) => {
    if (!snapshot) return;
    const exists = snapshot.config.starredPaths.includes(relPath);
    const nextStarred = exists
      ? snapshot.config.starredPaths.filter((p) => p !== relPath)
      : [...snapshot.config.starredPaths, relPath];
    const nextConfig: VaultConfig = { ...snapshot.config, starredPaths: nextStarred };
    setSnapshot({ ...snapshot, config: nextConfig });
    await window.osmium.saveVaultConfig(nextConfig);
  };

  const handleLinkUnlinkedMention = async (mention: UnlinkedMention) => {
    if (!snapshot) return;
    const targetNote = snapshot.notes[mention.targetPath];
    if (!targetNote) return;
    const nextSnap = await window.osmium.linkUnlinkedMention(
      mention.sourcePath,
      mention.startOffset,
      mention.endOffset,
      targetNote.title
    );
    setSnapshot(nextSnap);
    setRefreshToken((n) => n + 1);
    if (fileContents[mention.sourcePath] !== undefined) {
      await loadFileContent(mention.sourcePath);
    }
    showToast(`Linked mention in "${mention.sourceTitle}"`);
  };

  const handleSelectGraphNode = async (node: GraphNode) => {
    if (node.kind === 'note' || node.kind === 'attachment') {
      if (node.path) await openFileTab(node.path);
    } else if (node.kind === 'unresolved') {
      await handleNavigateLink(node.label);
    } else if (node.kind === 'tag') {
      setLeftOpen(true);
      setLeftTab('search');
      setSearchQuery(`tag:${node.label}`);
    }
  };

  const startResize = (side: 'left' | 'right', e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = side === 'left' ? leftWidth : rightWidth;
    const onMove = (ev: MouseEvent) => {
      const delta = ev.clientX - startX;
      if (side === 'left') {
        setLeftWidth(Math.max(200, Math.min(460, startW + delta)));
      } else {
        setRightWidth(Math.max(220, Math.min(480, startW - delta)));
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const activeParsedNote = activeFilePath ? snapshot?.notes[activeFilePath] : undefined;


  // ---------------- Claude (MCP) bridge: UI commands + approval queue ----------------
  const [mcpApprovals, setMcpApprovals] = useState<McpUiRequest[]>([]);
  const mcpViewsRef = useRef<{ chronology: () => void; strata: () => void; export: (preset: ExportPreset) => void } | null>(null);
  const mcpCtxRef = useRef({
    openFileTab,
    openBeside,
    openGalleryTab,
    openBooksTab,
    openGlobalGraphTab,
    setRightOpen,
    setViewMode,
    showToast,
    activeTab,
    columns,
    viewMode,
  });
  mcpCtxRef.current = {
    openFileTab,
    openBeside,
    openGalleryTab, openBooksTab,
    openGlobalGraphTab,
    setRightOpen,
    setViewMode,
    showToast,
    activeTab,
    columns,
    viewMode,
  };

  useEffect(() => {
    return window.osmium.onMcpUiRequest(async (req) => {
      if (req.type === 'approval' && req.approval) {
        setMcpApprovals((q) => [...q, req]);
        return;
      }
      const cmd = req.command;
      const ctx = mcpCtxRef.current;
      const reply = (payload: { ok: boolean; result?: unknown; error?: string }) =>
        void window.osmium.mcpUiRespond(req.id, payload);
      if (!cmd) return reply({ ok: false, error: 'Missing command' });
      try {
        const activePath = ctx.activeTab?.kind === 'file' ? ctx.activeTab.path ?? null : null;
        switch (cmd.kind) {
          case 'getActiveContext': {
            const ed = getEditorView(activePath);
            const sel = ed?.view.state.selection.main;
            const line = sel ? ed!.view.state.doc.lineAt(sel.head) : null;
            const result: McpActiveContext = {
              activePath,
              viewMode: ctx.viewMode,
              openTabs: ctx.columns.flatMap((c) => c.tabs.filter((t) => t.kind === 'file').map((t) => t.path ?? t.id)),
              selection:
                ed && sel && ed.path === activePath
                  ? { text: ed.view.state.sliceDoc(sel.from, sel.to), from: sel.from, to: sel.to }
                  : null,
              cursor: line && sel ? { line: line.number, column: sel.head - line.from + 1 } : null,
            };
            return reply({ ok: true, result });
          }
          case 'openNote':
            if (cmd.beside) await ctx.openBeside(cmd.path, cmd.beside);
            else await ctx.openFileTab(cmd.path);
            return reply({ ok: true });
          case 'openGraph':
            if (cmd.localPath) {
              await ctx.openFileTab(cmd.localPath);
              ctx.setRightOpen(true);
            } else {
              ctx.openGlobalGraphTab();
            }
            return reply({ ok: true });
          case 'setViewMode':
            ctx.setViewMode(cmd.mode);
            return reply({ ok: true });
          case 'openView':
            if (cmd.view === 'chronology') mcpViewsRef.current?.chronology();
            else if (cmd.view === 'strata') mcpViewsRef.current?.strata();
            else if (cmd.view === 'gallery') ctx.openGalleryTab();
            else if (cmd.view === 'books') ctx.openBooksTab();
            else if (cmd.view === 'graph') ctx.openGlobalGraphTab();
            else setShowVaultPicker(true);
            return reply({ ok: true });
          case 'openExport':
            mcpViewsRef.current?.export(cmd.preset);
            return reply({ ok: true });
          case 'openGallery':
            ctx.openGalleryTab(cmd.focusPath ?? undefined);
            return reply({ ok: true });
          case 'showMap':
            await ctx.openFileTab(cmd.path);
            if (cmd.year !== undefined) worldTime.set(cmd.year);
            if (cmd.what) setMapFocus({ map: cmd.path, what: cmd.what, at: Date.now() });
            return reply({ ok: true });
          case 'mapPicture': {
            await flushMaps();
            const { mapSnapshot } = await import('./map/mapPicture');
            return reply({ ok: true, result: await mapSnapshot(cmd.path, cmd.width, cmd.area, cmd.year ?? null) });
          }
          case 'editSheet': {
            let path = cmd.path;
            if (cmd.create) {
              const made = await window.osmium.createSheet(path, await sheetTask({ do: 'create', book: emptyBook(cmd.edits.sheet) }));
              setSnapshot(made.snapshot);
              path = made.path;
            }
            await editSheet(path, cmd.edits);
            setRefreshToken((n) => n + 1);
            return reply({ ok: true, result: { path } });
          }
          case 'prepareImage': {
            const bin = Uint8Array.from(atob(cmd.base64), (c) => c.charCodeAt(0));
            const prepared = await prepareImage(new Blob([bin]));
            let str = '';
            for (let i = 0; i < prepared.bytes.length; i += 0x8000) {
              str += String.fromCharCode(...prepared.bytes.subarray(i, i + 0x8000));
            }
            return reply({ ok: true, result: { base64: btoa(str), ext: prepared.ext } });
          }
          case 'replaceSelection':
          case 'insertAtCursor': {
            const ed = getEditorView(activePath);
            if (!ed || ed.path !== activePath) return reply({ ok: false, error: 'No editable note is focused in Nebulore (switch to Live or Source mode).' });
            const sel = ed.view.state.selection.main;
            const from = cmd.kind === 'replaceSelection' ? sel.from : sel.head;
            const to = cmd.kind === 'replaceSelection' ? sel.to : sel.head;
            ed.view.dispatch({
              changes: { from, to, insert: cmd.text },
              selection: { anchor: from + cmd.text.length },
              userEvent: 'input.claude',
              scrollIntoView: true,
            });
            return reply({ ok: true });
          }
          case 'toast':
            ctx.showToast(cmd.message.slice(0, 200));
            return reply({ ok: true });
          default:
            return reply({ ok: false, error: 'Unknown command' });
        }
      } catch (err) {
        return reply({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    });
  }, []);

  const decideMcpApproval = useCallback((decision: McpApprovalDecision) => {
    setMcpApprovals((q) => {
      const [head, ...rest] = q;
      if (head) void window.osmium.mcpUiRespond(head.id, decision);
      return rest;
    });
  }, []);


  // ----- command palette (Ctrl+P) ----------------------------------------------------------------
  const openStrata = () => {
    try {
      localStorage.setItem('osmium.chronology.mode', 'strata');
    } catch {
      /* storage unavailable */
    }
    openChronologyTab();
    window.setTimeout(() => window.dispatchEvent(new CustomEvent('osmium:chronology-mode', { detail: 'strata' })), 0);
  };
  const openChronologyList = () => {
    try {
      localStorage.setItem('osmium.chronology.mode', 'list');
    } catch {
      /* storage unavailable */
    }
    openChronologyTab();
    window.setTimeout(() => window.dispatchEvent(new CustomEvent('osmium:chronology-mode', { detail: 'list' })), 0);
  };
  mcpViewsRef.current = { chronology: openChronologyList, strata: openStrata, export: startExport };
  const closeTabs = (mode: CloseMode) => {
    if (!activeColumn?.activeTabId) return;
    const tabId = activeColumn.activeTabId;
    setColumns((prev) => dropEmpty(prev.map((c) => (c.id === activeColumn.id ? closeTabsInColumn(c, tabId, mode) : c))));
  };
  const buildCommands = (): Command[] => {
    const list: Command[] = [];
    const add = (c: Command) => list.push(c);
    const vault = Boolean(snapshot);
    if (vault) {
      add({ id: 'note.open', section: 'Notes', title: 'Open a note…', shortcut: 'Mod+O', keywords: 'quick switcher find go to file', run: () => setShowQuickSwitcher(true) });
      add({ id: 'note.new', section: 'Notes', title: 'New note…', shortcut: 'Mod+N', keywords: 'create add page template', run: () => setNewNote({ folder: '', template: 'blank' }) });
      for (const t of NOTE_TEMPLATES) {
        if (t.id === 'blank') continue;
        add({ id: `note.new.${t.id}`, section: 'Notes', title: `New ${t.name}…`, keywords: 'note template create', run: () => setNewNote({ folder: '', template: t.id }) });
      }
      add({ id: 'note.voice', section: 'Notes', title: 'New voice note', keywords: 'dictation record speech', run: () => void handleCreateVoiceNote() });
      add({ id: 'note.cleanup', section: 'Notes', title: 'Clean up empty notes…', keywords: 'delete remove tidy blank', run: () => setShowCleanup(true) });
      add({ id: 'folder.new', section: 'Notes', title: 'New folder', run: () => void handleCreateFolder() });
      add({ id: 'canvas.new', section: 'Notes', title: 'New moodboard (canvas)', keywords: 'canvas board images', run: () => void handleCreateCanvas() });
      add({ id: 'map.new', section: 'Notes', title: 'New map', keywords: 'world building land geography location draw', run: () => setNewMapIn('') });
      add({ id: 'kanban.new', section: 'Notes', title: 'New kanban board', keywords: 'tasks todo columns', run: () => void handleCreateKanban() });
      add({ id: 'sheet.new', section: 'Notes', title: 'New sheet', keywords: 'spreadsheet excel google sheets table xlsx csv cells formula', run: () => void handleCreateSheet() });
      add({ id: 'search', section: 'Notes', title: 'Search the vault', shortcut: 'Mod+Shift+F', keywords: 'find text tag', run: () => { setLeftOpen(true); setLeftTab('search'); } });
      add({ id: 'export.vault', section: 'Notes', title: 'Export the whole vault…', keywords: 'pdf word docx epub ebook print book html save as', run: () => startExport({ scope: '' }) });
      if (activeFilePath?.toLowerCase().endsWith('.md')) {
        const p = activeFilePath;
        add({ id: 'export.note', section: 'Notes', title: 'Export this note…', keywords: 'pdf word docx epub ebook print book html save as', run: () => startExport({ scope: p }) });
        add({ id: 'map.show', section: 'Notes', title: 'Show this note on the map', keywords: 'location where place world', run: () => void handleShowOnMap(p) });
        add({ id: 'note.list', section: 'Notes', title: 'Insert a list that builds itself', keywords: 'query members of guild table dataview automatic dynamic smart collection', run: () => window.dispatchEvent(new CustomEvent('osmium:add-list', { detail: { path: p } })) });
        add({ id: 'note.milestone', section: 'Time', title: 'Add a milestone to this note', keywords: '@@ date event chronology', run: () => window.dispatchEvent(new CustomEvent('osmium:add-milestone', { detail: { path: p } })) });
      }
      add({ id: 'view.graph', section: 'Views', title: 'Open the graph', shortcut: 'Mod+G', keywords: 'node graph links', run: () => openGlobalGraphTab() });
      add({ id: 'view.books', section: 'Views', title: 'Open the bookshelf', keywords: 'book novel story chapter write author library manuscript new', run: () => openBooksTab() });
      for (const b of bookActions.books.slice(0, 30)) add({ id: `book.${b.path}`, section: 'Views', title: `Write “${b.title}”`, keywords: 'book open chapter continue', run: () => void bookActions.openBook(b) });
      add({ id: 'view.gallery', section: 'Views', title: 'Open the gallery', shortcut: 'Mod+Shift+G', keywords: 'images pictures', run: () => openGalleryTab() });
      add({ id: 'view.chronology', section: 'Time', title: 'Open Chronology (list)', shortcut: 'Mod+Shift+Y', keywords: 'timeline eras gaps', run: openChronologyList });
      add({ id: 'view.strata', section: 'Time', title: 'Open Strata (3D city)', keywords: 'city 3d chronology buildings', run: openStrata });
      add({ id: 'tab.close', section: 'Tabs', title: 'Close this tab', run: () => activeColumn?.activeTabId && closeTab(activeColumn.id, activeColumn.activeTabId) });
      add({ id: 'tab.closeOthers', section: 'Tabs', title: 'Close other tabs', run: () => closeTabs('others') });
      add({ id: 'tab.closeAll', section: 'Tabs', title: 'Close all tabs', run: () => closeTabs('all') });
      add({ id: 'sync.host', section: 'Live collaboration', title: 'Start or manage a live session', keywords: 'sss sync share host collaborate', run: () => void handleClickSSS() });
    }
    add({ id: 'sync.join', section: 'Live collaboration', title: 'Join a live session…', keywords: 'sss sync invite link', run: () => setShowJoinSyncModal(true) });
    add({ id: 'profile', section: 'Live collaboration', title: 'Your profile', keywords: 'name avatar identity', run: () => setShowProfileModal(true) });
    add({ id: 'view.reading', section: 'Views', title: 'Switch between reading and editing', shortcut: 'Mod+E', keywords: 'preview read live', run: () => setViewMode((m) => (m === 'reading' ? 'live' : 'reading')) });
    add({ id: 'view.left', section: 'Views', title: 'Show or hide the left sidebar', keywords: 'files explorer panel', run: () => setLeftOpen((v) => !v) });
    add({ id: 'view.right', section: 'Views', title: 'Show or hide the right sidebar', keywords: 'backlinks outline panel', run: () => setRightOpen((v) => !v) });
    if (activeColumn.activeTabId) {
      add({ id: 'split.right', section: 'Views', title: 'Split the view: this tab on the right', shortcut: 'Mod+\\', keywords: 'side by side two tabs column vertical pane', run: () => splitView('right') });
      add({ id: 'split.down', section: 'Views', title: 'Split the view: this tab below', shortcut: 'Mod+Shift+\\', keywords: 'two tabs row horizontal stacked pane', run: () => splitView('down') });
    }
    if (columns.length > 1) add({ id: 'split.close', section: 'Views', title: 'Close this pane', keywords: 'split view unsplit', run: () => closePane(activeColumn.id) });
    add({ id: 'view.terminal', section: 'Views', title: 'Show or hide the terminal', shortcut: 'Ctrl+Backquote', keywords: 'console shell', run: () => setTerminalOpen((v) => !v) });
    const dockTerminal = (dock: TerminalDock) => {
      const next = { ...terminalLayout, dock };
      setTerminalLayout(next);
      saveTerminalLayout(next);
      setTerminalOpen(true);
    };
    add({ id: 'terminal.right', section: 'Views', title: 'Terminal on the right', keywords: 'dock move split console', run: () => dockTerminal('right') });
    add({ id: 'terminal.bottom', section: 'Views', title: 'Terminal below', keywords: 'dock move bottom split console', run: () => dockTerminal('bottom') });
    add({ id: 'terminal.left', section: 'Views', title: 'Terminal on the left', keywords: 'dock move split console', run: () => dockTerminal('left') });
    add({ id: 'ui.bigger', section: 'Views', title: 'Make the interface bigger', shortcut: 'Mod+Plus', keywords: 'zoom in scale size larger readable text', run: () => handleUpdateUiScale(stepUiScale(uiScale, 1)) });
    add({ id: 'ui.smaller', section: 'Views', title: 'Make the interface smaller', shortcut: 'Mod+-', keywords: 'zoom out scale size', run: () => handleUpdateUiScale(stepUiScale(uiScale, -1)) });
    add({ id: 'ui.reset', section: 'Views', title: 'Reset the interface size', shortcut: 'Mod+0', keywords: 'zoom scale default', run: () => handleUpdateUiScale(DEFAULT_UI_SCALE) });
    add({ id: 'zoom.in', section: 'Views', title: 'Bigger note text', shortcut: 'Mod+Alt+Plus', keywords: 'zoom in editor', run: () => void handleUpdateZoom(editorZoom + 0.1) });
    add({ id: 'zoom.out', section: 'Views', title: 'Smaller note text', shortcut: 'Mod+Alt+-', keywords: 'zoom out editor', run: () => void handleUpdateZoom(editorZoom - 0.1) });
    add({ id: 'zoom.reset', section: 'Views', title: 'Reset note text size', keywords: 'zoom editor', run: () => void handleUpdateZoom(1) });
    add({ id: 'settings', section: 'App', title: 'Settings', shortcut: 'Mod+,', keywords: 'preferences options theme', run: () => setShowSettings(true) });
    add({ id: 'settings.notes', section: 'App', title: 'Note margins, text styles and dictation', keywords: 'padding font size heading speech voice', run: () => { setSettingsTab('notes'); setShowSettings(true); } });
    if (vault) add({ id: 'start', section: 'App', title: 'Start screen', keywords: 'home welcome city points recent notes vaults', run: () => setShowVaultPicker(true) });
    add({ id: 'vault.switch', section: 'App', title: 'Open another vault…', keywords: 'switch folder', run: () => setShowVaultPicker(true) });
    add({ id: 'help.tour', section: 'Help', title: 'Take the tour', keywords: 'tutorial guide help onboarding learn', run: () => setShowTour('osmium') });
    add({ id: 'help.worldtour', section: 'Help', title: 'Take the world-building tour', keywords: 'tutorial guide help maps strata chronology stamps', run: () => setShowTour('world') });
    add({ id: 'help.whatsnew', section: 'Help', title: "What's new", keywords: 'changelog release notes', run: () => setShowWhatsNew(true) });
    add({ id: 'help.updates', section: 'Help', title: 'Check for updates', run: () => void window.osmium.checkForUpdates() });
    add({ id: 'palette', section: 'Help', title: 'Command palette', shortcut: 'Mod+P', keywords: 'commands', run: () => setShowPalette(true) });
    return list;
  };

  const noteCount = useMemo(() => Object.keys(snapshot?.notes ?? {}).length, [snapshot?.notes]);
  const graphColors = snapshot?.config.graph;
  const noteColor = useMemo(() => {
    const seen = new WeakMap<object, string | undefined>();
    return (path: string): string | undefined => {
      const note = snapshot?.notes[path];
      if (!note || !graphColors) return undefined;
      if (!seen.has(note)) seen.set(note, noteGraphColor(note, graphColors));
      const hex = seen.get(note);
      return hex && shownColor(hex);
    };
  }, [snapshot?.notes, graphColors, resolvedTheme]);

  // The start screen (0.17). It stays mounted a moment longer to fade out over the app.
  const startVisible = booting || showVaultPicker;
  const [startLingers, setStartLingers] = useState(true);
  if (startVisible && !startLingers) setStartLingers(true);
  useEffect(() => {
    if (startVisible) return;
    const t = setTimeout(() => setStartLingers(false), motionAllowed() ? 320 : 0);
    return () => clearTimeout(t);
  }, [startVisible]);
  const closeStart = useCallback(() => setShowVaultPicker(false), []);
  const cityTheme = `${resolvedTheme.preset.id}${resolvedTheme.colors.textPrimary}${resolvedTheme.appearance.style}`;
  const vaultPath = snapshot?.vaultPath;
  const emptyPane = columns.some((c) => !c.activeTabId);
  const [city, setCity] = useState<CityTower[]>(() => unpackCity(localStorage.getItem(CITY_KEY)));
  useEffect(() => {
    if (!snapshot) return;
    // Drawn when it is on screen, and kept (without names) for the next start.
    const t = setTimeout(
      () => {
        const next = buildCity({ notes: snapshot.notes, links: snapshot.backlinksByTarget, chronology: chronologyIndex, color: noteColor });
        if (startVisible || emptyPane) setCity(next);
        try {
          localStorage.setItem(CITY_KEY, packCity(next));
        } catch {
          // Only the next start's first moments miss it.
        }
      },
      startVisible || emptyPane ? 0 : 4000
    );
    return () => clearTimeout(t);
    // Not on every save: the vault, its dates or what is on screen changed.
  }, [vaultPath, startVisible, emptyPane, chronologyIndex === null, cityTheme]);

  return (
    <div className="app-shell">
      {(startVisible || startLingers) && (
        <StartScreen
          booting={booting}
          leaving={!startVisible}
          phase={bootPhase}
          status={updaterStatus}
          appConfig={appConfig}
          snapshot={snapshot}
          city={city.length ? city : DEFAULT_CITY}
          noteColor={noteColor}
          themeKey={cityTheme}
          onClose={closeStart}
          onOpenNote={(path) => {
            closeStart();
            void openFileTab(path);
          }}
          onOpenExisting={() => void handleOpenExistingVault()}
          onCreateVault={(kind, examples) => void handleCreateVault(kind, examples)}
          onJoinSync={() => {
            if (snapshot) closeStart();
            setPendingSyncLinkUrl(null);
            setShowJoinSyncModal(true);
          }}
          onOpenRecent={(path) => void handleOpenRecentVault(path)}
          onShowOnStart={(startScreen) => {
            setAppConfig((prev) => ({ ...prev, startScreen }));
            void window.osmium.saveAppConfig({ startScreen });
          }}
        />
      )}

      {/* Titlebar */}
      {/* Menus stay outside the title bar: on Windows, everything inside it drags the window instead of taking clicks. */}
      {tagPopover && snapshot && (
        <TagNotesPopover
          tag={tagPopover.tag}
          x={tagPopover.x}
          y={tagPopover.y}
          notes={snapshot.notes}
          onOpen={(p) => void openFileTab(p)}
          onSearch={(tag) => {
            setLeftOpen(true);
            setLeftTab('search');
            setSearchQuery(`tag:#${tag}`);
          }}
          onClose={() => setTagPopover(null)}
        />
      )}

      {tabMenu &&
        (() => {
          const col = columns.find((c) => c.id === tabMenu.colId);
          const idx = col ? col.tabs.findIndex((t) => t.id === tabMenu.tabId) : -1;
          if (!col || idx < 0) return null;
          const run = (mode: CloseMode | 'this') => {
            setTabMenu(null);
            if (mode === 'this') closeTab(col.id, tabMenu.tabId);
            else setColumns((prev) => dropEmpty(prev.map((c) => (c.id === col.id ? closeTabsInColumn(c, tabMenu.tabId, mode) : c))));
          };
          return (
            <>
              <div className="tab-menu-backdrop" onMouseDown={() => setTabMenu(null)} onContextMenu={(e) => { e.preventDefault(); setTabMenu(null); }} />
              <div
                className="context-menu"
                role="menu"
                style={{ left: Math.min(tabMenu.x, window.innerWidth - 210), top: Math.min(tabMenu.y, window.innerHeight - 260) }}
              >
                {(['right', 'down'] as const).map((side) => (
                  <button
                    key={side}
                    className="context-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setTabMenu(null);
                      splitAt(col.id, tabMenu.tabId, col.id, side);
                    }}
                  >
                    {side === 'right' ? 'Show on the right' : 'Show below'}
                  </button>
                ))}
                <hr className="context-menu-line" />
                <button className="context-menu-item" role="menuitem" onClick={() => run('this')}>Close</button>
                {col.tabs.length > 1 && (
                  <button className="context-menu-item" role="menuitem" onClick={() => run('others')}>Close other tabs</button>
                )}
                {idx > 0 && (
                  <button className="context-menu-item" role="menuitem" onClick={() => run('left')}>Close tabs on the left</button>
                )}
                {idx < col.tabs.length - 1 && (
                  <button className="context-menu-item" role="menuitem" onClick={() => run('right')}>Close tabs on the right</button>
                )}
                <button className="context-menu-item" role="menuitem" onClick={() => run('all')}>Close all tabs</button>
              </div>
            </>
          );
        })()}

      <div className="titlebar">
        <div className="titlebar-side">
          <Brand size={24} className="titlebar-logo" />
          <button
            className="icon-btn titlebar-interactive"
            onClick={() => setLeftOpen((v) => !v)}
            title="Show or hide the files"
            aria-label="Show or hide the files"
          >
            <PanelLeft size={16} />
          </button>
          <button className="titlebar-vault titlebar-interactive" onClick={() => setShowVaultPicker(true)} title="Start screen, recent notes and other vaults">
            <span>{snapshot ? snapshot.vaultName : 'Open a vault'}</span>
            <ChevronDown size={14} color="var(--text-muted)" />
          </button>
          {toast && (
            <div className="titlebar-toast" role="status">
              {toast}
            </div>
          )}
        </div>
        {snapshot && (
          <button
            className="titlebar-search titlebar-interactive"
            aria-label="Search or run a command"
            onClick={() => setShowPalette(true)}
          >
            <Search size={15} />
            <span>Search or run a command</span>
            <kbd>{shortcutKeys('Mod+P').join(' ')}</kbd>
          </button>
        )}

        <div className="titlebar-side end">
        <UpdatePill status={updaterStatus} onOpenDetails={() => setShowSettings(true)} />

        <span className="titlebar-brand" aria-label="Made by Soul Render Studios">
          Soul Render Studios
        </span>
        <AboutMenu
          version={updaterStatus.currentVersion}
          onShowWhatsNew={() => setShowWhatsNew(true)}
          onShowTour={() => setShowTour('osmium')}
          onShowPalette={() => setShowPalette(true)}
        />

        {snapshot && syncState.mode !== 'hosting' && (syncState.pendingChanges?.length ?? 0) > 0 && (
          <button
            className="sync-status-pill titlebar-interactive warn"
            style={{ marginRight: 6 }}
            onClick={() => {
              setSyncModalTab('review');
              setShowSyncModal(true);
            }}
            title="Collaborator changes are waiting for your approval"
          >
            <span>{syncState.pendingChanges!.length} to review</span>
          </button>
        )}
        {snapshot && syncState.mode !== 'idle' && (
          <button
            className={`sync-status-pill titlebar-interactive ${
              syncState.mode === 'hosting' || syncState.mode === 'connected'
                ? 'live'
                : syncState.mode === 'connecting' || syncState.mode === 'reconnecting'
                  ? 'warn'
                  : 'danger'
            }`}
            style={{ marginRight: 6 }}
            onClick={() => setShowSyncModal(true)}
            title={syncState.errorMessage || 'Open the live session window'}
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: 'currentColor',
              }}
            />
            <span>
              {syncState.mode === 'hosting'
                ? `Hosting • ${syncState.peers.length} peer${syncState.peers.length === 1 ? '' : 's'}${
                    syncState.joinRequests?.length ? ` • ${syncState.joinRequests.length} waiting to join` : ''
                  }${syncState.pendingChanges?.length ? ` • ${syncState.pendingChanges.length} to review` : ''}`
                : syncState.mode === 'connected'
                  ? `Synced • ${syncState.myAccess === 'view' ? 'View only' : 'Live'} (${syncState.peers.length})`
                  : syncState.mode === 'connecting'
                    ? syncState.joinStatus === 'waiting-approval'
                      ? 'Waiting for the host to let you in…'
                      : 'Connecting Sync...'
                    : syncState.mode === 'offline'
                      ? 'Sync Stopped / Offline'
                      : 'Sync Error'}
            </span>
          </button>
        )}

        {snapshot && syncState.mode === 'idle' && (
          <button
            className="share-btn sss-share titlebar-interactive"
            title={
              syncState.isMasterOfVault
                ? 'Start a live session and get an invite link'
                : syncState.needsOwnershipClaim
                  ? 'Set up live sessions for this vault'
                  : 'About live sessions for this vault'
            }
            onClick={() => void handleClickSSS()}
          >
            Share live
          </button>
        )}

        <button
          className="icon-btn titlebar-interactive"
          onClick={() => setRightOpen((v) => !v)}
          title="Show or hide links, graph and outline"
          aria-label="Show or hide links, graph and outline"
        >
          <PanelRight size={16} />
        </button>
        </div>
      </div>

      {/* Main Body */}
      <div className="workspace-body">
        {/* Left Ribbon */}
        <nav className="ribbon" aria-label="Views">
          <button
            className={`ribbon-btn ${activeTab?.kind === 'graph' ? 'active' : ''}`}
            title="Graph (Ctrl+G)"
            aria-label="Graph"
            onClick={() => snapshot && openGlobalGraphTab()}
          >
            <GitFork size={18} />
          </button>
          <button
            className={`ribbon-btn ${activeTab?.kind === 'chronology' ? 'active' : ''}`}
            title="Chronology and Strata (Ctrl+Shift+Y)"
            aria-label="Chronology and Strata"
            onClick={() => snapshot && openChronologyTab()}
          >
            <CalendarClock size={18} />
          </button>
          <button
            className={`ribbon-btn ${activeTab?.kind === 'gallery' ? 'active' : ''}`}
            title="Gallery of the vault's images (Ctrl+Shift+G)"
            aria-label="Gallery"
            onClick={() => snapshot && openGalleryTab()}
          >
            <Images size={18} />
          </button>
          <button
            className={`ribbon-btn ${activeTab?.kind === 'books' ? 'active' : ''}`}
            title="Books"
            aria-label="Books"
            onClick={() => snapshot && openBooksTab()}
          >
            <LibraryBig size={18} />
          </button>
          <div className="ribbon-gap" />
          <button
            className="ribbon-btn"
            title="New Voice Note"
            aria-label="New Voice Note"
            onClick={() => snapshot && void handleCreateVoiceNote()}
          >
            <Mic size={18} />
          </button>
          <button
            className={`ribbon-btn ${terminalOpen ? 'active' : ''}`}
            title="Terminal in this vault's folder (Ctrl+`)"
            aria-label="Terminal"
            onClick={() => setTerminalOpen((v) => !v)}
          >
            <SquareTerminal size={18} />
          </button>
          <div style={{ flex: 1 }} />
          <button
            className="ribbon-btn"
            title={appConfig.userProfile ? `Your profile: ${appConfig.userProfile.displayName}` : 'Set up your profile'}
            aria-label="Your profile"
            onClick={() => {
              setProfilePromptReason(undefined);
              setShowProfileModal(true);
            }}
          >
            {appConfig.userProfile ? (
              <span
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: '50%',
                  background: appConfig.userProfile.avatarColor,
                  color: '#fff',
                  fontSize: 11,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {appConfig.userProfile.initials}
              </span>
            ) : (
              <UserCheck size={18} />
            )}
          </button>
          <button className="ribbon-btn" title="Settings (Ctrl+,)" aria-label="Settings" onClick={() => setShowSettings(true)}>
            <Settings size={18} />
          </button>
        </nav>

        {/* Left Sidebar */}
        {leftOpen && snapshot && (
          <>
            <aside className="sidebar" style={{ width: leftWidth }}>
              <div className="sidebar-tabs">
                <button
                  className={`sidebar-tab ${leftTab === 'files' ? 'active' : ''}`}
                  onClick={() => setLeftTab('files')}
                  title="File Explorer"
                >
                  <FolderTree size={14} />
                </button>
                <button
                  className={`sidebar-tab ${leftTab === 'search' ? 'active' : ''}`}
                  onClick={() => setLeftTab('search')}
                  title="Search Vault"
                >
                  <Search size={14} />
                </button>
                <button
                  className={`sidebar-tab ${leftTab === 'tags' ? 'active' : ''}`}
                  onClick={() => setLeftTab('tags')}
                  title="Tags"
                >
                  <Hash size={14} />
                </button>
                <button
                  className={`sidebar-tab ${leftTab === 'starred' ? 'active' : ''}`}
                  onClick={() => setLeftTab('starred')}
                  title="Starred Notes"
                >
                  <Star size={14} />
                </button>
              </div>

              {leftTab === 'files' && (
                <FileExplorer
                  tree={snapshot.tree}
                  activePath={activeFilePath}
                  sortMode={sortMode}
                  onSortChange={setSortMode}
                  onOpenFile={(p) => void openFileTab(p)}
                  onOpenBeside={(p) => void openBeside(p)}
                  onCreateNote={(dir) => startNewNote(dir)}
                  onCreateFolder={(dir) => void handleCreateFolder(dir)}
                  onCreateCanvas={(dir) => void handleCreateCanvas(dir)}
                  onCreateMap={setNewMapIn}
                  onCreateSheet={(dir) => void handleCreateSheet(dir)}
                  onExport={(path) => startExport({ scope: path })}
                  onCreateKanban={(dir) => void handleCreateKanban(dir)}
                  onRenameRequest={(entry) => setRenameTarget(entry)}
                  onMoveEntry={(oldP, dir) => void handleMoveEntry(oldP, dir)}
                  onDeleteEntry={(entry) => void handleDeleteEntry(entry)}
                  onRevealEntry={(entry) => void window.osmium.revealInExplorer(entry.path)}
                  noteColor={noteColor}
                />
              )}

              {leftTab === 'search' && (
                <SearchPanel
                  query={searchQuery}
                  entries={snapshot.entries}
                  allTags={snapshot.allTags}
                  notes={snapshot.notes}
                  onQueryChange={setSearchQuery}
                  onOpenNote={(p) => void openFileTab(p)}
                />
              )}

              {leftTab === 'tags' && (
                <TagsPanel
                  tags={snapshot.allTags}
                  onSelectTag={(tag) => {
                    setLeftTab('search');
                    setSearchQuery(`tag:#${tag}`);
                  }}
                />
              )}

              {leftTab === 'starred' && (
                <div style={{ flex: 1, overflowY: 'auto', padding: 8 }}>
                  <div
                    style={{
                      fontSize: 12,
                      color: 'var(--text-muted)',
                      padding: '4px 6px 8px',
                    }}
                  >
                    Starred ({snapshot.config.starredPaths.length})
                  </div>
                  {snapshot.config.starredPaths.length === 0 ? (
                    <div style={{ padding: 12, color: 'var(--text-muted)', fontSize: 13 }}>
                      Click the star icon on any note to bookmark it here.
                    </div>
                  ) : (
                    snapshot.config.starredPaths.map((p) => (
                      <button
                        key={p}
                        className="tree-row"
                        style={{ margin: 0, width: '100%' }}
                        onClick={() => void openFileTab(p)}
                      >
                        <Star
                          size={13}
                          color="var(--accent-amber)"
                          fill="var(--accent-amber)"
                        />
                        <span>{stripMdExtension(getPosixBasename(p))}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
              <div className="sidebar-foot">
                {noteCount.toLocaleString()} {noteCount === 1 ? 'note' : 'notes'}
              </div>
            </aside>
            <div className="resize-handle" onMouseDown={(e) => startResize('left', e)} />
          </>
        )}

        {/* The panes of the split view: beside and below each other (panes.ts) */}
        <div className={`center-column${terminalOpen ? ` term-${terminalLayout.dock}` : ''}`}>
        <main
          ref={panesRef}
          className={`center-pane${columns.length > 1 ? ' split' : ''}`}
        >
          {!snapshot ? (
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--text-muted)',
              }}
            >
              Open or create a local vault to begin.
            </div>
          ) : (
            columns.map((col) => {
              const colTab = col.tabs.find((t) => t.id === col.activeTabId) ?? null;
              const colFilePath = colTab?.kind === 'file' ? colTab.path ?? null : null;
              const colEntry = colFilePath
                ? snapshot.entries.find((e) => e.path === colFilePath)
                : undefined;
              const colParsedNote = colFilePath ? snapshot.notes[colFilePath] : undefined;
              const isFocusedCol = col.id === activeColumnId;
              const at = placed.boxes.find((b) => b.id === col.id)!;
              const last = { x: at.x + at.w > 0.999, y: at.y + at.h > 0.999 };
              const gap = { l: at.x > 0.001 ? 3 : 0, r: last.x ? 0 : 3, t: at.y > 0.001 ? 3 : 0, b: last.y ? 0 : 3 };

              return (
                <div
                  key={col.id}
                  className={`pane-column${isFocusedCol ? ' focused' : ''}${columns.length > 1 ? ' split' : ''}${last.y ? '' : ' above'}`}
                  // Also when what was pressed keeps the event to itself (a sheet, a map).
                  onPointerDownCapture={() => setActiveColumnId(col.id)}
                  style={{
                    left: `calc(${at.x * 100}% + ${gap.l}px)`, top: `calc(${at.y * 100}% + ${gap.t}px)`,
                    width: `calc(${at.w * 100}% - ${gap.l + gap.r}px)`, height: `calc(${at.h * 100}% - ${gap.t + gap.b}px)`,
                  }}
                >
                  {/* Column Tab Bar */}
                  <div className="tab-strip">
                  <TabBar
                    activeId={col.activeTabId}
                    onDragOver={(e) => {
                      // Dropping past the last tab puts it at the end.
                      if (!dragTab.current || (e.target as HTMLElement).closest('.tab-item')) return;
                      e.preventDefault();
                      setDropMark({ colId: col.id, index: col.tabs.length });
                    }}
                    onDrop={(e) => {
                      const d = dragTab.current;
                      if (!d || (e.target as HTMLElement).closest('.tab-item')) return;
                      e.preventDefault();
                      setColumns((prev) => dropEmpty(moveTab(prev, d.colId, d.tabId, col.id, col.tabs.length)));
                      setActiveColumnId(col.id);
                      dragTab.current = null;
                      setDropMark(null);
                    }}
                  >
                    {col.tabs.map((tab, tabIdx) => {
                      const isActive = tab.id === col.activeTabId;
                      const markBefore = dropMark?.colId === col.id && dropMark.index === tabIdx;
                      const markAfter =
                        dropMark?.colId === col.id && dropMark.index === col.tabs.length && tabIdx === col.tabs.length - 1;
                      return (
                        <div
                          key={tab.id}
                          className={`tab-item ${isActive ? 'active' : ''}${markBefore ? ' drop-before' : ''}${markAfter ? ' drop-after' : ''}`}
                          draggable
                          onDragStart={(e) => {
                            dragTab.current = { colId: col.id, tabId: tab.id };
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('application/x-osmium-tab', tab.id);
                            // Changing the page while a drag begins would end it.
                            setTimeout(() => dragTab.current && setDragging(true), 0);
                          }}
                          onDragEnd={() => {
                            dragTab.current = null;
                            setDropMark(null);
                            setDragging(false);
                          }}
                          onDragOver={(e) => {
                            if (!dragTab.current) return;
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'move';
                            const r = e.currentTarget.getBoundingClientRect();
                            const index = e.clientX < r.left + r.width / 2 ? tabIdx : tabIdx + 1;
                            if (dropMark?.colId !== col.id || dropMark.index !== index) setDropMark({ colId: col.id, index });
                          }}
                          onDrop={(e) => {
                            const d = dragTab.current;
                            if (!d) return;
                            e.preventDefault();
                            e.stopPropagation();
                            const r = e.currentTarget.getBoundingClientRect();
                            const index = e.clientX < r.left + r.width / 2 ? tabIdx : tabIdx + 1;
                            setColumns((prev) => dropEmpty(moveTab(prev, d.colId, d.tabId, col.id, index)));
                            setActiveColumnId(col.id);
                            dragTab.current = null;
                            setDropMark(null);
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setTabMenu({ x: e.clientX, y: e.clientY, colId: col.id, tabId: tab.id });
                          }}
                          onAuxClick={(e) => {
                            // Middle-click closes, as in browsers.
                            if (e.button === 1) {
                              e.preventDefault();
                              closeTab(col.id, tab.id);
                            }
                          }}
                          onClick={() => {
                            setActiveColumnId(col.id);
                            setColumns((prev) =>
                              prev.map((c) =>
                                c.id === col.id ? { ...c, activeTabId: tab.id } : c
                              )
                            );
                          }}
                        >
                          <span className="tab-title">{tab.title}</span>
                          <span
                            className="tab-close"
                            onClick={(e) => {
                              e.stopPropagation();
                              closeTab(col.id, tab.id);
                            }}
                          >
                            <X size={12} />
                          </span>
                        </div>
                      );
                    })}
                  </TabBar>
                    <MenuButton title="Split the view" align="right" icon={<Columns2 size={14} />}>
                      {(close) => (
                        <>
                          {(['right', 'down'] as const).map((side) => (
                            <MenuItem
                              key={side}
                              icon={side === 'right' ? <Columns2 size={14} /> : <Rows2 size={14} />}
                              disabled={!col.activeTabId || !maySplit(columns, col.id, side)}
                              onPick={() => {
                                close();
                                splitAt(col.id, col.activeTabId, col.id, side);
                              }}
                            >
                              {side === 'right' ? 'Show this tab on the right' : 'Show this tab below'}
                            </MenuItem>
                          ))}
                        </>
                      )}
                    </MenuButton>
                    {columns.length > 1 && (
                      <button className="icon-btn" title="Close this pane" aria-label="Close this pane" onClick={() => closePane(col.id)}>
                        <X size={13} />
                      </button>
                    )}
                  </div>

                  {/* Column Active Content */}
                  <div className="pane-sheet">
                  {dragging && (
                    <PaneDrop
                      onOver={() => setDropMark(null)}
                      onDrop={(side) => {
                        const d = dragTab.current;
                        dragTab.current = null;
                        setDragging(false);
                        setDropMark(null);
                        if (!d) return;
                        if (side !== 'middle') {
                          const from = columns.find((c) => c.id === d.colId);
                          // The only tab of a pane dropped on its own edge would change nothing.
                          if (d.colId !== col.id || (from?.tabs.length ?? 0) > 1) splitAt(d.colId, d.tabId, col.id, side);
                        } else if (d.colId !== col.id) {
                          setColumns((prev) => dropEmpty(moveTab(prev, d.colId, d.tabId, col.id, col.tabs.length)));
                          setActiveColumnId(col.id);
                        }
                      }}
                    />
                  )}
                  <ErrorBoundary key={colTab?.id ?? 'none'} onRecover={() => showToast('This view had a problem and was started again.')}>
                  {!colTab ? (
                    <div className="empty-pane">
                      <VaultCloud city={city} place="center" onPick={(path) => void openFileTab(path, undefined, col.id)} themeKey={cityTheme} />
                      <div>
                        <h2>{snapshot.vaultName}</h2>
                        <p>Pick a tower to open its note, or start a new one.</p>
                        <button className="low-btn primary" onClick={() => startNewNote()}>
                          New note
                        </button>
                        <button className="low-btn" onClick={() => setShowQuickSwitcher(true)}>
                          Open a note
                        </button>
                      </div>
                    </div>
                  ) : colTab.kind === 'chronology' ? (
                    <ChronologyView
                      index={chronologyIndex}
                      notes={snapshot.notes}
                      chronology={snapshot.config.chronology}
                      readOnly={syncState.mode === 'connected' && syncState.myAccess === 'view'}
                      onOpenNote={(p, line) => void openFileTab(p, line)}
                      onToast={showToast}
                      onSnapshot={setSnapshot}
                      renderStrata={() => (
                        <React.Suspense fallback={<div className="strata-view" />}>
                          <StrataView
                            index={chronologyIndex}
                            snapshot={snapshot}
                            graphSettings={snapshot.config.graph}
                            chronology={snapshot.config.chronology}
                            readOnly={syncState.mode === 'connected' && syncState.myAccess === 'view'}
                            isGuest={syncState.mode === 'connected'}
                            onOpenNote={(p, line) => void openFileTab(p, line)}
                            onToast={showToast}
                            onSnapshot={setSnapshot}
                          />
                        </React.Suspense>
                      )}
                    />
                  ) : colTab.kind === 'books' ? (
                    <BooksView
                      books={bookActions.books}
                      entries={snapshot.entries}
                      author={appConfig.userProfile?.displayName ?? ''}
                      readOnly={syncState.mode === 'connected' && syncState.myAccess === 'view'}
                      onOpen={(b) => void bookActions.openBook(b)}
                      onCreate={bookActions.createBook}
                      onUpdate={bookActions.updateBook}
                      onExport={(b) => startExport(bookActions.exportPreset(b))}
                    />
                  ) : colTab.kind === 'gallery' ? (
                    <GalleryView
                      entries={snapshot.entries}
                      notes={snapshot.notes}
                      backlinksByTarget={snapshot.backlinksByTarget}
                      grid={snapshot.config.galleryGrid}
                      onSaveGrid={(galleryGrid) => void handleSaveGalleryGrid(galleryGrid)}
                      onOpenNote={(p, line) => void openFileTab(p, line)}
                      onOpenMap={(p) => void openFileTab(p)}
                      onSnapshot={syncState.mode === 'connected' && syncState.myAccess === 'view' ? undefined : setSnapshot}
                      onToast={showToast}
                      focusRequest={galleryFocus}
                      renderLocalGraph={(notePath) => (
                        <GraphView
                          settings={snapshot.config.graph}
                          activeNotePath={notePath}
                          entries={snapshot.entries}
                          allTags={snapshot.allTags}
                          notes={snapshot.notes}
                          themeColors={resolvedTheme.colors}
                          hoverPreviewEnabled={false}
                          isLocal
                          compact
                          refreshToken={refreshToken}
                          onUpdateSettings={(next) => void handleUpdateGraphSettings(next)}
                          onSelectNode={(node) => void handleSelectGraphNode(node)}
                        />
                      )}
                    />
                  ) : colTab.kind === 'graph' ? (
                    <GraphView
                      settings={snapshot.config.graph}
                      activeNotePath={activeFilePath}
                      entries={snapshot.entries}
                      allTags={snapshot.allTags}
                      notes={snapshot.notes}
                      themeColors={resolvedTheme.colors}
                      hoverPreviewEnabled={graphNodeHoverPreview}
                      refreshToken={refreshToken}
                      onUpdateSettings={(next) => void handleUpdateGraphSettings(next)}
                      onSelectNode={(node) => void handleSelectGraphNode(node)}
                    />
                  ) : colTab.path && colTab.path.toLowerCase().endsWith('.kanban') ? (
                    <KanbanBoard
                      boardPath={colTab.path}
                      rawContent={fileContents[colTab.path] ?? '{}'}
                      entries={snapshot.entries}
                      localProfile={appConfig.userProfile ?? null}
                      onSaveBoard={(json) => handleContentChange(colTab.path!, json)}
                      onCreateNoteForCard={async (initialTitle) => {
                        const dir = getPosixDirname(colTab.path!);
                        const rel = dir ? `${dir}/${initialTitle}.md` : `${initialTitle}.md`;
                        const res = await window.osmium.createNote(rel, `# ${initialTitle}\n\n`);
                        setSnapshot(res.snapshot);
                        setRefreshToken((n) => n + 1);
                        return res.path;
                      }}
                      onRenameVaultFile={async (oldPath, newPath) => {
                        await handleRenameEntry(oldPath, newPath, true);
                        return newPath;
                      }}
                      onOpenFile={(p) => void openFileTab(p, undefined, col.id)}
                    />
                  ) : colTab.path && colTab.path.toLowerCase().endsWith('.canvas') ? (
                    <MoodboardCanvas
                      canvasPath={colTab.path}
                      rawContent={fileContents[colTab.path] ?? '{}'}
                      entries={snapshot.entries}
                      key={colTab.path}
                      notes={snapshot.notes}
                      backlinks={snapshot.backlinksByTarget}
                      live={syncState.mode === 'hosting' || syncState.mode === 'connected'}
                      readOnly={syncState.mode === 'connected' && syncState.myAccess === 'view'}
                      profile={appConfig.userProfile ?? null}
                      onToast={showToast}
                      onSave={async (json) => {
                        const p = colTab.path!;
                        setFileContents((prev) => (p in prev ? { ...prev, [p]: json } : prev));
                        setSnapshot(await window.osmium.writeFile(p, json));
                        setRefreshToken((n) => n + 1);
                      }}
                      onPasteImages={(files) => handleAddImages(colTab.path!, files)}
                      onCreateNote={async (title, text) => {
                        const dir = getPosixDirname(colTab.path!);
                        const res = await window.osmium.createNote(dir ? `${dir}/${title}.md` : `${title}.md`, text);
                        setSnapshot(res.snapshot);
                        setRefreshToken((n) => n + 1);
                        return res.path;
                      }}
                      renderGraph={(files) => (
                        <GraphView
                          settings={snapshot.config.graph}
                          activeNotePath={files[0] ?? null}
                          localCenters={files}
                          entries={snapshot.entries}
                          allTags={snapshot.allTags}
                          notes={snapshot.notes}
                          themeColors={resolvedTheme.colors}
                          hoverPreviewEnabled={graphNodeHoverPreview}
                          isLocal
                          refreshToken={refreshToken}
                          onUpdateSettings={(next) => void handleUpdateGraphSettings(next)}
                          onSelectNode={(node) => void handleSelectGraphNode(node)}
                        />
                      )}
                      onImportImage={async (absPath) => {
                        const res = await window.osmium.importExternalFile(absPath, 'Assets');
                        setSnapshot(res.snapshot);
                        return res.path;
                      }}
                      onOpenNote={(p) => void openFileTab(p, undefined, col.id)}
                    />
                  ) : colTab.path && isMapPath(colTab.path) ? (
                    <React.Suspense fallback={null}>
                      <MapView
                        key={colTab.path}
                        path={colTab.path}
                        entries={snapshot.entries}
                        notes={snapshot.notes}
                        live={syncState.mode === 'hosting' || syncState.mode === 'connected'}
                        readOnly={syncState.mode === 'connected' && syncState.myAccess === 'view'}
                        profile={appConfig.userProfile ?? null}
                        focus={mapFocus?.map === colTab.path ? mapFocus : null}
                        onSnapshot={setSnapshot}
                        onToast={showToast}
                        onOpenNote={(p) => void openFileTab(p, undefined, col.id)}
                        onCreateNote={async (title, folder) => {
                          const name = safeNoteName(title) || 'New note';
                          const res = await window.osmium.createNote(folder ? `${folder}/${name}.md` : `${name}.md`, `# ${name}\n\n`);
                          setSnapshot(res.snapshot);
                          setRefreshToken((n) => n + 1);
                          return res.path;
                        }}
                      />
                    </React.Suspense>
                  ) : colTab.path && isSheetPath(colTab.path) ? (
                    <React.Suspense fallback={null}>
                      <SheetView
                        key={colTab.path}
                        path={colTab.path}
                        live={syncState.mode === 'hosting' || syncState.mode === 'connected'}
                        readOnly={syncState.mode === 'connected' && syncState.myAccess === 'view'}
                        profile={appConfig.userProfile ?? null}
                        onReveal={(p) => void window.osmium.revealInExplorer(p)}
                        onCreated={(p) => void openFileTab(p, undefined, col.id)}
                        onToast={showToast}
                      />
                    </React.Suspense>
                  ) : colTab.path && colEntry?.kind === 'attachment' ? (
                    <AttachmentViewer
                      entry={colEntry}
                      onReveal={(p) => void window.osmium.revealInExplorer(p)}
                    />
                  ) : colTab.path ? (
                    <NoteWorkspace
                      book={bookActions.byChapter.get(colTab.path) ?? null}
                      bookActions={bookActions}
                      bookPage={bookPage}
                      onBookPage={(next) => updateNoteLook({ bookPage: next })}
                      onShowShelf={openBooksTab}
                      onExportBook={(b) => startExport(bookActions.exportPreset(b))}
                      focused={pageOnly !== null}
                      onFocused={focusPage}
                      onAddImages={handleAddImages}
                      onAddSheet={handleAddSheet}
                      defaultFont={editorFont}
                      notePath={colTab.path}
                      content={fileContents[colTab.path] ?? ''}
                      parsedNote={colParsedNote}
                      entries={snapshot.entries}
                      notes={snapshot.notes}
                      allTags={snapshot.allTags}
                      viewMode={viewMode}
                      themeMode={resolvedTheme.mode}
                      editorZoom={editorZoom}
                      isStarred={snapshot.config.starredPaths.includes(colTab.path)}
                      scrollToLine={isFocusedCol ? scrollToLine : null}
                      openRecorder={pendingRecorderPath === colTab.path}
                      syncActive={syncIsLive}
                      readOnly={syncState.mode === 'connected' && syncState.myAccess === 'view'}
                      chronologyIndex={chronologyIndex}
                      localProfile={appConfig.userProfile ?? null}
                      isMasterOfVault={syncState.isMasterOfVault}
                      activeLocks={syncState.locksByNote[colTab.path] ?? []}
                      onLockSelection={(from, to) => {
                        void window.osmium
                          .lockSelection(colTab.path!, from, to)
                          .then(() => showToast('Selection locked for this session'))
                          .catch((err) =>
                            showToast(err instanceof Error ? err.message : 'Lock failed')
                          );
                      }}
                      onUnlockSelection={(lockId) => {
                        void window.osmium
                          .unlockSelection(colTab.path!, lockId)
                          .then(() => showToast('Selection unlocked'))
                          .catch((err) =>
                            showToast(err instanceof Error ? err.message : 'Unlock failed')
                          );
                      }}
                      onLockedEditBlocked={(lock) =>
                        showToast(`Selection locked by ${lock.ownerName}`)
                      }
                      onSyncError={(msg) => showToast(msg)}
                      onOpenHistory={(p) => setHistoryNotePath(p)}
                      onExport={(p) => startExport({ scope: p })}
                      onOpenNoteSettings={() => {
                        setSettingsTab('notes');
                        setShowSettings(true);
                      }}
                      onRecorderOpened={() => setPendingRecorderPath(null)}
                      onViewModeChange={setViewMode}
                      onZoomChange={(z) => void handleUpdateZoom(z)}
                      onToggleStar={(p) => void handleToggleStar(p)}
                      onRenameTitle={(oldP, newTitle) =>
                        void handleRenameTitleInline(oldP, newTitle)
                      }
                      onChangeContent={(next) => handleContentChange(colTab.path!, next)}
                      onNavigateLink={(t, h) => void handleNavigateLink(t, h)}
                      onOpenLocalGraph={() => setRightOpen(true)}
                    />
                  ) : null}
                  </ErrorBoundary>
                  </div>
                </div>
              );
            })
          )}
          {snapshot &&
            placed.edges.map((edge) => (
              <div
                key={`${edge.a} ${edge.b}`}
                className={`pane-edge ${edge.across ? 'across' : 'down'}`}
                role="separator"
                aria-orientation={edge.across ? 'vertical' : 'horizontal'}
                title="Drag to change the size, double-click for the same size"
                style={{ left: `${edge.x * 100}%`, top: `${edge.y * 100}%`, [edge.across ? 'height' : 'width']: `${edge.size * 100}%` }}
                onPointerDown={(e) => dragEdge(e, edge)}
                onDoubleClick={() => setColumns((prev) => moveEdge(prev, edge, edge.from + edge.span / 2))}
              />
            ))}
        </main>
        {terminalOpen && (
          <TerminalPanel
            themeKey={JSON.stringify(resolvedTheme.appearance) + resolvedTheme.preset.id + resolvedTheme.colors.bgEditor}
            layout={terminalLayout}
            onLayoutChange={(next, done) => {
              setTerminalLayout(next);
              if (done) saveTerminalLayout(next);
            }}
            onClose={() => setTerminalOpen(false)}
          />
        )}
        </div>

        {/* Right Inspector */}
        {rightOpen && snapshot && (
          <>
            <div className="resize-handle" onMouseDown={(e) => startResize('right', e)} />
            <aside className="right-sidebar" style={{ width: rightWidth }}>
              <RightInspector
                activeNotePath={activeFilePath}
                activeNote={activeParsedNote}
                entries={snapshot.entries}
                allTags={snapshot.allTags}
                notes={snapshot.notes}
                themeColors={resolvedTheme.colors}
                hoverPreviewEnabled={graphNodeHoverPreview}
                backlinks={
                  activeFilePath ? snapshot.backlinksByTarget[activeFilePath] ?? [] : []
                }
                outgoingLinks={
                  activeFilePath ? snapshot.resolvedLinksBySource[activeFilePath] ?? [] : []
                }
                graphSettings={snapshot.config.graph}
                refreshToken={refreshToken}
                onUpdateGraphSettings={(next) => void handleUpdateGraphSettings(next)}
                onOpenNote={(p, line) => void openFileTab(p, line)}
                onNavigateLink={(t, h) => void handleNavigateLink(t, h)}
                onLinkUnlinkedMention={(u) => void handleLinkUnlinkedMention(u)}
                onSelectGraphNode={(node) => void handleSelectGraphNode(node)}
                onOpenFullGraph={openGlobalGraphTab}
                writing={writingChapter}
              />
            </aside>
          </>
        )}
      </div>

      <Tooltips />
      {snapshot && <NotePeek entries={snapshot.entries} notes={snapshot.notes} backlinks={snapshot.backlinksByTarget} />}

      {/* Modals */}
      {newNote && snapshot && (
        <NewNoteModal
          folder={newNote.folder}
          initialTemplate={newNote.template}
          skipByDefault={skipTemplates}
          onSkipChange={(skip) => {
            setSkipTemplates(skip);
            try {
              localStorage.setItem('osmium.newNote.skipTemplates', skip ? '1' : '0');
            } catch {
              // Only remembered until Nebulore closes.
            }
          }}
          onCreate={(title, template) => {
            setNewNote(null);
            void handleCreateNote(newNote.folder, title, template).catch((err) =>
              showToast(err instanceof Error ? err.message : 'The note could not be created')
            );
          }}
          onClose={() => setNewNote(null)}
        />
      )}
      {showPalette && <CommandPalette commands={buildCommands()} onClose={() => setShowPalette(false)} />}
      {showTour && (
        <WelcomeTour
          key={showTour}
          tour={showTour}
          onClose={() => {
            setShowTour(false);
            void window.osmium
              .saveAppConfig({ tourSeen: true, lastSeenVersion: appConfig.lastSeenVersion ?? updaterStatus.currentVersion })
              .then(setAppConfig)
              .catch(() => undefined);
          }}
          onAction={(action) => {
            if (action === 'palette') setShowPalette(true);
            else if (action === 'strata' && snapshot) openStrata();
            else if (action === 'chronology' && snapshot) openChronologyList();
            else if (action === 'graph' && snapshot) openGlobalGraphTab();
            else if (action === 'gallery' && snapshot) openGalleryTab();
            else if (action === 'books' && snapshot) openBooksTab();
            else if (action === 'sheet' && snapshot) void handleCreateSheet();
            else if (action === 'map' && snapshot) setNewMapIn('');
          }}
        />
      )}
      {showQuickSwitcher && snapshot && (
        <QuickSwitcherModal
          entries={snapshot.entries}
          onClose={() => setShowQuickSwitcher(false)}
          onOpenEntry={(p) => void openFileTab(p)}
          onCreateNote={(title) => void handleCreateNote('', title)}
        />
      )}

      {newMapIn !== null && snapshot && (
        <React.Suspense fallback={null}>
        <NewMapDialog
          onClose={() => setNewMapIn(null)}
          onCreate={async (file, content) => {
            const res = await window.osmium.createMap(newMapIn ? `${newMapIn}/${file}.osmap` : `${file}.osmap`, content);
            setSnapshot(res.snapshot);
            setRefreshToken((n) => n + 1);
            await openFileTab(res.path);
          }}
        />
        </React.Suspense>
      )}
      {exporting && snapshot && (
        <React.Suspense fallback={null}>
          <ExportDialog
            key={JSON.stringify(exporting)}
            preset={exporting}
            entries={snapshot.entries}
            notes={snapshot.notes}
            vaultName={snapshot.vaultName}
            author={appConfig.userProfile?.displayName ?? ''}
            onFlush={flushEverything}
            onClose={() => setExporting(null)}
          />
        </React.Suspense>
      )}
      {renameTarget && (
        <RenameModal
          entry={renameTarget}
          onClose={() => setRenameTarget(null)}
          onConfirm={(newPath, updateLinks) =>
            void handleRenameEntry(renameTarget.path, newPath, updateLinks)
          }
        />
      )}

      {showSettings && (
        <SettingsModal
          themeSettings={themeSettings}
          editorZoom={editorZoom}
          graphNodeHoverPreview={graphNodeHoverPreview}
          updateFeedUrl={updateFeedUrl}
          updaterStatus={updaterStatus}
          onUpdateTheme={(next) => void handleUpdateTheme(next)}
          onUpdateZoom={(z) => void handleUpdateZoom(z)}
          uiScale={uiScale}
          onUpdateUiScale={(v) => handleUpdateUiScale(v, false)}
          onUpdateHoverPreview={(enabled) => void handleUpdateHoverPreview(enabled)}
          onUpdateFeedUrl={(url) => void handleUpdateFeedUrl(url)}

          onShowReleaseNotes={() => {
            setShowSettings(false);
            setShowWhatsNew(true);
          }}
          onClose={() => setShowSettings(false)}
          onToast={showToast}
          initialTab={settingsTab}
          notes={{
            margins: noteMargins,
            onMargins: (next) => updateNoteLook({ noteMargins: next }),
            styles: textStyles,
            onStyles: (next) => updateNoteLook({ textStyles: next, editorFont: next.body?.font ?? DEFAULT_EDITOR_FONT_ID }),
          }}
          chronology={
            snapshot
              ? {
                  index: chronologyIndex,
                  notes: snapshot.notes,
                  settings: snapshot.config.chronology,
                  readOnly: syncState.mode === 'connected' && syncState.myAccess === 'view',
                  onOpenNote: (p) => {
                    setShowSettings(false);
                    void openFileTab(p);
                  },
                  onSnapshot: setSnapshot,
                }
              : undefined
          }
        />
      )}

      {mcpApprovals[0]?.approval && (
        <McpApprovalModal
          key={mcpApprovals[0].id}
          request={mcpApprovals[0].approval}
          queued={mcpApprovals.length - 1}
          onDecide={decideMcpApproval}
        />
      )}

      {!showTour && !showWhatsNew && (
        <UpdateToast status={updaterStatus} onDetails={() => setShowSettings(true)} />
      )}

      {showWhatsNew && (
        <WhatsNew
          current={updaterStatus.currentVersion}
          seen={appConfig.lastSeenVersion}
          onClose={() => void handleCloseWhatsNew()}
        />
      )}

      {showProfileModal && (
        <ProfileModal
          existingProfile={appConfig.userProfile ?? null}
          requiredMessage={profilePromptReason}
          onSave={async (input) => {
            await handleSaveUserProfile(input);
            if (shareAfterProfile.current) setShowSyncModal(true);
            shareAfterProfile.current = false;
          }}
          onClose={() => {
            shareAfterProfile.current = false;
            setShowProfileModal(false);
            setProfilePromptReason(undefined);
          }}
        />
      )}

      {showSyncModal && (
        <SyncSessionModal
          syncState={syncState}
          userProfile={appConfig.userProfile ?? null}
          onClose={() => {
            setShowSyncModal(false);
            setSyncModalTab(undefined);
          }}
          initialTab={syncModalTab}
          onOpenProfileModal={() => {
            setProfilePromptReason(undefined);
            setShowProfileModal(true);
          }}
          onOpenJoinModal={() => {
            setShowSyncModal(false);
            setPendingSyncLinkUrl(null);
            setShowJoinSyncModal(true);
          }}
          onClaimOwnership={handleClaimOwnership}
          onForkAsOwner={handleForkAsOwner}
          onStartSession={async (enableTunnel) => {
            await window.osmium.startSyncSession({ enableTunnel });
            showToast('The live session is on');
          }}
          onStopSession={async () => {
            const after = await window.osmium.stopSyncSession();
            const left = after.pendingChanges?.length ?? 0;
            showToast(
              left > 0
                ? `The live session ended. ${left} ${left === 1 ? 'change is' : 'changes are'} waiting for your review`
                : 'The live session ended'
            );
          }}
          onDisconnect={async () => {
            await window.osmium.disconnectSyncSession();
            showToast('You left the live session');
          }}
          onEnableTunnel={async () => {
            await window.osmium.enableSyncTunnel();
          }}
          onDisableTunnel={async () => {
            await window.osmium.disableSyncTunnel();
          }}
          onUpdateSyncPrefs={async (prefs: SyncPreferences) => {
            const snap = await window.osmium.updateSyncPreferences(prefs);
            setSnapshot(snap);
          }}
          onUnlockSelection={async (notePath, lockId) => {
            await window.osmium.unlockSelection(notePath, lockId);
            showToast('Selection unlocked');
          }}
          onShowToast={showToast}
        />
      )}

      {showCleanup && snapshot && (
        <EmptyNotesModal
          notes={snapshot.notes}
          backlinksByTarget={snapshot.backlinksByTarget}
          onOpenNote={(p) => void openFileTab(p)}
          onTrash={handleTrashNotes}
          onClose={() => setShowCleanup(false)}
        />
      )}

      {removedImages.length > 0 && snapshot && (
        <RemovedImagePrompt
          key={removedImages[0].imagePath}
          item={removedImages[0]}
          remaining={removedImages.length}
          entries={snapshot.entries}
          notes={snapshot.notes}
          onMoveToNote={handleMoveRemovedImage}
          onDeletePermanently={handleDeleteRemovedImage}
          onKeep={() => setRemovedImages((q) => q.slice(1))}
        />
      )}

      {showJoinSyncModal && (
        <JoinSyncModal
          waitingForApproval={syncState.joinStatus === 'waiting-approval'}
          initialLink={pendingSyncLinkUrl}
          userProfile={appConfig.userProfile ?? null}
          onSaveProfile={handleSaveUserProfile}
          onCheckForUpdates={() => {
            setShowJoinSyncModal(false);
            setShowSettings(true);
            void window.osmium.checkForUpdates();
          }}
          onClose={() => {
            setShowJoinSyncModal(false);
            setPendingSyncLinkUrl(null);
          }}
          onConnected={async (snap) => {
            await applyVaultOpened(snap);
          }}
          onShowToast={showToast}
        />
      )}

      {historyNotePath && (
        <NoteHistoryModal
          notePath={historyNotePath}
          onClose={() => setHistoryNotePath(null)}
          onRestored={(nextContent) => {
            setFileContents((prev) => ({ ...prev, [historyNotePath]: nextContent }));
            showToast('Note restored from version history');
          }}
        />
      )}
    </div>
  );
};
