/** A line as a quill draws it: broad or thin by its direction, dry toward its end. Pure; the result is an SVG path. */
export type QPt = readonly [number, number];
export interface QuillLine {
  d: string;
  /** Width of each hair of the nib. */
  w: number;
}

/** The nib is held at 40 degrees. */
const NIB = (-40 * Math.PI) / 180;
const hash = (n: number, s: number) => {
  const x = Math.sin(n * 127.1 + s * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const wob = (u: number, s: number) => {
  const a = Math.floor(u);
  const f = u - a;
  const t = f * f * (3 - 2 * f);
  return hash(a, s) * (1 - t) + hash(a + 1, s) * t;
};

/** Points at even distances along a line. */
export function resample(p: readonly QPt[], step: number): QPt[] {
  if (p.length < 2) return [...p];
  const out: QPt[] = [p[0]];
  let left = step;
  for (let i = 1; i < p.length; i++) {
    let [x, y] = p[i - 1];
    const [bx, by] = p[i];
    let d = Math.hypot(bx - x, by - y);
    while (d >= left) {
      x += ((bx - x) * left) / d;
      y += ((by - y) * left) / d;
      d -= left;
      left = step;
      out.push([x, y]);
    }
    left -= d;
  }
  const last = p[p.length - 1];
  const end = out[out.length - 1];
  if (Math.hypot(last[0] - end[0], last[1] - end[1]) > step * 0.3) out.push(last);
  return out;
}

/** Drop points that add nothing (Ramer, Douglas and Peucker), without recursion. */
export function thinOut(p: readonly QPt[], by = 0.5): QPt[] {
  if (p.length < 3) return [...p];
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const todo: Array<[number, number]> = [[0, p.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop()!;
    const [ax, ay] = p[a];
    const dx = p[b][0] - ax;
    const dy = p[b][1] - ay;
    const l = Math.hypot(dx, dy);
    let far = by;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const x = p[i][0] - ax;
      const y = p[i][1] - ay;
      const d = l ? Math.abs(x * dy - y * dx) / l : Math.hypot(x, y);
      if (d > far) (far = d), (at = i);
    }
    if (at < 0) continue;
    keep[at] = 1;
    todo.push([a, at], [at, b]);
  }
  return p.filter((_, i) => keep[i]);
}

export interface QuillOptions {
  /** How far a straight line strays, for lines nobody drew by hand. */
  wobble?: number;
  /** Distance between points; large for long lines that nobody looks at closely. */
  step?: number;
  /** 0 wet to 1 nearly dry. */
  dry?: number;
  /** Lengths of the parts that are drawn and left out. */
  dash?: readonly [number, number];
  /** Closed lines have no thin ends. */
  closed?: boolean;
}

export function quillLine(points: readonly QPt[], width: number, seed = 1, o: QuillOptions = {}): QuillLine {
  const hairs = Math.max(1, Math.min(7, Math.round(width / 1.05)));
  const w = Math.round(Math.max(0.9, (width / hairs) * 1.3) * 100) / 100;
  if (points.length === 1 || (points.length > 1 && points.every((q) => Math.hypot(q[0] - points[0][0], q[1] - points[0][1]) < 0.8))) {
    // A dot: the nib set down.
    const [x, y] = points[0];
    const r = width * 0.45;
    const [cx, cy] = [Math.cos(NIB) * r, Math.sin(NIB) * r];
    return { d: `M${n1(x - cx)} ${n1(y - cy)}L${n1(x + cx)} ${n1(y + cy)}`, w: Math.max(w, width * 0.6) };
  }
  const step = o.step ?? Math.max(1.6, Math.min(3, width * 0.55));
  const p = resample(points, step);
  const n = p.length;
  if (n < 2) return { d: '', w };
  const dry = o.dry ?? 0.3;
  const stray = o.wobble ?? 0;
  const [nx, ny] = [Math.cos(NIB), Math.sin(NIB)];
  const spine: Array<[number, number, number]> = p.map(([x, y], i) => {
    const a = p[Math.max(0, i - 2)];
    const c = p[Math.min(n - 1, i + 2)];
    const l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
    const tx = (c[0] - a[0]) / l;
    const ty = (c[1] - a[1]) / l;
    const s = stray ? (wob((i * step) / 38, seed) - 0.5) * 2 * stray : 0;
    const ends = o.closed ? 1 : Math.min(1, 0.35 + (Math.min(i, n - 1 - i) * step) / (width * 1.6));
    // The nib is a short edge: a line across it is broad, a line along it a hair.
    const across = Math.abs(tx * ny - ty * nx);
    return [x - ty * s, y + tx * s, (0.42 + 0.58 * across) * ends * (0.86 + 0.28 * wob((i * step) / 26, seed + 7))];
  });
  let d = '';
  for (let b = 0; b < hairs; b++) {
    const off = hairs === 1 ? 0 : (b / (hairs - 1) - 0.5) * (width - w * 0.7);
    let on = false;
    for (let i = 0; i < n; i++) {
      const [x, y, k] = spine[i];
      const t = o.closed ? 0.4 : i / (n - 1);
      const ink = 0.5 * wob((i * step) / 4.4, seed + b * 31) + 0.5 * wob((i * step) / 21, seed + b * 17 + 5);
      // The last of the ink sits in the middle of the nib.
      const thirst = dry * (0.55 + 0.75 * t * t) * (hairs === 1 ? 0.7 : 0.55 + Math.abs(off / width) * 1.3);
      if (ink < thirst || (o.dash && (i * step) % (o.dash[0] + o.dash[1]) > o.dash[0])) {
        on = false;
        continue;
      }
      const q = `${n1(x + nx * off * k)} ${n1(y + ny * off * k)}`;
      d += on ? `L${q}` : `M${q}`;
      on = true;
    }
  }
  return { d, w };
}
const n1 = (v: number) => Math.round(v * 10) / 10;

/** The outline of a box with round corners, from its top left corner and around. */
export function roundBox(x: number, y: number, w: number, h: number, r: number): QPt[] {
  const c = Math.min(r, w / 2, h / 2);
  const out: QPt[] = [];
  const turn = (cx: number, cy: number, from: number) => {
    const k = Math.max(2, Math.ceil(c / 4));
    for (let i = 0; i <= k; i++) {
      const a = from + (i / k) * (Math.PI / 2);
      out.push([cx + Math.cos(a) * c, cy + Math.sin(a) * c]);
    }
  };
  turn(x + w - c, y + c, -Math.PI / 2);
  turn(x + w - c, y + h - c, 0);
  turn(x + c, y + h - c, Math.PI / 2);
  turn(x + c, y + c, Math.PI);
  out.push([x + w - c + 5, y]);
  return out;
}
export function ovalLine(x: number, y: number, w: number, h: number): QPt[] {
  const k = Math.max(24, Math.ceil((w + h) / 8));
  return Array.from({ length: k + 2 }, (_, i) => [x + w / 2 + Math.cos((i / k) * Math.PI * 2 - 1.9) * (w / 2), y + h / 2 + Math.sin((i / k) * Math.PI * 2 - 1.9) * (h / 2)] as QPt);
}

/** A steady number for a name, so that a thing keeps its own strokes. */
export function seedOf(id: string): number {
  let h = 7;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 9973;
  return h + 1;
}
