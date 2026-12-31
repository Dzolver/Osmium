/**
 * Everything on a map that is drawn with the pen (0.30): rivers, roads, walls, borders, stamps and
 * what grows on the paint. Drawn in tiles that are kept, so moving around a full map stays fast.
 */
import { borderArea, borderBox, fillRings, gridOver, insideBorder, Lines, outline, parts, relaxRing, ringsOf, type Box, type Shape } from '../../shared/map/borderFit';
import { hash, resample } from '../../shared/map/mapMath';
import { type MapBorder, type MapStamp, type RoadKind } from '../../shared/map/mapTypes';
import { isNotation, notationReach } from '../../shared/map/notations';
import { standIn } from '../../shared/map/stamps';
import type { Growth, World } from '../../shared/map/world';
import type { MapView2D } from './paint';
import { stamps } from './stampStore';
import { borderInk, styleOf, STYLES, type StyleLook } from './styles';

const TILE = 512;
/** x, y, width, number along the line. */
type P = number[];
type Ctx = CanvasRenderingContext2D;

/** The parts of a world the pen needs; the samples in the tool panel make their own. */
export type Drawable = Pick<World, 'w' | 'h' | 'rivers' | 'roads' | 'bridges' | 'ink' | 'borders' | 'stamps' | 'settings' | 'isLand' | 'growth' | 'downhill'> & { cell?: number };

/** What a border looks like next to the coast and to other borders. */
interface Shore {
  /** Along the coast. */
  coast: Array<{ p: number[][] }>;
  /** The land inside, to keep the wash off the water. */
  land: number[][][];
}
interface Edge extends Shore {
  /** Lines of borders drawn before this one. */
  drawn: Lines | null;
  /** Areas before this one with a line along their coast. */
  shores: Array<{ box: Box; b: Shape }>;
}
/** Closer than this to an earlier border, both have the same line. */
const SAME = 2.5;

const wob = (i: number, s: number, c: number) => {
  const u = i / c;
  const a = Math.floor(u);
  const f = u - a;
  const t = f * f * (3 - 2 * f);
  return hash(a, s) * (1 - t) + hash(a + 1, s) * t;
};

/** A pen line that runs dry: thin bristles side by side, each skipping the paper now and then. */
export function pen(ctx: Ctx, p: P[], w: number, dry: number, seed: number, unit: number, taper = 0): void {
  const nb = Math.max(1, Math.min(5, Math.round(w / unit / 1.05)));
  const n = p.length;
  if (n < 2) return;
  ctx.lineWidth = Math.max(unit * 0.9, (w / nb) * 1.25);
  ctx.beginPath();
  for (let b = 0; b < nb; b++) {
    const off = ((b + 0.5) / nb - 0.5) * w;
    let on = false;
    for (let i = 0; i < n; i++) {
      const a = p[Math.max(0, i - 1)];
      const c = p[Math.min(n - 1, i + 1)];
      const dx = c[0] - a[0];
      const dy = c[1] - a[1];
      const l = Math.hypot(dx, dy) || 1;
      const id = p[i][3] ?? i;
      const thin = 0.62 + 0.5 * wob(id, seed + 7, 11);
      const end = taper ? Math.min(1, Math.min(i, n - 1 - i) / (n * taper) + 0.15) : 1;
      const o = off * thin * end + (wob(id, seed + 3, 4) - 0.5) * unit * 0.9;
      const wet = 0.55 * wob(id * 1.7, seed + b * 31, 2.2) + 0.45 * wob(id, seed + b * 17 + 5, 9) > dry * (0.62 + Math.abs(off / (w || 1)) * 0.9);
      if (!wet) {
        on = false;
        continue;
      }
      const x = p[i][0] - (dy / l) * o;
      const y = p[i][1] + (dx / l) * o;
      if (on) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
      on = true;
    }
  }
  ctx.stroke();
}

const ROAD: Record<RoadKind, number> = { highway: 5.4, road: 3.1, street: 6.4, track: 2, trail: 1.6, sea: 1.8, wall: 3 };
/** Each border color has its own rhythm of strokes (on, off, …), so they can be told apart without color. */
const BORDER_DASH = [[5, 2], [2, 2], [7, 2, 1, 2], [3, 3], [1, 2], [9, 2]];

/** The same line moved to one side. */
const beside = (c: P[], by: (q: P) => number): P[] =>
  c.map((q, i) => {
    const n = c[Math.min(c.length - 1, i + 1)];
    const b = c[Math.max(0, i - 1)];
    const dx = n[0] - b[0];
    const dy = n[1] - b[1];
    const l = Math.hypot(dx, dy) || 1;
    const w = by(q);
    return [q[0] - (dy / l) * w, q[1] + (dx / l) * w, 0, q[3]];
  });

