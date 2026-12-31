/** The map file (`.osmap`, 0.30): reading it safely, packing the ground, joining copies, undo. Pure. */
import { deflateSync, inflateSync } from 'fflate';
import { rng, type Pt } from './mapMath';
import {
  BORDER_COLORS, MAP_LISTS, MAP_PAPERS, MAP_STYLES, STAMP_TINTS, ROAD_KINDS, type MapBorder, type MapDoc, type MapInk, type MapListName, type MapLists, type MapPin, type MapPlace, type MapRiver, type MapRoad,
  type MapSettings, type MapStamp, type MapText, type MapTile, type RoadKind, type Timed, type TileVersion,
} from './mapTypes';
import { isOwnStamp } from './stamps';
import { resolveFont } from '../fonts';
import { cleanText, evenAngle, TEXT_DEFAULT } from './mapText';
import { CHANNELS, GROUND_W, World } from './world';

/** Cells along one side of a ground tile. */
export const TILE_CELLS = 60;
const MAX_STAMPS = 60_000;
const MAX_ITEMS = 5_000;
const MAX_POINTS = 6_000;
const MAX_RINGS = 60;
const MAX_GONE = 2_000;
const MAX_TILE_TEXT = 80_000;
/** Years are whole numbers from 0, as in the chronology. */
export const LAST_YEAR = 9_999_999;
const MAX_CHANGES = 400;
/** Land is kept in thousandths, height a little coarser. */
const FINE = 1000;
const FINE_HEIGHT = 400;

type Obj = Record<string, unknown>;
type AnyItem = MapLists[MapListName][number];
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback: number, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);
const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
const idOf = (v: unknown) => (typeof v === 'string' && v && v.length <= 80 && !['__proto__', 'constructor', 'prototype'].includes(v) ? v : null);
const modOf = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? num(v, 0, 0, Number.MAX_SAFE_INTEGER) : undefined);
const r1 = (v: number) => Math.round(v * 10) / 10;
/** One line of plain text. */
export const cleanName = (v: unknown, max = 80): string =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';

let counter = 0;
export const newMapId = (): string => `${Date.now().toString(36)}${(counter++ % 1296).toString(36)}${Math.floor(Math.random() * 1.6e9).toString(36)}`;

export const defaultSettings = (): MapSettings => ({ sym: 1, km: 0.125, grow: true, water: true, smooth: false });

export function emptyMap(w: number, h: number, seed: number, id = newMapId()): MapDoc {
  return { id, w, h, seed, settings: defaultSettings(), ground: {}, stamps: [], roads: [], rivers: [], places: [], borders: [], ink: [], notes: [], texts: [], gone: {} };
}

// ---- Reading and writing ----

function readPoints(v: unknown, stride: number, w: number, h: number): number[][] {
  const flat = list(v, MAX_POINTS * stride);
  const out: number[][] = [];
  for (let i = 0; i + stride <= flat.length; i += stride) {
    const p = flat.slice(i, i + stride);
    if (!p.every((q) => typeof q === 'number' && Number.isFinite(q))) continue;
    const [x, y, r] = p as number[];
    out.push(stride === 3 ? [num(x, 0, -w, 2 * w), num(y, 0, -h, 2 * h), num(r, 4, 0.5, 400)] : [num(x, 0, -w, 2 * w), num(y, 0, -h, 2 * h)]);
  }
  return out;
}

function unique<T extends { id: string }>(items: (T | null)[]): T[] {
  const seen = new Set<string>();
  return items.filter((i): i is T => i !== null && !seen.has(i.id) && Boolean(seen.add(i.id)));
}
const HEX = /^#[0-9a-f]{6}$/i;
const whole = (v: unknown, min: number, max: number) => Math.round(num(v, 0, min, max) * 10) / 10;
/** A text as it may be stored: fields only when they differ from what is usual. */
export function readText(o: Obj, id: string, w: number, h: number): MapText | null {
  const t = cleanText(o.t);
  if (!t.trim()) return null;
  const out: MapText = {
    id, t, x: num(o.x, 0, -w, 2 * w), y: num(o.y, 0, -h, 2 * h), z: num(o.z, 60, 2, 4000),
    f: resolveFont(o.f)?.id ?? TEXT_DEFAULT.f, c: typeof o.c === 'string' && HEX.test(o.c) ? o.c.toLowerCase() : TEXT_DEFAULT.c,
  };
  const a = evenAngle(num(o.a, 0, -3600, 3600));
  if (a) out.a = a;
  const b = whole(o.b, -340, 340);
  if (b) out.b = b;
  const g = whole(o.g, -10, 200);
  if (g) out.g = g;
  const alpha = Math.round(num(o.o, 1, 0.05, 1) * 100) / 100;
  if (alpha < 1) out.o = alpha;
  if (typeof o.h === 'string' && HEX.test(o.h)) out.h = o.h.toLowerCase();
  if (o.w === true) out.w = true;
  if (o.i === true) out.i = true;
  return out;
}
/** Optional fields only when they are set, so equal items look equal. */
const withMod = <T extends { id: string }>(item: T, mod: unknown): T => {
  const m = modOf(mod);
  return m === undefined ? item : { ...item, mod: m };
};

