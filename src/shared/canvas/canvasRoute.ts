/** Arrow paths for the moodboard: right angles, around other cards, with as few bends as possible. */
import type { CanvasEdge, CanvasNode, CanvasSide } from '../types';
import type { Box } from './canvasDoc';

export interface Pt {
  x: number;
  y: number;
}

export const SIDES: readonly CanvasSide[] = ['left', 'right', 'top', 'bottom'];
export const SIDE_DIR: Record<CanvasSide, readonly [number, number]> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
export const OPPOSITE: Record<CanvasSide, CanvasSide> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };

/** How far an arrow goes straight out of a card, and how close it may pass another. */
const STUB = 24;
const CLEAR = 14;
const BEND = 60;
const MAX_OBSTACLES = 24;

export const portOf = (n: Box, side: CanvasSide): Pt => ({
  x: side === 'left' ? n.x : side === 'right' ? n.x + n.width : n.x + n.width / 2,
  y: side === 'top' ? n.y : side === 'bottom' ? n.y + n.height : n.y + n.height / 2,
});

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
export const toward = (a: Pt, b: Pt, d: number): Pt => {
  const l = dist(a, b) || 1;
  return { x: a.x + ((b.x - a.x) * d) / l, y: a.y + ((b.y - a.y) * d) / l };
};

export function nearestSide(n: Box, p: Pt): CanvasSide {
  return [...SIDES].sort((a, b) => dist(portOf(n, a), p) - dist(portOf(n, b), p))[0];
}

/** The side of something at the end of a free arrow that faces its start. */
export function facingSide(from: Pt, to: Pt): CanvasSide {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'left' : 'right') : dy > 0 ? 'top' : 'bottom';
}

/** Drop repeated points and those in the middle of a straight line. */
function simplify(points: Pt[]): Pt[] {
  const out: Pt[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = out[out.length - 1];
    const b = points[i];
    const c = points[i + 1];
    if (a.x === b.x && a.y === b.y) continue;
    if (c && ((a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y))) continue;
    out.push(b);
  }
  return out.length > 1 ? out : [points[0], points[points.length - 1]];
}

export function routeElbow(p: Pt, fromSide: CanvasSide, q: Pt, toSide: CanvasSide, obstacles: readonly Box[]): Pt[] {
  const [ax, ay] = SIDE_DIR[fromSide];
  const [bx, by] = SIDE_DIR[toSide];
  const a: Pt = { x: p.x + ax * STUB, y: p.y + ay * STUB };
  const b: Pt = { x: q.x + bx * STUB, y: q.y + by * STUB };
  // [left, top, right, bottom] with room around, except where an arrow has to start or end.
  const inside = (o: number[], z: Pt) => z.x > o[0] && z.x < o[2] && z.y > o[1] && z.y < o[3];
  const boxes = obstacles
    .map((o) => [o.x - CLEAR, o.y - CLEAR, o.x + o.width + CLEAR, o.y + o.height + CLEAR])
    .filter((o) => !inside(o, a) && !inside(o, b));

  const lines = (v: number[]) => [...new Set(v)].sort((m, n) => m - n);
  const xs = lines([a.x, b.x, (a.x + b.x) / 2, ...boxes.flatMap((o) => [o[0] - 8, o[2] + 8])]);
  const ys = lines([a.y, b.y, (a.y + b.y) / 2, ...boxes.flatMap((o) => [o[1] - 8, o[3] + 8])]);
  const w = xs.length;
  const h = ys.length;
  const free = (x1: number, y1: number, x2: number, y2: number) => {
    const l = Math.min(x1, x2);
    const r = Math.max(x1, x2);
    const t = Math.min(y1, y2);
    const bt = Math.max(y1, y2);
    for (const o of boxes) if (r > o[0] && l < o[2] && bt > o[1] && t < o[3]) return false;
    return true;
  };

  // Shortest path over (crossing, direction), where each bend costs extra. Directions pair up as
  // left/right and up/down, so `d ^ 1` is the way back.
  const cost = new Float64Array(w * h * 4).fill(Infinity);
  const from = new Int32Array(w * h * 4).fill(-1);
  const heap: Array<[number, number]> = [];
  const push = (c: number, s: number) => {
    let i = heap.push([c, s]) - 1;
    while (i) {
      const up = (i - 1) >> 1;
      if (heap[up][0] <= heap[i][0]) break;
      [heap[i], heap[up]] = [heap[up], heap[i]];
      i = up;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ; ) {
        let k = 2 * i + 1;
        if (k >= heap.length) break;
        if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++;
        if (heap[i][0] <= heap[k][0]) break;
        [heap[i], heap[k]] = [heap[k], heap[i]];
        i = k;
      }
    }
    return top;
  };
  const start = (xs.indexOf(a.x) + w * ys.indexOf(a.y)) * 4 + SIDES.indexOf(fromSide);
  const goal = xs.indexOf(b.x) + w * ys.indexOf(b.y);
  const last = SIDES.indexOf(OPPOSITE[toSide]);
  cost[start] = 0;
  push(0, start);
  let best = Infinity;
  let end = -1;
  while (heap.length) {
    const [c, s] = pop();
    if (c >= best) break;
    if (c > cost[s]) continue;
    const v = s >> 2;
    const d = s & 3;
    if (v === goal && (d ^ 1) !== last) {
      const total = c + (d === last ? 0 : BEND);
      if (total < best) {
        best = total;
        end = s;
      }
    }
    const ix = v % w;
    const iy = (v / w) | 0;
    for (let k = 0; k < 4; k++) {
      if (k === (d ^ 1)) continue;
      const jx = ix + SIDE_DIR[SIDES[k]][0];
      const jy = iy + SIDE_DIR[SIDES[k]][1];
      if (jx < 0 || jy < 0 || jx >= w || jy >= h || !free(xs[ix], ys[iy], xs[jx], ys[jy])) continue;
      const t = (jx + w * jy) * 4 + k;
      const total = c + Math.abs(xs[jx] - xs[ix]) + Math.abs(ys[jy] - ys[iy]) + (k === d ? 0 : BEND);
      if (total < cost[t]) {
        cost[t] = total;
        from[t] = s;
        push(total, t);
      }
    }
  }
  const mid: Pt[] = [];
  if (end >= 0) for (let s = end; s >= 0; s = from[s]) mid.unshift({ x: xs[(s >> 2) % w], y: ys[((s >> 2) / w) | 0] });
  else mid.push(a, ax ? { x: b.x, y: a.y } : { x: a.x, y: b.y }, b);
  return simplify([p, ...mid, q]);
}

