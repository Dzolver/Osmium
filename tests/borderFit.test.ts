import { describe, expect, it } from 'vitest';
import { fitBorder, fillPolygon, gridOver } from '../src/shared/map/borderFit';
import { insidePolygon, polygonArea } from '../src/shared/map/mapMath';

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
