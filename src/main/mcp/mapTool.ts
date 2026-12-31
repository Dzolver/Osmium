/** The osmium_map tool (0.30): Claude reads maps and changes them the way a person does with the tools in the app. */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { borderColorName, describeMap, SKETCH_KEY, sketchMap } from '../../shared/map/describe';
import { borderArea, fitBorder, insideBorder, reshapeBorder, type Shape } from '../../shared/map/borderFit';
import { bordersAt, locationTag, mapPaths, pinNames, spotOf, type MapFacts } from '../../shared/map/locations';
import { cleanName, commitMap, copyGround, newMapId, parseMap, readText, serializeMap, takeLists, worldOf } from '../../shared/map/mapDoc';
import { chaikin, polygonMiddle, resample, rng, simplify, type Pt } from '../../shared/map/mapMath';
import { BORDER_COLORS, MORE_BORDER_COLORS, strokesOf, isMapPath, MAP_LISTS, MAP_LANDS, MAP_PAPERS, MAP_STYLES, STAMP_TINTS, ROAD_KINDS, type MapBorder, type MapDoc, type MapLand, type MapPaper, type MapPlace, type MapStamp, type MapStyle, type RoadKind } from '../../shared/map/mapTypes';
import { changeYears, factsOf, recordMap, setTimes, viewAt, type Alive, type Year } from '../../shared/map/mapTime';
import { newMap, withGround, type MapScale, type MapStart } from '../../shared/map/newMap';
import { aboutPath, aboutText } from '../../shared/map/about';
import { cornerNotations, isNotation, kmText, NOTATIONS, scaleOf } from '../../shared/map/notations';
import { classifyAttachment } from '../../shared/constants';
import { AFLOAT, isOwnStamp, OWN_STAMP, OWN_STAMP_FOLDER, packOf, settlement, STAMP_PACKS, STARTER_PACK } from '../../shared/map/stamps';
import type { BrushShape, Terrain, World } from '../../shared/map/world';
import { FONT_CATALOG } from '../../shared/fonts';
import { McpPolicyError, type McpRuntime } from './mcpRuntime';
import type { VaultSnapshot } from '../../shared/types';

type Result = { content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }>; isError?: boolean };
export interface MapToolHelpers {
  runtime: McpRuntime;
  readFile: (path: string) => Promise<string>;
  snap: () => VaultSnapshot;
  resolve: (path: string) => string;
  /** Which notes exist in a year, from their dates. */
  alive: () => Alive;
  client: () => string;
  text: (value: unknown) => Result;
  fail: (message: string) => Result;
}

// Lists of a fixed length, not z.tuple(): that becomes `items: [..]`, which Claude's API refuses with the whole tool.
const xy = z.array(z.number()).length(2) as unknown as z.ZodType<[number, number]>;
const where = z.union([z.string(), xy]).describe('The name of a place on this map, or [x, y].');
const strokes = { points: z.array(xy).min(1).max(400).describe('Path of the brush, map pixels.'), radius: z.number().min(4).max(2000), shape: z.enum(['smooth', 'rough', 'jagged', 'islands']).optional().describe('Edge of the brush. Land and terrain: rough unless set') };

