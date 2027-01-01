import crypto from 'node:crypto';
import { recoverWindow } from './windowRecovery';
import fs from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, Menu, net, protocol, shell, screen } from 'electron';
import {
  confirmUpdateFeedChange,
  installWebContentsGuards,
  protectSecret,
  secureHandle,
  setIpcResultTransform,
  unprotectSecret,
} from './security';
import { pathToFileURL } from 'node:url';
import {
  DEFAULT_GRAPH_SETTINGS,
  DEFAULT_SYNC_PREFERENCES,
  normalizeVaultPath,
} from '../shared/constants';
import type {
  AppConfig,
  GraphSettings,
  SyncPreferences,
  SyncAccess,
  SyncSessionState,
  ThemeSettings,
  UserProfile,
  VaultConfig,
} from '../shared/types';
import { cleanNoteMargins, cleanTextStyles } from '../shared/textStyles';
import { isSpeechModelId } from '../shared/speechModels';
import { cleanupOf } from '../shared/speechCleanup';
import { cleanBookPage } from '../shared/book/page';
import { clampUiScale } from '../shared/uiScale';
import { currentTheme, DEFAULT_THEME_SETTINGS, isColorSafeTheme, resolveTheme } from '../shared/themes';
import { createSampleWorldbuildingVault } from './services/sampleVault';
import { fontCss, printPdf, stopPrinting } from './services/exportService';
import { DictationService } from './services/dictationService';
import {
  createSignedOwnership,
  generateProfileCredentials,
  verifyVaultOwnership,
} from './services/syncCrypto';
import {
  getNoteRevisionDetail,
  getRevisionContent,
  listNoteRevisions,
  recordNoteRevision,
} from './services/syncHistoryService';
import { SyncClientService } from './services/syncClientService';
import { SyncHostService } from './services/syncHostService';
import { SyncLogService } from './services/syncLogService';
import { getRunningAppVersion, UpdaterService } from './services/updaterService';
import { checkSheetBytes, SheetFiles } from './services/sheetFiles';
import { VaultService } from './services/vaultService';
import { MapLocations } from './services/mapLocations';
import { MapPacks } from './services/mapPacks';
import { TerminalService, type TerminalInfo } from './services/terminalService';
import { setupMcpIntegration } from './mcp/mcpIntegration';
import { MCP_CLAUDE_AUTHOR } from '../shared/mcp';
import { attachmentFileName, attachmentsFolder, isImagePath, MAX_IMAGE_BYTES, sniffImageType } from '../shared/images';
import { calendarConflicts, normalizeCalendar } from '../shared/chronology/chronology';
import { sanitizeStrataLayout } from '../shared/strata/strataLayoutFile';
import { parseMap } from '../shared/map/mapDoc';
import { aboutText } from '../shared/map/about';
import { OWN_STAMP_FOLDER } from '../shared/map/stamps';
import { safeNoteName } from '../shared/strata/noteEdits';
import { isMapPath } from '../shared/map/mapTypes';
import { isVaultSnapshot, SnapshotEncoder } from '../shared/snapshotDelta';
import type { VaultSnapshot } from '../shared/types';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'osmium-vault',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
let pendingDeepLinkUrl: string | null = extractSyncLinkFromArgv(process.argv);

function extractSyncLinkFromArgv(argv: string[]): string | null {
  for (const arg of argv) {
    if (typeof arg === 'string' && arg.startsWith('osmium://sync')) {
      return arg;
    }
  }
  return null;
}

installWebContentsGuards();

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

const updaterService = new UpdaterService((status) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('osmium:updaterStatus', status);
  }
});

const dictationService = new DictationService((ev) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('osmium:dictationEvent', ev);
  }
}, async () => {
  const c = await readAppConfig();
  return { model: c.speechModel, cleanup: c.dictation };
});

/**
 * Vault snapshots go to the window as deltas: only what changed since the last one it got
 * (see shared/snapshotDelta.ts). Internal callers (MCP, sync) still get plain snapshots.
 */
const snapshotEncoder = new SnapshotEncoder();
function encodeForWindow(value: unknown): unknown {
  if (isVaultSnapshot(value)) return snapshotEncoder.encode(value);
  if (value && typeof value === 'object' && isVaultSnapshot((value as { snapshot?: unknown }).snapshot)) {
    const v = value as { snapshot: VaultSnapshot };
    return { ...v, snapshot: snapshotEncoder.encode(v.snapshot) };
  }
  return value;
}
setIpcResultTransform(encodeForWindow);

const vaultService = new VaultService({
  trashItem: async (fullPath: string) => {
    await shell.trashItem(fullPath);
  },
  onNotice: (message) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('osmium:syncToast', message);
  },
  onVaultUpdated: (payload) => {
    if (payload.events.some((e) => isMapPath(e.path) || e.eventType === 'add')) mapLocations.schedule();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('osmium:vaultUpdated', { ...payload, snapshot: snapshotEncoder.encode(payload.snapshot) });
    }
  },
});

const syncLogService = new SyncLogService(app.getPath('userData'));

const terminalService = new TerminalService((channel, payload) => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
});

/** Tell the window the vault config changed outside its own edits (session, Claude). */
function pushVaultConfig(): void {
  const cfg = vaultService.getVaultPath() ? vaultService.getConfig() : null;
  if (cfg && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('osmium:vaultConfigChanged', cfg);
  }
}

const syncHostService = new SyncHostService(vaultService, app.getPath('userData'), {
  syncLog: syncLogService,
  onVaultConfigChanged: () => pushVaultConfig(),
  onStateChanged: (state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('osmium:syncStateChanged', state);
    }
  },
  onDocUpdateForRenderer: (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('osmium:syncNoteUpdate', payload);
    }
  },
  onNoteTextUpdated: (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('osmium:syncNoteTextUpdated', payload);
    }
  },
  onAwarenessForRenderer: (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('osmium:syncAwareness', payload);
    }
  },
  onToast: (message) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('osmium:syncToast', message);
    }
  },
  getThemeSettings: async () => {
    const cfg = await readAppConfig();
    return cfg.theme;
  },
});

const syncClientService = new SyncClientService(vaultService, {
  syncLog: syncLogService,
  onVaultConfigChanged: () => pushVaultConfig(),
  onStrataLayout: (layout) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('osmium:strataLayoutChanged', layout);
  },
  onStateChanged: (state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('osmium:syncStateChanged', state);
    }
  },
  onDocUpdateForRenderer: (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('osmium:syncNoteUpdate', payload);
    }
  },
  onNoteTextUpdated: (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('osmium:syncNoteTextUpdated', payload);
    }
  },
  onAwarenessForRenderer: (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('osmium:syncAwareness', payload);
    }
  },
  onSharedPrefsReceived: async (payload) => {
    if (payload.theme) {
      const cfg = await readAppConfig();
      // Keep a color-blind safe theme: it's the user's accessibility choice, not the host's.
      if (!isColorSafeTheme(cfg.theme)) await writeAppConfig({ ...cfg, theme: payload.theme });
    }
    if (payload.graph) {
      const vc = vaultService.getConfig();
      if (vc) {
        await vaultService.saveVaultConfig({ ...vc, graph: payload.graph });
      }
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('osmium:sharedPrefsReceived', payload);
    }
  },
  onVaultOpenedFromSync: async (vaultPath: string) => {
    const snapshot = await vaultService.openVault(vaultPath);
    mapLocations.schedule(5000);
    await recordRecentVault(snapshot.vaultPath, snapshot.vaultName);
    vaultService.emitSnapshotRefresh([]);
  },
  onToast: (message) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('osmium:syncToast', message);
    }
  },
  getRunningVersion: () => getRunningAppVersion(),
  getProfilePrivateKey: async () => (await readAppConfig()).userProfilePrivateKey,
});

function getAppConfigPath(): string {
  return path.join(app.getPath('userData'), 'osmium-app.json');
}

