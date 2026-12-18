/**
 * Held collaborator changes for a Sync Session (SSS).
 *
 * Text edits to notes that already exist go straight to the real vault (live). Everything that is
 * hard to undo (new files and folders, images, renames, moves, deletes) is held here until the
 * Vault Master approves or rejects it. The store lives in the app's own data folder, outside the
 * vault, so collaborators can never read or change it, and it survives a crash or restart so the
 * Master can still review the changes afterwards.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { SyncPendingChange } from '../../shared/types';
import { isSameOrInside } from '../../shared/sync/syncPaths';
import { normalizeCalendar } from '../../shared/chronology/chronology';
import type { VaultService } from './vaultService';

interface PendingFile {
  version: 1;
  vaultId: string;
  items: SyncPendingChange[];
  /** Current text of collaborator-created notes/canvases/kanbans, keyed by session path. */
  texts: Record<string, string>;
}

export class SyncPendingStore {
  private rootDir: string;
  private vaultId: string | null = null;
  private items: SyncPendingChange[] = [];
  private texts = new Map<string, string>();
  private saveTimer: NodeJS.Timeout | null = null;
  private saving: Promise<void> = Promise.resolve();

  constructor(userDataDir: string) {
    this.rootDir = path.join(userDataDir, 'sync-pending');
  }

  private dirFor(vaultId: string): string {
    // vaultId comes from signed ownership, but keep it filesystem-safe regardless.
    const safe = vaultId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'vault';
    return path.join(this.rootDir, safe);
  }

  private blobPath(id: string): string {
    if (!this.vaultId) throw new Error('Pending store not loaded');
    return path.join(this.dirFor(this.vaultId), 'blobs', id.replace(/[^a-zA-Z0-9_-]/g, ''));
  }

  async load(vaultId: string): Promise<void> {
    if (this.vaultId === vaultId) return;
    await this.flush();
    this.vaultId = vaultId;
    this.items = [];
    this.texts.clear();
    try {
      const raw = JSON.parse(
        await fs.readFile(path.join(this.dirFor(vaultId), 'pending.json'), 'utf-8')
      ) as PendingFile;
      if (raw && raw.version === 1 && Array.isArray(raw.items)) {
        this.items = raw.items;
        for (const [k, v] of Object.entries(raw.texts ?? {})) {
          if (typeof v === 'string') this.texts.set(k, v);
        }
      }
    } catch {
      // Nothing pending for this vault.
    }
  }

  getVaultId(): string | null {
    return this.vaultId;
  }

  list(): SyncPendingChange[] {
    return this.items.map((i) => ({ ...i }));
  }

  get(id: string): SyncPendingChange | undefined {
    const item = this.items.find((i) => i.id === id);
    return item ? { ...item } : undefined;
  }

  hasPending(): boolean {
    return this.items.length > 0;
  }

  newId(): string {
    return crypto.randomBytes(9).toString('base64url');
  }

  add(item: SyncPendingChange): void {
    this.items.push(item);
    this.persistSoon();
  }

  update(id: string, patch: Partial<SyncPendingChange>): void {
    const item = this.items.find((i) => i.id === id);
    if (item) {
      Object.assign(item, patch);
      this.persistSoon();
    }
  }

  async remove(id: string): Promise<void> {
    const item = this.items.find((i) => i.id === id);
    this.items = this.items.filter((i) => i.id !== id);
    if (item && (item.kind === 'write' || (item.kind === 'create' && item.entryKind === 'file'))) {
      await fs.rm(this.blobPath(id), { force: true }).catch(() => undefined);
    }
    if (item && item.kind === 'create') this.texts.delete(item.path);
    this.persistSoon();
  }

  /** Find the held create for a session path, if that path only exists in the session. */
  findCreate(sessionPath: string): SyncPendingChange | undefined {
    const item = this.items.find((i) => i.kind === 'create' && i.path === sessionPath);
    return item ? { ...item } : undefined;
  }

  findWrite(sessionPath: string): SyncPendingChange | undefined {
    const item = this.items.find((i) => i.kind === 'write' && i.path === sessionPath);
    return item ? { ...item } : undefined;
  }

  getText(sessionPath: string): string | undefined {
    return this.texts.get(sessionPath);
  }

  setText(sessionPath: string, text: string): void {
    this.texts.set(sessionPath, text);
    this.persistSoon();
  }

  /** Move held items and texts when a session-only path (or a folder holding them) is renamed. */
  movePrefix(from: string, to: string): void {
    const swap = (p: string) => (isSameOrInside(p, from) ? `${to}${p.slice(from.length)}` : p);
    for (const item of this.items) {
      if (item.kind === 'create' || item.kind === 'write') item.path = swap(item.path);
      if ((item.kind === 'rename' || item.kind === 'move') && item.newPath)
        item.newPath = swap(item.newPath);
    }
    const next = new Map<string, string>();
    for (const [k, v] of this.texts) next.set(swap(k), v);
    this.texts = next;
    this.persistSoon();
  }