const yearOf = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= LAST_YEAR ? v : undefined);
/** From when until when an item is there. */
function withSpan<T extends { id: string }>(item: T, s: unknown, e: unknown): T & Timed {
  const from = yearOf(s);
  const to = yearOf(e);
  const out: T & Timed = { ...item };
  if (from !== undefined) out.s = from;
  if (to !== undefined && (from === undefined || to > from)) out.e = to;
  return out;
}
/** What changed over the years. Each change is read as if it were the item, so it can hold nothing an item can't. */
function withChanges<T extends { id: string }>(item: T & Timed, o: Obj, read: (o: Obj, id: string) => T | null): T & Timed {
  const ch: NonNullable<Timed['ch']> = [];
  const years = new Set<number>();
  for (const c of list(o.ch, MAX_CHANGES)) {
    const y = isObj(c) ? yearOf(c.y) : undefined;
    if (y === undefined || years.has(y)) continue;
    const full: Obj = { ...o };
    for (const [k, v] of Object.entries(c as Obj)) v === null ? delete full[k] : (full[k] = v);
    const got = read(full, item.id) as Obj | null;
    if (!got) continue;
    const out: { y: number; [field: string]: unknown } = { y };
    for (const k of Object.keys(c as Obj)) if (!['y', 'id', 'mod', 's', 'e', 'ch', '__proto__'].includes(k)) out[k] = got[k] ?? null;
    if (Object.keys(out).length > 1) (years.add(y), ch.push(out));
  }
  return ch.length ? { ...item, ch: ch.sort((a, b) => a.y - b.y) } : item;
}

