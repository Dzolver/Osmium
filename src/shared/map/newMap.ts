/** Making a new map (0.30), for the window and for the MCP tools. */
import { changedTiles, commitMap, type Ground, emptyMap, randomLand, savedTile, serializeMap, takeLists } from './mapDoc';
import { MAP_SIZES, type MapDoc, type MapSize } from './mapTypes';
import { World } from './world';

export type MapScale = 'world' | 'region' | 'town';
export type MapStart = 'empty' | 'land' | 'random';
export const MAP_SCALES: Record<MapScale, { name: string; size: MapSize; sym: number; km: number; start: MapStart }> = {
  world: { name: 'World', size: '8k', sym: 1, km: 960 / 7680, start: 'empty' },
  region: { name: 'Region', size: '4k', sym: 1, km: 120 / 3840, start: 'land' },
  town: { name: 'Town', size: '4k', sym: 2, km: 2.4 / 3840, start: 'land' },
};

/** Take over what the world's ground looks like now. */
export function withGround(doc: MapDoc, world: World, old?: Ground): MapDoc {
  const keys = changedTiles(world, old ?? { base: new Float32Array(world.base.length), elev: new Float32Array(world.elev.length), paint: new Uint8Array(world.paint.length) });
  if (!keys.length) return doc;
  const ground = { ...doc.ground };
  for (const k of keys) ground[k] = savedTile(world, k);
  return { ...doc, ground };
}

export function newMap(scale: MapScale, opts: { size?: MapSize; start?: MapStart; seed?: number; land?: readonly number[][]; km?: number } = {}): MapDoc {
  const s = MAP_SCALES[scale];
  const size = opts.size ?? s.size;
  const { w, h } = MAP_SIZES[size];
  const seed = opts.seed ?? Math.floor(Math.random() * 1e6);
  const blank = emptyMap(w, h, seed);
  // The same width in kilometres, whatever the size in pixels.
  const doc: MapDoc = { ...blank, settings: { ...blank.settings, sym: s.sym, km: opts.km ?? (s.km * MAP_SIZES[s.size].w) / w, smooth: scale === 'town', water: scale !== 'town' } };
  const start = opts.start ?? s.start;
  if (start === 'empty' && !opts.land?.length) return doc;
  const inland = start === 'land' && !opts.land?.length;
  const world = new World(w, h, seed);
  takeLists(world, doc);
  if (opts.land?.length) world.pour(opts.land);
  else if (start === 'land') world.base.fill(1.4);
  else world.pour(randomLand(w, h, seed, size === '8k' ? 8 : 5));
  world.shape();
  world.settle();
  world.markAll();
  if (inland) world.inland = true;
  world.grown();
  const rivers = world.reflow([]);
  return commitMap(doc, { ...withGround(doc, world), rivers });
}

export const newMapText = (...args: Parameters<typeof newMap>): string => serializeMap(newMap(...args));
