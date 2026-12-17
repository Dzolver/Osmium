import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, net, protocol, shell } from 'electron';
import { pathToFileURL } from 'node:url';
import {
  DEFAULT_SYNC_PREFERENCES,
  normalizeVaultPath,
} from '../shared/constants';
import type {
  AppConfig,
  GraphSettings,
  SyncPreferences,
  SyncSessionState,
  ThemeSettings,
  UserProfile,
  VaultConfig,
} from '../shared/types';
import { DEFAULT_THEME_SETTINGS, resolveTheme } from '../shared/themes';
import { createSampleWorldbuildingVault } from './services/sampleVault';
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
import { VaultService } from './services/vaultService';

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
});

const vaultService = new VaultService({
  trashItem: async (fullPath: string) => {
    await shell.trashItem(fullPath);
  },
  onVaultUpdated: (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('osmium:vaultUpdated', payload);
    }
  },
});

const syncLogService = new SyncLogService(app.getPath('userData'));

const syncHostService = new SyncHostService(vaultService, app.getPath('userData'), {
  syncLog: syncLogService,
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
      await writeAppConfig({ ...cfg, theme: payload.theme });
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
    await recordRecentVault(snapshot.vaultPath, snapshot.vaultName);
    vaultService.emitSnapshotRefresh([]);
  },
  onToast: (message) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('osmium:syncToast', message);
    }
  },
  getRunningVersion: () => getRunningAppVersion(),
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
      theme: parsed.theme ?? DEFAULT_THEME_SETTINGS,
      editorZoom: typeof parsed.editorZoom === 'number' ? parsed.editorZoom : 1,
      graphNodeHoverPreview:
        typeof parsed.graphNodeHoverPreview === 'boolean' ? parsed.graphNodeHoverPreview : true,
      updateFeedUrl: typeof parsed.updateFeedUrl === 'string' ? parsed.updateFeedUrl : '',
      lastSeenVersion:
        typeof parsed.lastSeenVersion === 'string' ? parsed.lastSeenVersion : undefined,
      userProfile: parsed.userProfile,
      userProfilePrivateKey: parsed.userProfilePrivateKey,
      syncedVaultFolders: parsed.syncedVaultFolders ?? {},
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
  await fs.writeFile(getAppConfigPath(), JSON.stringify(next, null, 2), 'utf-8');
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
  return syncHostService.getState(cfg.userProfile ?? null);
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

