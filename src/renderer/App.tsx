import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Columns2,
  FilePlus,
  FileText,
  FolderOpen,
  FolderTree,
  GitFork,
  SquareTerminal,
  Hash,
  KanbanSquare,
  LayoutGrid,
  Link2,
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
  Eraser,
} from 'lucide-react';
import { TAG_CLICK_EVENT, type TagClickDetail } from './tags/tagEvents';
import { TagNotesPopover } from './tags/TagNotesPopover';
import { CommandPalette } from './commands/CommandPalette';
import type { Command } from './commands/commands';
import { NewNoteModal } from './components/Modals/NewNoteModal';
import { NOTE_TEMPLATES, templateContent, type TemplateId } from '../shared/noteTemplates';
import { WelcomeTour } from './tour/WelcomeTour';
import { closeTabsInColumn, moveTab, type CloseMode } from './tabOps';
import { getReleaseNoteForVersion } from '../shared/changelog';
import {
  DEFAULT_SYNC_PREFERENCES,
  getPosixBasename,
  getPosixDirname,
  stripMdExtension,
} from '../shared/constants';
import { MIN_SYNC_APP_VERSION } from '../shared/sync/syncProtocol';
import { DEFAULT_THEME_SETTINGS, isColorSafeTheme, resolveTheme } from '../shared/themes';
import { DEFAULT_EDITOR_FONT_ID, resolveFont } from '../shared/fonts';
import { applyThemeToDocument } from './theme/applyTheme';
import { setColorVision } from '../shared/colorVision';
import { cleanNoteMargins, cleanTextStyles, noteMarginVars, textStyleVars } from '../shared/textStyles';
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
import { MoodboardCanvas } from './components/Canvas/MoodboardCanvas';
import { AttachmentViewer } from './components/Editor/AttachmentViewer';
import { NoteWorkspace } from './components/Editor/NoteWorkspace';
import { GraphView } from './components/Graph/GraphView';
import { RightInspector } from './components/Inspector/RightInspector';
import { KanbanBoard } from './components/Kanban/KanbanBoard';
import { QuickSwitcherModal } from './components/Modals/QuickSwitcherModal';
import { ProfileModal } from './components/Modals/ProfileModal';
import { RenameModal } from './components/Modals/RenameModal';
import { SettingsModal } from './components/Modals/SettingsModal';
import { StartupSplash } from './components/Modals/StartupSplash';
import { VaultPickerModal } from './components/Modals/VaultPickerModal';
import { WhatsNewModal } from './components/Modals/WhatsNewModal';
import { JoinSyncModal } from './components/Sync/JoinSyncModal';
import { NoteHistoryModal } from './components/Sync/NoteHistoryModal';
import { SyncSessionModal } from './components/Sync/SyncSessionModal';
import { FileExplorer } from './components/Sidebar/FileExplorer';
import { SearchPanel } from './components/Sidebar/SearchPanel';
import { TagsPanel } from './components/Sidebar/TagsPanel';
import { McpApprovalModal } from './components/Plugins/McpApprovalModal';
import { UpdatePill } from './components/Common/UpdatePanel';
import { ImageRemovedModal as RemovedImagePrompt, type RemovedImage } from './components/Modals/ImageRemovedModal';
import { prepareImage } from './images/compressImage';
import { GalleryView } from './components/Gallery/GalleryView';
import { ChronologyView } from './components/Chronology/ChronologyView';
import { useChronology } from './components/Chronology/useChronology';
import { EmptyNotesModal } from './components/Modals/EmptyNotesModal';
import type { GalleryGrid } from '../shared/galleryGrid';
import { AboutMenu } from './components/Common/AboutMenu';
import { TerminalPanel } from './components/Terminal/TerminalPanel';
import { loadTerminalLayout, saveTerminalLayout, type TerminalDock } from './components/Terminal/terminalDock';
import { getEditorView } from './components/Editor/editorRegistry';
import type { McpActiveContext, McpApprovalDecision, McpUiRequest } from '../shared/mcp';