/** Read a map. Returns null when the text isn't a map at all, so a damaged file isn't replaced. */
export function parseMap(raw: string): MapDoc | null {
  let d: unknown;
  try {
    d = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(d) || d.osmap !== 1) return null;
  const w = Math.round(num(d.w, 3840, 960, 7680));
  const h = Math.round(num(d.h, 2160, w / 4, Math.min(7680, w * 1.5)));
  const at = (v: Obj, k: 'x' | 'y') => num(v[k], 0, -w, 2 * w);
  const s = isObj(d.settings) ? d.settings : {};
  const settings: MapSettings = {
    sym: num(s.sym, 1, 0.25, 8), km: num(s.km, 0.125, 0.000001, 1000), grow: s.grow !== false, water: s.water !== false, smooth: s.smooth === true,
  };
  const style = MAP_STYLES.find((p) => p.id === s.style)?.id;
  if (style && style !== 'ink') settings.style = style;
  const paper = MAP_PAPERS.find((p) => p.id === s.paper)?.id;
  if (paper && paper !== 'old') settings.paper = paper;
  const coast = Math.round(num(s.coast, 0, 0, 100));
  if (coast) settings.coast = coast;
  if (typeof s.about === 'string' && s.about && s.about.length < 1000) settings.about = s.about;
  if (s.gallery === true) settings.gallery = true;
  if (modOf(s.mod) !== undefined) settings.mod = modOf(s.mod);
  const objects = <T extends { id: string }>(name: string, read: (o: Obj, id: string) => T | null): T[] =>
    unique(list(d[name], MAX_ITEMS).map((o) => { const id = isObj(o) ? idOf(o.id) : null; const v = id ? read(o as Obj, id) : null; return v && withChanges(withSpan(withMod(v, (o as Obj).mod), (o as Obj).s, (o as Obj).e), o as Obj, read); }));

  const doc: MapDoc = {
    id: idOf(d.id) ?? '', w, h, seed: Math.round(num(d.seed, 1, 0, 2 ** 31)), settings, ground: {}, gone: {},
    stamps: unique(
      list(d.stamps, MAX_STAMPS).map((v): MapStamp | null => {
        if (!Array.isArray(v)) return null;
        const id = idOf(v[0]);
        const n = typeof v[1] === 'string' && isOwnStamp(v[1]) ? v[1].slice(0, 500) : cleanName(v[1], 60);
        if (!id || !n) return null;
        const o: MapStamp = { id, n, x: num(v[2], 0, -w, 2 * w), y: num(v[3], 0, -h, 2 * h), z: num(v[4], 38, 2, 2000), v: Math.round(num(v[5], 0, 0, 99)) };
        if (v[6] === 1) o.big = true;
        const how = isObj(v[10]) ? v[10] : {};
        if (how.f === 1) o.f = true;
        if (STAMP_TINTS.some((t) => t.id === how.c)) o.c = how.c as number;
        const turn = evenAngle(num(how.a, 0, -3600, 3600));
        if (turn) o.a = turn;
        return withSpan(withMod(o, v[7]), v[8], v[9]);
      })
    ),
    roads: objects('roads', (o, id): MapRoad | null => {
      const k = ROAD_KINDS.includes(o.k as RoadKind) ? (o.k as RoadKind) : 'road';
      const p = readPoints(o.p, 2, w, h);
      return p.length < 2 ? null : o.bare === true ? { id, k, p, bare: true } : { id, k, p };
    }),
    rivers: objects('rivers', (o, id): MapRiver | null => {
      const p = readPoints(o.p, 3, w, h);
      return p.length < 2 ? null : { id, k: o.k === 'spring' || o.k === 'drawn' ? o.k : 'auto', p };
    }),
    places: objects('places', (o, id): MapPlace => {
      const p: MapPlace = { id, name: cleanName(o.name) || 'Unnamed', x: at(o, 'x'), y: at(o, 'y'), r: Math.round(num(o.r, 2, 1, 3)) };
      if (Array.isArray(o.at) && o.at.length === 2) p.at = [num(o.at[0], p.x, -w, 2 * w), num(o.at[1], p.y, -h, 2 * h)];
      if (typeof o.map === 'string' && o.map && o.map.length < 1000) p.map = o.map;
      return p;
    }),
    borders: objects('borders', (o, id): MapBorder | null => {
      const p = readPoints(o.p, 2, w, h);
      if (p.length < 3) return null;
      const more = list(o.more, MAX_RINGS).map((r) => readPoints(r, 2, w, h)).filter((r) => r.length > 2);
      const at = Array.isArray(o.at) && o.at.length === 2 && o.at.every((v) => typeof v === 'number' && Number.isFinite(v)) ? ([num(o.at[0], 0, -w, 2 * w), num(o.at[1], 0, -h, 2 * h)] as Pt) : null;
      const col = typeof o.col === 'string' && /^#[0-9a-f]{6}$/i.test(o.col) ? o.col.toLowerCase() : '';
      return {
        id, name: cleanName(o.name) || 'Unnamed', p, c: Math.round(num(o.c, 0, 0, BORDER_COLORS.length - 1)), ...(o.coast === true ? { coast: true } : {}),
        ...(more.length ? { more } : {}), ...(col ? { col } : {}), ...(o.plain === true ? { plain: true } : {}), ...(at ? { at } : {}),
      };
    }),
    ink: objects('ink', (o, id): MapInk | null => {
      const p = readPoints(o.p, 2, w, h);
      return p.length < 2 ? null : { id, w: num(o.w, 4, 0.3, 400), p };
    }),
    notes: objects('notes', (o, id): MapPin | null => {
      if (typeof o.file !== 'string' || !o.file || o.file.length >= 1000) return null;
      const place = idOf(o.place);
      return { id, file: o.file, x: at(o, 'x'), y: at(o, 'y'), ...(place ? { place } : {}) };
    }),
    texts: [],
  };
  doc.texts = objects('texts', (o, id) => readText(o, id, w, h));
  if (isObj(d.ground))
    for (const [k, v] of Object.entries(d.ground)) {
      if (!/^\d{1,2},\d{1,2}$/.test(k) || !isObj(v)) continue;
      const t: MapTile = {};
      if (typeof v.l === 'string' && v.l.length < MAX_TILE_TEXT) t.l = v.l;
      if (typeof v.p === 'string' && v.p.length < MAX_TILE_TEXT) t.p = v.p;
      if (typeof v.e === 'string' && v.e.length < MAX_TILE_TEXT) t.e = v.e;
      const m = modOf(v.mod);
      if (m !== undefined) t.mod = m;
      const later: TileVersion[] = [];
      for (const q of list(v.t, MAX_CHANGES)) {
        const y = isObj(q) ? yearOf(q.y) : undefined;
        if (y === undefined || later.some((s) => s.y === y)) continue;
        const s: TileVersion = { y };
        for (const f of ['l', 'p', 'e'] as const) {
          const text = (q as Obj)[f];
          if (typeof text === 'string' && text.length < MAX_TILE_TEXT) s[f] = text;
        }
        later.push(s);
      }
      if (later.length) t.t = later.sort((a, b) => a.y - b.y);
      doc.ground[k] = t;
    }
  if (isObj(d.gone)) for (const [id, t] of Object.entries(d.gone)) if (idOf(id) && typeof t === 'number' && Number.isFinite(t)) doc.gone[id] = t;
  return doc;
}

