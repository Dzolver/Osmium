import type { SpeechModelState } from './speechModels';
import type { NoteMargins, TextStyles } from './textStyles';
export type FileKind = 'markdown' | 'canvas' | 'kanban' | 'map' | 'attachment' | 'folder';

export type AttachmentCategory = 'image' | 'audio' | 'pdf' | 'other';

export interface VaultEntry {
  path: string; // POSIX relative path, e.g. "World/Factions/Iron Pact.md"
  name: string;
  basename: string;
  extension: string;
  kind: FileKind;
  attachmentCategory?: AttachmentCategory;
  createdAt: number;
  modifiedAt: number;
  size: number;
  children?: VaultEntry[];
}

export interface HeadingInfo {
  level: number;
  text: string;
  slug: string;
  line: number;
}

export interface WikiLinkRef {
  raw: string;
  target: string; // Note or attachment name/path without #section or |alias
  heading?: string; // Section after #
  alias?: string; // Display text after |
  isEmbed: boolean; // ![[...]]
  line: number;
  startOffset: number;
  endOffset: number;
}

export interface ParsedNote {
  path: string;
  title: string;
  aliases: string[];
  frontmatter: Record<string, unknown>;
  frontmatterError: string | null;
  tags: string[]; // Normalized without '#', e.g. ['world/faction', 'npc']
  inlineTags: string[];
  frontmatterTags: string[];
  headings: HeadingInfo[];
  links: WikiLinkRef[];
  excerpt: string;
  wordCount: number;
  charCount: number;
  contentWithoutFrontmatter: string;
  modifiedAt: number;
  createdAt: number;
}

export interface ResolvedLink {
  sourcePath: string;
  targetPath: string; // Vault file path if resolved, or virtual unresolved id if unresolved
  targetName: string;
  heading?: string;
  alias?: string;
  isEmbed: boolean;
  isResolved: boolean;
  line: number;
  snippet: string;
  raw: string;
  startOffset: number;
  endOffset: number;
}

export interface UnlinkedMention {
  sourcePath: string;
  sourceTitle: string;
  targetPath: string;
  matchedText: string;
  line: number;
  snippet: string;
  startOffset: number;
  endOffset: number;
}

export interface VaultSearchHit {
  path: string;
  title: string;
  score: number;
  tags: string[];
  frontmatter: Record<string, unknown>;
  matches: Array<{
    line: number;
    text: string;
    matchStart: number;
    matchEnd: number;
  }>;
}

export type GraphNodeKind = 'note' | 'unresolved' | 'tag' | 'attachment';

export interface GraphNode {
  id: string;
  label: string;
  kind: GraphNodeKind;
  path?: string;
  tags: string[];
  frontmatter: Record<string, unknown>;
  degree: number;
  inDegree: number;
  outDegree: number;
  isOrphan: boolean;
  createdAt: number;
  color?: string;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: 'link' | 'embed' | 'tag';
  isResolved: boolean;
}

export interface GraphGroupRule {
  id: string;
  query: string; // e.g. "tag:#character", "path:Locations", "prop:type=faction"
  color: string;
  enabled: boolean;
}

export type GraphNodeShape = 'circle' | 'square' | 'diamond' | 'hexagon';
/** auto = filled normally, outlined in E-ink. */
export type GraphNodeStyle = 'auto' | 'filled' | 'outline' | 'ring';
export type GraphLabelMode = 'zoom' | 'always' | 'hover' | 'never';
export type GraphColorBy = 'groups' | 'folder' | 'none';
export type GraphLinkStyle = 'straight' | 'curved';

/** A named snapshot of graph look, physics and filters the user can switch back to. */
export interface GraphSavedView {
  id: string;
  name: string;
  settings: Partial<GraphSettings>;
}

export interface GraphSettings {
  searchQuery: string;
  showTags: boolean;
  showAttachments: boolean;
  showOrphans: boolean;
  showUnresolved: boolean;
  showArrows: boolean;
  centerStrength: number; // 0.0 - 1.0
  repelStrength: number; // 20 - 800
  linkDistance: number; // 30 - 300
  linkThickness: number; // 0.5 - 5
  nodeSize: number; // 3 - 18
  textFadeThreshold: number; // 0.2 - 3.0
  nodeColor: string;
  edgeColor: string;
  unresolvedColor: string;
  tagColor: string;
  attachmentColor: string;
  localDepth: number; // 1 - 3
  localIncludeIncoming: boolean;
  localIncludeOutgoing: boolean;
  groups: GraphGroupRule[];

