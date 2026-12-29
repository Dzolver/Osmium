/** Small numeric helpers for maps (0.30). Pure, and the same on every computer. */

export type Pt = [number, number];

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A number from 0 to 1 that is always the same for the same spot. */
export function hash(x: number, y: number, s = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const clamp = (v: number, a = 0, b = 1): number => (v < a ? a : v > b ? b : v);
export function step(v: number, a: number, b: number): number {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** Smooth noise on a grid, 0 to 1. `cell` is the size of the largest spots, in cells. */
export function noise(w: number, h: number, cell: number, seed: number, octaves = 4, gain = 0.5): Float32Array {
  const out = new Float32Array(w * h);
  const xi = new Int32Array(w);
  const xf = new Float32Array(w);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const c = Math.max(1, cell / 2 ** o);
    const lw = Math.ceil(w / c) + 3;
    const r = rng(seed * 101 + o);
    const lat = new Float32Array(lw * (Math.ceil(h / c) + 3));
    for (let i = 0; i < lat.length; i++) lat[i] = r();
    for (let x = 0; x < w; x++) {
      const u = x / c;
      xi[x] = u;
      const f = u - xi[x];
      xf[x] = f * f * (3 - 2 * f);
    }
    for (let y = 0; y < h; y++) {
      const v = y / c;
      const yi = v | 0;
      const f = v - yi;
      const t = f * f * (3 - 2 * f);
      const a = yi * lw;
      const b = a + lw;
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const i = xi[x];
        const u = xf[x];
        const p = lat[a + i];
        const q = lat[b + i];
        out[row + x] += amp * ((p + (lat[a + i + 1] - p) * u) * (1 - t) + (q + (lat[b + i + 1] - q) * u) * t);
      }
    }
    total += amp;
    amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/** Smallest-first queue for the water and the road search. */
export class Heap {
  private k: Float32Array;
  private v: Int32Array;
  n = 0;
  constructor(size: number) {
    this.k = new Float32Array(size);
    this.v = new Int32Array(size);
  }
  push(k: number, v: number): void {
    if (this.n === this.k.length) {
      const a = new Float32Array(this.n * 2);
      const b = new Int32Array(this.n * 2);
      a.set(this.k);
      b.set(this.v);
      this.k = a;
      this.v = b;
    }
    let i = this.n++;
    while (i) {
      const p = (i - 1) >> 1;
      if (this.k[p] <= k) break;
      this.k[i] = this.k[p];
      this.v[i] = this.v[p];
      i = p;
    }
    this.k[i] = k;
    this.v[i] = v;
  }
  pop(): number {
    const top = this.v[0];
    const k = this.k[--this.n];
    const v = this.v[this.n];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= this.n) break;
      if (c + 1 < this.n && this.k[c + 1] < this.k[c]) c++;
      if (this.k[c] >= k) break;
      this.k[i] = this.k[c];
      this.v[i] = this.v[c];
      i = c;
    }
    this.k[i] = k;
    this.v[i] = v;
    return top;
  }
}

/** Distance to the nearest cell where `on` is 0, in cells (exact). */
export function distance(on: Uint8Array, w: number, h: number): Float32Array {
  const INF = 1e9;
  const g = new Float32Array(w * h);
  const n = Math.max(w, h);
  const f = new Float32Array(n);
  const d = new Float32Array(n);
  const v = new Int32Array(n);
  const z = new Float32Array(n + 1);
  const line = (len: number) => {
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]);
      }
      v[++k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      const e = q - v[k];
      d[q] = e * e + f[v[k]];
    }
  };
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = on[y * w + x] ? 1e7 : 0;
    line(h);
    for (let y = 0; y < h; y++) g[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = g[y * w + x];
    line(w);
    for (let x = 0; x < w; x++) g[y * w + x] = Math.sqrt(d[x]);
  }
  return g;
}

/** Rounds the corners of a line. Works on points with extra values (a width) too. */
export function chaikin(p: number[][], times = 2): number[][] {
  if (p.length < 2) return p;
  for (let t = 0; t < times; t++) {
    const q = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i];
      const b = p[i + 1];
      q.push(a.map((v, k) => v * 0.75 + b[k] * 0.25), a.map((v, k) => v * 0.25 + b[k] * 0.75));
    }
    q.push(p[p.length - 1]);
    p = q;
  }
  return p;
}

