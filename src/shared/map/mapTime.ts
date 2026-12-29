/**
 * Maps over time (0.34). A map file keeps, for every item, from which year it is there (`s`), from
 * which year it is gone (`e`) and what changed in between (`ch`); ground keeps versions of its tiles
 * (`t`). `viewAt` makes the map of one year out of it: an ordinary map without any time, which the
 * tools work on. `recordMap` writes what was done there back, as something that counts from that year.
 * Years are whole. Without a year you see the map as it is in the end, and changes count for all time.
 * Pure.
 */
import { CHANNELS, GROUND_W } from './world';
import { MAP_LISTS, type MapDoc, type MapListName, type MapLists, type MapPin, type MapTile, type TileVersion, type Timed } from './mapTypes';
import type { MapFacts } from './locations';
import { packTile, sameContent, TILE_CELLS, unpackTile } from './mapDoc';

export type Year = number | null;
/** Whether a note exists in a year, as far as its own dates say. */
export type Alive = (file: string, year: number) => boolean;
type Item = MapLists[MapListName][number] & Timed;
type Fields = Record<string, unknown>;

const TIME = new Set(['id', 'mod', 's', 'e', 'ch']);
const fieldsOf = (i: object): string[] => Object.keys(i).filter((k) => !TIME.has(k));
const equal = (a: unknown, b: unknown): boolean => a === b || ((a ?? null) === null && (b ?? null) === null) || (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null && JSON.stringify(a) === JSON.stringify(b));

// ---- Seeing ----

const there = (i: Timed, year: Year): boolean => (year === null ? i.e === undefined : (i.s === undefined || i.s <= year) && (i.e === undefined || i.e > year));

/** The same object for the whole time between two changes, so that nothing is drawn again without need. */
const shown = new WeakMap<object, Map<number, Item>>();
function itemAt(i: Item, year: Year): Item {
  if (!i.ch?.length) return i;
  const n = year === null ? i.ch.length : i.ch.filter((c) => c.y <= year).length;
  if (!n) return i;
  let all = shown.get(i);
  if (!all) shown.set(i, (all = new Map()));
  let out = all.get(n);
  if (!out) {
    const next: Fields = { ...i };
    for (const { y: _y, ...change } of i.ch.slice(0, n)) for (const [k, v] of Object.entries(change)) v === null ? delete next[k] : (next[k] = v);
    all.set(n, (out = next as unknown as Item));
  }
  return out;
}
const tileAt = (t: MapTile, year: Year): MapTile => {
  if (!t.t?.length) return t;
  let out: MapTile = t;
  for (const v of t.t) if (year === null || v.y <= year) out = v;
  return out;
};

export const isTimed = (doc: MapDoc): boolean =>
  MAP_LISTS.some((k) => (doc[k] as Item[]).some((i) => i.s !== undefined || i.e !== undefined || i.ch !== undefined)) || Object.values(doc.ground).some((t) => t.t !== undefined);

/** The map in a year. Lists that are the same as in `was` stay the same objects. */
export function viewAt(doc: MapDoc, year: Year, alive?: Alive, was?: MapDoc): MapDoc {
  const out: MapDoc = { ...doc };
  for (const k of MAP_LISTS) {
    const all = doc[k] as Item[];
    const dated = k === 'notes' && year !== null && alive;
    let same = true;
    const list: Item[] = [];
    for (const i of all) {
      if (!there(i, year) || (dated && !alive((i as unknown as MapPin).file, year))) {
        same = false;
        continue;
      }
      const v = itemAt(i, year);
      if (v !== i) same = false;
      list.push(v);
    }
    const old = was?.[k] as Item[] | undefined;
    (out[k] as Item[]) = same ? all : old && old.length === list.length && old.every((i, n) => i === list[n]) ? old : list;
  }
  if (Object.values(doc.ground).some((t) => t.t)) {
    const ground: Record<string, MapTile> = {};
    for (const [k, t] of Object.entries(doc.ground)) ground[k] = tileAt(t, year);
    const old = was?.ground;
    const keys = Object.keys(ground);
    out.ground = old && Object.keys(old).length === keys.length && keys.every((k) => old[k] === ground[k]) ? old : ground;
  }
  return out;
}

/** Years in which something on the map changes, in order. */
export function changeYears(doc: MapDoc): number[] {
  const out = new Set<number>();
  for (const k of MAP_LISTS)
    for (const i of doc[k] as Item[]) {
      if (i.s !== undefined) out.add(i.s);
      if (i.e !== undefined) out.add(i.e);
      for (const c of i.ch ?? []) out.add(c.y);
    }
  for (const t of Object.values(doc.ground)) for (const v of t.t ?? []) out.add(v.y);
  return [...out].sort((a, b) => a - b);
}

