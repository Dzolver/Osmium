/**
 * A map that is open (0.30): its content, undo, saving, and joining changes made elsewhere. Every
 * view of the same file in this window shares one of these.
 */
import {
  applyLists, changedTiles, commitMap, copyGround, loadGround, mergeMaps, parseMap, patchIsEmpty, patchLists, readTile, sameContent, sameMap, savedTile, serializeMap, takeLists, writeTile, type Ground, type MapPatch,
} from '../../shared/map/mapDoc';
import { isNotation } from '../../shared/map/notations';
import { recordMap, setTimes, viewAt, type Year } from '../../shared/map/mapTime';
import { isMapPath, type MapDoc, type MapListName, type MapSettings, type MapTile } from '../../shared/map/mapTypes';
import { worldTime } from './worldTime';
import { World } from '../../shared/map/world';
import type { VaultSnapshot } from '../../shared/types';

export interface MapChange {
  ground: boolean;
  /** Something the pen draws changed; names and notes are drawn on top. */
  ink: boolean;
  /** The view that made the change and has drawn it already. */
  by?: unknown;
  /** Another year. `leaving` comes just before, while the old one can still be drawn. */
  time?: 'leaving' | 'here';
  /** Boxes around all that changed, when the rest stayed as it was. */
  areas?: Array<[number, number, number, number]>;
}
const INKED = ['stamps', 'roads', 'rivers', 'borders', 'ink'] as const;
/** Where two views of the same ground differ in what the pen draws. Undefined: too much to list. */
function areasOf(was: MapDoc, next: MapDoc): MapChange['areas'] {
  const out: Array<[number, number, number, number]> = [];
  for (const k of INKED) {
    if (was[k] === next[k]) continue;
    const a = new Set<object>(was[k]);
    const b = new Set<object>(next[k]);
    for (const i of [...was[k].filter((v) => !b.has(v)), ...next[k].filter((v) => !a.has(v))] as Array<{ x?: number; y?: number; z?: number; n?: string; p?: number[][] }>) {
      if (out.length > 400 || (i.n && isNotation(i.n))) return undefined;
      if (i.p) {
        const xs = i.p.map((q) => q[0]);
        const ys = i.p.map((q) => q[1]);
        out.push([Math.min(...xs) - 60, Math.min(...ys) - 60, Math.max(...xs) + 60, Math.max(...ys) + 60]);
      } else out.push([i.x! - i.z! * 1.3, i.y! - i.z! * 1.8, i.x! + i.z! * 1.3, i.y! + i.z! * 0.5]);
    }
  }
  return out;
}
export interface MapFileHooks {
  live: boolean;
  onSnapshot: (s: VaultSnapshot) => void;
  onToast: (message: string) => void;
  /** A view inside a note or dialog: the map stays with the view that opened it for editing. */
  small?: boolean;
}

const SAVE_AFTER = 500;
const SAVE_AFTER_LIVE = 1000;
const UNDO_STEPS = 60;

const open = new Map<string, { file: MapFile; users: number; loading: Promise<MapFile> }>();

// Changes from outside: another program, Claude, or someone in a live session.
let listening = false;
function listen(): void {
  if (listening) return;
  listening = true;
  window.osmium.onVaultUpdated(({ events }) => {
    for (const ev of events) if (isMapPath(ev.path) && ev.eventType !== 'unlink') void mapChanged(ev.path);
  });
  window.osmium.onSyncNoteTextUpdated(({ notePath, text }) => {
    if (isMapPath(notePath)) void mapChanged(notePath, text);
  });
}

