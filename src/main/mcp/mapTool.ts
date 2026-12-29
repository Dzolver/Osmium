/** The osmium_map tool (0.30): Claude reads maps and changes them the way a person does with the tools in the app. */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { areaKm, describeMap, SKETCH_KEY, sketchMap } from '../../shared/map/describe';
import { bordersAt, locationTag, mapPaths, pinNames, spotOf, type MapFacts } from '../../shared/map/locations';
import { cleanName, commitMap, copyGround, newMapId, parseMap, serializeMap, takeLists, worldOf } from '../../shared/map/mapDoc';
import { chaikin, polygonMiddle, resample, simplify, type Pt } from '../../shared/map/mapMath';
import { BORDER_COLORS, isMapPath, MAP_LANDS, ROAD_KINDS, type MapDoc, type MapLand, type MapPlace, type RoadKind } from '../../shared/map/mapTypes';
import { newMap, withGround, type MapScale, type MapStart } from '../../shared/map/newMap';
import { AFLOAT, packOf, settlement, STAMP_PACKS, STARTER_PACK } from '../../shared/map/stamps';
import type { BrushShape, Terrain, World } from '../../shared/map/world';
import { McpPolicyError, type McpRuntime } from './mcpRuntime';
import type { VaultSnapshot } from '../../shared/types';

type Result = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };
export interface MapToolHelpers {
  runtime: McpRuntime;
  readFile: (path: string) => Promise<string>;
  snap: () => VaultSnapshot;
  resolve: (path: string) => string;
  client: () => string;
  text: (value: unknown) => Result;
  fail: (message: string) => Result;
}

const xy = z.tuple([z.number(), z.number()]);
const where = z.union([z.string(), xy]).describe('The name of a place on this map, or [x, y].');
const strokes = { points: z.array(xy).min(1).max(400).describe('Path of the brush, map pixels.'), radius: z.number().min(4).max(2000), shape: z.enum(['smooth', 'rough', 'jagged', 'islands']).optional().describe('Edge of the brush. Land and terrain: rough unless set') };

interface Args {
  path: string;
  op: 'read' | 'create' | 'edit';
  scale?: MapScale;
  size?: '8k' | '4k';
  start?: MapStart;
  seed?: number;
  kmWide?: number;
  land?: Array<{ points: Pt[]; radius: number; sink?: boolean; shape?: BrushShape }>;
  terrain?: Array<{ points: Pt[]; radius: number; kind: Terrain; height?: number; passes?: number; shape?: BrushShape }>;
  addSprings?: Pt[];
  addRivers?: Pt[][];
  paint?: Array<{ points: Pt[]; radius: number; land: MapLand | 'bare'; shape?: BrushShape }>;
  addPlaces?: Array<{ name: string; x: number; y: number; size?: 'small' | 'medium' | 'large'; map?: string }>;
  updatePlaces?: Array<{ place: string; name?: string; x?: number; y?: number; size?: 'small' | 'medium' | 'large'; map?: string | null }>;
  addBorders?: Array<{ name: string; points: Pt[]; color?: string }>;
  putNotes?: Array<{ note: string; at: string | Pt }>;
  addRoads?: Array<{ kind: RoadKind; from?: string | Pt; to?: string | Pt; direct?: boolean; points?: Pt[] }>;
  addStamps?: Array<{ stamp: string; x: number; y: number; size?: number }>;
  addSettlements?: Array<{ kind: 'village' | 'town' | 'city'; at: string | Pt; size?: number }>;
  removeIds?: string[];
  takeOffNotes?: string[];
}
const SIZE = { small: 1, medium: 2, large: 3 } as const;

