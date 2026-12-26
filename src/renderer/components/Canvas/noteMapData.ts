/** The notes around one or more notes, laid out for a note map. */
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from 'd3-force';
import type { VaultSnapshot } from '../../../shared/types';

type Links = VaultSnapshot['backlinksByTarget'];

export interface MapNote {
  path: string;
  hub: boolean;
  /** From -1 to 1 in both directions. */
  x: number;
  y: number;
}
export interface MapData {
  notes: MapNote[];
  links: Array<[number, number]>;
  /** Notes that are linked but not drawn. */
  more: number;
}

const MAX_AROUND = 40;
const neighbors = new WeakMap<Links, Map<string, Set<string>>>();

/** Who links with whom, in both directions. Made once per vault snapshot. */
function linkIndex(links: Links): Map<string, Set<string>> {
  let index = neighbors.get(links);
  if (!index) {
    index = new Map();
    const add = (a: string, b: string) => {
      const set = index!.get(a);
      if (set) set.add(b);
      else index!.set(a, new Set([b]));
    };
    for (const [target, sources] of Object.entries(links))
      for (const l of sources)
        if (l.sourcePath !== target) {
          add(target, l.sourcePath);
          add(l.sourcePath, target);
        }
    neighbors.set(links, index);
  }
  return index;
}

const laidOut = new Map<string, MapData>();

export function noteMapData(files: readonly string[], links: Links, exists: (path: string) => boolean): MapData {
  const index = linkIndex(links);
  const hubs = files.filter(exists);
  const isNote = (p: string) => p.toLowerCase().endsWith('.md') && exists(p);
  const around = [...new Set(hubs.flatMap((h) => [...(index.get(h) ?? [])]))]
    .filter((p) => !hubs.includes(p) && isNote(p))
    // Notes shared by several of the chosen ones first: they show how those connect.
    .map((p) => ({ p, shared: hubs.filter((h) => index.get(h)?.has(p)).length, all: index.get(p)?.size ?? 0 }))
    .sort((a, b) => b.shared - a.shared || b.all - a.all || a.p.localeCompare(b.p));
  const shown = [...hubs, ...around.slice(0, MAX_AROUND).map((a) => a.p)];
  const at = new Map(shown.map((p, i) => [p, i]));
  const pairs: Array<[number, number]> = [];
  shown.forEach((p, i) => {
    for (const o of index.get(p) ?? []) {
      const j = at.get(o);
      if (j !== undefined && j > i) pairs.push([i, j]);
    }
  });
  const key = JSON.stringify([shown, hubs.length, pairs]);
  const old = laidOut.get(key);
  if (old) return old;

  const nodes = shown.map((path, i) => {
    const angle = i * 2.3999632;
    const r = i < hubs.length ? 20 : 70 + (i % 3) * 14;
    return { path, hub: i < hubs.length, x: Math.cos(angle) * r * 1.4, y: Math.sin(angle) * r };
  });
  forceSimulation(nodes)
    .force('link', forceLink(pairs.map(([source, target]) => ({ source, target }))).distance(58).strength(0.35))
    .force('push', forceManyBody().strength(-210))
    .force('room', forceCollide(24))
    .force('x', forceX(0).strength(0.035))
    .force('y', forceY(0).strength(0.075))
    .stop()
    .tick(220);
  const rx = Math.max(1, ...nodes.map((n) => Math.abs(n.x)));
  const ry = Math.max(1, ...nodes.map((n) => Math.abs(n.y)));
  const data: MapData = {
    notes: nodes.map((n) => ({ path: n.path, hub: n.hub, x: n.x / rx, y: n.y / ry })),
    links: pairs,
    more: around.length - Math.min(around.length, MAX_AROUND),
  };
  if (laidOut.size > 60) laidOut.clear();
  laidOut.set(key, data);
  return data;
}