/** Has straight sides, so an arrow may start a little off the middle. */
const flatSided = (n: CanvasNode) => n.type !== 'text' || !['decision', 'ellipse', 'pill'].includes(n.shape ?? '');

/** Room between the tip of an arrow and the card it points to. */
const GAP = 5;

/** Paths are remembered: only arrows whose cards (or cards in the way) moved are worked out again. */
export class EdgeRouter {
  private cache = new Map<string, { key: string; points: Pt[]; edge: CanvasEdge; a: CanvasNode; b: CanvasNode; solid: readonly CanvasNode[] }>();

  route(edge: CanvasEdge, nodes: ReadonlyMap<string, CanvasNode>, solid: readonly CanvasNode[]): Pt[] | null {
    const a = nodes.get(edge.fromNode);
    const b = nodes.get(edge.toNode);
    if (!a || !b) return null;
    const hit = this.cache.get(edge.id);
    if (hit && hit.edge === edge && hit.a === a && hit.b === b && hit.solid === solid) return hit.points;
    const off = (side: CanvasSide, end: boolean, p: Pt): Pt =>
      end ? { x: p.x + SIDE_DIR[side][0] * GAP, y: p.y + SIDE_DIR[side][1] * GAP } : p;
    const p = off(edge.fromSide, edge.fromEnd === 'arrow', portOf(a, edge.fromSide));
    const q = off(edge.toSide, edge.toEnd !== 'none', portOf(b, edge.toSide));
    if (edge.path) return [p, q];
    // Cards that are nearly in line get a straight arrow instead of one with a small kink.
    if (edge.toSide === OPPOSITE[edge.fromSide]) {
      const [dx, dy] = SIDE_DIR[edge.fromSide];
      const ahead = (q.x - p.x) * dx + (q.y - p.y) * dy;
      const across = dx ? 'y' : 'x';
      const off = Math.abs(q[across] - p[across]);
      const half = Math.min(...[a, b].map((n) => (dx ? n.height : n.width))) / 2;
      if (ahead > 12 && off > 0 && off <= Math.min(18, half / 2)) {
        // The end on a straight side moves; a corner or curve keeps its middle.
        if (flatSided(a) && flatSided(b)) p[across] = q[across] = (p[across] + q[across]) / 2;
        else if (flatSided(b)) q[across] = p[across];
        else if (flatSided(a)) p[across] = q[across];
      }
    }
    const pad = STUB * 3;
    const l = Math.min(p.x, q.x, a.x, b.x) - pad;
    const r = Math.max(p.x, q.x, a.x + a.width, b.x + b.width) + pad;
    const t = Math.min(p.y, q.y, a.y, b.y) - pad;
    const bt = Math.max(p.y, q.y, a.y + a.height, b.y + b.height) + pad;
    let near = solid.filter((n) => n !== a && n !== b && n.x < r && n.x + n.width > l && n.y < bt && n.y + n.height > t);
    if (near.length > MAX_OBSTACLES) {
      const c = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      const far = (n: CanvasNode) => dist({ x: n.x + n.width / 2, y: n.y + n.height / 2 }, c);
      near = near.sort((m, n) => far(m) - far(n)).slice(0, MAX_OBSTACLES);
    }
    const ends = a === b ? [a] : [a, b];
    const all = [...ends.filter((n) => n.type !== 'group'), ...near];
    let key = `${p.x},${p.y},${edge.fromSide},${q.x},${q.y},${edge.toSide}`;
    for (const n of all) key += `;${n.x},${n.y},${n.width},${n.height}`;
    const points = hit?.key === key ? hit.points : routeElbow(p, edge.fromSide, q, edge.toSide, all);
    this.cache.set(edge.id, { key, points, edge, a, b, solid });
    return points;
  }

