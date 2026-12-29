/** Collects notes, their pictures, sheets and maps, and makes one file of them (0.32). */
import type { ParsedNote, VaultEntry } from '../../shared/types';
import { eachBlock, isPicture, resolveLinks, takeTitle, type Block, type Chapter, type ExportBook, type ExportFormat, type ExportLook, type PageSize, type Picture, type TableCell } from '../../shared/export/book';
import { pdfPlaces } from '../../shared/export/pdfPlaces';
import { writeDocx } from '../../shared/export/writeDocx';
import { writeEpub } from '../../shared/export/writeEpub';
import { printHtml, webHtml } from '../../shared/export/writeHtml';
import { isMapPath } from '../../shared/map/mapTypes';
import { parseMap, worldOf } from '../../shared/map/mapDoc';
import { lookOf, shownText } from '../../shared/sheet/grid';
import { cellKey, type SheetBook } from '../../shared/sheet/model';
import { parseSheetTarget, type CellRange } from '../../shared/sheet/refs';
import { drawWholeMap, mapArtReady } from '../map/mapPicture';
import { mapFontsReady } from '../map/drawText';
import { watchSheet } from '../sheet/sheetStore';
import { FONT_CATALOG, resolveFont, type FontOption } from '../../shared/fonts';
import { readNoteBlocks } from './readNotes';
import type { ExportItem } from './exportList';

export interface ExportSettings {
  format: ExportFormat;
  title: string;
  author: string;
  /** Vault path of a picture; only EPUB has a cover. */
  cover?: string;
  look: ExportLook;
  page: PageSize;
  /** Font id, or '' for the look's own. */
  font: string;
  size: number;
  titlePage: boolean;
  contents: boolean;
  breaks: boolean;
  parts: boolean;
  leaveOutTags: boolean;
}

const MAX_ROWS = 400;
const MAX_COLS = 26;
/** Longest side of pictures: enough for print on a full page. */
const MAX_SIDE = 2400;

export class ExportCancelled extends Error {}

const pictureSize = async (blob: Blob): Promise<{ w: number; h: number; image: HTMLImageElement; done: () => void }> => {
  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
  return { w: image.naturalWidth || 800, h: image.naturalHeight || 600, image, done: () => URL.revokeObjectURL(url) };
};

const canvasBytes = async (c: HTMLCanvasElement, type: 'image/png' | 'image/jpeg'): Promise<Uint8Array> => {
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, type, 0.9));
  if (!blob) throw new Error('A picture could not be made.');
  return new Uint8Array(await blob.arrayBuffer());
};

function hasHoles(c: CanvasRenderingContext2D, w: number, h: number): boolean {
  const data = c.getImageData(0, 0, w, h).data;
  for (let i = 3; i < data.length; i += 4 * 7) if (data[i] < 250) return true;
  return false;
}

/** Pictures in a format every reader knows: WebP and SVG become JPEG, or PNG when parts are see-through. */
async function readPicture(src: string, id: string): Promise<Picture | null> {
  if (!src.startsWith('osmium-vault:')) return null; // nothing is fetched from the web
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const blob = await res.blob();
    const { w, h, image, done } = await pictureSize(blob);
    try {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const kind = bytes[0] === 0x89 && bytes[1] === 0x50 ? 'image/png' : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg' : bytes[0] === 0x47 && bytes[1] === 0x49 ? 'image/gif' : null;
      if (kind && Math.max(w, h) <= MAX_SIDE) return { id, bytes, type: kind, w, h };
      const vector = /svg/.test(blob.type) || /\.svg$/i.test(src);
      const z = Math.min(vector ? 3 : 1, MAX_SIDE / Math.max(w, h));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * z));
      c.height = Math.max(1, Math.round(h * z));
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.imageSmoothingQuality = 'high';
      g.drawImage(image, 0, 0, c.width, c.height);
      const type = hasHoles(g, c.width, c.height) ? 'image/png' : 'image/jpeg';
      // The size it is shown at stays the one the note has.
      return { id, bytes: await canvasBytes(c, type), type, w, h };
    } finally {
      done();
    }
  } catch {
    return null;
  }
}

