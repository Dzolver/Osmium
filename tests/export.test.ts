import { readLayout } from '../src/shared/book/paper';
// @vitest-environment jsdom
import { strFromU8, unzipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { resolveLinks, takeTitle, textOf, type Block, type Chapter, type ExportBook, type Picture } from '../src/shared/export/book';
import { pdfPlaces } from '../src/shared/export/pdfPlaces';
import { writeDocx } from '../src/shared/export/writeDocx';
import { writeEpub } from '../src/shared/export/writeEpub';
import { printHtml, webHtml } from '../src/shared/export/writeHtml';
import { exportItems } from '../src/renderer/export/exportList';
import { paperColor, readNoteBlocks } from '../src/renderer/export/readNotes';
import type { VaultEntry } from '../src/shared/types';

beforeAll(() => {
  (window as unknown as { osmium: unknown }).osmium = { getAssetUrl: (p: string) => `osmium-vault://vault/${encodeURIComponent(p)}` };
});
const words = (b: Block) => ('runs' in b ? textOf(b.runs) : '');
const entry = (path: string, kind: VaultEntry['kind'] = 'markdown'): VaultEntry => {
  const name = path.split('/').pop()!;
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.')).toLowerCase() : '';
  return { path, name, basename: name.replace(/\.[^.]+$/, ''), extension, kind, size: 1, mtimeMs: 1 } as unknown as VaultEntry;
};
const entries = [entry('World', 'folder'), entry('World/Aria.md'), entry('World/Harbor.md'), entry('map.webp', 'attachment'), entry('Budget.xlsx', 'attachment')];
const picture: Picture = { id: 'p1', bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), type: 'image/png', w: 400, h: 200 };
const read = (md: string, leaveOutTags = true) =>
  readNoteBlocks(md, { entries, notes: {}, leaveOutTags, picture: async (src) => (src.includes('map.webp') ? picture : null), shown: async (path, target) => [{ t: 'table', rows: [[{ runs: [{ text: `${path}#${target}` }] }]] }] });

