/** The maps of the sample vault (0.30), built from a short recipe instead of a large file. */
import { blur, chaikin, insidePolygon, step, type Pt } from '../../shared/map/mapMath';
import { commitMap, emptyMap, serializeMap, takeLists } from '../../shared/map/mapDoc';
import type { MapDoc, MapPlace, MapRoad, MapStamp, RoadKind } from '../../shared/map/mapTypes';
import { aboutText } from '../../shared/map/about';
import { cornerNotations } from '../../shared/map/notations';
import { withGround } from '../../shared/map/newMap';
import { packOf, STARTER_PACK, standIn } from '../../shared/map/stamps';
import { CHANNELS, LAND_INDEX, World } from '../../shared/map/world';
import recipe from './sampleMaps.json';

const WORLD = '06 - Maps/Aethelgard.osmap';
const TOWN = '06 - Maps/Virelia Spire.osmap';
const ABOUT = { world: '06 - Maps/Aethelgard.md', town: '06 - Maps/Virelia Spire map.md' };
const pairs = (flat: readonly number[], n = 2) => Array.from({ length: flat.length / n }, (_, i) => flat.slice(i * n, i * n + n));
const own = (n: string) => (packOf(n) === STARTER_PACK ? n : standIn(n));
const ids = (prefix: string) => { let i = 0; return () => `${prefix}${(i++).toString(36)}`; };

function world(): MapDoc {
  const { seed, marbles, stamps, roads, places } = recipe.world;
  const id = ids('w');
  const blank = emptyMap(7680, 4320, seed, 'sample-world');
  const w = new World(blank.w, blank.h, seed);
  w.pour(marbles);
  w.shape();
  w.settle();
  const list = places.map(([name, x, y, r]): MapPlace => {
    const size = Number(r);
    const p: MapPlace = { id: id(), name: String(name), x: Number(x), y: Number(y), at: [Number(x), Number(y) - [0, 46, 60, 78][size]], r: size };
    return name === 'Virelia Spire' ? { ...p, map: TOWN } : p;
  });
  const ways = roads.map((r): MapRoad => ({ id: id(), k: r[0] as RoadKind, p: pairs(r[1] as number[]) }));
  const things = stamps.map((s): MapStamp => ({ id: id(), n: own(String(s[0])), x: Number(s[1]), y: Number(s[2]), z: Number(s[3]), v: Number(s[4]), ...(s[5] ? { big: true } : {}) }));
  Object.assign(w, { places: list, roads: ways, stamps: things });
  w.markAll();
  w.grown();
  const rivers = w.reflow([]);
  const find = (name: string) => list.find((p) => p.name === name)!;
  const pin = (file: string, name: string) => ({ id: id(), file, x: find(name).at![0], y: find(name).at![1], place: find(name).id });
  const reach = chaikin([[2650, 260], [5300, 240], [5760, 700], [5700, 1500], [5480, 1960], [4600, 2060], [3900, 1900], [3300, 1500], [2560, 900], [2650, 260]], 2).slice(0, -1);
  return withGround({
    ...blank,
    rivers,
    settings: { ...blank.settings, about: ABOUT.world, gallery: true },
    stamps: [...things, ...cornerNotations(blank.w, blank.h, id)],
    roads: ways,
    places: list,
    borders: [{ id: id(), name: 'Northern Reach', p: reach, c: 1 }],
    notes: [
      pin('03 - Locations/Ashen Bastion.md', 'Ashen Bastion'), pin('02 - Factions/Iron Lantern Guild.md', 'Ashen Bastion'), pin('03 - Locations/Virelia Spire.md', 'Virelia Spire'),
      pin('03 - Locations/Rift of Cinders.md', 'Rift of Cinders'), { id: id(), file: '03 - Locations/Northern Reach.md', x: 4250, y: 1350 },
    ],
  }, w);
}

