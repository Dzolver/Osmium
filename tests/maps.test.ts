import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyLists, commitMap, emptyMap, loadGround, mergeMaps, packTile, parseMap, patchLists, randomLand, readTile, renameInMap, sameMap, serializeMap, unpackTile, worldOf,
} from '../src/shared/map/mapDoc';
import { bordersAt, locationTag, locationTags, mapPaths, pinNames, retag, tagPart, type MapFacts } from '../src/shared/map/locations';
import { insidePolygon, polygonMiddle, resample, simplify } from '../src/shared/map/mapMath';
import { aboutPath } from '../src/shared/map/about';
import { kmText, scaleOf } from '../src/shared/map/notations';
import { sheetLines } from '../src/shared/sheet/links';
import { newMap, withGround } from '../src/shared/map/newMap';
import { findPack, missingPacks, packOf, settlement, STAMP_PACKS, STARTER_PACK, standIn } from '../src/shared/map/stamps';
import type { MapDoc, MapPlace, MapRiver } from '../src/shared/map/mapTypes';
import { World } from '../src/shared/map/world';

const square = (x: number, y: number, s: number) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
const place = (id: string, name: string, x: number, y: number, more: Partial<MapPlace> = {}): MapPlace => ({ id, name, x, y, r: 2, ...more });

function landMap(seed = 5): MapDoc {
  const doc = emptyMap(3840, 2160, seed);
  const world = worldOf(doc);
  world.pour(randomLand(doc.w, doc.h, seed));
  world.shape();
  world.settle();
  world.markAll();
  world.grown();
  doc.rivers = world.reflow([]);
  return withGround(doc, world);
}

