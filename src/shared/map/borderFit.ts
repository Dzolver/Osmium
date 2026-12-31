/**
 * Makes a drawn outline fit its surroundings (0.39): up to the coast, and up to borders that are
 * already there instead of across them. Works on a small grid, then puts the edge back on the exact
 * lines it came from. Pure.
 */
import { distance, polygonArea, simplify, type Pt } from './mapMath';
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
const meet = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

export interface Grid {
  x: number;
  y: number;
  cell: number;
  w: number;
  h: number;
}
export const gridOver = (b: Box, cell: number): Grid => ({ x: b[0], y: b[1], cell, w: Math.max(1, Math.ceil((b[2] - b[0]) / cell)), h: Math.max(1, Math.ceil((b[3] - b[1]) / cell)) });

/** 1 where the middle of a cell is inside the shape. */
export function fillPolygon(p: readonly number[][], g: Grid): Uint8Array {
  const out = new Uint8Array(g.w * g.h);
  const rows: number[][] = Array.from({ length: g.h }, () => []);
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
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

/** Finds the closest spot on many lines quickly. */
export class Lines {
  private readonly cells = new Map<string, number[]>();
  private readonly segs: number[][] = [];
  constructor(private readonly size: number) {}
  add(p: readonly number[][], closed = true): this {
    for (let i = closed ? 0 : 1, j = closed ? p.length - 1 : 0; i < p.length; j = i++) {
      const [a, b] = [p[j], p[i]];
      const n = this.segs.push([a[0], a[1], b[0], b[1]]) - 1;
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
  near(x: number, y: number, far: number): Pt | null {
    let best: Pt | null = null;
    let d = far * far;
    const cx = Math.floor(x / this.size);
    const cy = Math.floor(y / this.size);
    for (let j = cy - 1; j <= cy + 1; j++)
      for (let i = cx - 1; i <= cx + 1; i++)
        for (const n of this.cells.get(`${i}:${j}`) ?? []) {
          const [ax, ay, bx, by] = this.segs[n];
          const l = (bx - ax) ** 2 + (by - ay) ** 2;
          const t = l ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l)) : 0;
          const px = ax + (bx - ax) * t;
          const py = ay + (by - ay) * t;
          const e = (px - x) ** 2 + (py - y) ** 2;
          if (e <= d) (d = e), (best = [px, py]);
        }
    return best;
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

const MOST = 1000;
/** The outline as it should be saved, or null when nothing is left of it. */
export function fitBorder(line: readonly number[][], o: FitOptions): number[][] | null {
  if (line.length < 3) return null;
  let box = boxOf(line);
  const wide = Math.max(box[2] - box[0], box[3] - box[1]);
  if (!(wide > 0)) return null;
  // What each neighbor is to the new area: around it, inside it, or beside it.
  const rough = gridOver(box, Math.max(wide / 300, 0.05));
  const mine = fillPolygon(line, rough);
  const size = mine.reduce((a, b) => a + b, 0);
  if (!size) return null;
  const around: MapBorder[] = [];
  const inside: MapBorder[] = [];
  const beside: MapBorder[] = [];
  const room: Box = [box[0] - o.reach * 2, box[1] - o.reach * 2, box[2] + o.reach * 2, box[3] + o.reach * 2];
  for (const b of o.others) {
    if (b.p.length < 3 || !meet(boxOf(b.p), room)) continue;
    const it = fillPolygon(b.p, rough);
    let both = 0;
    for (let i = 0; i < it.length; i++) both += it[i] & mine[i];
    if (both / size > 0.8) around.push(b);
    else if ((both * rough.cell ** 2) / Math.max(1e-6, polygonArea(b.p)) > 0.8) inside.push(b);
    else beside.push(b);
  }
  for (const b of inside) {
    const c = boxOf(b.p);
    box = [Math.min(box[0], c[0]), Math.min(box[1], c[1]), Math.max(box[2], c[2]), Math.max(box[3], c[3])];
  }

  const cell = Math.max((Math.max(box[2] - box[0], box[3] - box[1]) + o.reach * 4) / MOST, o.reach / 14, 0.1);
  const pad = o.reach * 2 + cell * 6;
  const g = gridOver([box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad], cell);
  const n = g.w * g.h;
  const area = fillPolygon(line, g);
  const may = new Uint8Array(n).fill(1);
  for (const b of inside) fillPolygon(b.p, g).forEach((v, i) => v && (area[i] = 1));
  for (const b of around) fillPolygon(b.p, g).forEach((v, i) => !v && (may[i] = 0));
  for (const b of beside) fillPolygon(b.p, g).forEach((v, i) => v && (may[i] = 0));
  const land = new Uint8Array(n).fill(1);
  if (o.coast) for (let y = 0, i = 0; y < g.h; y++) for (let x = 0; x < g.w; x++, i++) land[i] = o.isLand(g.x + (x + 0.5) * cell, g.y + (y + 0.5) * cell) ? 1 : 0;
  for (let i = 0; i < n; i++) area[i] &= may[i];

  if (o.reach > 0) {
    // Free land beside the area that is too narrow to be meant: it has no spot far from every edge.
    const free = new Uint8Array(n);
    for (let i = 0; i < n; i++) free[i] = may[i] && land[i] && !area[i] ? 1 : 0;
    const r = o.reach / cell;
    const deep = distance(free, g.w, g.h);
    const core = new Uint8Array(n);
    for (let i = 0; i < n; i++) core[i] = deep[i] > r ? 0 : 1;
    const toCore = distance(core, g.w, g.h);
    const away = new Uint8Array(n);
    for (let i = 0; i < n; i++) away[i] = area[i] && land[i] ? 0 : 1;
    const toArea = distance(away, g.w, g.h);
    const strip = new Uint8Array(n);
    for (let i = 0; i < n; i++) strip[i] = free[i] && toCore[i] > r + 1 && toArea[i] <= 2.4 * r + 1 ? 1 : 0;
    // Only what touches the area.
    const all = parts(strip, g.w, g.h);
    const touch = new Uint8Array(all.sizes.length + 1);
    for (let i = 0; i < n; i++)
      if (strip[i] && ((i % g.w && area[i - 1]) || (i % g.w < g.w - 1 && area[i + 1]) || (i >= g.w && area[i - g.w]) || (i < n - g.w && area[i + g.w]))) touch[all.of[i]] = 1;
    for (let i = 0; i < n; i++) if (strip[i] && touch[all.of[i]]) area[i] = 1;
  }
  if (o.coast) {
    // A little out to sea, so that the coast itself is inside.
    const away = new Uint8Array(n);
    for (let i = 0; i < n; i++) away[i] = area[i] && land[i] ? 0 : 1;
    const d = distance(away, g.w, g.h);
    for (let i = 0; i < n; i++) if (!land[i] && may[i] && d[i] <= 3.5) area[i] = 1;
  }

  const found = parts(area, g.w, g.h);
  if (!found.sizes.length) return null;
  const { id, first, n: cells } = found.sizes[0];
  if (cells < 12) return null;
  const ring = relaxRing(outline(found.of, id, first, g.w, g.h).map((q) => [g.x + q.x * cell, g.y + q.y * cell]), 2);
  const far = cell * 1.8;
  const theirs = new Lines(far * 2);
  for (const b of [...beside, ...around, ...inside]) theirs.add(b.p);
  const drawn = new Lines(far * 2).add(line);
  const exact = ring.map(([x, y]): number[] => theirs.near(x, y, far) ?? drawn.near(x, y, far) ?? [x, y]);
  const out = simplify([...exact, exact[0]], Math.min(1, cell * 0.35)).slice(0, -1);
  return out.length < 3 || polygonArea(out) < size * rough.cell ** 2 * 0.02 ? null : out;
}
