/**
 * Keeps location tags in step with the maps (0.30). Whenever a map changes, the notes on it get
 * `location/…` tags in their properties; tags Nebulore set before and that no longer fit are taken out.
 * Which tags it set is kept in `.osmium/map-locations.json`, so tags people wrote themselves stay.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { endYears, locationTags, mapPaths, reend, retag, type MapFacts } from '../../shared/map/locations';
import { parseMap } from '../../shared/map/mapDoc';
import { factsOf } from '../../shared/map/mapTime';
import type { MapIndexEntry, VaultEntry } from '../../shared/types';

interface Owned {
  /** The tag (or `end/1200` for the end of a note), and the id of the map it came from. */
  t: string;
  m: string;
}
type Index = Record<string, Owned[]>;
interface Facts extends MapFacts {
  id: string;
  about?: string;
  gallery: boolean;
  size: [number, number];
  stamp: string;
}

export interface MapLocationDeps {
  vaultPath: () => string | null;
  entries: () => VaultEntry[];
  readFile: (path: string) => Promise<string>;
  /** Write notes the way an edit in the app is written (also into a live session). */
  writeNotes: (notes: Array<{ path: string; content: string }>) => Promise<void>;
  /** False in someone else's session: the owner's Nebulore does it. */
  allowed: () => boolean;
}

const END = /^end\/\d+$/;
const WAIT = 1200;
const RECHECK = 4000;
const same = (a: readonly string[], b: readonly string[]) => {
  const s = new Set(a.map((t) => t.toLowerCase()));
  return s.size === new Set(b.map((t) => t.toLowerCase())).size && b.every((t) => s.has(t.toLowerCase()));
};

export class MapLocations {
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<number> = Promise.resolve(0);
  private cache = new Map<string, { stamp: string; facts: Facts }>();
  private root: string | null = null;
  /** Notes just written: an editor that was still saving may have put the old text back. */
  private recent = new Map<string, { tags: string[]; tries: number }>();

  constructor(private readonly deps: MapLocationDeps) {}