  // ---- Look & feel (0.10). Optional so older vault configs stay valid; see resolveGraphSettings. ----
  nodeShape?: GraphNodeShape;
  nodeStyle?: GraphNodeStyle;
  /** Outline / ring border width in screen px (0.5 – 6). */
  nodeBorderWidth?: number;
  /** 0.1 – 1 */
  nodeOpacity?: number;
  /** 0.05 – 1. Lower values make dense graphs with many links easier to read. */
  linkOpacity?: number;
  /** How much a node grows with its number of links (0 = all the same size, 2 = strongly). */
  sizeByLinks?: number;
  /** Label font size in px (8 – 20). */
  labelSize?: number;
  labelMode?: GraphLabelMode;
  labelBackground?: boolean;
  linkStyle?: GraphLinkStyle;
  /** Arrow head scale (0.5 – 3). */
  arrowSize?: number;
  /** How much unrelated notes fade when hovering a node (0 – 1). */
  hoverFocus?: number;
  /** Highlight neighbours up to this many links away on hover (1 – 2). */
  highlightDepth?: number;
  /** Small dots travel along links in the link direction. */
  linkPulse?: boolean;
  /** 0.2 – 3 */
  pulseSpeed?: number;
  /** Soft glow around nodes (0 – 1). */
  glow?: number;
  /** Idle drift + creation animation speed (0 = still, 2 = fast). */
  animationSpeed?: number;
  /** Velocity decay: low = floaty, high = settles fast (0.1 – 0.7). */
  friction?: number;
  /** Pull nodes of the same colour group (or folder) together (0 – 1). */
  groupClustering?: number;
  colorBy?: GraphColorBy;
  showMinimap?: boolean;
  /** Stop all physics; dragged nodes stay exactly where they are dropped. */
  frozen?: boolean;
  /** Nodes pinned in place: node id -> [x, y] in graph coordinates. */
  pinned?: Record<string, [number, number]>;
  savedViews?: GraphSavedView[];
}

export type ThemeMode = 'dark' | 'light';

export interface ThemeColors {
  bgPrimary: string;
  bgEditor: string;
  bgElevated: string;
  bgSurface: string;
  bgHover: string;
  bgActive: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  borderSubtle: string;
  borderStrong: string;
  accentTeal: string;
  accentBlue: string;
  accentAmber: string;
  accentSage: string;
  accentRose: string;
  accentPlum: string;
  cursorColor: string;
}

export interface ThemePreset {
  id: string;
  name: string;
  mode: ThemeMode;
  /** Set on the color-blind safe themes: which kind of color blindness it is made for. */
  colorVision?: 'red-green' | 'blue-yellow';
  colors: ThemeColors;
}

export type AppearanceStyle = 'flat' | 'glass' | 'eink';

/** How the window surfaces are drawn, on top of the colour preset. */
export interface AppearanceSettings {
  style: AppearanceStyle;
  /** Frosted glass: three gradient colours blurred behind the translucent panels. */
  glassColors: [string, string, string];
  /** Frosted glass: background blur in px (0–60). */
  glassBlur: number;
  /** Frosted glass: panel opacity 0.2 (very see-through) – 0.95 (nearly solid). */
  glassOpacity: number;
  /** Frosted glass: let the gradient drift slowly. */
  glassAnimate: boolean;
  /** Hover effects, transitions and point clouds that move (0.16). Always off in E-ink. */
  motion: boolean;
  /** The logo in color instead of black and white. E-ink always shows it in black and white. */
  colorLogo: boolean;
  /** E-ink: paper brightness 0.45 (dim) – 1 (bright white paper). */
  einkBrightness: number;
}

export interface ThemeSettings {
  presetId: string;
  customColors: Partial<ThemeColors>;
  appearance?: Partial<AppearanceSettings>;
}

