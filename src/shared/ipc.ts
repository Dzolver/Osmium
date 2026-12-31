import type { SpeechModelState } from './speechModels';
import type { NoteMargins, TextStyles } from './textStyles';
import type { StrataLayoutFile } from './strata/strataLayoutFile';
import type {
  AppConfig,
  DictationEvent,
  GraphEdge,
  GraphNode,
  GraphSettings,
  MapIndexEntry,
  MapPackState,
  NoteRevisionDetail,
  NoteRevisionMeta,
  PendingSyncJoin,
  SyncLogSnapshot,
  SyncPreferences,
  SyncAccess,
  SyncSessionState,
  TextSelectionLock,
  ThemeSettings,
  UnlinkedMention,
  UpdaterStatus,
  UserProfile,
  VaultConfig,
  VaultFsChangeEvent,
  VaultSearchHit,
  VaultSnapshot,
} from './types';
import type {
  McpActivityEntry,
  McpApprovalDecision,
  McpSettings,
  McpStatus,
  McpUiRequest,
} from './mcp';

export interface SheetFile {
  bytes: Uint8Array;
  /** Identifies this version of the file. */
  stamp: string;
}
export type SheetSaveResult = { ok: true; stamp: string } | { ok: false; reason: 'changed' | 'gone' | 'locked' };

