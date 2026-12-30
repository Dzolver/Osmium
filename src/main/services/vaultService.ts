import fs from 'node:fs/promises';
import { buildChronology, type ChronologyIndex, type ChronoSourceNote } from '../../shared/chronology/chronology';
import { buildVaultTree } from '../../shared/snapshotDelta';
import { sanitizeStrataLayout, type StrataLayoutFile } from '../../shared/strata/strataLayoutFile';
import path from 'node:path';
import chokidar, { type FSWatcher } from 'chokidar';
import {
  classifyAttachment,
  createDefaultVaultConfig,
  DEFAULT_GRAPH_SETTINGS,
  DEFAULT_SYNC_PREFERENCES,
  getPosixBasename,
  getPosixDirname,
  normalizeVaultPath,
} from '../../shared/constants';
import { VaultIndexer } from '../../shared/indexing/vaultIndexer';
import { createDefaultKanbanBoard, parseKanbanDocument, remapLinkedPathsInKanban } from '../../shared/kanban/kanbanUtils';
import { rewriteWikiLinksInContent } from '../../shared/parser/linkRewriter';
import { isPathExcluded } from '../../shared/sync/syncProtocol';
import { isMapPath } from '../../shared/map/mapTypes';
import { aboutPath } from '../../shared/map/about';
import { parseMap, renameInMap, serializeMap } from '../../shared/map/mapDoc';
import type {
  CanvasDocument,
  FileKind,
  GraphEdge,
  GraphNode,
  GraphSettings,
  SyncPreferences,
  UnlinkedMention,
  VaultConfig,
  VaultEntry,
  VaultFsChangeEvent,
  VaultSearchHit,
  VaultSnapshot,
} from '../../shared/types';
import { sha256Buffer } from './syncCrypto';

const IGNORED_DIRS = new Set(['.git', '.osmium', 'node_modules', '.DS_Store', '.trash']);

export interface VaultServiceOptions {
  trashItem?: (fullPath: string) => Promise<void>;
  onVaultUpdated?: (payload: { snapshot: VaultSnapshot; events: VaultFsChangeEvent[] }) => void;
  enableWatcher?: boolean;
  /** Something the user should know (e.g. outside changes can't be watched in a huge vault). */
  onNotice?: (message: string) => void;
}

export class VaultService {
  private vaultPath: string | null = null;
  private config: VaultConfig | null = null;
  private indexer = new VaultIndexer();
  private watcher: FSWatcher | null = null;
  private pendingEvents: VaultFsChangeEvent[] = [];
  private debounceTimer: NodeJS.Timeout | null = null;
  private internalWrites = new Map<string, number>();

  private trashFn: (fullPath: string) => Promise<void>;
  private onVaultUpdated?: (payload: {
    snapshot: VaultSnapshot;
    events: VaultFsChangeEvent[];
  }) => void;
  private enableWatcher: boolean;
  private onNotice?: (message: string) => void;

  constructor(options?: VaultServiceOptions) {
    this.trashFn =
      options?.trashItem ??
      (async (fullPath: string) => {
        await fs.rm(fullPath, { recursive: true, force: true });
      });
    this.onVaultUpdated = options?.onVaultUpdated;
    this.enableWatcher = options?.enableWatcher ?? true;
    this.onNotice = options?.onNotice;
  }

  getVaultPath(): string | null {
    return this.vaultPath;
  }

  getConfig(): VaultConfig | null {
    return this.config;
  }

  markInternalWritePath(relPath: string): void {
    this.markInternalWrite(relPath);
  }

  emitSnapshotRefresh(events: VaultFsChangeEvent[]): void {
    if (this.onVaultUpdated && this.vaultPath) {
      this.onVaultUpdated({
        snapshot: this.getSnapshot(),
        events,
      });
    }
  }

