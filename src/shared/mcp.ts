/**
 * Shared types for the "Claude (MCP)" plugin — the local Model Context Protocol bridge that lets
 * Claude Desktop / Claude Code read and operate an open Nebulore vault.
 */

/** Capability tiers a user can grant independently in Settings → Plugins. */
import type { SheetEdits } from './sheet/edits';
export type McpPermission = 'read' | 'write' | 'destructive' | 'ui';

/**
 * review: every change Claude proposes is shown in Nebulore (with a diff) and waits for Approve/Deny.
 * auto:   changes apply immediately (still logged, versioned and undoable).
 */
export type McpApprovalMode = 'review' | 'auto';

export interface McpSettings {
  enabled: boolean;
  permissions: Record<McpPermission, boolean>;
  approvalMode: McpApprovalMode;
}

export const DEFAULT_MCP_SETTINGS: McpSettings = {
  enabled: false,
  permissions: { read: true, write: true, destructive: false, ui: true },
  approvalMode: 'review',
};

export function normalizeMcpSettings(raw: Partial<McpSettings> | undefined | null): McpSettings {
  const perms = { ...DEFAULT_MCP_SETTINGS.permissions, ...(raw?.permissions ?? {}) };
  return {
    enabled: raw?.enabled === true,
    permissions: {
      read: perms.read !== false,
      write: perms.write === true,
      destructive: perms.destructive === true,
      ui: perms.ui === true,
    },
    approvalMode: raw?.approvalMode === 'auto' ? 'auto' : 'review',
  };
}

export interface McpConnectedClient {
  id: string;
  name: string;
  version?: string;
  connectedAt: number;
}

export interface McpStatus {
  settings: McpSettings;
  running: boolean;
  endpoint: string | null;
  clients: McpConnectedClient[];
  /** Absolute path of the installed stdio shim (for Claude Code / other MCP clients). */
  shimPath: string | null;
  /** Ready-to-paste commands for MCP clients. */
  clientCommands: { claudeCode: string; claudeCodeNoNode: string; genericJson: string } | null;
  error?: string;
}

export type McpActivityStatus = 'applied' | 'denied' | 'failed' | 'undone';

export interface McpActivityEntry {
  id: string;
  at: number;
  tool: string;
  summary: string;
  permission: McpPermission;
  status: McpActivityStatus;
  path?: string;
  /** Present for content edits so the change can be undone. */
  undoable?: boolean;
  error?: string;
}

/** A change waiting for the user's decision in review mode. */
export interface McpApprovalRequest {
  id: string;
  tool: string;
  summary: string;
  permission: McpPermission;
  path?: string;
  /** For content edits: text before/after so the UI can show a diff. */
  before?: string;
  after?: string;
  /** For non-content operations (rename, delete, move…), a human-readable detail line. */
  detail?: string;
}

export interface McpApprovalDecision {
  approved: boolean;
  /** Approve this and every further request from the same client until the app restarts. */
  trustSession?: boolean;
}

/** What the export dialog opens with (0.32). */
export interface ExportPreset {
  /** A note, a folder, or '' for the whole vault. */
  scope: string;
  /** Notes in a given order, instead of everything in `scope`. */
  paths?: string[];
  /** Names for some of the notes, instead of their own. */
  titles?: Record<string, string>;
  /** Vault path of the cover picture, for EPUB. */
  cover?: string;
  title?: string;
  author?: string;
  format?: import('./export/book').ExportFormat;
  look?: import('./export/book').ExportLook;
  page?: import('./export/book').PageSize;
  layout?: import('./book/paper').BookLayout;
  size?: number;
  titlePage?: boolean;
  contents?: boolean;
}

/** Commands Claude can ask the Nebulore UI (renderer) to perform. */
export type McpUiCommand =
  | { kind: 'getActiveContext' }
  | { kind: 'openNote'; path: string; newTab?: boolean; beside?: 'right' | 'down' }
  | { kind: 'openGraph'; localPath?: string | null }
  | { kind: 'setViewMode'; mode: 'live' | 'source' | 'reading' | 'book' }
  | { kind: 'replaceSelection'; text: string }
  | { kind: 'insertAtCursor'; text: string }
  | { kind: 'toast'; message: string }
  | { kind: 'openGallery'; focusPath?: string | null }
  | { kind: 'openView'; view: 'chronology' | 'strata' | 'graph' | 'gallery' | 'books' | 'start' }
  /** Open the export dialog, filled in. The person looks it over, exports and picks the place. */
  | { kind: 'openExport'; preset: ExportPreset }
  /** Change cells of a sheet in the window, where formulas are worked out. `create` makes the file first. */
  | { kind: 'editSheet'; path: string; edits: SheetEdits; create?: boolean }
  /** Compress image bytes in the window (WebP, balanced); returns { base64, ext }. */
  | { kind: 'prepareImage'; base64: string }
  /** Open a map for the user, at a place, border, note or `@x,y,width`. */
  | { kind: 'showMap'; path: string; what?: { kind: 'note' | 'place' | 'border'; name: string }; year?: number }
  /** Draw a map or a part of it (left, top, width, height); returns { base64, width, height } of a JPEG. */
  | { kind: 'mapPicture'; path: string; width: number; area?: [number, number, number, number]; year?: number };

export interface McpUiRequest {
  id: string;
  type: 'command' | 'approval';
  command?: McpUiCommand;
  approval?: McpApprovalRequest;
}

export interface McpActiveContext {
  activePath: string | null;
  viewMode: string;
  openTabs: string[];
  selection: { text: string; from: number; to: number } | null;
  cursor: { line: number; column: number } | null;
}

export const MCP_CLAUDE_AUTHOR = {
  id: 'claude-mcp',
  displayName: 'Claude (MCP)',
  avatarColor: '#D97757',
} as const;