// ---- Recording ----

/** Without entries that change nothing. */
function tidy(i: Item): Item {
  if (!i.ch) return i;
  const now: Fields = { ...i };
  const ch: NonNullable<Timed['ch']> = [];
  for (const c of [...i.ch].sort((a, b) => a.y - b.y)) {
    const kept: Fields & { y: number } = { y: c.y };
    for (const [k, v] of Object.entries(c)) {
      if (k === 'y' || equal(now[k], v)) continue;
      kept[k] = v;
      now[k] = v;
    }
    if (Object.keys(kept).length > 1) ch.push(kept);
  }
  const { ch: _ch, ...rest } = i;
  return ch.length ? ({ ...rest, ch } as Item) : (rest as Item);
}

function changeItem(full: Item, was: Item, now: Item, year: Year): Item {
  const keys = [...new Set([...fieldsOf(was), ...fieldsOf(now)])].filter((k) => !equal((was as unknown as Fields)[k], (now as unknown as Fields)[k]));
  if (!keys.length) return full;
  const out: Fields = { ...full };
  const to = (k: string) => (now as unknown as Fields)[k];
  const put = (k: string) => (to(k) === undefined ? delete out[k] : (out[k] = to(k)));
  if (year === null) {
    // For all time: wherever it was what we saw.
    for (const k of keys) {
      const seen = (was as unknown as Fields)[k];
      if (equal(out[k], seen)) put(k);
      if (full.ch) out.ch = ((out.ch as Array<Fields>) ?? full.ch).map((c) => (k in c && equal(c[k], seen) ? { ...c, [k]: to(k) ?? null } : c));
    }
  } else if (full.s === year) for (const k of keys) put(k);
  else {
    const ch = [...(full.ch ?? [])];
    let at = ch.findIndex((c) => c.y === year);
    if (at < 0) at = ch.push({ y: year }) - 1;
    ch[at] = { ...ch[at], ...Object.fromEntries(keys.map((k) => [k, to(k) ?? null])) };
    out.ch = ch;
  }
  return tidy(out as unknown as Item);
}
function endItem(full: Item, year: number): Item | null {
  if (full.s !== undefined && full.s >= year) return null;
  const ch = full.ch?.filter((c) => c.y < year);
  const { ch: _ch, ...rest } = full;
  return { ...rest, ...(ch?.length ? { ch } : {}), e: year } as Item;
}
function bare(i: Item): Item {
  const { s: _s, e: _e, ch: _ch, ...rest } = i;
  return rest as Item;
}

function recordList(all: Item[], before: Item[], after: Item[], year: Year, pins: boolean): Item[] {
  const old = new Map(before.map((i) => [i.id, i]));
  const now = new Map(after.map((i) => [i.id, i]));
  const out: Item[] = [];
  const known = new Set<string>();
  for (const f of all) {
    known.add(f.id);
    const was = old.get(f.id);
    const is = now.get(f.id);
    if (!was && !is) out.push(f);
    else if (is) out.push(is === was ? f : changeItem(f, was ?? itemAt(f, year), is, year));
    else {
      const left = year === null ? null : endItem(f, year);
      if (left) out.push(left);
    }
  }
  for (const i of after) {
    if (known.has(i.id)) continue;
    let made = year === null ? bare(i) : ({ ...bare(i), s: year } as Item);
    if (pins && year !== null) {
      // The note is on this map already, only not in this year.
      const file = (i as unknown as MapPin).file.toLowerCase();
      const at = out.findIndex((f) => (f as unknown as MapPin).file.toLowerCase() === file && (f.e === undefined || f.e > year));
      if (at >= 0) {
        const other = out[at];
        if (other.s === undefined || other.s <= year) {
          out[at] = changeItem(other, itemAt(other, year), { ...bare(i), id: other.id } as Item, year);
          continue;
        }
        made = { ...made, e: other.s };
      }
    }
    out.push(made);
  }
  return out;
}