describe('map files', () => {
  it('keeps pieces, holes, color, shading and the place of the name of a border, also over the years', () => {
    const doc = emptyMap(3840, 2160, 1);
    const at = (x: number, y: number, s: number) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
    doc.borders = [{ id: 'b', name: 'Crown', p: at(0, 0, 900), c: 2, coast: true, more: [at(100, 100, 50), at(2000, 100, 300)], col: '#a1b2c3', plain: true, at: [700, 700], ch: [{ y: 500, p: at(0, 0, 400), more: [at(1000, 1000, 80)], at: null }] }];
    const back = parseMap(serializeMap(doc))!;
    expect(back.borders).toEqual(doc.borders);
    expect(serializeMap(back)).toBe(serializeMap(doc));
    expect(bordersAt(back.borders, 120, 120)).toHaveLength(0);
    expect(bordersAt(back.borders, 2100, 200)).toHaveLength(1);
    const bad = parseMap(serializeMap(doc).replace('#a1b2c3', 'red;x').replace('"at":[700,700]', '"at":["a",1]'))!;
    expect([bad.borders[0].col, bad.borders[0].at]).toEqual([undefined, undefined]);
  });
  it('keeps everything when written and read again', () => {
    const doc = landMap();
    doc.stamps = [{ id: 's1', n: 'Cottage', x: 100.5, y: 200, z: 38, v: 2, big: true, mod: 5 }];
    doc.roads = [{ id: 'r2', k: 'wall', p: [[1, 2], [3, 4]], bare: true }];
    doc.rivers = [{ id: 'v1', k: 'spring', p: [[1, 2, 4], [30, 40, 6]] }];
    doc.places = [place('p1', 'Harbor “A” <b>', 10, 20, { at: [11, 21], map: 'Maps/Town.osmap' })];
    doc.borders = [{ id: 'b1', name: 'Crown', p: square(0, 0, 100), c: 3 }];
    doc.ink = [{ id: 'i1', w: 3, p: [[0, 0], [5, 5]] }];
    doc.notes = [{ id: 'n1', file: 'Notes/Inn.md', x: 5, y: 6, place: 'p1' }];
    doc.gone = { old: 3 };
    const again = parseMap(serializeMap(doc))!;
    expect(again).toEqual(doc);
    expect(sameMap(doc, again)).toBe(true);
  });

  it('rebuilds the same coast, colors and rivers from the file', () => {
    const doc = landMap();
    const a = worldOf(doc);
    const b = worldOf(parseMap(serializeMap(doc))!);
    expect(a.empty).toBe(false);
    expect(Buffer.from(b.f.buffer).equals(Buffer.from(a.f.buffer))).toBe(true);
    expect(Buffer.from(b.paint).equals(Buffer.from(a.paint))).toBe(true);
    expect(b.rivers).toEqual(a.rivers);
  });

  it('packs heights to a thousandth and survives damaged tiles', () => {
    const doc = landMap();
    const w = worldOf(doc);
    const t = readTile(w, '5,4');
    for (let i = 0; i < t.land.length; i++) t.land[i] = Math.abs(Math.sin(i * 0.7)) * 9;
    const back = unpackTile(packTile(t, 60), 3600, 60);
    expect(Math.max(...t.land.map((v, i) => Math.abs(v - back.land[i])))).toBeLessThan(0.00051);
    for (const bad of ['!!!', 'AAAA', 'eJwDAAAAAAE=', 'x'.repeat(5000)]) expect(unpackTile({ l: bad, p: bad }, 3600, 60).land.every((v) => v === 0)).toBe(true);
  });

  it('does not unpack more than a tile holds', async () => {
    const { deflateSync } = await import('fflate');
    const bomb = Buffer.from(deflateSync(new Uint8Array(20_000_000))).toString('base64');
    expect(unpackTile({ l: bomb }, 3600, 60).land.every((v) => v === 0)).toBe(true);
  });

  it('refuses other files and cleans odd values', () => {
    for (const s of ['', '{}', '[]', 'null', '{"nodes":[]}', '{"osmap":2}']) expect(parseMap(s)).toBeNull();
    const d = parseMap(JSON.stringify({
      osmap: 1, w: 1e9, h: -4, seed: 'x', settings: { sym: 1e9 }, stamps: [['a', 'Cottage', 'x', null, 1e9], ['a', 'Oak', 1, 1, 1], 5, [null]],
      places: [{ id: '__proto__', name: 'x' }, { id: 'p', name: 'a\nb\u0000', x: 5, y: 5, r: 9 }], roads: [{ id: 'r', p: [1] }], borders: [{ id: 'b', p: [1, 2, 3, 4] }],
      notes: [{ id: 'n' }], ground: { '1,1': { l: 5 }, '../x': {}, '99,99': { l: 'AAAA' } }, gone: { x: 'y' },
    }))!;
    expect([d.w, d.h, d.settings.sym]).toEqual([7680, 1920, 8]);
    expect(d.stamps).toHaveLength(1);
    expect(d.places).toEqual([{ id: 'p', name: 'a b', x: 5, y: 5, r: 3 }]);
    expect([d.roads.length, d.borders.length, d.notes.length]).toEqual([0, 0, 0]);
    expect(() => worldOf(d)).not.toThrow();
  });
});