/** A stamp is a short list; its years only when it has some. */
const stampRow = (s: MapStamp): unknown[] => {
  const row: unknown[] = [s.id, s.n, r1(s.x), r1(s.y), r1(s.z), s.v, s.big ? 1 : 0];
  if (s.f || s.c || s.a) row.push(s.mod ?? null, s.s ?? null, s.e ?? null, { ...(s.f ? { f: 1 } : {}), ...(s.c ? { c: s.c } : {}), ...(s.a ? { a: s.a } : {}) });
  else if (s.s !== undefined || s.e !== undefined) row.push(s.mod ?? null, s.s ?? null, ...(s.e === undefined ? [] : [s.e]));
  else if (s.mod !== undefined) row.push(s.mod);
  return row;
};
const flat = (p: number[][]) => p.flatMap((q) => q.map(r1));

/** One item per line, so that small edits stay small changes in the file. */
export function serializeMap(doc: MapDoc): string {
  const rows = (name: string, items: unknown[]) => `"${name}":[${items.length ? `\n${items.map((i) => JSON.stringify(i)).join(',\n')}\n` : ''}]`;
  const lines = (item: object) => {
    const o = item as { p?: unknown; more?: unknown; at?: unknown };
    return {
    ...(Array.isArray(o.p) ? { p: flat(o.p as number[][]) } : {}),
    ...(Array.isArray(o.more) ? { more: (o.more as number[][][]).map(flat) } : {}),
    ...(Array.isArray(o.at) ? { at: (o.at as number[]).map(r1) } : {}),
    };
  };
  const later = <T extends Timed>(o: T): T => (o.ch ? { ...o, ch: o.ch.map((c) => ({ ...c, ...lines(c) })) } : o);
  const points = (o: { p: number[][] } & Timed) => ({ ...later(o), ...lines(o) });
  const gone = Object.entries(doc.gone).sort((a, b) => b[1] - a[1]).slice(0, MAX_GONE);
  const tiles = Object.entries(doc.ground).sort(([a], [b]) => (a < b ? -1 : 1));
  return `{\n${[
    `"osmap":1,"id":${JSON.stringify(doc.id)},"w":${doc.w},"h":${doc.h},"seed":${doc.seed}`,
    `"settings":${JSON.stringify(doc.settings)}`,
    rows('places', doc.places.map((p) => ({ ...p, x: r1(p.x), y: r1(p.y), ...(p.at ? { at: p.at.map(r1) } : {}) }))),
    rows('notes', doc.notes.map((n) => ({ ...n, x: r1(n.x), y: r1(n.y) }))),
    ...(doc.texts.length ? [rows('texts', doc.texts.map((t) => ({ ...t, x: r1(t.x), y: r1(t.y), z: r1(t.z) })))] : []),
    rows('borders', doc.borders.map(points)),
    rows('rivers', doc.rivers.map(points)),
    rows('roads', doc.roads.map(points)),
    rows('ink', doc.ink.map(points)),
    rows('stamps', doc.stamps.map(stampRow)),
    `"ground":{${tiles.length ? `\n${tiles.map(([k, t]) => `${JSON.stringify(k)}:${JSON.stringify(t)}`).join(',\n')}\n` : ''}}`,
    `"gone":${JSON.stringify(Object.fromEntries(gone))}`,
  ].join(',\n')}\n}\n`;
}

// ---- The ground ----

export interface RawTile {
  land: Float32Array;
  height: Float32Array;
  paint: Uint8Array;
}
interface Area {
  x0: number;
  y0: number;
  w: number;
  h: number;
}
const areaOf = (world: World, key: string): Area | null => {
  const [tx, ty] = key.split(',').map(Number);
  const x0 = tx * TILE_CELLS;
  const y0 = ty * TILE_CELLS;
  const w = Math.min(TILE_CELLS, world.gw - x0);
  const h = Math.min(TILE_CELLS, world.gh - y0);
  return w > 0 && h > 0 ? { x0, y0, w, h } : null;
};
export function tileKeys(world: World): string[] {
  const out: string[] = [];
  for (let y = 0; y * TILE_CELLS < world.gh; y++) for (let x = 0; x * TILE_CELLS < world.gw; x++) out.push(`${x},${y}`);
  return out;
}

