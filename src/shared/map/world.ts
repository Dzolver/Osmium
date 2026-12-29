/**
 * The ground of a map (0.30): land, paint, climate, rivers and the way roads find. No drawing here,
 * so it also runs in the main process and in tests. The ground is a grid of 960 cells across.
 */
import { blur, chaikin, clamp, distance, Heap, lengthOf, noise, relax, resample, rng, step, type Pt } from './mapMath';
import {
  MAP_LANDS, type MapBorder, type MapInk, type MapLand, type MapPin, type MapPlace, type MapRiver, type MapRoad, type MapSettings, type MapStamp, type MapText, type RoadKind,
} from './mapTypes';

export const GROUND_W = 960;
/** Paint channels per cell: one for each kind of land, and one that says the cell has been painted. */
export const CHANNELS = 16;
const PAINTED = 7;
export const LAND_INDEX = Object.fromEntries(MAP_LANDS.map((n, i) => [n, i < PAINTED ? i : i + 1])) as Record<MapLand, number>;
/** In the painted channel: the height comes from nature, or someone shaped it. */
const NATURAL = 255;
const SHAPED = 128;
export const HIGHEST = 1.6;

export type Growth = 'rock' | 'marsh' | 'desert' | 'pine' | 'wood' | 'snowwood' | 'snow' | 'hills' | 'swamp' | 'jungle' | 'savanna' | 'farmland' | 'ash' | 'moor' | 'tundra' | 'open' | null;
/** How the edge of a brush looks. */
export type BrushShape = 'smooth' | 'rough' | 'jagged' | 'islands';
export type Terrain = 'hills' | 'mountains' | 'plateau' | 'valley' | 'flatten';
export interface Bridge {
  x: number;
  y: number;
  a: number;
  l: number;
  k: RoadKind;
}
export interface Way {
  p: number[][];
  km: number;
  days: number;
  /** Cells of water it had to cross. */
  wet: number;
}

/** Paints that decide what grows, whatever is under them. */
const KINDS = (['swamp', 'jungle', 'ash', 'savanna', 'farmland', 'moor', 'tundra'] as const).map((k) => [k, LAND_INDEX[k]] as const);
type Box = [number, number, number, number];
const WALKED: readonly RoadKind[] = ['highway', 'road', 'street', 'track'];

export class World {
  readonly gw = GROUND_W;
  readonly gh: number;
  readonly cell: number;
  /** Height that was thrown or brushed. */
  base: Float32Array;
  paint: Uint8Array;
  /** Land where above 0. */
  readonly f: Float32Array;
  readonly dist: Float32Array;
  /** Height of the ground: 0 at the coast, about 1 where mountains start. Kept, and only changed where someone works. */
  elev: Float32Array;
  private readonly block: Uint8Array;
  private rough!: Float32Array;
  private wet!: Float32Array;
  private lat!: Float32Array;
  private ridge!: Float32Array;
  private bump!: Float32Array;
  /** Coast distance on a grid half as fine. */
  half!: { w: number; h: number; land: Uint8Array; d: Float32Array };
  /** On the half grid: 0 land, 1 sea, 2 lake. */
  body!: Uint8Array;
  /** On the half grid: cells under a river. */
  private used!: Uint8Array;
  /** On the half grid: where the current edit worked. */
  private worked!: Uint8Array;
  private strokes = 0;
  /** Land everywhere: no coast to rise from, so the height is a mild highland. */
  inland = false;
  private grain: { shape: BrushShape; r: number; a: Float32Array; b: Float32Array } | null = null;
  bridges: Bridge[] = [];

  stamps: MapStamp[] = [];
  roads: MapRoad[] = [];
  rivers: MapRiver[] = [];
  places: MapPlace[] = [];
  texts: MapText[] = [];
  borders: MapBorder[] = [];
  ink: MapInk[] = [];
  notes: MapPin[] = [];
  settings: MapSettings = { sym: 1, km: 0.125, grow: true, water: true, smooth: false };

  constructor(readonly w: number, readonly h: number, readonly seed: number) {
    this.gh = Math.round((GROUND_W * h) / w);
    this.cell = w / GROUND_W;
    const n = this.gw * this.gh;
    this.base = new Float32Array(n);
    this.paint = new Uint8Array(n * CHANNELS);
    this.f = new Float32Array(n).fill(-0.5);
    this.dist = new Float32Array(n);
    this.elev = new Float32Array(n);
    this.block = new Uint8Array(n);
    const half = (this.gw >> 1) * (this.gh >> 1);
    this.used = new Uint8Array(half);
    this.body = new Uint8Array(half);
    this.worked = new Uint8Array(half);
    this.prepare();
  }