const readBook = (path: string): Promise<SheetBook> =>
  new Promise((done, fail) => {
    let stop: (() => void) | null = null;
    let over = false;
    const end = (act: () => void) => {
      if (over) return;
      over = true;
      act();
      setTimeout(() => stop?.(), 0);
    };
    stop = watchSheet(path, (s) => (s.book ? end(() => done(s.book!)) : s.error ? end(() => fail(new Error(s.error!))) : undefined));
  });

export function sheetTable(book: SheetBook, target: string): Block[] {
  const want = parseSheetTarget(target);
  const tab = (want.sheet && book.tabs.find((t) => t.name.toLowerCase() === want.sheet!.toLowerCase())) || book.tabs.find((t) => !t.hidden) || book.tabs[0];
  if (!tab) return [];
  const all: CellRange = { r1: 0, c1: 0, r2: Math.max(0, tab.rowCount - 1), c2: Math.max(0, tab.colCount - 1) };
  const g = want.range ? { r1: want.range.r1, c1: want.range.c1, r2: Math.min(want.range.r2, Math.max(all.r2, want.range.r1)), c2: Math.min(want.range.c2, Math.max(all.c2, want.range.c1)) } : all;
  const shownRows: number[] = [];
  const shownCols: number[] = [];
  for (let r = g.r1; r <= g.r2; r++) if (!tab.rows.get(r)?.hidden) shownRows.push(r);
  for (let c = g.c1; c <= g.c2; c++) if (!tab.cols.get(c)?.hidden) shownCols.push(c);
  const cut = shownRows.length > MAX_ROWS || shownCols.length > MAX_COLS;
  const total = shownRows.length;
  shownRows.length = Math.min(shownRows.length, MAX_ROWS);
  shownCols.length = Math.min(shownCols.length, MAX_COLS);
  const covered = new Set<number>();
  const spans = new Map<number, { rows: number; cols: number }>();
  for (const m of tab.merges) {
    const rows = shownRows.filter((r) => r >= m.r1 && r <= m.r2);
    const cols = shownCols.filter((c) => c >= m.c1 && c <= m.c2);
    if (!rows.length || !cols.length || rows[0] !== m.r1 || cols[0] !== m.c1) continue;
    for (const r of rows) for (const c of cols) covered.add(cellKey(r, c));
    covered.delete(cellKey(m.r1, m.c1));
    spans.set(cellKey(m.r1, m.c1), { rows: rows.length, cols: cols.length });
  }
  const rows = shownRows.map((r) =>
    shownCols.flatMap((c): TableCell[] => {
      const key = cellKey(r, c);
      if (covered.has(key)) return [];
      const cell = tab.cells.get(key);
      const look = lookOf(book, tab, r, c, cell);
      const text = cell ? shownText(cell, look).text : '';
      const align = look.align === 'center' || look.align === 'right' ? look.align : !look.align && typeof cell?.v === 'number' ? 'right' : undefined;
      const span = spans.get(key);
      const l = look as typeof look & { bold?: boolean; italic?: boolean };
      return [{
        runs: text ? [{ text, ...(l.bold ? { b: true } : {}), ...(l.italic ? { i: true } : {}) }] : [],
        ...(align ? { align } : {}),
        ...(look.fill && /^#[0-9a-f]{6}$/i.test(look.fill) && look.fill.toLowerCase() !== '#ffffff' ? { fill: look.fill } : {}),
        ...(span && span.cols > 1 ? { cols: span.cols } : {}),
        ...(span && span.rows > 1 ? { rows: span.rows } : {}),
      }];
    })
  );
  while (rows.length > 1 && rows[rows.length - 1].every((c) => !c.runs.length)) rows.pop();
  return rows.length ? [{ t: 'table', rows, ...(cut ? { note: `The first ${shownRows.length} of ${total} rows.` } : {}) }] : [];
}

async function mapImage(path: string, id: string): Promise<Picture> {
  await mapArtReady();
  const doc = parseMap(await window.osmium.readFile(path));
  if (!doc) throw new Error('This map can’t be read.');
  await mapFontsReady(doc);
  const c = document.createElement('canvas');
  drawWholeMap(c, worldOf(doc), doc, 2200);
  // The torn edges of old paper are see-through; JPEG would make them black.
  const g = c.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'destination-over';
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, c.width, c.height);
  return { id, bytes: await canvasBytes(c, 'image/jpeg'), type: 'image/jpeg', w: c.width, h: c.height };
}

