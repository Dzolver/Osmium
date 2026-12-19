/**
 * Vault snapshots between the main process and the window, as deltas (0.13.2).
 *
 * Every change used to send the whole vault (every note, entry, link and backlink, plus the file
 * tree): about 180 MB per save in a 100,000-note vault. Now the main process remembers what the
 * window already has and sends only the notes, entries and link lists that changed (by object
 * identity: the indexer keeps unchanged objects as they were). The window rebuilds a complete
 * VaultSnapshot from it, so the rest of the app sees the same snapshots as before. The file tree is
 * built in the window from the entries and is never sent.
 *
 * Deltas apply in order. Each carries the sequence number it builds on; if the window ever sees a
 * gap it asks for a full snapshot.
 */
import { getPosixDirname } from './constants';
import type { ParsedNote, ResolvedLink, VaultConfig, VaultEntry, VaultSnapshot } from './types';

export const SNAPSHOT_DELTA_MARK = '__osmiumSnapshot';

interface Keyed<T> {
  /** Changed or added, in the order they appear in the snapshot. */
  set: Array<[string, T]>;
  removed: string[];
}

export interface SnapshotWire {
  [SNAPSHOT_DELTA_MARK]: 1;
  seq: number;
  /** null: a full snapshot (start over). */
  base: number | null;
  vaultPath: string;
  vaultName: string;
  config: VaultConfig;
  allTags: Array<{ tag: string; count: number }>;
  notes: Keyed<ParsedNote>;
  entries: Keyed<VaultEntry>;
  links: Keyed<ResolvedLink[]>;
  backlinks: Keyed<ResolvedLink[]>;
}

export function isSnapshotWire(v: unknown): v is SnapshotWire {
  return Boolean(v && typeof v === 'object' && (v as Record<string, unknown>)[SNAPSHOT_DELTA_MARK] === 1);
}

export function isVaultSnapshot(v: unknown): v is VaultSnapshot {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  // 'tree' in o, not reading it: the main process builds the tree lazily.
  return typeof o.vaultPath === 'string' && Array.isArray(o.entries) && 'tree' in o && typeof o.notes === 'object';
}

function diffRecord<T>(prev: Map<string, T> | null, next: Record<string, T>): Keyed<T> {
  const set: Array<[string, T]> = [];
  const removed: string[] = [];
  let count = 0;
  let added = 0;
  for (const k in next) {
    count++;
    const v = next[k];
    if (!prev) set.push([k, v]);
    else {
      const old = prev.get(k);
      if (old === undefined) added++;
      if (old !== v) set.push([k, v]);
    }
  }
  // Anything gone? Only then look for it.
  if (prev && prev.size + added !== count) {
    for (const k of prev.keys()) if (!Object.prototype.hasOwnProperty.call(next, k)) removed.push(k);
  }
  return { set, removed };
}

/** Main process: turns each snapshot into what the window doesn't have yet. */
export class SnapshotEncoder {
  private seq = 0;
  private vaultPath: string | null = null;
  private notes: Map<string, ParsedNote> | null = null;
  private entries: Map<string, VaultEntry> | null = null;
  private links: Map<string, ResolvedLink[]> | null = null;
  private backlinks: Map<string, ResolvedLink[]> | null = null;

  /** Forget what the window has (it will get a full snapshot next). */
  reset(): void {
    this.vaultPath = null;
    this.notes = this.entries = this.links = this.backlinks = null;
  }

  encode(s: VaultSnapshot): SnapshotWire {
    const full = this.vaultPath !== s.vaultPath || !this.notes;
    const entriesRecord: Record<string, VaultEntry> = {};
    for (const e of s.entries) entriesRecord[e.path] = e;
    const wire: SnapshotWire = {
      [SNAPSHOT_DELTA_MARK]: 1,
      seq: ++this.seq,
      base: full ? null : this.seq - 1,
      vaultPath: s.vaultPath,
      vaultName: s.vaultName,
      config: s.config,
      allTags: s.allTags,
      notes: diffRecord(full ? null : this.notes, s.notes),
      entries: diffRecord(full ? null : this.entries, entriesRecord),
      links: diffRecord(full ? null : this.links, s.resolvedLinksBySource),
      backlinks: diffRecord(full ? null : this.backlinks, s.backlinksByTarget),
    };
    this.vaultPath = s.vaultPath;
    if (full) {
      this.notes = new Map(Object.entries(s.notes));
      this.entries = new Map(Object.entries(entriesRecord));
      this.links = new Map(Object.entries(s.resolvedLinksBySource));
      this.backlinks = new Map(Object.entries(s.backlinksByTarget));
    } else {
      // Keep the record of what the window has up to date without rebuilding it.
      const upd = <T>(m: Map<string, T>, d: Keyed<T>) => {
        for (const k of d.removed) m.delete(k);
        for (const [k, v] of d.set) m.set(k, v);
      };
      upd(this.notes!, wire.notes);
      upd(this.entries!, wire.entries);
      upd(this.links!, wire.links);
      upd(this.backlinks!, wire.backlinks);
    }
    return wire;
  }
}

