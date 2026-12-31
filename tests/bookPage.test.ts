import { describe, expect, it } from 'vitest';
import { bookPageVars, cleanBookPage, DEFAULT_BOOK_PAGE } from '../src/shared/book/page';

describe('the page of a book', () => {
  it('has its own margins and spacing, within limits', () => {
    expect(cleanBookPage(undefined)).toEqual(DEFAULT_BOOK_PAGE);
    expect(cleanBookPage({ spacing: 2.2, top: 9999, size: 'x', guides: false })).toEqual({ ...DEFAULT_BOOK_PAGE, spacing: 2.2, top: 400, guides: false });
    // The text never disappears between the margins.
    expect(cleanBookPage({ width: 480, side: 300 }).side).toBe(120);
    expect(cleanBookPage(cleanBookPage({ zoom: 1.3, spacing: 1.85 }))).toMatchObject({ zoom: 1.3, spacing: 1.85 });
  });
  it('takes the scale of the interface out of every size', () => {
    const v = bookPageVars(DEFAULT_BOOK_PAGE);
    expect(v['--bk']).toContain('/ var(--ui-scale, 1)');
    for (const k of ['--bk-width', '--bk-side', '--bk-top', '--bk-bottom', '--ts-body-size']) expect(v[k], k).toContain('var(--bk)');
  });
});