export interface OsmiumAPI {
  getAppConfig: () => Promise<AppConfig>;
  saveAppConfig: (partial: {
    theme?: ThemeSettings;
    editorZoom?: number;
    uiScale?: number;
    graphNodeHoverPreview?: boolean;
    editorFont?: string;
    textStyles?: TextStyles;
    noteMargins?: NoteMargins;
    bookPage?: import('./book/page').BookPage;
    speechModel?: string;
    dictation?: import('./speechCleanup').DictationCleanup;
    updateFeedUrl?: string;
    lastSeenVersion?: string;
    tourSeen?: boolean;
    startScreen?: boolean;
  }) => Promise<AppConfig>;
  /** Resize the interface now, without saving (saveAppConfig({ uiScale }) saves it). */
  setUiScale: (scale: number) => Promise<void>;
  saveUserProfile: (input: {
    displayName: string;
    handle: string;
    avatarColor: string;
  }) => Promise<AppConfig>;
  getLocalUserProfile: () => Promise<UserProfile | null>;
  checkForUpdates: () => Promise<UpdaterStatus>;
  installUpdateNow: () => Promise<void>;
  /** Download + install the update found by checkForUpdates (progress via onUpdaterStatus). */
  downloadUpdate: () => Promise<UpdaterStatus>;
  getUpdaterStatus: () => Promise<UpdaterStatus>;
  /** Open the latest release page on GitHub. */
  openReleasePage: () => Promise<void>;
  onUpdaterStatus: (callback: (status: UpdaterStatus) => void) => () => void;
  /** Loads the speech model. Audio can be sent right away; it waits for the model. */
  startDictation: () => Promise<{ ok: boolean; model?: string; message?: string }>;
  /** Up to a second of 16 kHz mono audio. */
  dictationAudio: (samples: Float32Array) => Promise<void>;
  stopDictation: () => Promise<void>;
  getSpeechModels: () => Promise<SpeechModelState[]>;
  downloadSpeechModel: (id: string) => Promise<void>;
  cancelSpeechDownload: (id: string) => Promise<void>;
  removeSpeechModel: (id: string) => Promise<void>;
  onDictationEvent: (callback: (event: DictationEvent) => void) => () => void;
  pickVaultFolder: () => Promise<string | null>;
  pickImageFiles: () => Promise<string[]>;
  /** Save image bytes (compressed in the window) to the attachments folder; returns its vault path. */
  /** A picture for the user's own map stamps, kept in the folder Stamps (0.36). */
  saveStampPicture: (bytes: Uint8Array, name: string) => Promise<{ path: string; snapshot: VaultSnapshot }>;
  saveImageAttachment: (bytes: Uint8Array, notePath: string | null) => Promise<{ path: string; snapshot: VaultSnapshot }>;
  /** Ask where to save a picture (PNG) or PDF made in the window. False when cancelled. */
  saveExport: (name: string, bytes: Uint8Array) => Promise<boolean>;
  /** Asks where to save an exported document; the file's name, or null when cancelled. */
  saveDocument: (name: string, bytes: Uint8Array, format: import('./export/book').ExportFormat) => Promise<string | null>;
  /** Shows the document saved last in the file manager. */
  showExport: () => Promise<void>;
  /** Prints a page made by the export to PDF. */
  printPdf: (html: string, name?: string) => Promise<Uint8Array>;
  /** Stops the printing with that name, when the preview or the export isn't wanted any more. */
  stopPrinting: (name: string) => Promise<void>;
  /** `@font-face` rules with the bundled fonts inside. */
  exportFonts: (families: string[]) => Promise<string>;
  readSheet: (relativePath: string) => Promise<SheetFile>;
  /** `stamp` is the version the changes were made to; a file changed since then is not overwritten. */
  saveSheet: (relativePath: string, bytes: Uint8Array, stamp: string) => Promise<SheetSaveResult>;
  /** A new file with a free name; returns its path. */
  createSheet: (relativePath: string, bytes: Uint8Array) => Promise<{ path: string; snapshot: VaultSnapshot }>;
  /** Put a PNG on the clipboard. */
  copyPicture: (png: Uint8Array) => Promise<void>;
  /** Permanently delete an image that no note uses any more. */
  deleteImagePermanently: (relPath: string) => Promise<VaultSnapshot>;
  openVault: (vaultPath: string) => Promise<VaultSnapshot>;
  createVault: (vaultPath: string, withSample: boolean) => Promise<VaultSnapshot>;
  saveVaultConfig: (config: VaultConfig) => Promise<void>;
  readFile: (relativePath: string) => Promise<string>;
  writeFile: (relativePath: string, content: string) => Promise<VaultSnapshot>;
  createNote: (relativePath: string, content?: string) => Promise<{ path: string; snapshot: VaultSnapshot }>;
  createFolder: (relativePath: string) => Promise<VaultSnapshot>;
  createCanvas: (relativePath: string) => Promise<{ path: string; snapshot: VaultSnapshot }>;
  /** A new map; returns the path it got. */
  /** `about` is the note that describes the map; it is made at the same time. */
  createMap: (relativePath: string, content: string) => Promise<{ path: string; about: string; snapshot: VaultSnapshot }>;
  /** Make the note that describes a map that has none. */
  createMapNote: (mapPath: string) => Promise<{ path: string; snapshot: VaultSnapshot }>;
  getMapIndex: () => Promise<MapIndexEntry[]>;
  getMapPacks: () => Promise<MapPackState[]>;
  downloadMapPack: (id: string) => Promise<void>;
  removeMapPack: (id: string) => Promise<void>;
  /** The picture of a downloaded pack (WebP). */
  readMapPack: (id: string) => Promise<Uint8Array | null>;
  onMapPacks: (callback: (packs: MapPackState[]) => void) => () => void;
  createKanban: (relativePath: string) => Promise<{ path: string; snapshot: VaultSnapshot }>;
  renameEntry: (oldPath: string, newPath: string, updateLinks: boolean) => Promise<VaultSnapshot>;
  moveEntry: (oldPath: string, targetFolder: string, updateLinks: boolean) => Promise<VaultSnapshot>;
  deleteEntry: (relativePath: string) => Promise<VaultSnapshot>;
  importExternalFile: (sourceAbsPath: string, targetFolder: string) => Promise<{ path: string; snapshot: VaultSnapshot }>;
  revealInExplorer: (relativePath: string) => Promise<void>;
  searchVault: (query: string) => Promise<VaultSearchHit[]>;
  getUnlinkedMentions: (targetPath: string) => Promise<UnlinkedMention[]>;
  linkUnlinkedMention: (
    sourcePath: string,
    startOffset: number,
    endOffset: number,
    targetTitle: string
  ) => Promise<VaultSnapshot>;
  getGraphData: (
    settings: GraphSettings,
    localCenterPath?: string | null
  ) => Promise<{ nodes: GraphNode[]; edges: GraphEdge[] }>;
  onVaultUpdated: (
    callback: (payload: { snapshot: VaultSnapshot; events: VaultFsChangeEvent[] }) => void
  ) => () => void;
  /** Vault settings changed outside this window (e.g. by Claude through the MCP plugin). */
  onVaultConfigChanged: (callback: (config: VaultConfig) => void) => () => void;
  /** App settings changed outside this window (e.g. Claude switched the appearance). */
  onAppConfigChanged: (callback: (config: AppConfig) => void) => () => void;
  getAssetUrl: (relativePath: string) => string;

