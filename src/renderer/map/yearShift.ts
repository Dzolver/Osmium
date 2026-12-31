/**
 * From one year to the next (0.34): the old picture fades away over the new one, borders that have
 * moved bend into their new shape, and names that have moved travel there.
 */
import { resample, type Pt } from '../../shared/map/mapMath';
import type { MapBorder, MapDoc, MapPin, MapPlace, MapText } from '../../shared/map/mapTypes';

const POINTS = 180;
const area = (p: number[][]) => p.reduce((a, q, i) => { const r = p[(i + 1) % p.length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0);
/** The same number of points on both outlines, each beside the one it becomes. */
function pair(a: number[][], b: number[][]): [number[][], number[][]] {
  const even = (p: number[][]) => {
    const ring = [...p, p[0]];
    const long = ring.slice(1).reduce((n, q, i) => n + Math.hypot(q[0] - ring[i][0], q[1] - ring[i][1]), 0);
    const all = resample(ring, Math.max(0.01, long / POINTS));
    return Array.from({ length: POINTS }, (_, i) => all[Math.min(all.length - 1, i)]);
  };
  const x = even(a);
  let y = even(b);
  if (area(x) < 0 !== area(y) < 0) y = y.reverse();
  let best = 0;
  let least = Infinity;
  for (let o = 0; o < POINTS; o += 3) {
    let d = 0;
    for (let i = 0; i < POINTS; i += 6) d += (x[i][0] - y[(i + o) % POINTS][0]) ** 2 + (x[i][1] - y[(i + o) % POINTS][1]) ** 2;
    if (d < least) (least = d), (best = o);
  }
  return [x, y.map((_, i) => y[(i + best) % POINTS])];
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export interface Shift {
  /** Names that were there already, those that are new, and those on their way at `t`. */
  still: MapDoc;
  fresh: MapDoc | null;
  moving: ((t: number) => MapDoc) | null;
  borders: Array<{ c: number; col?: string; at: (t: number) => Pt[] }>;
}

type Spot = MapPlace | MapPin | MapText;
const movedSpot = (a: Spot, b: Spot) => a.x !== b.x || a.y !== b.y;

export function shiftOf(was: MapDoc, now: MapDoc): Shift {
  const none: MapDoc = { ...now, places: [], notes: [], texts: [], borders: [] };
  const still: MapDoc = { ...none };
  const fresh: MapDoc = { ...none };
  const go: Array<{ list: 'places' | 'notes' | 'texts'; a: Spot; b: Spot }> = [];
  let news = false;
  for (const list of ['places', 'notes', 'texts'] as const) {
    const old = new Map<string, Spot>(was[list].map((i) => [i.id, i]));
    const same: Spot[] = [];
    const made: Spot[] = [];
    for (const i of now[list] as Spot[]) {
      const o = old.get(i.id);
      if (o === i) same.push(i);
      else if (o && movedSpot(o, i)) go.push({ list, a: o, b: i });
      else made.push(i);
    }
    (still[list] as Spot[]) = same;
    (fresh[list] as Spot[]) = made;
    news ||= made.length > 0;
  }
  const old = new Map(was.borders.map((b) => [b.id, b]));
  const borders: Shift['borders'] = [];
  const kept: MapBorder[] = [];
  const made: MapBorder[] = [];
  for (const b of now.borders) {
    const o = old.get(b.id);
    (o === b ? kept : made).push(b);
    if (!o || o === b || o.more || b.more || JSON.stringify(o.p) === JSON.stringify(b.p)) continue;
    const [x, y] = pair(o.p, b.p);
    borders.push({ c: b.c, col: b.col, at: (t) => x.map((q, i): Pt => [mix(q[0], y[i][0], t), mix(q[1], y[i][1], t)]) });
  }
  still.borders = kept;
  fresh.borders = made;
  return {
    still,
    fresh: news || made.length ? fresh : null,
    moving: go.length
      ? (t) => {
          const d = { ...none, places: [] as MapPlace[], notes: [] as MapPin[], texts: [] as MapText[] };
          for (const { list, a, b } of go) {
            const p = { ...b, x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) } as Spot;
            if (list === 'places' && ((a as MapPlace).at || (b as MapPlace).at)) {
              const [u, v] = [(a as MapPlace).at ?? [a.x, a.y], (b as MapPlace).at ?? [b.x, b.y]];
              (p as MapPlace).at = [mix(u[0], v[0], t), mix(u[1], v[1], t)];
            }
            (d[list] as Spot[]).push(p);
          }
          return d;
        }
      : null,
    borders,
  };
}