describe('rivers and heights', () => {
  const at = (w: World, q: readonly number[]) => w.elev[w.index(q[0], q[1])];
  const downhill = (w: World, rivers: readonly MapRiver[]) => {
    for (const r of rivers) {
      let low = Infinity;
      // The mouth itself lies on the shore.
      for (const q of r.p.slice(0, -1)) {
        if (!w.isLand(q[0], q[1])) continue;
        // The deepest point across the river, which is a little beside the drawn line in a bend.
        const e = Math.min(...[-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => at(w, [q[0] + a * w.cell * 1.5, q[1] + b * w.cell * 1.5]) ?? 9)));
        // The bank rises slowly from the bed.
        expect(e - low).toBeLessThan(0.1);
        low = Math.min(low, e);
      }
    }
  };
  /** Each river ends in water, at the edge of the map or at another river. */
  const ends = (w: World, rivers: readonly MapRiver[]) => {
    for (const r of rivers) {
      const [x, y] = r.p[r.p.length - 1];
      const near = rivers.some((o) => o !== r && o.p.some((q) => Math.hypot(q[0] - x, q[1] - y) < 40));
      const wet = [[0, 0], [16, 0], [-16, 0], [0, 16], [0, -16]].some(([a, b]) => !w.isLand(x + a, y + b));
      expect(near || wet).toBe(true);
    }
  };

  it('starts on high ground and only runs down', () => {
    for (const seed of [5, 11, 23]) {
      const doc = landMap(seed);
      const w = worldOf(doc);
      expect(doc.rivers.length).toBeGreaterThan(3);
      downhill(w, doc.rivers);
      ends(w, doc.rivers);
      const long = doc.rivers.filter((r) => r.p.length > 40);
      const higher = long.filter((r) => at(w, r.p[0]) > at(w, r.p[r.p.length - 3]) + 0.1).length;
      expect(higher).toBeGreaterThanOrEqual(long.length * 0.8);
    }
  });

  it('changes only the rivers that run through the part that was edited', () => {
    for (const seed of [5, 11, 23, 42]) {
      const doc = landMap(seed);
      const w = worldOf(doc);
      const target = [...doc.rivers].sort((a, b) => b.p.length - a.p.length)[0];
      const [x, y] = target.p[Math.floor(target.p.length / 2)];
      for (const edit of ['raise', 'sink', 'hills', 'plateau', 'valley'] as const) {
        const before = w.elev.slice();
        const rivers = w.rivers;
        w.begin();
        if (edit === 'raise' || edit === 'sink') w.dig(x, y, 90, edit === 'raise', 'rough');
        else for (let i = 0; i < 6; i++) w.sculpt(x, y, 90, edit, 1, 0.9, 'rough');
        w.settle();
        if (edit === 'raise') w.grown();
        if (edit === 'valley') w.fillBasins();
        const next = w.reflow(rivers);
        w.blocks();
        const far = (r: MapRiver) => r.p.every((q) => Math.hypot(q[0] - x, q[1] - y) > 175);
        const kept = rivers.filter(far);
        expect(kept.length).toBeGreaterThan(0);
        for (const r of kept) expect(next).toContain(r);
        downhill(w, next);
        ends(w, next);
        // The ground elsewhere didn't move, except along a river's bed.
        const beds = next.flatMap((r) => r.p);
        for (let k = 0; k < before.length; k += 97) {
          const X = ((k % w.gw) + 0.5) * w.cell;
          const Y = (Math.floor(k / w.gw) + 0.5) * w.cell;
          if (w.elev[k] !== before[k] && Math.hypot(X - x, Y - y) > 330) expect(beds.some((q) => Math.hypot(q[0] - X, q[1] - Y) < 80)).toBe(true);
        }
      }
    }
  });

  it('runs into a lake and out again', () => {
    const doc = newMap('region', { seed: 8, start: 'random' });
    const w = worldOf(doc);
    const river = [...doc.rivers].sort((a, b) => b.p.length - a.p.length)[0];
    const [x, y] = river.p[Math.floor(river.p.length * 0.5)];
    w.begin();
    w.dig(x, y, 110, false, 'rough');
    w.settle();
    expect(w.landAt(x, y)).toBe('lake');
    const next = w.reflow(doc.rivers);
    const shore = (q: readonly number[]) => Math.hypot(q[0] - x, q[1] - y) < 230;
    expect(next.some((r) => shore(r.p[r.p.length - 1]))).toBe(true);
    expect(next.some((r) => shore(r.p[0]) && !shore(r.p[r.p.length - 1]))).toBe(true);
    downhill(w, next);
    // Water at the edge of the map is sea, not a lake.
    expect(w.landAt(2, 2)).toBe('sea');
  });

  it('fills a deep hollow, runs down from a spring, and keeps a drawn river', () => {
    const doc = newMap('region', { seed: 8, start: 'land' });
    const w = worldOf(doc);
    // Dry land with room around it.
    let spot = [0, 0];
    for (let y = 400; y < 1800 && !spot[0]; y += 40) for (let x = 1500; x < 3300; x += 40) if (!spot[0] && [0, 60, 120, 180].every((d) => [[d, 0], [-d, 0], [0, d], [0, -d]].every(([a, b]) => w.isLand(x + a, y + b)))) spot = [x, y];
    const [X, Y] = spot;
    w.begin();
    for (let i = 0; i < 14; i++) w.sculpt(X, Y, 170, 'valley', 1, 0, 'smooth');
    w.settle();
    expect(w.fillBasins()).toBe(true);
    expect(w.landAt(X, Y)).toBe('lake');
    w.begin();
    let from = [0, 0];
    for (let y = 300; y < 1900 && !from[0]; y += 40) for (let x = 200; x < 1400; x += 40) if (!from[0] && w.isLand(x, y) && w.elev[w.index(x, y)] > 0.6) from = [x, y];
    const s = w.spring(from[0], from[1], 'mine')!;
    w.markLine(s.p);
    let rivers = w.reflow([...doc.rivers, s]);
    const mine = rivers.find((r) => r.id === 'mine');
    expect(mine ? mine.p.length : 0).toBeGreaterThan(2);
    const drawn = w.drawn([[300, 1700], [600, 1650], [900, 1800]], 'drawn');
    downhill(w, [drawn]);
    rivers = [...rivers, drawn];
    w.begin();
    w.sculpt(600, 1650, 100, 'mountains', 1, 0, 'rough');
    w.settle();
    expect(w.reflow(rivers)).toContain(drawn);
    expect(w.spring(-5, 3, 'x')).toBeNull();
  });

  it('has brushes with different edges', () => {
    const edge = (shape: 'smooth' | 'rough' | 'jagged' | 'islands') => {
      const w = new World(3840, 2160, 3);
      w.tide();
      w.begin();
      for (let x = 1000; x <= 2400; x += 60) w.dig(x, 1000, 220, true, shape);
      let coast = 0;
      let land = 0;
      for (let i = w.gw; i < w.f.length - w.gw; i++) {
        if (w.f[i] <= 0) continue;
        land++;
        if (w.f[i - 1] <= 0 || w.f[i + 1] <= 0 || w.f[i - w.gw] <= 0 || w.f[i + w.gw] <= 0) coast++;
      }
      return { coast, land };
    };
    const smooth = edge('smooth');
    const rough = edge('rough');
    const jagged = edge('jagged');
    const islands = edge('islands');
    for (const e of [smooth, rough, jagged, islands]) expect(e.land).toBeGreaterThan(6000);
    expect(rough.coast).toBeGreaterThan(smooth.coast * 1.25);
    expect(jagged.coast).toBeGreaterThan(smooth.coast * 1.4);
    expect(islands.coast).toBeGreaterThan(smooth.coast * 1.8);
  });
});

