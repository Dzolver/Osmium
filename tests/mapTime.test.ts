import { describe, expect, it } from 'vitest';
import { changeYears, endedNotes, isTimed, recordMap, setTimes, viewAt } from '../src/shared/map/mapTime';
import { applyLists, commitMap, copyGround, emptyMap, mergeMaps, parseMap, patchLists, renameInMap, sameMap, serializeMap, unpackTile, worldOf } from '../src/shared/map/mapDoc';
import { newMap, withGround } from '../src/shared/map/newMap';
import type { MapDoc } from '../src/shared/map/mapTypes';

const place = (id: string, name: string, x = 100) => ({ id, name, x, y: 100, r: 2 });
const base = (): MapDoc => ({ ...emptyMap(3840, 2160, 1, 'm'), places: [place('a', 'Saltmere')], borders: [{ id: 'b', name: 'Vale', c: 0, p: [[0, 0], [500, 0], [500, 500]] }], notes: [{ id: 'n', file: 'Aria.md', x: 10, y: 10 }] });
/** Do something to the map of a year. */
const edit = (all: MapDoc, year: number | null, fn: (v: MapDoc) => Partial<MapDoc>): MapDoc => {
  const v = viewAt(all, year);
  return commitMap(all, recordMap(all, v, { ...v, ...fn(v) }, year), 1000);
};
const again = (d: MapDoc) => parseMap(serializeMap(d))!;
const names = (d: MapDoc, y: number | null) => viewAt(d, y).places.map((p) => p.name);

