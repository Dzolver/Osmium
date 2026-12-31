/**
 * Location tags from maps (0.30): a note put on a map gets `location/World/Kingdom/Town/Place` in its
 * properties. Pure; the main process reads the maps and writes the notes.
 */
import { extractFrontmatter } from '../parser/markdownParser';
import { readNoteDetails, setFieldTags, setLifespan } from '../noteDetails';
import { borderArea, insideBorder } from './borderFit';
import { type Pt } from './mapMath';
import type { MapBorder, MapPin, MapPlace } from './mapTypes';

/** The part of a map that decides locations. */
export interface MapFacts {
  path: string;
  places: MapPlace[];
  borders: MapBorder[];
  notes: MapPin[];
  /** Notes that were taken off in a year (0.34), with the map as it was then. */
  past?: Array<{ pin: MapPin; year: number; places: MapPlace[]; borders: MapBorder[] }>;
}

export const mapName = (path: string): string => (path.split('/').pop() ?? path).replace(/\.osmap$/i, '');
/** A name as one level of a tag: "The Known World" → "The-Known-World". */
export const tagPart = (name: string): string =>
  name.trim().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}\p{M}_-]/gu, '').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');

export const spotOf = (p: MapPlace): Pt => p.at ?? [p.x, p.y];

/** The borders around a point, largest first. */
export function bordersAt(borders: readonly MapBorder[], x: number, y: number): MapBorder[] {
  return borders
    .filter((b) => insideBorder(b, x, y))
    .map((b) => ({ b, a: borderArea(b) }))
    .sort((p, q) => q.a - p.a || (p.b.id < q.b.id ? -1 : 1))
    .map((v) => v.b);
}

/** Names from the outermost map inwards, for every map: a town map comes after the place that leads to it. */
export function mapPaths(maps: readonly MapFacts[]): Map<string, string[]> {
  const sorted = [...maps].sort((a, b) => (a.path < b.path ? -1 : 1));
  const by = new Map(sorted.map((m) => [m.path.toLowerCase(), m]));
  const parent = new Map<string, { map: MapFacts; place: MapPlace }>();
  for (const m of sorted)
    for (const p of m.places) {
      const child = p.map?.toLowerCase();
      if (child && child !== m.path.toLowerCase() && by.has(child) && !parent.has(child)) parent.set(child, { map: m, place: p });
    }
  const out = new Map<string, string[]>();
  const find = (m: MapFacts, seen: ReadonlySet<string>): string[] => {
    const key = m.path.toLowerCase();
    const done = out.get(key);
    if (done) return done;
    const up = parent.get(key);
    // Maps that lead to each other in a circle: stop, and start from this one.
    if (!up || seen.has(up.map.path.toLowerCase())) return [mapName(m.path)];
    return [...find(up.map, new Set([...seen, key])), ...bordersAt(up.map.borders, ...spotOf(up.place)).map((b) => b.name), up.place.name];
  };
  for (const m of sorted) out.set(m.path.toLowerCase(), find(m, new Set([m.path.toLowerCase()])));
  return out;
}

/** Names inside one map: the borders around the pin, then the place it was put on. */
export function pinNames(m: Pick<MapFacts, 'places' | 'borders'>, pin: Pick<MapPin, 'x' | 'y' | 'place'>): string[] {
  const place = pin.place ? m.places.find((p) => p.id === pin.place) : undefined;
  const [x, y] = place ? spotOf(place) : [pin.x, pin.y];
  return [...bordersAt(m.borders, x, y).map((b) => b.name), ...(place ? [place.name] : [])];
}

export function locationTag(names: readonly string[]): string | null {
  const parts = names.map(tagPart).filter(Boolean);
  // A kingdom and its capital with the same name appear once.
  const clean = parts.filter((p, i) => !i || p.toLowerCase() !== parts[i - 1].toLowerCase());
  return clean.length ? `location/${clean.join('/')}` : null;
}

/** The location tags every note should have, by note path in lower case, and the map each comes from. */
export function locationTags(maps: readonly MapFacts[]): Map<string, { file: string; tags: string[]; from: string[] }> {
  const paths = mapPaths(maps);
  const out = new Map<string, { file: string; tags: string[]; from: string[] }>();
  for (const m of [...maps].sort((a, b) => (a.path < b.path ? -1 : 1)))
    for (const { pin, on } of [...m.notes.map((n) => ({ pin: n, on: m as Pick<MapFacts, 'places' | 'borders'> })), ...(m.past ?? []).map((q) => ({ pin: q.pin, on: q }))]) {
      const tag = locationTag([...(paths.get(m.path.toLowerCase()) ?? []), ...pinNames(on, pin)]);
      if (!tag) continue;
      const key = pin.file.toLowerCase();
      const has = out.get(key);
      if (!has) out.set(key, { file: pin.file, tags: [tag], from: [m.path] });
      else if (!has.tags.some((t) => t.toLowerCase() === tag.toLowerCase())) {
        has.tags.push(tag);
        has.from.push(m.path);
      }
    }
  return out;
}

/** The year in which each note was taken off its last map, and that map. A note that is still on one has none. */
export function endYears(maps: readonly MapFacts[]): Map<string, { year: number; from: string }> {
  const on = new Set(maps.flatMap((m) => m.notes.map((n) => n.file.toLowerCase())));
  const out = new Map<string, { year: number; from: string }>();
  for (const m of [...maps].sort((a, b) => (a.path < b.path ? -1 : 1)))
    for (const { pin, year } of m.past ?? []) {
      const key = pin.file.toLowerCase();
      if (!on.has(key) && (out.get(key)?.year ?? -1) < year) out.set(key, { year, from: m.path });
    }
  return out;
}

/** Give a note the end its map says, or take back the one it had from there. Dates people wrote stay. Null: nothing to do. */
export function reend(content: string, before: number | undefined, now: number | undefined): string | null {
  if (before === now || extractFrontmatter(content).error) return null;
  const d = readNoteDetails(content);
  const ours = before !== undefined && d.end.trim() === String(before);
  if (now === undefined) return ours ? setLifespan(content, 'end', '') : null;
  if (!ours && (d.end.trim() || d.textEnd)) return null;
  return setLifespan(content, 'end', String(now));
}

/** Swap the tags Nebulore set before for the ones it should have now; all other tags stay. Null: nothing to do. */
export function retag(content: string, before: readonly string[], now: readonly string[]): string | null {
  if (extractFrontmatter(content).error) return null;
  const low = (l: readonly string[]) => new Set(l.map((t) => t.toLowerCase()));
  const old = low(before);
  const want = low(now);
  const have = readNoteDetails(content).location;
  const next = [...have.filter((t) => !old.has(t.toLowerCase()) || want.has(t.toLowerCase()))];
  const got = low(next);
  for (const t of now) if (!got.has(t.toLowerCase())) next.push(t);
  if (next.length === have.length && next.every((t, i) => t === have[i])) return null;
  return setFieldTags(content, 'location', next);
}