/** Open a map, or share the one that is open already. Call `release` when done. */
export function acquireMap(path: string, hooks: MapFileHooks): Promise<MapFile> {
  listen();
  const key = path.toLowerCase();
  const known = open.get(key);
  if (known) {
    known.users++;
    if (!hooks.small) known.file.hooks = hooks;
    return known.loading;
  }
  const file = new MapFile(path, hooks);
  const entry = { file, users: 1, loading: file.load().then(() => file) };
  open.set(key, entry);
  entry.loading.catch(() => open.delete(key));
  return entry.loading;
}
export function releaseMap(path: string): void {
  const key = path.toLowerCase();
  const e = open.get(key);
  if (!e || --e.users > 0) return;
  open.delete(key);
  void e.file.flush().finally(() => e.file.dispose());
}
/** Write every open map now, e.g. before a live session starts. */
export const flushMaps = (): Promise<void> => Promise.all([...open.values()].map((e) => e.file.flush())).then(() => undefined);
/** Change a map's settings from outside its own view: the gallery, or a note that describes it. */
export async function changeMapSettings(path: string, change: Partial<MapSettings>, hooks: MapFileHooks): Promise<void> {
  const file = await acquireMap(path, { ...hooks, small: true });
  try {
    file.begin();
    file.set({ settings: { ...file.doc.settings, ...change } });
    file.end();
    await file.flush();
  } finally {
    releaseMap(path);
  }
}
/** A map file changed outside this window, or a collaborator changed it. */
async function mapChanged(path: string, text?: string): Promise<void> {
  const e = open.get(path.toLowerCase());
  if (!e) return;
  const file = await e.loading.catch(() => null);
  const raw = text ?? (await window.osmium.readFile(path).catch(() => null));
  if (file && raw !== null) file.receive(raw);
}

/** One step to undo, and the year it was done in. */
type Step = MapPatch & { year: Year };
const LISTS: readonly MapListName[] = ['stamps', 'roads', 'rivers', 'places', 'borders', 'ink', 'notes', 'texts'];
const inked = (p: MapPatch) => p.tiles.size > 0 || p.settings !== undefined || (['stamps', 'roads', 'rivers', 'borders', 'ink'] as const).some((k) => p.lists[k]);