async function readAppConfig(): Promise<AppConfig> {
  try {
    const raw = await fs.readFile(getAppConfigPath(), 'utf-8');
    const parsed = JSON.parse(raw) as AppConfig;
    const cfg: AppConfig = {
      recentVaults: Array.isArray(parsed.recentVaults) ? parsed.recentVaults : [],
      lastVaultPath: parsed.lastVaultPath ?? null,
      theme: parsed.theme ? currentTheme(parsed.theme) : DEFAULT_THEME_SETTINGS,
      editorZoom: typeof parsed.editorZoom === 'number' ? parsed.editorZoom : 1,
      uiScale: clampUiScale(parsed.uiScale),
      graphNodeHoverPreview:
        typeof parsed.graphNodeHoverPreview === 'boolean' ? parsed.graphNodeHoverPreview : true,
      editorFont: typeof parsed.editorFont === 'string' ? parsed.editorFont : undefined,
      textStyles: cleanTextStyles(parsed.textStyles),
      noteMargins: cleanNoteMargins(parsed.noteMargins),
      bookPage: cleanBookPage(parsed.bookPage),
      speechModel: isSpeechModelId(parsed.speechModel) ? parsed.speechModel : undefined,
      dictation: cleanupOf(parsed.dictation),
      updateFeedUrl: typeof parsed.updateFeedUrl === 'string' ? parsed.updateFeedUrl : '',
      lastSeenVersion:
        typeof parsed.lastSeenVersion === 'string' ? parsed.lastSeenVersion : undefined,
      tourSeen: parsed.tourSeen === true,
      startScreen: parsed.startScreen === true,
      userProfile: parsed.userProfile,
      userProfilePrivateKey: unprotectSecret(parsed.userProfilePrivateKey),
      syncedVaultFolders: parsed.syncedVaultFolders ?? {},
      mcp: parsed.mcp,
      mcpToken: unprotectSecret(parsed.mcpToken),
    };
    updaterService.setConfiguredFeed(cfg.updateFeedUrl ?? '');
    return cfg;
  } catch {
    return {
      recentVaults: [],
      lastVaultPath: null,
      theme: DEFAULT_THEME_SETTINGS,
      editorZoom: 1,
      graphNodeHoverPreview: true,
      updateFeedUrl: '',
      syncedVaultFolders: {},
    };
  }
}

async function writeAppConfig(next: AppConfig): Promise<void> {
  await fs.mkdir(path.dirname(getAppConfigPath()), { recursive: true });
  // The Ed25519 identity key is encrypted at rest with the OS keychain/DPAPI when available.
  const onDisk: AppConfig = {
    ...next,
    userProfilePrivateKey: protectSecret(next.userProfilePrivateKey),
    mcpToken: protectSecret(next.mcpToken),
  };
  await fs.writeFile(getAppConfigPath(), JSON.stringify(onDisk, null, 2), 'utf-8');
  showAppIcon(next.theme?.appearance?.colorLogo === true);
}

/** The icon of the running app. The installed icon is black and white; only this one can change with the setting. */
const appIcon = (color: boolean): string => {
  const mac = process.platform === 'darwin' ? '-mac' : '';
  return path.join(process.env.OSMIUM_BUNDLED_ROOT || path.resolve(__dirname, '..'), 'build', `icon${mac}${color ? '-color' : ''}.png`);
};
let shownColorIcon = false;
function showAppIcon(color: boolean): void {
  if (color === shownColorIcon || !mainWindow || mainWindow.isDestroyed()) return;
  shownColorIcon = color;
  try {
    if (process.platform === 'darwin') app.dock?.setIcon(appIcon(color));
    else mainWindow.setIcon(appIcon(color));
  } catch {
    // Only the icon stays as it was.
  }
}

async function recordRecentVault(vaultPath: string, name: string): Promise<void> {
  const cfg = await readAppConfig();
  const filtered = cfg.recentVaults.filter(
    (v) => path.resolve(v.path).toLowerCase() !== path.resolve(vaultPath).toLowerCase()
  );
  const next: AppConfig = {
    ...cfg,
    lastVaultPath: vaultPath,
    recentVaults: [{ path: vaultPath, name, lastOpenedAt: Date.now() }, ...filtered].slice(0, 10),
  };
  await writeAppConfig(next);
}

async function getCurrentSyncState(): Promise<SyncSessionState> {
  if (syncClientService.isConnected()) {
    return syncClientService.getState();
  }
  const cfg = await readAppConfig();
  if (vaultService.getVaultPath()) {
    // Held collaborator changes survive restarts; load them so the Master can review them.
    await syncHostService.loadPendingForCurrentVault().catch(() => undefined);
  }
  return syncHostService.getState(cfg.userProfile ?? null);
}

/** IPC handlers that change files: refused early for view-only collaborators. */
function guardedHandle(channel: string, listener: Parameters<typeof secureHandle>[1]): void {
  secureHandle(channel, (event, ...args) => {
    assertSessionWritable();
    return listener(event, ...args);
  });
}

/** Invite lifetimes offered in the UI: until stopped (0), or 1 hour to 7 days. */
function clampInviteMinutes(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(7 * 24 * 60, Math.max(5, Math.round(n)));
}

/** A view-only collaborator can't change files; the host refuses too, this just fails early. */
function assertSessionWritable(): void {
  if (syncClientService.isConnected() && syncClientService.getState().myAccess === 'view') {
    throw new Error('You can view this live session but not edit it.');
  }
}

/** Only the Vault Master of the open vault may review collaborator changes. */
async function assertLocalUserIsVaultMaster(): Promise<void> {
  const cfg = await readAppConfig();
  const ownership = vaultService.getConfig()?.ownership;
  if (!cfg.userProfile || !ownership || ownership.ownerProfileId !== cfg.userProfile.id) {
    throw new Error('Only the owner can review collaborator changes.');
  }
}

async function pushSyncState(): Promise<void> {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('osmium:syncStateChanged', await getCurrentSyncState());
  }
}

async function ensureOwnershipOnNewVault(vaultPath: string): Promise<void> {
  const cfg = await readAppConfig();
  const vc = vaultService.getConfig();
  if (!vc || vc.ownership) return;
  if (cfg.userProfile && cfg.userProfilePrivateKey) {
    const ownership = createSignedOwnership({
      profile: cfg.userProfile,
      privateKey: cfg.userProfilePrivateKey,
    });
    await vaultService.saveVaultConfig({
      ...vc,
      ownership,
    });
  } else {
    void vaultPath;
  }
}

/** The drawn window buttons (Windows) must match the title bar, which grows with the interface. */
const TITLE_BAR_HEIGHT = 48;
let currentUiScale = 1;

function applyUiScale(win: BrowserWindow, scale: number): void {
  currentUiScale = scale;
  win.webContents.setZoomFactor(scale);
  if (process.platform === 'win32') {
    try {
      win.setTitleBarOverlay({ height: Math.round(TITLE_BAR_HEIGHT * scale) });
    } catch {
      // Not available on this platform.
    }
  }
}

async function createWindow(): Promise<void> {
  const cfg = await readAppConfig();
  const resolved = resolveTheme(cfg.theme);
  const uiScale = clampUiScale(cfg.uiScale);
  currentUiScale = uiScale;
  const appRoot = process.env.OSMIUM_APP_ROOT || path.resolve(__dirname, '..');

  const isLinux = process.platform === 'linux';
  // Most of the screen, whatever its size.
  const { width: screenW, height: screenH } = screen.getPrimaryDisplay().workAreaSize;
  mainWindow = new BrowserWindow({
    width: Math.max(960, Math.round(screenW * 0.88)),
    height: Math.max(620, Math.round(screenH * 0.9)),
    minWidth: 960,
    minHeight: 620,
    backgroundColor: resolved.colors.bgPrimary,
    icon: appIcon(resolved.appearance.colorLogo),
    ...(isLinux
      ? { titleBarStyle: 'default' as const }
      : {
          titleBarStyle: 'hidden' as const,
          ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 16, y: 17 } } : {}),
          titleBarOverlay: {
            color: resolved.colors.bgPrimary,
            symbolColor: resolved.colors.textSecondary,
            height: Math.round(TITLE_BAR_HEIGHT * uiScale),
          },
        }),
    webPreferences: {
      zoomFactor: uiScale,
      preload: path.join(appRoot, 'dist-electron', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: true,
    },
  });

  if (process.platform === 'darwin' && resolved.appearance.colorLogo) showAppIcon(true);

  // Chromium keeps its own zoom per page, so set ours again once the page is there.
  const win = mainWindow;
  recoverWindow(win);
  win.webContents.on('did-finish-load', () => applyUiScale(win, currentUiScale));

  // Hand the resolved look to the page so the very first frame (splash, vault picker) already
  // matches the chosen theme / frosted glass / e-ink, before settings finish loading.
  const bootTheme = JSON.stringify({ a: resolved.appearance, c: resolved.colors });
  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void mainWindow.loadURL(`${devServerUrl}?theme=${encodeURIComponent(bootTheme)}`);
  } else {
    void mainWindow.loadFile(path.join(appRoot, 'dist', 'index.html'), { query: { theme: bootTheme } });
  }
}