async function createWindow(): Promise<void> {
  const cfg = await readAppConfig();
  const resolved = resolveTheme(cfg.theme);
  const appRoot = process.env.OSMIUM_APP_ROOT || path.resolve(__dirname, '..');
  const bundledRoot = process.env.OSMIUM_BUNDLED_ROOT || path.resolve(__dirname, '..');

  const isLinux = process.platform === 'linux';
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: resolved.colors.bgPrimary,
    icon: path.join(bundledRoot, 'build', 'icon.png'),
    ...(isLinux
      ? { titleBarStyle: 'default' as const }
      : {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: {
            color: resolved.colors.bgPrimary,
            symbolColor: resolved.colors.textSecondary,
            height: 36,
          },
        }),
    webPreferences: {
      preload: path.join(appRoot, 'dist-electron', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadFile(path.join(appRoot, 'dist', 'index.html'));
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

function registerIpcHandlers(): void {
  ipcMain.handle('osmium:getAppConfig', async () => {
    const cfg = await readAppConfig();
    // Never leak private signing key into renderer state object
    return {
      ...cfg,
      userProfilePrivateKey: undefined,
    };
  });

  ipcMain.handle('osmium:getLocalUserProfile', async () => {
    const cfg = await readAppConfig();
    return cfg.userProfile ?? null;
  });

  ipcMain.handle(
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
      return { ...next, userProfilePrivateKey: undefined };
    }
  );

  ipcMain.handle(
    'osmium:saveAppConfig',
    async (
      _e,
      partial: {
        theme?: ThemeSettings;
        editorZoom?: number;
        graphNodeHoverPreview?: boolean;
        updateFeedUrl?: string;
        lastSeenVersion?: string;
      }
    ) => {
      const cfg = await readAppConfig();
      const next: AppConfig = {
        ...cfg,
        ...(partial.theme !== undefined ? { theme: partial.theme } : {}),
        ...(partial.editorZoom !== undefined ? { editorZoom: partial.editorZoom } : {}),
        ...(partial.graphNodeHoverPreview !== undefined
          ? { graphNodeHoverPreview: partial.graphNodeHoverPreview }
          : {}),
        ...(partial.updateFeedUrl !== undefined ? { updateFeedUrl: partial.updateFeedUrl } : {}),
        ...(partial.lastSeenVersion !== undefined
          ? { lastSeenVersion: partial.lastSeenVersion }
          : {}),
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
              height: 36,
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
      return { ...next, userProfilePrivateKey: undefined };
    }
  );

  ipcMain.handle('osmium:checkForUpdates', () => updaterService.checkForUpdates());
  ipcMain.handle('osmium:installUpdateNow', () => updaterService.installUpdateNow());
  ipcMain.handle('osmium:startDictation', () => dictationService.start());
  ipcMain.handle('osmium:transcribeAudio', (_e, pcm16k: number[]) =>
    dictationService.transcribeChunk(pcm16k)
  );
  ipcMain.handle('osmium:stopDictation', () => dictationService.stop());

  ipcMain.handle('osmium:pickUpdateFolder', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory'],
      title: 'Select Update Patch Folder (containing latest.yml)',
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('osmium:pickVaultFolder', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      title: 'Select Vault Folder',
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('osmium:pickImageFiles', async () => {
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

  ipcMain.handle('osmium:openVault', async (_e, vaultPath: string) => {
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

  ipcMain.handle(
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

  ipcMain.handle('osmium:saveVaultConfig', async (_e, config: VaultConfig) => {
    await vaultService.saveVaultConfig(config);
    if (syncHostService.isHosting()) {
      const cfg = await readAppConfig();
      syncHostService.broadcastPreferencesUpdate(
        config.syncPrefs ?? DEFAULT_SYNC_PREFERENCES,
        config.graph,
        cfg.theme
      );
    }
  });

  ipcMain.handle('osmium:readFile', async (_e, relPath: string) => {
    const content = await vaultService.readFile(relPath);
    const norm = normalizeVaultPath(relPath);
    if (norm.toLowerCase().endsWith('.md') && !soloHistoryLastSnapshot.has(norm)) {
      soloHistoryLastSnapshot.set(norm, { content, at: Date.now() - 8000 });
    }
    return content;
  });

  ipcMain.handle('osmium:writeFile', async (_e, relPath: string, content: string) => {
    const snap = await vaultService.writeFile(relPath, content);
    await maybeRecordSoloHistory(relPath, content);
    if (syncHostService.isHosting()) {
      await syncHostService.notifyMasterFileOp('writeFile', relPath);
    } else if (syncClientService.isConnected()) {
      await syncClientService.sendFileOp('writeFile', relPath, {
        contentBase64: Buffer.from(content, 'utf-8').toString('base64'),
      });
    }
    return snap;
  });

  ipcMain.handle('osmium:createNote', async (_e, relPath: string, content?: string) => {
    const res = await vaultService.createNote(relPath, content);
    if (syncHostService.isHosting()) {
      await syncHostService.notifyMasterFileOp('createNote', res.path);
    } else if (syncClientService.isConnected()) {
      const text = await vaultService.readFile(res.path);
      await syncClientService.sendFileOp('createNote', res.path, {
        contentBase64: Buffer.from(text, 'utf-8').toString('base64'),
      });
    }
    return res;
  });

  ipcMain.handle('osmium:createFolder', async (_e, relPath: string) => {
    const snap = await vaultService.createFolder(relPath);
    if (syncHostService.isHosting()) {
      await syncHostService.notifyMasterFileOp('createFolder', relPath);
    } else if (syncClientService.isConnected()) {
      await syncClientService.sendFileOp('createFolder', relPath);
    }
    return snap;
  });

  ipcMain.handle('osmium:createCanvas', async (_e, relPath: string) => {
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

  ipcMain.handle('osmium:createKanban', async (_e, relPath: string) => {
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

  ipcMain.handle(
    'osmium:renameEntry',
    async (_e, oldPath: string, newPath: string, updateLinks: boolean) => {
      if (syncClientService.isConnected()) {
        await syncClientService.sendFileOp('renameEntry', oldPath, { newPath, updateLinks });
      }
      const snap = await vaultService.renameEntry(oldPath, newPath, updateLinks);
      if (syncHostService.isHosting()) {
        await syncHostService.notifyMasterFileOp('renameEntry', oldPath, { newPath, updateLinks });
      }
      return snap;
    }
  );

  ipcMain.handle(
    'osmium:moveEntry',
    async (_e, oldPath: string, targetFolder: string, updateLinks: boolean) => {
      if (syncClientService.isConnected()) {
        await syncClientService.sendFileOp('moveEntry', oldPath, { targetFolder, updateLinks });
      }
      const snap = await vaultService.moveEntry(oldPath, targetFolder, updateLinks);
      if (syncHostService.isHosting()) {
        await syncHostService.notifyMasterFileOp('moveEntry', oldPath, {
          targetFolder,
          updateLinks,
        });
      }
      return snap;
    }
  );

  ipcMain.handle('osmium:deleteEntry', async (_e, relPath: string) => {
    if (syncClientService.isConnected()) {
      await syncClientService.sendFileOp('deleteEntry', relPath);
    }
    const snap = await vaultService.deleteEntry(relPath);
    if (syncHostService.isHosting()) {
      await syncHostService.notifyMasterFileOp('deleteEntry', relPath);
    }
    return snap;
  });

  ipcMain.handle(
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

  ipcMain.handle('osmium:revealInExplorer', async (_e, relPath: string) => {
    const abs = vaultService.resolveSafePath(relPath);
    shell.showItemInFolder(abs);
  });

  ipcMain.handle('osmium:searchVault', async (_e, query: string) => {
    return vaultService.searchVault(query);
  });

  ipcMain.handle('osmium:getUnlinkedMentions', async (_e, targetPath: string) => {
    return vaultService.getUnlinkedMentions(targetPath);
  });

  ipcMain.handle(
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

  ipcMain.handle(
    'osmium:getGraphData',
    async (_e, settings: GraphSettings, localCenterPath?: string | null) => {
      return vaultService.getGraphData(settings, localCenterPath);
    }
  );

  // ---- Real-Time Collaboration & Syncing Handlers ----

  ipcMain.handle('osmium:getSyncState', () => getCurrentSyncState());

  ipcMain.handle('osmium:claimVaultOwnership', async () => {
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

  ipcMain.handle('osmium:forkVaultAsNewOwner', async (_e, targetFolderPath: string) => {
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

  ipcMain.handle(
    'osmium:startSyncSession',
    async (_e, options?: { enableTunnel?: boolean }) => {
      const cfg = await readAppConfig();
      if (!cfg.userProfile) {
        throw new Error('Set up your User Profile before starting a Sync Session.');
      }
      if (syncClientService.isConnected()) {
        await syncClientService.disconnect();
      }
      return syncHostService.start(cfg.userProfile, options);
    }
  );

  ipcMain.handle('osmium:stopSyncSession', async () => {
    await syncHostService.stop();
    return getCurrentSyncState();
  });

  ipcMain.handle('osmium:enableSyncTunnel', () => syncHostService.enableTunnel());
  ipcMain.handle('osmium:disableSyncTunnel', () => syncHostService.disableTunnel());

  ipcMain.handle('osmium:updateSyncPreferences', async (_e, prefs: SyncPreferences) => {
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

  ipcMain.handle('osmium:inspectSyncLink', async (_e, linkUrl: string) => {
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

  ipcMain.handle(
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

  ipcMain.handle('osmium:getLastSyncLog', () =>
    syncLogService.getLastSessionLog(vaultService.getVaultPath())
  );

  ipcMain.handle('osmium:openSyncLogsFolder', async () => {
    const dir = syncLogService.getLogsDirectory(vaultService.getVaultPath());
    await fs.mkdir(dir, { recursive: true });
    await shell.openPath(dir);
  });

  ipcMain.handle('osmium:disconnectSyncSession', async () => {
    await syncClientService.disconnect();
    return getCurrentSyncState();
  });

  ipcMain.handle('osmium:getPendingSyncLink', () => {
    const url = pendingDeepLinkUrl;
    pendingDeepLinkUrl = null;
    return url;
  });

  ipcMain.handle('osmium:joinSyncNote', async (_e, notePath: string) => {
    if (syncHostService.isHosting()) {
      return syncHostService.getMasterNoteYState(notePath);
    }
    if (syncClientService.isConnected()) {
      return syncClientService.joinNote(notePath);
    }
    throw new Error('No active sync session');
  });

  ipcMain.handle('osmium:sendSyncNoteUpdate', async (_e, notePath: string, updateBase64: string) => {
    if (syncHostService.isHosting()) {
      await syncHostService.applyMasterYUpdate(notePath, updateBase64);
    } else if (syncClientService.isConnected()) {
      syncClientService.sendLocalYUpdate(notePath, updateBase64);
    }
  });

  ipcMain.handle('osmium:sendSyncAwareness', async (_e, notePath: string, awarenessBase64: string) => {
    if (syncHostService.isHosting()) {
      syncHostService.sendMasterAwareness(notePath, awarenessBase64);
    } else if (syncClientService.isConnected()) {
      syncClientService.sendLocalAwareness(notePath, awarenessBase64);
    }
  });

  ipcMain.handle('osmium:lockSelection', async (_e, notePath: string, from: number, to: number) => {
    if (syncHostService.isHosting()) {
      return syncHostService.lockSelection(notePath, from, to);
    }
    if (syncClientService.isConnected()) {
      return syncClientService.lockSelection(notePath, from, to);
    }
    throw new Error('Start or join a Sync Session to lock selections.');
  });

  ipcMain.handle('osmium:unlockSelection', async (_e, notePath: string, lockId: string) => {
    if (syncHostService.isHosting()) {
      await syncHostService.unlockSelection(notePath, lockId);
      return;
    }
    if (syncClientService.isConnected()) {
      await syncClientService.unlockSelection(notePath, lockId);
      return;
    }
  });

  ipcMain.handle('osmium:getNoteHistory', async (_e, notePath: string) => {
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

  ipcMain.handle('osmium:getRevisionDiff', async (_e, notePath: string, revisionId: string) => {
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

  ipcMain.handle('osmium:restoreRevision', async (_e, notePath: string, revisionId: string) => {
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
    await createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) void createWindow();
    });
  });
}

app.on('window-all-closed', async () => {
  await syncHostService.stop();
  await syncClientService.disconnect();
  await dictationService.stop();
  updaterService.dispose();
  await vaultService.close();
  if (process.platform !== 'darwin') app.quit();
});