describe('maps over time (0.34)', () => {
  it('leaves maps without years alone', () => {
    const d = base();
    expect(isTimed(d)).toBe(false);
    const v = viewAt(d, 1200);
    for (const k of ['places', 'borders', 'notes', 'ground'] as const) expect(v[k]).toBe(d[k]);
    expect(serializeMap(edit(d, null, (q) => ({ places: [...q.places, place('c', 'New')] })))).not.toMatch(/"s":|"ch":|"e":\d/);
  });
  it('things begin, change and end in the year on the time scale', () => {
    let d = edit(base(), 1200, (v) => ({ places: [...v.places, place('c', 'Brindlehook')] }));
    d = edit(d, 1300, (v) => ({ places: v.places.map((p) => (p.id === 'a' ? { ...p, name: 'Old Saltmere', map: 'x.osmap' } : p)) }));
    d = again(edit(d, 1400, (v) => ({ places: v.places.filter((p) => p.id !== 'a') })));
    expect(names(d, 1199)).toEqual(['Saltmere']);
    expect(names(d, 1200)).toEqual(['Saltmere', 'Brindlehook']);
    expect(names(d, 1399)).toEqual(['Old Saltmere', 'Brindlehook']);
    expect(names(d, 1400)).toEqual(['Brindlehook']);
    expect(names(d, null)).toEqual(['Brindlehook']);
    expect(changeYears(d)).toEqual([1200, 1300, 1400]);
    // Taken away in the year it was made: it never was.
    const e = edit(d, 1200, (v) => ({ places: v.places.filter((p) => p.id !== 'c') }));
    expect(e.places.map((p) => p.id)).toEqual(['a']);
  });
  it('without a year, a change counts wherever that was what you saw', () => {
    let d = edit(base(), 1300, (v) => ({ places: v.places.map((p) => ({ ...p, x: 900 })) }));
    d = edit(d, null, (v) => ({ places: v.places.map((p) => ({ ...p, name: 'Harbor' })) }));
    expect([viewAt(d, 1000).places[0], viewAt(d, 1300).places[0]].map((p) => [p.name, p.x])).toEqual([['Harbor', 100], ['Harbor', 900]]);
    d = edit(d, null, (v) => ({ places: v.places.map((p) => ({ ...p, x: 700 })) }));
    expect([viewAt(d, 1000).places[0].x, viewAt(d, 1300).places[0].x]).toEqual([100, 700]);
    // Back to what it was: nothing is left to record.
    expect(edit(d, 1300, (v) => ({ places: v.places.map((p) => ({ ...p, x: 100 })) })).places[0].ch).toBeUndefined();
  });
  it('fields can go away, and lines keep their points', () => {
    let d = edit(base(), 1100, (v) => ({ places: v.places.map((p) => ({ ...p, map: 'Town.osmap' })) }));
    d = edit(d, 1200, (v) => ({ places: v.places.map((p) => ({ ...p, map: undefined })), borders: v.borders.map((b) => ({ ...b, p: [[0, 0], [900, 0], [900, 900.04], [0, 900]] })) }));
    d = again(d);
    expect([1000, 1100, 1200].map((y) => viewAt(d, y).places[0].map)).toEqual([undefined, 'Town.osmap', undefined]);
    expect(viewAt(d, 1200).borders[0].p).toEqual([[0, 0], [900, 0], [900, 900], [0, 900]]);
    expect(viewAt(d, 1199).borders[0].p).toHaveLength(3);
    expect(sameMap(d, again(d))).toBe(true);
    expect(parseMap(renameInMap(serializeMap(d), new Map([['town.osmap', 'City.osmap']]))!)!.places[0].ch![0].map).toBe('City.osmap');
  });
  it('the same lists stay the same objects while nothing changes', () => {
    const d = edit(base(), 1300, (v) => ({ places: v.places.map((p) => ({ ...p, x: 900 })) }));
    const a = viewAt(d, 1000);
    const b = viewAt(d, 1299, undefined, a);
    expect(b.places).toBe(a.places);
    expect(viewAt(d, 1300, undefined, b).places).not.toBe(b.places);
  });
  it('notes come and go with their own dates, and end when they are taken off', () => {
    const alive = (_f: string, y: number) => y >= 1100 && y <= 1250;
    expect([1099, 1100, 1251].map((y) => viewAt(base(), y, alive).notes.length)).toEqual([0, 1, 0]);
    expect(viewAt(base(), null, alive).notes).toHaveLength(1);
    let d = edit(base(), 1200, () => ({ notes: [] }));
    expect(endedNotes(d)).toEqual([{ pin: expect.objectContaining({ file: 'Aria.md' }), year: 1200 }]);
    // Put down again later: it goes on.
    d = edit(d, 1300, () => ({ notes: [{ id: 'n2', file: 'Aria.md', x: 50, y: 50 }] }));
    expect(endedNotes(d)).toEqual([]);
    expect([1199, 1250, 1300].map((y) => viewAt(d, y).notes.map((n) => n.x))).toEqual([[10], [], [50]]);
    // Not born yet, but on the map: moving it from this year on, not a second one.
    const v = viewAt(base(), 1000, alive);
    const e = recordMap(base(), v, { ...v, notes: [{ id: 'n3', file: 'aria.md', x: 70, y: 70 }] }, 1000);
    expect(e.notes).toHaveLength(1);
    expect(viewAt(e, 1150, alive).notes[0]).toMatchObject({ id: 'n', x: 70 });
  });
  it('undo and joined copies keep the years', () => {
    const d = base();
    const e = edit(d, 1200, (v) => ({ places: v.places.filter(() => false) }));
    expect(applyLists(e, patchLists(d, e)).places).toEqual(d.places);
    const theirs = commitMap(d, recordMap(d, viewAt(d, 1300), { ...viewAt(d, 1300), borders: [] }, 1300), 2000);
    const both = mergeMaps(e, theirs);
    expect([both.places[0].e, both.borders[0].e]).toEqual([1200, 1300]);
  });
  it('sets by hand from when until when', () => {
    let d = setTimes(base(), 'places', 'a', { s: 1100, e: 1300 });
    expect([1099, 1100, 1299, 1300].map((y) => names(d, y).length)).toEqual([0, 1, 1, 0]);
    d = setTimes(d, 'places', 'a', { s: 1100, e: 900 });
    expect(d.places[0].e).toBeUndefined();
    expect(setTimes(d, 'places', 'a', {}).places[0]).toEqual(base().places[0]);
  });
  it('land changes from a year on, and earlier work reaches later years', () => {
    const all = newMap('region', { size: '4k', start: 'empty', seed: 3 });
    const at = (d: MapDoc, y: number | null, x: number) => { const w = worldOf(viewAt(d, y)); return w.isLand(x, 600); };
    const raise = (d: MapDoc, y: number | null, x: number, up = true) => {
      const v = viewAt(d, y);
      const w = worldOf(v);
      const old = copyGround(w);
      w.begin();
      for (let i = 0; i < 4; i++) w.dig(x, 600, 160, up, 'smooth');
      w.settle();
      return again(commitMap(d, recordMap(d, v, withGround(v, w, old), y)));
    };
    let d = raise(all, 1200, 600);
    expect([1000, 1200, null].map((y) => at(d, y, 600))).toEqual([false, true, true]);
    // Someone adds an island further back: it is there later too.
    d = raise(d, 1000, 1500);
    expect([900, 1000, 1200].map((y) => at(d, y, 1500))).toEqual([false, true, true]);
    expect([1000, 1200].map((y) => at(d, y, 600))).toEqual([false, true]);
    d = raise(d, null, 2600);
    expect([0, 1000, 1200, null].map((y) => at(d, y, 2600))).toEqual([true, true, true, true]);
    expect(at(d, 1000, 600)).toBe(false);
    expect(changeYears(d)).toEqual([1000, 1200]);
  });
  it('reads damaged files safely', () => {
    const raw = serializeMap(base()).replace('"id":"a","name":"Saltmere"', '"id":"a","s":1200,"e":1100,"ch":[{"y":-4,"name":"x"},{"y":1300,"name":5,"zz":1},{"y":1400,"name":"Later","x":"no","__proto__":{"q":1}},7],"name":"Saltmere"');
    const p = parseMap(raw)!.places[0];
    expect(p.s).toBe(1200);
    expect(p.e).toBeUndefined();
    expect(p.ch).toEqual([{ y: 1300, name: 'Unnamed', zz: null }, { y: 1400, name: 'Later', x: 0 }]);
    expect(unpackTile({ l: '???' }, 4, 2).land.length).toBe(4);
  });
});