function forwardDeepLinkToWindow(url: string): void {
  pendingDeepLinkUrl = url;
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    mainWindow.webContents.send('osmium:syncLinkOpened', url);
  }
}

// Local solo revision checkpoint tracking (for unhosted local edits by vault owner)
const soloHistoryLastSnapshot = new Map<string, { content: string; at: number }>();

async function maybeRecordSoloHistory(relPath: string, nextContent: string): Promise<void> {
  if (syncHostService.isHosting() || syncClientService.isConnected()) return;
  const vaultRoot = vaultService.getVaultPath();
  if (!vaultRoot) return;
  const norm = normalizeVaultPath(relPath);
  if (!norm.toLowerCase().endsWith('.md')) return;
  const now = Date.now();
  const prev = soloHistoryLastSnapshot.get(norm);
  if (prev && prev.content === nextContent) return;
  if (prev && now - prev.at < 8000) return;

  const cfg = await readAppConfig();
  const author: Pick<UserProfile, 'id' | 'displayName' | 'avatarColor'> = cfg.userProfile ?? {
    id: 'local-user',
    displayName: 'Local Author',
    avatarColor: '#5E9EA0',
  };
  await recordNoteRevision({
    vaultRoot,
    notePath: norm,
    author,
    previousContent: prev?.content ?? '',
    nextContent,
  });
  soloHistoryLastSnapshot.set(norm, { content: nextContent, at: now });
}

/**
 * The single sync-aware write path used by the editor AND by Claude (MCP). When `asClaude` is set
 * the revision is attributed to "Claude (MCP)" in note history instead of the local user.
 */
async function writeVaultFile(relPath: string, content: string, asClaude = false) {
  assertSessionWritable();
  const vaultRoot = vaultService.getVaultPath();
  const previous =
    asClaude && vaultRoot ? await vaultService.readFile(relPath).catch(() => '') : undefined;
  const snap = await vaultService.writeFile(relPath, content);
  if (isMapPath(relPath)) mapLocations.schedule();
  if (asClaude) {
    if (vaultRoot && normalizeVaultPath(relPath).toLowerCase().endsWith('.md')) {
      await recordNoteRevision({
        vaultRoot,
        notePath: normalizeVaultPath(relPath),
        author: MCP_CLAUDE_AUTHOR,
        previousContent: previous ?? '',
        nextContent: content,
      }).catch(() => undefined);
      soloHistoryLastSnapshot.set(normalizeVaultPath(relPath), { content, at: Date.now() });
    }
  } else {
    await maybeRecordSoloHistory(relPath, content);
  }
  if (syncHostService.isHosting()) {
    await syncHostService.notifyMasterFileOp('writeFile', relPath);
  } else if (syncClientService.isConnected()) {
    await syncClientService.sendFileOp('writeFile', relPath, {
      contentBase64: Buffer.from(content, 'utf-8').toString('base64'),
    });
  }
  return snap;
}

const mapLocations = new MapLocations({
  vaultPath: () => vaultService.getVaultPath(),
  entries: () => vaultService.getSnapshot().entries,
  readFile: (p) => vaultService.readFile(p),
  allowed: () => !syncClientService.isConnected(),
  writeNotes: async (notes) => {
    await vaultService.writeNotes(notes);
    if (syncHostService.isHosting()) for (const n of notes) await syncHostService.notifyMasterFileOp('writeFile', n.path);
    vaultService.emitSnapshotRefresh(notes.map((n) => ({ eventType: 'change' as const, path: n.path, external: false })));
  },
});
const mapPacks = new MapPacks(
  () => path.join(app.getPath('userData'), 'stamp-packs'),
  (url, init) => net.fetch(url, init),
  (packs) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('osmium:mapPacks', packs);
  }
);

const sheetFiles = new SheetFiles(vaultService);
const mcpIntegration = setupMcpIntegration({
  vaultService,
  getWindow: () => mainWindow,
  readAppConfig: () => readAppConfig(),
  writeAppConfig: (cfg) => writeAppConfig(cfg),
  writeVaultFileAsClaude: async (relPath, content) => {
    await writeVaultFile(relPath, content, true);
  },
  appVersion: () => getRunningAppVersion(),
  applyUiScale: (scale) => {
    if (mainWindow) applyUiScale(mainWindow, scale);
  },
});

