/** A map in words (0.30), for Claude and for approving Claude's changes. */
import { mapName, pinNames, spotOf } from './locations';
import { polygonMiddle } from './mapMath';
import { BORDER_COLORS, MORE_BORDER_COLORS, type MapBorder, type MapDoc, type Timed } from './mapTypes';
import type { World } from './world';

/** When something is there and what changes about it, if it has years (0.34). */
const years = (i: Timed): string => {
  const span = [i.s === undefined ? '' : `from ${i.s}`, i.e === undefined ? '' : `until ${i.e}`].filter(Boolean).join(' ');
  const later = (i.ch ?? []).map(({ y, ...c }) => `in ${y}: ${Object.entries(c).map(([k, v]) => (k === 'name' ? `named ${String(v)}` : k === 'p' ? 'new shape' : k === 'x' || k === 'y' || k === 'at' ? 'moved' : k === 'map' ? 'other map' : 'other look')).filter((t, n, all) => all.indexOf(t) === n).join(', ')}`);
  return [span, ...later].filter(Boolean).map((t) => `; ${t}`).join('');
};

/** One line for each thing on the map; the ground as a number of tiles. */
/** Its name, or #rrggbb for a color of someone's own. */
export const borderColorName = (b: Pick<MapBorder, 'c' | 'col'>): string => (b.col ? MORE_BORDER_COLORS.find((c) => c.ink === b.col)?.name ?? b.col : BORDER_COLORS[b.c].name);
export function describeMap(doc: MapDoc): string {
  const at = (x: number, y: number) => `at ${Math.round(x)}, ${Math.round(y)}`;
  const count = <T,>(items: readonly T[], key: (i: T) => string) => {
    const m = new Map<string, number>();
    for (const i of items) m.set(key(i), (m.get(key(i)) ?? 0) + 1);
    return [...m].sort(([a], [b]) => (a < b ? -1 : 1));
  };
  const ground = Object.values(doc.ground).map((t) => [t, ...(t.t ?? [])].map((v) => `${'y' in v ? v.y : ''}${v.l ?? ''}|${v.p ?? ''}|${v.e ?? ''}`).join('|')).join('\n');
  let sum = 0;
  for (let i = 0; i < ground.length; i++) sum = (sum * 31 + ground.charCodeAt(i)) >>> 0;
  return [
    `Map ${doc.w} × ${doc.h}, ${Math.round(doc.settings.km * doc.w * 100) / 100} km wide`,
    `Ground: ${Object.values(doc.ground).filter((t) => t.l).length} tiles with land (version ${sum.toString(36)})`,
    ...doc.places.map((p) => `Place: ${p.name} ${at(...spotOf(p))}${p.map ? `, leads to ${mapName(p.map)}` : ''}${years(p)}`),
    ...doc.borders.map((b) => `Border: ${b.name} (${borderColorName(b)}, ${b.more ? `${b.more.length + 1} outlines` : `${b.p.length} points`} ${at(...polygonMiddle(b.p))})${years(b)}`),
    ...doc.texts.map((t) => `Text: “${t.t.replace(/\n/g, ' / ')}” ${at(t.x, t.y)}, ${Math.round(t.z)} high${t.a ? `, turned ${t.a}°` : ''}${t.b ? `, arched ${t.b}°` : ''}, ${t.f} ${t.c}${t.o ? `, ${Math.round(t.o * 100)}%` : ''}${years(t)}`),
    ...doc.notes.map((n) => `Note: ${n.file} ${pinNames(doc, n).join(' › ') || at(n.x, n.y)}${years(n)}`),
    ...count(doc.roads, (r) => `${r.k}${years(r)}`).map(([k, n]) => `Roads: ${n} × ${k}`),
    `Rivers: ${doc.rivers.length}`,
    ...count(doc.stamps, (s) => `${s.n}${years(s)}`).map(([k, n]) => `Stamps: ${n} × ${k}`),
    `Pen lines: ${doc.ink.length}`,
  ].join('\n');
}

const LETTER = {
  sea: '~', lake: 'o', bare: '.', meadow: 'm', forest: 'f', desert: 'd', rock: '^', marsh: 'w', snow: 's', earth: 'e', hills: 'h', swamp: 'x', jungle: 'j', savanna: 'v', farmland: 'a', ash: 'b', moor: 'r', tundra: 't',
} as const;
export const SKETCH_KEY =
  '~ sea, o lake, m meadow, f forest, d desert, ^ mountains, h hills, w marsh, x swamp, j jungle, v savanna, a farmland, r moor, t tundra, s snow, b ash, e earth, . bare paper';
/** The land as rows of letters, and how large one letter is on the map. */
export function sketchMap(world: World, columns = 64): { rows: string[]; step: number } {
  const step = world.w / columns;
  const rows: string[] = [];
  for (let y = step; y < world.h; y += step * 2) {
    let row = '';
    for (let x = step / 2; x < world.w; x += step) row += LETTER[world.landAt(x, y)];
    rows.push(row);
  }
  return { rows, step };
}
