import { describe, expect, it } from 'vitest';
import { paginateMarkdownNote } from '../src/renderer/components/Editor/bookPagination';
import { getReleaseNoteForVersion } from '../src/shared/changelog';

describe('Book Pagination & Page Breaks', () => {
  it('splits pages at manual page break directives and paginates long sections', () => {
    const md = `---
title: Chronicle
---
# Chapter 1

First page paragraph.

---pagebreak---

# Chapter 2

Second page paragraph.

<!-- pagebreak -->

# Chapter 3

Third page paragraph.`;

    const pages = paginateMarkdownNote(md, 200);
    expect(pages).toHaveLength(3);
    expect(pages[0]).toContain('Chapter 1');
    expect(pages[1]).toContain('Chapter 2');
    expect(pages[2]).toContain('Chapter 3');

    const longText = Array.from(
      { length: 12 },
      (_, i) => `Paragraph ${i + 1} ${'word '.repeat(25)}`
    ).join('\n\n');
    const autoPages = paginateMarkdownNote(longText, 60);
    expect(autoPages.length).toBeGreaterThan(2);
  });

  it('includes v0.1.4 release notes', () => {
    const rel = getReleaseNoteForVersion('0.1.4');
    expect(rel.version).toBe('0.1.4');
    expect(rel.highlights.some((h) => h.category.includes('Neural'))).toBe(true);
    expect(rel.highlights.some((h) => h.category.includes('Zero-Reinstall'))).toBe(true);
  });
});