export interface UserProfile {
  id: string;
  displayName: string;
  handle: string;
  avatarColor: string;
  initials: string;
  publicKey: string;
}

export interface VaultOwnership {
  vaultId: string;
  ownerProfileId: string;
  ownerDisplayName: string;
  ownerHandle: string;
  ownerPublicKey: string;
  claimedAt: number;
  signature: string;
}

export interface SyncPreferences {
  excludePatterns: string[];
  syncAttachments: boolean;
  syncPreferences: boolean;
  maxAttachmentSizeMb: number;
}

export interface SyncedOriginMetadata {
  vaultId: string;
  ownerProfileId: string;
  ownerName: string;
  ownerPublicKey: string;
  lastShareUrl?: string;
}

export interface SyncPeerInfo {
  profile: UserProfile;
  role: 'owner' | 'editor' | 'viewer';
  connectedAt: number;
  activeNotePath?: string | null;
  /** Host only: the connection id, used to remove someone or change their access. */
  peerId?: string;
  /** Short fingerprint of their profile key. */
  fingerprint?: string;
}

export interface TextSelectionLock {
  lockId: string;
  notePath: string;
  startRelBase64: string;
  endRelBase64: string;
  resolvedFrom: number;
  resolvedTo: number;
  snippetPreview: string;
  ownerProfileId: string;
  ownerName: string;
  ownerColor: string;
  createdAt: number;
}

export interface NoteRevisionMeta {
  revisionId: string;
  notePath: string;
  timestamp: number;
  authorProfileId: string;
  authorName: string;
  authorColor: string;
  deltaSummary: string;
  linesAdded: number;
  linesRemoved: number;
  charLength: number;
  isRestore?: boolean;
}

export interface NoteRevisionDetail extends NoteRevisionMeta {
  content: string;
  diffLines: Array<{ type: 'context' | 'add' | 'remove'; text: string }>;
}

export interface SyncDivergenceFile {
  path: string;
  status: 'modified-locally' | 'only-local' | 'only-remote' | 'conflict';
}

export type SyncLogEventType =
  | 'SESSION_START'
  | 'SESSION_STOP'
  | 'SESSION_ENDED'
  | 'WS_OPEN'
  | 'WS_CLOSE'
  | 'HELLO_AUTH'
  | 'TUNNEL_UP'
  | 'TUNNEL_ERR'
  | 'IPC_ERROR'
  | 'NOTE_JOIN'
  | 'Y_UPDATE_LOCAL'
  | 'Y_UPDATE_RX'
  | 'Y_UPDATE_BROADCAST'
  | 'EDIT_APPLIED'
  | 'LOCK_ACQUIRE'
  | 'LOCK_RELEASE'
  | 'LOCK_REJECT'
  | 'FILE_OP'
  | 'CHANGE_APPROVED'
  | 'CHANGE_REJECTED';

export interface SyncLogEntry {
  timestamp: number;
  event: SyncLogEventType;
  actorId?: string;
  actorName?: string;
  role?: 'owner' | 'master' | 'editor' | 'viewer' | 'collaborator';
  notePath?: string;
  rev?: number;
  beforeLen?: number;
  afterLen?: number;
  bytes?: number;
  summary?: string;
  detail?: string;
}

export interface SyncLogSnapshot {
  logPath: string;
  logsDir: string;
  text: string;
  lineCount: number;
}

export interface PendingSyncJoin {
  linkUrl: string;
  vaultId: string;
  vaultName: string;
  ownerProfileId: string;
  ownerName: string;
  minAppVersion: string;
  wsUrl: string;
  sessionToken: string;
  secretKeyBase64: string;
  stage:
    | 'needs-profile'
    | 'needs-folder'
    | 'upgrade-required'
    | 'diverged'
    | 'ready'
    | 'error';
  suggestedFolder?: string;
  existingVaultPath?: string;
  divergedFiles?: SyncDivergenceFile[];
  snapshot?: VaultSnapshot;
  errorMessage?: string;
  requiredMinVersion?: string;
}

export type SyncRole = 'none' | 'master' | 'collaborator';
/** What a collaborator may do in a session: edit, or only read and follow along. */
export type SyncAccess = 'edit' | 'view';

