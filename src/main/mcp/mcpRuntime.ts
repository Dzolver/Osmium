/**
 * McpRuntime — policy layer between MCP tools and the vault.
 *
 * Every operation Claude performs flows through here so that, regardless of which tool was used:
 *   • the plugin must be enabled and the tool's permission tier granted (checked per call, so
 *     revoking a permission in Settings → Plugins takes effect immediately);
 *   • in review mode the user sees the exact change (with a diff) and must approve it in Nebulore;
 *   • content edits go through the SAME sync-aware write path as the editor (host broadcast /
 *     client forwarding), are recorded in note history as "Claude (MCP)", and can be undone;
 *   • everything is written to a bounded activity log shown in the Plugins tab.
 *
 * Deliberately Electron-free so it can be exercised end-to-end in tests.
 */
import { parseMap } from '../../shared/map/mapDoc';
import { isMapPath } from '../../shared/map/mapTypes';
import crypto from 'node:crypto';
import {
  normalizeMcpSettings,
  type McpActivityEntry,
  type McpApprovalDecision,
  type McpApprovalRequest,
  type McpPermission,
  type McpSettings,
  type McpUiCommand,
} from '../../shared/mcp';

export interface McpRuntimeDeps {
  getSettings: () => McpSettings;
  /** Is a vault currently open in Nebulore? */
  hasVault: () => boolean;
  fileExists: (relPath: string) => boolean;
  readFile: (relPath: string) => Promise<string>;
  /** Sync-aware write that also records note history attributed to Claude. */
  writeFile: (relPath: string, content: string) => Promise<void>;
  /** Sync-aware create; returns the final vault path. */
  createFile: (relPath: string, content: string) => Promise<string>;
  /** Move to OS trash (used to undo a file Claude created). */
  trashFile: (relPath: string) => Promise<void>;
  /** Ask the user in the Nebulore UI. Must resolve (deny) if the UI is unavailable. */
  requestApproval: (req: McpApprovalRequest) => Promise<McpApprovalDecision>;
  /** Run a UI command in the renderer. */
  runUi: (command: McpUiCommand) => Promise<unknown>;
  onActivity?: (entries: McpActivityEntry[]) => void;
}

export class McpPolicyError extends Error {}

interface UndoRecord {
  path: string;
  before: string | null; // null => file did not exist before
  after: string;
}

const MAX_ACTIVITY = 200;
/** Undo snapshots larger than this are not retained (activity still logged). */
const MAX_UNDO_BYTES = 2 * 1024 * 1024;
/** Paths Claude may never modify: vault config, ownership, history, sync metadata. */
const PROTECTED_SEGMENTS = new Set(['.osmium', '.git', '.trash', '.obsidian']);
const WRITABLE_EXTENSIONS = /\.(md|markdown|txt|canvas|kanban|osmap|csv|json|ya?ml)$/i;

export function assertClaudeWritablePath(relPath: string): string {
  const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!norm) throw new McpPolicyError('A vault-relative path is required.');
  const segments = norm.split('/');
  if (segments.some((s) => s === '..' || s === '.')) {
    throw new McpPolicyError('Path must stay inside the vault.');
  }
  if (segments.some((s) => PROTECTED_SEGMENTS.has(s.toLowerCase()))) {
    throw new McpPolicyError(`"${norm}" is inside a protected Nebulore folder and can't be modified by Claude.`);
  }
  return norm;
}

export function assertWritableFileType(relPath: string): void {
  if (!WRITABLE_EXTENSIONS.test(relPath)) {
    throw new McpPolicyError(
      'Claude can only write text files (.md, .canvas, .kanban, .osmap, .txt, .csv, .json, .yaml).'
    );
  }
}

export class McpRuntime {
  private activity: McpActivityEntry[] = [];
  private undo = new Map<string, UndoRecord>();
  private trustedClients = new Set<string>();

  constructor(private readonly deps: McpRuntimeDeps) {}

  settings(): McpSettings {
    return normalizeMcpSettings(this.deps.getSettings());
  }

  /** Throws a user-readable error if this call isn't currently allowed. */
  ensureAllowed(permission: McpPermission, needsVault = true): void {
    const s = this.settings();
    if (!s.enabled) {
      throw new McpPolicyError('The Claude plugin is turned off in Nebulore (Settings → Plugins).');
    }
    if (!s.permissions[permission]) {
      throw new McpPolicyError(
        `Nebulore hasn't granted Claude the "${permission}" permission. The user can enable it in Settings → Plugins → Claude.`
      );
    }
    if (needsVault && !this.deps.hasVault()) {
      throw new McpPolicyError('No vault is open in Nebulore. Ask the user to open a vault first.');
    }
  }

  getActivity(): McpActivityEntry[] {
    return [...this.activity];
  }

  clearSessionTrust(): void {
    this.trustedClients.clear();
  }

  private pushActivity(entry: Omit<McpActivityEntry, 'id' | 'at'>, undo?: UndoRecord): McpActivityEntry {
    const full: McpActivityEntry = { ...entry, id: crypto.randomUUID(), at: Date.now() };
    if (undo && Buffer.byteLength(undo.after) + Buffer.byteLength(undo.before ?? '') <= MAX_UNDO_BYTES) {
      this.undo.set(full.id, undo);
      full.undoable = true;
    }
    this.activity.unshift(full);
    if (this.activity.length > MAX_ACTIVITY) {
      for (const dropped of this.activity.splice(MAX_ACTIVITY)) this.undo.delete(dropped.id);
    }
    this.deps.onActivity?.(this.getActivity());
    return full;
  }

  /** Records a read/UI action (no approval needed). */
  note(tool: string, permission: McpPermission, summary: string, path?: string): void {
    this.pushActivity({ tool, permission, summary, path, status: 'applied' });
  }