describe('notes as blocks (0.32)', () => {
  it('reads text, headings, lists, tables, code and breaks', async () => {
    const b = await read('# Title\n\nSome **bold** and *leaning ~~text~~* with `code`.\nNext line.\n\n1. one\n2. two\n   - deep\n\n- [x] done\n- [ ] open\n\n| A | B |\n|---|--:|\n| 1 | 2 |\n\n```cpp\nint a = 1;\n```\n\n> said\n\n---\n\n---pagebreak---\n\nEnd');
    expect(b.map((x) => x.t)).toEqual(['h', 'p', 'list', 'list', 'table', 'code', 'quote', 'line', 'page', 'p']);
    expect(words(b[1])).toBe('Some bold and leaning text with code.\nNext line.');
    const list = b[2] as Extract<Block, { t: 'list' }>;
    expect(list.ordered && list.items.length === 2 && list.items[1].blocks[1].t).toBe('list');
    expect((b[3] as Extract<Block, { t: 'list' }>).items.map((i) => i.check)).toEqual([true, false]);
    const table = b[4] as Extract<Block, { t: 'table' }>;
    expect(table.rows[0][0].head).toBe(true);
    expect(table.rows[1][1].align).toBe('right');
    expect((b[5] as { text: string }).text).toBe('int a = 1;');
  });
  it('places pictures, sheets and milestones', async () => {
    const b = await read('![[map.webp|right 320]] Beside the picture.\n\n![[map.webp|50%]]\n\n[[Budget.xlsx#Sheet1!A1:B2]]\n\n@@ 1350-03 | The Blight\nIt began.');
    expect(b[0]).toMatchObject({ t: 'picture', float: true, align: 'right', run: { px: 320 } });
    expect(b[2]).toMatchObject({ t: 'picture', run: { share: 0.5 } });
    expect(b[3]).toMatchObject({ t: 'table' });
    expect(b[4]).toMatchObject({ t: 'p', kind: 'milestone', runs: [{ text: '1350-03 – The Blight' }] });
  });
  it('leaves tags out, but keeps the words of a sentence', async () => {
    const b = await read('#character #location/old-harbor\n\nShe sailed to #location/old-harbor at dawn. #sea\n\nallied:: [[Harbor]]\nenemy:: [[Aria]]');
    expect(b.map(words)).toEqual(['She sailed to old harbor at dawn.', 'allied: Harbor\nenemy: Aria']);
    expect(words((await read('A #sea tag', false))[0])).toBe('A #sea tag');
  });
  it('makes light colors readable on paper', () => {
    expect(paperColor('rgb(255, 255, 255)')).toMatch(/^#[4-8]/);
    expect(paperColor('rgb(20, 40, 160)')).toBe('#1428a0');
    expect(paperColor('red;x')).toBeUndefined();
  });
  it('never fetches pictures from the web', async () => {
    const asked: string[] = [];
    await readNoteBlocks('![a](https://example.com/a.png)', { entries, notes: {}, leaveOutTags: true, picture: async (s) => (asked.push(s), null), shown: async () => [] });
    expect(asked.every((s) => !s.startsWith('osmium-vault:'))).toBe(true);
  });
});

const book = (chapters: Chapter[], more: Partial<ExportBook> = {}): ExportBook => {
  const b: ExportBook = {
    title: 'The <Harbor> & Co', author: 'A. "Writer"', language: 'en', look: 'document', page: 'A5', size: 11, font: { family: 'Literata', stack: "'Literata', serif", serif: true, mono: false },
    titlePage: true, contents: true, breaks: true, chapters, pictures: new Map([['p1', picture]]), ...more,
  };
  resolveLinks(b);
  return b;
};
const sample = async () =>
  book([
    { id: 'n1', title: 'People', path: '', level: 1, part: true, blocks: [] },
    { id: 'n2', title: 'Aria', path: 'World/Aria.md', level: 2, blocks: await read('## Early years\n\nBorn near [[Harbor]] and [[Harbor#The Wall|the wall]], see [[Nobody]] and [web](https://example.com/?a=1&b=2).\n\n![[map.webp|60%]]\n\n<script>alert(1)</script>\u0001') },
    { id: 'n3', title: 'Harbor', path: 'World/Harbor.md', level: 2, blocks: await read('Text\n\n## The Wall\n\n1. a\n2. b') },
  ]);
const xmlOk = (s: string) => expect(new DOMParser().parseFromString(s, 'application/xml').querySelector('parsererror')).toBeNull();

describe('writing exports (0.32)', () => {
  it('links notes that are in the export, and no others', async () => {
    const b = await sample();
    const p = b.chapters[1].blocks[1] as Extract<Block, { t: 'p' }>;
    expect(p.runs.flatMap((r) => ('href' in r && r.href ? [r.href] : []))).toEqual(['#n3', '#n3-1', 'https://example.com/?a=1&b=2']);
    expect(p.runs.some((r) => 'text' in r && r.text === 'Nobody' && !r.href)).toBe(true);
  });
  it('EPUB: every part is well-formed and listed', async () => {
    const z = unzipSync(writeEpub(await sample(), 'urn:uuid:1'));
    expect(Object.keys(z)[0]).toBe('mimetype');
    for (const [name, bytes] of Object.entries(z)) if (/\.(xhtml|opf|ncx|xml)$/.test(name)) xmlOk(strFromU8(bytes));
    const opf = strFromU8(z['book/book.opf']);
    for (const f of ['title.xhtml', 'contents.xhtml', 'n1.xhtml', 'n2.xhtml', 'n3.xhtml', 'images/p1.png', 'nav.xhtml']) expect(opf).toContain(`href="${f}"`);
    expect(strFromU8(z['book/n2.xhtml'])).toContain('href="n3.xhtml#n3-1"');
    expect(strFromU8(z['book/n2.xhtml'])).not.toMatch(/<script/);
  });
  it('EPUB: has the cover of a book first', async () => {
    const z = unzipSync(writeEpub({ ...(await sample()), cover: 'p1' }, 'urn:uuid:1'));
    const opf = strFromU8(z['book/book.opf']);
    expect(opf).toContain('properties="cover-image"');
    expect(opf).toMatch(/<spine[^>]*><itemref idref="cover"/);
    xmlOk(strFromU8(z['book/cover.xhtml']));
  });
  it('Word: every part is well-formed, links and pictures lead somewhere', async () => {
    const z = unzipSync(writeDocx(await sample()));
    for (const [name, bytes] of Object.entries(z)) if (/\.(xml|rels)$/.test(name)) xmlOk(strFromU8(bytes));
    const doc = strFromU8(z['word/document.xml']);
    const marks = new Set([...doc.matchAll(/bookmarkStart [^>]*w:name="([^"]+)"/g)].map((m) => m[1]));
    for (const [, a] of doc.matchAll(/w:anchor="([^"]+)"/g)) expect(marks.has(a)).toBe(true);
    const rels = strFromU8(z['word/_rels/document.xml.rels']);
    for (const [, id] of doc.matchAll(/r:(?:id|embed)="([^"]+)"/g)) expect(rels).toContain(`Id="${id}"`);
    expect(z['word/media/p1.png']).toBeTruthy();
  });
  it('HTML: escapes names, allows no scripts, and follows the page size', async () => {
    const b = await sample();
    const html = printHtml(b, () => 'data:image/png;base64,AA', '', { pages: new Map([['n2', 4]]) });
    expect(html).toContain('The &lt;Harbor&gt; &amp; Co');
    expect(html).toContain("default-src 'none'");
    expect(html).toContain('size: 148mm 210mm');
    expect(html).toContain('<i>4</i>');
    expect(webHtml(b, () => '', '')).toMatch(/^<!doctype html>/);
  });
  it('a book keeps its own paper, margins and spacing', async () => {
    const layout = readLayout('160 x 240 mm; margins 21 17 24; text 10.5; spacing 1.7');
    const b = { ...(await sample()), page: 'book' as const, layout, look: 'novel' as const };
    const html = printHtml(b, () => '', '', { pages: new Map() });
    expect(html).toContain('size: 160mm 240mm');
    expect(html).toContain('line-height: 1.7');
    expect(html).toMatch(/margin: 21mm 17mm 24mm/);
    const doc = strFromU8(unzipSync(writeDocx(b))['word/document.xml']);
    expect(doc).toContain('w:w="9071" w:h="13606"');
    expect(doc).toMatch(/w:pgMar w:top="1191" w:right="964" w:bottom="1361"/);
  });
  it('takes a title that the note repeats', () => {
    const h = (level: number, text: string): Block => ({ t: 'h', level, runs: [{ text }] });
    expect(takeTitle('Chapter 1', [h(1, 'The Harbor'), h(2, 'x')])).toMatchObject({ title: 'The Harbor', blocks: [h(2, 'x')] });
    expect(takeTitle('Notes', [h(1, 'A'), h(1, 'B')]).title).toBe('Notes');
    expect(takeTitle('Notes', [h(2, 'A')]).blocks).toHaveLength(1);
  });
  it('reads the page of each chapter from a PDF', () => {
    const pdf = '%PDF-1.4\n1 0 obj\n<</Type /Catalog\n/Pages 9 0 R>>\nendobj\n9 0 obj\n<</Type /Pages\n/Kids [2 0 R 8 0 R]>>\nendobj\n8 0 obj\n<</Type /Pages\n/Kids [3 0 R 4 0 R]>>\nendobj\n2 0 obj\n<</Type /Page\n>>\nendobj\n3 0 obj\n<</Type /Page\n>>\nendobj\n4 0 obj\n<</Type /Page\n>>\nendobj\n5 0 obj\n<</n1 [2 0 R /XYZ 0 0 0]\n/n2-1 [4 0 R /XYZ 0 0 0]>>\nendobj\n';
    expect([...pdfPlaces(new TextEncoder().encode(pdf))]).toEqual([['n1', 1], ['n2-1', 3]]);
  });
});

describe('what is exported (0.32)', () => {
  const list = ['B', 'B/Chapter 10.md', 'B/Chapter 2.md', 'B/Deep', 'B/Deep/x.md', 'B/Empty', 'a.md', 'B/pic.png'].map((p) => entry(p, p.endsWith('.md') ? 'markdown' : p.endsWith('.png') ? 'attachment' : 'folder'));
  it('orders notes as the file list does, with folders as parts', () => {
    expect(exportItems(list, '', true).map((i) => `${i.level}${i.part ? '*' : ''} ${i.title}`)).toEqual(['1 a', '1* B', '2 Chapter 2', '2 Chapter 10', '2* Deep', '3 x']);
    expect(exportItems(list, 'B', false).map((i) => `${i.level} ${i.title}`)).toEqual(['1 Chapter 2', '1 Chapter 10', '1 x']);
    expect(exportItems(list, 'a.md', true)).toHaveLength(1);
  });
});