  schedule(wait = WAIT): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.run().catch(() => undefined);
    }, wait);
    this.timer.unref?.();
  }
  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** The maps of this vault. `complete` is false when one can't be read right now. */
  private async facts(): Promise<{ maps: Facts[]; complete: boolean }> {
    const root = this.deps.vaultPath();
    if (root !== this.root) {
      this.root = root;
      this.cache.clear();
      this.recent.clear();
    }
    const maps: Facts[] = [];
    let complete = true;
    const here = new Set<string>();
    for (const e of this.deps.entries()) {
      if (e.kind !== 'map') continue;
      here.add(e.path);
      const stamp = `${e.modifiedAt}:${e.size}`;
      const known = this.cache.get(e.path);
      if (known?.stamp === stamp) {
        maps.push(known.facts);
        continue;
      }
      const doc = parseMap(await this.deps.readFile(e.path).catch(() => ''));
      if (doc) {
        const facts: Facts = { id: doc.id || e.path, ...factsOf(e.path, doc), about: doc.settings.about, gallery: doc.settings.gallery === true, size: [doc.w, doc.h], stamp };
        this.cache.set(e.path, { stamp, facts });
        maps.push(facts);
      } else {
        complete = false;
        if (known) maps.push(known.facts);
      }
    }
    for (const p of [...this.cache.keys()]) if (!here.has(p)) this.cache.delete(p);
    return { maps, complete };
  }

  /** Every map with its place in the world and the notes on it. */
  async index(): Promise<MapIndexEntry[]> {
    const { maps } = await this.facts();
    const paths = mapPaths(maps);
    return maps.map((m) => ({
      path: m.path,
      names: paths.get(m.path.toLowerCase()) ?? [],
      notes: [...new Set(m.notes.map((n) => n.file))],
      leadsTo: [...new Set(m.places.flatMap((p) => (p.map ? [p.map] : [])))],
      places: m.places.map((p) => p.name),
      borders: m.borders.map((b) => b.name),
      about: m.about,
      gallery: m.gallery,
      size: m.size,
      stamp: m.stamp,
    }));
  }

  /** Bring the notes up to date now. Returns how many were changed. */
  run(): Promise<number> {
    this.running = this.running.catch(() => 0).then(() => this.update());
    return this.running;
  }

  /** A note or folder got a new path: its tags stay known, even if its location changes at the same time. */
  moved(from: string, to: string): Promise<void> {
    const work = this.running.catch(() => 0).then(async () => {
      const root = this.deps.vaultPath();
      if (!root) return;
      const file = path.join(root, '.osmium', 'map-locations.json');
      const index = await readIndex(file);
      const a = from.replace(/\\/g, '/').toLowerCase();
      const b = to.replace(/\\/g, '/').toLowerCase();
      const keys = Object.keys(index).filter((k) => k === a || k.startsWith(`${a}/`));
      if (!keys.length) return;
      for (const k of keys) {
        const own = index[k];
        delete index[k];
        index[b + k.slice(a.length)] = own;
      }
      await writeIndex(file, index);
    });
    this.running = work.then(() => 0);
    return work.catch(() => undefined);
  }

  private async update(): Promise<number> {
    const root = this.deps.vaultPath();
    if (!root || !this.deps.allowed()) return 0;
    const file = path.join(root, '.osmium', 'map-locations.json');
    const { maps, complete } = await this.facts();
    const index = await readIndex(file);
    if (!maps.length && !Object.keys(index).length) return 0;
    const ids = new Set(maps.map((m) => m.id));
    const idOf = new Map(maps.map((m) => [m.path, m.id]));
    const want = locationTags(maps);
    const ends = endYears(maps);
    const notes = new Map(this.deps.entries().filter((e) => e.kind === 'markdown').map((e) => [e.path.toLowerCase(), e.path]));
    const next: Index = {};
    const changes: Array<{ path: string; content: string }> = [];
    let touched = false;
    for (const key of new Set([...Object.keys(index), ...want.keys(), ...ends.keys()])) {
      const all = index[key] ?? [];
      const before = all.filter((o) => !END.test(o.t));
      const hadEnd = all.find((o) => END.test(o.t));
      const tags = want.get(key)?.tags ?? [];
      const note = notes.get(key);
      // The note isn't in the vault (yet, or any more). Its tags are looked at again when it is.
      if (!note) {
        if (all.length) touched = true;
        continue;
      }
      // Tags from a map that is gone stay in the note, in case the map comes back.
      const own = before.filter((o) => ids.has(o.m)).map((o) => o.t);
      const lost = before.length !== own.length;
      const recent = this.recent.get(key);
      const again = recent !== undefined && same(recent.tags, tags);
      // Tags that are already set aren't set again, so a tag someone took out stays out.
      const stay = complete ? [] : own.filter((t) => !tags.some((q) => q.toLowerCase() === t.toLowerCase()));
      const now = [...tags, ...stay];
      // Taken off its map in a year: that is when the note ends (0.34).
      const wasEnd = hadEnd && ids.has(hadEnd.m) ? Number(hadEnd.t.slice(4)) : undefined;
      const end = ends.get(key);
      const nowEnd = end?.year ?? (complete ? undefined : wasEnd);
      if (!same(own, now) || again || wasEnd !== nowEnd) {
        const content = await this.deps.readFile(note).catch(() => null);
        if (content === null) continue;
        const tagged = retag(content, own, now);
        const text = reend(tagged ?? content, again && nowEnd !== undefined ? undefined : wasEnd, nowEnd) ?? tagged;
        if (text !== null) {
          changes.push({ path: note, content: text });
          const tries = again ? recent.tries + 1 : 1;
          if (tries < 6) this.recent.set(key, { tags: now, tries });
          else this.recent.delete(key);
        } else if (again) this.recent.delete(key);
      }
      if (lost || !same(own, now) || wasEnd !== nowEnd || (hadEnd && !ids.has(hadEnd.m))) touched = true;
      const kept: Owned[] = now.map((t) => ({ t, m: idOf.get(want.get(key)?.from[tags.indexOf(t)] ?? '') ?? before.find((o) => o.t === t)?.m ?? '' }));
      if (nowEnd !== undefined) kept.push({ t: `end/${nowEnd}`, m: (end && idOf.get(end.from)) ?? hadEnd?.m ?? '' });
      if (kept.length) next[key] = kept;
    }
    for (let i = 0; i < changes.length; i += 200) await this.deps.writeNotes(changes.slice(i, i + 200));
    if (touched && this.deps.vaultPath() === root) await writeIndex(file, next);
    if (this.recent.size && !this.timer) this.schedule(RECHECK);
    return changes.length;
  }
}

async function readIndex(file: string): Promise<Index> {
  try {
    const d = JSON.parse(await fs.readFile(file, 'utf-8')) as { notes?: Record<string, unknown> };
    const out: Index = {};
    for (const [k, v] of Object.entries(d.notes ?? {})) {
      if (!Array.isArray(v) || k === '__proto__') continue;
      out[k] = v.filter((o): o is Owned => Boolean(o) && typeof (o as Owned).t === 'string' && (/^location\/./i.test((o as Owned).t) || END.test((o as Owned).t)) && typeof (o as Owned).m === 'string');
    }
    return out;
  } catch {
    return {};
  }
}
async function writeIndex(file: string, notes: Index): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify({ version: 1, notes }), 'utf-8');
  await fs.rename(tmp, file);
}