export function registerMapTool(server: McpServer, h: MapToolHelpers): void {
  const { runtime, text, fail, snap } = h;

  const mapFile = (p: string): string => {
    const want = p.replace(/\\/g, '/').replace(/^\/+/, '').trim();
    const file = (isMapPath(want) ? want : `${want}.osmap`).toLowerCase();
    const all = snap().entries.filter((e) => e.kind === 'map');
    const found = all.find((e) => e.path.toLowerCase() === file) ?? all.filter((e) => e.path.toLowerCase().endsWith(`/${file}`))[0];
    if (!found) throw new McpPolicyError(`There is no map "${p}". Maps in this vault: ${all.map((e) => e.path).join(', ') || 'none'}.`);
    return found.path;
  };
  const facts = async (instead?: { path: string; doc: MapDoc }): Promise<MapFacts[]> => {
    const out: MapFacts[] = [];
    for (const e of snap().entries) {
      if (e.kind !== 'map') continue;
      const doc = instead?.path === e.path ? instead.doc : parseMap(await h.readFile(e.path).catch(() => ''));
      if (doc) out.push({ path: e.path, places: doc.places, borders: doc.borders, notes: doc.notes });
    }
    return out;
  };
  const report = async (path: string, doc: MapDoc, world: World) => {
    const names = mapPaths(await facts({ path, doc })).get(path.toLowerCase()) ?? [];
    const { rows, step } = sketchMap(world);
    const r = (v: number) => Math.round(v);
    return {
      path, size: [doc.w, doc.h], kmWide: Math.round(doc.settings.km * doc.w * 100) / 100, location: names.join(' > '),
      land: { key: SKETCH_KEY, columnWidth: r(step), rowHeight: r(step * 2), rows },
      places: doc.places.map((p) => ({ id: p.id, name: p.name, at: spotOf(p).map(r), ...(p.map ? { leadsTo: p.map } : {}), inside: bordersAt(doc.borders, ...spotOf(p)).map((b) => b.name) })),
      borders: doc.borders.map((b) => ({ id: b.id, name: b.name, color: BORDER_COLORS[b.c].name, middle: polygonMiddle(b.p).map(r), km2: r(areaKm(doc, b.p)) })),
      notes: doc.notes.map((n) => ({ id: n.id, note: n.file, at: [r(n.x), r(n.y)], locationTag: locationTag([...names, ...pinNames(doc, n)]) })),
      roads: doc.roads.length > 60 ? `${doc.roads.length} roads` : doc.roads.map((q) => ({ id: q.id, kind: q.k, from: q.p[0].slice(0, 2).map(r), to: q.p[q.p.length - 1].slice(0, 2).map(r) })),
      rivers: doc.rivers.slice().sort((p, q) => q.p.length - p.p.length).slice(0, 30).map((q) => ({ id: q.id, from: q.p[0].slice(0, 2).map(r), to: q.p[q.p.length - 1].slice(0, 2).map(r) })),
      stamps: doc.stamps.length,
    };
  };

  server.registerTool(
    'osmium_map',
    {
      title: 'Map',
      description:
        'Read, create or change a map (.osmap) of the world: land, painted ground, places, borders, roads, stamps and notes put on it. ' +
        'Positions are map pixels from the top left (a world is 7680 × 4320, a town 3840 × 2160). read returns a sketch of the land in letters, all places, ' +
        'borders, notes and their location tags: read before you edit. Notes on a map get location/World/Border/Place tags by themselves, so never write those ' +
        'tags by hand; borders name everything on open land inside them. A place with `map` leads to a smaller map. ' +
        'Rivers form by themselves on new land and run from high to low ground. Edits happen in this order: land, terrain, paint, rivers, borders, places, settlements, roads, stamps, notes, so a road can use a place added in the same call.',
      inputSchema: {
        path: z.string().describe('Vault path or name of the map, e.g. "Maps/Aethelgard".'),
        op: z.enum(['read', 'create', 'edit']),
        scale: z.enum(['world', 'region', 'town']).optional().describe('create: world unless set'),
        size: z.enum(['8k', '4k']).optional(),
        start: z.enum(['empty', 'random', 'land']).optional().describe('create: open sea, random land, or land everywhere'),
        seed: z.number().int().min(0).max(2 ** 31).optional().describe('create: the same seed gives the same coasts'),
        kmWide: z.number().positive().max(1e6).optional().describe('Width of the whole map in kilometres'),
        land: z.array(z.object({ ...strokes, sink: z.boolean().optional() })).max(200).optional().describe('Raise land out of the sea, or sink it: inland that makes a lake'),
        terrain: z.array(z.object({ ...strokes, kind: z.enum(['hills', 'mountains', 'plateau', 'valley', 'flatten']), height: z.number().min(0.02).max(1.5).optional().describe('plateau: 0.2 lowland, 0.7 high, mountains start at about 0.95'), passes: z.number().int().min(1).max(20).optional().describe('How often the brush goes over; 4 unless set') })).max(200).optional().describe('Change the height of land. Rivers there find a new way down'),
        addSprings: z.array(xy).max(100).optional().describe('Rivers that run downhill from here to a lake, the sea or another river'),
        addRivers: z.array(z.array(xy).min(2).max(400)).max(60).optional().describe('Rivers along these points'),
        paint: z.array(z.object({ ...strokes, land: z.enum([...MAP_LANDS, 'bare']) })).max(200).optional().describe('Trees, mountains and dunes grow in the paint. rock = mountains'),
        addPlaces: z.array(z.object({ name: z.string().min(1).max(80), x: z.number(), y: z.number(), size: z.enum(['small', 'medium', 'large']).optional(), map: z.string().optional().describe('Path of a map behind this place') })).max(300).optional(),
        updatePlaces: z.array(z.object({ place: z.string().describe('Name or id'), name: z.string().min(1).max(80).optional(), x: z.number().optional(), y: z.number().optional(), size: z.enum(['small', 'medium', 'large']).optional(), map: z.string().nullable().optional() })).max(300).optional(),
        addBorders: z.array(z.object({ name: z.string().min(1).max(80), points: z.array(xy).min(3).max(400), color: z.enum(BORDER_COLORS.map((c) => c.name) as [string, ...string[]]).optional() })).max(60).optional(),
        putNotes: z.array(z.object({ note: z.string().describe('Note path or title'), at: where })).max(500).optional().describe('A note has one spot per map; putting it again moves it'),
        addRoads: z.array(z.object({ kind: z.enum(ROAD_KINDS as unknown as [string, ...string[]]), from: where.optional(), to: where.optional(), direct: z.boolean().optional().describe('Straight on instead of round mountains'), points: z.array(xy).min(2).max(400).optional().describe('Draw it by hand instead of from/to; needed for wall') })).max(200).optional(),
        addSettlements: z.array(z.object({ kind: z.enum(['village', 'town', 'city']), at: where, size: z.number().min(6).max(200).optional().describe('Height of a house, 26 unless set') })).max(100).optional(),
        addStamps: z.array(z.object({ stamp: z.string(), x: z.number(), y: z.number(), size: z.number().min(4).max(600).optional() })).max(3000).optional().describe(`Starter stamps: ${Object.keys(STARTER_PACK.stamps).join(', ')}. More in downloadable packs: ${STAMP_PACKS.slice(1).map((p) => p.name).join(', ')}`),
        removeIds: z.array(z.string()).optional().describe('Ids of places, borders, roads, rivers or notes on the map (from read)'),
        takeOffNotes: z.array(z.string()).optional().describe('Note paths or titles to take off this map'),
      },
    },
    async (raw: unknown): Promise<Result> => {
      try {
        const a = raw as Args;
        if (a.op === 'read') {
          runtime.ensureAllowed('read');
          const path = mapFile(a.path);
          const doc = parseMap(await h.readFile(path));
          return doc ? text(await report(path, doc, worldOf(doc))) : fail(`${path} can't be read as a map.`);
        }
        runtime.ensureAllowed('write');
        let path: string;
        let current: MapDoc | null = null;
        let doc: MapDoc;
        if (a.op === 'create') {
          const want = a.path.replace(/\\/g, '/').replace(/^\/+/, '').trim();
          path = isMapPath(want) ? want : `${want}.osmap`;
          if (snap().entries.some((e) => e.path.toLowerCase() === path.toLowerCase())) return fail(`${path} already exists; use op=edit.`);
          doc = newMap(a.scale ?? 'world', { size: a.size, start: a.start, seed: a.seed });
        } else {
          path = mapFile(a.path);
          current = parseMap(await h.readFile(path));
          if (!current) return fail(`${path} can't be read as a map, so it was left alone.`);
          doc = current;
        }
        const world = worldOf(doc);
        const old = copyGround(world);
        world.begin();
        const put = (change: Partial<MapDoc>) => {
          doc = { ...doc, ...change };
          takeLists(world, doc);
        };
        const notes: string[] = [];
        if (a.kmWide) put({ settings: { ...doc.settings, km: a.kmWide / doc.w } });

        const along = (points: Pt[], radius: number) => (points.length < 2 ? points : (resample(points, Math.max(4, radius * 0.3)) as Pt[]));
        const kind = (s: { shape?: BrushShape }) => s.shape ?? 'rough';
        for (const s of a.land ?? []) for (const [x, y] of along(s.points, s.radius)) world.dig(x, y, s.radius, !s.sink, kind(s));
        if (a.land?.length) {
          world.settle();
          if (a.land.some((s) => !s.sink)) world.grown();
        }
        for (const s of a.terrain ?? [])
          for (let n = 0; n < (s.kind === 'plateau' ? 1 : s.passes ?? 4); n++) for (const [x, y] of along(s.points, s.radius)) world.sculpt(x, y, s.radius, s.kind, 1, s.height ?? 0.7, kind(s));
        for (const s of a.paint ?? []) for (const [x, y] of along(s.points, s.radius)) world.brush(x, y, s.radius, s.land === 'bare' ? null : s.land, s.shape ?? 'smooth');
        if (a.terrain?.some((s) => s.kind === 'valley')) world.fillBasins();
        if (a.land?.length || a.terrain?.length || a.addSprings?.length || a.addRivers?.length) {
          const springs = (a.addSprings ?? []).map(([x, y]) => world.spring(x, y, newMapId()));
          if (springs.some((s) => !s)) notes.push('A spring in the water was left out.');
          const made = springs.filter((s) => s !== null);
          for (const s of made) world.markLine(s.p);
          put({ rivers: world.reflow([...doc.rivers, ...made]) });
          for (const p of a.addRivers ?? []) put({ rivers: [...doc.rivers, world.drawn(chaikin(p, 2), newMapId())] });
        }
        if (a.land?.length || a.paint?.length || a.terrain?.length || a.addSprings?.length || a.addRivers?.length) doc = withGround(doc, world, old);

        if (a.removeIds?.length) {
          const rm = new Set(a.removeIds);
          const keep = <T extends { id: string }>(l: T[]) => l.filter((i) => !rm.has(i.id));
          put({ places: keep(doc.places), borders: keep(doc.borders), roads: keep(doc.roads), rivers: keep(doc.rivers), notes: keep(doc.notes) });
        }
        if (a.addBorders?.length)
          put({
            borders: [...doc.borders, ...a.addBorders.map((b, i) => ({
              id: newMapId(), name: cleanName(b.name), p: simplify(chaikin([...b.points, b.points[0]], 2), 1.5).slice(0, -1), c: b.color ? BORDER_COLORS.findIndex((c) => c.name === b.color) : (doc.borders.length + i) % BORDER_COLORS.length,
            }))],
          });
        const place = (name: string): MapPlace => {
          const low = name.trim().toLowerCase();
          const p = doc.places.find((q) => q.id === name) ?? doc.places.find((q) => q.name.toLowerCase() === low);
          if (!p) throw new McpPolicyError(`There is no place "${name}" on this map.`);
          return p;
        };
        const linked = (m: string) => mapFile(m);
        if (a.updatePlaces?.length)
          for (const u of a.updatePlaces) {
            const was = place(u.place);
            const [ox, oy] = spotOf(was);
            const nx = u.x ?? ox;
            const ny = u.y ?? oy;
            const next: MapPlace = { ...was, name: u.name ? cleanName(u.name) : was.name, r: u.size ? SIZE[u.size] : was.r, x: was.x + nx - ox, y: was.y + ny - oy, ...(was.at ? { at: [nx, ny] as Pt } : {}) };
            if (u.map === null) delete next.map;
            else if (u.map) next.map = linked(u.map);
            put({
              places: doc.places.map((p) => (p === was ? next : p)),
              notes: doc.notes.map((n) => (n.place === was.id ? { ...n, x: nx, y: ny } : n)),
            });
          }
        if (a.addPlaces?.length)
          put({
            places: [...doc.places, ...a.addPlaces.map((p): MapPlace => {
              const r = SIZE[p.size ?? 'medium'];
              // The name goes under the spot, where a settlement's houses don't cover it.
              return { id: newMapId(), name: cleanName(p.name), x: p.x, y: p.y + [0, 46, 60, 78][r] * doc.settings.sym, at: [p.x, p.y], r, ...(p.map ? { map: linked(p.map) } : {}) };
            })],
          });
        const spot = (w: string | Pt): Pt => (typeof w === 'string' ? [...spotOf(place(w))] : [w[0], w[1]]);
        for (const s of a.addSettlements ?? []) {
          const at = spot(s.at);
          const made = settlement(s.kind, at[0], at[1], s.size ?? 26 * doc.settings.sym, world.landAt(...at), (n) => packOf(n) === STARTER_PACK, Math.round(at[0] * 7 + at[1] * 13), newMapId).filter((q) => world.isLand(q.x, q.y));
          if (!made.length) notes.push(`No ${s.kind} at ${at.map(Math.round).join(', ')}: there is only water.`);
          put({ stamps: [...doc.stamps, ...made] });
        }
        if (a.addStamps?.length) {
          const unknown = [...new Set(a.addStamps.filter((s) => !packOf(s.stamp)).map((s) => s.stamp))];
          if (unknown.length) throw new McpPolicyError(`Unknown stamps: ${unknown.join(', ')}.`);
          put({ stamps: [...doc.stamps, ...a.addStamps.map((s, i) => ({ id: newMapId(), n: s.stamp, x: s.x, y: s.y, z: s.size ?? 38 * doc.settings.sym, v: i % 6 }))] });
          const wet = a.addStamps.filter((s) => !AFLOAT.test(s.stamp) && !world.isLand(s.x, s.y)).length;
          if (wet) notes.push(`${wet} of the stamps stand in the water.`);
        }
        for (const r of a.addRoads ?? []) {
          let p: number[][];
          if (r.points) p = simplify(chaikin(r.points, 2), 0.8);
          else {
            if (r.from === undefined || r.to === undefined) throw new McpPolicyError('A road needs from and to, or points.');
            if (r.kind === 'wall') throw new McpPolicyError(`Give points for a ${r.kind}.`);
            const way = world.route(spot(r.from), spot(r.to), { sea: r.kind === 'sea', easy: !r.direct });
            if (!way || (way.wet && r.kind !== 'sea')) {
              notes.push(`No ${r.kind} from ${String(r.from)} to ${String(r.to)}: there is water in between. A sea route would work.`);
              continue;
            }
            p = simplify(way.p, 0.8);
            notes.push(`${r.kind} from ${String(r.from)} to ${String(r.to)}: ${way.km < 10 ? Math.round(way.km * 10) / 10 : Math.round(way.km)} km${r.kind === 'sea' ? '' : `, about ${Math.max(1, Math.round(way.days))} days on foot`}`);
          }
          put({ roads: [...doc.roads, { id: newMapId(), k: r.kind, p }] });
        }
        if (a.takeOffNotes?.length) {
          const off = new Set(a.takeOffNotes.map((n) => h.resolve(n).toLowerCase()));
          put({ notes: doc.notes.filter((n) => !off.has(n.file.toLowerCase())) });
        }
        for (const n of a.putNotes ?? []) {
          const file = h.resolve(n.note);
          if (!/\.md$/i.test(file) || !snap().notes[file]) throw new McpPolicyError(`There is no note "${n.note}".`);
          const at = spot(n.at);
          const old = doc.notes.find((q) => q.file.toLowerCase() === file.toLowerCase());
          const on = typeof n.at === 'string' ? place(n.at).id : doc.places.find((p) => Math.hypot(spotOf(p)[0] - at[0], spotOf(p)[1] - at[1]) < 30 * doc.settings.sym)?.id;
          const pin = { id: old?.id ?? newMapId(), file, x: at[0], y: at[1], ...(on ? { place: on } : {}) };
          put({ notes: old ? doc.notes.map((q) => (q === old ? pin : q)) : [...doc.notes, pin] });
        }

        const before = current ?? { ...doc, stamps: [], roads: [], rivers: [], places: [], borders: [], ink: [], notes: [], ground: {} };
        const next = parseMap(serializeMap(commitMap(before, doc)))!;
        const res = await runtime.changeFile({
          clientId: h.client(), tool: 'osmium_map', summary: `${a.op === 'create' ? 'Create' : 'Edit'} map ${path}`, path, next: serializeMap(next),
          show: { before: current ? describeMap(current) : '', after: describeMap(next) },
        });
        if (!res.applied) return fail(res.message);
        return text({ message: [res.message, ...notes].join(' '), map: await report(res.path, next, worldOf(next)) });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    }
  );
}