  // ---- Real-Time Collaboration & Syncing (v0.2.0+) ----
  getSyncState: () => Promise<SyncSessionState>;
  claimVaultOwnership: () => Promise<VaultSnapshot>;
  forkVaultAsNewOwner: (targetFolderPath: string) => Promise<VaultSnapshot>;
  startSyncSession: (options?: {
    enableTunnel?: boolean;
    /** Ask before anyone joins (default on). */
    requireApproval?: boolean;
    /** Invite link lifetime in minutes; 0 = until the session stops. */
    inviteMinutes?: number;
  }) => Promise<SyncSessionState>;
  /**
   * Save the world's calendar. In someone else's session it becomes a request for the Vault
   * Master. `conflicts` = dates in the vault that wouldn't fit the new calendar.
   */
  /** Start the window's vault snapshots over with a full one (after a gap or a reload). */
  resyncSnapshot: () => Promise<VaultSnapshot | null>;
  /** Node-graph colour per note path (what Strata needs from the graph, without the rest). */
  getNodeColors: (settings: GraphSettings) => Promise<Record<string, string>>;
  /** The Strata city layout: the host's while in someone else's session, else this vault's. */
  getStrataLayout: () => Promise<{ layout: StrataLayoutFile | null; source: 'local' | 'host' }>;
  /** Save the layout (and share it with collaborators when hosting). Guests can't: `saved: false`. */
  saveStrataLayout: (layout: StrataLayoutFile) => Promise<{ saved: boolean }>;
  onStrataLayoutChanged: (callback: (layout: StrataLayoutFile) => void) => () => void;
  setChronologyCalendar: (calendar: {
    monthsPerYear: number;
    daysPerMonth: number;
  }) => Promise<{ status: 'saved' | 'requested'; conflicts: number }>;
  approveSyncJoin: (requestId: string, access: SyncAccess) => Promise<SyncSessionState>;
  denySyncJoin: (requestId: string) => Promise<SyncSessionState>;
  /** Remove a collaborator; `block` keeps their profile key out for the rest of the session. */
  kickSyncPeer: (peerId: string, block: boolean) => Promise<SyncSessionState>;
  setSyncPeerAccess: (peerId: string, access: SyncAccess) => Promise<SyncSessionState>;
  setSyncRequireApproval: (on: boolean) => Promise<SyncSessionState>;
  /** Replace the invite link (people already in stay); optionally set its lifetime. */
  rotateSyncInvite: (inviteMinutes?: number) => Promise<SyncSessionState>;
  stopSyncSession: () => Promise<SyncSessionState>;
  /** Vault Master: look at a held collaborator change (text for notes, base64 for files). */
  previewSyncPendingChange: (id: string) => Promise<{ text?: string; dataBase64?: string; bytes?: number }>;
  reviewSyncPendingChange: (id: string, decision: 'approve' | 'reject') => Promise<SyncSessionState>;
  reviewAllSyncPendingChanges: (
    decision: 'approve' | 'reject'
  ) => Promise<{ state: SyncSessionState; errors: string[] }>;
  enableSyncTunnel: () => Promise<SyncSessionState>;
  disableSyncTunnel: () => Promise<SyncSessionState>;
  updateSyncPreferences: (prefs: SyncPreferences) => Promise<VaultSnapshot>;
  inspectSyncLink: (linkUrl: string) => Promise<PendingSyncJoin>;
  finalizeSyncJoin: (params: {
    folderPath: string;
    strategy: 'override' | 'copy';
    newCopyFolderPath?: string;
  }) => Promise<{ vaultPath: string; state: SyncSessionState; snapshot: VaultSnapshot }>;
  disconnectSyncSession: () => Promise<SyncSessionState>;
  getPendingSyncLink: () => Promise<string | null>;