function registerIpcHandlers(): void {
  // ---- Built-in terminal (always starts in the open vault; not exposed to MCP) ----
  secureHandle('osmium:terminalCreate', (_e, cols: number, rows: number): TerminalInfo =>
    terminalService.create(vaultService.getVaultPath(), cols, rows)
  );
  secureHandle('osmium:terminalWrite', (_e, id: string, data: string) => terminalService.write(String(id), data));
  secureHandle('osmium:terminalResize', (_e, id: string, cols: number, rows: number) =>
    terminalService.resize(String(id), cols, rows)
  );
  secureHandle('osmium:terminalKill', (_e, id: string) => terminalService.kill(String(id)));

  secureHandle('osmium:getAppConfig', async () => {
    const cfg = await readAppConfig();
    // Never leak private signing key into renderer state object
    return {
      ...cfg,
      userProfilePrivateKey: undefined,
      mcpToken: undefined,
    };
  });

  secureHandle('osmium:getLocalUserProfile', async () => {
    const cfg = await readAppConfig();
    return cfg.userProfile ?? null;
  });

  secureHandle(
    'osmium:saveUserProfile',
    async (
      _e,
      input: { displayName: string; handle: string; avatarColor: string }
    ) => {
      const cfg = await readAppConfig();
      const { profile, privateKey } = generateProfileCredentials({
        displayName: input.displayName,
        handle: input.handle,
        avatarColor: input.avatarColor,
        existingId: cfg.userProfile?.id,
      });
      // Preserve keypair if profile already existed so vault ownership signature stays valid
      const nextProfile: UserProfile = cfg.userProfile?.publicKey
        ? {
            ...profile,
            publicKey: cfg.userProfile.publicKey,
          }
        : profile;
      const nextPrivateKey = cfg.userProfilePrivateKey || privateKey;

      const next: AppConfig = {
        ...cfg,
        userProfile: nextProfile,
        userProfilePrivateKey: nextPrivateKey,
      };
      await writeAppConfig(next);

      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('osmium:syncStateChanged', await getCurrentSyncState());
      }
      return { ...next, userProfilePrivateKey: undefined, mcpToken: undefined };
    }
  );

  secureHandle(
    'osmium:saveAppConfig',
    async (
      _e,
      partial: {
        theme?: ThemeSettings;
        editorZoom?: number;
        uiScale?: number;
        graphNodeHoverPreview?: boolean;
        editorFont?: string;
        textStyles?: unknown;
        noteMargins?: unknown;
        bookPage?: unknown;
        speechModel?: unknown;
        dictation?: unknown;
        updateFeedUrl?: string;
        lastSeenVersion?: string;
        tourSeen?: boolean;
        startScreen?: boolean;
      }
    ) => {
      const cfg = await readAppConfig();
      if (
        partial.updateFeedUrl !== undefined &&
        partial.updateFeedUrl.trim() !== (cfg.updateFeedUrl ?? '').trim()
      ) {
        const approved = await confirmUpdateFeedChange(mainWindow, partial.updateFeedUrl);
        if (!approved) {
          partial = { ...partial, updateFeedUrl: undefined };
        }
      }
      const next: AppConfig = {
        ...cfg,
        ...(partial.theme !== undefined ? { theme: partial.theme } : {}),
        ...(partial.editorZoom !== undefined ? { editorZoom: partial.editorZoom } : {}),
        ...(partial.uiScale !== undefined ? { uiScale: clampUiScale(partial.uiScale) } : {}),
        ...(partial.graphNodeHoverPreview !== undefined
          ? { graphNodeHoverPreview: partial.graphNodeHoverPreview }
          : {}),
        ...(typeof partial.editorFont === 'string' ? { editorFont: partial.editorFont.slice(0, 64) } : {}),
        ...(partial.textStyles !== undefined ? { textStyles: cleanTextStyles(partial.textStyles) } : {}),
        ...(partial.noteMargins !== undefined ? { noteMargins: cleanNoteMargins(partial.noteMargins) } : {}),
        ...(partial.bookPage !== undefined ? { bookPage: cleanBookPage(partial.bookPage) } : {}),
        ...(isSpeechModelId(partial.speechModel) ? { speechModel: partial.speechModel } : {}),
        ...(partial.dictation ? { dictation: cleanupOf(partial.dictation) } : {}),
        ...(partial.updateFeedUrl !== undefined ? { updateFeedUrl: partial.updateFeedUrl } : {}),
        ...(partial.lastSeenVersion !== undefined
          ? { lastSeenVersion: partial.lastSeenVersion }
          : {}),
        ...(typeof partial.tourSeen === 'boolean' ? { tourSeen: partial.tourSeen } : {}),
        ...(typeof partial.startScreen === 'boolean' ? { startScreen: partial.startScreen } : {}),
      };
      if (partial.updateFeedUrl !== undefined) {
        updaterService.setConfiguredFeed(partial.updateFeedUrl);
      }
      await writeAppConfig(next);
      if (partial.theme && mainWindow && !mainWindow.isDestroyed()) {
        const resolved = resolveTheme(next.theme);
        mainWindow.setBackgroundColor(resolved.colors.bgPrimary);
        if (typeof mainWindow.setTitleBarOverlay === 'function') {
          try {
            mainWindow.setTitleBarOverlay({
              color: resolved.colors.bgPrimary,
              symbolColor: resolved.colors.textSecondary,
              height: Math.round(TITLE_BAR_HEIGHT * currentUiScale),
            });
          } catch {
            // Ignore on platforms where titleBarOverlay is unavailable
          }
        }
      }
      if (syncHostService.isHosting()) {
        const vc = vaultService.getConfig();
        syncHostService.broadcastPreferencesUpdate(
          vc?.syncPrefs ?? DEFAULT_SYNC_PREFERENCES,
          vc?.graph,
          next.theme
        );
      }
      return { ...next, userProfilePrivateKey: undefined, mcpToken: undefined };
    }
  );

  secureHandle('osmium:setUiScale', (_e, scale: unknown) => {
    if (mainWindow) applyUiScale(mainWindow, clampUiScale(scale));
  });

  secureHandle('osmium:checkForUpdates', () => updaterService.checkForUpdates());
  secureHandle('osmium:installUpdateNow', () => updaterService.installUpdateNow());
  secureHandle('osmium:downloadUpdate', () => updaterService.downloadUpdate());
  secureHandle('osmium:getUpdaterStatus', () => updaterService.getStatus());
  secureHandle('osmium:openReleasePage', () => updaterService.openReleasePage());
  secureHandle('osmium:startDictation', () => dictationService.start());
  secureHandle('osmium:dictationAudio', (_e, samples: unknown) => dictationService.audio(samples));
  secureHandle('osmium:getSpeechModels', () => dictationService.models());
  secureHandle('osmium:downloadSpeechModel', (_e, id: unknown) => dictationService.download(id));
  secureHandle('osmium:cancelSpeechDownload', (_e, id: unknown) => dictationService.cancelDownload(id));
  secureHandle('osmium:removeSpeechModel', (_e, id: unknown) => dictationService.removeModel(id));
  secureHandle('osmium:stopDictation', () => dictationService.stop());

  secureHandle('osmium:pickVaultFolder', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      title: 'Select Vault Folder',
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  secureHandle('osmium:pickImageFiles', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      title: 'Select Images for Moodboard',
      filters: [
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif'] },
      ],
    });
    if (result.canceled) return [];
    return result.filePaths;
  });

  secureHandle('osmium:openVault', async (_e, vaultPath: string) => {
    const currentRoot = vaultService.getVaultPath();
    const isSameVault =
      Boolean(currentRoot) &&
      path.resolve(vaultPath).toLowerCase() === path.resolve(currentRoot!).toLowerCase();
    if (!isSameVault) {
      if (syncHostService.isHosting()) {
        await syncHostService.stop();
      }
      if (syncClientService.isConnected()) {
        await syncClientService.disconnect();
      }
    }
    soloHistoryLastSnapshot.clear();
    const snapshot = await vaultService.openVault(vaultPath);
    await recordRecentVault(snapshot.vaultPath, snapshot.vaultName);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('osmium:syncStateChanged', await getCurrentSyncState());
    }
    return snapshot;
  });

  secureHandle(
    'osmium:createVault',
    async (_e, vaultPath: string, withSample: boolean) => {
      if (syncHostService.isHosting()) {
        await syncHostService.stop();
      }
      if (syncClientService.isConnected()) {
        await syncClientService.disconnect();
      }
      if (withSample) {
        await createSampleWorldbuildingVault(vaultPath);
      } else {
        await fs.mkdir(vaultPath, { recursive: true });
      }
      await vaultService.openVault(vaultPath);
      await ensureOwnershipOnNewVault(vaultPath);
      const snapshot = vaultService.getSnapshot();
      await recordRecentVault(snapshot.vaultPath, snapshot.vaultName);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('osmium:syncStateChanged', await getCurrentSyncState());
      }
      return snapshot;
    }
  );

  secureHandle('osmium:saveVaultConfig', async (_e, config: VaultConfig) => {
    await vaultService.saveVaultConfig(config);
    if (syncHostService.isHosting()) {
      const cfg = await readAppConfig();
      syncHostService.broadcastPreferencesUpdate(
        config.syncPrefs ?? DEFAULT_SYNC_PREFERENCES,
        config.graph,
        cfg.theme
      );
      syncHostService.broadcastChronology();
    }
  });

  secureHandle('osmium:readFile', async (_e, relPath: string) => {
    const content = await vaultService.readFile(relPath);
    const norm = normalizeVaultPath(relPath);
    if (norm.toLowerCase().endsWith('.md') && !soloHistoryLastSnapshot.has(norm)) {
      soloHistoryLastSnapshot.set(norm, { content, at: Date.now() - 8000 });
    }
    return content;
  });

  secureHandle('osmium:writeFile', async (_e, relPath: string, content: string) =>
    writeVaultFile(relPath, content)
  );

  const createNote = async (relPath: string, content?: string) => {
    const res = await vaultService.createNote(relPath, content);
    mapLocations.schedule();
    if (syncHostService.isHosting()) {
      await syncHostService.notifyMasterFileOp('createNote', res.path);
    } else if (syncClientService.isConnected()) {
      const text = await vaultService.readFile(res.path);
      await syncClientService.sendFileOp('createNote', res.path, {
        contentBase64: Buffer.from(text, 'utf-8').toString('base64'),
      });
    }
    return res;
  };
  guardedHandle('osmium:createNote', (_e, relPath: string, content?: string) => createNote(relPath, content));

  guardedHandle('osmium:createFolder', async (_e, relPath: string) => {
    const snap = await vaultService.createFolder(relPath);
    if (syncHostService.isHosting()) {
      await syncHostService.notifyMasterFileOp('createFolder', relPath);
    } else if (syncClientService.isConnected()) {
      await syncClientService.sendFileOp('createFolder', relPath);
    }
    return snap;
  });

  guardedHandle('osmium:createCanvas', async (_e, relPath: string) => {
    const res = await vaultService.createCanvas(relPath);
    if (syncHostService.isHosting()) {
      await syncHostService.notifyMasterFileOp('createCanvas', res.path);
    } else if (syncClientService.isConnected()) {
      const text = await vaultService.readFile(res.path);
      await syncClientService.sendFileOp('createCanvas', res.path, {
        contentBase64: Buffer.from(text, 'utf-8').toString('base64'),
      });
    }
    return res;
  });

  guardedHandle('osmium:createMap', async (_e, relPath: unknown, content: unknown) => {
    if (typeof relPath !== 'string' || typeof content !== 'string' || !parseMap(content)) throw new Error('Not a map.');
    const res = await vaultService.createMap(relPath, content);
    if (syncHostService.isHosting()) {
      await syncHostService.notifyMasterFileOp('createCanvas', res.path);
    } else if (syncClientService.isConnected()) {
      // Maps travel like moodboards: a text file that is edited live.
      await syncClientService.sendFileOp('createCanvas', res.path, { contentBase64: Buffer.from(res.content, 'utf-8').toString('base64') });
    }
    // Every map has a note of its own that describes it.
    const note = await createNote(res.about, aboutText(res.path));
    return { path: res.path, about: note.path, snapshot: note.snapshot };
  });
  guardedHandle('osmium:createMapNote', async (_e, mapPath: unknown) => {
    if (typeof mapPath !== 'string' || !isMapPath(mapPath)) throw new Error('Not a map.');
    const res = await createNote(vaultService.freeAboutPath(mapPath), aboutText(mapPath));
    return { path: res.path, snapshot: res.snapshot };
  });
  secureHandle('osmium:getMapIndex', () => mapLocations.index());
  secureHandle('osmium:getMapPacks', () => mapPacks.list());
  secureHandle('osmium:downloadMapPack', (_e, id: unknown) => void mapPacks.download(id));
  secureHandle('osmium:removeMapPack', (_e, id: unknown) => mapPacks.remove(id));
  secureHandle('osmium:readMapPack', (_e, id: unknown) => mapPacks.read(id));

  guardedHandle('osmium:createKanban', async (_e, relPath: string) => {
    const res = await vaultService.createKanban(relPath);
    if (syncHostService.isHosting()) {
      await syncHostService.notifyMasterFileOp('createKanban', res.path);
    } else if (syncClientService.isConnected()) {
      const text = await vaultService.readFile(res.path);
      await syncClientService.sendFileOp('createKanban', res.path, {
        contentBase64: Buffer.from(text, 'utf-8').toString('base64'),
      });
    }
    return res;
  });

  guardedHandle(
    'osmium:renameEntry',
    async (_e, oldPath: string, newPath: string, updateLinks: boolean) => {
      if (syncClientService.isConnected()) {
        await syncClientService.sendFileOp('renameEntry', oldPath, { newPath, updateLinks });
      }
      const snap = await vaultService.renameEntry(oldPath, newPath, updateLinks);
      await mapLocations.moved(oldPath, newPath);
      mapLocations.schedule();
      if (syncHostService.isHosting()) {
        await syncHostService.notifyMasterFileOp('renameEntry', oldPath, { newPath, updateLinks });
      }
      return snap;
    }
  );

  guardedHandle(
    'osmium:moveEntry',
    async (_e, oldPath: string, targetFolder: string, updateLinks: boolean) => {
      if (syncClientService.isConnected()) {
        await syncClientService.sendFileOp('moveEntry', oldPath, { targetFolder, updateLinks });
      }
      const snap = await vaultService.moveEntry(oldPath, targetFolder, updateLinks);
      const base = path.posix.basename(normalizeVaultPath(oldPath));
      const folder = normalizeVaultPath(targetFolder).replace(/\/$/, '');
      await mapLocations.moved(oldPath, folder ? `${folder}/${base}` : base);
      mapLocations.schedule();
      if (syncHostService.isHosting()) {
        await syncHostService.notifyMasterFileOp('moveEntry', oldPath, {
          targetFolder,
          updateLinks,
        });
      }
      return snap;
    }
  );

  guardedHandle('osmium:deleteEntry', async (_e, relPath: string) => {
    if (syncClientService.isConnected()) {
      await syncClientService.sendFileOp('deleteEntry', relPath);
    }
    const snap = await vaultService.deleteEntry(relPath);
    mapLocations.schedule();
    if (syncHostService.isHosting()) {
      await syncHostService.notifyMasterFileOp('deleteEntry', relPath);
    }
    return snap;
  });

  // ---- Images in notes (0.10) ----
  const syncNewFile = async (relPath: string) => {
    if (syncHostService.isHosting()) {
      await syncHostService.notifyMasterFileOp('writeFile', relPath);
    } else if (syncClientService.isConnected()) {
      const buf = await vaultService.readBinaryFile(relPath);
      await syncClientService.sendFileOp('writeFile', relPath, { contentBase64: buf.toString('base64') });
    }
  };

  /** Save an image (compressed by the window) into the vault's attachments folder. */
  const saveImageAttachment = async (bytes: unknown, notePath: unknown, stamp?: string) => {
    if (!(bytes instanceof Uint8Array) || bytes.length === 0) throw new Error('No image data.');
    if (bytes.length > MAX_IMAGE_BYTES) throw new Error('Image is larger than 40 MB.');
    const ext = sniffImageType(bytes);
    if (!ext) throw new Error('That file is not a supported image.');
    if (stamp !== undefined) {
      const base = safeNoteName(String(stamp).replace(/\.[a-z0-9]+$/i, '')) || 'Stamp';
      const res = await vaultService.writeNewBinaryFile(`${OWN_STAMP_FOLDER}/${base}${ext}`, Buffer.from(bytes));
      await syncNewFile(res.path);
      return res;
    }
    const snapNow = vaultService.getSnapshot();
    const note = typeof notePath === 'string' ? snapNow.notes[notePath] : undefined;
    const folder = attachmentsFolder(vaultService.getConfig()?.attachmentsFolder);
    const name = attachmentFileName(note?.title ?? 'Image', ext);
    const res = await vaultService.writeNewBinaryFile(`${folder}/${name}`, Buffer.from(bytes));
    await syncNewFile(res.path);
    return res;
  };
  guardedHandle('osmium:saveImageAttachment', (_e, bytes: unknown, notePath: unknown) =>
    saveImageAttachment(bytes, notePath)
  );

  guardedHandle('osmium:saveStampPicture', (_e, bytes: unknown, name: unknown) =>
    saveImageAttachment(bytes, null, typeof name === 'string' ? name : '')
  );

  // Spreadsheets
  secureHandle('osmium:readSheet', (_e, relPath: unknown) => sheetFiles.read(relPath));
  guardedHandle('osmium:saveSheet', async (_e, relPath: string, bytes: unknown, stamp: unknown) => {
    const res = await sheetFiles.save(relPath, bytes, stamp);
    if (res.ok) await syncNewFile(normalizeVaultPath(relPath));
    return res;
  });
  guardedHandle('osmium:createSheet', async (_e, relPath: string, bytes: unknown) => {
    checkSheetBytes(relPath, bytes);
    const res = await vaultService.writeNewBinaryFile(normalizeVaultPath(relPath), Buffer.from(bytes));
    await syncNewFile(res.path);
    return res;
  });

  // Pictures and PDFs made in the window. The person picks the place; only these kinds are written.
  const MAX_EXPORT_BYTES = 200 * 1024 * 1024;
  const startsWith = (b: Uint8Array, sig: number[]) => sig.every((v, i) => b[i] === v);
  const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  secureHandle('osmium:saveExport', async (_e, name: unknown, bytes: unknown): Promise<boolean> => {
    if (!(bytes instanceof Uint8Array) || bytes.length === 0 || bytes.length > MAX_EXPORT_BYTES) throw new Error('Nothing to save.');
    const ext = startsWith(bytes, PNG_SIGNATURE) ? 'png' : startsWith(bytes, [0xff, 0xd8, 0xff]) ? 'jpg' : startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]) ? 'pdf' : null;
    if (!ext) throw new Error('Only pictures and PDFs can be saved.');
    const base = (typeof name === 'string' ? name : '').replace(/\.[a-z]+$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim().slice(0, 100) || 'Moodboard';
    const options = {
      title: ext === 'pdf' ? 'Save PDF' : 'Save picture',
      defaultPath: `${base}.${ext}`,
      filters: [{ name: ext === 'pdf' ? 'PDF' : ext === 'jpg' ? 'JPEG picture' : 'PNG picture', extensions: [ext] }],
    };
    const res = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options);
    if (res.canceled || !res.filePath) return false;
    const target = path.extname(res.filePath).toLowerCase() === `.${ext}` ? res.filePath : `${res.filePath}.${ext}`;
    await fs.writeFile(target, bytes);
    return true;
  });
  // Notes exported as documents. As above: the person picks the place, and the content must be what the ending says.
  const DOCUMENTS: Record<string, { name: string; is: (b: Buffer) => boolean }> = {
    pdf: { name: 'PDF', is: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
    docx: { name: 'Word document', is: (b) => b.subarray(0, 4).toString('latin1') === 'PK\u0003\u0004' && b.includes('word/document.xml') },
    epub: { name: 'EPUB book', is: (b) => b.subarray(0, 4).toString('latin1') === 'PK\u0003\u0004' && b.subarray(0, 120).includes('application/epub+zip') },
    html: { name: 'Web page', is: (b) => /^<!doctype html>/i.test(b.subarray(0, 15).toString('latin1')) },
  };
  let lastExport: string | null = null;
  secureHandle('osmium:saveDocument', async (_e, name: unknown, bytes: unknown, format: unknown): Promise<string | null> => {
    const kind = typeof format === 'string' && Object.hasOwn(DOCUMENTS, format) ? DOCUMENTS[format] : null;
    if (!kind || !(bytes instanceof Uint8Array) || bytes.length > 2 * MAX_EXPORT_BYTES || !kind.is(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))) throw new Error('This document can’t be saved.');
    const base = (typeof name === 'string' ? name : '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '').slice(0, 100) || 'Notes';
    const ext = format as string;
    const options = { title: 'Export', defaultPath: `${base}.${ext}`, filters: [{ name: kind.name, extensions: [ext] }] };
    const res = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options);
    if (res.canceled || !res.filePath) return null;
    const target = path.extname(res.filePath).toLowerCase() === `.${ext}` ? res.filePath : `${res.filePath}.${ext}`;
    try {
      await fs.writeFile(target, bytes);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      throw new Error(code === 'EBUSY' || code === 'EPERM' ? 'The file is open in another app. Close it there, or save under another name.' : 'The file could not be saved there.');
    }
    lastExport = target;
    return path.basename(target);
  });
  secureHandle('osmium:showExport', (): void => {
    if (lastExport) shell.showItemInFolder(lastExport);
  });
  secureHandle('osmium:printPdf', (_e, html: unknown, name: unknown) => printPdf(html, name));
  secureHandle('osmium:stopPrinting', (_e, name: unknown) => stopPrinting(name));
  secureHandle('osmium:exportFonts', (_e, families: unknown) => fontCss(path.join(process.env.OSMIUM_APP_ROOT || path.resolve(__dirname, '..'), 'dist', 'assets'), families));
  secureHandle('osmium:copyPicture', async (_e, png: unknown): Promise<void> => {
    if (!(png instanceof Uint8Array) || png.length > MAX_EXPORT_BYTES || !startsWith(png, PNG_SIGNATURE)) throw new Error('No picture to copy.');
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) })]);
  });

  /**
   * Permanently delete an image — only when it is an image file that no note embeds or links any
   * more (the Gallery / "image removed" prompt). Never touches anything else.
   */
  guardedHandle('osmium:deleteImagePermanently', async (_e, relPath: unknown) => {
    if (typeof relPath !== 'string' || !isImagePath(relPath)) throw new Error('Not an image.');
    const snapNow = vaultService.getSnapshot();
    const entry = snapNow.entries.find((en) => en.path === relPath);
    if (!entry || entry.kind !== 'attachment') throw new Error('Image not found.');
    const refs = (snapNow.backlinksByTarget[relPath] ?? []).filter((l) => l.sourcePath !== relPath);
    if (refs.length > 0) throw new Error('This image is still used in a note.');
    if (syncClientService.isConnected()) await syncClientService.sendFileOp('deleteEntry', relPath);
    const snap = await vaultService.deletePermanently(relPath);
    if (syncHostService.isHosting()) await syncHostService.notifyMasterFileOp('deleteEntry', relPath);
    return snap;
  });

  guardedHandle(
    'osmium:importExternalFile',
    async (_e, sourceAbsPath: string, targetFolder: string) => {
      const res = await vaultService.importExternalFile(sourceAbsPath, targetFolder);
      if (syncHostService.isHosting()) {
        await syncHostService.notifyMasterFileOp('writeFile', res.path);
      } else if (syncClientService.isConnected()) {
        const buf = await vaultService.readBinaryFile(res.path);
        await syncClientService.sendFileOp('writeFile', res.path, {
          contentBase64: buf.toString('base64'),
        });
      }
      return res;
    }
  );

  secureHandle('osmium:revealInExplorer', async (_e, relPath: string) => {
    const abs = vaultService.resolveSafePath(relPath);
    shell.showItemInFolder(abs);
  });

  secureHandle('osmium:searchVault', async (_e, query: string) => {
    return vaultService.searchVault(query);
  });

  secureHandle('osmium:getUnlinkedMentions', async (_e, targetPath: string) => {
    return vaultService.getUnlinkedMentions(targetPath);
  });

  guardedHandle(
    'osmium:linkUnlinkedMention',
    async (
      _e,
      sourcePath: string,
      startOffset: number,
      endOffset: number,
      targetTitle: string
    ) => {
      const snap = await vaultService.linkUnlinkedMention(
        sourcePath,
        startOffset,
        endOffset,
        targetTitle
      );
      if (syncHostService.isHosting()) {
        await syncHostService.notifyMasterFileOp('writeFile', sourcePath);
      } else if (syncClientService.isConnected()) {
        const text = await vaultService.readFile(sourcePath);
        await syncClientService.sendFileOp('writeFile', sourcePath, {
          contentBase64: Buffer.from(text, 'utf-8').toString('base64'),
        });
      }
      return snap;
    }
  );

  secureHandle(
    'osmium:getGraphData',
    async (_e, settings: GraphSettings, localCenterPath?: string | null) => {
      return vaultService.getGraphData(settings, localCenterPath);
    }
  );

  // ---- Real-Time Collaboration & Syncing Handlers ----

  secureHandle('osmium:getSyncState', () => getCurrentSyncState());

  secureHandle('osmium:claimVaultOwnership', async () => {
    const cfg = await readAppConfig();
    if (!cfg.userProfile || !cfg.userProfilePrivateKey) {
      throw new Error('Set up your User Profile before claiming vault ownership.');
    }
    const vc = vaultService.getConfig();
    if (!vc) throw new Error('No vault is open.');
    if (vc.syncedOrigin) {
      throw new Error(
        `This vault is a synced copy owned by ${vc.syncedOrigin.ownerName}. Fork it as your own vault instead.`
      );
    }
    if (vc.ownership && verifyVaultOwnership(vc.ownership)) {
      if (vc.ownership.ownerProfileId !== cfg.userProfile.id) {
        throw new Error(`Vault ownership is already held by ${vc.ownership.ownerDisplayName}.`);
      }
      return vaultService.getSnapshot();
    }

    const ownership = createSignedOwnership({
      profile: cfg.userProfile,
      privateKey: cfg.userProfilePrivateKey,
    });
    await vaultService.saveVaultConfig({ ...vc, ownership });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('osmium:syncStateChanged', await getCurrentSyncState());
    }
    return vaultService.getSnapshot();
  });

  secureHandle('osmium:forkVaultAsNewOwner', async (_e, targetFolderPath: string) => {
    const cfg = await readAppConfig();
    if (!cfg.userProfile || !cfg.userProfilePrivateKey) {
      throw new Error('Set up your User Profile first.');
    }
    const currentRoot = vaultService.getVaultPath();
    if (!currentRoot) throw new Error('No vault is open.');
    const absTarget = path.resolve(targetFolderPath);
    if (absTarget.toLowerCase() === path.resolve(currentRoot).toLowerCase()) {
      throw new Error('Choose a new empty folder to fork this vault into.');
    }
    await fs.mkdir(absTarget, { recursive: true });
    await fs.cp(currentRoot, absTarget, {
      recursive: true,
      filter: (src) => {
        const rel = path.relative(currentRoot, src);
        return !rel.split(path.sep).some((p) => p === '.osmium' || p === '.git');
      },
    });
    if (syncClientService.isConnected()) {
      await syncClientService.disconnect();
    }
    await vaultService.openVault(absTarget);
    const vc = vaultService.getConfig();
    if (vc) {
      const ownership = createSignedOwnership({
        vaultId: crypto.randomUUID(),
        profile: cfg.userProfile,
        privateKey: cfg.userProfilePrivateKey,
      });
      await vaultService.saveVaultConfig({
        ...vc,
        ownership,
        syncedOrigin: undefined,
      });
    }
    const snap = vaultService.getSnapshot();
    await recordRecentVault(snap.vaultPath, snap.vaultName);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('osmium:syncStateChanged', await getCurrentSyncState());
    }
    return snap;
  });

  secureHandle(
    'osmium:startSyncSession',
    async (
      _e,
      options?: { enableTunnel?: boolean; requireApproval?: boolean; inviteMinutes?: number }
    ) => {
      const cfg = await readAppConfig();
      if (!cfg.userProfile) {
        throw new Error('Set up your User Profile before starting a live session.');
      }
      if (syncClientService.isConnected()) {
        await syncClientService.disconnect();
      }
      return syncHostService.start(cfg.userProfile, {
        enableTunnel: Boolean(options?.enableTunnel),
        requireApproval: options?.requireApproval !== false,
        inviteMinutes: clampInviteMinutes(options?.inviteMinutes),
      });
    }
  );

  // ---- Session controls (0.12): only meaningful while hosting ----
  const assertHosting = () => {
    if (!syncHostService.isHosting()) throw new Error('No live session is running.');
  };
  secureHandle('osmium:approveSyncJoin', async (_e, requestId: string, access: SyncAccess) => {
    assertHosting();
    await syncHostService.approveJoin(String(requestId), access === 'view' ? 'view' : 'edit');
    return getCurrentSyncState();
  });
  secureHandle('osmium:denySyncJoin', async (_e, requestId: string) => {
    assertHosting();
    syncHostService.denyJoin(String(requestId));
    return getCurrentSyncState();
  });
  secureHandle('osmium:kickSyncPeer', async (_e, peerId: string, block: boolean) => {
    assertHosting();
    syncHostService.kickPeer(String(peerId), Boolean(block));
    return getCurrentSyncState();
  });
  secureHandle('osmium:setSyncPeerAccess', async (_e, peerId: string, access: SyncAccess) => {
    assertHosting();
    syncHostService.setPeerAccess(String(peerId), access === 'view' ? 'view' : 'edit');
    return getCurrentSyncState();
  });
  secureHandle('osmium:setSyncRequireApproval', async (_e, on: boolean) => {
    assertHosting();
    syncHostService.setRequireApproval(Boolean(on));
    return getCurrentSyncState();
  });
  secureHandle('osmium:rotateSyncInvite', async (_e, inviteMinutes?: number) => {
    assertHosting();
    return syncHostService.rotateInvite(
      inviteMinutes === undefined ? undefined : clampInviteMinutes(inviteMinutes)
    );
  });

  // ---- Chronology (0.12) ----
  // The window lost track of the snapshots (a gap, or it reloaded): start it over with a full one.
  secureHandle('osmium:resyncSnapshot', async () => {
    snapshotEncoder.reset();
    return vaultService.getVaultPath() ? vaultService.getSnapshot() : null;
  });

  secureHandle('osmium:getNodeColors', async (_e, settings: GraphSettings) => {
    const out: Record<string, string> = {};
    if (!vaultService.getVaultPath()) return out;
    const graph = vaultService.getGraphData({ ...DEFAULT_GRAPH_SETTINGS, ...(settings ?? {}) }, null);
    for (const n of graph.nodes) if (n.path && n.color) out[n.path] = n.color;
    return out;
  });

  secureHandle('osmium:getStrataLayout', async () => {
    if (syncClientService.isConnected()) return { layout: syncClientService.getStrataLayout(), source: 'host' as const };
    if (!vaultService.getVaultPath()) return { layout: null, source: 'local' as const };
    return { layout: await vaultService.readStrataLayout(), source: 'local' as const };
  });

  secureHandle('osmium:saveStrataLayout', async (_e, layoutIn: unknown) => {
    // In someone else's session the host's layout is the one everybody uses.
    if (syncClientService.isConnected() || !vaultService.getVaultPath()) return { saved: false };
    const layout = sanitizeStrataLayout(layoutIn);
    if (!layout) throw new Error('That isn\'t a valid city layout.');
    await vaultService.writeStrataLayout(layout);
    void syncHostService.broadcastStrataLayout(layout);
    return { saved: true };
  });

  secureHandle(
    'osmium:setChronologyCalendar',
    async (_e, calendarIn: unknown): Promise<{ status: 'saved' | 'requested'; conflicts: number }> => {
      const cfg = vaultService.getConfig();
      if (!cfg) throw new Error('No vault is open.');
      const calendar = normalizeCalendar(calendarIn);
      const conflicts = calendarConflicts(vaultService.getChronologySources(), calendar).length;
      if (syncClientService.isConnected()) {
        assertSessionWritable();
        await syncClientService.requestCalendarChange(calendar, conflicts);
        return { status: 'requested', conflicts };
      }
      await vaultService.saveVaultConfig({ ...cfg, chronology: { ...cfg.chronology, calendar } });
      syncHostService.broadcastChronology();
      pushVaultConfig();
      return { status: 'saved', conflicts };
    }
  );

  secureHandle('osmium:stopSyncSession', async () => {
    await syncHostService.stop();
    return getCurrentSyncState();
  });

  secureHandle('osmium:previewSyncPendingChange', async (_e, id: string) => {
    await assertLocalUserIsVaultMaster();
    return syncHostService.previewPendingChange(String(id));
  });

  secureHandle(
    'osmium:reviewSyncPendingChange',
    async (_e, id: string, decision: 'approve' | 'reject') => {
      await assertLocalUserIsVaultMaster();
      if (decision === 'approve') await syncHostService.approvePendingChange(String(id));
      else if (decision === 'reject') await syncHostService.rejectPendingChange(String(id));
      else throw new Error('Unknown decision');
      await pushSyncState();
      return getCurrentSyncState();
    }
  );

  secureHandle('osmium:reviewAllSyncPendingChanges', async (_e, decision: 'approve' | 'reject') => {
    await assertLocalUserIsVaultMaster();
    if (decision !== 'approve' && decision !== 'reject') throw new Error('Unknown decision');
    const res = await syncHostService.resolveAllPending(decision);
    await pushSyncState();
    return { state: await getCurrentSyncState(), errors: res.errors };
  });

  secureHandle('osmium:enableSyncTunnel', () => syncHostService.enableTunnel());
  secureHandle('osmium:disableSyncTunnel', () => syncHostService.disableTunnel());

  secureHandle('osmium:updateSyncPreferences', async (_e, prefs: SyncPreferences) => {
    const vc = vaultService.getConfig();
    if (!vc) throw new Error('No vault is open.');
    const nextConfig: VaultConfig = { ...vc, syncPrefs: prefs };
    await vaultService.saveVaultConfig(nextConfig);
    if (syncHostService.isHosting()) {
      const cfg = await readAppConfig();
      syncHostService.broadcastPreferencesUpdate(prefs, nextConfig.graph, cfg.theme);
    }
    return vaultService.getSnapshot();
  });

  secureHandle('osmium:inspectSyncLink', async (_e, linkUrl: string) => {
    const cfg = await readAppConfig();
    const { parseSyncShareUrl } = await import('../shared/sync/syncProtocol');
    const parsed = parseSyncShareUrl(linkUrl);
    const knownPath = parsed ? cfg.syncedVaultFolders?.[parsed.vaultId] ?? null : null;
    if (syncHostService.isHosting()) {
      await syncHostService.stop();
    }
    const res = await syncClientService.inspectJoinLink(linkUrl, cfg.userProfile ?? null, knownPath);
    if (res.stage === 'ready' && res.existingVaultPath && res.vaultId) {
      const nextMap = { ...(cfg.syncedVaultFolders ?? {}), [res.vaultId]: res.existingVaultPath };
      await writeAppConfig({ ...cfg, syncedVaultFolders: nextMap });
    }
    return res;
  });

  secureHandle(
    'osmium:finalizeSyncJoin',
    async (
      _e,
      params: { folderPath: string; strategy: 'override' | 'copy'; newCopyFolderPath?: string }
    ) => {
      const destPath = await syncClientService.finalizeSyncIntoFolder(
        params.folderPath,
        params.strategy,
        params.newCopyFolderPath
      );
      const state = syncClientService.getState();
      if (state.vaultId) {
        const cfg = await readAppConfig();
        await writeAppConfig({
          ...cfg,
          syncedVaultFolders: {
            ...(cfg.syncedVaultFolders ?? {}),
            [state.vaultId]: destPath,
          },
        });
      }
      return { vaultPath: destPath, state, snapshot: vaultService.getSnapshot() };
    }
  );

  secureHandle('osmium:getLastSyncLog', () =>
    syncLogService.getLastSessionLog(vaultService.getVaultPath())
  );

  secureHandle('osmium:openSyncLogsFolder', async () => {
    const dir = syncLogService.getLogsDirectory(vaultService.getVaultPath());
    await fs.mkdir(dir, { recursive: true });
    await shell.openPath(dir);
  });

  secureHandle('osmium:disconnectSyncSession', async () => {
    await syncClientService.disconnect();
    return getCurrentSyncState();
  });

  secureHandle('osmium:getPendingSyncLink', () => {
    const url = pendingDeepLinkUrl;
    pendingDeepLinkUrl = null;
    return url;
  });

  secureHandle('osmium:joinSyncNote', async (_e, notePath: string) => {
    if (syncHostService.isHosting()) {
      return syncHostService.getMasterNoteYState(notePath);
    }
    if (syncClientService.isConnected()) {
      return syncClientService.joinNote(notePath);
    }
    throw new Error('No active sync session');
  });

  secureHandle('osmium:sendSyncNoteUpdate', async (_e, notePath: string, updateBase64: string) => {
    if (syncHostService.isHosting()) {
      await syncHostService.applyMasterYUpdate(notePath, updateBase64);
    } else if (syncClientService.isConnected()) {
      syncClientService.sendLocalYUpdate(notePath, updateBase64);
    }
  });

  secureHandle('osmium:sendSyncAwareness', async (_e, notePath: string, awarenessBase64: string) => {
    if (syncHostService.isHosting()) {
      syncHostService.sendMasterAwareness(notePath, awarenessBase64);
    } else if (syncClientService.isConnected()) {
      syncClientService.sendLocalAwareness(notePath, awarenessBase64);
    }
  });

  secureHandle('osmium:lockSelection', async (_e, notePath: string, from: number, to: number) => {
    if (syncHostService.isHosting()) {
      return syncHostService.lockSelection(notePath, from, to);
    }
    if (syncClientService.isConnected()) {
      return syncClientService.lockSelection(notePath, from, to);
    }
    throw new Error('Start or join a live session to lock selections.');
  });

  secureHandle('osmium:unlockSelection', async (_e, notePath: string, lockId: string) => {
    if (syncHostService.isHosting()) {
      await syncHostService.unlockSelection(notePath, lockId);
      return;
    }
    if (syncClientService.isConnected()) {
      await syncClientService.unlockSelection(notePath, lockId);
      return;
    }
  });

  secureHandle('osmium:getNoteHistory', async (_e, notePath: string) => {
    if (syncClientService.isConnected()) {
      return syncClientService.getNoteHistory(notePath);
    }
    if (syncHostService.isHosting()) {
      return syncHostService.getNoteHistory(notePath);
    }
    const root = vaultService.getVaultPath();
    if (!root) return [];
    return listNoteRevisions(root, normalizeVaultPath(notePath));
  });

  secureHandle('osmium:getRevisionDiff', async (_e, notePath: string, revisionId: string) => {
    if (syncClientService.isConnected()) {
      return syncClientService.getRevisionDiff(notePath, revisionId);
    }
    if (syncHostService.isHosting()) {
      return syncHostService.getRevisionDiff(notePath, revisionId);
    }
    const root = vaultService.getVaultPath();
    if (!root) throw new Error('No vault open');
    const norm = normalizeVaultPath(notePath);
    const cur = await vaultService.readFile(norm).catch(() => '');
    return getNoteRevisionDetail(root, norm, revisionId, cur);
  });

  secureHandle('osmium:restoreRevision', async (_e, notePath: string, revisionId: string) => {
    if (syncClientService.isConnected()) {
      return syncClientService.restoreRevision(notePath, revisionId);
    }
    if (syncHostService.isHosting()) {
      return syncHostService.restoreRevision(notePath, revisionId);
    }
    const root = vaultService.getVaultPath();
    if (!root) throw new Error('No vault open');
    const norm = normalizeVaultPath(notePath);
    const target = await getRevisionContent(root, norm, revisionId);
    const prev = await vaultService.readFile(norm).catch(() => '');
    await vaultService.writeFile(norm, target);
    const cfg = await readAppConfig();
    await recordNoteRevision({
      vaultRoot: root,
      notePath: norm,
      author: cfg.userProfile ?? { id: 'local', displayName: 'Local Author', avatarColor: '#5E9EA0' },
      previousContent: prev,
      nextContent: target,
      isRestore: true,
    });
    vaultService.emitSnapshotRefresh([{ eventType: 'change', path: norm, external: false }]);
    return target;
  });
}

