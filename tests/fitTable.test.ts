import { describe, expect, it } from 'vitest';
import type { ExportBook, TableCell } from '../src/shared/export/book';
import { fitTable, pageRoom, placeCells } from '../src/shared/export/fitTable';
import { printHtml, webHtml } from '../src/shared/export/writeHtml';
import { writeDocx } from '../src/shared/export/writeDocx';
import { strFromU8, unzipSync } from 'fflate';

const row = (...t: string[]): TableCell[] => t.map((text) => ({ runs: [{ text }] }));
const wide = (n: number) => [row(...Array.from({ length: n }, (_, i) => `Heading ${i}`)), row(...Array.from({ length: n }, (_, i) => `${i * 1234.5}`))];
const a4 = pageRoom(11, 164, 251);
const total = (l: number[]) => l.reduce((a, b) => a + b, 0);
const book = (rows: TableCell[][], more: Partial<ExportBook> = {}): ExportBook => ({
  title: 'T', author: '', language: 'en', look: 'document', page: 'A4', size: 11, font: { family: 'Lora', serif: true, mono: false, stack: 'Lora, serif' }, titlePage: true, contents: false, breaks: true, pictures: new Map(),
  chapters: [{ id: 'n1', title: 'One', path: 'a.md', level: 1, blocks: [{ t: 'p', runs: [{ text: 'Before' }] }, { t: 'table', rows }] }], ...more,
});

describe('tables stay inside the margins (0.33.1)', () => {
  it('leaves small tables as they are', () => {
    expect(fitTable([row('Name', 'Age'), row('Aria', '31')], a4)).toMatchObject({ scale: 1, full: false, turned: false });
  });
  it('wraps long text and keeps whole words in the other columns', () => {
    const f = fitTable([row('Settlement', 'What happened there'), row('Brindlehook', 'The harbor burned and the refugees went north over the pass. '.repeat(6))], a4);
    expect(f).toMatchObject({ scale: 1, full: true, tight: false });
    expect(f.widths[0]).toBeGreaterThan(6.5);
    expect(total(f.widths)).toBeCloseTo(a4.room, 3);
  });
  it('makes the text smaller, then turns the page', () => {
    const some = fitTable(wide(11), a4);
    expect(some.turned).toBe(false);
    expect(some.scale).toBeLessThan(1);
    expect(total(some.widths) * some.scale).toBeCloseTo(a4.room, 3);
    const many = fitTable(wide(20), a4);
    expect(many.turned).toBe(true);
    expect(total(many.widths) * many.scale).toBeLessThanOrEqual(a4.turned!.room + 0.001);
  });
  it('breaks a long address instead of making room for it', () => {
    const f = fitTable([row('Link', `https://example.com/${'a'.repeat(200)}`)], a4);
    expect(total(f.widths) * f.scale).toBeLessThanOrEqual(a4.room + 0.001);
    expect(f.scale).toBe(1);
  });
  it('knows where cells are when others are joined', () => {
    const c = (cols = 1, rows = 1): TableCell => ({ runs: [], cols, rows });
    expect(placeCells([[c(1, 3), c(2)], [c(), c(1, 2)], [c()]])).toEqual({ count: 3, at: [[0, 1], [1, 2], [1]] });
  });
  it('writes widths into every format', () => {
    const b = book(wide(20));
    expect(printHtml(b, () => '', '')).toMatch(/<div class="turned"><h1 class="title">One<\/h1><p>Before<\/p>\s*<table class="full" style="font-size:0\.\d+em"><colgroup>/);
    expect(webHtml(b, () => '', '')).toContain('<div class="rolls"><table>');
    const doc = strFromU8(unzipSync(writeDocx(b))['word/document.xml']);
    const sections = [...doc.matchAll(/<w:pgSz w:w="(\d+)" w:h="(\d+)"/g)].map((m) => Number(m[1]) > Number(m[2]));
    // Nothing after the table: no empty page at the end
    // The title goes with it, so only the title page is upright
    expect(sections).toEqual([false, true]);
    expect(doc.match(/<w:titlePg\/>/g)).toHaveLength(1);
    const grid = [...doc.matchAll(/<w:gridCol w:w="(\d+)"/g)].map((m) => Number(m[1]));
    expect(grid).toHaveLength(20);
    expect(total(grid)).toBeLessThanOrEqual(Math.round((251 / 25.4) * 1440));
  });
  it('comes back upright for the text after a turned table', () => {
    const b = book(wide(20));
    b.chapters[0].blocks.push({ t: 'p', runs: [{ text: 'After' }] });
    const doc = strFromU8(unzipSync(writeDocx(b))['word/document.xml']);
    expect([...doc.matchAll(/w:orient="landscape"/g)]).toHaveLength(1);
    expect(doc.match(/<w:sectPr>/g)).toHaveLength(3);
  });
});