describe('joining copies of a map', () => {
  const base = () => commitMap(emptyMap(3840, 2160, 1), { ...emptyMap(3840, 2160, 1), places: [place('a', 'A', 1, 1), place('b', 'B', 2, 2)] }, 100);
  it('keeps changes from both sides, whichever order', () => {
    const start = base();
    const one = commitMap(start, { ...start, places: [{ ...start.places[0], name: 'A2' }, start.places[1]], ground: { '1,1': { l: 'x' } } }, 200);
    const two = commitMap(start, { ...start, places: [start.places[0], place('c', 'C', 3, 3)], ground: { '2,2': { l: 'y' } } }, 300);
    const ab = mergeMaps(one, two);
    const ba = mergeMaps(two, one);
    expect(ab.places.map((p) => p.name).sort()).toEqual(['A2', 'C']);
    expect(sameMap(ab, ba)).toBe(true);
    expect(Object.keys(ab.ground).sort()).toEqual(['1,1', '2,2']);
    expect(sameMap(mergeMaps(ab, start), ab)).toBe(true); // a late old copy brings nothing back
  });
  it('takes the newer ground of the same tile, and an emptied tile stays empty', () => {
    const start = commitMap(base(), { ...base(), ground: { '1,1': { l: 'old' } } }, 200);
    const cleared = commitMap(start, { ...start, ground: {} }, 300);
    expect(cleared.ground['1,1'].l).toBeUndefined();
    expect(mergeMaps(start, cleared).ground['1,1'].l).toBeUndefined();
    expect(mergeMaps(cleared, start).ground['1,1'].l).toBeUndefined();
  });
  it('accepts a file changed by another program', () => {
    const start = base();
    const outside = { ...start, places: [{ ...start.places[0], name: 'Edited' }] };
    const joined = mergeMaps(start, outside, start);
    expect(joined.places.map((p) => p.name)).toEqual(['Edited']);
  });
  it('undoes only its own change', () => {
    const start = base();
    const mine = commitMap(start, { ...start, places: [{ ...start.places[0], name: 'Mine' }, start.places[1]] }, 200);
    const patch = patchLists(start, mine);
    const later = commitMap(mine, { ...mine, places: [...mine.places, place('d', 'Theirs', 4, 4)] }, 300);
    expect(applyLists(later, patch).places.map((p) => p.name)).toEqual(['A', 'B', 'Theirs']);
  });
});