if (gotSingleInstanceLock) {
  app.on('second-instance', (_event, argv) => {
    const link = extractSyncLinkFromArgv(argv);
    if (link) {
      forwardDeepLinkToWindow(link);
    } else if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on('open-url', (event, url) => {
    event.preventDefault();
    if (url.startsWith('osmium://sync')) {
      forwardDeepLinkToWindow(url);
    }
  });

  app.whenReady().then(async () => {
    // The Mac menu would otherwise use the package's internal name, which stays "osmium" so settings are found.
    if (process.platform === 'darwin') {
      app.setAboutPanelOptions({ applicationName: 'Nebulore', applicationVersion: app.getVersion() });
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          {
            label: 'Nebulore',
            submenu: [
              { role: 'about', label: 'About Nebulore' },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide', label: 'Hide Nebulore' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit', label: 'Quit Nebulore' },
            ],
          },
          { role: 'fileMenu' },
          { role: 'editMenu' },
          { role: 'viewMenu' },
          { role: 'windowMenu' },
        ])
      );
    }
    try {
      if (process.defaultApp && process.argv.length >= 2) {
        app.setAsDefaultProtocolClient('osmium', process.execPath, [path.resolve(process.argv[1])]);
      } else {
        app.setAsDefaultProtocolClient('osmium');
      }
    } catch {
      // Non-fatal on sandboxes or AppImage runs without desktop integration
    }

    protocol.handle('osmium-vault', async (request) => {
      try {
        const url = new URL(request.url);
        const relPath = decodeURIComponent(url.pathname).replace(/^\/+/, '');
        const absPath = vaultService.resolveSafePath(relPath);
        return net.fetch(pathToFileURL(absPath).toString());
      } catch {
        return new Response('Not found', { status: 404 });
      }
    });

    registerIpcHandlers();
    mcpIntegration.registerIpc();
    // Migrate any plaintext identity key written by older versions to encrypted storage.
    try {
      const cfg = await readAppConfig();
      if (cfg.userProfilePrivateKey) await writeAppConfig(cfg);
    } catch {
      // non-fatal
    }
    await createWindow();
    void mcpIntegration.init();
    if (process.env.OSMIUM_LIVE_PATCH_REJECTED) {
      const rejected = process.env.OSMIUM_LIVE_PATCH_REJECTED;
      mainWindow?.webContents.once('did-finish-load', () => {
        mainWindow?.webContents.send(
          'osmium:syncToast',
          `Ignored an unsigned update (v${rejected}). Nebulore is running the installed version safely.`
        );
      });
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) void createWindow();
    });
  });
}

app.on('window-all-closed', async () => {
  terminalService.killAll();
  await mcpIntegration.stop().catch(() => undefined);
  await syncHostService.stop();
  await syncClientService.disconnect();
  dictationService.dispose();
  updaterService.dispose();
  await vaultService.close();
  if (process.platform !== 'darwin') app.quit();
});
