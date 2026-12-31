/**
 * Makes a drawn outline fit its surroundings (0.39): up to the coast, and up to borders that are
 * already there instead of across them. Works on a small grid, then puts the edge back on the exact
 * lines it came from. Also adds to a border, takes away from it, and makes its neighbors follow (0.40).
 * Pure.
 */
import { distance, insidePolygon, polygonArea, simplify, type Pt } from './mapMath';
import type { MapBorder } from './mapTypes';

export type Box = [number, number, number, number];
export const boxOf = (p: readonly number[][]): Box => {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of p) {
    b[0] = Math.min(b[0], x);
    b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x);
    b[3] = Math.max(b[3], y);
  }
  return b;
};
const join = (a: Box, b: Box): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const meet = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** Every outline of a border: its largest one, other pieces, holes. */
export type Shape = Pick<MapBorder, 'p' | 'more'>;
export const ringsOf = (b: Shape): number[][][] => (b.more ? [b.p, ...b.more] : [b.p]);
export const shapeOf = (rings: number[][][]): Shape => ({ p: rings[0], ...(rings.length > 1 ? { more: rings.slice(1) } : {}) });
export const insideBorder = (b: Shape, x: number, y: number): boolean => ringsOf(b).reduce((on, r) => on !== insidePolygon(r, x, y), false);
export function borderArea(b: Shape): number {
  if (!b.more) return polygonArea(b.p);
  const all = ringsOf(b);
  return all.reduce((a, r) => a + polygonArea(r) * (all.filter((o) => o !== r && insidePolygon(o, r[0][0], r[0][1])).length % 2 ? -1 : 1), 0);
}
export const borderBox = (b: Shape): Box => ringsOf(b).map(boxOf).reduce(join);

export interface Grid {
  x: number;
  y: number;
  cell: number;
  w: number;
  h: number;
}
export const gridOver = (b: Box, cell: number): Grid => ({ x: b[0], y: b[1], cell, w: Math.max(1, Math.ceil((b[2] - b[0]) / cell)), h: Math.max(1, Math.ceil((b[3] - b[1]) / cell)) });

/** 1 where the middle of a cell is inside the shape. */
export const fillPolygon = (p: readonly number[][], g: Grid): Uint8Array => fillRings([p], g);
export function fillRings(rings: ReadonlyArray<readonly number[][]>, g: Grid): Uint8Array {
  const out = new Uint8Array(g.w * g.h);
  const rows: number[][] = Array.from({ length: g.h }, () => []);
  for (const p of rings) for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [a, b] = p[i][1] < p[j][1] ? [p[i], p[j]] : [p[j], p[i]];
    if (a[1] === b[1]) continue;
    const from = Math.max(0, Math.ceil((a[1] - g.y) / g.cell - 0.5));
    const to = Math.min(g.h - 1, Math.ceil((b[1] - g.y) / g.cell - 0.5) - 1);
    for (let r = from; r <= to; r++) rows[r].push(a[0] + ((b[0] - a[0]) * (g.y + (r + 0.5) * g.cell - a[1])) / (b[1] - a[1]));
  }
  rows.forEach((xs, r) => {
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const from = Math.max(0, Math.ceil((xs[i] - g.x) / g.cell - 0.5));
      const to = Math.min(g.w, Math.ceil((xs[i + 1] - g.x) / g.cell - 0.5));
      if (to > from) out.fill(1, r * g.w + from, r * g.w + to);
    }
  });
  return out;
}

/** The parts of a mask that hang together, largest first. */
export function parts(mask: Uint8Array, w: number, h: number): { of: Int32Array; sizes: Array<{ id: number; n: number; first: number }> } {
  const of = new Int32Array(w * h);
  const sizes: Array<{ id: number; n: number; first: number }> = [];
  const stack: number[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || of[i]) continue;
    const id = sizes.length + 1;
    let n = 0;
    of[i] = id;
    stack.push(i);
    while (stack.length) {
      const k = stack.pop()!;
      n++;
      const x = k % w;
      const go = (q: number) => {
        if (mask[q] && !of[q]) (of[q] = id), stack.push(q);
      };
      if (x) go(k - 1);
      if (x < w - 1) go(k + 1);
      if (k >= w) go(k - w);
      if (k < w * (h - 1)) go(k + w);
    }
    sizes.push({ id, n, first: i });
  }
  sizes.sort((a, b) => b.n - a.n);
  return { of, sizes };
}