describe('roads and shapes', () => {
  it('finds a way over land and never hangs', () => {
    const w = worldOf(landMap(5));
    const land: Array<[number, number]> = [];
    for (let y = 100; y < 2000; y += 60) for (let x = 100; x < 3700; x += 60) if (w.isLand(x, y)) land.push([x, y]);
    expect(land.length).toBeGreaterThan(50);
    let found = 0;
    for (let i = 0; i < 12; i++) {
      const way = w.route(land[(i * 37) % land.length], land[(i * 91 + 11) % land.length]);
      if (way && !way.wet) found++;
    }
    expect(found).toBeGreaterThan(0);
    expect(w.route([1, 1], [3000, 2000], { sea: true })).not.toBeNull();
  });
  it('handles short lines', () => {
    expect(resample([[0, 0], [1, 0]], 50)).toEqual([[0, 0], [1, 0]]);
    expect(simplify([[0, 0], [5, 0.01], [10, 0]], 1)).toEqual([[0, 0], [10, 0]]);
    const l = [[0, 0], [100, 0], [100, 20], [20, 20], [20, 100], [0, 100]];
    expect(insidePolygon(l, ...polygonMiddle(l))).toBe(true);
  });
});

describe('looks, notations and links (0.31)', () => {
  it('keeps paper, shadow, gallery and the description note, and nothing it does not know', () => {
    const d = emptyMap(3840, 2160, 1);
    const on = parseMap(serializeMap({ ...d, settings: { ...d.settings, paper: 'graph', coast: 40, about: 'Maps/A.md', gallery: true } }))!;
    expect(on.settings).toMatchObject({ paper: 'graph', coast: 40, about: 'Maps/A.md', gallery: true });
    expect(parseMap(serializeMap(on).replace('"graph"', '"gold"').replace('"coast":40', '"coast":900'))!.settings).toMatchObject({ coast: 100 });
    expect(Object.keys(parseMap(serializeMap(d))!.settings).sort()).toEqual(['grow', 'km', 'smooth', 'sym', 'water']);
    const moved = parseMap(renameInMap(serializeMap(on), new Map([['maps/a.md', 'Lore/B.md']]))!)!;
    expect(moved.settings.about).toBe('Lore/B.md');
  });
  it('makes scales with round numbers that fit the map', () => {
    for (const km of [0.125, 0.0006, 3, 0.03125])
      for (const z of [20, 38, 90, 240]) {
        const s = scaleOf(z, km);
        expect(s.length * km).toBeCloseTo(s.km, 6);
        expect(['1', '2', '5']).toContain(s.km.toExponential()[0]);
        expect(s.length).toBeLessThanOrEqual(z * 6 + 1e-6);
        expect(s.length).toBeGreaterThan(z * 2);
      }
    expect([kmText(0.5), kmText(1), kmText(2000)]).toEqual(['500 m', '1 km', '2,000 km']);
  });
  it('finds maps that stand alone on a line', () => {
    const text = 'a [[World.osmap]]\n\n[[Maps/World.osmap#Virelia Spire]]\n\n```\n[[World.osmap]]\n```\n![[World.osmap#@10,20,300|x]]';
    expect(sheetLines(text).map((l) => [l.file, l.target])).toEqual([['Maps/World.osmap', 'Virelia Spire'], ['World.osmap', '@10,20,300']]);
  });
  it('names description notes so that links stay clear', () => {
    expect(aboutPath('Maps/Isle.osmap', () => false)).toBe('Maps/Isle.md');
    expect(aboutPath('Isle.osmap', (p) => p === 'Isle.md')).toBe('Isle map.md');
  });
});