export type Ground = Pick<World, 'base' | 'paint' | 'elev'>;
export const copyGround = (w: World): Ground => ({ base: w.base.slice(), paint: w.paint.slice(), elev: w.elev.slice() });

export function readTile(world: World, key: string, from: Ground = world): RawTile {
  const a = areaOf(world, key)!;
  const t: RawTile = { land: new Float32Array(a.w * a.h), height: new Float32Array(a.w * a.h), paint: new Uint8Array(a.w * a.h * CHANNELS) };
  for (let y = 0; y < a.h; y++) {
    const i = (a.y0 + y) * world.gw + a.x0;
    t.land.set(from.base.subarray(i, i + a.w), y * a.w);
    t.height.set(from.elev.subarray(i, i + a.w), y * a.w);
    t.paint.set(from.paint.subarray(i * CHANNELS, (i + a.w) * CHANNELS), y * a.w * CHANNELS);
  }
  return t;
}
export function writeTile(world: World, key: string, t: RawTile | null): void {
  const a = areaOf(world, key);
  if (!a) return;
  for (let y = 0; y < a.h; y++) {
    const i = (a.y0 + y) * world.gw + a.x0;
    if (t) {
      world.base.set(t.land.subarray(y * a.w, (y + 1) * a.w), i);
      world.elev.set(t.height.subarray(y * a.w, (y + 1) * a.w), i);
      world.paint.set(t.paint.subarray(y * a.w * CHANNELS, (y + 1) * a.w * CHANNELS), i * CHANNELS);
    } else {
      world.base.fill(0, i, i + a.w);
      world.elev.fill(0, i, i + a.w);
      world.paint.fill(0, i * CHANNELS, (i + a.w) * CHANNELS);
    }
  }
}
/** The tiles whose cells differ from an earlier copy of the ground. */
export function changedTiles(world: World, old: Ground): string[] {
  const words = (g: Ground) => [g.base, g.elev, g.paint].map((v) => new Uint32Array(v.buffer, v.byteOffset, v.byteLength / 4));
  const now = words(world);
  const was = words(old);
  const per = CHANNELS / 4;
  return tileKeys(world).filter((key) => {
    const a = areaOf(world, key)!;
    for (let y = 0; y < a.h; y++) {
      const i = (a.y0 + y) * world.gw + a.x0;
      for (let k = i; k < i + a.w; k++) if (now[0][k] !== was[0][k] || now[1][k] !== was[1][k]) return true;
      for (let k = i * per; k < (i + a.w) * per; k++) if (now[2][k] !== was[2][k]) return true;
    }
    return false;
  });
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_AT = new Uint8Array(128).fill(255);
for (let i = 0; i < 64; i++) B64_AT[B64.charCodeAt(i)] = i;
function toBase64(b: Uint8Array): string {
  const out: string[] = [];
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out.push(B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : '') + (i + 2 < b.length ? B64[n & 63] : ''));
  }
  return out.join('');
}
function fromBase64(s: string): Uint8Array | null {
  const out = new Uint8Array(Math.floor((s.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < s.length; i += 4) {
    let n = 0;
    let got = 0;
    for (let k = 0; k < 4; k++) {
      const c = i + k < s.length ? s.charCodeAt(i + k) : -1;
      const v = c >= 0 && c < 128 ? B64_AT[c] : c < 0 ? 0 : 255;
      if (v === 255) return null;
      if (c >= 0) got++;
      n = (n << 6) | v;
    }
    if (got > 1) out[o++] = n >> 16;
    if (got > 2) out[o++] = (n >> 8) & 255;
    if (got > 3) out[o++] = n & 255;
  }
  return out.subarray(0, o);
}

/** Each value as the difference from what its neighbours suggest: small numbers that pack well. */
function packField(v: Float32Array, width: number, fine: number): string | undefined {
  const n = v.length;
  const q = new Int32Array(n);
  let any = false;
  for (let i = 0; i < n; i++) if ((q[i] = Math.round(Math.min(30, Math.max(0, v[i])) * fine))) any = true;
  if (!any) return undefined;
  const b = new Uint8Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = i % width;
    const left = x ? q[i - 1] : 0;
    const up = i >= width ? q[i - width] : 0;
    const d = q[i] - (x && i >= width ? left + up - q[i - width - 1] : left || up);
    const z = ((d << 1) ^ (d >> 31)) & 0xffff;
    b[i] = z & 255;
    b[n + i] = z >> 8;
  }
  return toBase64(deflateSync(b, { level: 6 }));
}
/** The room is fixed, so a damaged or hostile file can't unpack into more. */
function unpackBytes(s: string | undefined, size: number): Uint8Array | null {
  const b = s ? fromBase64(s) : null;
  if (!b) return null;
  try {
    const got = inflateSync(b, { out: new Uint8Array(size) });
    return got.length === size ? got : null;
  } catch {
    return null;
  }
}
function unpackField(s: string | undefined, cells: number, width: number, fine: number): Float32Array {
  const out = new Float32Array(cells);
  const l = unpackBytes(s, cells * 2);
  if (!l) return out;
  const q = new Int32Array(cells);
  for (let i = 0; i < cells; i++) {
    const z = l[i] | (l[cells + i] << 8);
    const d = (z >>> 1) ^ -(z & 1);
    const x = i % width;
    const left = x ? q[i - 1] : 0;
    const up = i >= width ? q[i - width] : 0;
    q[i] = Math.min(30 * fine, Math.max(0, (x && i >= width ? left + up - q[i - width - 1] : left || up) + d));
    out[i] = q[i] / fine;
  }
  return out;
}

export function packTile(t: RawTile, width: number): MapTile {
  const n = t.land.length;
  const out: MapTile = {};
  const l = packField(t.land, width, FINE);
  if (l) out.l = l;
  const e = packField(t.height, width, FINE_HEIGHT);
  if (e) out.e = e;
  if (t.paint.some((v) => v)) {
    const b = new Uint8Array(n * CHANNELS);
    for (let c = 0; c < CHANNELS; c++) for (let i = 0; i < n; i++) b[c * n + i] = t.paint[i * CHANNELS + c];
    out.p = toBase64(deflateSync(b, { level: 6 }));
  }
  return out;
}

export function unpackTile(tile: MapTile, cells: number, width: number): RawTile {
  const t: RawTile = { land: unpackField(tile.l, cells, width, FINE), height: unpackField(tile.e, cells, width, FINE_HEIGHT), paint: new Uint8Array(cells * CHANNELS) };
  const p = unpackBytes(tile.p, cells * CHANNELS);
  if (p) for (let c = 0; c < CHANNELS; c++) for (let i = 0; i < cells; i++) t.paint[i * CHANNELS + c] = p[c * cells + i];
  return t;
}
/** The same ground, whatever else is known about it. */
export const sameContent = (a: MapTile | undefined, b: MapTile | undefined): boolean => a?.l === b?.l && a?.p === b?.p && a?.e === b?.e;
/** The same ground in every year. */
export const sameTile = (a: MapTile | undefined, b: MapTile | undefined): boolean =>
  sameContent(a, b) && (a?.t === b?.t || ((a?.t?.length ?? 0) === (b?.t?.length ?? 0) && (a?.t ?? []).every((v, i) => v.y === b!.t![i].y && sameContent(v, b!.t![i]))));

/** Put tiles of a file into the world. */
export function loadGround(world: World, ground: Record<string, MapTile>, keys = Object.keys(ground)): void {
  for (const k of keys) {
    const a = areaOf(world, k);
    if (!a) continue;
    const t = ground[k];
    writeTile(world, k, t && (t.l || t.p || t.e) ? unpackTile(t, a.w * a.h, a.w) : null);
  }
}
export function savedTile(world: World, key: string): MapTile {
  return packTile(readTile(world, key), areaOf(world, key)!.w);
}

export function takeLists(world: World, doc: MapDoc): void {
  for (const k of MAP_LISTS) (world[k] as AnyItem[]) = doc[k] as AnyItem[];
  world.settings = doc.settings;
}
export function worldOf(doc: MapDoc): World {
  const world = new World(doc.w, doc.h, doc.seed);
  takeLists(world, doc);
  loadGround(world, doc.ground);
  world.shape();
  world.settle();
  return world;
}

// ---- Joining copies ----

/** A time later than anything in the map, so an edit made now is the newest even if clocks differ. */
export function nextMapStamp(doc: MapDoc, now = Date.now()): number {
  let max = doc.settings.mod ?? 0;
  for (const k of MAP_LISTS) for (const i of doc[k]) if (i.mod !== undefined && i.mod > max) max = i.mod;
  for (const t of Object.values(doc.ground)) max = Math.max(max, t.mod ?? 0);
  for (const t of Object.values(doc.gone)) max = Math.max(max, t);
  return Math.max(now, max + 1);
}

/** Mark what changed between two states (compared by reference). */
export function commitMap(before: MapDoc, after: MapDoc, now = Date.now()): MapDoc {
  const at = nextMapStamp(before, now);
  const gone = { ...before.gone };
  const out = { ...after, gone };
  for (const k of MAP_LISTS) {
    if (after[k] === before[k]) continue;
    const old = new Map<string, AnyItem>(before[k].map((i) => [i.id, i]));
    (out[k] as AnyItem[]) = (after[k] as AnyItem[]).map((i) => {
      const same = old.get(i.id) === i;
      old.delete(i.id);
      if (same) return i;
      delete gone[i.id];
      return { ...i, mod: at };
    });
    for (const id of old.keys()) gone[id] = at;
  }
  if (after.settings !== before.settings) out.settings = { ...after.settings, mod: at };
  if (after.ground !== before.ground) {
    out.ground = { ...after.ground };
    for (const [k, t] of Object.entries(after.ground)) if (before.ground[k] !== t) out.ground[k] = { ...t, mod: at };
    // Tiles are never removed, only emptied, so a late copy can't bring them back.
    for (const k of Object.keys(before.ground)) if (!(k in after.ground)) out.ground[k] = { mod: at };
  }
  return out;
}

/** Content without its time, whatever order the fields are in. */
function plain(i: object): string {
  return JSON.stringify(Object.entries(i).filter(([k, v]) => k !== 'mod' && v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)));
}
function newer<T extends { mod?: number }>(a: T, b: T | undefined): T {
  if (!b || a === b) return a;
  const d = (a.mod ?? 0) - (b.mod ?? 0);
  if (d) return d > 0 ? a : b;
  // Same time, different content: everyone must choose the same one.
  return plain(a) >= plain(b) ? a : b;
}