/** The same line with points at an even distance. */
export function resample(p: readonly number[][], gap: number): number[][] {
  const out = [p[0]];
  let left = gap;
  for (let i = 1; i < p.length; i++) {
    let a = p[i - 1];
    const b = p[i];
    let d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (d >= left) {
      const t = left / d;
      a = a.map((v, k) => v + (b[k] - v) * t);
      out.push(a);
      d -= left;
      left = gap;
    }
    left -= d;
  }
  const e = p[p.length - 1];
  const l = out[out.length - 1];
  if (out.length < 2 || Math.hypot(e[0] - l[0], e[1] - l[1]) > gap * 0.3) out.push(e);
  else out[out.length - 1] = e;
  return out;
}

export function lengthOf(p: readonly number[][]): number {
  let d = 0;
  for (let i = 1; i < p.length; i++) d += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  return d;
}

/** Runs a moving average along a line; the ends stay. */
export function relax(p: readonly number[][], k = 3): number[][] {
  return p.map((_, i) => {
    const r = Math.min(k, i, p.length - 1 - i);
    let x = 0;
    let y = 0;
    for (let j = -r; j <= r; j++) {
      x += p[i + j][0];
      y += p[i + j][1];
    }
    return [x / (2 * r + 1), y / (2 * r + 1)];
  });
}

/** Fewer points for the same line (Douglas–Peucker). */
export function simplify(p: readonly number[][], off: number): number[][] {
  if (p.length < 3) return [...p];
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const stack: Pt[] = [[0, p.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const dx = p[b][0] - p[a][0];
    const dy = p[b][1] - p[a][1];
    const l = Math.hypot(dx, dy);
    let best = -1;
    let far = off;
    for (let i = a + 1; i < b; i++) {
      const x = p[i][0] - p[a][0];
      const y = p[i][1] - p[a][1];
      const d = l < 1e-6 ? Math.hypot(x, y) : Math.abs(x * dy - y * dx) / l;
      if (d > far) {
        far = d;
        best = i;
      }
    }
    if (best > 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  return p.filter((_, i) => keep[i]);
}

export function insidePolygon(p: readonly number[][], x: number, y: number): boolean {
  let on = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) on = !on;
  return on;
}

export function polygonArea(p: readonly number[][]): number {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  return Math.abs(a) / 2;
}

/** A good place for a name: the middle of the widest stretch inside the shape. */
export function polygonMiddle(p: readonly number[][]): Pt {
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const q of p) {
    y0 = Math.min(y0, q[1]);
    y1 = Math.max(y1, q[1]);
  }
  let best: Pt = [p[0]?.[0] ?? 0, p[0]?.[1] ?? 0];
  let score = -1;
  for (let k = 1; k < 16; k++) {
    const y = y0 + ((y1 - y0) * k) / 16;
    const xs: number[] = [];
    for (let i = 0, j = p.length - 1; i < p.length; j = i++)
      if (p[i][1] > y !== p[j][1] > y) xs.push(((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]);
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const v = (xs[i + 1] - xs[i]) * (0.35 + Math.sin((Math.PI * k) / 16));
      if (v > score) {
        score = v;
        best = [(xs[i] + xs[i + 1]) / 2, y];
      }
    }
  }
  return best;
}

/** Soften a grid: a box of `r` cells to each side, twice. */
export function blur(a: Float32Array, w: number, h: number, r: number): Float32Array {
  const out = a.slice();
  const t = new Float32Array(a.length);
  const pass = (from: Float32Array, to: Float32Array, across: boolean) => {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let d = -r; d <= r; d++) s += across ? from[y * w + Math.min(w - 1, Math.max(0, x + d))] : from[Math.min(h - 1, Math.max(0, y + d)) * w + x];
        to[y * w + x] = s / (2 * r + 1);
      }
  };
  for (let k = 0; k < 2; k++) {
    pass(out, t, true);
    pass(t, out, false);
  }
  return out;
}