function cut(p: P[], x0: number, y0: number, x1: number, y1: number): P[][] {
  const out: P[][] = [];
  let run: P[] | null = null;
  for (let i = 0; i < p.length; i++) {
    const q = p[i];
    if (q[0] > x0 && q[0] < x1 && q[1] > y0 && q[1] < y1) {
      if (!run) {
        run = i ? [p[i - 1]] : [];
        out.push(run);
      }
      run.push(q);
    } else if (run) {
      run.push(q);
      run = null;
    }
  }
  return out;
}
const trace = (ctx: Ctx, c: P[]) => c.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));

interface Tile {
  c: HTMLCanvasElement;
  lv: number;
  s: number;
  x: number;
  y: number;
  m: number;
  used: number;
  old: boolean;
}
type Thing = { y: number; x: number; n: string; v: number; z: number; f?: boolean; c?: number; a?: number } | { y: number; a: P; b: P; i: number };

let blue: HTMLCanvasElement | null = null;
/** Blue as it dries on paper: uneven, a little paler in places. */
function water(ctx: Ctx, s: number): CanvasPattern {
  if (!blue) {
    blue = document.createElement('canvas');
    blue.width = blue.height = 256;
    const x = blue.getContext('2d')!;
    const d = x.createImageData(256, 256);
    for (let j = 0; j < 256; j++)
      for (let i = 0; i < 256; i++) {
        let v = 0;
        for (const [q, a] of [[64, 0.55], [16, 0.3], [4, 0.35]]) {
          const n = 256 / q;
          const X = i / q;
          const Y = j / q;
          const I = Math.floor(X);
          const J = Math.floor(Y);
          const t = X - I;
          const r = Y - J;
          const h = (u: number, w: number) => hash(u % n, w % n, q);
          const e = t * t * (3 - 2 * t);
          const f = r * r * (3 - 2 * r);
          v += a * ((h(I, J) * (1 - e) + h(I + 1, J) * e) * (1 - f) + (h(I, J + 1) * (1 - e) + h(I + 1, J + 1) * e) * f - 0.5);
        }
        d.data.set([158 + v * 46, 180 + v * 34, 178 + v * 26, 255], (j * 256 + i) * 4);
      }
    x.putImageData(d, 0, 0);
  }
  const p = ctx.createPattern(blue, 'repeat')!;
  p.setTransform(new DOMMatrix().scale(1 / s));
  return p;
}

export class Ink {
  private map!: Drawable;
  private tiles = new Map<string, Tile>();
  private lines = new Map<object, Record<number, P[]>>();
  private edges = new Map<MapBorder, Edge>();
  /** By outline, so that a new name or color needs no new shore. */
  private shoresOf = new WeakMap<number[][], Shore>();
  private sorted: MapStamp[] = [];
  private clock = 0;
  /** Draw the borders. */
  borders = true;
  private look: StyleLook = STYLES.ink;
  get tileCount(): number {
    return this.tiles.size;
  }