/**
 * Join two copies of a map: per item the newer one, and what either side deleted stays deleted.
 * `known` is what was on disk before, for a file another program may have changed without our records.
 */
export function mergeMaps(mine: MapDoc, theirs: MapDoc, known?: MapDoc | null): MapDoc {
  const gone: Record<string, number> = { ...mine.gone };
  for (const [id, t] of Object.entries(theirs.gone)) gone[id] = Math.max(gone[id] ?? 0, t);
  const at = known ? nextMapStamp(mine) : 0;
  const out: MapDoc = { ...mine, gone, settings: newer(mine.settings, theirs.settings) };
  for (const k of MAP_LISTS) {
    let other = theirs[k] as AnyItem[];
    const here = mine[k] as AnyItem[];
    if (known) {
      const was = new Map<string, AnyItem>((known[k] as AnyItem[]).map((i) => [i.id, i]));
      const has = new Set(other.map((i) => i.id));
      const now = new Map(here.map((i) => [i.id, i]));
      for (const [id, i] of was) {
        const n = now.get(id);
        // Deleted there, unless it was changed here in the meantime.
        if (!has.has(id) && !(id in theirs.gone) && n && plain(n) === plain(i)) gone[id] = Math.max(at, gone[id] ?? 0);
      }
      other = other.map((i) => {
        const old = was.get(i.id);
        return old && (i.mod ?? 0) <= (old.mod ?? 0) && plain(old) !== plain(i) ? { ...i, mod: at } : i;
      });
    }
    const rest = new Map(other.map((i) => [i.id, i]));
    const joined: AnyItem[] = [];
    let same = true;
    for (const m of here) {
      const pick = newer(m, rest.get(m.id));
      if (pick !== m && plain(pick) !== plain(m)) same = false;
      joined.push(plainSame(pick, m) ? m : pick);
      rest.delete(m.id);
    }
    if (rest.size) same = false;
    joined.push(...rest.values());
    const kept = joined.filter((i) => !(gone[i.id] >= (i.mod ?? 0)));
    (out[k] as AnyItem[]) = same && kept.length === here.length ? here : kept;
  }
  const ground: Record<string, MapTile> = { ...mine.ground };
  for (const [k, t] of Object.entries(theirs.ground)) {
    const m = ground[k];
    let other = t;
    const old = known?.ground[k];
    if (old && (t.mod ?? 0) <= (old.mod ?? 0) && !sameTile(t, old)) other = { ...t, mod: at };
    ground[k] = m ? newer(m, other) : other;
  }
  out.ground = ground;
  return out;
}
const plainSame = (a: AnyItem, b: AnyItem) => a === b || (a.mod === b.mod && plain(a) === plain(b));