function town(): MapDoc {
  const t = recipe.town;
  const id = ids('t');
  const blank = emptyMap(t.w, t.h, 77, 'sample-town');
  const settings = { ...blank.settings, sym: 2, km: 0.0006, grow: false, water: false, smooth: true, about: ABOUT.town, gallery: true };
  const w = new World(t.w, t.h, 77);
  takeLists(w, { ...blank, settings });
  const coast = pairs(t.coast);
  for (let y = 0; y < w.gh; y++) for (let x = 0; x < w.gw; x++) w.base[y * w.gw + x] = insidePolygon(coast, (x + 0.5) * w.cell, (y + 0.5) * w.cell) ? 0 : 1.1;
  w.base.set(blur(w.base, w.gw, w.gh, 3));
  w.shape();
  w.settle();
  for (let i = 0; i < w.f.length; i++) {
    const green = Math.sin(i * 0.0007) * 0.02;
    const x = i % w.gw;
    const y = Math.floor(i / w.gw);
    const wet = 0.5 + 0.16 * Math.sin(x * 0.021 + 2 * Math.sin(y * 0.017)) + 0.1 * Math.sin(y * 0.031 + x * 0.008) + green;
    w.paint[i * CHANNELS + LAND_INDEX.meadow] = step(wet, 0.42, 0.47) * 255;
    w.paint[i * CHANNELS + LAND_INDEX.forest] = step(wet, 0.6, 0.65) * 255;
    w.paint[i * CHANNELS + 7] = 255;
  }
  const walls: MapRoad[] = [];
  const gates = pairs(t.gates) as Pt[];
  for (const [ax, ay, bx, by] of t.walls) {
    // Leave the gates open.
    const l = Math.hypot(bx - ax, by - ay);
    const u = [(bx - ax) / l, (by - ay) / l];
    const at = (s: number) => [ax + u[0] * s, ay + u[1] * s];
    const gate = gates.map((g) => ({ g, s: (g[0] - ax) * u[0] + (g[1] - ay) * u[1] })).find(({ g, s }) => s > -40 && s < l + 40 && Math.hypot(at(s)[0] - g[0], at(s)[1] - g[1]) < 60);
    for (const [from, to] of gate ? [[0, gate.s - 66], [gate.s + 66, l]] : [[0, l]]) if (to - from > 14) walls.push({ id: id(), k: 'wall', bare: true, p: [at(from), at(to)] });
  }
  const places: MapPlace[] = [
    { id: 'market', name: 'Market square', x: 1844, y: 1120, r: 1 }, { id: 'harbor', name: 'Harbor', x: 3250, y: 1180, r: 1 },
    { id: 'gate', name: 'Old Road Gate', x: 780, y: 1050, r: 1 }, { id: 'archive', name: 'The Archive', x: 2340, y: 900, r: 1 },
  ];
  return withGround({
    ...blank, settings, places,
    stamps: t.stamps.map((s, i): MapStamp => ({ id: id(), n: own(String(s[0])), x: Number(s[1]), y: Number(s[2]), z: Number(s[3]), v: (i * 7) % 6, ...(/Keep|Church|Gatehouse/.test(String(s[0])) ? { big: true } : {}) })).concat(cornerNotations(t.w, t.h, id)),
    rivers: [{ id: id(), k: 'drawn', p: pairs(t.river, 3) }],
    roads: [...t.roads.map((r): MapRoad => ({ id: id(), k: r[0] as RoadKind, p: pairs(r[1] as number[]) })), ...walls],
    notes: [
      { id: 'n1', file: '02 - Factions/Order of Vellum.md', x: 2340, y: 900, place: 'archive' }, { id: 'n2', file: '01 - Characters/Archivist Corvus.md', x: 2340, y: 900, place: 'archive' },
      { id: 'n3', file: '01 - Characters/Lyra Vance.md', x: 3250, y: 1180, place: 'harbor' },
    ],
  }, w);
}

export function sampleMaps(): Record<string, string> {
  const done = (d: MapDoc) => serializeMap(commitMap(emptyMap(d.w, d.h, d.seed, d.id), d, 1));
  return {
    [WORLD]: done(world()),
    [TOWN]: done(town()),
    [ABOUT.world]: aboutText(WORLD, 'Two continents and a chain of islands, 960 km from west to east. The [[Northern Reach]] is cold and mountainous; the south is dry.\n\n- **Ruled from:** [[Virelia Spire]]\n- **Drawn by:** [[Archivist Corvus]]\n- **Unmapped:** everything beyond the western ice'),
    [ABOUT.town]: aboutText(TOWN, 'The walled city around the spire, with its harbor on the river. [[Order of Vellum]] keeps the archive in the middle of the city.\n\nThe smaller lanes outside the walls are drawn from memory.'),
  };
}
