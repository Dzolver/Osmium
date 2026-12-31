import { describe, expect, it } from 'vitest';
import { borderArea, fitBorder as fit, fillPolygon, gridOver, insideBorder, reshapeBorder } from '../src/shared/map/borderFit';
import { insidePolygon, polygonArea } from '../src/shared/map/mapMath';

const fitBorder = (...a: Parameters<typeof fit>) => fit(...a)?.p ?? null;
const box = (x: number, y: number, w: number, h: number) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const border = (id: string, p: number[][]) => ({ id, name: id, p, c: 0 });
/** Land from x 100 to 900, y 100 to 700. */
const isLand = (x: number, y: number) => x > 100 && x < 900 && y > 100 && y < 700;
const base = { isLand, coast: true, others: [], reach: 20 };
const near = (a: number, b: number, by = 0.03) => expect(Math.abs(a - b) / b).toBeLessThan(by);
const landIn = (p: number[][]) => {
  const g = gridOver([0, 0, 1000, 800], 2);
  return fillPolygon(p, g).reduce((n, v, i) => n + (v && isLand((i % g.w) * 2 + 1, Math.floor(i / g.w) * 2 + 1) ? 4 : 0), 0);
};

describe('borders fit what is around them', () => {
  it('fills shapes like the exact test does', () => {
    const p = [[10, 10], [90, 25], [70, 80], [40, 50], [15, 85]];
    const g = gridOver([0, 0, 100, 100], 1);
    const m = fillPolygon(p, g);
    for (let i = 0; i < m.length; i += 7) expect(!!m[i], String(i)).toBe(insidePolygon(p, (i % 100) + 0.5, Math.floor(i / 100) + 0.5));
  });
  it('reaches the coast when the line is close to it, and not when it is far away', () => {
    near(landIn(fitBorder(box(118, 118, 300, 300), base)!), 318 * 318);
    const inland = fitBorder(box(300, 300, 200, 200), base)!;
    near(polygonArea(inland), 200 * 200, 0.005);
  });
  it('keeps the line as drawn when the coast is off', () => {
    near(polygonArea(fitBorder(box(118, 118, 300, 300), { ...base, coast: false })!), 300 * 300, 0.005);
  });
  it('stops at a border it would cross, and closes a narrow gap beside one', () => {
    const west = border('West', box(200, 200, 200, 300));
    for (const x of [340, 418]) {
      const p = fitBorder(box(x, 200, 600 - x, 300), { ...base, others: [west] })!;
      near(polygonArea(p), 200 * 300, 0.02);
      // The shared edge is exactly the old line.
      const edge = p.filter((q) => q[0] < 420 && q[1] > 215 && q[1] < 485);
      for (const q of edge) expect(q[0]).toBeCloseTo(400, 5);
      expect(Math.min(...p.map((q) => q[0]))).toBeCloseTo(400, 5);
    }
  });
  it('lets a province lie in a kingdom, and a kingdom lie around its provinces', () => {
    const crown = border('Crown', box(200, 200, 400, 400));
    const inside = fitBorder(box(300, 300, 100, 100), { ...base, others: [crown] })!;
    near(polygonArea(inside), 100 * 100, 0.01);
    // Drawn a little over the edge of the kingdom: it ends there.
    const p = fitBorder(box(180, 300, 200, 100), { ...base, others: [crown] })!;
    expect(Math.min(...p.map((q) => q[0]))).toBeCloseTo(200, 5);
    // Around a province that it cuts a little: the province is inside whole.
    const vale = border('Vale', box(250, 250, 100, 100));
    const k = fitBorder(box(260, 200, 300, 300), { ...base, others: [vale] })!;
    expect(insidePolygon(k, 253, 300)).toBe(true);
  });
  it('gives nothing when everything is taken', () => {
    expect(fitBorder([[1, 1], [2, 2]], base)).toBeNull();
  });
});