export function sameMap(a: MapDoc, b: MapDoc): boolean {
  for (const k of MAP_LISTS) {
    if (a[k] === b[k]) continue;
    if (a[k].length !== b[k].length) return false;
    const all = new Map<string, AnyItem>((b[k] as AnyItem[]).map((i) => [i.id, i]));
    if (!(a[k] as AnyItem[]).every((i) => { const o = all.get(i.id); return o !== undefined && plainSame(i, o); })) return false;
  }
  if (plain(a.settings) !== plain(b.settings)) return false;
  const keys = new Set([...Object.keys(a.ground), ...Object.keys(b.ground)]);
  for (const k of keys) if (!sameTile(a.ground[k], b.ground[k])) return false;
  return true;
}

// ---- Undo ----

/** What an edit replaced, so undoing it leaves everyone else's later changes alone. */
export interface MapPatch {
  lists: Partial<Record<MapListName, Map<string, AnyItem | null>>>;
  settings?: MapSettings;
  tiles: Map<string, RawTile>;
}

export function patchLists(before: MapDoc, after: MapDoc): MapPatch {
  const patch: MapPatch = { lists: {}, tiles: new Map() };
  for (const k of MAP_LISTS) {
    if (before[k] === after[k]) continue;
    const m = new Map<string, AnyItem | null>();
    const old = new Map<string, AnyItem>((before[k] as AnyItem[]).map((i) => [i.id, i]));
    for (const i of after[k] as AnyItem[]) {
      const o = old.get(i.id);
      if (o !== i) m.set(i.id, o ?? null);
      old.delete(i.id);
    }
    for (const [id, i] of old) m.set(id, i);
    if (m.size) patch.lists[k] = m;
  }
  if (before.settings !== after.settings) patch.settings = before.settings;
  return patch;
}
export const patchIsEmpty = (p: MapPatch): boolean => !p.settings && !p.tiles.size && Object.keys(p.lists).length === 0;