interface Args {
  path?: string;
  op: 'list' | 'stamps' | 'find' | 'read' | 'route' | 'picture' | 'show' | 'create' | 'edit';
  query?: string;
  year?: number;
  setYears?: Array<{ id: string; from?: number | null; until?: number | null }>;
  at?: string | Pt;
  from?: string | Pt;
  to?: string | Pt;
  sea?: boolean;
  area?: [number, number, number, number];
  width?: number;
  style?: MapStyle;
  paper?: MapPaper;
  coastShadow?: number;
  grow?: boolean;
  naturalRivers?: boolean;
  gallery?: boolean;
  description?: string;
  aboutNote?: string;
  corners?: boolean;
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
  addBorders?: Array<{ name: string; points: Pt[]; color?: string; coast?: boolean; over?: boolean; shade?: boolean }>;
  putNotes?: Array<{ note: string; at: string | Pt }>;
  addRoads?: Array<{ kind: RoadKind; from?: string | Pt; to?: string | Pt; direct?: boolean; points?: Pt[]; coast?: boolean; over?: boolean; shade?: boolean; add?: Pt[][]; cut?: Pt[][]; nameAt?: Pt | null }>;
  updateBorders?: Array<{ border: string; name?: string; color?: string; points?: Pt[]; coast?: boolean; over?: boolean; shade?: boolean; add?: Pt[][]; cut?: Pt[][]; nameAt?: Pt | null }>;
  addStamps?: Array<{ stamp: string; x: number; y: number; size?: number } & StampLook>;
  scatterStamps?: Array<{ stamp: string; points: Pt[]; radius: number; size?: number; spacing?: number } & StampLook>;
  removeStamps?: Array<{ x: number; y: number; radius: number; stamp?: string }>;
  addLines?: Array<{ points: Pt[]; width?: number }>;
  addSettlements?: Array<{ kind: 'village' | 'town' | 'city'; at: string | Pt; size?: number }>;
  addTexts?: Array<{ text: string; x: number; y: number } & TextLook>;
  updateTexts?: Array<{ id: string; text?: string; x?: number; y?: number } & TextLook>;
  removeIds?: string[];
  takeOffNotes?: string[];
}
interface StampLook { color?: string; mirror?: boolean; turn?: number }
const stampLook = {
  color: z.enum(STAMP_TINTS.map((t) => t.name.toLowerCase()) as [string, ...string[]]).optional().describe('Dye it; as drawn unless set'),
  mirror: z.boolean().optional(),
  turn: z.number().min(-180).max(180).optional().describe('Degrees, clockwise'),
};
const stampHow = (s: StampLook): Pick<MapStamp, 'f' | 'c' | 'a'> => ({ ...(s.mirror ? { f: true } : {}), ...(s.color ? { c: STAMP_TINTS.find((t) => t.name.toLowerCase() === s.color)!.id } : {}), ...(s.turn ? { a: Math.round(s.turn) } : {}) });
interface TextLook { height?: number; turn?: number; arch?: number; spacing?: number; font?: string; color?: string; opacity?: number; outline?: string | null; bold?: boolean; italic?: boolean }
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const textLook = {
  height: z.number().min(2).max(4000).optional().describe('Height of the letters in map pixels; 60 unless set. On a world 200 for a continent, 60 for a landmark'),
  turn: z.number().min(-180).max(180).optional().describe('Degrees, clockwise'),
  arch: z.number().min(-340).max(340).optional().describe('Degrees of a circle the text covers; above 0 its middle is highest'),
  spacing: z.number().min(-10).max(200).optional().describe('Space between letters in hundredths of the height; 20 to 40 suits large areas'),
  font: z.enum(FONT_CATALOG.map((f) => f.id) as [string, ...string[]]).optional(),
  color: color.optional().describe('#rrggbb'),
  opacity: z.number().min(0.05).max(1).optional(),
  outline: color.nullable().optional().describe('Color of the outline; null for none'),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
};
/** What was asked for, in the words of the map file. */
const lookOf = (t: TextLook) => {
  const all = { z: t.height, a: t.turn, b: t.arch, g: t.spacing, f: t.font, c: t.color, o: t.opacity, h: t.outline, w: t.bold, i: t.italic };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined));
};
const SIZE = { small: 1, medium: 2, large: 3 } as const;