const only = ({ l, p, e }: MapTile): MapTile => ({ ...(l ? { l } : {}), ...(p ? { p } : {}), ...(e ? { e } : {}) });
/** What was changed from `was` to `now`, done to another version of the same ground. */
function carry(other: MapTile, was: MapTile, now: MapTile, cells: number, width: number): MapTile {
  if (sameContent(other, was)) return only(now);
  const [o, a, b] = [other, was, now].map((t) => unpackTile(t, cells, width));
  for (const k of ['land', 'height'] as const) for (let i = 0; i < cells; i++) if (o[k][i] === a[k][i]) o[k][i] = b[k][i];
  for (let i = 0; i < cells; i++) {
    let same = true;
    for (let c = i * CHANNELS; c < (i + 1) * CHANNELS; c++) if (o.paint[c] !== a.paint[c]) same = false;
    if (same) o.paint.set(b.paint.subarray(i * CHANNELS, (i + 1) * CHANNELS), i * CHANNELS);
  }
  return packTile(o, width);
}
function recordTile(full: MapTile | undefined, was: MapTile, now: MapTile, year: Year, cells: number, width: number): MapTile {
  const { t: later, mod: _mod, ...base } = full ?? {};
  if (year === null && !later?.length) return only(now);
  const after: TileVersion[] = [];
  let first: MapTile = only(base);
  let put = false;
  if (year === null) first = carry(first, was, now, cells, width);
  for (const v of later ?? []) {
    if (year !== null && v.y < year) after.push(v);
    else {
      if (year !== null && !put) {
        after.push({ y: year, ...only(now) });
        put = true;
      }
      if (v.y !== year) after.push({ y: v.y, ...carry(v, was, now, cells, width) });
    }
  }
  if (year !== null && !put) after.push({ y: year, ...only(now) });
  let last = first;
  const t = after.filter((v) => {
    const same = sameContent(v, last);
    last = v;
    return !same;
  });
  return t.length ? { ...first, t } : first;
}

/** Cells of a tile: how many, and how many beside each other. */
export function tileCells(doc: Pick<MapDoc, 'w' | 'h'>, key: string): [number, number] {
  const [x, y] = key.split(',').map(Number);
  const high = Math.round((GROUND_W * doc.h) / doc.w);
  const w = Math.min(TILE_CELLS, GROUND_W - x * TILE_CELLS);
  return [w * Math.min(TILE_CELLS, high - y * TILE_CELLS), w];
}

/** Write what was done to the map of a year (`before` to `after`) into the whole map. */
export function recordMap(all: MapDoc, before: MapDoc, after: MapDoc, year: Year): MapDoc {
  if (before === all) return after;
  const out: MapDoc = { ...all };
  for (const k of MAP_LISTS) if (after[k] !== before[k]) (out[k] as Item[]) = recordList(all[k] as Item[], before[k] as Item[], after[k] as Item[], year, k === 'notes');
  if (after.settings !== before.settings) out.settings = after.settings;
  if (after.ground !== before.ground) {
    out.ground = { ...all.ground };
    for (const [k, t] of Object.entries(after.ground)) {
      const was = before.ground[k] ?? {};
      if (t === was || sameContent(t, was)) continue;
      const [cells, width] = tileCells(all, k);
      out.ground[k] = recordTile(all.ground[k], was, t, year, cells, width);
    }
  }
  return out;
}

/** Set by hand from when until when something is there. */
export function setTimes(doc: MapDoc, list: MapListName, id: string, times: { s?: number; e?: number }): MapDoc {
  const items = (doc[list] as Item[]).map((i): Item => {
    if (i.id !== id) return i;
    const { s: _s, e: _e, ...rest } = i;
    const s = times.s;
    const e = times.e !== undefined && (s === undefined || times.e > s) ? times.e : undefined;
    // Changes from before it began are how it begins.
    let first = rest as Item;
    if (s !== undefined && i.ch) {
      first = { ...itemAt(i, s), ch: i.ch.filter((c) => c.y > s) } as Item;
      const { s: _a, e: _b, ...clean } = first;
      first = clean as Item;
    }
    if (e !== undefined && first.ch) first = { ...first, ch: first.ch.filter((c) => c.y < e) };
    return tidy({ ...first, ...(s === undefined ? {} : { s }), ...(e === undefined ? {} : { e }) } as Item);
  });
  return { ...doc, [list]: items } as MapDoc;
}

/** For the notes a map has let go: the last year of each, by path in lower case. */
export function endedNotes(doc: MapDoc): Array<{ pin: MapPin; year: number }> {
  const open = new Set(doc.notes.filter((n) => n.e === undefined).map((n) => n.file.toLowerCase()));
  const out = new Map<string, { pin: MapPin; year: number }>();
  for (const n of doc.notes) {
    const key = n.file.toLowerCase();
    if (n.e === undefined || open.has(key) || (out.get(key)?.year ?? -1) >= n.e) continue;
    out.set(key, { pin: itemAt(n, n.e - 1) as unknown as MapPin, year: n.e });
  }
  return [...out.values()];
}

/** What decides the location tags: the map as it is in the end, and for notes it has let go, the map they were last on. */
export function factsOf(path: string, doc: MapDoc): MapFacts {
  const now = viewAt(doc, null);
  const past = endedNotes(doc).map(({ pin, year }) => {
    const then = viewAt(doc, year - 1);
    return { pin, year, places: then.places, borders: then.borders };
  });
  return { path, places: now.places, borders: now.borders, notes: now.notes, ...(past.length ? { past } : {}) };
}
