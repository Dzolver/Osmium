import { contextBridge, ipcRenderer } from 'electron';
import type { OsmiumAPI } from '../shared/ipc';

const api: OsmiumAPI = {
  getAppConfig: () => ipcRenderer.invoke('osmium:getAppConfig'),
  saveAppConfig: (partial) => ipcRenderer.invoke('osmium:saveAppConfig', partial),
  setUiScale: (scale) => ipcRenderer.invoke('osmium:setUiScale', scale),
  checkForUpdates: () => ipcRenderer.invoke('osmium:checkForUpdates'),
  installUpdateNow: () => ipcRenderer.invoke('osmium:installUpdateNow'),
  downloadUpdate: () => ipcRenderer.invoke('osmium:downloadUpdate'),
  getUpdaterStatus: () => ipcRenderer.invoke('osmium:getUpdaterStatus'),
  openReleasePage: () => ipcRenderer.invoke('osmium:openReleasePage'),
  onUpdaterStatus: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, status: any) => callback(status);
    ipcRenderer.on('osmium:updaterStatus', handler);
    return () => {
      ipcRenderer.removeListener('osmium:updaterStatus', handler);
    };
  },
  startDictation: () => ipcRenderer.invoke('osmium:startDictation'),
  dictationAudio: (samples) => ipcRenderer.invoke('osmium:dictationAudio', samples),
  getSpeechModels: () => ipcRenderer.invoke('osmium:getSpeechModels'),
  downloadSpeechModel: (id) => ipcRenderer.invoke('osmium:downloadSpeechModel', id),
  cancelSpeechDownload: (id) => ipcRenderer.invoke('osmium:cancelSpeechDownload', id),
  removeSpeechModel: (id) => ipcRenderer.invoke('osmium:removeSpeechModel', id),
  stopDictation: () => ipcRenderer.invoke('osmium:stopDictation'),
  onDictationEvent: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, ev: any) => callback(ev);
    ipcRenderer.on('osmium:dictationEvent', handler);
    return () => {
      ipcRenderer.removeListener('osmium:dictationEvent', handler);
    };
  },
  pickVaultFolder: () => ipcRenderer.invoke('osmium:pickVaultFolder'),
  saveStampPicture: (bytes, name) => ipcRenderer.invoke('osmium:saveStampPicture', bytes, name),
  saveImageAttachment: (bytes, notePath) => ipcRenderer.invoke('osmium:saveImageAttachment', bytes, notePath),
  saveExport: (name, bytes) => ipcRenderer.invoke('osmium:saveExport', name, bytes),
  saveDocument: (name, bytes, format) => ipcRenderer.invoke('osmium:saveDocument', name, bytes, format),
  showExport: () => ipcRenderer.invoke('osmium:showExport'),
  printPdf: (html, name) => ipcRenderer.invoke('osmium:printPdf', html, name),
  stopPrinting: (name) => ipcRenderer.invoke('osmium:stopPrinting', name),
  exportFonts: (families) => ipcRenderer.invoke('osmium:exportFonts', families),
  readSheet: (relativePath) => ipcRenderer.invoke('osmium:readSheet', relativePath),
  saveSheet: (relativePath, bytes, stamp) => ipcRenderer.invoke('osmium:saveSheet', relativePath, bytes, stamp),
  createSheet: (relativePath, bytes) => ipcRenderer.invoke('osmium:createSheet', relativePath, bytes),
  copyPicture: (png) => ipcRenderer.invoke('osmium:copyPicture', png),
  deleteImagePermanently: (relPath) => ipcRenderer.invoke('osmium:deleteImagePermanently', relPath),
  pickImageFiles: () => ipcRenderer.invoke('osmium:pickImageFiles'),
  openVault: (vaultPath) => ipcRenderer.invoke('osmium:openVault', vaultPath),
  createVault: (vaultPath, withSample) =>
    ipcRenderer.invoke('osmium:createVault', vaultPath, withSample),
  saveVaultConfig: (config) => ipcRenderer.invoke('osmium:saveVaultConfig', config),
  readFile: (relativePath) => ipcRenderer.invoke('osmium:readFile', relativePath),
  writeFile: (relativePath, content) =>
    ipcRenderer.invoke('osmium:writeFile', relativePath, content),
  createNote: (relativePath, content) =>
    ipcRenderer.invoke('osmium:createNote', relativePath, content),
  createFolder: (relativePath) => ipcRenderer.invoke('osmium:createFolder', relativePath),
  createCanvas: (relativePath) => ipcRenderer.invoke('osmium:createCanvas', relativePath),
  createMap: (relativePath, content) => ipcRenderer.invoke('osmium:createMap', relativePath, content),
  createMapNote: (mapPath) => ipcRenderer.invoke('osmium:createMapNote', mapPath),
  getMapIndex: () => ipcRenderer.invoke('osmium:getMapIndex'),
  getMapPacks: () => ipcRenderer.invoke('osmium:getMapPacks'),
  downloadMapPack: (id) => ipcRenderer.invoke('osmium:downloadMapPack', id),
  removeMapPack: (id) => ipcRenderer.invoke('osmium:removeMapPack', id),
  readMapPack: (id) => ipcRenderer.invoke('osmium:readMapPack', id),
  onMapPacks: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: any) => callback(payload);
    ipcRenderer.on('osmium:mapPacks', handler);
    return () => {
      ipcRenderer.removeListener('osmium:mapPacks', handler);
    };
  },
  createKanban: (relativePath) => ipcRenderer.invoke('osmium:createKanban', relativePath),
  renameEntry: (oldPath, newPath, updateLinks) =>
    ipcRenderer.invoke('osmium:renameEntry', oldPath, newPath, updateLinks),
  moveEntry: (oldPath, targetFolder, updateLinks) =>
    ipcRenderer.invoke('osmium:moveEntry', oldPath, targetFolder, updateLinks),
  deleteEntry: (relativePath) => ipcRenderer.invoke('osmium:deleteEntry', relativePath),
  importExternalFile: (sourceAbsPath, targetFolder) =>
    ipcRenderer.invoke('osmium:importExternalFile', sourceAbsPath, targetFolder),
  revealInExplorer: (relativePath) => ipcRenderer.invoke('osmium:revealInExplorer', relativePath),
  searchVault: (query) => ipcRenderer.invoke('osmium:searchVault', query),
  getUnlinkedMentions: (targetPath) =>
    ipcRenderer.invoke('osmium:getUnlinkedMentions', targetPath),
  linkUnlinkedMention: (sourcePath, startOffset, endOffset, targetTitle) =>
    ipcRenderer.invoke(
      'osmium:linkUnlinkedMention',
      sourcePath,
      startOffset,
      endOffset,
      targetTitle
    ),
  getGraphData: (settings, localCenterPath) =>
    ipcRenderer.invoke('osmium:getGraphData', settings, localCenterPath),
  onVaultConfigChanged: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: any) => callback(payload);
    ipcRenderer.on('osmium:vaultConfigChanged', handler);
    return () => {
      ipcRenderer.removeListener('osmium:vaultConfigChanged', handler);
    };
  },
  onVaultUpdated: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: any) => callback(payload);
    ipcRenderer.on('osmium:vaultUpdated', handler);
    return () => {
      ipcRenderer.removeListener('osmium:vaultUpdated', handler);
    };
  },
  getAssetUrl: (relativePath) => {
    const encoded = relativePath
      .replace(/\\/g, '/')
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    return `osmium-vault://vault/${encoded}`;
  },

  // ---- Real-Time Collaboration & Syncing (v0.2.0+) ----
  saveUserProfile: (input) => ipcRenderer.invoke('osmium:saveUserProfile', input),
  getLocalUserProfile: () => ipcRenderer.invoke('osmium:getLocalUserProfile'),
  getSyncState: () => ipcRenderer.invoke('osmium:getSyncState'),
  claimVaultOwnership: () => ipcRenderer.invoke('osmium:claimVaultOwnership'),
  forkVaultAsNewOwner: (targetFolderPath) =>
    ipcRenderer.invoke('osmium:forkVaultAsNewOwner', targetFolderPath),
  startSyncSession: (options) => ipcRenderer.invoke('osmium:startSyncSession', options),
  stopSyncSession: () => ipcRenderer.invoke('osmium:stopSyncSession'),
  resyncSnapshot: () => ipcRenderer.invoke('osmium:resyncSnapshot'),
  getNodeColors: (settings) => ipcRenderer.invoke('osmium:getNodeColors', settings),
  getStrataLayout: () => ipcRenderer.invoke('osmium:getStrataLayout'),
  saveStrataLayout: (layout) => ipcRenderer.invoke('osmium:saveStrataLayout', layout),
  onStrataLayoutChanged: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: any) => callback(payload);
    ipcRenderer.on('osmium:strataLayoutChanged', handler);
    return () => {
      ipcRenderer.removeListener('osmium:strataLayoutChanged', handler);
    };
  },
  setChronologyCalendar: (calendar) => ipcRenderer.invoke('osmium:setChronologyCalendar', calendar),
  approveSyncJoin: (requestId, access) => ipcRenderer.invoke('osmium:approveSyncJoin', requestId, access),
  denySyncJoin: (requestId) => ipcRenderer.invoke('osmium:denySyncJoin', requestId),
  kickSyncPeer: (peerId, block) => ipcRenderer.invoke('osmium:kickSyncPeer', peerId, block),
  setSyncPeerAccess: (peerId, access) => ipcRenderer.invoke('osmium:setSyncPeerAccess', peerId, access),
  setSyncRequireApproval: (on) => ipcRenderer.invoke('osmium:setSyncRequireApproval', on),
  rotateSyncInvite: (inviteMinutes) => ipcRenderer.invoke('osmium:rotateSyncInvite', inviteMinutes),
  previewSyncPendingChange: (id) => ipcRenderer.invoke('osmium:previewSyncPendingChange', id),
  reviewSyncPendingChange: (id, decision) =>
    ipcRenderer.invoke('osmium:reviewSyncPendingChange', id, decision),
  reviewAllSyncPendingChanges: (decision) =>
    ipcRenderer.invoke('osmium:reviewAllSyncPendingChanges', decision),
  enableSyncTunnel: () => ipcRenderer.invoke('osmium:enableSyncTunnel'),
  disableSyncTunnel: () => ipcRenderer.invoke('osmium:disableSyncTunnel'),
  updateSyncPreferences: (prefs) => ipcRenderer.invoke('osmium:updateSyncPreferences', prefs),
  inspectSyncLink: (linkUrl) => ipcRenderer.invoke('osmium:inspectSyncLink', linkUrl),
  finalizeSyncJoin: (params) => ipcRenderer.invoke('osmium:finalizeSyncJoin', params),
  disconnectSyncSession: () => ipcRenderer.invoke('osmium:disconnectSyncSession'),
  getPendingSyncLink: () => ipcRenderer.invoke('osmium:getPendingSyncLink'),

  joinSyncNote: (notePath) => ipcRenderer.invoke('osmium:joinSyncNote', notePath),
  sendSyncNoteUpdate: (notePath, updateBase64) =>
    ipcRenderer.invoke('osmium:sendSyncNoteUpdate', notePath, updateBase64),
  sendSyncAwareness: (notePath, awarenessBase64) =>
    ipcRenderer.invoke('osmium:sendSyncAwareness', notePath, awarenessBase64),
  lockSelection: (notePath, from, to) =>
    ipcRenderer.invoke('osmium:lockSelection', notePath, from, to),
  unlockSelection: (notePath, lockId) =>
    ipcRenderer.invoke('osmium:unlockSelection', notePath, lockId),

  getLastSyncLog: () => ipcRenderer.invoke('osmium:getLastSyncLog'),
  openSyncLogsFolder: () => ipcRenderer.invoke('osmium:openSyncLogsFolder'),

  getNoteHistory: (notePath) => ipcRenderer.invoke('osmium:getNoteHistory', notePath),
  getRevisionDiff: (notePath, revisionId) =>
    ipcRenderer.invoke('osmium:getRevisionDiff', notePath, revisionId),
  restoreRevision: (notePath, revisionId) =>
    ipcRenderer.invoke('osmium:restoreRevision', notePath, revisionId),

  onSyncStateChanged: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, state: any) => callback(state);
    ipcRenderer.on('osmium:syncStateChanged', handler);
    return () => {
      ipcRenderer.removeListener('osmium:syncStateChanged', handler);
    };
  },
  onSyncLinkOpened: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, linkUrl: string) => callback(linkUrl);
    ipcRenderer.on('osmium:syncLinkOpened', handler);
    return () => {
      ipcRenderer.removeListener('osmium:syncLinkOpened', handler);
    };
  },
  onSyncNoteUpdate: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: any) => callback(payload);
    ipcRenderer.on('osmium:syncNoteUpdate', handler);
    return () => {
      ipcRenderer.removeListener('osmium:syncNoteUpdate', handler);
    };
  },
  onSyncNoteTextUpdated: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: any) => callback(payload);
    ipcRenderer.on('osmium:syncNoteTextUpdated', handler);
    return () => {
      ipcRenderer.removeListener('osmium:syncNoteTextUpdated', handler);
    };
  },
  onSyncAwareness: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: any) => callback(payload);
    ipcRenderer.on('osmium:syncAwareness', handler);
    return () => {
      ipcRenderer.removeListener('osmium:syncAwareness', handler);
    };
  },
  onSyncToast: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, message: string) => callback(message);
    ipcRenderer.on('osmium:syncToast', handler);
    return () => {
      ipcRenderer.removeListener('osmium:syncToast', handler);
    };
  },
  onSharedPrefsReceived: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: any) => callback(payload);
    ipcRenderer.on('osmium:sharedPrefsReceived', handler);
    return () => {
      ipcRenderer.removeListener('osmium:sharedPrefsReceived', handler);
    };
  },

  // ---- Claude (MCP) plugin ----
  mcpGetStatus: () => ipcRenderer.invoke('osmium:mcpGetStatus'),
  mcpGetActivity: () => ipcRenderer.invoke('osmium:mcpGetActivity'),
  mcpSaveSettings: (partial) => ipcRenderer.invoke('osmium:mcpSaveSettings', partial),
  mcpRotateToken: () => ipcRenderer.invoke('osmium:mcpRotateToken'),
  mcpInstallClaudeDesktop: () => ipcRenderer.invoke('osmium:mcpInstallClaudeDesktop'),
  mcpRevealBundle: () => ipcRenderer.invoke('osmium:mcpRevealBundle'),
  mcpUndo: (entryId, force) => ipcRenderer.invoke('osmium:mcpUndo', entryId, force),
  mcpUiRespond: (requestId, payload) => ipcRenderer.invoke('osmium:mcpUiRespond', requestId, payload),
  onMcpStatus: (callback) => subscribe('osmium:mcpStatus', callback),
  onMcpActivity: (callback) => subscribe('osmium:mcpActivity', callback),
  onMcpUiRequest: (callback) => subscribe('osmium:mcpUiRequest', callback),
  onAppConfigChanged: (callback) => subscribe('osmium:appConfigChanged', callback),

  // ---- Built-in terminal ----
  terminalCreate: (cols, rows) => ipcRenderer.invoke('osmium:terminalCreate', cols, rows),
  terminalWrite: (id, data) => ipcRenderer.invoke('osmium:terminalWrite', id, data),
  terminalResize: (id, cols, rows) => ipcRenderer.invoke('osmium:terminalResize', id, cols, rows),
  terminalKill: (id) => ipcRenderer.invoke('osmium:terminalKill', id),
  onTerminalData: (callback) => subscribe('osmium:terminalData', callback),
  onTerminalExit: (callback) => subscribe('osmium:terminalExit', callback),
};

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, payload: T) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

// The window wraps this as window.osmium (renderer/osmiumApi.ts), rebuilding vault snapshots from
// the deltas the main process sends.
contextBridge.exposeInMainWorld('osmiumBridge', api);