/** The lists of a map with a patch put back (the ground is done by the caller). */
export function applyLists(doc: MapDoc, patch: MapPatch): MapDoc {
  const out = { ...doc };
  for (const k of MAP_LISTS) {
    const m = patch.lists[k];
    if (!m) continue;
    const left = new Map(m);
    const items: AnyItem[] = [];
    for (const i of doc[k] as AnyItem[]) {
      if (!left.has(i.id)) items.push(i);
      else {
        const was = left.get(i.id);
        left.delete(i.id);
        if (was) items.push({ ...was });
      }
    }
    for (const was of left.values()) if (was) items.push({ ...was });
    (out[k] as AnyItem[]) = items;
  }
  if (patch.settings) out.settings = { ...patch.settings };
  return out;
}

/** Marbles for a random landscape: a few loose groups. */
export function randomLand(w: number, h: number, seed: number, groups = 5, perGroup = 24): number[][] {
  const r = rng(seed);
  const out: number[][] = [];
  for (let g = 0; g < groups; g++) {
    const cx = w * (0.14 + 0.72 * r());
    const cy = h * (0.18 + 0.64 * r());
    const wide = w * (0.06 + 0.12 * r());
    for (let i = 0; i < perGroup; i++) {
      const a = r() * 6.283;
      const d = wide * Math.sqrt(r()) * 1.4;
      out.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.75, w * (0.007 + 0.021 * r() ** 2.1)]);
    }
  }
  return out.map((m) => [Math.min(w - m[2] * 3, Math.max(m[2] * 3, m[0])), Math.min(h - m[2] * 3, Math.max(m[2] * 3, m[1])), m[2]]);
}
export { GROUND_W };

/** Point notes and linked maps to files that got a new path. Null when nothing changed. */
export function renameInMap(raw: string, moved: ReadonlyMap<string, string>): string | null {
  const doc = parseMap(raw);
  if (!doc) return null;
  const to = (f: string | undefined) => (f === undefined ? undefined : moved.get(f.replace(/\\/g, '/').toLowerCase()));
  const about = to(doc.settings.about);
  /** Also in what changed later. */
  const later = <T extends Timed>(i: T, k: 'file' | 'map'): T => (i.ch?.some((c) => typeof c[k] === 'string' && to(c[k] as string)) ? { ...i, ch: i.ch.map((c) => (typeof c[k] === 'string' ? { ...c, [k]: to(c[k] as string) ?? c[k] } : c)) } : i);
  if (!about && !doc.notes.some((n) => to(n.file)) && !doc.places.some((p) => to(p.map) || later(p, 'map') !== p)) return null;
  const next: MapDoc = {
    ...doc,
    ...(about ? { settings: { ...doc.settings, about } } : {}),
    notes: doc.notes.map((n) => { const file = to(n.file); return file ? { ...later(n, 'file'), file } : later(n, 'file'); }),
    places: doc.places.map((p) => { const map = to(p.map); return map ? { ...later(p, 'map'), map } : later(p, 'map'); }),
  };
  return serializeMap(commitMap(doc, next));
}