  private prepare(): void {
    const { gw, gh, cell, seed: s } = this;
    const px = (v: number) => v / cell;
    const n = gw * gh;
    const a = noise(gw, gh, px(1040), s + 3, 5);
    const b = noise(gw, gh, px(320), s + 4, 4);
    const d = noise(gw, gh, px(90), s + 5, 3);
    this.rough = new Float32Array(n);
    for (let i = 0; i < n; i++) this.rough[i] = 1.5 * (a[i] - 0.5) + 1.5 * (b[i] - 0.5) + 0.7 * (d[i] - 0.5);
    this.wet = noise(gw, gh, px(960), s + 21, 3);
    const l = noise(gw, gh, px(1200), s + 20, 3);
    this.lat = new Float32Array(n);
    for (let y = 0, i = 0; y < gh; y++) for (let x = 0; x < gw; x++, i++) this.lat[i] = y / gh + 0.22 * (l[i] - 0.5);
    const r1 = noise(gw, gh, px(1200), s + 7, 4);
    const r2 = noise(gw, gh, px(680), s + 17, 4);
    const u = noise(gw, gh, px(368), s + 8, 4);
    this.ridge = new Float32Array(n);
    this.bump = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      this.ridge[i] = clamp(Math.max(1 - Math.abs(r1[i] - 0.5) * 9, 0.75 * (1 - Math.abs(r2[i] - 0.5) * 10)));
      this.bump[i] = 0.42 * (u[i] - 0.5);
    }
  }

  get sym(): number {
    return this.settings.sym;
  }

  index(x: number, y: number): number {
    const a = Math.floor(x / this.cell);
    const b = Math.floor(y / this.cell);
    return a < 0 || b < 0 || a >= this.gw || b >= this.gh ? -1 : b * this.gw + a;
  }
  isLand(x: number, y: number): boolean {
    const i = this.index(x, y);
    return i >= 0 && this.f[i] > 0.02;
  }
  get empty(): boolean {
    return !this.f.some((v) => v > 0);
  }

  /** Land height from what was thrown and brushed, with a ragged edge. */
  shape(x0 = 0, y0 = 0, x1 = this.gw, y1 = this.gh): void {
    const { base, rough, f, gw } = this;
    const ragged = this.settings.smooth ? 0.12 : 1;
    x0 = Math.max(0, Math.floor(x0));
    y0 = Math.max(0, Math.floor(y0));
    x1 = Math.min(gw, Math.ceil(x1));
    y1 = Math.min(this.gh, Math.ceil(y1));
    for (let y = y0; y < y1; y++)
      for (let i = y * gw + x0, e = y * gw + x1; i < e; i++) {
        const b = base[i];
        f[i] = b + rough[i] * ragged * (b <= 0 ? 0 : b >= 0.5 ? 1 : b * 2) - 0.5;
      }
  }

  /** How far every spot is from the coast. */
  tide(): void {
    const { gw, gh, f, cell } = this;
    const w = gw >> 1;
    const h = gh >> 1;
    const land = new Uint8Array(w * h);
    const sea = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = 2 * y * gw + 2 * x;
        const v = f[i] + f[i + 1] + f[i + gw] + f[i + gw + 1] > 0 ? 1 : 0;
        land[y * w + x] = v;
        sea[y * w + x] = 1 - v;
      }
    const a = distance(land, w, h);
    const b = distance(sea, w, h);
    const d = new Float32Array(w * h);
    for (let i = 0; i < d.length; i++) d[i] = (land[i] ? a[i] - 0.5 : 0.5 - b[i]) * 2 * cell;
    this.half = { w, h, land, d };
  }

  /** Everything that follows from the land: distance to the coast, seas and lakes, where trees may grow. */
  settle(): void {
    this.tide();
    const { gw, gh, dist } = this;
    const { w, h, d } = this.half;
    for (let y = 0, i = 0; y < gh; y++) for (let x = 0; x < gw; x++, i++) dist[i] = d[Math.min(h - 1, y >> 1) * w + Math.min(w - 1, x >> 1)];
    this.bodies();
    this.blocks();
  }

  /** Water that reaches the edge of the map, or is very large, is sea; the rest are lakes. */
  private bodies(): void {
    const { w, h, land } = this.half;
    const body = this.body.fill(0);
    const stack = new Int32Array(w * h);
    for (let s = 0; s < land.length; s++) {
      if (land[s] || body[s]) continue;
      let n = 0;
      let top = 0;
      let open = false;
      stack[top++] = s;
      body[s] = 1;
      // The cells stay at the bottom of the stack, so the same list says which ones to mark as a lake.
      while (n < top) {
        const i = stack[n++];
        const x = i % w;
        if (!x || x === w - 1 || i < w || i >= w * (h - 1)) open = true;
        for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
          if (j >= 0 && j < land.length && !land[j] && !body[j]) {
            body[j] = 1;
            stack[top++] = j;
          }
      }
      if (!open && n < land.length * 0.04) for (let k = 0; k < n; k++) body[stack[k]] = 2;
    }
  }

  // ---- Work on the ground: what an edit touched, and what follows from it ----

  /** Start of an edit. */
  begin(): void {
    this.worked.fill(0);
    this.grain = null;
  }
  private mark(x: number, y: number, r: number): void {
    const { w, h } = this.half ?? { w: this.gw >> 1, h: this.gh >> 1 };
    const q = this.cell * 2;
    const x1 = Math.min(w - 1, Math.floor((x + r) / q));
    const y1 = Math.min(h - 1, Math.floor((y + r) / q));
    for (let j = Math.max(0, Math.floor((y - r) / q)); j <= y1; j++)
      for (let i = Math.max(0, Math.floor((x - r) / q)); i <= x1; i++) if (Math.hypot((i + 0.5) * q - x, (j + 0.5) * q - y) <= r + q) this.worked[j * w + i] = 1;
  }
  /** Everything counts as touched: rivers are found anew. */
  markAll(): void {
    this.worked.fill(1);
  }

  /** The height nature gives a spot: rising from the coast, with ridges. */
  private natural(i: number): number {
    const v = this.dist[i] / this.sym;
    if (v <= 0) return 0;
    const from = this.inland ? 0.3 + 0.5 * (this.wet[i] - 0.3) : Math.sqrt(Math.min(1, v / 1400)) * 0.75;
    const e = (from + 0.55 * this.ridge[i] * clamp(v / 144) + this.bump[i]) / 0.86;
    // Towns stand on gentle ground.
    return clamp(this.settings.smooth ? 0.12 + e * 0.25 : e, 0.02, HIGHEST);
  }
  /**
   * After land was raised: heights and colours for new land. Old land next to it rises to meet it, unless
   * someone shaped it; land further away stays exactly as it was.
   */
  grown(): void {
    const { gw, elev, paint, f } = this;
    const { w, h } = this.half;
    const far = distance(this.worked.map((v) => (v ? 0 : 1)), w, h);
    let fresh = false;
    for (let i = 0; i < f.length; i++) {
      if (f[i] < -0.12) continue;
      const o = i * CHANNELS + PAINTED;
      const n = this.natural(i);
      if (!paint[o]) {
        elev[i] = n;
        fresh = true;
      } else if (paint[o] !== SHAPED && n > elev[i]) {
        const c = Math.min(h - 1, Math.floor(i / gw) >> 1) * w + Math.min(w - 1, (i % gw) >> 1);
        const near = 1 - far[c] / 7;
        if (near <= 0 || n - elev[i] < 0.004) continue;
        elev[i] += (n - elev[i]) * near;
        // Rivers here have to find a new way too.
        this.worked[c] = 1;
      }
    }
    if (fresh && !this.settings.smooth) this.fillBasins(0.1, 70, true);
    this.colour();
  }

  /** Deep hollows in the ground the edit touched fill with water. `fresh`: only on land that is new. */
  fillBasins(depth = 0.12, cells = 24, fresh = false): boolean {
    const { gw, gh, base, paint } = this;
    const { w, h, land } = this.half;
    const { e, lift } = this.flood();
    const seen = new Uint8Array(w * h);
    let found: Array<{ list: number[]; rank: number }> = [];
    const wet = new Float32Array(w * h);
    // No lake comes up by itself under a town or a road.
    const dry = new Uint8Array(w * h);
    if (fresh) {
      const keep = (x: number, y: number, r: number) => {
        const q = this.cell * 2;
        for (let Y = Math.max(0, Math.floor((y - r) / q)); Y < Math.min(h, (y + r) / q); Y++)
          for (let X = Math.max(0, Math.floor((x - r) / q)); X < Math.min(w, (x + r) / q); X++) dry[Y * w + X] = 1;
      };
      for (const p of this.places) keep((p.at ?? [p.x, p.y])[0], (p.at ?? [p.x, p.y])[1], 90 * this.sym);
      for (const s of this.stamps) keep(s.x, s.y, 24);
      for (const l of this.roads) for (const v of resample(l.p, 40)) keep(v[0], v[1], 24);
    }
    for (let s = 0; s < land.length; s++) {
      if (seen[s] || !land[s] || !this.worked[s] || lift[s] - e[s] < 0.02) continue;
      const list = [s];
      seen[s] = 1;
      let deep = 0;
      let ok = true;
      for (let n = 0; n < list.length; n++) {
        const i = list[n];
        const x = i % w;
        deep = Math.max(deep, lift[i] - e[i]);
        if (dry[i]) ok = false;
        if (fresh && paint[(2 * Math.floor(i / w) * gw + 2 * x) * CHANNELS + PAINTED]) ok = false;
        for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
          if (j >= 0 && j < land.length && land[j] && !seen[j] && lift[j] - e[j] >= 0.02) {
            seen[j] = 1;
            list.push(j);
          }
      }
      if (!ok || deep < depth || list.length < cells) continue;
      // New land keeps its hollows mostly dry: rivers cut their way out, and only the lowest part fills.
      const part = fresh ? list.filter((i) => lift[i] - e[i] > deep * 0.4) : list;
      if (part.length >= cells) found.push({ list: part, rank: deep * Math.sqrt(part.length) });
    }
    if (fresh) {
      // About eight lakes on a whole map of land, none of them huge.
      const room = this.worked.reduce((n, v, i) => n + (v && land[i] ? 1 : 0), 0);
      found = found.filter((v) => v.list.length < land.length * 0.006).sort((a, b) => b.rank - a.rank).slice(0, Math.round((room / land.length) * 12));
    }
    const any = found.length > 0;
    for (const v of found) for (const i of v.list) wet[i] = 1;
    if (any) {
      // A soft shore, so that the lake gets a coast like all others.
      const soft = blur(wet, w, h, 2);
      for (let y = 0, i = 0; y < gh; y++)
        for (let x = 0; x < gw; x++, i++) {
          const u = Math.min(w - 1.001, Math.max(0, (x - 0.5) / 2));
          const v = Math.min(h - 1.001, Math.max(0, (y - 0.5) / 2));
          const X = Math.floor(u);
          const Y = Math.floor(v);
          const k = Y * w + X;
          const fx = u - X;
          const m = (soft[k] * (1 - fx) + soft[k + 1] * fx) * (1 - (v - Y)) + (soft[k + w] * (1 - fx) + soft[k + w + 1] * fx) * (v - Y);
          if (m > 0.02) base[i] = Math.min(base[i], Math.max(0, 1.5 - 2 * m));
        }
    }
    if (any) {
      this.shape();
      this.tide();
      this.bodies();
    }
    return any;
  }

  /** Paint for a cell from its height, how far north it lies and how much it rains. */
  private climate(i: number): void {
    const p = this.paint;
    const o = i * CHANNELS;
    const wet = this.wet[i];
    const lat = this.lat[i];
    const e = this.elev[i];
    const dry = step(lat, 0.6, 0.64) * step(0.56 - wet, 0.03, 0.07);
    p[o] = step(wet, 0.43, 0.48) * (1 - dry) * 255;
    p[o + 1] = step(wet, 0.51, 0.56) * (1 - dry) * 255;
    p[o + 2] = dry * 255;
    p[o + 3] = this.settings.smooth ? 0 : step(e, 0.95, 1.03) * 255;
    p[o + 4] = step(wet, 0.63, 0.67) * step(0.5 - e, 0, 0.08) * (1 - dry) * 255;
    p[o + 5] = step(0.24 - lat, 0, 0.04) * 255;
    p[o + 6] = 0;
  }
  /** Colours new land; land that has colour already stays as it is. */
  colour(): void {
    const p = this.paint;
    for (let i = 0, n = this.f.length; i < n; i++) {
      if (this.f[i] < -0.12 || p[i * CHANNELS + PAINTED]) continue;
      this.climate(i);
      p[i * CHANNELS + PAINTED] = NATURAL;
    }
  }

  // ---- Water ----

  /** From the sea upwards, always over the lowest rim: which way every spot drains, and how high water stands there. */
  private flood(): { e: Float32Array; lift: Float32Array; par: Int32Array; order: Int32Array; m: number } {
    const { w, h, land } = this.half;
    const { gw, elev, body, rough } = this;
    const n = w * h;
    const e = new Float32Array(n);
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++, i++) {
        const k = 2 * y * gw + 2 * x;
        e[i] = land[i] ? elev[k] + 0.012 * rough[k] : -1;
      }
    // The surface of a lake lies just under its lowest shore.
    const level = new Map<number, number>();
    const lake = new Int32Array(n);
    const stack: number[] = [];
    let id = 0;
    for (let s = 0; s < n; s++) {
      if (body[s] !== 2 || lake[s]) continue;
      lake[s] = ++id;
      let low = Infinity;
      stack.push(s);
      while (stack.length) {
        const i = stack.pop()!;
        for (const j of [i - 1, i + 1, i - w, i + w]) {
          if (body[j] === 2 && !lake[j]) {
            lake[j] = id;
            stack.push(j);
          } else if (land[j]) low = Math.min(low, e[j]);
        }
      }
      level.set(id, low - 0.002);
    }
    for (let i = 0; i < n; i++) if (lake[i]) e[i] = level.get(lake[i])!;
    const par = new Int32Array(n).fill(-1);
    const seen = new Uint8Array(n);
    const order = new Int32Array(n);
    const lift = new Float32Array(e);
    const heap = new Heap(8192);
    let m = 0;
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++, i++) {
        const edge = !x || !y || x === w - 1 || y === h - 1;
        if (body[i] === 1) {
          seen[i] = 1;
          if ((x && body[i - 1] !== 1) || (x < w - 1 && body[i + 1] !== 1) || (y && body[i - w] !== 1) || (y < h - 1 && body[i + w] !== 1)) heap.push(-1, i);
        } else if (edge) {
          seen[i] = 1;
          heap.push(e[i], i);
        }
      }
    const N = [1, w, -1, -w, w + 1, w - 1, -w + 1, -w - 1];
    while (heap.n) {
      const i = heap.pop();
      const x = i % w;
      order[m++] = i;
      for (const k of N) {
        const j = i + k;
        if (j < 0 || j >= n || seen[j] || Math.abs((j % w) - x) > 1) continue;
        seen[j] = 1;
        par[j] = i;
        lift[j] = Math.max(lift[i] + 1e-5, e[j]);
        heap.push(lift[j], j);
      }
    }
    return { e, lift, par, order, m };
  }

  /** Half-grid cells of a river, from the source down. */
  private courses = new WeakMap<readonly number[][], number[]>();
  private cellsOf(p: readonly number[][]): number[] {
    const known = this.courses.get(p);
    if (known) return known;
    const { w, h } = this.half;
    const q = this.cell * 2;
    const out: number[] = [];
    for (const [x, y] of resample(p, q)) {
      const i = clamp(Math.floor(y / q), 0, h - 1) * w + clamp(Math.floor(x / q), 0, w - 1);
      if (out[out.length - 1] !== i) out.push(i);
    }
    this.courses.set(p, out);
    return out;
  }

  /**
   * The rivers after an edit. Rivers that don't run through the ground that was worked on stay as they
   * are, to the point; the others are found again: from high ground, downhill, into a lake, the sea or
   * another river. Their beds are cut into the ground, so they never run uphill.
   */
  reflow(old: readonly MapRiver[]): MapRiver[] {
    const { w, h, land } = this.half;
    const { worked, sym, gw } = this;
    const q = this.cell * 2;
    const touched = (cells: readonly number[]) => cells.some((i) => worked[i] || worked[i + 1] || worked[i - 1] || worked[i + w] || worked[i - w]);
    const keep: MapRiver[] = [];
    const springs: MapRiver[] = [];
    let any = false;
    // Where a river was taken away, the water still needs a way.
    const gone = new Uint8Array(w * h);
    for (const r of old) {
      const cells = r.k === 'drawn' ? [] : this.cellsOf(r.p);
      if (touched(cells)) {
        any = true;
        for (const i of cells) gone[i] = 1;
        if (r.k === 'spring') springs.push(r);
      } else keep.push(r);
    }
    const auto = this.settings.water;
    if (!any && !worked.some((v) => v)) return [...old];
    const { e, par, order, m } = this.flood();
    const sum = new Float32Array(w * h);
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++, i++) {
        const k = 2 * y * gw + 2 * x;
        // Rain falls mostly on high ground, and hardly in a desert.
        if (land[i]) sum[i] = (0.2 + 1.8 * this.wet[k]) * (0.45 + 1.1 * Math.min(1.2, e[i])) * (this.paint[k * CHANNELS + 2] > 128 ? 0.3 : 1) * q * q;
      }
    const up = new Int32Array(w * h).fill(-1);
    for (let k = m - 1; k >= 0; k--) {
      const i = order[k];
      const j = par[i];
      if (j < 0) continue;
      sum[j] += sum[i];
      if (up[j] < 0 || sum[i] > sum[up[j]]) up[j] = i;
    }
    const min = 42000 * sym * sym;
    const taken = new Uint8Array(w * h);
    const wide = (i: number) => (1.7 + Math.sqrt(sum[i]) * 0.0076) * sym;
    const out = [...keep];
    for (const r of keep) for (const i of this.cellsOf(r.p)) taken[i] = 1;
    /** Downhill from a cell until water or another river. */
    const trace = (s: number): number[] => {
      const cells: number[] = [];
      for (let i = s; i >= 0; i = par[i]) {
        cells.push(i);
        if ((taken[i] && cells.length > 1) || (!land[i] && cells.length > 1)) break;
      }
      return cells;
    };
    const lay = (cells: number[], id: string, k: MapRiver['k'], least: number): void => {
      if (cells.length < least) return;
      for (const i of cells) if (land[i]) taken[i] = 1;
      const r = rng(cells[0]);
      const p = cells
        .map((i) => [((i % w) + 0.5) * q, (Math.floor(i / w) + 0.5) * q, Math.min(wide(i), 16 * sym)])
        .filter((_, i) => i % 3 === 0 || i === cells.length - 1)
        .map((v, i, a) => (i && i < a.length - 1 ? [v[0] + (r() - 0.5) * q * 1.5, v[1] + (r() - 0.5) * q * 1.5, v[2]] : v));
      // A source is thin.
      p.forEach((v, i) => { v[2] *= Math.min(1, 0.45 + i * 0.12); });
      const low = this.cut(cells, taken);
      this.carry(cells[cells.length - 1], low, out, taken);
      const line = chaikin(p, 2).map((v) => v.map((c) => Math.round(c * 10) / 10));
      this.courses.set(line, cells);
      out.push({ id, k, p: line });
    };
    for (const s of springs) {
      const at = this.cellsOf(s.p.slice(0, 2))[0];
      if (at !== undefined && land[at]) lay(trace(at), s.id, 'spring', 3);
    }
    if (auto) {
      const has = new Set(keep.map((r) => r.id));
      // Every river of the whole map, the longest course first; only those through the worked ground are new.
      const heads: number[] = [];
      for (let i = 0; i < sum.length; i++) if (land[i] && sum[i] > min && (up[i] < 0 || !land[up[i]] || sum[up[i]] <= min)) heads.push(i);
      const found = heads.map((s) => {
        // Go on up to where the water comes from.
        let top = s;
        while (up[top] >= 0 && land[up[top]] && sum[up[top]] > min * 0.22) top = up[top];
        const cells: number[] = [];
        let hit = false;
        for (let i = top; i >= 0; i = par[i]) {
          cells.push(i);
          if (worked[i] || gone[i] || worked[i + 1] || worked[i - 1] || worked[i + w] || worked[i - w]) hit = true;
          if (!land[i] && cells.length > 1) break;
        }
        return { top, n: cells.length, hit };
      });
      for (const f of found.filter((v) => v.hit && !has.has(`r${v.top}`)).sort((a, b) => b.n - a.n || a.top - b.top)) {
        if (taken[f.top]) continue;
        lay(trace(f.top), `r${f.top}`, 'auto', 9);
      }
    }
    // A river that ran into one that is gone now goes on by itself.
    for (let n = 0; n < out.length; n++) {
      if (out[n].k === 'drawn') continue;
      const cells = this.cellsOf(out[n].p);
      const end = cells[cells.length - 1];
      const x = end % w;
      const y = Math.floor(end / w);
      if (!x || !y || x === w - 1 || y === h - 1) continue;
      let met = false;
      const near = new Set<number>();
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const j = end + dy * w + dx;
          if (j < 0 || j >= land.length) continue;
          near.add(j);
          if (Math.abs(dx) < 2 && Math.abs(dy) < 2 && !land[j]) met = true;
        }
      if (met || out.some((o, k) => k !== n && this.cellsOf(o.p).some((i) => near.has(i)))) continue;
      for (const i of near) taken[i] = 0;
      const on = trace(end);
      if (on.length > 1 && !out.some((o) => o.id === `j${end}`)) lay(on, `j${end}`, 'auto', 2);
    }
    this.rivers = out;
    return out;
  }
  /** The river that another one runs into can't lie higher from there on. */
  private carry(end: number, low: number, rivers: readonly MapRiver[], taken: Uint8Array): void {
    const { w, land } = this.half;
    for (let n = 0; n < 40 && land[end] && low >= 0; n++) {
      let on: number[] | null = null;
      let best = 3;
      for (const r of rivers) {
        const c = this.cellsOf(r.p);
        for (let i = 0; i < c.length - 1; i++) {
          const d = Math.max(Math.abs((c[i] % w) - (end % w)), Math.abs(Math.floor(c[i] / w) - Math.floor(end / w)));
          if (d < best) {
            best = d;
            on = c.slice(i + 1);
          }
        }
      }
      if (!on) return;
      low = this.cut(on, taken, low, true);
      end = on[on.length - 1];
    }
  }
  /** Cut a river's bed so that it only goes down. With `carry`, stop where the bed is low enough already. */
  private cut(cells: readonly number[], taken?: Uint8Array, low = Infinity, carry = false): number {
    const { gw, gh, elev, half } = this;
    const R = 7;
    for (const i of cells) {
      if (!half.land[i]) continue;
      const x = 2 * (i % half.w);
      const y = 2 * Math.floor(i / half.w);
      if (carry && elev[y * gw + x] <= low) return -1;
      low = Math.min(low, elev[y * gw + x]);
      for (let Y = Math.max(0, y - R); Y <= Math.min(gh - 1, y + 1 + R); Y++)
        for (let X = Math.max(0, x - R); X <= Math.min(gw - 1, x + 1 + R); X++) {
          const c = Y * gw + X;
          if (elev[c] <= low) continue;
          const d = Math.hypot(X - x - 0.5, Y - y - 0.5) - 0.8;
          if (d > R) continue;
          const bank = d <= 0 ? 0 : 0.018 * d;
          if (elev[c] <= low + bank) continue;
          // The bed of another river stays as it is.
          if (d > 0 && taken?.[Math.min(half.h - 1, Y >> 1) * half.w + Math.min(half.w - 1, X >> 1)]) continue;
          elev[c] = low + bank;
        }
    }
    return low;
  }
  /** A river from a spring, or null when the point isn't on land. */
  spring(x: number, y: number, id: string): MapRiver | null {
    if (!this.isLand(x, y)) return null;
    return { id, k: 'spring', p: [[x, y, 3 * this.sym], [x + 1, y, 3 * this.sym]] };
  }
  /** Touch a river (or a point), so that the next reflow finds it again. */
  markLine(p: readonly number[][]): void {
    for (const [x, y] of p) this.mark(x, y, this.cell);
  }
  /** A river drawn by hand flows from its higher end; its bed is cut into the ground. */
  drawn(p: readonly number[][], id: string): MapRiver {
    const height = (q: readonly number[]) => { const i = this.index(q[0], q[1]); return i < 0 || this.f[i] <= 0 ? -1 : this.elev[i]; };
    const down = height(p[0]) >= height(p[p.length - 1]) ? [...p] : [...p].reverse();
    this.cut(this.cellsOf(down));
    return { id, k: 'drawn', p: down.map((q, i) => [q[0], q[1], 5 * this.sym * (0.4 + (0.8 * i) / down.length)]) };
  }

  /** Where no trees may grow (roads, rivers and stamps), and where roads cross rivers. */
  blocks(): void {
    const b = this.block.fill(0);
    const { gw, gh, cell, sym } = this;
    this.used.fill(0);
    if (this.half) for (const r of this.rivers) for (const i of this.cellsOf(r.p)) this.used[i] = 1;
    const disc = (x: number, y: number, rx: number, ry: number) => {
      const x0 = Math.max(0, Math.floor((x - rx) / cell));
      const x1 = Math.min(gw - 1, Math.floor((x + rx) / cell));
      const y1 = Math.min(gh - 1, Math.floor((y + ry) / cell));
      for (let j = Math.max(0, Math.floor((y - ry) / cell)); j <= y1; j++) for (let i = x0; i <= x1; i++) b[j * gw + i] = 1;
    };
    for (const r of this.rivers) for (const p of r.p) disc(p[0], p[1] + 6, p[2] + 10, p[2] + 8);
    for (const r of this.roads) if (r.k !== 'sea') for (const p of resample(r.p, 10)) disc(p[0], p[1] + 8, 15 * sym, 13 * sym);
    for (const s of this.stamps) disc(s.x, s.y - s.z * 0.1, s.z * 0.62, s.z * 0.42);
    this.findBridges();
  }
  blocked(i: number): boolean {
    return this.block[i] === 1;
  }

  private findBridges(): void {
    this.bridges = [];
    const G = 128;
    const map = new Map<number, number[][][]>();
    const key = (x: number, y: number) => Math.floor(x / G) * 1000 + Math.floor(y / G);
    for (const { p: r } of this.rivers)
      for (let i = 1; i < r.length; i++) {
        const k = key(r[i][0], r[i][1]);
        const list = map.get(k);
        if (list) list.push([r[i - 1], r[i]]);
        else map.set(k, [[r[i - 1], r[i]]]);
      }
    if (!map.size) return;
    for (const r of this.roads) {
      if (r.k === 'sea' || r.k === 'wall' || r.k === 'trail') continue;
      let last: Pt | null = null;
      const line = resample(r.p, 60);
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1];
        const b = line[i];
        for (const dx of [-1, 0, 1])
          for (const dy of [-1, 0, 1])
            for (const [c, d] of map.get(key(a[0] + dx * G, a[1] + dy * G)) ?? []) {
              const x = b[0] - a[0];
              const y = b[1] - a[1];
              const u = d[0] - c[0];
              const v = d[1] - c[1];
              const z = x * v - y * u;
              if (!z) continue;
              const t = ((c[0] - a[0]) * v - (c[1] - a[1]) * u) / z;
              const s = ((c[0] - a[0]) * y - (c[1] - a[1]) * x) / z;
              if (t < 0 || t > 1 || s < 0 || s > 1) continue;
              const px = a[0] + x * t;
              const py = a[1] + y * t;
              if (last && Math.hypot(px - last[0], py - last[1]) < 70 * this.sym) continue;
              last = [px, py];
              const sin = Math.max(0.45, Math.abs(z) / (Math.hypot(x, y) * Math.hypot(u, v)));
              this.bridges.push({ x: px, y: py, a: Math.atan2(y, x), l: (d[2] / sin) * 2 + 14 * this.sym, k: r.k });
            }
      }
    }
  }

  /** The way over the ground. `easy` goes round mountains and uses roads; otherwise nearly straight on. */
  route(a: Pt, b: Pt, opts: { easy?: boolean; sea?: boolean } = {}): Way | null {
    const { easy = true, sea = false } = opts;
    const { w, h, land, d } = this.half;
    const { gw, cell, settings } = this;
    const q = cell * 2;
    const n = w * h;
    const c = new Float32Array(n);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const j = 2 * y * gw + 2 * x;
        const e = this.elev[j];
        if (sea) c[i] = land[i] ? 60 : 1 + 2 * clamp(1 + d[i] / 60);
        else if (!land[i]) c[i] = 90;
        else
          c[i] = easy
            ? 1 + 3 * Math.max(0, e - 0.6) + (e > 0.9 ? 14 * (e - 0.86) : 0) + (this.used[i] ? 4 : 0) + (this.paint[j * CHANNELS + LAND_INDEX.marsh] > 128 ? 1.5 : 0) + (this.paint[j * CHANNELS + LAND_INDEX.swamp] > 128 ? 5 : 0) + 90 * this.slope(j)
            : 1;
      }
    if (easy && !sea)
      for (const r of this.roads)
        if (WALKED.includes(r.k))
          for (const p of resample(r.p, q)) {
            const x = Math.floor(p[0] / q);
            const y = Math.floor(p[1] / q);
            if (x >= 0 && y >= 0 && x < w && y < h) c[y * w + x] = Math.min(c[y * w + x], 0.42);
          }
    const at = (p: Pt) => clamp(Math.floor(p[1] / q), 0, h - 1) * w + clamp(Math.floor(p[0] / q), 0, w - 1);
    const s = at(a);
    const t = at(b);
    const tx = t % w;
    const ty = Math.floor(t / w);
    const g = new Float32Array(n).fill(1e9);
    const par = new Int32Array(n).fill(-1);
    const heap = new Heap(4096);
    const S: number[][] = [];
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) S.push([dx, dy, Math.hypot(dx, dy)]);
    const low = easy && !sea ? 0.42 : 1;
    g[s] = 0;
    heap.push(0, s);
    while (heap.n) {
      const i = heap.pop();
      if (i === t) break;
      const x = i % w;
      const y = Math.floor(i / w);
      for (const [dx, dy, l] of S) {
        const X = x + dx;
        const Y = y + dy;
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const j = Y * w + X;
        // The same rounding as the table, or a cell would queue itself for ever.
        const v = Math.fround(g[i] + l * (c[i] + c[j]) * 0.5);
        if (v < g[j]) {
          g[j] = v;
          par[j] = i;
          heap.push(v + low * Math.hypot(X - tx, Y - ty), j);
        }
      }
    }
    if (par[t] < 0) return null;
    const p: number[][] = [];
    let wet = 0;
    let hard = 0;
    for (let i = t; i >= 0; i = par[i]) {
      const y = Math.floor(i / w);
      p.push([((i % w) + 0.5) * q, (y + 0.5) * q]);
      if (!land[i]) wet++;
      else if (this.elev[2 * y * gw + 2 * (i % w)] > 0.95) hard++;
    }
    p.reverse();
    p[0] = [...a];
    p[p.length - 1] = [...b];
    const line = resample(chaikin(relax(p, 3), 2), 14);
    const km = lengthOf(line) * settings.km;
    return { p: line, km, days: km / 28 + ((hard / p.length) * km) / 14, wet: sea ? 0 : wet };
  }

  /** Raises soft round hills: x, y, radius. Returns the cells that changed. */
  pour(marbles: readonly number[][], k = 1): [number, number, number, number] {
    const { gw, gh, cell, base } = this;
    let X0 = gw;
    let Y0 = gh;
    let X1 = 0;
    let Y1 = 0;
    for (const [mx, my, r] of marbles) {
      const s = (r * 2) / cell;
      const R = s * 3.1;
      if (k > 0.5 || r > 0) this.mark(mx, my, r * 3.2);
      const cx = mx / cell;
      const cy = my / cell;
      const x0 = Math.max(0, Math.floor(cx - R));
      const x1 = Math.min(gw, Math.floor(cx + R + 1));
      const y0 = Math.max(0, Math.floor(cy - R));
      const y1 = Math.min(gh, Math.floor(cy + R + 1));
      if (x1 <= x0 || y1 <= y0) continue;
      const gx = new Float32Array(x1 - x0);
      for (let x = x0; x < x1; x++) gx[x - x0] = Math.exp(-((x + 0.5 - cx) ** 2) / (2 * s * s));
      for (let y = y0; y < y1; y++) {
        const g = k * Math.exp(-((y + 0.5 - cy) ** 2) / (2 * s * s));
        for (let x = x0, i = y * gw + x0; x < x1; x++, i++) base[i] += g * gx[x - x0];
      }
      X0 = Math.min(X0, x0);
      Y0 = Math.min(Y0, y0);
      X1 = Math.max(X1, x1);
      Y1 = Math.max(Y1, y1);
    }
    return [X0, Y0, X1, Y1];
  }

  /** Fields that give a brush its edge; the same for a whole stroke, so dabs fit together. */
  private grainOf(shape: BrushShape, r: number): NonNullable<World['grain']> {
    const g = this.grain;
    if (g && g.shape === shape && g.r === r) return g;
    const cells = Math.max(6, (r / this.cell) * 0.85);
    const seed = this.seed * 7 + 900 + ++this.strokes;
    const { gw, gh } = this;
    return (this.grain = {
      shape, r,
      a: noise(gw, gh, shape === 'islands' ? cells * 0.55 : cells, seed, 5, 0.62),
      b: shape === 'jagged' ? noise(gw, gh, cells * 0.75, seed + 1, 4, 0.55) : new Float32Array(0),
    });
  }
  /** Every cell under the brush with its share: 0 in the middle, 1 at the edge, which follows the shape. */
  private under(x: number, y: number, r: number, shape: BrushShape, each: (i: number, share: number) => boolean | void): Box {
    const { gw, gh, cell } = this;
    const reach = shape === 'smooth' ? 1 : 1.5;
    const R = r / cell;
    const cx = x / cell;
    const cy = y / cell;
    const x0 = Math.max(0, Math.floor(cx - R * reach));
    const x1 = Math.min(gw, Math.ceil(cx + R * reach));
    const y0 = Math.max(0, Math.floor(cy - R * reach));
    const y1 = Math.min(gh, Math.ceil(cy + R * reach));
    const g = shape === 'smooth' ? null : this.grainOf(shape, r);
    const { w, h } = this.half ?? { w: gw >> 1, h: gh >> 1 };
    for (let j = y0; j < y1; j++)
      for (let i = x0; i < x1; i++) {
        let d = Math.hypot(i + 0.5 - cx, j + 0.5 - cy) / R;
        if (d >= reach) continue;
        const k = j * gw + i;
        if (g) {
          const n = (g.a[k] - 0.5) * 2;
          if (shape === 'rough') d = d * 0.92 + 0.95 * n;
          else if (shape === 'jagged') {
            // Narrow inlets cut deep into the edge.
            const cutIn = 1 - Math.min(1, Math.abs(g.b[k] - 0.5) * 13);
            d = d * 0.9 + 0.6 * n + 0.75 * cutIn * d;
          } else d = 0.62 * d + 0.62 + 2.9 * n;
        }
        if (d >= 1) continue;
        if (each(k, Math.max(0, d)) === false) continue;
        this.worked[Math.min(h - 1, j >> 1) * w + Math.min(w - 1, i >> 1)] = 1;
      }
    return [x0, y0, x1, y1];
  }
  /** Raise land out of the sea, or sink it: the sea comes in, or a lake is left. */
  dig(x: number, y: number, r: number, up: boolean, shape: BrushShape = 'smooth'): void {
    const { base, f } = this;
    const crisp = shape === 'smooth' ? 1 : 2.4;
    this.shape(
      ...this.under(x, y, r, shape, (k, d) => {
        const v = Math.min(1, (1 - d * d) * crisp);
        const was = base[k];
        base[k] = up ? Math.max(was, Math.min(1.15, v * 1.5)) : Math.min(was, Math.max(0, 1.1 - v * 2.6));
        // Land over land changes nothing for the rivers there.
        return base[k] !== was && f[k] > 0 !== up;
      })
    );
  }
  /** Paint a kind of land; null is bare paper. */
  brush(x: number, y: number, r: number, land: MapLand | null, shape: BrushShape = 'smooth'): void {
    const { paint } = this;
    const k = land ? LAND_INDEX[land] : -1;
    const soft = shape === 'smooth' ? Math.min(0.5, 0.12 + (1.5 * this.cell) / r) : 0.12;
    this.under(x, y, r, shape, (i, d) => {
      const v = step(1 - d, 0, soft) * 255;
      const o = i * CHANNELS;
      for (let c = 0; c < CHANNELS; c++) if (c !== PAINTED) paint[o + c] = c === k ? Math.max(paint[o + c], v) : Math.min(paint[o + c], 255 - v);
      if (!paint[o + PAINTED]) paint[o + PAINTED] = NATURAL;
    });
  }
  /** Shape the height of the land. `level` is the height a plateau gets; `force` 0 to 1. */
  sculpt(x: number, y: number, r: number, kind: Terrain, force: number, level: number, shape: BrushShape = 'smooth'): void {
    const { elev, paint, f } = this;
    const rock = LAND_INDEX.rock;
    const hills = LAND_INDEX.hills;
    let mean = 0;
    if (kind === 'flatten') {
      let n = 0;
      this.under(x, y, r, 'smooth', (i) => {
        if (f[i] > 0) {
          mean += elev[i];
          n++;
        }
      });
      mean /= n || 1;
    }
    this.under(x, y, r, shape, (i, d) => {
      if (f[i] <= -0.05) return;
      const o = i * CHANNELS;
      const soft = step(1 - d, 0, 0.8);
      const e = elev[i];
      let v = e;
      if (kind === 'hills') {
        if (e < 0.86) v = Math.min(0.86, e + 0.075 * force * soft * (0.5 + 1.1 * this.bumpAt(i)));
        if (soft > 0.3) paint[o + hills] = Math.max(paint[o + hills], step(soft, 0.25, 0.5) * 255);
      } else if (kind === 'mountains') v = Math.min(HIGHEST, e + 0.13 * force * soft * (0.35 + 1.3 * this.bumpAt(i)));
      else if (kind === 'valley') v = Math.max(0.02, e - 0.1 * force * soft);
      else if (kind === 'flatten') v = e + (mean - e) * 0.35 * force * soft;
      else v = e + (level - e) * step(1 - d, 0, 0.14);
      if (v === e && kind !== 'hills') return;
      elev[i] = v;
      if (kind === 'mountains') paint[o + rock] = Math.max(paint[o + rock], step(v, 0.88, 0.98) * 255);
      else if (kind !== 'hills') {
        if (kind === 'plateau' ? d < 0.95 : v < 0.9) paint[o + rock] = Math.min(paint[o + rock], (1 - soft) * 255);
        paint[o + hills] = Math.min(paint[o + hills], (1 - soft) * 255);
      }
      paint[o + PAINTED] = SHAPED;
    });
  }
  private bumpAt(i: number): number {
    return clamp(0.5 + this.bump[i] * 1.6 + this.ridge[i] * 0.5);
  }
  /** How steep the ground is, as height per map pixel. */
  slope(i: number): number {
    const { elev, gw } = this;
    const x = i % gw;
    if (x < 1 || x >= gw - 1 || i < gw || i >= elev.length - gw) return 0;
    return Math.hypot(elev[i + 1] - elev[i - 1], elev[i + gw] - elev[i - gw]) / (2 * this.cell);
  }
  /** Which way is down at a point, and how steep. Null on water or flat ground. */
  downhill(x: number, y: number, least: number): [number, number, number] | null {
    const i = this.index(x, y);
    const { elev, gw, f } = this;
    const c = i % gw;
    if (i < gw || c < 1 || c >= gw - 1 || i >= elev.length - gw || f[i] < 0.05 || this.block[i] || this.paint[i * CHANNELS + 3] > 128) return null;
    // Next to water the bank isn't a cliff.
    if (f[i - 1] <= 0 || f[i + 1] <= 0 || f[i - gw] <= 0 || f[i + gw] <= 0) return null;
    const gx = (elev[i - 1] - elev[i + 1]) / (2 * this.cell);
    const gy = (elev[i - gw] - elev[i + gw]) / (2 * this.cell);
    const s = Math.hypot(gx, gy);
    return s < least ? null : [gx / s, gy / s, s];
  }

  landAt(x: number, y: number): MapLand | 'sea' | 'lake' | 'bare' {
    const i = this.index(x, y);
    if (i < 0) return 'sea';
    if (this.f[i] <= 0) return this.body[Math.min(this.half.h - 1, Math.floor(i / this.gw) >> 1) * this.half.w + Math.min(this.half.w - 1, (i % this.gw) >> 1)] === 2 ? 'lake' : 'sea';
    const o = i * CHANNELS;
    for (const k of ['rock', 'swamp', 'marsh', 'jungle', 'ash', 'desert', 'savanna', 'farmland', 'moor', 'tundra', 'snow', 'forest', 'hills', 'meadow', 'earth'] as const) if (this.paint[o + LAND_INDEX[k]] > 128) return k;
    return 'bare';
  }

  /** What grows at a point of the painted ground. */
  growth(x: number, y: number): Growth {
    const i = this.index(x, y);
    if (i < 0 || this.f[i] < 0.05 || this.block[i]) return null;
    const p = this.paint;
    const o = i * CHANNELS;
    if (p[o + 3] > 128) return 'rock';
    for (const [k, c] of KINDS) if (p[o + c] > 128) return k;
    if (p[o + 4] > 128) return 'marsh';
    if (p[o + 2] > 128) return 'desert';
    if (p[o + 1] > 128) return p[o + 5] > 128 ? 'snowwood' : this.lat[i] < 0.47 ? 'pine' : 'wood';
    if (p[o + LAND_INDEX.hills] > 128) return 'hills';
    if (p[o + 5] > 128) return 'snow';
    return p[o + 6] > 128 ? null : 'open';
  }
}