describe('locations', () => {
  const world = (): MapFacts => ({
    path: 'Maps/The Known World.osmap',
    places: [place('sil', 'Silverhold', 50, 40, { at: [50, 50], map: 'maps/silverhold.osmap' }), place('far', 'Far Isle', 900, 900)],
    borders: [{ id: 'k', name: 'Crown of Ash', p: square(0, 0, 200), c: 0 }, { id: 'd', name: 'Mill Vale', p: square(20, 20, 60), c: 1 }],
    notes: [
      { id: '1', file: 'Open.md', x: 100, y: 150 }, { id: '2', file: 'Vale.md', x: 30, y: 30 }, { id: '3', file: 'Sea.md', x: 500, y: 500 },
      { id: '4', file: 'Isle.md', x: 1, y: 1, place: 'far' },
    ],
  });
  const town: MapFacts = { path: 'Maps/Silverhold.osmap', places: [place('h', 'Harbor', 5, 5)], borders: [], notes: [{ id: '5', file: 'Inn.md', x: 0, y: 0, place: 'h' }, { id: '6', file: 'Open.md', x: 0, y: 0, place: 'gone' }] };

  it('writes the full path, with borders and linked maps', () => {
    const t = locationTags([town, world()]);
    const of = (f: string) => t.get(f)?.tags;
    expect(of('open.md')).toEqual(['location/The-Known-World/Crown-of-Ash/Mill-Vale/Silverhold', 'location/The-Known-World/Crown-of-Ash']);
    expect(of('vale.md')).toEqual(['location/The-Known-World/Crown-of-Ash/Mill-Vale']);
    expect(of('sea.md')).toEqual(['location/The-Known-World']);
    expect(of('isle.md')).toEqual(['location/The-Known-World/Far-Isle']);
    expect(of('inn.md')).toEqual(['location/The-Known-World/Crown-of-Ash/Mill-Vale/Silverhold/Harbor']);
  });
  it('survives maps that lead to each other', () => {
    const a: MapFacts = { path: 'A.osmap', places: [place('x', 'To B', 1, 1, { map: 'B.osmap' })], borders: [], notes: [] };
    const b: MapFacts = { path: 'B.osmap', places: [place('y', 'To A', 1, 1, { map: 'A.osmap' }), place('z', 'Self', 1, 1, { map: 'B.osmap' })], borders: [], notes: [] };
    const p = mapPaths([a, b]);
    expect(p.size).toBe(2);
    for (const v of p.values()) expect(v.length).toBeLessThan(5);
  });
  it('makes tags of any name', () => {
    expect(tagPart(' Old  Harbor / “Docks” ')).toBe('Old-Harbor-Docks');
    expect(tagPart('은빛 요새')).toBe('은빛-요새');
    expect(locationTag(['!!!', ''])).toBeNull();
    expect(locationTag(['World', 'Ash', 'ash', 'Inn'])).toBe('location/World/Ash/Inn');
    expect(pinNames(world(), { x: 30, y: 30 })).toEqual(['Crown of Ash', 'Mill Vale']);
    expect(bordersAt(world().borders, 199, 5).map((b) => b.name)).toEqual(['Crown of Ash']);
  });
  it('changes only its own tags in a note', () => {
    const note = '---\ntitle: Inn # mine\ntags: [tavern, location/Old, location/Mine]\n---\nText #location/inline\n';
    const next = retag(note, ['location/Old'], ['location/World/New'])!;
    expect(next).toContain('tavern');
    expect(next).toContain('location/Mine');
    expect(next).toContain('location/World/New');
    expect(next).not.toContain('location/Old');
    expect(next).toContain('title: Inn # mine');
    expect(next).toContain('Text #location/inline');
    expect(retag(next, ['location/World/New'], ['location/World/New'])).toBeNull();
    expect(retag('Plain', [], ['location/A'])).toContain('tags: [location/A]');
    expect(retag('---\ntags: [location/A]\n---\nPlain', ['location/A'], [])).toBe('Plain');
    expect(retag('---\na: [b\n---\nx', [], ['location/A'])).toBeNull();
  });
});

