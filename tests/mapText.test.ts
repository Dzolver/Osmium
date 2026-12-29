import { describe, expect, it } from 'vitest';
import { commitMap, emptyMap, mergeMaps, parseMap, serializeMap } from '../src/shared/map/mapDoc';
import { cleanText, evenAngle, fromText, shapeText, toText } from '../src/shared/map/mapText';
import type { MapText } from '../src/shared/map/mapTypes';

const t = (more: Partial<MapText> = {}): MapText => ({ id: 'a', t: 'ABCDE', x: 500, y: 300, z: 40, f: 'cinzel', c: '#112233', ...more });
/** Five letters, each half as wide as high. */
const five = [{ w: 2.5, parts: [...'ABCDE'].map((text, i) => ({ text, at: i * 0.5 - 1, w: 0.5 })) }];

describe('text on maps (0.33)', () => {
  it('is kept in the file, with only what differs from the usual', () => {
    const doc = { ...emptyMap(3840, 2160, 1), texts: [t({ a: 30, b: -60, g: 20, o: 0.4, h: '#ffffff', w: true }), t({ id: 'b', t: 'Two\nlines' })] };
    expect(parseMap(serializeMap(doc))!.texts).toEqual(doc.texts);
    expect(serializeMap(emptyMap(3840, 2160, 1))).not.toContain('texts');
  });
  it('reads damaged or hostile files safely', () => {
    const raw = JSON.parse(serializeMap(emptyMap(3840, 2160, 1)));
    raw.texts = [
      { id: '1', t: '  ' }, { id: '2' }, 'x', { id: '3', t: 'ok', z: 1e9, a: 900, b: 'x', c: 'red;background:url(x)', f: "x';}", o: -4, h: 'blue' },
      { id: '4', t: 'a\u0000\nb\nc\nd\ne\nf\ng' },
    ];
    const got = parseMap(JSON.stringify(raw))!.texts;
    expect(got[0]).toEqual({ id: '3', t: 'ok', x: 0, y: 0, z: 4000, a: -180, f: 'im-fell-english', c: '#33221a', o: 0.05 });
    expect(got[1].t.split('\n')).toHaveLength(5);
    expect(got).toHaveLength(2);
  });
  it('joins two copies: the newer change wins, removed stays removed', () => {
    const base = commitMap(emptyMap(3840, 2160, 1), { ...emptyMap(3840, 2160, 1), texts: [t(), t({ id: 'b' })] }, 1000);
    const mine = commitMap(base, { ...base, texts: [{ ...base.texts[0], t: 'Mine' }, base.texts[1]] }, 2000);
    const theirs = commitMap(base, { ...base, texts: [base.texts[0]] }, 3000);
    const both = mergeMaps(mine, theirs);
    expect(both.texts.map((q) => q.t)).toEqual(['Mine']);
    expect(mergeMaps(theirs, mine).texts.map((q) => q.t)).toEqual(['Mine']);
  });
  it('leaves straight lines whole and bends arched ones around a circle', () => {
    expect(shapeText(t(), five).glyphs).toEqual([{ text: 'ABCDE', x: 0, y: 0, turn: 0 }]);
    const up = shapeText(t({ b: 90 }), five);
    expect(up.glyphs).toHaveLength(5);
    expect(up.glyphs[2].y).toBeLessThan(up.glyphs[0].y);
    expect(up.glyphs[0].turn).toBeCloseTo(-up.glyphs[4].turn);
    expect(up.glyphs[0].turn).toBeLessThan(0);
    const down = shapeText(t({ b: -90 }), five);
    expect(down.glyphs[2].y).toBeGreaterThan(down.glyphs[0].y);
    for (const s of [up, down]) expect(s.box[1] + s.box[3]).toBeCloseTo(0);
    // Letters stay as far apart as they were.
    expect(Math.hypot(up.glyphs[1].x - up.glyphs[0].x, up.glyphs[1].y - up.glyphs[0].y)).toBeCloseTo(20, 0);
  });
  it('keeps scripts with joined letters straight', () => expect(shapeText(t({ t: 'مدينة', b: 90 }), five).glyphs).toHaveLength(1));
  it('goes from map to text and back', () => {
    const q = t({ a: 37 });
    const [u, v] = toText(q, 610, 250);
    const [x, y] = fromText(q, u, v);
    expect([x, y].map((n) => Math.round(n * 1000) / 1000)).toEqual([610, 250]);
    expect([evenAngle(190), evenAngle(-190), evenAngle(720), evenAngle(-0.01)]).toEqual([-170, 170, 0, 0]);
    expect(cleanText('a\tb')).toBe('a b');
  });
});