/** Someone asking to join a session, waiting for the Vault Master. */
export interface SyncJoinRequest {
  requestId: string;
  profile: UserProfile;
  /** Short fingerprint of their profile key, to tell look-alike names apart. */
  fingerprint: string;
  at: number;
  appVersion: string;
}
export type SyncConnectionMode =
  | 'idle'
  | 'hosting'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'offline'
  | 'error';

export interface SyncSessionState {
  mode: SyncConnectionMode;
  role: SyncRole;
  sessionId: string | null;
  vaultId: string | null;
  vaultName: string | null;
  port: number | null;
  lanUrls: string[];
  tunnelUrl: string | null;
  tunnelStatus: 'off' | 'starting' | 'active' | 'downloading-binary' | 'error';
  tunnelError?: string | null;
  shareUrl: string | null;
  lanShareUrl: string | null;
  tunnelShareUrl: string | null;
  minAppVersion: string;
  peers: SyncPeerInfo[];
  locksByNote: Record<string, TextSelectionLock[]>;
  syncPrefs: SyncPreferences;
  isMasterOfVault: boolean;
  needsOwnershipClaim: boolean;
  vaultOwnerName: string | null;
  errorMessage?: string | null;
  /** Host only: collaborator changes held for the Vault Master's approval. */
  pendingChanges?: SyncPendingChange[];
  /** Host only: people waiting to be let in. */
  joinRequests?: SyncJoinRequest[];
  /** Host only: whether joins need the Master's approval. */
  requireApproval?: boolean;
  /** Host only: when the current invite link stops working (null = when the session stops). */
  inviteExpiresAt?: number | null;
  /** Collaborator only: what you may do in this session. */
  myAccess?: SyncAccess;
  /** Collaborator only: set while waiting for the Master to let you in. */
  joinStatus?: 'waiting-approval';
}

/**
 * A collaborator change that waits for the Vault Master before it touches the real vault.
 * Text edits to notes that already exist are applied live and never appear here.
 */
export interface SyncPendingChange {
  id: string;
  kind: 'create' | 'write' | 'rename' | 'move' | 'delete' | 'calendar';
  /** For create: what was created. */
  entryKind?: 'note' | 'canvas' | 'kanban' | 'folder' | 'file';
  /** Session path (create/write/delete) or the original real path (rename/move). */
  path: string;
  /** Rename/move destination. */
  newPath?: string;
  updateLinks?: boolean;
  authorName: string;
  authorId: string;
  at: number;
  /** Size in bytes for writes and created files, when known. */
  bytes?: number;
  /** For calendar: the proposed calendar and how many dates would no longer fit. */
  calendar?: { monthsPerYear: number; daysPerMonth: number };
  conflicts?: number;
}

export interface VaultColumnSession {
  id: string;
  tabs: string[];
  activeTabId: string | null;
  /** Below the pane before it, and shares of the room (0.41). */
  under?: boolean;
  w?: number;
  h?: number;
}

export interface VaultChronologySettings {
  calendar: { monthsPerYear: number; daysPerMonth: number };
  /** Strata building shape per node-graph group (group id -> shape); others are squares. */
  strataShapes?: Record<string, 'square' | 'rectangle' | 'circle' | 'rhombus' | 'triangle' | 'hexagon'>;
}

export interface VaultConfig {
  name: string;
  graph: GraphSettings;
  starredPaths: string[];
  lastOpenTabs: string[];
  activeTabPath: string | null;
  columns?: VaultColumnSession[];
  activeColumnId?: string | null;
  editorViewMode?: EditorViewMode;
  ownership?: VaultOwnership;
  syncPrefs?: SyncPreferences;
  syncedOrigin?: SyncedOriginMetadata;
  /** Folder (vault-relative) where images added to notes are saved. Default "Attachments". */
  attachmentsFolder?: string;
  /** Chronology (0.12): the world's calendar. Eras, events and milestones live in notes. */
  chronology?: VaultChronologySettings;
  /** Gallery grid: order, tile sizes, scroll direction and tile size (see shared/galleryGrid.ts). */
  galleryGrid?: {
    order: string[];
    spans: Record<string, [number, number]>;
    direction: 'vertical' | 'horizontal';
    cell: number;
  };
}