describe('stamp packs', () => {
  it('has a file for every download that matches the list', () => {
    for (const p of STAMP_PACKS) {
      const file = p === STARTER_PACK ? `src/renderer/map/assets/${p.file}` : `stamp-packs/${p.file}`;
      const b = fs.readFileSync(path.resolve(__dirname, '..', file));
      expect([p.file, b.length, crypto.createHash('sha256').update(b).digest('hex')]).toEqual([p.file, p.bytes, p.sha256]);
      for (const s of Object.values(p.stamps).flat()) expect(s[0] >= 0 && s[1] >= 0 && s[0] + s[2] <= p.width && s[1] + s[3] <= p.height).toBe(true);
    }
    const names = STAMP_PACKS.flatMap((p) => Object.keys(p.stamps));
    expect(new Set(names).size).toBe(names.length);
  });
  it('works with only the starter set', () => {
    const has = (n: string) => packOf(n) === STARTER_PACK;
    for (const n of STAMP_PACKS.flatMap((p) => Object.keys(p.stamps))) if (!has(n)) expect([n, has(standIn(n))]).toEqual([n, true]);
    let i = 0;
    for (const land of ['meadow', 'desert', 'snow']) for (const kind of ['village', 'town', 'city'] as const) {
      const s = settlement(kind, 0, 0, 30, land, has, 7, () => `s${i++}`);
      expect(s.length).toBeGreaterThan(4);
      expect(s.every((q) => has(q.n))).toBe(true);
    }
    expect(missingPacks([{ n: 'Pagoda' }, { n: 'Oak' }, { n: 'Unknown' }], new Set(['starter'])).map((p) => p.id)).toEqual(['eastern-courts']);
    expect(findPack('../x')).toBeUndefined();
  });
});

describe('size and speed', () => {
  it('stays small and quick for a full 8K map with 20,000 stamps', () => {
    let doc = emptyMap(7680, 4320, 3);
    const world = worldOf(doc);
    const t0 = performance.now();
    world.pour(randomLand(doc.w, doc.h, 3, 14, 30));
    world.shape();
    world.settle();
    world.grown();
    doc = { ...withGround(doc, world), rivers: world.reflow([]) };
    const ground = serializeMap(doc).length;
    doc.stamps = Array.from({ length: 20_000 }, (_, i) => ({ id: `s${i}`, n: 'Cottage', x: (i * 37) % 7680, y: (i * 91) % 4320, z: 26, v: i % 6, mod: 1_800_000_000_000 }));
    const t1 = performance.now();
    const text = serializeMap(doc);
    const t2 = performance.now();
    const back = parseMap(text)!;
    const t3 = performance.now();
    mergeMaps(doc, back, doc);
    const t4 = performance.now();
    console.log(`ground ${Math.round(ground / 1000)} KB, with stamps ${Math.round(text.length / 1000)} KB; land ${Math.round(t1 - t0)} ms, write ${Math.round(t2 - t1)} ms, read ${Math.round(t3 - t2)} ms, join ${Math.round(t4 - t3)} ms`);
    expect(ground).toBeLessThan(2_000_000);
    expect(text.length).toBeLessThan(4_000_000);
    loadGround(world, back.ground);
  });
});