/** Around one part, with the part on the right: the middle of every cell edge, and the cell outside it (-1 beyond the grid). */
export function outline(of: Int32Array, id: number, first: number, w: number, h: number): Array<{ x: number; y: number; out: number }> {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && of[y * w + x] === id;
  const step = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  // Cells to the right and to the left of a step from corner (x, y).
  const right = [[0, 0], [-1, 0], [-1, -1], [0, -1]];
  const left = [[0, -1], [0, 0], [-1, 0], [-1, -1]];
  const sx = first % w;
  const sy = (first - sx) / w;
  let x = sx;
  let y = sy;
  let d = 0;
  const pts: Array<{ x: number; y: number; out: number }> = [];
  const most = w * h * 4;
  do {
    const ox = x + left[d][0];
    const oy = y + left[d][1];
    pts.push({ x: x + step[d][0] / 2, y: y + step[d][1] / 2, out: ox < 0 || oy < 0 || ox >= w || oy >= h ? -1 : oy * w + ox });
    x += step[d][0];
    y += step[d][1];
    for (const turn of [1, 0, 3, 2]) {
      const e = (d + turn) % 4;
      if (on(x + right[e][0], y + right[e][1]) && !on(x + left[e][0], y + left[e][1])) {
        d = e;
        break;
      }
    }
  } while ((x !== sx || y !== sy || d !== 0) && pts.length < most);
  return pts;
}

interface Spot {
  at: Pt;
  line: number;
  seg: number;
}
/** Finds the closest spot on many lines quickly. */
export class Lines {
  private readonly cells = new Map<string, number[]>();
  /** x, y, x, y, number of the line, number in the line. */
  private readonly segs: number[][] = [];
  private readonly lines: Array<{ p: readonly number[][]; closed: boolean }> = [];
  constructor(private readonly size: number) {}
  add(p: readonly number[][], closed = true): this {
    const line = this.lines.push({ p, closed }) - 1;
    const count = closed ? p.length : p.length - 1;
    for (let i = 0; i < count; i++) {
      const [a, b] = [p[i], p[(i + 1) % p.length]];
      const n = this.segs.push([a[0], a[1], b[0], b[1], line, i]) - 1;
      const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (this.size * 0.5)));
      let last = '';
      for (let k = 0; k <= steps; k++) {
        const key = `${Math.floor((a[0] + ((b[0] - a[0]) * k) / steps) / this.size)}:${Math.floor((a[1] + ((b[1] - a[1]) * k) / steps) / this.size)}`;
        if (key === last) continue;
        last = key;
        const list = this.cells.get(key);
        if (list) list.push(n);
        else this.cells.set(key, [n]);
      }
    }
    return this;
  }
  /** The closest spot within `far` (at most the size of a cell). */
  spot(x: number, y: number, far: number): Spot | null {
    let best: Spot | null = null;
    let d = far * far;
    const cx = Math.floor(x / this.size);
    const cy = Math.floor(y / this.size);
    for (let j = cy - 1; j <= cy + 1; j++)
      for (let i = cx - 1; i <= cx + 1; i++)
        for (const n of this.cells.get(`${i}:${j}`) ?? []) {
          const [ax, ay, bx, by, line, seg] = this.segs[n];
          const l = (bx - ax) ** 2 + (by - ay) ** 2;
          const t = l ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l)) : 0;
          const px = ax + (bx - ax) * t;
          const py = ay + (by - ay) * t;
          const e = (px - x) ** 2 + (py - y) ** 2;
          if (e < d || (e === d && !best)) (d = e), (best = { at: [px, py], line, seg });
        }
    return best;
  }
  near(x: number, y: number, far: number): Pt | null {
    return this.spot(x, y, far)?.at ?? null;
  }
  /** The corners of a line between two spots on it, when they are only a few. */
  between(a: Spot, b: Spot, far: number): number[][] {
    if (a.line !== b.line || a.seg === b.seg) return [];
    const { p, closed } = this.lines[a.line];
    const n = p.length;
    const on = closed ? (b.seg - a.seg + n) % n : b.seg - a.seg;
    const back = closed ? (a.seg - b.seg + n) % n : a.seg - b.seg;
    const out: number[][] = [];
    if (on > 0 && (on <= back || back < 0)) for (let k = 1; k <= on && k < 40; k++) out.push(p[(a.seg + k) % n]);
    else for (let k = 0; k < back && k < 40; k++) out.push(p[(a.seg - k + n) % n]);
    return out.every((q) => Math.hypot(q[0] - a.at[0], q[1] - a.at[1]) < far) ? out : [];
  }
}