  async writeBlob(id: string, data: Buffer): Promise<void> {
    const p = this.blobPath(id);
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, data);
  }

  async readBlob(id: string): Promise<Buffer> {
    return fs.readFile(this.blobPath(id));
  }

  /**
   * Items that must be approved before `id` (an earlier rename/move whose destination holds it,
   * or an earlier new folder that contains it).
   */
  blockersOf(id: string): SyncPendingChange[] {
    const idx = this.items.findIndex((i) => i.id === id);
    if (idx === -1) return [];
    const item = this.items[idx];
    const target =
      item.kind === 'rename' || item.kind === 'move' ? (item.newPath ?? item.path) : item.path;
    const subject = item.kind === 'rename' || item.kind === 'move' ? [item.path, target] : [target];
    return this.items
      .slice(0, idx)
      .map((a) => ({ ...a }))
      .filter((a) => {
        if ((a.kind === 'rename' || a.kind === 'move') && a.newPath) {
          return (
            subject.some((p) => p !== a.newPath && isSameOrInside(p, a.newPath!)) ||
            subject.includes(a.newPath)
          );
        }
        if (a.kind === 'create' && a.entryKind === 'folder') {
          return subject.some((p) => p !== a.path && isSameOrInside(p, a.path));
        }
        return false;
      });
  }

  /** Later items that can't stand without `id` (the inverse of blockersOf). */
  dependentsOf(id: string): SyncPendingChange[] {
    const out: SyncPendingChange[] = [];
    const seen = new Set([id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const item of this.items) {
        if (seen.has(item.id)) continue;
        if (this.blockersOf(item.id).some((b) => seen.has(b.id))) {
          seen.add(item.id);
          out.push({ ...item });
          grew = true;
        }
      }
    }
    return out;
  }

  /** Apply one held change to the real vault. Throws with a readable message on conflict. */
  async apply(id: string, vault: VaultService): Promise<SyncPendingChange> {
    const item = this.items.find((i) => i.id === id);
    if (!item) throw new Error('That change is no longer pending.');
    const blockers = this.blockersOf(id);
    if (blockers.length > 0) {
      const b = blockers[0];
      throw new Error(`Approve or reject the earlier change to "${b.newPath ?? b.path}" first.`);
    }
    const exists = async (p: string) =>
      fs.access(vault.resolveSafePath(p)).then(
        () => true,
        () => false
      );

    if (item.kind === 'create') {
      if (item.entryKind === 'folder') {
        await vault.ensureFolderDirect(item.path);
      } else {
        if (await exists(item.path)) {
          throw new Error(
            `"${item.path}" already exists in your vault. Reject this change or rename your file first.`
          );
        }
        if (item.entryKind === 'file') {
          await vault.writeBinaryFile(item.path, await this.readBlob(item.id));
        } else {
          await vault.writeFile(item.path, this.texts.get(item.path) ?? '');
        }
      }
    } else if (item.kind === 'write') {
      await vault.writeBinaryFile(item.path, await this.readBlob(item.id));
    } else if ((item.kind === 'rename' || item.kind === 'move') && item.newPath) {
      // moveEntry is renameEntry with the same name; renameEntry covers both (and rename+move).
      await vault.renameEntry(item.path, item.newPath, item.updateLinks ?? true);
      // Later held changes that point at the old real location now point at the new one.
      const from = item.path;
      const to = item.newPath;
      for (const other of this.items) {
        if (other.id === item.id) continue;
        if (
          (other.kind === 'rename' || other.kind === 'move' || other.kind === 'delete') &&
          isSameOrInside(other.path, from)
        ) {
          other.path = `${to}${other.path.slice(from.length)}`;
        }
      }
    } else if (item.kind === 'delete') {
      if (await exists(item.path)) await vault.deleteEntry(item.path);
    } else if (item.kind === 'calendar' && item.calendar) {
      const cfg = vault.getConfig();
      if (!cfg) throw new Error('No vault is open.');
      await vault.saveVaultConfig({ ...cfg, chronology: { ...cfg.chronology, calendar: normalizeCalendar(item.calendar) } });
    }
    await this.remove(id);
    return item;
  }

  persistSoon(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.flush();
    }, 400);
  }

  async flush(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    const vaultId = this.vaultId;
    if (!vaultId) return;
    const snapshot: PendingFile = {
      version: 1,
      vaultId,
      items: this.items,
      texts: Object.fromEntries(this.texts),
    };
    this.saving = this.saving.then(async () => {
      const dir = this.dirFor(vaultId);
      const file = path.join(dir, 'pending.json');
      if (snapshot.items.length === 0) {
        await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
        return;
      }
      await fs.mkdir(dir, { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(snapshot), 'utf-8');
      await fs.rename(tmp, file);
    });
    await this.saving;
  }
}
