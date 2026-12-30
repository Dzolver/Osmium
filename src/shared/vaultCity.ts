/**
 * The vault as a small city of points, for the start screen (0.17). Each note is a tower: folders
 * stand together, dated notes rise from their start to their end, and undated ones stand on the
 * ground, taller the longer they are. Only plain arithmetic here, so the same vault always gives
 * the same city.
 */
import type { ChronologyIndex } from './chronology/chronology';
import type { ParsedNote } from './types';

export interface CityTower {
  x: number;
  z: number;
  y0: number;
  y1: number;
  /** Half the width of the tower. */
  half: number;
  /** The note's color in the graph; absent when it has none. */
  color?: string;
  /** Only while the vault is open. The copy kept for the next start has neither. */
  path?: string;
  name?: string;
}

/** The city fits a circle of this radius; the timeline is this high. */
export const CITY_RADIUS = 4;
export const CITY_HEIGHT = 2.6;
export const MAX_TOWERS = 160;

/** Before there is a vault: three by three blocks, like Nebulore's mark. */
export const DEFAULT_CITY: CityTower[] = [-1, 0, 1].flatMap((i) =>
  [-1, 0, 1].map((j) => ({ x: i * 1.02, z: j * 1.02, y0: 0, y1: 2.9, half: 0.44 }))
);

interface Source {
  notes: Record<string, ParsedNote>;
  /** Links to each note, by path. */
  links: Record<string, unknown[]>;
  chronology: ChronologyIndex | null;
  color: (path: string) => string | undefined;
}

export function buildCity({ notes, links, chronology, color }: Source): CityTower[] {
  const degree = (p: string) => links[p]?.length ?? 0;
  const shown = Object.values(notes)
    .filter((n) => chronology?.notes.get(n.path)?.kind !== 'era')
    .sort((a, b) => degree(b.path) - degree(a.path) || (a.path < b.path ? -1 : 1))
    .slice(0, MAX_TOWERS);
  if (!shown.length) return [];

  // The years between the first start and the last end fill the height.
  let first = Infinity;
  let last = -Infinity;
  for (const n of shown) {
    const c = chronology?.notes.get(n.path);
    if (c?.from == null) continue;
    first = Math.min(first, c.from);
    last = Math.max(last, c.to ?? c.from);
  }
  if (chronology?.timelineStart != null) first = Math.min(first, chronology.timelineStart);
  if (chronology?.timelineEnd != null) last = Math.max(last, chronology.timelineEnd);
  const span = Math.max(1, last - first);
  const level = (t: number) => (Math.max(0, Math.min(1, (t - first) / span)) * CITY_HEIGHT);

  const folders = new Map<string, ParsedNote[]>();
  for (const n of shown) {
    const top = n.path.includes('/') ? n.path.slice(0, n.path.indexOf('/')) : '';
    const list = folders.get(top);
    if (list) list.push(n);
    else folders.set(top, [n]);
  }
  const groups = [...folders].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1)).map(([, list]) => list);

  const GOLDEN = Math.PI * (3 - Math.sqrt(5));
  const placed: Array<{ x: number; z: number; r: number }> = [];
  const towers: CityTower[] = [];
  for (const list of groups) {
    const r = 0.62 * Math.sqrt(list.length) + 0.2;
    let x = 0;
    let z = 0;
    // Walk outward along a spiral to the first free spot for this folder.
    for (let i = 0; i < 4000; i++) {
      const d = 0.22 * Math.sqrt(i) * 1.6;
      x = Math.cos(i * GOLDEN) * d;
      z = Math.sin(i * GOLDEN) * d;
      if (placed.every((p) => Math.hypot(p.x - x, p.z - z) > p.r + r + 0.15)) break;
    }
    placed.push({ x, z, r });
    list.forEach((n, i) => {
      const d = 0.62 * Math.sqrt(i + (list.length > 1 ? 0.35 : 0));
      const c = chronology?.notes.get(n.path);
      const dated = c?.from != null;
      const y0 = dated ? level(c!.from!) : 0;
      const top = dated ? level(c!.to ?? last) : 0.12 + Math.min(0.9, Math.sqrt(n.wordCount || 0) / 40);
      towers.push({
        x: x + Math.cos(i * GOLDEN) * d,
        z: z + Math.sin(i * GOLDEN) * d,
        y0,
        y1: Math.max(y0 + 0.05, top),
        half: 0.13 + Math.min(0.13, degree(n.path) * 0.02),
        color: color(n.path),
        path: n.path,
        name: n.title,
      });
    });
  }

  const cx = (Math.min(...towers.map((t) => t.x)) + Math.max(...towers.map((t) => t.x))) / 2;
  const cz = (Math.min(...towers.map((t) => t.z)) + Math.max(...towers.map((t) => t.z))) / 2;
  const reach = Math.max(1, ...towers.map((t) => Math.hypot(t.x - cx, t.z - cz) + t.half));
  // A handful of notes shouldn't become giants.
  const k = Math.min(1.5, CITY_RADIUS / reach);
  return towers.map((t) => ({ ...t, x: (t.x - cx) * k, z: (t.z - cz) * k, half: t.half * k }));
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** The shape without any names or paths, to draw while the vault is still opening next time. */
export function packCity(city: CityTower[]): string {
  return JSON.stringify(city.map((t) => [round(t.x), round(t.z), round(t.y0), round(t.y1), round(t.half), t.color ?? 0]));
}

export function unpackCity(text: string | null): CityTower[] {
  try {
    const rows = JSON.parse(text ?? '[]') as unknown;
    if (!Array.isArray(rows)) return [];
    return rows.slice(0, MAX_TOWERS).flatMap((row) => {
      if (!Array.isArray(row)) return [];
      const nums = row.slice(0, 5) as number[];
      if (nums.length !== 5 || !nums.every((n) => typeof n === 'number' && Math.abs(n) < 50)) return [];
      const [x, z, y0, y1, half] = nums;
      const color = typeof row[5] === 'string' && /^#[0-9a-f]{6}$/i.test(row[5]) ? row[5] : undefined;
      return [{ x, z, y0, y1, half, color }];
    });
  } catch {
    return [];
  }
}