export class MapFile {
  /** Everything in the file, with all its years (0.34). */
  all!: MapDoc;
  /** The map of the year on the time scale: this is what is drawn and edited. */
  doc!: MapDoc;
  year: Year = null;
  world!: World;
  private known: MapDoc | null = null;
  private written: string[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private saving: Promise<void> = Promise.resolve();
  private listeners = new Set<(c: MapChange) => void>();
  /** Ground that changed since it was last packed. */
  private loose = new Set<string>();
  private past: Step[] = [];
  private future: Step[] = [];
  private before: { doc: MapDoc; ground?: Ground } | null = null;
  private waiting: string | null = null;
  private failed = false;

  constructor(readonly path: string, public hooks: MapFileHooks) {}

  async load(): Promise<void> {
    const raw = await window.osmium.readFile(this.path);
    const doc = parseMap(raw);
    if (!doc) throw new Error('This file can’t be read as a map.');
    this.known = doc;
    this.all = doc;
    this.year = worldTime.year;
    this.doc = this.view();
    this.world = new World(doc.w, doc.h, doc.seed);
    takeLists(this.world, this.doc);
    loadGround(this.world, this.doc.ground);
    this.world.shape();
    this.world.settle();
    this.stopTime = worldTime.subscribe(() => this.retime());
  }
  private stopTime: () => void = () => undefined;
  dispose(): void {
    this.stopTime();
  }
  private view(was?: MapDoc): MapDoc {
    return viewAt(this.all, this.year, worldTime.alive, was);
  }
  /** Another year was chosen, or notes got other dates. Nothing happens on a map that is the same then. */
  private retime(): void {
    if (this.before) this.end();
    if (this.year !== worldTime.year) this.pack();
    this.year = worldTime.year;
    this.show();
  }
  /** Bring the view and the world in line with everything in the file. */
  private show(): void {
    const was = this.doc;
    const next = this.view(was);
    const keys = next.ground === was.ground ? [] : [...new Set([...Object.keys(next.ground), ...Object.keys(was.ground)])].filter((k) => !sameContent(next.ground[k], was.ground[k]));
    const ground = keys.length > 0 || next.settings !== was.settings;
    const changed = ground || LISTS.some((k) => next[k] !== was[k]);
    if (!changed) {
      this.doc = next;
      takeLists(this.world, next);
      return;
    }
    this.tell({ ground: false, ink: false, time: 'leaving' });
    this.doc = next;
    takeLists(this.world, next);
    loadGround(this.world, Object.fromEntries(keys.map((k) => [k, next.ground[k] ?? {}])), keys);
    this.refresh(ground, ground || INKED.some((k) => next[k] !== was[k]), 'here', ground ? undefined : areasOf(was, next));
  }

  listen(fn: (c: MapChange) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private tell(c: MapChange): void {
    for (const fn of [...this.listeners]) fn(c);
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }
  /** The latest step, so "Throw again" knows whether the throw is still the last thing done. */
  get lastStep(): object | null {
    return this.past[this.past.length - 1] ?? null;
  }
  get editing(): boolean {
    return this.before !== null;
  }

  // ---- Editing: begin, change `doc` with set() or the world's ground, end ----

  begin(ground = false): void {
    if (this.before) this.end();
    this.before = { doc: this.doc, ...(ground ? { ground: copyGround(this.world) } : {}) };
    if (ground) this.world.begin();
  }
  /** Replace lists or settings while editing. */
  set(change: Partial<MapDoc>): void {
    this.doc = { ...this.doc, ...change };
    takeLists(this.world, this.doc);
  }
  /**
   * What follows from a change to the ground: heights and colours for new land, water in deep hollows, and
   * new courses for the rivers that run through the part that was worked on.
   */
  settle(how: { raised?: boolean; hollows?: boolean } = {}): void {
    const { world } = this;
    world.settle();
    if (how.raised) world.grown();
    if (how.hollows) world.fillBasins();
    this.set({ rivers: world.reflow(this.doc.rivers) });
    world.blocks();
  }
  /** Finish an edit: one undo step, then save. */
  end(by?: unknown): void {
    const b = this.before;
    if (!b) return;
    this.before = null;
    const patch = patchLists(b.doc, this.doc);
    if (b.ground)
      for (const k of changedTiles(this.world, b.ground)) {
        patch.tiles.set(k, readTile(this.world, k, b.ground));
        this.loose.add(k);
      }
    if (!patchIsEmpty(patch)) {
      const all = recordMap(this.all, b.doc, this.doc, this.year);
      const lists = patchLists(this.all, all).lists;
      this.past = [...this.past.slice(1 - UNDO_STEPS), { ...patch, lists, year: this.year }];
      this.future = [];
      this.all = commitMap(this.all, all);
      this.doc = this.view();
      takeLists(this.world, this.doc);
      this.schedule();
      this.tell({ ground: patch.tiles.size > 0, ink: inked(patch), by });
    }
    if (this.waiting !== null) {
      const raw = this.waiting;
      this.waiting = null;
      this.receive(raw);
    }
  }
  /** Give up an edit: everything as it was. */
  cancel(): void {
    const b = this.before;
    if (!b) return;
    this.before = null;
    this.doc = b.doc;
    if (b.ground) Object.assign(this.world, b.ground);
    takeLists(this.world, this.doc);
    this.refresh(Boolean(b.ground), true);
  }

  undo(): boolean {
    return this.step(this.past, this.future);
  }
  redo(): boolean {
    return this.step(this.future, this.past);
  }
  /** Forget the step that was just undone. */
  dropRedo(): void {
    this.future = [];
  }
  /** Change from when until when something is there. */
  setTimes(list: MapListName, id: string, times: { s?: number; e?: number }): void {
    if (this.before) this.end();
    const all = setTimes(this.all, list, id, times);
    const patch = patchLists(this.all, all);
    if (patchIsEmpty(patch)) return;
    this.past = [...this.past.slice(1 - UNDO_STEPS), { ...patch, year: this.year }];
    this.future = [];
    this.all = commitMap(this.all, all);
    this.show();
    this.tell({ ground: false, ink: false });
    this.schedule();
  }
  private step(from: Step[], to: Step[]): boolean {
    if (this.before) return false;
    const patch = from.pop();
    if (!patch) return false;
    // Work is taken back in the year it was done in.
    if (patch.year !== this.year) worldTime.set(patch.year);
    const next = applyLists(this.all, patch);
    const back: Step = { ...patchLists(this.all, next), year: patch.year };
    for (const [k, t] of patch.tiles) {
      back.tiles.set(k, readTile(this.world, k));
      writeTile(this.world, k, t);
      this.loose.add(k);
    }
    to.push(back);
    this.all = commitMap(this.all, next);
    this.doc = this.view();
    takeLists(this.world, this.doc);
    this.refresh(patch.tiles.size > 0, inked(patch));
    this.schedule();
    return true;
  }
  private refresh(ground: boolean, ink: boolean, time?: MapChange['time'], areas?: MapChange['areas']): void {
    if (ground) {
      this.world.shape();
      this.world.settle();
    } else if (ink) this.world.blocks();
    this.tell({ ground, ink, time, areas });
  }

  // ---- Saving, and joining changes made elsewhere ----

  /** Put changed ground into the document. */
  private pack(): void {
    if (!this.loose.size) return;
    const ground: Record<string, MapTile> = { ...this.doc.ground };
    for (const k of this.loose) {
      const t = savedTile(this.world, k);
      const was = this.doc.ground[k];
      if (was ? !sameContent(was, t) : t.l || t.p || t.e) ground[k] = t;
    }
    this.loose.clear();
    this.all = commitMap(this.all, recordMap(this.all, this.doc, { ...this.doc, ground }, this.year));
    this.doc = this.view(this.doc);
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.hooks.live ? SAVE_AFTER_LIVE : SAVE_AFTER);
  }

  flush(): Promise<void> {
    if (!this.timer) return this.saving;
    clearTimeout(this.timer);
    this.timer = null;
    this.saving = this.saving.then(async () => {
      try {
        const raw = await window.osmium.readFile(this.path);
        if (!this.written.includes(raw)) {
          const disk = parseMap(raw);
          if (!disk) {
            this.hooks.onToast('This map’s file can’t be read, so your changes were not saved over it.');
            return;
          }
          // Someone else (or another program) may have written it since: keep both sets of changes.
          if (this.editing) this.waiting = raw;
          else this.join(disk);
        }
        // Not in the middle of a stroke: that is saved when it ends.
        if (!this.editing) this.pack();
        const saved = this.all;
        const text = serializeMap(saved);
        if (text === raw) return;
        this.written = [text, ...this.written].slice(0, 6);
        this.hooks.onSnapshot(await window.osmium.writeFile(this.path, text));
        this.known = saved;
        this.failed = false;
      } catch (err) {
        if (!this.failed) this.hooks.onToast(err instanceof Error ? err.message : 'The map could not be saved.');
        this.failed = true;
      }
    });
    return this.saving;
  }

  receive(raw: string): void {
    // Our own write coming back.
    if (this.written.includes(raw)) return;
    if (this.editing) {
      this.waiting = raw;
      return;
    }
    const theirs = parseMap(raw);
    if (!theirs) return;
    if (this.join(theirs)) this.schedule();
  }

  /** Take over what is new in another copy. True when this copy has something the other hasn't. */
  private join(theirs: MapDoc): boolean {
    this.pack();
    const mine = this.all;
    if (theirs.w !== mine.w || theirs.h !== mine.h) return true;
    const joined = mergeMaps(mine, theirs, this.hooks.live ? null : this.known);
    this.known = theirs;
    const changed = !sameMap(joined, mine);
    this.all = joined;
    if (changed) {
      const was = this.doc;
      this.doc = this.view(was);
      const keys = Object.keys(this.doc.ground).filter((k) => !sameContent(this.doc.ground[k], was.ground[k]));
      const ground = keys.length > 0 || this.doc.settings !== was.settings;
      const ink = ground || (['stamps', 'roads', 'rivers', 'borders', 'ink'] as const).some((k) => this.doc[k] !== was[k]);
      takeLists(this.world, this.doc);
      loadGround(this.world, this.doc.ground, keys);
      this.refresh(ground, ink);
    } else this.doc = this.view(this.doc);
    return !sameMap(joined, theirs);
  }
}