describe('changing borders', () => {
  const o = { isLand, reach: 12 };
  const west = { ...border('west', box(200, 200, 200, 300)), coast: true };
  const east = { ...border('east', box(400, 200, 200, 300)), coast: true };

  it('adds land, takes it from the neighbor, and keeps one line between them', () => {
    const out = reshapeBorder(west, box(380, 300, 80, 100), 'add', { ...o, others: [west, east] });
    const [w, e] = [out.get('west')!, out.get('east')!];
    near(borderArea(w), 200 * 300 + 60 * 100, 0.005);
    near(borderArea(e), 200 * 300 - 60 * 100, 0.005);
    expect(insideBorder(w, 430, 350) && !insideBorder(e, 430, 350)).toBe(true);
    // Corners that nobody touched are exactly where they were.
    for (const q of [[200, 200], [200, 500]]) expect(w.p.some((p) => p[0] === q[0] && p[1] === q[1]), q.join()).toBe(true);
    for (const q of [[600, 200], [600, 500]]) expect(e.p.some((p) => p[0] === q[0] && p[1] === q[1]), q.join()).toBe(true);
    // The same line for both, all the way.
    for (const q of e.p.filter((p) => p[0] > 402 && p[0] < 470)) expect(Math.min(...w.p.map((p) => Math.hypot(p[0] - q[0], p[1] - q[1])))).toBeLessThan(1.5);
  });
  it('takes away from one border only, also a hole and a cut through the middle', () => {
    const edge = reshapeBorder(west, box(150, 300, 100, 100), 'cut', { ...o, others: [west, east] });
    expect([...edge.keys()]).toEqual(['west']);
    near(borderArea(edge.get('west')!), 200 * 300 - 50 * 100, 0.005);
    const hole = reshapeBorder(west, box(260, 300, 80, 80), 'cut', { ...o, others: [] }).get('west')!;
    expect(hole.more).toHaveLength(1);
    expect(insideBorder(hole, 300, 340)).toBe(false);
    near(borderArea(hole), 200 * 300 - 80 * 80, 0.005);
    // Filled again
    const full = reshapeBorder({ ...west, ...hole }, box(250, 290, 100, 100), 'add', { ...o, others: [] }).get('west')!;
    expect(full.more).toBeUndefined();
    near(borderArea(full), 200 * 300, 0.005);
    const two = reshapeBorder(west, box(150, 330, 300, 40), 'cut', { ...o, others: [east] }).get('west')!;
    expect(two.more).toHaveLength(1);
    near(borderArea(two), 200 * 260, 0.005);
    expect(reshapeBorder(west, box(150, 150, 300, 400), 'cut', { ...o, others: [] }).get('west')).toBeNull();
  });
  it('splits a neighbor when the new land goes through it, and adds land that lies apart', () => {
    const out = reshapeBorder(west, box(380, 320, 260, 60), 'add', { ...o, others: [east] });
    expect(out.get('east')!.more).toHaveLength(1);
    near(borderArea(out.get('east')!), 200 * 240, 0.005);
    const apart = reshapeBorder(west, box(700, 300, 80, 80), 'add', { ...o, others: [east] });
    expect([...apart.keys()]).toEqual(['west']);
    expect(apart.get('west')!.more).toHaveLength(1);
  });
  it('lets a kingdom grow with its province, and leaves provinces inside alone', () => {
    const crown = border('crown', box(200, 200, 300, 300));
    const vale = border('vale', box(400, 300, 100, 100));
    const isle = border('isle', box(520, 320, 40, 40));
    const out = reshapeBorder(vale, box(480, 300, 120, 100), 'add', { ...o, others: [crown, isle] });
    expect([...out.keys()].sort()).toEqual(['crown', 'vale']);
    near(borderArea(out.get('crown')!), 300 * 300 + 100 * 100, 0.005);
    expect([...reshapeBorder(crown, box(480, 200, 60, 80), 'add', { ...o, others: [vale] }).keys()]).toEqual(['crown']);
  });
  it('reaches the coast when land is added near it, and leaves no strip when it is cut there', () => {
    const shore = { ...border('shore', box(110, 200, 200, 200)), coast: true };
    const more = reshapeBorder(shore, box(112, 380, 190, 100), 'add', { ...o, others: [] }).get('shore')!;
    expect(insideBorder(more, 103, 450)).toBe(true);
    const less = reshapeBorder({ ...shore, ...more }, box(112, 380, 300, 200), 'cut', { ...o, others: [] }).get('shore')!;
    expect(insideBorder(less, 103, 450)).toBe(false);
  });
});