/** Runs a moving average around a closed line. */
export function relaxRing(p: readonly number[][], k: number): number[][] {
  const n = p.length;
  if (n < 2 * k + 3) return p.map((q) => [q[0], q[1]]);
  return p.map((_, i) => {
    let x = 0;
    let y = 0;
    for (let j = -k; j <= k; j++) {
      const q = p[(i + j + n) % n];
      x += q[0];
      y += q[1];
    }
    return [x / (2 * k + 1), y / (2 * k + 1)];
  });
}

export interface FitOptions {
  isLand: (x: number, y: number) => boolean;
  /** Reach to the coast where the line is close to it. */
  coast: boolean;
  /** Borders the new one must not cross; none to ignore them. */
  others: readonly MapBorder[];
  /** Strips of land narrower than twice this are closed. */
  reach: number;
}

const around4 = (i: number, w: number, n: number, ok: (k: number) => number): boolean => Boolean((i % w && ok(i - 1)) || (i % w < w - 1 && ok(i + 1)) || (i >= w && ok(i - w)) || (i < n - w && ok(i + w)));
const landOn = (g: Grid, o: Pick<FitOptions, 'coast' | 'isLand'>): Uint8Array => {
  const land = new Uint8Array(g.w * g.h).fill(1);
  if (o.coast) for (let y = 0, i = 0; y < g.h; y++) for (let x = 0; x < g.w; x++, i++) land[i] = o.isLand(g.x + (x + 0.5) * g.cell, g.y + (y + 0.5) * g.cell) ? 1 : 0;
  return land;
};

/** Parts of `free` beside `area` that are too narrow to be meant (they have no spot far from every edge) go to `area`. */
function takeStrips(area: Uint8Array, free: Uint8Array, land: Uint8Array, g: Grid, reach: number): void {
  // Only the surroundings of the area.
  const r = reach / g.cell;
  let [x0, y0, x1, y1] = [g.w, g.h, -1, -1];
  for (let i = 0; i < area.length; i++)
    if (area[i]) {
      const x = i % g.w;
      const y = (i - x) / g.w;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  if (x1 < 0 || !(r > 0)) return;
  const pad = Math.ceil(r * 4) + 3;
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  const w = Math.min(g.w, x1 + pad + 1) - x0;
  const h = Math.min(g.h, y1 + pad + 1) - y0;
  const n = w * h;
  const at = (i: number) => (y0 + Math.floor(i / w)) * g.w + x0 + (i % w);
  const mine = new Uint8Array(n);
  const open = new Uint8Array(n);
  const away = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const k = at(i);
    mine[i] = area[k];
    open[i] = free[k] && !area[k] ? 1 : 0;
    away[i] = area[k] && land[k] ? 0 : 1;
  }
  const deep = distance(open, w, h);
  const core = new Uint8Array(n);
  for (let i = 0; i < n; i++) core[i] = deep[i] > r ? 0 : 1;
  const toCore = distance(core, w, h);
  const toArea = distance(away, w, h);
  const strip = new Uint8Array(n);
  for (let i = 0; i < n; i++) strip[i] = open[i] && toCore[i] > r + 1 && toArea[i] <= 2.4 * r + 1 ? 1 : 0;
  const all = parts(strip, w, h);
  const touch = new Uint8Array(all.sizes.length + 1);
  for (let i = 0; i < n; i++) if (strip[i] && around4(i, w, n, (k) => mine[k])) touch[all.of[i]] = 1;
  for (let i = 0; i < n; i++) if (strip[i] && touch[all.of[i]]) area[at(i)] = 1;
}

/** A little out to sea, so that the coast itself is inside. */
function overCoast(area: Uint8Array, land: Uint8Array, may: (i: number) => number, g: Grid): void {
  let near = area.map((v, i) => v & land[i]);
  for (let k = 0; k < 3; k++) {
    const next = near.slice();
    for (let i = 0; i < near.length; i++) if (!near[i] && !land[i] && may(i) && around4(i, g.w, near.length, (q) => near[q])) next[i] = 1;
    near = next;
  }
  for (let i = 0; i < near.length; i++) if (near[i]) area[i] = 1;
}