const LOOK_FONTS: Record<ExportLook, string> = { document: 'source-serif-4', novel: 'literata', manuscript: '' };
export const lookFont = (look: ExportLook, font: string): FontOption | null => (look === 'manuscript' ? null : resolveFont(font) ?? resolveFont(LOOK_FONTS[look]));

export async function makeExport(
  items: ExportItem[],
  s: ExportSettings,
  vault: { entries: VaultEntry[]; notes: Record<string, ParsedNote> },
  onProgress: (share: number, text: string) => void,
  signal: AbortSignal
): Promise<{ bytes: Uint8Array; skipped: string[] }> {
  const check = () => {
    if (signal.aborted) throw new ExportCancelled();
  };
  const pictures = new Map<string, Picture>();
  const byAddress = new Map<string, Promise<Picture | null>>();
  let nextPicture = 1;
  const keep = (key: string, make: (id: string) => Promise<Picture | null>): Promise<Picture | null> => {
    let known = byAddress.get(key);
    if (!known) {
      known = make(`p${nextPicture++}`).then((p) => {
        if (p) pictures.set(p.id, p);
        return p;
      });
      byAddress.set(key, known);
    }
    return known;
  };
  const skipped: string[] = [];
  const nameOf = (path: string) => path.split('/').pop()!.replace(/\.osmap$/i, '');
  const chapters: Chapter[] = [];
  let n = 0;
  for (const [i, item] of items.entries()) {
    check();
    onProgress((i / items.length) * 0.8, `Reading ${item.title}`);
    if (i % 8 === 0) await new Promise((r) => setTimeout(r, 0));
    const id = `n${++n}`;
    if (item.part) {
      chapters.push({ id, title: item.title, path: '', level: item.level, part: true, blocks: [] });
      continue;
    }
    let content: string;
    try {
      content = await window.osmium.readFile(item.path);
    } catch {
      skipped.push(item.title);
      n--;
      continue;
    }
    const blocks = await readNoteBlocks(content, {
      ...vault,
      leaveOutTags: s.leaveOutTags,
      picture: (src) => keep(src, (pid) => readPicture(src, pid)),
      shown: async (path, target) => {
        try {
          if (isMapPath(path)) {
            const pic = await keep(`map:${path}`, (pid) => mapImage(path, pid));
            return pic ? [{ t: 'picture', run: { picture: pic.id, alt: `Map: ${nameOf(path)}`, share: 1 }, align: 'center' }] : [];
          }
          return sheetTable(await readBook(path), target);
        } catch {
          return [{ t: 'p', kind: 'small', runs: [{ text: `[${nameOf(path)} could not be read]` }] }];
        }
      },
    });
    const own = takeTitle(item.title, blocks);
    chapters.push({ id, title: own.title, path: item.path, level: item.level, blocks: own.blocks });
  }
  check();
  if (!chapters.some((c) => !c.part)) throw new Error('There is nothing to export.');

  const font = lookFont(s.look, s.font);
  const book: ExportBook = {
    title: s.title.trim() || chapters.find((c) => !c.part)!.title,
    author: s.author.trim(),
    language: languageOf(chapters),
    look: s.look,
    page: s.page,
    size: s.size,
    font: font
      ? { family: font.family, stack: `${font.stack.replace(/"/g, "'")}`, serif: font.category === 'serif' || font.category === 'display', mono: font.category === 'mono' }
      : { family: 'Times New Roman', stack: "'Times New Roman', 'Liberation Serif', Times, serif", serif: true, mono: false },
    titlePage: s.titlePage,
    contents: s.contents,
    breaks: s.breaks,
    chapters,
    pictures,
  };
  if (s.cover && s.format === 'epub') book.cover = (await keep(window.osmium.getAssetUrl(s.cover), (id) => readPicture(window.osmium.getAssetUrl(s.cover!), id)))?.id;
  resolveLinks(book);
  onProgress(0.85, 'Writing the file');
  await new Promise((r) => setTimeout(r, 0));
  if (s.format === 'docx') return { bytes: writeDocx(book), skipped };
  if (s.format === 'epub') return { bytes: writeEpub(book, `urn:uuid:${crypto.randomUUID()}`), skipped };

  // The PDF and the web page carry the fonts they use.
  const used = new Set<string>([book.font.family]);
  let mono = false;
  for (const c of chapters)
    eachBlock(c.blocks, (b) => {
      if (b.t === 'code') mono = true;
      const runs = 'runs' in b ? b.runs : b.t === 'table' ? b.rows.flatMap((r) => r.flatMap((x) => x.runs)) : [];
      for (const r of runs) if (!isPicture(r)) (mono ||= Boolean(r.code)), r.font && used.add(r.font);
    });
  if (mono) used.add('JetBrains Mono');
  const fonts = await window.osmium.exportFonts([...used].filter((f) => FONT_CATALOG.some((x) => x.family === f)));
  const urls = new Map<string, string>();
  for (const p of pictures.values()) {
    const blob = new Blob([p.bytes as BlobPart], { type: p.type });
    urls.set(p.id, await new Promise<string>((r, fail) => {
      const reader = new FileReader();
      reader.onload = () => r(String(reader.result));
      reader.onerror = () => fail(new Error('A picture could not be read.'));
      reader.readAsDataURL(blob);
    }));
  }
  const url = (id: string) => urls.get(id) ?? '';
  check();
  if (s.format === 'html') return { bytes: new TextEncoder().encode(webHtml(book, url, fonts)), skipped };
  onProgress(0.88, 'Making the pages');
  let bytes = await window.osmium.printPdf(printHtml(book, url, fonts));
  if (book.contents) {
    check();
    // Only now is it known on which page each chapter is.
    onProgress(0.94, 'Adding the page numbers');
    bytes = await window.osmium.printPdf(printHtml(book, url, fonts, pdfPlaces(bytes)));
  }
  check();
  return { bytes, skipped };
}

/** For hyphens and screen readers. Told by the letters; anything in Latin letters counts as English. */
function languageOf(chapters: Chapter[]): string {
  let text = '';
  for (const c of chapters) {
    text += c.title;
    eachBlock(c.blocks, (b) => {
      if (text.length < 20_000 && 'runs' in b) for (const r of b.runs) if (!isPicture(r)) text += r.text;
    });
    if (text.length > 20_000) break;
  }
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  const letters = Math.max(1, count(/\p{L}/gu));
  if (count(/[\uac00-\ud7af]/g) / letters > 0.3) return 'ko';
  if (count(/[\u3040-\u30ff]/g) / letters > 0.1) return 'ja';
  if (count(/[\u4e00-\u9fff]/g) / letters > 0.3) return 'zh';
  if (count(/[\u0400-\u04ff]/g) / letters > 0.3) return 'ru';
  return /\b(?:und|nicht|eine?n?|der|die)\b/i.test(text) && count(/\b(?:und|nicht|der|die|das|ein|eine|ist)\b/gi) > count(/\b(?:the|and|of|is|a)\b/gi) ? 'de' : 'en';
}