export function registerMapTool(server: McpServer, h: MapToolHelpers): void {
  const { runtime, text, fail, snap } = h;

  const pictures = () => snap().entries.filter((e) => e.kind === 'attachment' && classifyAttachment(e.extension) === 'image');
  const knownStamp = (n: string): boolean => (isOwnStamp(n) ? pictures().some((e) => e.path === n.slice(OWN_STAMP.length)) : Boolean(packOf(n)));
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
      if (doc) out.push(factsOf(e.path, doc));
    }
    return out;
  };
  const everyMap = async (year: Year = null) => {
    const out: Array<{ path: string; doc: MapDoc }> = [];
    for (const e of snap().entries) {
      if (e.kind !== 'map') continue;
      const doc = parseMap(await h.readFile(e.path).catch(() => ''));
      if (doc) out.push({ path: e.path, doc: viewAt(doc, year, h.alive()) });
    }
    return out;
  };
  const report = async (path: string, all: MapDoc, year: Year) => {
    const doc = viewAt(all, year, h.alive());
    const world: World = worldOf(doc);
    const when = (i: { s?: number; e?: number }) => ({ ...(i.s === undefined ? {} : { from: i.s }), ...(i.e === undefined ? {} : { until: i.e }) });
    const names = mapPaths(await facts({ path, doc: all })).get(path.toLowerCase()) ?? [];
    const { rows, step } = sketchMap(world);
    const r = (v: number) => Math.round(v);
    return {
      path, year: year ?? 'always', changesInYears: changeYears(all), about: doc.settings.about ?? null, inGallery: doc.settings.gallery === true, style: doc.settings.style ?? 'ink', paper: doc.settings.paper ?? 'old', coastShadow: doc.settings.coast ?? 0, size: [doc.w, doc.h], kmWide: Math.round(doc.settings.km * doc.w * 100) / 100, location: names.join(' > '),
      land: { key: SKETCH_KEY, columnWidth: r(step), rowHeight: r(step * 2), rows },
      places: doc.places.map((p) => ({ id: p.id, name: p.name, at: spotOf(p).map(r), ...(p.map ? { leadsTo: p.map } : {}), inside: bordersAt(doc.borders, ...spotOf(p)).map((b) => b.name), ...when(p) })),
      borders: doc.borders.map((b) => ({ id: b.id, name: b.name, color: borderColorName(b), middle: polygonMiddle(b.p).map(r), ...(b.coast ? { coast: true } : {}), ...(b.plain ? { shade: false } : {}), km2: r(borderArea(b) * doc.settings.km ** 2), ...when(b) })),
      texts: doc.texts.map((t) => ({ id: t.id, text: t.t, at: [r(t.x), r(t.y)], height: r(t.z), ...(t.a ? { turn: t.a } : {}), ...(t.b ? { arch: t.b } : {}), font: t.f, color: t.c, ...(t.o ? { opacity: t.o } : {}), ...when(t) })),
      notes: doc.notes.map((n) => ({ id: n.id, note: n.file, at: [r(n.x), r(n.y)], locationTag: locationTag([...names, ...pinNames(doc, n)]), ...when(n) })),
      roads: doc.roads.length > 60 ? `${doc.roads.length} roads` : doc.roads.map((q) => ({ id: q.id, kind: q.k, from: q.p[0].slice(0, 2).map(r), to: q.p[q.p.length - 1].slice(0, 2).map(r), ...when(q) })),
      rivers: doc.rivers.slice().sort((p, q) => q.p.length - p.p.length).slice(0, 30).map((q) => ({ id: q.id, from: q.p[0].slice(0, 2).map(r), to: q.p[q.p.length - 1].slice(0, 2).map(r) })),
      stamps: doc.stamps.length,
      compassAndScales: doc.stamps.filter((s) => isNotation(s.n)).map((s) => ({ id: s.id, stamp: s.n, at: [r(s.x), r(s.y)], ...(s.n.startsWith('Scale') ? { shows: kmText(scaleOf(s.z, doc.settings.km).km) } : {}) })),
      lines: doc.ink.slice(0, 60).map((l) => ({ id: l.id, from: l.p[0].slice(0, 2).map(r), to: l.p[l.p.length - 1].slice(0, 2).map(r) })),
    };
  };

  server.registerTool(
    'osmium_map',
    {
      title: 'Map',
      description:
        'Look at, create or change maps (.osmap) of the world: land, heights, rivers, painted ground, places, borders, free text, roads, stamps, style, paper and notes put on them. ' +
        'list: every map. stamps: names of all stamps, by pack, and pictures of the vault that can be used as stamps. find: where a note, place or border is, on all maps. read: one map in words. picture: see a map or a part of it as an image (use it to check your work). ' +
        'route: distance and days between two points without building a road. show: open a map for the user at a place, border or note. create and edit change maps. ' +
        'Positions are map pixels from the top left (a world is 7680 × 4320, a town 3840 × 2160). read returns a sketch of the land in letters, all places, ' +
        'borders, notes and their location tags: read before you edit. Notes on a map get location/World/Border/Place tags by themselves, so never write those ' +
        'tags by hand; borders name everything on open land inside them. A place with `map` leads to a smaller map. ' +
        'Maps change over time: with `year`, read, picture, find and show give the map of that year, and an edit counts from that year on: what you add begins then, what you remove ends then, what you change is different from then on. Without a year you see the map as it is in the end and edits count for all years. ' +
        'Rivers form by themselves on new land and run from high to low ground. Edits happen in this order: land, terrain, paint, rivers, borders, places, settlements, roads, stamps, notes, so a road can use a place added in the same call.',
      inputSchema: {
        path: z.string().optional().describe('Vault path or name of the map, e.g. "Maps/Aethelgard". Not needed for list, stamps and find.'),
        op: z.enum(['list', 'stamps', 'find', 'read', 'route', 'picture', 'show', 'create', 'edit']),
        year: z.number().int().min(0).max(9_999_999).optional().describe('The year of the world to look at or to change'),
        setYears: z.array(z.object({ id: z.string().describe('Name of a place, border or text, or the id of anything from read'), from: z.number().int().min(0).nullable().optional().describe('null: always there'), until: z.number().int().min(0).nullable().optional().describe('First year without it; null: open') })).max(300).optional().describe('edit: from when until when something is there. What you leave out stays'),
        query: z.string().max(200).optional().describe('find: words of a note title, place or border'),
        at: where.optional().describe('show: a place, border, note path or title, or [x, y]'),
        from: where.optional().describe('route'),
        to: where.optional().describe('route'),
        sea: z.boolean().optional().describe('route: by sea'),
        area: (z.array(z.number()).length(4) as unknown as z.ZodType<[number, number, number, number]>).optional().describe('picture: left, top, width, height in map pixels; the whole map unless set'),
        width: z.number().int().min(200).max(1600).optional().describe('picture: width in pixels, 1100 unless set'),
        style: z.enum(MAP_STYLES.map((p) => p.id) as [MapStyle, ...MapStyle[]]).optional().describe(`The whole look: ${MAP_STYLES.map((s) => `${s.id} (${s.about.toLowerCase()})`).join(', ')}. ink unless set. Nothing else on the map changes`),
        paper: z.enum(MAP_PAPERS.map((p) => p.id) as [MapPaper, ...MapPaper[]]).optional().describe('For the styles ink, ancient and engraving'),
        coastShadow: z.number().min(0).max(100).optional().describe('Extra shadow along the coasts; 0 is standard'),
        grow: z.boolean().optional().describe('Trees, hills and peaks grow in the paint'),
        naturalRivers: z.boolean().optional().describe('Rivers form by themselves; false takes those rivers away'),
        gallery: z.boolean().optional().describe('Show the map in the gallery'),
        description: z.string().max(20000).optional().describe('create: Markdown for the note that describes the map. Every map gets such a note; edit it later with osmium_edit_note'),
        aboutNote: z.string().optional().describe('edit: use this existing note as the description of the map'),
        corners: z.boolean().optional().describe('Put a compass and both scales in the corners'),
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
        addBorders: z.array(z.object({ name: z.string().min(1).max(80), points: z.array(xy).min(3).max(400), color: z.string().max(20).optional().describe(`${[...BORDER_COLORS, ...MORE_BORDER_COLORS].map((c) => c.name).join(', ')}, or #rrggbb`), shade: z.boolean().optional().describe('false: only the line, without the wash inside'), coast: z.boolean().optional().describe('Reach to the coast and run along it; true for new borders'), over: z.boolean().optional().describe('Keep the line where it crosses other borders; normally it ends at them') })).max(60).optional().describe('Rough points are enough: the line is fitted to the coast and to its neighbors'),
        updateBorders: z.array(z.object({ border: z.string().describe('Name or id'), name: z.string().min(1).max(80).optional(), color: z.string().max(20).optional().describe(`${[...BORDER_COLORS, ...MORE_BORDER_COLORS].map((c) => c.name).join(', ')}, or #rrggbb`), shade: z.boolean().optional().describe('false: only the line, without the wash inside'), add: z.array(z.array(xy).min(3).max(400)).max(20).optional().describe('Outlines of land to add; other borders give it up'), cut: z.array(z.array(xy).min(3).max(400)).max(20).optional().describe('Outlines of land to take away from this border only'), nameAt: xy.nullable().optional().describe('Where its name stands, inside the border; null: in the middle'), points: z.array(xy).min(3).max(400).optional(), coast: z.boolean().optional().describe('Reach to the coast and run along it'), over: z.boolean().optional().describe('Keep the line where it crosses other borders; normally it ends at them') })).max(60).optional(),
        putNotes: z.array(z.object({ note: z.string().describe('Note path or title'), at: where })).max(500).optional().describe('A note has one spot per map; putting it again moves it'),
        addRoads: z.array(z.object({ kind: z.enum(ROAD_KINDS as unknown as [string, ...string[]]), from: where.optional(), to: where.optional(), direct: z.boolean().optional().describe('Straight on instead of round mountains'), points: z.array(xy).min(2).max(400).optional().describe('Draw it by hand instead of from/to; needed for wall') })).max(200).optional(),
        addSettlements: z.array(z.object({ kind: z.enum(['village', 'town', 'city']), at: where, size: z.number().min(6).max(200).optional().describe('Height of a house, 26 unless set') })).max(100).optional(),
        addStamps: z.array(z.object({ stamp: z.string(), x: z.number(), y: z.number(), size: z.number().min(4).max(600).optional(), ...stampLook })).max(3000).optional().describe(`Compass and scales (their kilometres fit by themselves): ${NOTATIONS.join(', ')}. Starter stamps: ${Object.keys(STARTER_PACK.stamps).join(', ')}. More in packs the user can download (op stamps lists their names): ${STAMP_PACKS.slice(1).map((p) => p.name).join(', ')}. A picture of the vault works too: "file:Stamps/Dragon.png"`),
        scatterStamps: z.array(z.object({ stamp: z.string(), ...strokes, size: z.number().min(4).max(600).optional(), spacing: z.number().min(0.4).max(6).optional().describe('Distance between stamps compared to their size, 1.4 unless set'), ...stampLook })).max(60).optional().describe('Many of one stamp along a brush path, e.g. a wood or a mountain range'),
        removeStamps: z.array(z.object({ x: z.number(), y: z.number(), radius: z.number().positive().max(10000), stamp: z.string().optional().describe('Only stamps with this name') })).max(100).optional(),
        addLines: z.array(z.object({ points: z.array(xy).min(2).max(1000), width: z.number().min(0.5).max(60).optional() })).max(300).optional().describe('Lines drawn with the quill'),
        addTexts: z.array(z.object({ text: z.string().min(1).max(200), x: z.number(), y: z.number(), ...textLook })).max(200).optional().describe('Free text that names seas, lands and landmarks. x, y is its middle'),
        updateTexts: z.array(z.object({ id: z.string().describe('Id, or the exact text'), text: z.string().min(1).max(200).optional(), x: z.number().optional(), y: z.number().optional(), ...textLook })).max(200).optional(),
        removeIds: z.array(z.string()).optional().describe('Ids of places, borders, texts, roads, rivers, lines, notes, compasses or scales on the map (from read)'),
        takeOffNotes: z.array(z.string()).optional().describe('Note paths or titles to take off this map'),
      },
    },
    async (raw: unknown): Promise<Result> => {
      try {
        const a = raw as Args;
        if (a.op === 'stamps') {
          runtime.ensureAllowed('read');
          return text({
            compassAndScales: NOTATIONS,
            packs: STAMP_PACKS.map((p) => ({ name: p.name, ...(p === STARTER_PACK ? { alwaysThere: true } : {}), stamps: Object.keys(p.stamps) })),
            ownPictures: pictures().filter((e) => e.path.toLowerCase().split('/').includes(OWN_STAMP_FOLDER.toLowerCase())).map((e) => `${OWN_STAMP}${e.path}`),
            note: 'Stamps of a pack the user has not downloaded are shown by a pale stand-in until they do (Stamps tool, Get more stamps).',
          });
        }
        if (a.op === 'list') {
          runtime.ensureAllowed('read');
          const all = await everyMap();
          const names = mapPaths(all.map(({ path, doc }) => ({ path, places: doc.places, borders: doc.borders, notes: doc.notes })));
          return text({
            maps: all.map(({ path, doc }) => ({
              path, location: (names.get(path.toLowerCase()) ?? []).join(' > '), kmWide: Math.round(doc.settings.km * doc.w * 100) / 100, places: doc.places.length, borders: doc.borders.map((b) => b.name), notes: doc.notes.length,
              leadsTo: doc.places.flatMap((p) => (p.map ? [p.map] : [])), about: doc.settings.about ?? null, inGallery: doc.settings.gallery === true,
            })),
          });
        }
        if (a.op === 'find') {
          runtime.ensureAllowed('read');
          const words = (a.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
          if (!words.length) return fail('find needs a query.');
          const all = await everyMap(a.year);
          const names = mapPaths(all.map(({ path, doc }) => ({ path, places: doc.places, borders: doc.borders, notes: doc.notes })));
          const fits = (s: string) => words.every((w) => s.toLowerCase().includes(w));
          const out = all.flatMap(({ path, doc }) => {
            const start = names.get(path.toLowerCase()) ?? [];
            const spot = (p: Pt) => p.map(Math.round);
            return [
              ...doc.places.filter((p) => fits(p.name)).map((p) => ({ kind: 'place', name: p.name, map: path, at: spot(spotOf(p)), location: [...start, ...pinNames(doc, { x: spotOf(p)[0], y: spotOf(p)[1], place: p.id })].join(' > '), ...(p.map ? { leadsTo: p.map } : {}) })),
              ...doc.borders.filter((b) => fits(b.name)).map((b) => ({ kind: 'border', name: b.name, map: path, at: spot(polygonMiddle(b.p)), location: [...start, b.name].join(' > ') })),
              ...doc.notes.filter((n) => fits(`${n.file} ${snap().notes[n.file]?.title ?? ''}`)).map((n) => ({ kind: 'note', name: snap().notes[n.file]?.title ?? n.file, note: n.file, map: path, at: spot([n.x, n.y]), location: [...start, ...pinNames(doc, n)].join(' > ') })),
            ];
          });
          return text({ count: out.length, found: out.slice(0, 200) });
        }
        if (!a.path) return fail(`${a.op} needs the path of a map.`);
        if (a.op === 'picture') {
          runtime.ensureAllowed('read');
          const path = mapFile(a.path);
          const doc = parseMap(await h.readFile(path));
          if (!doc) return fail(`${path} can't be read as a map.`);
          let area = a.area;
          if (area) {
            const w = Math.min(doc.w, Math.max(120, area[2]));
            const hi = Math.min(doc.h, Math.max(120, area[3]));
            area = [Math.max(0, Math.min(doc.w - w, area[0])), Math.max(0, Math.min(doc.h - hi, area[1])), w, hi];
            if (hi / w > 3) return fail('That area is too narrow. Make it wider.');
          }
          const pic = (await runtime.ui({ kind: 'mapPicture', path, width: a.width ?? 1100, ...(area ? { area } : {}), ...(a.year === undefined ? {} : { year: a.year }) })) as { base64: string; width: number; height: number };
          const [x, y, w, hi] = area ?? [0, 0, doc.w, doc.h];
          return {
            content: [
              { type: 'image', data: pic.base64, mimeType: 'image/jpeg' },
              { type: 'text', text: `${path}${a.year === undefined ? '' : ` in ${a.year}`}: map pixels ${Math.round(x)} to ${Math.round(x + w)} across and ${Math.round(y)} to ${Math.round(y + hi)} down, ${pic.width} × ${pic.height} image pixels. One image pixel is ${Math.round((w / pic.width) * 100) / 100} map pixels.` },
            ],
          };
        }
        if (a.op === 'show') {
          const path = mapFile(a.path);
          const file = parseMap(await h.readFile(path));
          if (!file) return fail(`${path} can't be read as a map.`);
          const doc = viewAt(file, a.year ?? null, h.alive());
          let what: { kind: 'note' | 'place' | 'border'; name: string } | undefined;
          if (typeof a.at === 'string') {
            const low = a.at.trim().toLowerCase();
            const p = doc.places.find((q) => q.name.toLowerCase() === low);
            const b = doc.borders.find((q) => q.name.toLowerCase() === low);
            if (p || b) what = { kind: p ? 'place' : 'border', name: (p ?? b)!.name };
            else {
              const file = h.resolve(a.at);
              const n = doc.notes.find((q) => q.file.toLowerCase() === file.toLowerCase());
              if (!n) return fail(`"${a.at}" is not on ${path}. Use op find to see where it is.`);
              what = { kind: 'note', name: n.file };
            }
          } else if (a.at) what = { kind: 'place', name: `@${Math.round(a.at[0])},${Math.round(a.at[1])},${Math.round(doc.w / 4)}` };
          await runtime.ui({ kind: 'showMap', path, ...(what ? { what } : {}), ...(a.year === undefined ? {} : { year: a.year }) });
          runtime.note('osmium_map', 'ui', `Showed the map ${path}`, path);
          return text(`${path} is open${typeof a.at === 'string' ? ` at ${a.at}` : ''}.`);
        }
        if (a.op === 'route') {
          runtime.ensureAllowed('read');
          const path = mapFile(a.path);
          const doc = parseMap(await h.readFile(path));
          if (!doc) return fail(`${path} can't be read as a map.`);
          Object.assign(doc, viewAt(doc, a.year ?? null));
          if (a.from === undefined || a.to === undefined) return fail('route needs from and to.');
          const spot = (w: string | Pt): Pt => {
            if (typeof w !== 'string') return [w[0], w[1]];
            const p = doc.places.find((q) => q.id === w || q.name.toLowerCase() === w.trim().toLowerCase());
            if (!p) throw new McpPolicyError(`There is no place "${w}" on this map.`);
            return [...spotOf(p)];
          };
          const [s, e] = [spot(a.from), spot(a.to)];
          const way = worldOf(doc).route(s, e, { sea: a.sea });
          const straight = Math.round(Math.hypot(s[0] - e[0], s[1] - e[1]) * doc.settings.km * 10) / 10;
          if (!way || (way.wet && !a.sea)) return text({ straightKm: straight, way: null, message: a.sea ? 'There is no way by sea.' : 'There is water in between. Try sea: true.' });
          return text({ straightKm: straight, km: Math.round(way.km * 10) / 10, ...(a.sea ? {} : { daysOnFoot: Math.round(way.days * 10) / 10 }) });
        }
        if (a.op === 'read') {
          runtime.ensureAllowed('read');
          const path = mapFile(a.path);
          const doc = parseMap(await h.readFile(path));
          return doc ? text(await report(path, doc, a.year ?? null)) : fail(`${path} can't be read as a map.`);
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
          const names = new Set(snap().entries.filter((e) => e.kind === 'markdown').map((e) => e.name.toLowerCase()));
          doc = { ...doc, settings: { ...doc.settings, about: aboutPath(path, (p) => names.has((p.split('/').pop() ?? p).toLowerCase())) } };
        } else {
          path = mapFile(a.path);
          current = parseMap(await h.readFile(path));
          if (!current) return fail(`${path} can't be read as a map, so it was left alone.`);
          doc = current;
        }
        const year: Year = a.year ?? null;
        const seen = (doc = viewAt(doc, year, h.alive()));
        const world = worldOf(doc);
        const old = copyGround(world);
        world.begin();
        const put = (change: Partial<MapDoc>) => {
          doc = { ...doc, ...change };
          takeLists(world, doc);
        };
        const notes: string[] = [];
        if (a.kmWide) put({ settings: { ...doc.settings, km: a.kmWide / doc.w } });
        if (a.style) put({ settings: { ...doc.settings, style: a.style === 'ink' ? undefined : a.style } });
        if (a.paper) put({ settings: { ...doc.settings, paper: a.paper === 'old' ? undefined : a.paper } });
        if (a.coastShadow !== undefined) put({ settings: { ...doc.settings, coast: Math.round(a.coastShadow) || undefined } });
        if (a.grow !== undefined) put({ settings: { ...doc.settings, grow: a.grow } });
        if (a.gallery !== undefined) put({ settings: { ...doc.settings, gallery: a.gallery || undefined } });
        if (a.aboutNote) {
          const file = h.resolve(a.aboutNote);
          if (!snap().notes[file]) throw new McpPolicyError(`There is no note "${a.aboutNote}".`);
          put({ settings: { ...doc.settings, about: file } });
        }
        let ground = false;
        if (a.naturalRivers !== undefined && a.naturalRivers !== doc.settings.water) {
          put({ settings: { ...doc.settings, water: a.naturalRivers } });
          if (a.naturalRivers) {
            world.markAll();
            ground = true;
          }
          put({ rivers: a.naturalRivers ? world.reflow(doc.rivers) : doc.rivers.filter((r) => r.k !== 'auto') });
          world.begin();
        }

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
        if (ground || a.land?.length || a.paint?.length || a.terrain?.length || a.addSprings?.length || a.addRivers?.length) doc = withGround(doc, world, old);

        if (a.removeIds?.length) {
          const rm = new Set(a.removeIds);
          const keep = <T extends { id: string }>(l: T[]) => l.filter((i) => !rm.has(i.id));
          put({ places: keep(doc.places), borders: keep(doc.borders), roads: keep(doc.roads), rivers: keep(doc.rivers), notes: keep(doc.notes), ink: keep(doc.ink), texts: keep(doc.texts), stamps: keep(doc.stamps) });
        }
        for (const u of a.updateTexts ?? []) {
          const was = doc.texts.find((t) => t.id === u.id) ?? doc.texts.find((t) => t.t.toLowerCase() === u.id.trim().toLowerCase());
          if (!was) throw new McpPolicyError(`There is no text "${u.id}" on this map.`);
          const next = readText({ ...was, ...(u.text ? { t: u.text } : {}), ...(u.x !== undefined ? { x: u.x } : {}), ...(u.y !== undefined ? { y: u.y } : {}), ...lookOf(u) }, was.id, doc.w, doc.h);
          if (next) put({ texts: doc.texts.map((t) => (t === was ? next : t)) });
        }
        if (a.addTexts?.length)
          put({ texts: [...doc.texts, ...a.addTexts.map((t) => readText({ t: t.text, x: t.x, y: t.y, ...lookOf(t) }, newMapId(), doc.w, doc.h)).filter((t) => t !== null)] });
        const isLand = (x: number, y: number) => world.isLand(x, y);
        const smooth = (points: Pt[]) => simplify(chaikin([...points, points[0]], 2), 1.5).slice(0, -1);
        /** A drawn outline, up to the coast and to the borders that are there. */
        const outlineOf = (line: number[][] | Shape, coast: boolean, others: MapDoc['borders']) => {
          const shape = fitBorder(line, { isLand, coast, others, reach: doc.w / 110 });
          if (!shape) throw new McpPolicyError('Other borders already cover this area. Use other points, or over: true.');
          return shape;
        };
        const inkOf = (color: string): { c: number; col?: string } => {
          const named = BORDER_COLORS.findIndex((c) => c.name.toLowerCase() === color.toLowerCase());
          if (named >= 0) return { c: named };
          const col = MORE_BORDER_COLORS.find((c) => c.name.toLowerCase() === color.toLowerCase())?.ink ?? color.toLowerCase();
          if (!/^#[0-9a-f]{6}$/.test(col)) throw new McpPolicyError(`"${color}" is not a color. Use a name from the list or #rrggbb.`);
          return { c: strokesOf(col), col };
        };
        for (const b of a.addBorders ?? []) {
          const coast = b.coast !== false;
          put({
            borders: [...doc.borders, {
              id: newMapId(), name: cleanName(b.name), ...outlineOf(smooth(b.points), coast, b.over ? [] : doc.borders),
              ...(b.color ? inkOf(b.color) : { c: doc.borders.length % BORDER_COLORS.length }), ...(coast ? { coast } : {}), ...(b.shade === false ? { plain: true } : {}),
            }],
          });
        }
        const place = (name: string): MapPlace => {
          const low = name.trim().toLowerCase();
          const p = doc.places.find((q) => q.id === name) ?? doc.places.find((q) => q.name.toLowerCase() === low);
          if (!p) throw new McpPolicyError(`There is no place "${name}" on this map.`);
          return p;
        };
        for (const u of a.updateBorders ?? []) {
          const low = u.border.trim().toLowerCase();
          const was = doc.borders.find((b) => b.id === u.border) ?? doc.borders.find((b) => b.name.toLowerCase() === low);
          if (!was) throw new McpPolicyError(`There is no border "${u.border}" on this map.`);
          const { coast: had, plain, ...rest } = was;
          const coast = u.coast ?? had ?? false;
          const others = u.over ? [] : doc.borders.filter((b) => b !== was);
          let next: MapBorder = { ...rest, ...(coast ? { coast } : {}), ...((u.shade ?? !plain) ? {} : { plain: true }), ...(u.name ? { name: cleanName(u.name) } : {}) };
          if (u.color) {
            const { col: _col, ...bare } = next;
            next = { ...bare, ...inkOf(u.color) };
          }
          const shaped = (b: MapBorder, s: Shape): MapBorder => {
            const { more: _more, at, ...bare } = b;
            return { ...bare, ...s, ...(at && insideBorder(s, ...at) ? { at } : {}) };
          };
          if (u.points || (coast && !had)) next = shaped(next, outlineOf(u.points ? smooth(u.points) : was, coast, others));
          put({ borders: doc.borders.map((b) => (b === was ? next : b)) });
          for (const [how, list] of [['add', u.add ?? []], ['cut', u.cut ?? []]] as const)
            for (const points of list) {
              const now = doc.borders.find((b) => b.id === was.id)!;
              const out = reshapeBorder(now, smooth(points), how, { isLand, others: doc.borders, reach: doc.w / 300 });
              if (out.get(was.id) === null) throw new McpPolicyError(`Nothing would be left of "${was.name}". Use removeIds to remove it.`);
              put({ borders: doc.borders.map((b) => { const s = out.get(b.id); return s ? shaped(b, s) : b; }) });
              const also = doc.borders.filter((b) => b.id !== was.id && out.has(b.id)).map((b) => b.name);
              if (also.length) notes.push(`${was.name} grew, so these changed too: ${also.join(', ')}.`);
            }
          if (u.nameAt !== undefined) {
            const { at: _at, ...now } = doc.borders.find((b) => b.id === was.id)!;
            const spot = u.nameAt;
            if (spot && !insideBorder(now, ...spot)) throw new McpPolicyError(`The name of "${now.name}" has to stand inside the border.`);
            put({ borders: doc.borders.map((b) => (b.id === was.id ? { ...now, ...(spot ? { at: spot } : {}) } : b)) });
          }
        }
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
        for (const r of a.removeStamps ?? []) put({ stamps: doc.stamps.filter((s) => Math.hypot(s.x - r.x, s.y - s.z * 0.35 - r.y) > r.radius || (r.stamp !== undefined && s.n.toLowerCase() !== r.stamp.trim().toLowerCase())) });
        for (const s of a.scatterStamps ?? []) {
          if (!knownStamp(s.stamp)) throw new McpPolicyError(`Unknown stamp to scatter: ${s.stamp}.`);
          const size = s.size ?? 38 * doc.settings.sym;
          const gap = size * (s.spacing ?? 1.4);
          const random = rng(Math.round(s.points[0][0] * 3 + s.points[0][1] * 7) + doc.stamps.length);
          const made: MapStamp[] = [];
          const afloat = AFLOAT.test(s.stamp);
          for (const [x, y] of along(s.points, s.radius))
            for (let i = 0; i < 24 && doc.stamps.length + made.length < 50_000; i++) {
              const t = random() * Math.PI * 2;
              const d = s.radius * Math.sqrt(random());
              const X = x + Math.cos(t) * d;
              const Y = y + Math.sin(t) * d;
              const k = world.index(X, Y);
              if (k < 0 || afloat === world.isLand(X, Y) || (!afloat && world.blocked(k)) || made.some((q) => Math.abs(q.x - X) < gap && Math.abs(q.y - Y) * 1.7 < gap)) continue;
              made.push({ id: newMapId(), n: s.stamp, x: X, y: Y, z: size * (0.88 + 0.24 * random()), v: Math.floor(random() * 6), ...stampHow(s) });
            }
          if (!made.length) notes.push(`There was no room for ${s.stamp}.`);
          put({ stamps: [...doc.stamps, ...made] });
        }
        if (a.corners) put({ stamps: [...doc.stamps.filter((s) => !isNotation(s.n)), ...cornerNotations(doc.w, doc.h, newMapId)] });
        if (a.addLines?.length) put({ ink: [...doc.ink, ...a.addLines.map((l) => ({ id: newMapId(), w: l.width ?? 4 * doc.settings.sym, p: simplify(chaikin(l.points, 2), 0.6) }))] });
        if (a.addStamps?.length) {
          const unknown = [...new Set(a.addStamps.filter((s) => !knownStamp(s.stamp) && !isNotation(s.stamp)).map((s) => s.stamp))];
          if (unknown.length) throw new McpPolicyError(`Unknown stamps: ${unknown.join(', ')}.`);
          put({ stamps: [...doc.stamps, ...a.addStamps.map((s, i) => ({ id: newMapId(), n: s.stamp, x: s.x, y: s.y, z: s.size ?? 38 * doc.settings.sym, v: i % 6, ...(isNotation(s.stamp) ? {} : stampHow(s)) }))] });
          const wet = a.addStamps.filter((s) => !AFLOAT.test(s.stamp) && !isNotation(s.stamp) && !world.isLand(s.x, s.y)).length;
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

        // What was done to the map of that year, written into the whole map.
        doc = recordMap(current ?? seen, seen, doc, current ? year : null);
        for (const t of a.setYears ?? []) {
          // An id, or else the one place, border or text with that name, whatever the year.
          const byId = MAP_LISTS.flatMap((k) => (doc[k] as Array<{ id: string; s?: number; e?: number }>).filter((i) => i.id === t.id).map((i) => [k, i] as const));
          const named = (v: string) => v.toLowerCase() === t.id.toLowerCase();
          const found = byId.length ? byId : [
            ...doc.places.filter((i) => named(i.name)).map((i) => ['places', i] as const),
            ...doc.borders.filter((i) => named(i.name)).map((i) => ['borders', i] as const),
            ...doc.texts.filter((i) => named(i.t)).map((i) => ['texts', i] as const),
          ];
          if (!found.length) throw new McpPolicyError(`Nothing on this map has the id or name "${t.id}".`);
          if (found.length > 1) throw new McpPolicyError(`More than one thing is called "${t.id}". Use the id: ${found.map((f) => f[1].id).join(', ')}.`);
          const [list, was] = found[0];
          const pick = (v: number | null | undefined, old: number | undefined) => (v === undefined ? old : v ?? undefined);
          doc = setTimes(doc, list, was.id, { s: pick(t.from, was.s), e: pick(t.until, was.e) });
        }
        const before = current ?? { ...doc, stamps: [], roads: [], rivers: [], places: [], borders: [], ink: [], notes: [], ground: {} };
        const next = parseMap(serializeMap(commitMap(before, doc)))!;
        const res = await runtime.changeFile({
          clientId: h.client(), tool: 'osmium_map', summary: `${a.op === 'create' ? 'Create' : 'Edit'} map ${path}`, path, next: serializeMap(next),
          show: { before: current ? describeMap(current) : '', after: describeMap(next) },
        });
        if (!res.applied) return fail(res.message);
        // The note that describes a new map, with the map in it.
        if (a.op === 'create' && next.settings.about) {
          const about = await runtime.changeFile({ clientId: h.client(), tool: 'osmium_map', summary: `Note about the map ${res.path}`, path: next.settings.about, next: aboutText(res.path, a.description) });
          notes.push(about.applied ? `Its description is in ${about.path}.` : 'Its description note was not made.');
        } else if (a.description) notes.push('description is only for create. Change the note named under about with osmium_edit_note.');
        return text({ message: [res.message, ...notes].join(' '), map: await report(res.path, next, year) });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    }
  );
}