  async close(): Promise<void> {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
    }
    this.indexer.clear();
    this.vaultPath = null;
    this.config = null;
  }

  private assertVaultOpen(): string {
    if (!this.vaultPath) {
      throw new Error('No vault is currently open.');
    }
    return this.vaultPath;
  }

  resolveSafePath(relativePath: string): string {
    const root = this.assertVaultOpen();
    const norm = normalizeVaultPath(relativePath);
    const target = path.resolve(root, ...norm.split('/').filter(Boolean));
    const rel = path.relative(path.resolve(root), target);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(`Unsafe vault path: ${relativePath}`);
    }
    return target;
  }

  private toRelativeVaultPath(absPath: string): string {
    const root = this.assertVaultOpen();
    return normalizeVaultPath(path.relative(root, absPath));
  }

  private markInternalWrite(relPath: string): void {
    this.internalWrites.set(normalizeVaultPath(relPath), Date.now());
  }

  private isRecentInternalWrite(relPath: string): boolean {
    const norm = normalizeVaultPath(relPath);
    const ts = this.internalWrites.get(norm);
    if (!ts) return false;
    if (Date.now() - ts < 1200) {
      return true;
    }
    this.internalWrites.delete(norm);
    return false;
  }

  async openVault(vaultDir: string): Promise<VaultSnapshot> {
    await this.close();
    const absRoot = path.resolve(vaultDir);
    await fs.mkdir(absRoot, { recursive: true });
    this.vaultPath = absRoot;

    this.config = await this.loadVaultConfig();
    await this.fullRescan();

    if (this.enableWatcher) {
      this.startWatcher();
    }

    return this.getSnapshot();
  }

  private async loadVaultConfig(): Promise<VaultConfig> {
    const root = this.assertVaultOpen();
    const vaultName = path.basename(root) || 'Nebulore Vault';
    const configFile = path.join(root, '.osmium', 'config.json');
    const defaults = createDefaultVaultConfig(vaultName);

    try {
      const raw = await fs.readFile(configFile, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<VaultConfig>;
      return {
        ...defaults,
        ...parsed,
        name: vaultName,
        graph: {
          ...DEFAULT_GRAPH_SETTINGS,
          ...(parsed.graph ?? {}),
          groups: parsed.graph?.groups ?? defaults.graph.groups,
        },
      };
    } catch {
      return defaults;
    }
  }

  /** Notes in the shape the chronology index reads (see shared/chronology). */
  getChronologySources(): ChronoSourceNote[] {
    return this.indexer.getAllNotes().map((n) => ({
      path: n.path,
      title: n.title,
      tags: n.tags,
      frontmatter: n.frontmatter,
      body: n.contentWithoutFrontmatter,
    }));
  }

  buildChronologyIndex(): ChronologyIndex {
    return buildChronology(this.getChronologySources(), this.config?.chronology?.calendar);
  }

  /** The saved Strata city layout (kept apart from config.json: it can be large). */
  async readStrataLayout(): Promise<StrataLayoutFile | null> {
    const root = this.assertVaultOpen();
    try {
      const raw = await fs.readFile(path.join(root, '.osmium', 'strata-layout.json'), 'utf-8');
      return sanitizeStrataLayout(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  async writeStrataLayout(layout: StrataLayoutFile): Promise<void> {
    const root = this.assertVaultOpen();
    const clean = sanitizeStrataLayout(layout);
    if (!clean) throw new Error("That isn't a valid city layout.");
    const dir = path.join(root, '.osmium');
    await fs.mkdir(dir, { recursive: true });
    const tmp = path.join(dir, `strata-layout.json.${process.pid}.tmp`);
    await fs.writeFile(tmp, JSON.stringify(clean), 'utf-8');
    await fs.rename(tmp, path.join(dir, 'strata-layout.json'));
  }

  async saveVaultConfig(config: VaultConfig): Promise<void> {
    const root = this.assertVaultOpen();
    this.config = config;
    const dir = path.join(root, '.osmium');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'config.json'), JSON.stringify(config, null, 2), 'utf-8');
  }

  private classifyFileKind(name: string): FileKind {
    const ext = path.extname(name).toLowerCase();
    if (ext === '.md') return 'markdown';
    if (ext === '.canvas') return 'canvas';
    if (ext === '.kanban') return 'kanban';
    if (ext === '.osmap') return 'map';
    return 'attachment';
  }

  private async fullRescan(): Promise<void> {
    const root = this.assertVaultOpen();
    this.indexer.clear();

    // 1. List everything in a fixed order (directory listings are cheap).
    type Item = { abs: string; rel: string; name: string; dir: boolean };
    const items: Item[] = [];
    const list = async (dirAbs: string, relPrefix: string): Promise<void> => {
      let dirents;
      try {
        dirents = await fs.readdir(dirAbs, { withFileTypes: true });
      } catch {
        return;
      }
      for (const dirent of dirents) {
        if (IGNORED_DIRS.has(dirent.name) || dirent.name.startsWith('.')) continue;
        const childAbs = path.join(dirAbs, dirent.name);
        const childRel = relPrefix ? `${relPrefix}/${dirent.name}` : dirent.name;
        if (dirent.isDirectory()) {
          items.push({ abs: childAbs, rel: childRel, name: dirent.name, dir: true });
          await list(childAbs, childRel);
        } else if (dirent.isFile()) {
          items.push({ abs: childAbs, rel: childRel, name: dirent.name, dir: false });
        }
      }
    };
    await list(root, '');

    // 2. Stat and read in parallel (one at a time left the disk idle most of the time on big vaults).
    const loaded: Array<{ entry: VaultEntry; content?: string } | null> = new Array(
      items.length
    ).fill(null);
    let next = 0;
    const worker = async () => {
      while (next < items.length) {
        const i = next++;
        const it = items[i];
        let stats;
        try {
          stats = await fs.stat(it.abs);
        } catch {
          continue;
        }
        const createdAt = stats.birthtimeMs || stats.ctimeMs || stats.mtimeMs;
        const modifiedAt = stats.mtimeMs;
        if (it.dir) {
          loaded[i] = {
            entry: {
              path: it.rel,
              name: it.name,
              basename: it.name,
              extension: '',
              kind: 'folder',
              createdAt,
              modifiedAt,
              size: 0,
            },
          };
          continue;
        }
        const ext = path.extname(it.name).toLowerCase();
        const kind = this.classifyFileKind(it.name);
        const entry: VaultEntry = {
          path: it.rel,
          name: it.name,
          basename: ext ? it.name.slice(0, -ext.length) : it.name,
          extension: ext,
          kind,
          attachmentCategory: kind === 'attachment' ? classifyAttachment(ext) : undefined,
          createdAt,
          modifiedAt,
          size: stats.size,
        };
        if (kind === 'markdown') {
          let content = '';
          try {
            content = await fs.readFile(it.abs, 'utf-8');
          } catch {
            /* unreadable: index it empty */
          }
          loaded[i] = { entry, content };
        } else loaded[i] = { entry };
      }
    };
    await Promise.all(Array.from({ length: Math.min(32, items.length) }, worker));

    // 3. Index in listing order (link resolution prefers the first match, so order matters).
    for (const l of loaded) {
      if (!l) continue;
      if (l.content !== undefined) this.indexer.upsertEntry(l.entry, l.content);
      else this.indexer.upsertEntry(l.entry);
    }
    this.indexer.rebuildIndex();
  }

  private startWatcher(): void {
    const root = this.assertVaultOpen();
    this.watchErrorReported = false;
    this.watcher = chokidar.watch(root, {
      ignored: (p) => {
        const rel = path.relative(root, p);
        if (!rel) return false;
        const parts = rel.split(path.sep);
        return parts.some((part) => part.startsWith('.') || IGNORED_DIRS.has(part));
      },
      ignoreInitial: true,
      persistent: true,
      awaitWriteFinish: {
        stabilityThreshold: 120,
        pollInterval: 40,
      },
    });

    const queueEvent = (eventType: VaultFsChangeEvent['eventType'], absPath: string) => {
      const rel = this.toRelativeVaultPath(absPath);
      if (!rel) return;
      const isInternal = this.isRecentInternalWrite(rel);
      this.pendingEvents.push({
        eventType,
        path: rel,
        external: !isInternal,
      });

      if (this.debounceTimer) clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(() => {
        void this.flushWatcherEvents();
      }, 160);
    };

    this.watcher
      .on('add', (p) => queueEvent('add', p))
      .on('change', (p) => queueEvent('change', p))
      .on('unlink', (p) => queueEvent('unlink', p))
      .on('addDir', (p) => queueEvent('addDir', p))
      .on('unlinkDir', (p) => queueEvent('unlinkDir', p))
      .on('error', (err) => this.handleWatchError(err));
  }

  /**
   * The system can run out of file watchers on very large vaults (Linux: fs.inotify.max_user_watches).
   * Stop watching instead of failing over and over; Nebulore still sees its own changes.
   */
  private watchErrorReported = false;
  private handleWatchError(err: unknown): void {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code !== 'ENOSPC' && code !== 'EMFILE') return;
    const w = this.watcher;
    this.watcher = null;
    void w?.close().catch(() => undefined);
    if (this.watchErrorReported) return;
    this.watchErrorReported = true;
    this.onNotice?.(
      'This vault has more files than the system lets Nebulore watch, so changes made outside Nebulore will show after you reopen the vault. Your own edits are unaffected.' +
        (process.platform === 'linux'
          ? ' (Raising fs.inotify.max_user_watches lifts the limit.)'
          : '')
    );
  }

  private async flushWatcherEvents(): Promise<void> {
    if (!this.vaultPath || this.pendingEvents.length === 0) return;
    const events = this.pendingEvents.splice(0, this.pendingEvents.length);

    for (const ev of events) {
      if (ev.eventType === 'unlink') {
        this.indexer.removePath(ev.path);
      } else if (ev.eventType === 'unlinkDir') {
        this.indexer.removePrefix(ev.path);
      } else {
        const abs = this.resolveSafePath(ev.path);
        try {
          const stats = await fs.stat(abs);
          const name = getPosixBasename(ev.path);
          if (stats.isDirectory()) {
            this.indexer.upsertEntry({
              path: ev.path,
              name,
              basename: name,
              extension: '',
              kind: 'folder',
              createdAt: stats.birthtimeMs || stats.mtimeMs,
              modifiedAt: stats.mtimeMs,
              size: 0,
            });
          } else if (stats.isFile()) {
            const ext = path.extname(name).toLowerCase();
            const kind = this.classifyFileKind(name);
            const entry: VaultEntry = {
              path: ev.path,
              name,
              basename: ext ? name.slice(0, -ext.length) : name,
              extension: ext,
              kind,
              attachmentCategory: kind === 'attachment' ? classifyAttachment(ext) : undefined,
              createdAt: stats.birthtimeMs || stats.mtimeMs,
              modifiedAt: stats.mtimeMs,
              size: stats.size,
            };
            if (kind === 'markdown') {
              const content = await fs.readFile(abs, 'utf-8');
              this.indexer.upsertEntry(entry, content);
            } else {
              this.indexer.upsertEntry(entry);
            }
          }
        } catch {
          this.indexer.removePath(ev.path);
        }
      }
    }

    this.indexer.rebuildIndex();
    if (this.onVaultUpdated && events.some((e) => e.external)) {
      this.onVaultUpdated({
        snapshot: this.getSnapshot(),
        events,
      });
    }
  }

  private buildTree(): VaultEntry[] {
    return buildVaultTree(this.indexer.getAllEntries());
  }

  getSnapshot(): VaultSnapshot {
    const root = this.assertVaultOpen();
    const summary = this.indexer.getSnapshotSummary();
    // The tree is built only if someone reads it: the window builds its own from the entries, and
    // sorting 100k names on every save would be wasted.
    let tree: VaultEntry[] | null = null;
    const buildTree = () => (tree ??= this.buildTree());
    return {
      vaultPath: root,
      vaultName: this.config?.name ?? path.basename(root),
      config: this.config ?? createDefaultVaultConfig(path.basename(root)),
      get tree() {
        return buildTree();
      },
      entries: summary.entries,
      notes: summary.notes,
      resolvedLinksBySource: summary.resolvedLinksBySource,
      backlinksByTarget: summary.backlinksByTarget,
      allTags: summary.allTags,
    };
  }

  async readFile(relativePath: string): Promise<string> {
    const abs = this.resolveSafePath(relativePath);
    return fs.readFile(abs, 'utf-8');
  }

  async writeFile(relativePath: string, content: string): Promise<VaultSnapshot> {
    const norm = normalizeVaultPath(relativePath);
    const abs = this.resolveSafePath(norm);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    this.markInternalWrite(norm);
    await fs.writeFile(abs, content, 'utf-8');

    const stats = await fs.stat(abs);
    const name = getPosixBasename(norm);
    const ext = path.extname(name).toLowerCase();
    const kind = this.classifyFileKind(name);
    const entry: VaultEntry = {
      path: norm,
      name,
      basename: ext ? name.slice(0, -ext.length) : name,
      extension: ext,
      kind,
      attachmentCategory: kind === 'attachment' ? classifyAttachment(ext) : undefined,
      createdAt: stats.birthtimeMs || stats.mtimeMs,
      modifiedAt: stats.mtimeMs,
      size: stats.size,
    };

    this.indexer.upsertEntry(entry, kind === 'markdown' ? content : undefined);
    this.indexer.rebuildIndex();
    return this.getSnapshot();
  }

  private async ensureUniquePath(desiredRelPath: string): Promise<string> {
    const norm = normalizeVaultPath(desiredRelPath);
    const dir = getPosixDirname(norm);
    const name = getPosixBasename(norm);
    const ext = path.extname(name);
    const base = ext ? name.slice(0, -ext.length) : name;

    let candidate = norm;
    let counter = 1;
    while (true) {
      const abs = this.resolveSafePath(candidate);
      try {
        await fs.access(abs);
        const nextName = `${base} ${counter}${ext}`;
        candidate = dir ? `${dir}/${nextName}` : nextName;
        counter++;
      } catch {
        return candidate;
      }
    }
  }

  async createNote(
    relativePath: string,
    content?: string
  ): Promise<{ path: string; snapshot: VaultSnapshot }> {
    let norm = normalizeVaultPath(relativePath);
    if (!norm.toLowerCase().endsWith('.md')) {
      norm = `${norm}.md`;
    }
    const unique = await this.ensureUniquePath(norm);
    const title = getPosixBasename(unique).slice(0, -3);
    // "Untitled" can become "Untitled 2": keep the heading of given text in step with the file name.
    const asked = getPosixBasename(norm).slice(0, -3);
    const body =
      content === undefined
        ? `# ${title}\n\n`
        : asked === title
          ? content
          : content.replace(/^# .*$/m, (h) => (h === `# ${asked}` ? `# ${title}` : h));
    const snapshot = await this.writeFile(unique, body);
    return { path: unique, snapshot };
  }

  async createFolder(relativePath: string): Promise<VaultSnapshot> {
    const norm = normalizeVaultPath(relativePath);
    const unique = await this.ensureUniquePath(norm);
    const abs = this.resolveSafePath(unique);
    this.markInternalWrite(unique);
    await fs.mkdir(abs, { recursive: true });
    const stats = await fs.stat(abs);
    this.indexer.upsertEntry({
      path: unique,
      name: getPosixBasename(unique),
      basename: getPosixBasename(unique),
      extension: '',
      kind: 'folder',
      createdAt: stats.birthtimeMs || stats.mtimeMs,
      modifiedAt: stats.mtimeMs,
      size: 0,
    });
    return this.getSnapshot();
  }

  async createCanvas(relativePath: string): Promise<{ path: string; snapshot: VaultSnapshot }> {
    let norm = normalizeVaultPath(relativePath);
    if (!norm.toLowerCase().endsWith('.canvas')) {
      norm = `${norm}.canvas`;
    }
    const unique = await this.ensureUniquePath(norm);
    const emptyCanvas: CanvasDocument = {
      nodes: [],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 },
    };
    const snapshot = await this.writeFile(unique, JSON.stringify(emptyCanvas, null, 2));
    return { path: unique, snapshot };
  }

  /** A new map and where the note that describes it goes; that note is made by the caller. */
  async createMap(relativePath: string, content: string): Promise<{ path: string; about: string; content: string; snapshot: VaultSnapshot }> {
    const norm = normalizeVaultPath(relativePath);
    const unique = await this.ensureUniquePath(isMapPath(norm) ? norm : `${norm}.osmap`);
    const about = this.freeAboutPath(unique);
    const doc = parseMap(content);
    const text = doc ? serializeMap({ ...doc, settings: { ...doc.settings, about } }) : content;
    return { path: unique, about, content: text, snapshot: await this.writeFile(unique, text) };
  }
  /** No note in the vault has the name yet, so that links to it stay clear. */
  freeAboutPath(mapPath: string): string {
    const names = new Set(this.getSnapshot().entries.filter((e) => e.kind === 'markdown').map((e) => e.name.toLowerCase()));
    return aboutPath(mapPath, (p) => names.has((p.split('/').pop() ?? p).toLowerCase()));
  }

  /** Write several notes and update the index once at the end. */
  async writeNotes(notes: readonly { path: string; content: string }[]): Promise<void> {
    for (const n of notes) {
      const norm = normalizeVaultPath(n.path);
      const abs = this.resolveSafePath(norm);
      const entry = this.indexer.getEntry(norm);
      if (!entry || entry.kind !== 'markdown') continue;
      this.markInternalWrite(norm);
      await fs.writeFile(abs, n.content, 'utf-8');
      const stats = await fs.stat(abs);
      this.indexer.upsertEntry({ ...entry, modifiedAt: stats.mtimeMs, size: stats.size }, n.content);
    }
    this.indexer.rebuildIndex();
  }

  async createKanban(relativePath: string): Promise<{ path: string; snapshot: VaultSnapshot }> {
    let norm = normalizeVaultPath(relativePath);
    if (!norm.toLowerCase().endsWith('.kanban')) {
      norm = `${norm}.kanban`;
    }
    const unique = await this.ensureUniquePath(norm);
    const emptyKanban = createDefaultKanbanBoard();
    const snapshot = await this.writeFile(unique, JSON.stringify(emptyKanban, null, 2));
    return { path: unique, snapshot };
  }

  async renameEntry(
    oldRelativePath: string,
    newRelativePath: string,
    updateLinks = true
  ): Promise<VaultSnapshot> {
    const oldNorm = normalizeVaultPath(oldRelativePath);
    const newNorm = normalizeVaultPath(newRelativePath);
    if (oldNorm === newNorm) return this.getSnapshot();

    const oldAbs = this.resolveSafePath(oldNorm);
    const newAbs = this.resolveSafePath(newNorm);

    // Ensure destination does not already exist (unless case-only rename on Windows)
    if (oldNorm.toLowerCase() !== newNorm.toLowerCase()) {
      try {
        await fs.access(newAbs);
        throw new Error(`Destination already exists: ${newNorm}`);
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
          throw err;
        }
      }
    }

    const oldEntry = this.indexer.getEntry(oldNorm);
    const affectedMappings: Array<{ oldPath: string; newPath: string; isMarkdown: boolean }> = [];

    if (oldEntry?.kind === 'folder') {
      const prefix = `${oldNorm}/`;
      for (const e of this.indexer.getAllEntries()) {
        if (e.kind !== 'folder' && e.path.startsWith(prefix)) {
          affectedMappings.push({
            oldPath: e.path,
            newPath: `${newNorm}/${e.path.slice(prefix.length)}`,
            isMarkdown: e.kind === 'markdown',
          });
        }
      }
    } else {
      affectedMappings.push({
        oldPath: oldNorm,
        newPath: newNorm,
        isMarkdown: oldNorm.toLowerCase().endsWith('.md'),
      });
    }

    await fs.mkdir(path.dirname(newAbs), { recursive: true });
    this.markInternalWrite(oldNorm);
    this.markInternalWrite(newNorm);
    await fs.rename(oldAbs, newAbs);

    // Update indexer entries before rewriting links across vault
    await this.fullRescan();

    if (updateLinks && affectedMappings.length > 0) {
      // Rewrite wikilinks in all Markdown files
      for (const note of this.indexer.getAllNotes()) {
        let content = this.indexer.getRawContent(note.path) ?? '';
        let dirty = false;
        for (const mapping of affectedMappings) {
          const res = rewriteWikiLinksInContent(content, mapping);
          if (res.changed) {
            content = res.updated;
            dirty = true;
          }
        }
        if (dirty) {
          const absNote = this.resolveSafePath(note.path);
          this.markInternalWrite(note.path);
          await fs.writeFile(absNote, content, 'utf-8');
        }
      }

      // Rewrite file references in .canvas files
      const mappingMap = new Map(
        affectedMappings.map((m) => [m.oldPath.toLowerCase(), m.newPath])
      );
      for (const entry of this.indexer.getAllEntries()) {
        if (entry.kind === 'canvas') {
          try {
            const absCanvas = this.resolveSafePath(entry.path);
            const rawCanvas = await fs.readFile(absCanvas, 'utf-8');
            const doc = JSON.parse(rawCanvas) as CanvasDocument;
            let dirty = false;
            for (const node of doc.nodes ?? []) {
              if (node.file) {
                const next = mappingMap.get(normalizeVaultPath(node.file).toLowerCase());
                if (next) {
                  node.file = next;
                  dirty = true;
                }
              }
              // Notes in the middle of a note map.
              if (Array.isArray(node.files)) {
                node.files = node.files.map((f) => {
                  const next = typeof f === 'string' ? mappingMap.get(normalizeVaultPath(f).toLowerCase()) : undefined;
                  if (next) dirty = true;
                  return next ?? f;
                });
              }
            }
            if (dirty) {
              this.markInternalWrite(entry.path);
              await fs.writeFile(absCanvas, JSON.stringify(doc, null, 2), 'utf-8');
            }
          } catch {
            // Skip malformed canvas
          }
        } else if (entry.kind === 'map') {
          try {
            const abs = this.resolveSafePath(entry.path);
            const next = renameInMap(await fs.readFile(abs, 'utf-8'), mappingMap);
            if (next !== null) {
              this.markInternalWrite(entry.path);
              await fs.writeFile(abs, next, 'utf-8');
            }
          } catch {
            // Skip a map that can't be read
          }
        } else if (entry.kind === 'kanban') {
          try {
            const absKanban = this.resolveSafePath(entry.path);
            const rawKanban = await fs.readFile(absKanban, 'utf-8');
            const parsed = parseKanbanDocument(rawKanban);
            const remapped = remapLinkedPathsInKanban(parsed, mappingMap);
            if (remapped.changed) {
              this.markInternalWrite(entry.path);
              await fs.writeFile(absKanban, JSON.stringify(remapped.doc, null, 2), 'utf-8');
            }
          } catch {
            // Skip malformed kanban
          }
        }
      }

      await this.fullRescan();
    }

    return this.getSnapshot();
  }

  async moveEntry(
    oldRelativePath: string,
    targetFolder: string,
    updateLinks = true
  ): Promise<VaultSnapshot> {
    const oldNorm = normalizeVaultPath(oldRelativePath);
    const folderNorm = normalizeVaultPath(targetFolder).replace(/\/$/, '');
    const fileName = getPosixBasename(oldNorm);

    if (folderNorm === oldNorm || folderNorm.startsWith(`${oldNorm}/`)) {
      throw new Error('Cannot move a folder into itself.');
    }

    const newPath = folderNorm ? `${folderNorm}/${fileName}` : fileName;
    return this.renameEntry(oldNorm, newPath, updateLinks);
  }

  async deleteEntry(relativePath: string): Promise<VaultSnapshot> {
    const norm = normalizeVaultPath(relativePath);
    const abs = this.resolveSafePath(norm);
    this.markInternalWrite(norm);
    await this.trashFn(abs);
    await this.fullRescan();
    return this.getSnapshot();
  }

  /**
   * Save image bytes (already validated by the caller) as a new file in `folder`, with a unique
   * name. Returns the vault-relative path.
   */
  async writeNewBinaryFile(desiredRelPath: string, data: Buffer): Promise<{ path: string; snapshot: VaultSnapshot }> {
    const unique = await this.ensureUniquePath(desiredRelPath);
    const abs = this.resolveSafePath(unique);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    this.markInternalWrite(unique);
    await fs.writeFile(abs, data, { flag: 'wx' });
    await this.fullRescan();
    return { path: unique, snapshot: this.getSnapshot() };
  }

  /** Delete a file permanently (no system Trash). Callers decide when that is allowed. */
  async deletePermanently(relativePath: string): Promise<VaultSnapshot> {
    const norm = normalizeVaultPath(relativePath);
    const abs = this.resolveSafePath(norm);
    this.markInternalWrite(norm);
    await fs.unlink(abs);
    await this.fullRescan();
    return this.getSnapshot();
  }

  async importExternalFile(
    sourceAbsPath: string,
    targetFolder: string
  ): Promise<{ path: string; snapshot: VaultSnapshot }> {
    const folderNorm = normalizeVaultPath(targetFolder).replace(/\/$/, '');
    const fileName = path.basename(sourceAbsPath);
    const desired = folderNorm ? `${folderNorm}/${fileName}` : fileName;
    const unique = await this.ensureUniquePath(desired);
    const destAbs = this.resolveSafePath(unique);
    await fs.mkdir(path.dirname(destAbs), { recursive: true });
    this.markInternalWrite(unique);
    await fs.copyFile(sourceAbsPath, destAbs);
    await this.fullRescan();
    return { path: unique, snapshot: this.getSnapshot() };
  }

  searchVault(query: string): VaultSearchHit[] {
    return this.indexer.searchVault(query);
  }

  getUnlinkedMentions(targetPath: string): UnlinkedMention[] {
    return this.indexer.getUnlinkedMentions(targetPath);
  }

  async linkUnlinkedMention(
    sourcePath: string,
    startOffset: number,
    endOffset: number,
    targetTitle: string
  ): Promise<VaultSnapshot> {
    const content = await this.readFile(sourcePath);
    const matched = content.slice(startOffset, endOffset);
    const replacement =
      matched.toLowerCase() === targetTitle.toLowerCase()
        ? `[[${targetTitle}]]`
        : `[[${targetTitle}|${matched}]]`;
    const updated =
      content.slice(0, startOffset) + replacement + content.slice(endOffset);
    return this.writeFile(sourcePath, updated);
  }

  getGraphData(
    settings: GraphSettings,
    localCenterPath?: string | null
  ): { nodes: GraphNode[]; edges: GraphEdge[] } {
    return this.indexer.buildGraphData(settings, { localCenterPath });
  }

  async readBinaryFile(relativePath: string): Promise<Buffer> {
    const abs = this.resolveSafePath(relativePath);
    return fs.readFile(abs);
  }

  async writeBinaryFile(relativePath: string, data: Buffer): Promise<VaultSnapshot> {
    return this.writeBinaryWith(relativePath, data, (abs) => fs.writeFile(abs, data));
  }

  /** Write a file with `write`, then update the index. */
  async writeBinaryWith(relativePath: string, data: Buffer, write: (abs: string) => Promise<void>): Promise<VaultSnapshot> {
    const norm = normalizeVaultPath(relativePath);
    const abs = this.resolveSafePath(norm);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    this.markInternalWrite(norm);
    await write(abs);

    const stats = await fs.stat(abs);
    const name = getPosixBasename(norm);
    const ext = path.extname(name).toLowerCase();
    const kind = this.classifyFileKind(name);
    const entry: VaultEntry = {
      path: norm,
      name,
      basename: ext ? name.slice(0, -ext.length) : name,
      extension: ext,
      kind,
      attachmentCategory: kind === 'attachment' ? classifyAttachment(ext) : undefined,
      createdAt: stats.birthtimeMs || stats.mtimeMs,
      modifiedAt: stats.mtimeMs,
      size: stats.size,
    };

    this.indexer.upsertEntry(entry, kind === 'markdown' ? data.toString('utf-8') : undefined);
    this.indexer.rebuildIndex();
    return this.getSnapshot();
  }

  async removeEntryForSync(relativePath: string): Promise<VaultSnapshot> {
    const norm = normalizeVaultPath(relativePath);
    const abs = this.resolveSafePath(norm);
    this.markInternalWrite(norm);
    await fs.rm(abs, { recursive: true, force: true });
    await this.fullRescan();
    return this.getSnapshot();
  }

  async ensureFolderDirect(relativePath: string): Promise<VaultSnapshot> {
    const norm = normalizeVaultPath(relativePath);
    const abs = this.resolveSafePath(norm);
    this.markInternalWrite(norm);
    await fs.mkdir(abs, { recursive: true });
    const stats = await fs.stat(abs);
    this.indexer.upsertEntry({
      path: norm,
      name: getPosixBasename(norm),
      basename: getPosixBasename(norm),
      extension: '',
      kind: 'folder',
      createdAt: stats.birthtimeMs || stats.mtimeMs,
      modifiedAt: stats.mtimeMs,
      size: 0,
    });
    return this.getSnapshot();
  }

  async computeSyncManifest(syncPrefsInput?: SyncPreferences): Promise<
    Array<{
      path: string;
      kind: FileKind;
      sha256: string;
      size: number;
      modifiedAt: number;
    }>
  > {
    const prefs = syncPrefsInput ?? this.config?.syncPrefs ?? DEFAULT_SYNC_PREFERENCES;
    const maxBytes = (prefs.maxAttachmentSizeMb || 25) * 1024 * 1024;
    const entries = this.indexer.getAllEntries();
    const result: Array<{
      path: string;
      kind: FileKind;
      sha256: string;
      size: number;
      modifiedAt: number;
    }> = [];

    for (const entry of entries) {
      if (isPathExcluded(entry.path, prefs.excludePatterns)) continue;
      if (entry.kind === 'folder') {
        result.push({
          path: entry.path,
          kind: 'folder',
          sha256: '',
          size: 0,
          modifiedAt: entry.modifiedAt,
        });
        continue;
      }
      if (entry.kind === 'attachment') {
        if (!prefs.syncAttachments) continue;
        if (entry.size > maxBytes) continue;
      }
      try {
        const buf = await this.readBinaryFile(entry.path);
        result.push({
          path: entry.path,
          kind: entry.kind,
          sha256: sha256Buffer(buf),
          size: entry.size,
          modifiedAt: entry.modifiedAt,
        });
      } catch {
        // Ignore unreadable transient files
      }
    }
    return result;
  }
}