  private async approve(clientId: string, req: Omit<McpApprovalRequest, 'id'>): Promise<boolean> {
    if (this.settings().approvalMode === 'auto' || this.trustedClients.has(clientId)) return true;
    let decision: McpApprovalDecision;
    try {
      decision = await this.deps.requestApproval({ ...req, id: crypto.randomUUID() });
    } catch {
      decision = { approved: false };
    }
    if (decision.approved && decision.trustSession) this.trustedClients.add(clientId);
    return decision.approved;
  }

  /**
   * Create or replace a text file's content, subject to approval. Returns a message for Claude.
   */
  async changeFile(params: {
    clientId: string;
    tool: string;
    summary: string;
    path: string;
    next: string;
    permission?: McpPermission;
    mustExist?: boolean;
    /** What to show the user instead of the file's text, for files that aren't readable. */
    show?: { before: string; after: string };
  }): Promise<{ applied: boolean; path: string; message: string }> {
    const permission = params.permission ?? 'write';
    this.ensureAllowed(permission);
    const path = assertClaudeWritablePath(params.path);
    assertWritableFileType(path);

    // Any other text would make the map unreadable.
    if (isMapPath(path) && !parseMap(params.next)) throw new McpPolicyError('That is not a map. Use osmium_map to change maps.');
    const exists = this.deps.fileExists(path);
    if (params.mustExist && !exists) {
      throw new McpPolicyError(`"${path}" doesn't exist. Use osmium_create_note to create it.`);
    }
    const before = exists ? await this.deps.readFile(path) : null;
    if (before === params.next) {
      return { applied: false, path, message: 'No changes — the file already has this content.' };
    }

    const ok = await this.approve(params.clientId, {
      tool: params.tool,
      summary: params.summary,
      permission,
      path,
      before: params.show?.before ?? before ?? '',
      after: params.show?.after ?? params.next,
    });
    if (!ok) {
      this.pushActivity({ tool: params.tool, permission, summary: params.summary, path, status: 'denied' });
      return { applied: false, path, message: 'The user declined this change in Nebulore. Do not retry it unchanged.' };
    }

    try {
      let finalPath = path;
      if (before === null) {
        finalPath = await this.deps.createFile(path, params.next);
      } else {
        // Re-check for a concurrent edit (user typing / collaborator) while approval was pending.
        const current = await this.deps.readFile(path);
        if (current !== before) {
          this.pushActivity({
            tool: params.tool,
            permission,
            summary: params.summary,
            path,
            status: 'failed',
            error: 'File changed while waiting for approval',
          });
          return {
            applied: false,
            path,
            message: 'The note changed while waiting for approval (someone edited it). Re-read it and try again.',
          };
        }
        await this.deps.writeFile(path, params.next);
      }
      this.pushActivity(
        { tool: params.tool, permission, summary: params.summary, path: finalPath, status: 'applied' },
        { path: finalPath, before, after: params.next }
      );
      return { applied: true, path: finalPath, message: before === null ? `Created ${finalPath}.` : `Updated ${finalPath}.` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.pushActivity({ tool: params.tool, permission, summary: params.summary, path, status: 'failed', error: msg });
      throw err;
    }
  }

  /**
   * Gate for non-content operations (rename, move, delete, create folder…). Runs `apply` only if
   * allowed and approved.
   */
  async operation<T>(params: {
    clientId: string;
    tool: string;
    permission: McpPermission;
    summary: string;
    detail?: string;
    path?: string;
    apply: () => Promise<T>;
  }): Promise<{ applied: true; result: T } | { applied: false; message: string }> {
    this.ensureAllowed(params.permission);
    const ok = await this.approve(params.clientId, {
      tool: params.tool,
      permission: params.permission,
      summary: params.summary,
      detail: params.detail,
      path: params.path,
    });
    if (!ok) {
      this.pushActivity({ tool: params.tool, permission: params.permission, summary: params.summary, path: params.path, status: 'denied' });
      return { applied: false, message: 'The user declined this action in Nebulore. Do not retry it unchanged.' };
    }
    try {
      const result = await params.apply();
      this.pushActivity({ tool: params.tool, permission: params.permission, summary: params.summary, path: params.path, status: 'applied' });
      return { applied: true, result };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.pushActivity({ tool: params.tool, permission: params.permission, summary: params.summary, path: params.path, status: 'failed', error: msg });
      throw err;
    }
  }

  async ui(command: McpUiCommand): Promise<unknown> {
    this.ensureAllowed('ui', false);
    return this.deps.runUi(command);
  }

  /** User-initiated undo from the Plugins tab. */
  async undoActivity(entryId: string, force = false): Promise<{ ok: boolean; message: string }> {
    const rec = this.undo.get(entryId);
    const entry = this.activity.find((e) => e.id === entryId);
    if (!rec || !entry) return { ok: false, message: 'This change can no longer be undone.' };
    const exists = this.deps.fileExists(rec.path);
    const current = exists ? await this.deps.readFile(rec.path) : null;
    if (current !== rec.after && !force) {
      return {
        ok: false,
        message: 'The note has been edited since Claude changed it. Undo anyway to restore the version from before Claude\'s change?',
      };
    }
    if (rec.before === null) {
      if (exists) await this.deps.trashFile(rec.path);
    } else if (exists) {
      await this.deps.writeFile(rec.path, rec.before);
    } else {
      await this.deps.createFile(rec.path, rec.before);
    }
    this.undo.delete(entryId);
    entry.status = 'undone';
    entry.undoable = false;
    this.deps.onActivity?.(this.getActivity());
    return { ok: true, message: rec.before === null ? `Moved ${rec.path} to trash.` : `Restored ${rec.path}.` };
  }
}