  /** Forget arrows that are gone. */
  keep(ids: ReadonlySet<string>): void {
    for (const id of this.cache.keys()) if (!ids.has(id)) this.cache.delete(id);
  }
}

const n1 = (v: number) => Math.round(v * 10) / 10;

/** Corners with a small radius. */
export function roundedPath(points: readonly Pt[], radius = 10): string {
  let d = `M${n1(points[0].x)} ${n1(points[0].y)}`;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const c = points[i + 1];
    if (!c) {
      d += `L${n1(b.x)} ${n1(b.y)}`;
      break;
    }
    const k = Math.min(radius, dist(a, b) / 2, dist(b, c) / 2);
    const u = toward(b, a, k);
    const v = toward(b, c, k);
    d += `L${n1(u.x)} ${n1(u.y)}Q${n1(b.x)} ${n1(b.y)} ${n1(v.x)} ${n1(v.y)}`;
  }
  return d;
}

export interface EdgeDrawing {
  /** The line, ending inside the arrowheads. */
  line: string;
  /** Triangles to fill. */
  heads: [Pt, Pt, Pt][];
  /** Where the label goes. */
  label: Pt;
  width: number;
}

const bezier = (p: Pt, c1: Pt, c2: Pt, q: Pt, t: number): Pt => {
  const m = 1 - t;
  const f = (a: number, b: number, c: number, d: number) => m * m * m * a + 3 * m * m * t * b + 3 * m * t * t * c + t * t * t * d;
  return { x: f(p.x, c1.x, c2.x, q.x), y: f(p.y, c1.y, c2.y, q.y) };
};

/** What to draw for an arrow along `points`. */
export function drawEdge(edge: Pick<CanvasEdge, 'path' | 'thick' | 'fromEnd' | 'toEnd' | 'fromSide' | 'toSide'>, points: readonly Pt[]): EdgeDrawing {
  const width = edge.thick ? 4 : 2.25;
  const size = width * 2.6 + 7;
  const p = points[0];
  const q = points[points.length - 1];
  const heads: [Pt, Pt, Pt][] = [];
  /** Adds the head at `tip` coming from `prev`; returns where the line stops. */
  const head = (tip: Pt, prev: Pt): Pt => {
    const l = dist(tip, prev) || 1;
    const z = Math.min(size, l * 0.9);
    const ux = (tip.x - prev.x) / l;
    const uy = (tip.y - prev.y) / l;
    const base = { x: tip.x - ux * z, y: tip.y - uy * z };
    const s = size * 0.52;
    heads.push([tip, { x: base.x - uy * s, y: base.y + ux * s }, { x: base.x + uy * s, y: base.y - ux * s }]);
    return { x: tip.x - ux * z * 0.85, y: tip.y - uy * z * 0.85 };
  };
  if (edge.path === 'curve') {
    const reach = Math.min(240, Math.max(48, dist(p, q) * 0.45));
    const c1 = { x: p.x + SIDE_DIR[edge.fromSide][0] * reach, y: p.y + SIDE_DIR[edge.fromSide][1] * reach };
    const c2 = { x: q.x + SIDE_DIR[edge.toSide][0] * reach, y: q.y + SIDE_DIR[edge.toSide][1] * reach };
    const a = edge.fromEnd === 'arrow' ? head(p, c1) : p;
    const b = edge.toEnd !== 'none' ? head(q, c2) : q;
    return {
      line: `M${n1(a.x)} ${n1(a.y)}C${n1(c1.x)} ${n1(c1.y)} ${n1(c2.x)} ${n1(c2.y)} ${n1(b.x)} ${n1(b.y)}`,
      heads,
      label: bezier(p, c1, c2, q, 0.5),
      width,
    };
  }
  const pts = [...points];
  if (edge.toEnd !== 'none') pts[pts.length - 1] = head(q, points[points.length - 2]);
  if (edge.fromEnd === 'arrow') pts[0] = head(p, points[1]);
  // On a bent arrow the label sits past the middle, so labels of arrows that start together don't meet.
  let go = points.slice(1).reduce((t, b, i) => t + dist(points[i], b), 0) * (points.length > 2 ? 0.62 : 0.5);
  let label = p;
  for (let i = 1; i < points.length; i++) {
    const l = dist(points[i - 1], points[i]);
    if (go <= l) {
      label = toward(points[i - 1], points[i], go);
      break;
    }
    go -= l;
  }
  return { line: roundedPath(pts), heads, label, width };
}