/** The outlines of an area, on the exact lines they came from. Specks are left out, unless that is all there is. */
function outlines(area: Uint8Array, land: Uint8Array, g: Grid, lines: Lines, least: number): number[][][] {
  const far = g.cell * 1.8;
  const exact = (of: Int32Array, id: number, first: number, w: number, h: number, x: number, y: number): number[][] => {
    const ring = relaxRing(outline(of, id, first, w, h).map((q) => [x + q.x * g.cell, y + q.y * g.cell]), 2);
    const spots = ring.map(([a, b]) => lines.spot(a, b, far));
    const out: number[][] = [];
    ring.forEach((q, i) => {
      const s = spots[i];
      const before = spots[(i + ring.length - 1) % ring.length];
      if (s && before) out.push(...lines.between(before, s, g.cell * 5));
      out.push(s?.at ?? q);
    });
    return simplify([...out, out[0]], Math.min(0.6, g.cell * 0.3)).slice(0, -1);
  };
  const some = Math.max(12, least / g.cell ** 2);
  const useful = (of: Int32Array, sizes: Array<{ id: number; n: number; first: number }>) => {
    const dry = new Uint8Array(sizes.length + 1);
    for (let i = 0; i < of.length; i++) if (of[i] && land[i]) dry[of[i]] = 1;
    return sizes.filter((s) => dry[s.id]);
  };
  const found = parts(area, g.w, g.h);
  const pieces = useful(found.of, found.sizes);
  if (!pieces.length || pieces[0].n < 12) return [];
  const rings = pieces.filter((s, i) => !i || s.n >= some).map((s) => exact(found.of, s.id, s.first, g.w, g.h, g.x, g.y));
  // Holes: what is not inside and can't be reached from the edge of the grid, which has room all around.
  const none = parts(area.map((v) => (v ? 0 : 1)), g.w, g.h);
  const outside = none.of[0];
  for (const s of useful(none.of, none.sizes)) if (s.id !== outside && s.n >= some) rings.push(exact(none.of, s.id, s.first, g.w, g.h, g.x, g.y));
  return rings.filter((r) => r.length > 2);
}

const roomy = (b: Box, cell: number, by: number): Grid => gridOver([b[0] - by - cell * 6, b[1] - by - cell * 6, b[2] + by + cell * 6, b[3] + by + cell * 6], cell);
const count = (a: Uint8Array) => a.reduce((n, v) => n + v, 0);
const both = (a: Uint8Array, b: Uint8Array) => a.reduce((n, v, i) => n + (v & b[i]), 0);

const MOST = 1000;
/** A new border as it should be saved, or null when nothing is left of it. */
export function fitBorder(line: number[][] | Shape, o: FitOptions): Shape | null {
  const drawn = Array.isArray(line) ? [line] : ringsOf(line);
  if (drawn[0].length < 3) return null;
  let box = drawn.map(boxOf).reduce(join);
  const wide = Math.max(box[2] - box[0], box[3] - box[1]);
  if (!(wide > 0)) return null;
  // What each neighbor is to the new area: around it, inside it, or beside it.
  const rough = gridOver(box, Math.max(wide / 300, 0.05));
  const mine = fillRings(drawn, rough);
  const size = count(mine);
  if (!size) return null;
  const around: MapBorder[] = [];
  const inside: MapBorder[] = [];
  const beside: MapBorder[] = [];
  const room: Box = [box[0] - o.reach * 2, box[1] - o.reach * 2, box[2] + o.reach * 2, box[3] + o.reach * 2];
  for (const b of o.others) {
    if (!meet(borderBox(b), room)) continue;
    const shared = both(fillRings(ringsOf(b), rough), mine);
    if (shared / size > 0.8) around.push(b);
    else if ((shared * rough.cell ** 2) / Math.max(1e-6, borderArea(b)) > 0.8) inside.push(b);
    else beside.push(b);
  }
  for (const b of inside) box = join(box, borderBox(b));

  const cell = Math.max((Math.max(box[2] - box[0], box[3] - box[1]) + o.reach * 4) / MOST, o.reach / 14, 0.1);
  const g = roomy(box, cell, o.reach * 2);
  const area = fillRings(drawn, g);
  const may = new Uint8Array(area.length).fill(1);
  for (const b of inside) fillRings(ringsOf(b), g).forEach((v, i) => v && (area[i] = 1));
  for (const b of around) fillRings(ringsOf(b), g).forEach((v, i) => !v && (may[i] = 0));
  for (const b of beside) fillRings(ringsOf(b), g).forEach((v, i) => v && (may[i] = 0));
  const land = landOn(g, o);
  for (let i = 0; i < area.length; i++) area[i] &= may[i];
  takeStrips(area, may.map((v, i) => v & land[i]), land, g, o.reach);
  if (o.coast) overCoast(area, land, (i) => may[i], g);

  const lines = new Lines(cell * 3.6);
  for (const b of [...beside, ...around, ...inside]) for (const r of ringsOf(b)) lines.add(r);
  for (const r of drawn) lines.add(r);
  const rings = outlines(area, land, g, lines, Math.max(o.reach ** 2 * 4, size * rough.cell ** 2 * 0.02));
  return rings.length && borderArea(shapeOf(rings)) > size * rough.cell ** 2 * 0.02 ? shapeOf(rings) : null;
}