  setMap(m: Drawable): void {
    this.map = m;
    this.tiles.clear();
    this.lines.clear();
    this.edges.clear();
    this.shoresOf = new WeakMap();
    this.sort();
  }
  sort(): void {
    this.sorted = [...this.map.stamps].sort((a, b) => a.y - b.y);
  }
  /** One more stamp, without sorting all of them again. */
  insert(s: MapStamp): void {
    let a = 0;
    let b = this.sorted.length;
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.sorted[m].y < s.y) a = m + 1;
      else b = m;
    }
    this.sorted.splice(a, 0, s);
  }
  /** Forget what was drawn in a part of the map (or all of it). */
  dirty(x0 = -1e9, y0 = -1e9, x1 = 1e9, y1 = 1e9): void {
    for (const t of this.tiles.values()) {
      const s = TILE / t.s;
      const m = 130 * t.m * this.map.settings.sym;
      if (t.x * s < x1 + m && (t.x + 1) * s > x0 - m && t.y * s < y1 + m && (t.y + 1) * s > y0 - m * 1.6) t.old = true;
    }
  }
  /** Something else to draw: everywhere, or only in some parts of the map. */
  changed(areas?: ReadonlyArray<readonly [number, number, number, number]>, sameLand = false): void {
    this.lines.clear();
    this.edges.clear();
    if (!sameLand) this.shoresOf = new WeakMap();
    this.sort();
    if (areas) for (const a of areas) this.dirty(...a);
    else this.dirty();
  }
  static lod(z: number): number {
    return Math.max(1, (0.72 / z) ** 0.84);
  }

  /** Lines get the same points for every tile, so they meet at the seams. */
  private line(o: object, p: number[][], gap: number): P[] {
    const k = Math.round(gap * 4);
    let c = this.lines.get(o);
    if (!c) this.lines.set(o, (c = {}));
    return (c[k] ??= resample(p, gap).map((v, i) => [v[0], v[1], v[2] ?? 0, i]));
  }

  /**
   * Draws the part x0..x1, y0..y1. The context is in map pixels; s = device px and cs = CSS px per map px.
   * `exact`: for a finished picture. Everything at its true size and nothing left out, however small.
   */
  draw(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, s: number, cs: number, exact = false): void {
    const map = this.map;
    this.look = styleOf(map.settings);
    const m = exact ? 1 : Ink.lod(cs);
    const y = map.settings.sym;
    const u = 1 / s;
    const px = s / cs;
    const one = u * px;
    const g = 60 * m * y;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.imageSmoothingQuality = 'medium';
    const near = (p: P[]) => cut(p, x0 - g, y0 - g, x1 + g, y1 + g);
    const gap = Math.max(3.5 * one, 4);
    const wm = m ** 0.55;
    // Lines stop just inside the torn edge of the paper.
    const rim = map.w * 0.0045;
    ctx.save();
    ctx.beginPath();
    ctx.rect(rim, rim, map.w - rim * 2, map.h - rim * 2);
    ctx.clip();

    const runs: P[][] = [];
    for (const r of map.rivers) if (r.p[r.p.length - 1][2] >= 2.6 * y * m ** 0.45 || r.k !== 'auto') runs.push(...near(this.line(r, r.p, gap)));
    ctx.strokeStyle = this.look.ink;
    ctx.globalAlpha = 0.82;
    for (const c of runs)
      for (const side of [-1, 1]) {
        const e = beside(c.filter((q) => map.isLand(q[0], q[1])), (q) => q[2] * wm * side);
        pen(ctx, e, 1.9 * one * (side < 0 ? 1.15 : 0.9), side < 0 ? 0.36 : 0.5, 11 + side, one);
      }
    ctx.globalAlpha = 1;
    if (runs.length) ctx.strokeStyle = this.look.river || water(ctx, s);
    for (const c of runs) {
      let out = 0;
      for (let i = 1; i < c.length; i++) {
        // A river ends just behind the coast.
        if (!map.isLand(c[i][0], c[i][1])) {
          out += gap;
          if (out > gap * 1.5) continue;
        } else out = 0;
        ctx.lineWidth = Math.max(c[i][2] * wm * 2 - 0.7 * one, one);
        ctx.beginPath();
        ctx.moveTo(c[i - 1][0], c[i - 1][1]);
        ctx.lineTo(c[i][0], c[i][1]);
        ctx.stroke();
      }
    }

    this.slopes(ctx, x0, y0, x1, y1, one, m, y);
    if (this.borders) for (const b of map.borders) this.border(ctx, b, x0 - g, y0 - g, x1 + g, y1 + g, one, m, y);

    // Roads: first all the edges, then all the surfaces, so that they join up.
    const roads: Array<[RoadKind, P[]]> = [];
    for (const r of map.roads) {
      if (r.k === 'wall' || (m > 3.2 && (r.k === 'street' || r.k === 'trail'))) continue;
      for (const c of near(this.line(r, r.p, gap))) roads.push([r.k, c]);
    }
    const rw = (k: RoadKind) => ROAD[k] * y * m ** 0.62;
    const paved = (k: RoadKind) => k === 'highway' || k === 'road' || k === 'street';
    ctx.strokeStyle = this.look.ink;
    for (const [k, c] of roads)
      if (paved(k))
        for (const side of [-1, 1])
          pen(ctx, beside(c, () => rw(k) * side), Math.max((k === 'highway' ? 1.9 : 1.35) * wm * y ** 0.5, 0.9 * one), k === 'street' ? 0.4 : 0.26, side + 40, one);
    for (const [k, c] of roads) {
      if (!paved(k)) continue;
      ctx.strokeStyle = k === 'street' ? this.look.street : this.look.road;
      ctx.lineWidth = rw(k) * 2 - Math.min(1.2 * one, rw(k) * 0.4);
      ctx.beginPath();
      trace(ctx, c);
      ctx.stroke();
      if (k === 'street' && cs > 0.4) this.cobbles(ctx, c, rw(k), one);
    }
    ctx.fillStyle = ctx.strokeStyle = this.look.ink;
    for (const [k, c] of roads) {
      const w = rw(k);
      if (k === 'track') {
        const on = Math.max(3, Math.round((13 * m ** 0.7 * y) / gap));
        ctx.lineWidth = Math.max(w * 0.95, 1.1 * one);
        ctx.globalAlpha = 0.85;
        this.dashes(ctx, c, [on, Math.round(on * 0.75)]);
        ctx.globalAlpha = 1;
      } else if (k === 'trail' || k === 'sea') {
        const every = Math.max(2, Math.round((11 * m ** 0.8 * y) / gap));
        for (const q of c)
          if (q[3] % every === 0) {
            ctx.beginPath();
            ctx.arc(q[0], q[1], Math.max(w * 0.95, 0.9 * one), 0, 7);
            ctx.fill();
          }
      }
    }

    if (m <= 2.4)
      for (const b of map.bridges) {
        if (b.x < x0 - g || b.x > x1 + g || b.y < y0 - g || b.y > y1 + g) continue;
        const w = rw(b.k) + 2.5 * y;
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.a);
        ctx.fillStyle = this.look.bridge;
        ctx.fillRect(-b.l / 2, -w, b.l, w * 2);
        ctx.strokeStyle = this.look.ink;
        ctx.lineWidth = 2.6 * y ** 0.6;
        ctx.beginPath();
        for (const k of [-1, 1]) {
          ctx.moveTo(-b.l / 2 - 3, k * w);
          ctx.lineTo(b.l / 2 + 3, k * w);
        }
        ctx.stroke();
        ctx.lineWidth = 0.9;
        ctx.globalAlpha = 0.6;
        ctx.beginPath();
        for (let i = -b.l / 2 + 4; i < b.l / 2 - 2; i += 5 * y) {
          ctx.moveTo(i, -w + 2);
          ctx.lineTo(i, w - 2);
        }
        ctx.stroke();
        ctx.restore();
      }

    ctx.strokeStyle = this.look.ink;
    const fine = Math.max(2.4 * one, 2.5);
    for (const k of map.ink) {
      const all = this.line(k, k.p, fine);
      for (const c of near(all)) pen(ctx, c, Math.max(k.w, 1.2 * one), 0.3, 60, one, c.length === all.length ? 0.12 : 0);
    }
    ctx.restore();
    this.things(ctx, x0, y0, x1, y1, s, cs, m, exact);
  }

  /** Short strokes down steep ground, as on old maps: the edge of a plateau, the side of a valley. */
  private slopes(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, one: number, m: number, y: number): void {
    const g = 11 * m * y;
    const least = 0.0068 / y;
    ctx.strokeStyle = this.look.ink;
    ctx.lineCap = 'round';
    const strong: Array<[number, number, number, number]> = [];
    const weak: Array<[number, number, number, number]> = [];
    for (let j = Math.max(0, Math.floor(y0 / g) - 2); j <= Math.ceil(y1 / g) + 1; j++)
      for (let i = Math.max(0, Math.floor(x0 / g) - 2); i <= Math.ceil(x1 / g) + 1; i++) {
        const X = (i + hash(i, j, 71) * 0.9) * g;
        const Y = (j + hash(i, j, 72) * 0.9) * g;
        const d = this.map.downhill(X, Y, least);
        if (!d) continue;
        const k = Math.min(2.2, d[2] / least);
        if (hash(i, j, 73) > 0.35 + 0.4 * k) continue;
        const l = g * (0.45 + 0.42 * k) * (0.8 + 0.4 * hash(i, j, 74));
        const turn = (hash(i, j, 75) - 0.5) * 0.35;
        (k > 1.6 ? strong : weak).push([X, Y, X + (d[0] - d[1] * turn) * l, Y + (d[1] + d[0] * turn) * l]);
      }
    for (const [list, w, a] of [[weak, 0.95, 0.5], [strong, 1.5, 0.78]] as const) {
      ctx.lineWidth = Math.max(w * y ** 0.5 * m ** 0.4, w * 0.85 * one);
      ctx.globalAlpha = a;
      ctx.beginPath();
      for (const [a0, b0, a1, b1] of list) {
        ctx.moveTo(a0, b0);
        ctx.lineTo(a1, b1);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /** On and off by the number of the point, so the rhythm is the same in every tile. */
  private dashes(ctx: Ctx, c: P[], rhythm: number[]): void {
    const all = rhythm.reduce((a, b) => a + b, 0);
    let down = false;
    ctx.beginPath();
    for (const q of c) {
      let at = q[3] % all;
      let k = 0;
      while (at >= rhythm[k]) at -= rhythm[k++];
      const on = k % 2 === 0;
      if (on && down) ctx.lineTo(q[0], q[1]);
      else if (on) ctx.moveTo(q[0], q[1]);
      down = on;
    }
    ctx.stroke();
  }

  private cobbles(ctx: Ctx, c: P[], w: number, one: number): void {
    ctx.strokeStyle = `${this.look.ink}99`;
    ctx.lineWidth = one;
    ctx.beginPath();
    for (let i = 1; i < c.length - 1; i += 2) {
      const a = c[i - 1];
      const b = c[i + 1];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / l;
      const ny = (b[0] - a[0]) / l;
      const t = (hash(c[i][3], 3) - 0.7) * w;
      ctx.moveTo(c[i][0] + nx * t, c[i][1] + ny * t);
      ctx.lineTo(c[i][0] + nx * (t + w * 0.42), c[i][1] + ny * (t + w * 0.42));
    }
    ctx.stroke();
  }

  /** Where a border runs along the coast. */
  private shoreOf(b: MapBorder): Shore {
    const known = this.shoresOf.get(b.p);
    if (known) return known;
    const { map } = this;
    const out: Shore = { coast: [], land: [] };
    this.shoresOf.set(b.p, out);
    const box = borderBox(b);
    // On the cells of the land, or finer when the area is small.
    const cell = Math.min(map.cell ?? map.w / 960, Math.max(1, Math.max(box[2] - box[0], box[3] - box[1]) / 200));
    const at = (v: number) => Math.floor(v / cell) * cell;
    const g = gridOver([at(Math.max(0, box[0])) - cell, at(Math.max(0, box[1])) - cell, Math.min(map.w, box[2]) + cell * 2, Math.min(map.h, box[3]) + cell * 2], cell);
    const land = new Uint8Array(g.w * g.h);
    const own = fillRings(ringsOf(b), g);
    for (let y = 0, i = 0; y < g.h; y++) for (let x = 0; x < g.w; x++, i++) land[i] = map.isLand(g.x + (x + 0.5) * cell, g.y + (y + 0.5) * cell) ? 1 : 0;
    const { of, sizes } = parts(own.map((v, i) => v & land[i]), g.w, g.h);
    for (const part of sizes) {
      if ((part.n * cell ** 2) / map.settings.sym ** 2 < 260) break;
      const ring = outline(of, part.id, part.first, g.w, g.h);
      const soft = relaxRing(ring.map((q) => [g.x + q.x * cell, g.y + q.y * cell]), 3);
      out.land.push(soft);
      // Beside water, not beside the land of someone else.
      const wet = ring.map((q) => q.out < 0 || !land[q.out]);
      const start = wet.indexOf(false);
      if (start < 0) {
        out.coast.push({ p: [...soft, soft[0]] });
        continue;
      }
      let run: number[][] = [];
      for (let k = 1; k <= ring.length; k++) {
        const i = (start + k) % ring.length;
        if (wet[i]) run.push(soft[i]);
        if (!wet[i] || k === ring.length) {
          if (run.length > 6) out.coast.push({ p: run });
          run = [];
        }
      }
    }
    return out;
  }
  /** That, and what was drawn before this border. */
  private edgeOf(b: MapBorder): Edge {
    const known = this.edges.get(b);
    if (known) return known;
    const box = borderBox(b);
    const earlier: MapBorder[] = [];
    for (const o of this.map.borders) {
      if (o === b) break;
      const c = borderBox(o);
      if (c[0] < box[2] + SAME && c[2] > box[0] - SAME && c[1] < box[3] + SAME && c[3] > box[1] - SAME) earlier.push(o);
    }
    const edge: Edge = { ...(b.coast ? this.shoreOf(b) : { coast: [], land: [] }), drawn: null, shores: earlier.filter((o) => o.coast).map((o) => ({ box: borderBox(o), b: o })) };
    if (earlier.length) {
      edge.drawn = new Lines(24);
      for (const o of earlier) for (const r of ringsOf(o)) edge.drawn.add(r);
    }
    this.edges.set(b, edge);
    return edge;
  }

  /** The largest piece of land in a border that runs along the coast. */
  landOf = (b: MapBorder): number[][] | undefined => (b.coast ? this.shoreOf(b).land[0] : undefined);

  /** A border: strokes along the line and a pale wash on its inner side. A line shared with an earlier border is drawn once. */
  private border(ctx: Ctx, b: MapBorder, x0: number, y0: number, x1: number, y1: number, one: number, m: number, y: number): void {
    const gap = Math.max(4 * one, 4);
    const rings = ringsOf(b).map((r) => this.line(r, [...r, r[0]], gap));
    const edge = this.edgeOf(b);
    /** For the wash, and for the line on top of it. */
    const runs: P[][] = [];
    const marks: P[][] = [];
    const split = (c: P[], ok: (q: P) => boolean, into: P[][]) => {
      let run: P[] | null = null;
      for (const q of c) {
        if (ok(q)) {
          if (!run) into.push((run = []));
          run.push(q);
        } else run = null;
      }
    };
    for (const line of rings) for (const c of cut(line, x0, y0, x1, y1)) split(c, (q) => this.map.isLand(q[0], q[1]), runs);
    for (const c of runs) split(c, (q) => !edge.drawn?.near(q[0], q[1], SAME), marks);
    // Without the shading, the line is all there is to see.
    const thick = Math.max(3.4 * y * m ** 0.6, 2 * one) * (b.plain ? 1.5 : 1);
    for (const s of edge.coast)
      for (const c of cut(this.line(s, s.p, gap), x0, y0, x1, y1)) {
        runs.push(c);
        // The land is on the right of these lines; the stroke stays on it.
        split(beside(c, () => thick * 0.75), (q) => !edge.shores.some((o) => q[0] > o.box[0] && q[0] < o.box[2] && q[1] > o.box[1] && q[1] < o.box[3] && insideBorder(o.b, q[0], q[1])), marks);
      }
    if (!runs.length) return;
    const color = borderInk(this.look, b);
    if (!b.plain) this.wash(ctx, b, rings, edge, runs, color, m, y);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineCap = 'butt';
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = thick;
    const beat = Math.max(1, Math.round((5.5 * m ** 0.7 * y) / gap));
    for (const c of marks) if (c.length > 1) this.dashes(ctx, c, (BORDER_DASH[b.c] ?? BORDER_DASH[0]).map((d) => d * beat));
    ctx.restore();
  }

  /** A pale edge on the inner side, darker towards the line. */
  private wash(ctx: Ctx, b: MapBorder, rings: P[][], edge: Edge, runs: P[][], color: string, m: number, y: number): void {
    const wide = Math.min(46 * y * m ** 0.7, Math.sqrt(borderArea(b)) * 0.12);
    ctx.save();
    ctx.beginPath();
    for (const line of rings) {
      trace(ctx, line);
      ctx.closePath();
    }
    ctx.clip('evenodd');
    if (edge.land.length) {
      ctx.beginPath();
      for (const p of edge.land) {
        trace(ctx, p);
        ctx.closePath();
      }
      ctx.clip();
    }
    ctx.strokeStyle = color;
    ctx.lineCap = 'butt';
    for (const [k, a] of [[1, 0.12], [0.55, 0.13], [0.2, 0.17]]) {
      ctx.lineWidth = wide * 2 * k;
      ctx.globalAlpha = a;
      ctx.beginPath();
      for (const c of runs) trace(ctx, c);
      ctx.stroke();
    }
    ctx.restore();
  }

  private things(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, s: number, cs: number, m: number, exact: boolean): void {
    const map = this.map;
    const y = map.settings.sym;
    const list: Thing[] = [];
    const field = (gx: number, gy: number, seed: number, pick: (g: Growth, h: number) => [string, number] | null) => {
      gx *= m * y;
      gy *= m * y;
      const top = Math.max(0, Math.floor((y0 - 40 * m * y) / gy));
      const bottom = Math.ceil((y1 + 110 * m * y) / gy);
      const left = Math.max(0, Math.floor((x0 - 70 * m * y) / gx));
      const right = Math.ceil((x1 + 70 * m * y) / gx);
      for (let j = top; j <= bottom; j++)
        for (let i = left; i <= right; i++) {
          const X = (i + hash(i, j, seed) * 0.8) * gx;
          const Y = (j + hash(i, j, seed + 1) * 0.8) * gy;
          const q = pick(map.growth(X, Y), hash(i, j, seed + 2));
          if (!q) continue;
          const n = stamps.has(q[0]) ? q[0] : standIn(q[0]);
          list.push({ y: Y, x: X, n, v: Math.floor(hash(i, j, seed + 3) * 6), z: q[1] * m * y * (0.82 + 0.36 * hash(i, j, seed + 4)) });
        }
    };
    if (map.settings.grow) {
      field(68, 42, 1, (g, h) => (g === 'rock' ? [h < 0.72 ? 'Mountain' : h < 0.86 ? 'High peak' : h < 0.95 ? 'Twin peaks' : 'Rock needles', h < 0.86 ? 50 : 46] : null));
      field(32, 22, 11, (g, h) =>
        g === 'pine' ? [h < 0.72 ? 'Pine' : 'Fir', 31] : g === 'wood' ? [h < 0.86 ? 'Oak' : h < 0.95 ? 'Birch' : 'Poplar', 31] : g === 'snowwood' ? ['Snow pine', 32] : null
      );
      field(150, 96, 21, (g, h) => {
        if (g === 'desert') return h < 0.5 ? ['Dune', 40] : h < 0.58 ? ['Cactus', 30] : h < 0.62 && stamps.has('Rock arch') ? ['Rock arch', 40] : null;
        if (g === 'open' && h < 0.4) return [h < 0.2 ? 'Oak' : h < 0.3 ? 'Bush' : 'Hill', h < 0.3 ? 28 : 40];
        return g === 'snow' && h < 0.35 ? ['Snow pine', 28] : null;
      });
      field(78, 46, 41, (g, h) => (g === 'hills' ? (h < 0.72 ? ['Hill', 46] : h < 0.78 ? ['Oak', 26] : null) : null));
      field(40, 27, 51, (g, h) => (g === 'swamp' ? (h < 0.36 ? ['Reeds', 25] : h < 0.5 ? ['Dead tree', 32] : h < 0.6 ? ['Willow', 36] : h < 0.68 ? ['Tall grass', 24] : null) : null));
      field(25, 17, 61, (g, h) => (g === 'jungle' ? [h < 0.7 ? 'Jungle tree' : h < 0.85 ? 'Oak' : 'Bush', h < 0.85 ? 33 : 24] : null));
      field(96, 62, 71, (g, h) => {
        if (g === 'savanna') return h < 0.34 ? ['Acacia', 36] : h < 0.6 ? ['Bush', 20] : h < 0.72 ? ['Tall grass', 24] : null;
        if (g === 'farmland') return h < 0.7 ? ['Field', 42] : h < 0.77 ? ['Hayrick', 24] : h < 0.83 ? ['Oak', 28] : null;
        if (g === 'ash') return h < 0.3 ? ['Dead tree', 30] : h < 0.42 && stamps.has('Boulders') ? ['Boulders', 30] : null;
        if (g === 'moor') return h < 0.42 ? ['Bush', 22] : h < 0.45 ? ['Standing stones', 32] : h < 0.55 ? ['Hill', 36] : null;
        return g === 'tundra' ? (h < 0.14 ? ['Snow pine', 26] : h < 0.4 ? ['Bush', 17] : null) : null;
      });
      field(58, 40, 31, (g, h) => (g !== 'marsh' ? null : h < 0.5 ? ['Reeds', 24] : h < 0.6 ? ['Tall grass', 26] : h < 0.66 ? ['Willow', 34] : null));
    }
    // Stamps that would be too small to read make room for fewer, larger ones.
    const most = exact ? 1 : Math.min(6, 13 / (2 * cs));
    let from = 0;
    let to = this.sorted.length;
    // Long scales and tall stamps start further up.
    const first = y0 - 2000 * 0.4 * Math.max(1, most);
    while (from < to) {
      const mid = (from + to) >> 1;
      if (this.sorted[mid].y < first) from = mid + 1;
      else to = mid;
    }
    for (let i = from; i < this.sorted.length; i++) {
      const q = this.sorted[i];
      if (isNotation(q.n)) {
        // Always at their true size: a scale has to stay right.
        const [side, up, down] = notationReach(q.n, q.z, map.settings.km);
        if (q.x > x0 - side && q.x < x1 + side && q.y > y0 - down && q.y < y1 + up) list.push({ y: q.y, x: q.x, n: q.n, v: 0, z: q.z });
        continue;
      }
      const k = exact ? 1 : Math.max(1, 13 / (q.z * cs));
      if (k > 1 && !q.big && hash(q.x, q.y, 9) > 1 / k ** 1.8) continue;
      const z = q.z * Math.min(k, 6);
      if (q.x < x0 - z * 1.2 || q.x > x1 + z * 1.2 || q.y < y0 - z * 0.4 || q.y > y1 + z * 1.7) continue;
      list.push({ y: q.y, x: q.x, n: q.n, v: q.v, z, f: q.f, c: q.c, a: q.a });
    }
    for (const r of map.roads) {
      if (r.k !== 'wall') continue;
      const p = this.line(r, r.p, 46 * y);
      for (let i = 1; i < p.length; i++) {
        const a = p[i - 1];
        const b = p[i];
        if (Math.max(a[0], b[0]) > x0 - 90 && Math.min(a[0], b[0]) < x1 + 90 && Math.max(a[1], b[1]) > y0 - 90 && Math.min(a[1], b[1]) < y1 + 90 * y * m)
          list.push({ y: Math.max(a[1], b[1]) + 2, a, b, i: r.bare ? 0 : i });
      }
    }
    list.sort((a, b) => a.y - b.y);
    for (const q of list) {
      if ('b' in q) this.wall(ctx, q.a, q.b, q.i, 1 / cs, y, Math.min(m, 2.2), s);
      else stamps.draw(ctx, q.n, q.v, q.x, q.y, q.z, s, map.settings.km, this.look, q);
    }
  }

  private wall(ctx: Ctx, a: P, b: P, i: number, one: number, y: number, m: number, s: number): void {
    const h = 23 * y * m ** 0.7;
    const n = 5;
    const t = 6 * y;
    const at = (e: number, up: number): [number, number] => [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e - up];
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    for (let k = 0; k < n; k++) for (const e of [k / n, (k + 1) / n]) ctx.lineTo(...at(e, h + (k % 2 ? 0 : t)));
    ctx.lineTo(b[0], b[1]);
    ctx.fillStyle = this.look.wall;
    ctx.fill();
    ctx.strokeStyle = this.look.ink;
    ctx.lineWidth = Math.max(1.4 * y ** 0.7, 0.9 * one);
    ctx.stroke();
    ctx.lineWidth = Math.max(0.9, 0.7 * one);
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const e = hash(i, k, 5) * 0.8;
      const v = 0.2 + 0.25 * k;
      ctx.moveTo(...at(e, h * v));
      ctx.lineTo(...at(e + 0.16, h * v));
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
    if (i % 3 === 1) stamps.draw(ctx, 'Stone tower', 0, a[0], a[1] + 4 * y, 36 * y * m ** 0.7, s, 0, this.look);
  }

  /** Puts the needed tiles on the screen canvas. Returns true while some are still missing. */
  show(ctx: Ctx, view: MapView2D, w: number, h: number, dpr: number, budget = 10): boolean {
    const z = view.z * dpr;
    const lv = Math.ceil(Math.log2(z) - 0.2);
    const s = 2 ** lv;
    const size = TILE / s;
    const m = this.map;
    const start = performance.now();
    const X0 = Math.max(0, Math.floor(view.x / size));
    const Y0 = Math.max(0, Math.floor(view.y / size));
    const X1 = Math.min(Math.ceil(m.w / size), Math.ceil((view.x + w / z) / size));
    const Y1 = Math.min(Math.ceil(m.h / size), Math.ceil((view.y + h / z) / size));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    const want: Array<[number, number]> = [];
    for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) want.push([x, y]);
    const mx = (view.x + w / z / 2) / size - 0.5;
    const my = (view.y + h / z / 2) / size - 0.5;
    want.sort((a, b) => Math.hypot(a[0] - mx, a[1] - my) - Math.hypot(b[0] - mx, b[1] - my));
    let missing = false;
    this.clock++;
    const holes: Array<[number, number]> = [];
    const ready: Tile[] = [];
    for (const [x, y] of want) {
      const key = `${lv}/${x}/${y}`;
      let t = this.tiles.get(key);
      if ((!t || t.old) && performance.now() - start < budget) t = this.make(key, lv, s, x, y, s / dpr, t);
      if (!t || t.old) missing = true;
      if (!t) holes.push([x, y]);
      else {
        t.used = this.clock;
        ready.push(t);
      }
    }
    if (holes.length) {
      // Until those tiles are drawn, show the closest other size, so nothing flashes.
      const others = [...this.tiles.values()].filter((t) => t.lv !== lv && Math.abs(t.lv - lv) <= 3);
      const best = others.reduce((a, t) => (Math.abs(t.lv - lv) < Math.abs(a - lv) ? t.lv : a), 99);
      ctx.save();
      ctx.beginPath();
      for (const [x, y] of holes) ctx.rect((x * size - view.x) * z, (y * size - view.y) * z, size * z + 1, size * z + 1);
      ctx.clip();
      for (const t of others) if (t.lv === best) this.blit(ctx, t, view, z);
      ctx.restore();
    }
    for (const t of ready) this.blit(ctx, t, view, z);
    if (this.tiles.size > 150)
      [...this.tiles.entries()].sort((a, b) => a[1].used - b[1].used).slice(0, this.tiles.size - 120).forEach(([k]) => this.tiles.delete(k));
    return missing;
  }

  private blit(ctx: Ctx, t: Tile, v: MapView2D, z: number): void {
    const a = TILE / t.s;
    const x = Math.round((t.x * a - v.x) * z);
    const y = Math.round((t.y * a - v.y) * z);
    ctx.drawImage(t.c, x, y, Math.round(((t.x + 1) * a - v.x) * z) - x, Math.round(((t.y + 1) * a - v.y) * z) - y);
  }

  private make(key: string, lv: number, s: number, x: number, y: number, cs: number, old?: Tile): Tile {
    // A new canvas each time: one that was used before can go on showing its old picture in Chromium
    // when nothing is drawn after it was cleared (no matter how), as on land that sank into the sea.
    if (old) old.c.width = 0;
    const c = document.createElement('canvas');
    const size = TILE / s;
    c.width = c.height = TILE;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(s, 0, 0, s, -x * TILE, -y * TILE);
    this.draw(ctx, x * size, y * size, (x + 1) * size, (y + 1) * size, s, cs);
    const t: Tile = { c, lv, s, x, y, m: Ink.lod(cs), used: this.clock, old: false };
    this.tiles.set(key, t);
    return t;
  }
}