  joinSyncNote: (
    notePath: string
  ) => Promise<{ stateUpdateBase64: string; text: string; rev: number; locks: TextSelectionLock[] }>;
  sendSyncNoteUpdate: (notePath: string, updateBase64: string) => Promise<void>;
  sendSyncAwareness: (notePath: string, awarenessBase64: string) => Promise<void>;
  lockSelection: (notePath: string, from: number, to: number) => Promise<TextSelectionLock>;
  unlockSelection: (notePath: string, lockId: string) => Promise<void>;

  getLastSyncLog: () => Promise<SyncLogSnapshot>;
  openSyncLogsFolder: () => Promise<void>;

  getNoteHistory: (notePath: string) => Promise<NoteRevisionMeta[]>;
  getRevisionDiff: (notePath: string, revisionId: string) => Promise<NoteRevisionDetail>;
  restoreRevision: (notePath: string, revisionId: string) => Promise<string>;

  onSyncStateChanged: (callback: (state: SyncSessionState) => void) => () => void;
  onSyncLinkOpened: (callback: (linkUrl: string) => void) => () => void;
  onSyncNoteUpdate: (callback: (payload: { notePath: string; updateBase64: string }) => void) => () => void;
  onSyncNoteTextUpdated: (
    callback: (payload: { notePath: string; text: string; rev: number; authorName?: string }) => void
  ) => () => void;
  onSyncAwareness: (callback: (payload: { notePath: string; awarenessBase64: string }) => void) => () => void;
  onSyncToast: (callback: (message: string) => void) => () => void;
  onSharedPrefsReceived: (callback: (payload: { graph?: GraphSettings; theme?: ThemeSettings }) => void) => () => void;

  // ---- Claude (MCP) plugin (v0.8.0+) ----
  mcpGetStatus: () => Promise<McpStatus>;
  mcpGetActivity: () => Promise<McpActivityEntry[]>;
  mcpSaveSettings: (partial: Partial<McpSettings>) => Promise<McpStatus>;
  mcpRotateToken: () => Promise<McpStatus>;
  mcpInstallClaudeDesktop: () => Promise<{ path: string; opened: boolean; error?: string }>;
  mcpRevealBundle: () => Promise<void>;
  mcpUndo: (entryId: string, force?: boolean) => Promise<{ ok: boolean; message: string }>;
  mcpUiRespond: (
    requestId: string,
    payload: McpApprovalDecision | { ok: boolean; result?: unknown; error?: string }
  ) => Promise<void>;
  onMcpStatus: (callback: (status: McpStatus) => void) => () => void;
  onMcpActivity: (callback: (entries: McpActivityEntry[]) => void) => () => void;
  onMcpUiRequest: (callback: (req: McpUiRequest) => void) => () => void;

  // ---- Built-in terminal (v0.9.0+) ----
  terminalCreate: (cols: number, rows: number) => Promise<{ id: string; shell: string; cwd: string; title: string }>;
  terminalWrite: (id: string, data: string) => Promise<void>;
  terminalResize: (id: string, cols: number, rows: number) => Promise<void>;
  terminalKill: (id: string) => Promise<void>;
  onTerminalData: (callback: (payload: { id: string; data: string }) => void) => () => void;
  onTerminalExit: (callback: (payload: { id: string; exitCode: number }) => void) => () => void;
}