export interface AppConfig {
  recentVaults: Array<{
    path: string;
    name: string;
    lastOpenedAt: number;
  }>;
  lastVaultPath: string | null;
  theme?: ThemeSettings;
  editorZoom?: number;
  /** Size of the whole interface (0.14): 0.8–2, 1.15 by default. */
  uiScale?: number;
  graphNodeHoverPreview?: boolean;
  /** Default note font id from FONT_CATALOG (Settings → General). */
  editorFont?: string;
  /** Font, size and weight per kind of text (0.15). The font for normal text is `editorFont`. */
  textStyles?: TextStyles;
  /** Space around the text of notes (0.15). */
  noteMargins?: NoteMargins;
  /** The page chapters of books are written on (0.39). */
  bookPage?: import('./book/page').BookPage;
  /** Which speech model dictation uses (0.15); the built-in one when unset. */
  speechModel?: string;
  /** How dictated text is cleaned up (0.32); everything on when unset. */
  dictation?: import('./speechCleanup').DictationCleanup;
  updateFeedUrl?: string;
  lastSeenVersion?: string;
  /** The welcome tour was finished or skipped (0.13.2); About ▸ Take the tour replays it. */
  tourSeen?: boolean;
  /** Stop at the start screen when Nebulore opens, instead of going straight to the notes (0.17). */
  startScreen?: boolean;
  userProfile?: UserProfile;
  userProfilePrivateKey?: string;
  syncedVaultFolders?: Record<string, string>;
  /** Claude (MCP) plugin settings. */
  mcp?: import('./mcp').McpSettings;
  /** Secret for local MCP clients (encrypted at rest; never sent to the renderer). */
  mcpToken?: string;
}

export interface DictationEvent {
  /** `models`: a speech model was downloaded or removed, or a download moved on. */
  type: 'interim' | 'final' | 'error' | 'models';
  text?: string;
  /** Seconds of silence before a final phrase; null for the first. */
  pause?: number | null;
  message?: string;
  models?: SpeechModelState[];
}

export interface UpdaterStatus {
  state: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'up-to-date' | 'error';
  currentVersion: string;
  availableVersion?: string;
  /** Newest published version (also set when already up to date). */
  latestVersion?: string;
  /** How the available update installs: signed patch, full installer, or download page. */
  method?: 'patch' | 'installer' | 'manual';
  releaseName?: string;
  releaseUrl?: string;
  /** Plain-text "What's new" bullets from the release notes. */
  highlights?: string[];
  progress?: number;
  downloadedBytes?: number;
  totalBytes?: number;
  message?: string;
  error?: string;
  checkedAt?: number;
}

export interface VaultSnapshot {
  vaultPath: string;
  vaultName: string;
  config: VaultConfig;
  tree: VaultEntry[];
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  resolvedLinksBySource: Record<string, ResolvedLink[]>;
  backlinksByTarget: Record<string, ResolvedLink[]>;
  allTags: Array<{ tag: string; count: number }>;
}

export type CanvasSide = 'top' | 'right' | 'bottom' | 'left';
export type CanvasEdgeEnd = 'none' | 'arrow';

/** How a text card is drawn. Unknown to older versions, which show a plain card. */
export type CanvasShape = 'card' | 'step' | 'decision' | 'pill' | 'ellipse' | 'sticky' | 'plain';

export interface CanvasTextStyle {
  /** A bundled font id or the name of an installed font. */
  font?: string;
  size?: number;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  align?: 'left' | 'center' | 'right' | 'justify';
  valign?: 'top' | 'middle' | 'bottom';
}

export interface CanvasNode {
  id: string;
  /** `group` is a frame; `map` shows the notes linked with `files`. */
  type: 'text' | 'file' | 'image' | 'group' | 'map';
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  text?: string;
  file?: string;
  subpath?: string;
  /** For a sheet (0.41): the cells it starts with, as in a link ("Crew!A1:F20"). */
  target?: string;
  shape?: CanvasShape;
  style?: CanvasTextStyle;
  /** Name of a frame. */
  label?: string;
  /** Notes in the middle of a note map. */
  files?: string[];
  /**
   * Someone in a family tree (0.35), for `text` (the name, then a line such as "1152 – 1190") and `file`
   * (their note). A field of its own, so that older versions keep it and show a card.
   */
  person?: boolean;
  /** Picture of a person: a path in the vault. */
  portrait?: string;
  /**
   * Drawn with the quill (0.37), on an item of type `text`: older versions keep it and show an empty card.
   */
  ink?: CanvasInk;
  /** When this item last changed; the newer copy wins when two people edit at once. */
  mod?: number;
}