type LeftTab = 'files' | 'search' | 'tags' | 'starred';

interface OpenTab {
  id: string;
  kind: 'file' | 'graph' | 'gallery' | 'chronology';
  path?: string;
  title: string;
}

interface WorkspaceColumn {
  id: string;
  tabs: OpenTab[];
  activeTabId: string | null;
}

// three.js is large; load the 3D city only when someone opens it.
const StrataView = React.lazy(() =>
  import('./components/Strata/StrataView').then((m) => ({ default: m.StrataView }))
);

const GRAPH_TAB_ID = '__osmium_global_graph__';
const GALLERY_TAB_ID = '__osmium_gallery__';
const CHRONOLOGY_TAB_ID = '__osmium_chronology__';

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
  const entry = entries.find((e) => e.path === tabId);
  if (!entry || entry.kind === 'folder') return null;
  return {
    id: entry.path,
    kind: 'file',
    path: entry.path,
    title: entry.kind === 'markdown' ? entry.basename : entry.name,
  };
}

export const App: React.FC = () => {
  const [appConfig, setAppConfig] = useState<AppConfig>({
    recentVaults: [],
    lastVaultPath: null,
    theme: DEFAULT_THEME_SETTINGS,
    editorZoom: 1,
    uiScale: DEFAULT_UI_SCALE,
  });
  const [booting, setBooting] = useState(true);
  const [bootPhase, setBootPhase] = useState('Checking for updates...');
  const [updaterStatus, setUpdaterStatus] = useState<UpdaterStatus>({
    state: 'idle',
    currentVersion: '0.1.0',
  });

  const [snapshot, setSnapshot] = useState<VaultSnapshot | null>(null);
  // Chronology (0.12): lifespans, eras and milestones, rebuilt from notes as they change.
  const chronologyIndex = useChronology(snapshot?.notes, snapshot?.config.chronology);
  const snapshotRef = useRef<VaultSnapshot | null>(null);
  snapshotRef.current = snapshot;
  const [showVaultPicker, setShowVaultPicker] = useState(false);
  const [showQuickSwitcher, setShowQuickSwitcher] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [showTour, setShowTour] = useState(false);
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
  const saveNoteLookTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingNoteLook = useRef<Partial<AppConfig>>({});
  /** Shown at once, saved when the slider stops. */
  const updateNoteLook = (patch: Partial<Pick<AppConfig, 'editorFont' | 'textStyles' | 'noteMargins'>>) => {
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

  const closeTab = useCallback((colId: string, tabId: string) => {
    setColumns((prev) =>
      prev.map((col) => {
        if (col.id !== colId) return col;
        const idx = col.tabs.findIndex((t) => t.id === tabId);
        const nextTabs = col.tabs.filter((t) => t.id !== tabId);
        let nextActive = col.activeTabId;
        if (col.activeTabId === tabId) {
          const fallback = nextTabs[Math.min(idx, nextTabs.length - 1)] ?? null;
          nextActive = fallback?.id ?? null;
        }
        return { ...col, tabs: nextTabs, activeTabId: nextActive };
      })
    );
  }, []);

  const closeTabAcrossColumns = useCallback((tabId: string) => {
    setColumns((prev) =>
      prev.map((col) => {
        if (!col.tabs.some((t) => t.id === tabId)) return col;
        const idx = col.tabs.findIndex((t) => t.id === tabId);
        const nextTabs = col.tabs.filter((t) => t.id !== tabId);
        let nextActive = col.activeTabId;
        if (col.activeTabId === tabId) {
          const fallback = nextTabs[Math.min(idx, nextTabs.length - 1)] ?? null;
          nextActive = fallback?.id ?? null;
        }
        return { ...col, tabs: nextTabs, activeTabId: nextActive };
      })
    );
  }, []);

  const addWorkspaceColumn = () => {
    if (columns.length >= 3) {
      showToast('Maximum 3 vertical columns reached');
      return;
    }
    const newId = `col-${Date.now()}`;
    const seedTab = activeTab ? [activeTab] : [];
    setColumns((prev) => [
      ...prev,
      { id: newId, tabs: seedTab, activeTabId: seedTab[0]?.id ?? null },
    ]);
    setActiveColumnId(newId);
  };

  const removeWorkspaceColumn = (colId: string) => {
    if (columns.length <= 1) return;
    setColumns((prev) => {
      const next = prev.filter((c) => c.id !== colId);
      if (activeColumnId === colId && next[0]) {
        setActiveColumnId(next[0].id);
      }
      return next;
    });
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
      for (const savedCol of snap.config.columns.slice(0, 3)) {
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
        restoredCols.push({ id: savedCol.id, tabs, activeTabId: activeId });
      }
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

  // Startup sequence: check updates with Rubik's cube splash -> if no update, restore last vault session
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
        if (firstRun) setShowTour(true);
        const shouldShowUpdateWindow = !firstRun && cfg.lastSeenVersion !== status.currentVersion;
        // The update check runs in the background and never delays opening the vault.
        void window.osmium.checkForUpdates().catch(() => {});

        if (cfg.lastVaultPath) {
          setBootPhase('Restoring your last vault…');
          try {
            const snap = await window.osmium.openVault(cfg.lastVaultPath);
            await applyVaultOpened(snap);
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
          !(syncIsLive && isMd && !ev.external)
        ) {
          const latest = await window.osmium.readFile(ev.path).catch(() => null);
          if (latest !== null) {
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
    const snap = await window.osmium.openVault(folder);
    await applyVaultOpened(snap);
  };

  const handleCreateVault = async (withSample: boolean) => {
    const folder = await window.osmium.pickVaultFolder();
    if (!folder) return;
    const snap = await window.osmium.createVault(folder, withSample);
    await applyVaultOpened(snap);
  };

  const handleOpenRecentVault = async (vaultPath: string) => {
    try {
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

  const handleClickSSS = async () => {
    if (!snapshot) return;
    if (!appConfig.userProfile) {
      setProfilePromptReason(
        'Set up your local profile before hosting or joining a Sync Session.'
      );
      setShowProfileModal(true);
      return;
    }
    if ((syncState.mode === 'idle' || syncState.mode === 'offline' || syncState.mode === 'error') && syncState.isMasterOfVault) {
      // Flush any pending unsaved local typing before loading virtual MasterDocStore
      for (const [relPath, timer] of Array.from(saveTimersRef.current.entries())) {
        clearTimeout(timer);
        saveTimersRef.current.delete(relPath);
        const pendingText = fileContents[relPath];
        if (pendingText !== undefined) {
          await window.osmium.writeFile(relPath, pendingText).catch(() => {});
        }
      }
      try {
        await window.osmium.startSyncSession({ enableTunnel: false });
        showToast('Sync Session started (SSS) — Share invite link from panel');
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
      showToast('Claimed Master Ownership of vault');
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
      showToast('Forked vault as your own Master vault');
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
      const nextSnap = await window.osmium.writeFile(relPath, nextContent);
      setSnapshot(nextSnap);
      setRefreshToken((n) => n + 1);
    }, 220);

    saveTimersRef.current.set(relPath, timer);
  };

  // ---- Images in notes (0.10) ----

  /** Compress pasted/dropped images and save them to the attachments folder. */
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
      await openFileTab(match.path, targetLine);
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
  const mcpCtxRef = useRef({
    openFileTab,
    openGalleryTab,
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
    openGalleryTab,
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
            await ctx.openFileTab(cmd.path);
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
          case 'openGallery':
            ctx.openGalleryTab(cmd.focusPath ?? undefined);
            return reply({ ok: true });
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
            if (!ed || ed.path !== activePath) return reply({ ok: false, error: 'No editable note is focused in Osmium (switch to Live or Source mode).' });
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
  const closeTabs = (mode: CloseMode) => {
    if (!activeColumn?.activeTabId) return;
    const tabId = activeColumn.activeTabId;
    setColumns((prev) => prev.map((c) => (c.id === activeColumn.id ? closeTabsInColumn(c, tabId, mode) : c)));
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
      add({ id: 'folder.new', section: 'Notes', title: 'New folder', run: () => void handleCreateFolder() });
      add({ id: 'canvas.new', section: 'Notes', title: 'New moodboard (canvas)', keywords: 'canvas board images', run: () => void handleCreateCanvas() });
      add({ id: 'kanban.new', section: 'Notes', title: 'New kanban board', keywords: 'tasks todo columns', run: () => void handleCreateKanban() });
      add({ id: 'search', section: 'Notes', title: 'Search the vault', shortcut: 'Mod+Shift+F', keywords: 'find text tag', run: () => { setLeftOpen(true); setLeftTab('search'); } });
      if (activeFilePath?.toLowerCase().endsWith('.md')) {
        const p = activeFilePath;
        add({ id: 'note.milestone', section: 'Time', title: 'Add a milestone to this note', keywords: '@@ date event chronology', run: () => window.dispatchEvent(new CustomEvent('osmium:add-milestone', { detail: { path: p } })) });
      }
      add({ id: 'view.graph', section: 'Views', title: 'Open the graph', shortcut: 'Mod+G', keywords: 'node graph links', run: () => openGlobalGraphTab() });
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
    add({ id: 'vault.switch', section: 'App', title: 'Open another vault…', keywords: 'switch folder', run: () => setShowVaultPicker(true) });
    add({ id: 'help.tour', section: 'Help', title: 'Take the tour', keywords: 'tutorial guide help onboarding learn', run: () => setShowTour(true) });
    add({ id: 'help.whatsnew', section: 'Help', title: "What's new", keywords: 'changelog release notes', run: () => setShowWhatsNew(true) });
    add({ id: 'help.updates', section: 'Help', title: 'Check for updates', run: () => void window.osmium.checkForUpdates() });
    add({ id: 'palette', section: 'Help', title: 'Command palette', shortcut: 'Mod+P', keywords: 'commands', run: () => setShowPalette(true) });
    return list;
  };

  return (
    <div className="app-shell">
      {booting && <StartupSplash status={updaterStatus} phaseText={bootPhase} />}

      {/* Titlebar */}
      <div className="titlebar">
        <button
          className="icon-btn titlebar-interactive"
          onClick={() => setLeftOpen((v) => !v)}
          title="Toggle Left Sidebar"
        >
          <PanelLeft size={15} />
        </button>

        <div
          className="titlebar-interactive"
          onClick={() => setShowVaultPicker(true)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            cursor: 'pointer',
            padding: '3px 8px',
            borderRadius: 4,
            fontSize: 12.5,
            fontWeight: 600,
            color: 'var(--text-primary)',
          }}
          title="Switch Vault"
        >
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              background: 'var(--accent-teal)',
            }}
          />
          <span>{snapshot ? snapshot.vaultName : 'Osmium'}</span>
        </div>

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
              else setColumns((prev) => prev.map((c) => (c.id === col.id ? closeTabsInColumn(c, tabMenu.tabId, mode) : c)));
            };
            return (
              <>
                <div className="tab-menu-backdrop" onMouseDown={() => setTabMenu(null)} onContextMenu={(e) => { e.preventDefault(); setTabMenu(null); }} />
                <div
                  className="context-menu"
                  role="menu"
                  style={{ left: Math.min(tabMenu.x, window.innerWidth - 210), top: Math.min(tabMenu.y, window.innerHeight - 180) }}
                >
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

        {toast && (
          <div
            style={{
              marginLeft: 12,
              fontSize: 11.5,
              color: 'var(--accent-teal)',
              background: 'color-mix(in srgb, var(--accent-teal) 14%, transparent)',
              padding: '2px 9px',
              borderRadius: 999,
              border: '1px solid color-mix(in srgb, var(--accent-teal) 35%, transparent)',
            }}
          >
            {toast}
          </div>
        )}

        <UpdatePill status={updaterStatus} onOpenDetails={() => setShowSettings(true)} />

        <div style={{ flex: 1 }} />

        <span className="titlebar-brand" aria-label="Made by Soul Render Studios">
          Soul Render Studios
        </span>
        <AboutMenu
          version={updaterStatus.currentVersion}
          onShowWhatsNew={() => setShowWhatsNew(true)}
          onShowTour={() => setShowTour(true)}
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
            title={syncState.errorMessage || 'Inspect Sync Session, Collaborators & Audit Log'}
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

        <button
          className="icon-btn titlebar-interactive"
          onClick={() => setShowSettings(true)}
          title="Settings & Themes (Ctrl+,)"
        >
          <Settings size={15} />
        </button>

        <button
          className="icon-btn titlebar-interactive"
          onClick={() => setRightOpen((v) => !v)}
          title="Toggle Right Inspector"
        >
          <PanelRight size={15} />
        </button>
      </div>

      {/* Main Body */}
      <div className="workspace-body">
        {/* Left Ribbon */}
        <div className="ribbon">
          <button
            className="ribbon-btn"
            title="Quick Switcher (Ctrl+O)"
            onClick={() => snapshot && setShowQuickSwitcher(true)}
          >
            <Search size={17} />
          </button>
          <button
            className={`ribbon-btn ${activeTab?.kind === 'graph' ? 'active' : ''}`}
            title="Global Graph View (Ctrl+G)"
            onClick={() => snapshot && openGlobalGraphTab()}
          >
            <GitFork size={17} />
          </button>
          <button
            className={`ribbon-btn ${activeTab?.kind === 'gallery' ? 'active' : ''}`}
            title="Gallery — every image in the vault (Ctrl+Shift+G)"
            onClick={() => snapshot && openGalleryTab()}
          >
            <Images size={17} />
          </button>
          <button
            className={`ribbon-btn ${activeTab?.kind === 'chronology' ? 'active' : ''}`}
            title="Chronology — lifespans, eras and gaps (Ctrl+Shift+Y)"
            onClick={() => snapshot && openChronologyTab()}
          >
            <CalendarClock size={17} />
          </button>
          <button
            className={`ribbon-btn ${showCleanup ? 'active' : ''}`}
            title="Clean up empty notes"
            onClick={() => snapshot && setShowCleanup(true)}
          >
            <Eraser size={17} />
          </button>
          <button
            className={`ribbon-btn ${terminalOpen ? 'active' : ''}`}
            title="Terminal — opens in this vault's folder (Ctrl+`)"
            onClick={() => setTerminalOpen((v) => !v)}
          >
            <SquareTerminal size={17} />
          </button>
          <button
            className="ribbon-btn"
            title="New Note"
            onClick={() => startNewNote()}
          >
            <FilePlus size={17} />
          </button>
          <button
            className="ribbon-btn"
            title="New Voice Dictation Note"
            onClick={() => snapshot && void handleCreateVoiceNote()}
          >
            <Mic size={17} />
          </button>
          <button
            className="ribbon-btn"
            title="New Moodboard Canvas"
            onClick={() => snapshot && handleCreateCanvas('')}
          >
            <LayoutGrid size={17} />
          </button>
          <button
            className="ribbon-btn"
            title="New Kanban Board"
            onClick={() => snapshot && handleCreateKanban('')}
          >
            <KanbanSquare size={17} />
          </button>

          {/* Left Overlay Sync Controls (SSS) */}
          <div
            style={{
              width: 24,
              height: 1,
              background: 'var(--border-subtle)',
              margin: '4px 0',
            }}
          />
          <button
            className={`sss-ribbon-btn ${
              syncState.mode === 'hosting'
                ? 'hosting'
                : syncState.mode === 'connected'
                  ? 'connected'
                  : syncState.mode === 'connecting' || syncState.mode === 'reconnecting'
                    ? 'connecting'
                    : syncState.mode === 'offline'
                      ? 'offline'
                      : syncState.mode === 'error'
                        ? 'error'
                        : ''
            }`}
            title={
              syncState.mode === 'hosting'
                ? `Sync Hosting (${syncState.peers.length} members) — Click for links & controls`
                : syncState.mode === 'connected'
                  ? `Connected to ${syncState.vaultOwnerName}'s Sync Session`
                  : syncState.isMasterOfVault
                    ? 'Start Sync Session (SSS)'
                    : syncState.needsOwnershipClaim
                      ? 'Sync Setup (Claim Vault Ownership)'
                      : 'Shared Vault Sync Info (SSS restricted to Master)'
            }
            onClick={() => void handleClickSSS()}
          >
            SSS
          </button>
          <button
            className="ribbon-btn"
            title="Join Shared Vault via Invite Link..."
            onClick={() => {
              setPendingSyncLinkUrl(null);
              setShowJoinSyncModal(true);
            }}
          >
            <Link2 size={16} />
          </button>

          <div style={{ flex: 1 }} />
          <button
            className="ribbon-btn"
            title={
              appConfig.userProfile
                ? `Profile: ${appConfig.userProfile.displayName}`
                : 'Set Up User Profile'
            }
            onClick={() => {
              setProfilePromptReason(undefined);
              setShowProfileModal(true);
            }}
          >
            {appConfig.userProfile ? (
              <span
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: '50%',
                  background: appConfig.userProfile.avatarColor,
                  color: '#fff',
                  fontSize: 9.5,
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {appConfig.userProfile.initials}
              </span>
            ) : (
              <UserCheck size={17} />
            )}
          </button>
          <button
            className="ribbon-btn"
            title="Settings & Themes (Ctrl+,)"
            onClick={() => setShowSettings(true)}
          >
            <Settings size={17} />
          </button>
          <button
            className="ribbon-btn"
            title="Switch / Open Vault"
            onClick={() => setShowVaultPicker(true)}
          >
            <FolderOpen size={17} />
          </button>
        </div>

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
                  onCreateNote={(dir) => startNewNote(dir)}
                  onCreateFolder={(dir) => void handleCreateFolder(dir)}
                  onCreateCanvas={(dir) => void handleCreateCanvas(dir)}
                  onCreateKanban={(dir) => void handleCreateKanban(dir)}
                  onRenameRequest={(entry) => setRenameTarget(entry)}
                  onMoveEntry={(oldP, dir) => void handleMoveEntry(oldP, dir)}
                  onDeleteEntry={(entry) => void handleDeleteEntry(entry)}
                  onRevealEntry={(entry) => void window.osmium.revealInExplorer(entry.path)}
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
                      fontSize: 11.5,
                      color: 'var(--text-muted)',
                      padding: '4px 6px 8px',
                      textTransform: 'uppercase',
                    }}
                  >
                    Starred ({snapshot.config.starredPaths.length})
                  </div>
                  {snapshot.config.starredPaths.length === 0 ? (
                    <div style={{ padding: 12, color: 'var(--text-muted)', fontSize: 12.5 }}>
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
              {/* Left Overlay Start Sync Session (SSS) Bar */}
              <div
                style={{
                  borderTop: '1px solid var(--border-subtle)',
                  padding: '8px 10px',
                  background: 'var(--bg-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                }}
              >
                <button
                  className={`low-btn ${syncIsLive ? 'primary' : ''}`}
                  style={{ flex: 1, fontSize: 11.5, padding: '5px 8px' }}
                  onClick={() => void handleClickSSS()}
                >
                  <span
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: '50%',
                      background: syncIsLive
                        ? 'var(--accent-sage)'
                        : syncState.mode === 'connecting' || syncState.mode === 'reconnecting'
                          ? 'var(--accent-amber)'
                          : syncState.mode === 'offline' || syncState.mode === 'error'
                            ? 'var(--accent-rose)'
                            : syncState.isMasterOfVault
                              ? 'var(--accent-teal)'
                              : 'var(--text-muted)',
                    }}
                  />
                  <span>
                    {syncState.mode === 'hosting'
                      ? `Sync Live (${syncState.peers.length})`
                      : syncState.mode === 'connected'
                        ? `Synced (${syncState.peers.length})`
                        : syncState.mode === 'connecting'
                          ? 'Connecting Sync...'
                          : syncState.mode === 'offline'
                            ? 'Sync Offline / Ended'
                            : syncState.mode === 'error'
                              ? 'Sync Error'
                              : syncState.isMasterOfVault
                                ? 'Start Sync Session (SSS)'
                                : syncState.needsOwnershipClaim
                                  ? 'Setup Vault Sync'
                                  : 'Shared Vault Sync'}
                  </span>
                </button>
              </div>
            </aside>
            <div className="resize-handle" onMouseDown={(e) => startResize('left', e)} />
          </>
        )}

        {/* Center Workspace (up to 3 vertical split columns) */}
        <div className={`center-column${terminalOpen ? ` term-${terminalLayout.dock}` : ''}`}>
        <main
          className="center-pane"
          style={{ flexDirection: 'row', minWidth: 0, minHeight: 0 }}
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
            columns.map((col, colIdx) => {
              const colTab = col.tabs.find((t) => t.id === col.activeTabId) ?? null;
              const colFilePath = colTab?.kind === 'file' ? colTab.path ?? null : null;
              const colEntry = colFilePath
                ? snapshot.entries.find((e) => e.path === colFilePath)
                : undefined;
              const colParsedNote = colFilePath ? snapshot.notes[colFilePath] : undefined;
              const isFocusedCol = col.id === activeColumnId;

              return (
                <div
                  key={col.id}
                  onMouseDown={() => setActiveColumnId(col.id)}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    minHeight: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    borderLeft: colIdx > 0 ? '1px solid var(--border-subtle)' : 'none',
                    outline:
                      columns.length > 1 && isFocusedCol
                        ? '1px solid color-mix(in srgb, var(--accent-teal) 28%, transparent)'
                        : 'none',
                  }}
                >
                  {/* Column Tab Bar */}
                  <div
                    className="tab-bar"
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
                      setColumns((prev) => moveTab(prev, d.colId, d.tabId, col.id, col.tabs.length));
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
                          }}
                          onDragEnd={() => {
                            dragTab.current = null;
                            setDropMark(null);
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
                            setColumns((prev) => moveTab(prev, d.colId, d.tabId, col.id, index));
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
                          {tab.kind === 'graph' ? (
                            <GitFork size={13} color="var(--accent-teal)" />
                          ) : tab.kind === 'gallery' ? (
                            <Images size={13} color="var(--accent-sage)" />
                          ) : tab.kind === 'chronology' ? (
                            <CalendarClock size={13} color="var(--accent-teal)" />
                          ) : tab.path?.endsWith('.kanban') ? (
                            <KanbanSquare size={13} color="var(--accent-plum)" />
                          ) : tab.path?.endsWith('.canvas') ? (
                            <LayoutGrid size={13} color="var(--accent-amber)" />
                          ) : (
                            <FileText size={13} color="var(--accent-blue)" />
                          )}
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
                    <div style={{ flex: 1 }} />
                    {columns.length < 3 && (
                      <button
                        className="icon-btn"
                        title="Add Vertical Column (max 3)"
                        onClick={addWorkspaceColumn}
                      >
                        <Columns2 size={13} />
                      </button>
                    )}
                    {columns.length > 1 && (
                      <button
                        className="icon-btn"
                        title="Close Column"
                        onClick={() => removeWorkspaceColumn(col.id)}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>

                  {/* Column Active Content */}
                  {!colTab ? (
                    <div
                      style={{
                        flex: 1,
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 14,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <div
                        style={{
                          fontSize: 16,
                          fontWeight: 500,
                          color: 'var(--text-primary)',
                        }}
                      >
                        {snapshot.vaultName}
                      </div>
                      <div style={{ display: 'flex', gap: 10 }}>
                        <button
                          className="low-btn primary"
                          onClick={() => startNewNote()}
                        >
                          <FilePlus size={14} /> New Note
                        </button>
                        <button
                          className="low-btn"
                          onClick={() => setShowQuickSwitcher(true)}
                        >
                          <Search size={14} /> Quick Switcher (Ctrl+O)
                        </button>
                        <button className="low-btn" onClick={openGlobalGraphTab}>
                          <GitFork size={14} /> Graph View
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
                  ) : colTab.kind === 'gallery' ? (
                    <GalleryView
                      entries={snapshot.entries}
                      notes={snapshot.notes}
                      backlinksByTarget={snapshot.backlinksByTarget}
                      grid={snapshot.config.galleryGrid}
                      onSaveGrid={(galleryGrid) => void handleSaveGalleryGrid(galleryGrid)}
                      onOpenNote={(p, line) => void openFileTab(p, line)}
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
                      notes={snapshot.notes}
                      onSaveCanvas={(json) => handleContentChange(colTab.path!, json)}
                      onImportImage={async (absPath) => {
                        const res = await window.osmium.importExternalFile(absPath, 'Assets');
                        setSnapshot(res.snapshot);
                        return res.path;
                      }}
                      onOpenNote={(p) => void openFileTab(p, undefined, col.id)}
                    />
                  ) : colTab.path && colEntry?.kind === 'attachment' ? (
                    <AttachmentViewer
                      entry={colEntry}
                      onReveal={(p) => void window.osmium.revealInExplorer(p)}
                    />
                  ) : colTab.path ? (
                    <NoteWorkspace
                      onAddImages={handleAddImages}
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
                </div>
              );
            })
          )}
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
              />
            </aside>
          </>
        )}
      </div>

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
              // Only remembered until Osmium closes.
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

      {showWhatsNew && (
        <WhatsNewModal
          release={getReleaseNoteForVersion(updaterStatus.currentVersion)}
          onClose={() => void handleCloseWhatsNew()}
        />
      )}

      {showVaultPicker && (
        <VaultPickerModal
          appConfig={appConfig}
          canClose={Boolean(snapshot)}
          onClose={() => setShowVaultPicker(false)}
          onOpenExisting={() => void handleOpenExistingVault()}
          onCreateVault={(withSample) => void handleCreateVault(withSample)}
          onJoinSync={() => {
            setShowVaultPicker(false);
            setPendingSyncLinkUrl(null);
            setShowJoinSyncModal(true);
          }}
          onOpenRecent={(p) => void handleOpenRecentVault(p)}
        />
      )}

      {showProfileModal && (
        <ProfileModal
          existingProfile={appConfig.userProfile ?? null}
          requiredMessage={profilePromptReason}
          onSave={handleSaveUserProfile}
          onClose={() => {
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
            showToast('Sync Session started (SSS)');
          }}
          onStopSession={async () => {
            const after = await window.osmium.stopSyncSession();
            const left = after.pendingChanges?.length ?? 0;
            showToast(
              left > 0
                ? `Sync Session stopped — ${left} collaborator change${left === 1 ? '' : 's'} to review`
                : 'Sync Session stopped'
            );
          }}
          onDisconnect={async () => {
            await window.osmium.disconnectSyncSession();
            showToast('Disconnected from Sync Session');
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
