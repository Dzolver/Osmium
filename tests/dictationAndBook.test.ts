import { describe, expect, it } from 'vitest';
import { getReleaseNoteForVersion } from '../src/shared/changelog';

describe('Book Pagination & Page Breaks', () => {
  it('includes v0.1.4 release notes', () => {
    const rel = getReleaseNoteForVersion('0.1.4');
    expect(rel.version).toBe('0.1.4');
    expect(rel.highlights.some((h) => h.category.includes('Neural'))).toBe(true);
    expect(rel.highlights.some((h) => h.category.includes('Zero-Reinstall'))).toBe(true);
  });
});