export interface CanvasInk {
  /** The size it was drawn at; the points are within it. A resized drawing is stretched. */
  w: number;
  h: number;
  /** Strokes: the width of the nib, and x and y of each point one after the other. */
  s: Array<{ w: number; p: number[] }>;
}

export interface CanvasEdge {
  id: string;
  fromNode: string;
  fromSide: CanvasSide;
  toNode: string;
  toSide: CanvasSide;
  fromEnd?: CanvasEdgeEnd;
  toEnd?: CanvasEdgeEnd;
  color?: string;
  label?: string;
  /** Right angles unless set. */
  path?: 'straight' | 'curve';
  dash?: boolean;
  thick?: boolean;
  /** A line of a family tree (0.35): partners, or from a parent to a child. */
  kin?: 'partner' | 'child';
  mod?: number;
}

/** A map of the vault, for finding where notes are (0.30). */
export interface MapIndexEntry {
  path: string;
  /** Names from the outermost map inwards; the start of the location tags on this map. */
  names: string[];
  notes: string[];
  leadsTo: string[];
  places: string[];
  borders: string[];
  /** The note that describes the map. */
  about?: string;
  /** Shown in the gallery. */
  gallery: boolean;
  /** Size in pixels. */
  size: [number, number];
  /** Changes with the file. */
  stamp: string;
}
export interface MapPackState {
  id: string;
  installed: boolean;
  busy: boolean;
  error?: string;
}

export interface CanvasDocument {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  /** Ids of deleted items and when, so a copy that arrives late doesn't bring them back. */
  gone?: Record<string, number>;
  /** Families stay where people put them, also when someone is added (0.35). */
  freeFamilies?: boolean;
  /** Paper, ink and quill of this board (0.37), read with `cleanLook`; the newer one wins. */
  look?: { paper?: string; ink?: string; quill?: string | boolean; mod?: number };
  /** Written by versions before 0.19; the view is now kept per person. */
  viewport?: {
    x: number;
    y: number;
    zoom: number;
  };
}

export type KanbanCardColor =
  | 'default'
  | 'teal'
  | 'blue'
  | 'amber'
  | 'sage'
  | 'rose'
  | 'plum';

export interface KanbanComment {
  id: string;
  authorProfileId: string;
  authorName: string;
  authorInitials: string;
  authorColor: string;
  text: string;
  createdAt: number;
}

export interface KanbanCard {
  id: string;
  title: string;
  basicDescription: string;
  detailedDescription: string;
  color: KanbanCardColor;
  linkedNotes: string[];
  comments: KanbanComment[];
  createdAt: number;
  updatedAt: number;
}

export interface KanbanArchivedEntry {
  id: string;
  title: string;
  basicDescription: string;
  detailedDescription: string;
  color: KanbanCardColor;
  linkedNotes: string[];
  comments: KanbanComment[];
  originalColumnTitle: string;
  originalColumnId: string;
  archivedAt: number;
  createdAt: number;
}

export interface KanbanColumn {
  id: string;
  title: string;
  color: KanbanCardColor;
  cards: KanbanCard[];
}

export interface KanbanBoardDocument {
  version: 1;
  displayMode: 'simple' | 'detailed';
  columns: KanbanColumn[];
  archived: KanbanArchivedEntry[];
}

export type SortMode =
  | 'name-asc'
  | 'name-desc'
  | 'modified-desc'
  | 'modified-asc'
  | 'created-desc'
  | 'created-asc';

export type EditorViewMode = 'live' | 'source' | 'reading' | 'book';

export interface VaultFsChangeEvent {
  eventType: 'add' | 'change' | 'unlink' | 'addDir' | 'unlinkDir';
  path: string;
  external: boolean;
}