/** The file tree from the entries (folders first, then names in natural order). */
export function buildVaultTree(entries: VaultEntry[]): VaultEntry[] {
  const map = new Map<string, VaultEntry>();
  const roots: VaultEntry[] = [];
  for (const entry of entries) map.set(entry.path, { ...entry, children: entry.kind === 'folder' ? [] : undefined });
  for (const node of map.values()) {
    const parentPath = getPosixDirname(node.path);
    const parent = parentPath ? map.get(parentPath) : undefined;
    if (parent && parent.children) parent.children.push(node);
    else roots.push(node);
  }
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const sortNodes = (list: VaultEntry[]) => {
    list.sort((a, b) => {
      if (a.kind === 'folder' && b.kind !== 'folder') return -1;
      if (a.kind !== 'folder' && b.kind === 'folder') return 1;
      return collator.compare(a.name, b.name);
    });
    for (const item of list) if (item.children) sortNodes(item.children);
  };
  sortNodes(roots);
  return roots;
}

/** Window: rebuilds full snapshots from what the main process sends. */
export class SnapshotDecoder {
  private seq = 0;
  private snap: VaultSnapshot | null = null;
  private entries = new Map<string, VaultEntry>();
  /** path -> its node in the tree, and the node's parent path. */
  private treeNodes = new Map<string, VaultEntry>();

  /** The last snapshot rebuilt, if any. */
  current(): VaultSnapshot | null {
    return this.snap;
  }

  /** Returns the snapshot, or null when a delta doesn't follow the last one (ask for a full one). */
  apply(w: SnapshotWire): VaultSnapshot | null {
    if (w.base !== null && (w.base !== this.seq || !this.snap || this.snap.vaultPath !== w.vaultPath)) return null;
    this.seq = w.seq;
    const prev = w.base === null ? null : this.snap;
    const patch = <T>(old: Record<string, T> | undefined, d: Keyed<T>): Record<string, T> => {
      if (old && !d.set.length && !d.removed.length) return old;
      const out: Record<string, T> = old ? { ...old } : {};
      for (const k of d.removed) delete out[k];
      for (const [k, v] of d.set) out[k] = v;
      return out;
    };
    const notes = patch(prev?.notes, w.notes);
    const resolvedLinksBySource = patch(prev?.resolvedLinksBySource, w.links);
    const backlinksByTarget = patch(prev?.backlinksByTarget, w.backlinks);

    let entries: VaultEntry[];
    let tree: VaultEntry[];
    if (!prev) {
      this.entries = new Map(w.entries.set);
      entries = Array.from(this.entries.values());
      tree = this.rebuildTree(entries);
    } else if (!w.entries.set.length && !w.entries.removed.length) {
      entries = prev.entries;
      tree = prev.tree;
    } else {
      const structural = w.entries.removed.length > 0 || w.entries.set.some(([k]) => !this.entries.has(k));
      for (const k of w.entries.removed) this.entries.delete(k);
      for (const [k, v] of w.entries.set) this.entries.set(k, v);
      entries = Array.from(this.entries.values());
      tree = structural ? this.rebuildTree(entries) : this.patchTree(prev.tree, w.entries.set);
    }
    this.snap = {
      vaultPath: w.vaultPath,
      vaultName: w.vaultName,
      config: w.config,
      allTags: w.allTags,
      tree,
      entries,
      notes,
      resolvedLinksBySource,
      backlinksByTarget,
    };
    return this.snap;
  }

  private rebuildTree(entries: VaultEntry[]): VaultEntry[] {
    const tree = buildVaultTree(entries);
    this.treeNodes.clear();
    const walk = (list: VaultEntry[]) => {
      for (const n of list) {
        this.treeNodes.set(n.path, n);
        if (n.children) walk(n.children);
      }
    };
    walk(tree);
    return tree;
  }

  /**
   * Existing entries changed (a save updates the file's time and size): replace their nodes and
   * copy the folders above them, so the tree is a new value where it changed and shared elsewhere.
   */
  private patchTree(tree: VaultEntry[], changed: Array<[string, VaultEntry]>): VaultEntry[] {
    let roots = tree;
    for (const [path, entry] of changed) {
      const old = this.treeNodes.get(path);
      if (!old) return this.rebuildTree(Array.from(this.entries.values()));
      const node: VaultEntry = { ...entry, children: old.children };
      this.treeNodes.set(path, node);
      // Walk up, copying each parent with the new child in place.
      let child = node;
      let oldChild = old;
      let parentPath = getPosixDirname(path);
      while (parentPath) {
        const parent = this.treeNodes.get(parentPath);
        if (!parent || !parent.children) break;
        const children = parent.children.map((c) => (c === oldChild ? child : c));
        const copy: VaultEntry = { ...parent, children };
        this.treeNodes.set(parentPath, copy);
        oldChild = parent;
        child = copy;
        parentPath = getPosixDirname(parentPath);
      }
      roots = roots.map((r) => (r === oldChild ? child : r));
    }
    return roots;
  }
}