/** Fine enough for what was drawn, however large the border is. */
const fine = (box: Box, line: Box, reach: number): number =>
  Math.max(Math.max(box[2] - box[0], box[3] - box[1]) / 2400, Math.min(Math.max(line[2] - line[0], line[3] - line[1]) / 250, reach / 5), 0.1);

/**
 * Adds a drawn shape to a border or takes it away. Returns every border that is different then; null
 * for one that has nothing left.
 *
 * Adding: neighbors give up the land that was taken, and a larger border around this one grows with
 * it. Taking away changes only this border.
 */
export function reshapeBorder(target: MapBorder, line: number[][], how: 'add' | 'cut', o: Pick<FitOptions, 'isLand' | 'others' | 'reach'>): Map<string, Shape | null> {
  const changed = new Map<string, Shape | null>();
  const coast = target.coast === true;
  const drawn = boxOf(line);
  const old = ringsOf(target);
  const box = join(borderBox(target), drawn);
  const g = roomy(box, fine(box, drawn, o.reach), o.reach * 2);
  const was = fillRings(old, g);
  const shape = fillPolygon(line, g);
  const land = landOn(g, { coast, isLand: o.isLand });
  const least = o.reach ** 2 * 2;
  const lines = new Lines(g.cell * 3.6);
  for (const r of old) lines.add(r);

  if (how === 'cut') {
    const gone = shape.map((v, i) => v & was[i]);
    if (!count(gone)) return changed;
    takeStrips(gone, was.map((v, i) => v & land[i]), land, g, o.reach);
    const left = was.map((v, i) => v & (gone[i] ? 0 : 1));
    // Water that belonged to the land that is gone.
    if (coast) {
      const dry = left.map((v, i) => v & land[i]);
      const wet = left.map((v, i) => v & (land[i] ? 0 : 1));
      const near = distance(dry.map((v) => (v ? 0 : 1)), g.w, g.h);
      const lost = distance(gone.map((v, i) => (v && land[i] ? 0 : 1)), g.w, g.h);
      for (let i = 0; i < left.length; i++) if (wet[i] && lost[i] < near[i]) left[i] = 0;
    }
    lines.add(line);
    const rings = outlines(left, land, g, lines, least);
    changed.set(target.id, rings.length ? shapeOf(rings) : null);
    return changed;
  }

  const added = shape.map((v, i) => v & (was[i] ? 0 : 1));
  if (!count(added)) return changed;
  takeStrips(added, land.map((v, i) => v & (was[i] ? 0 : 1)), land, g, o.reach);
  if (coast) overCoast(added, land, (i) => (was[i] ? 0 : 1), g);
  const now = was.map((v, i) => v | added[i]);
  const near = o.others.filter((b) => b.id !== target.id && meet(borderBox(b), [box[0] - o.reach * 2, box[1] - o.reach * 2, box[2] + o.reach * 2, box[3] + o.reach * 2]));
  for (const b of near) for (const r of ringsOf(b)) lines.add(r);
  lines.add(line);
  const rings = outlines(now, land, g, lines, least);
  if (!rings.length) return changed;
  changed.set(target.id, shapeOf(rings));

  const mine = count(was.map((v, i) => v & land[i])) || 1;
  for (const b of near) {
    const theirs = fillRings(ringsOf(b), g);
    const taken = both(theirs, added);
    const holds = both(theirs, was.map((v, i) => v & land[i])) / mine > 0.8;
    if (holds ? !added.some((v, i) => v && land[i] && !theirs[i]) : taken < 6) continue;
    const all = holds ? 1 : borderArea(b) / g.cell ** 2;
    // A part of this border stays one, and a neighbor that is swallowed whole becomes one.
    if (!holds && (both(theirs, was) / all > 0.8 || both(theirs, now) / all > 0.98)) continue;
    const room = holds ? join(borderBox(b), drawn) : borderBox(b);
    const h = roomy(room, fine(room, drawn, o.reach), o.reach);
    const next = fillRings(ringsOf(b), h);
    const mineNow = fillRings(rings, h);
    const mineWas = fillRings(old, h);
    for (let i = 0; i < next.length; i++) next[i] = holds ? next[i] | mineNow[i] : next[i] && !(mineNow[i] && !mineWas[i]) ? 1 : 0;
    const ground = landOn(h, { coast: b.coast === true, isLand: o.isLand });
    const edges = new Lines(h.cell * 3.6);
    for (const r of rings) edges.add(r);
    for (const r of ringsOf(b)) edges.add(r);
    const theirRings = outlines(next, ground, h, edges, least);
    if (theirRings.length) changed.set(b.id, shapeOf(theirRings));
  }
  return changed;
}
