import { describe, expect, it } from 'vitest';
import { bookPageVars, cleanBookPage, DEFAULT_BOOK_PAGE } from '../src/shared/book/page';
import { besideA4, cleanLayout, DEFAULT_LAYOUT, layoutFor, layoutText, PAPERS, readLayout } from '../src/shared/book/paper';
import { breakPages, type Piece } from '../src/shared/book/breaks';

describe('the paper of a book', () => {
  it('is written as a readable line and read back', () => {
    for (const p of PAPERS) {
      const l = layoutFor(p.w, p.h, p.id);
      expect(readLayout(layoutText(l)), p.id).toEqual(cleanLayout(l));
    }
    const own = cleanLayout({ ...layoutFor(160, 240), top: 20, side: 21, bottom: 30, size: 11.5, spacing: 1.85 });
    expect(layoutText(own)).toBe('160 x 240 mm; margins 20 21 30; text 11.5; spacing 1.85');
    expect(readLayout(layoutText(own))).toEqual(own);
  });
  it('takes what was typed by hand, and never loses the text between the margins', () => {
    expect(readLayout(undefined)).toEqual(DEFAULT_LAYOUT);
    expect(readLayout('a4')).toMatchObject({ paper: 'A4', w: 210, h: 297 });
    expect(readLayout('148 × 210')).toMatchObject({ w: 148, h: 210 });
    expect(readLayout('nonsense; margins 1 2 3')).toEqual(DEFAULT_LAYOUT);
    expect(readLayout('9999 x 1 mm')).toMatchObject({ w: 600, h: 60 });
    const tight = readLayout('A6; margins 80 80 80; text 99');
    expect(tight.w - 2 * tight.side).toBeGreaterThanOrEqual(40);
    expect(tight.h - tight.top - tight.bottom).toBeGreaterThanOrEqual(44);
    expect(tight.size).toBe(24);
  });
  it('compares with A4', () => {
    expect([besideA4(210, 297), besideA4(148, 210), besideA4(297, 420), besideA4(105, 148)]).toEqual(['the same size as A4', 'half of A4', 'twice A4', 'a quarter of A4']);
    expect(besideA4(152.4, 228.6)).toBe('56% of A4');
  });
  it('takes the scale of the interface out of every size', () => {
    expect(cleanBookPage({ zoom: 9, guides: false, side: 20 })).toEqual({ zoom: 2, guides: false });
    const v = bookPageVars(DEFAULT_LAYOUT, DEFAULT_BOOK_PAGE);
    expect(v['--mm']).toContain('/ var(--ui-scale, 1)');
    for (const k of ['--page-w', '--page-h', '--page-side', '--page-top', '--page-bottom', '--ts-body-size']) expect(v[k], k).toContain('var(--mm)');
  });
});

describe('where pages end', () => {
  // Pages of 10 rows of 10, 50 apart from edge to edge; the first has room for 6.
  const shape = { step: 150, room: 100, head: 40 };
  const make = (...sizes: Array<number | 'blank' | 'heading' | 'end' | { tall: number }>): Piece[] => {
    let y = 0;
    return sizes.map((s) => {
      const heights = typeof s === 'number' ? Array<number>(s).fill(10) : typeof s === 'object' ? [s.tall] : [10];
      return { rows: heights.map((h) => ({ top: y, bottom: (y += h) })), ...(s === 'blank' ? { blank: true } : s === 'heading' ? { heading: true } : s === 'end' ? { ends: true } : {}) };
    });
  };
  /** Every row that is not blank lies inside a page. */
  const check = (pieces: Piece[]) => {
    const { breaks, pages } = breakPages(pieces, shape);
    let shift = 0;
    pieces.forEach((p, i) => p.rows.forEach((r, k) => {
      const b = breaks.find((q) => q.piece === i && q.row === k);
      if (b) shift += b.gap;
      if (p.blank || r.bottom - r.top > 100) return;
      const at = r.top + shift + 40;
      const n = Math.floor(at / 150 + 1e-6);
      expect(at - n * 150, `${i}/${k}`).toBeGreaterThanOrEqual(-0.01);
      expect(at - n * 150 + 10, `${i}/${k}`).toBeLessThanOrEqual(100.01);
      expect(n).toBeLessThan(pages);
    }));
    return { at: breaks.map((b) => `${b.piece}/${b.row}`), gaps: breaks.map((b) => b.gap), pages };
  };
  it('goes on with a new page when one is full, as often as needed', () => {
    expect(check(make(6))).toEqual({ at: [], gaps: [], pages: 1 });
    expect(check(make(8))).toEqual({ at: ['0/6'], gaps: [50], pages: 2 });
    expect(check(make(40)).pages).toBe(5);
    expect(check(make(...Array<number>(30).fill(1))).pages).toBe(4);
  });
  it('keeps two rows together at both ends', () => {
    // One row would stay behind.
    expect(check(make(5, 4)).at).toEqual(['1/0']);
    // One row would go alone.
    expect(check(make(7)).at).toEqual(['0/5']);
  });
  it('lets one empty line stand in the margin, not more', () => {
    expect(check(make(6, 'blank', 2))).toMatchObject({ at: ['2/0'], gaps: [40] });
    expect(check(make(6, 'blank', 'blank', 'blank', 2)).at).toEqual(['2/0']);
  });
  it('takes a heading along and starts a page where one was asked for', () => {
    expect(check(make(4, 'blank', 'heading', 'blank', 3)).at).toEqual(['2/0']);
    expect(check(make(1, 'end', 'blank', 1)).at).toEqual(['3/0']);
    expect(check(make('heading', 1)).at).toEqual([]);
  });
  it('gets over something higher than a page', () => {
    const r = breakPages(make(1, { tall: 260 }, 3), shape);
    expect(r.breaks[0]).toMatchObject({ piece: 1, row: 0 });
    expect(r.pages).toBeGreaterThan(2);
  });
});
