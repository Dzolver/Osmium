/**
 * What an export is made of (0.32). Notes are turned into these blocks once, and every format (PDF,
 * Word, EPUB, web page) is written from them, so all of them show the same things.
 */
export type ExportFormat = 'pdf' | 'docx' | 'epub' | 'html';
/** `document`: headings on the left, space between paragraphs. `novel`: like a printed novel. `manuscript`: what publishers ask for. */
export type ExportLook = 'document' | 'novel' | 'manuscript';
/** 'book': the paper and margins that were set for the book (`layout`). */
export type PageSize = 'A4' | 'Letter' | 'A5' | '6x9' | 'book';
export const PAGE_SIZES: Record<Exclude<PageSize, 'book'>, { label: string; w: number; h: number }> = {
  A4: { label: 'A4', w: 210, h: 297 },
  Letter: { label: 'US Letter', w: 215.9, h: 279.4 },
  A5: { label: 'A5', w: 148, h: 210 },
  '6x9': { label: '6 × 9 inch book', w: 152.4, h: 228.6 },
};

export interface TextRun {
  text: string;
  b?: boolean;
  i?: boolean;
  u?: boolean;
  s?: boolean;
  code?: boolean;
  sup?: boolean;
  sub?: boolean;
  /** #rrggbb */
  color?: string;
  back?: string;
  font?: string;
  /** Web address, or a place in this export once the links are resolved. */
  href?: string;
  /** A note in the vault. Only kept as a link when that note is in the export too. */
  note?: { path: string; heading?: string };
}
export interface PictureRun {
  picture: string;
  alt: string;
  /** Pixels, or part of the text width. */
  px?: number;
  share?: number;
}
export type Inline = TextRun | PictureRun;
export const isPicture = (r: Inline): r is PictureRun => 'picture' in r;

export interface TableCell {
  runs: Inline[];
  head?: boolean;
  align?: 'left' | 'center' | 'right';
  fill?: string;
  cols?: number;
  rows?: number;
}
export type Block =
  | { t: 'h'; level: number; runs: Inline[]; id?: string }
  | { t: 'p'; runs: Inline[]; align?: 'left' | 'center' | 'right'; kind?: 'milestone' | 'small' }
  | { t: 'list'; ordered: boolean; start: number; items: Array<{ check?: boolean; blocks: Block[] }> }
  | { t: 'quote'; blocks: Block[] }
  | { t: 'code'; text: string }
  | { t: 'table'; rows: TableCell[][]; note?: string }
  | { t: 'picture'; run: PictureRun; align: 'left' | 'center' | 'right'; float?: boolean }
  | { t: 'columns'; cols: Block[][] }
  | { t: 'card'; blocks: Block[] }
  | { t: 'line' }
  | { t: 'page' };

export interface Chapter {
  id: string;
  title: string;
  /** Empty for a folder that starts a part. */
  path: string;
  /** 1 for parts and for chapters outside of parts, 2 for chapters in a part, … */
  level: number;
  part?: boolean;
  blocks: Block[];
}
export interface Picture {
  id: string;
  bytes: Uint8Array;
  type: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' | 'image/svg+xml';
  w: number;
  h: number;
}
export interface ExportBook {
  title: string;
  author: string;
  /** BCP 47: "en", "ko", … */
  language: string;
  look: ExportLook;
  page: PageSize;
  layout?: import('../book/paper').BookLayout;
  /** Family and kind of the text's font. */
  font: { family: string; serif: boolean; mono: boolean; stack: string; /** Width of its letters, once measured. */ letter?: import('./fitTable').Letter };
  /** Points. */
  size: number;
  /** Id of the cover picture. */
  cover?: string;
  titlePage: boolean;
  contents: boolean;
  /** Each note starts on a new page. */
  breaks: boolean;
  chapters: Chapter[];
  pictures: Map<string, Picture>;
}

/** The paper, and the margins if the book has its own. */
export function paperOf(b: Pick<ExportBook, 'page' | 'layout' | 'look'>): { w: number; h: number; margins?: [number, number, number] } {
  if (b.page !== 'book') return PAGE_SIZES[b.page];
  if (!b.layout) return PAGE_SIZES.A5;
  const { w, h, top, side, bottom } = b.layout;
  return { w, h, ...(b.look === 'manuscript' ? {} : { margins: [top, side, bottom] }) };
}
export const EXTENSION: Record<Picture['type'], string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' };

export const textOf = (runs: Inline[]): string => runs.map((r) => (isPicture(r) ? '' : r.text)).join('');
/** Characters XML can't hold. */
export const cleanText = (s: string): string => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');

export function eachBlock(blocks: Block[], visit: (b: Block) => void): void {
  for (const b of blocks) {
    visit(b);
    if (b.t === 'list') b.items.forEach((i) => eachBlock(i.blocks, visit));
    else if (b.t === 'quote' || b.t === 'card') eachBlock(b.blocks, visit);
    else if (b.t === 'columns') b.cols.forEach((c) => eachBlock(c, visit));
  }
}
const runsOf = (b: Block): Inline[][] => ('runs' in b ? [b.runs] : b.t === 'table' ? b.rows.flatMap((r) => r.map((c) => c.runs)) : []);

const headingKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Gives headings their names and turns links between notes into links inside the export. Links to
 * notes that aren't in it become plain text. Call once, after all chapters are there.
 */
export function resolveLinks(book: ExportBook): void {
  const chapters = new Map(book.chapters.filter((c) => c.path).map((c) => [c.path.toLowerCase(), c]));
  const headings = new Map<string, string>();
  for (const c of book.chapters) {
    let n = 0;
    eachBlock(c.blocks, (b) => {
      if (b.t !== 'h') return;
      b.id = `${c.id}-${++n}`;
      const key = `${c.id}|${headingKey(textOf(b.runs))}`;
      if (!headings.has(key)) headings.set(key, b.id);
    });
  }
  for (const c of book.chapters)
    eachBlock(c.blocks, (b) => {
      for (const runs of runsOf(b))
        for (const r of runs) {
          if (isPicture(r) || !r.note) continue;
          const to = r.note.path ? chapters.get(r.note.path.toLowerCase()) : c;
          if (to) r.href = `#${(r.note.heading && headings.get(`${to.id}|${headingKey(r.note.heading)}`)) || to.id}`;
          delete r.note;
        }
    });
}

/** Whether the note begins with its own title, so it isn't printed twice. Takes that heading out. */
export function takeTitle(title: string, blocks: Block[]): { title: string; blocks: Block[] } {
  const first = blocks[0];
  if (first?.t !== 'h' || first.level !== 1) return { title, blocks };
  const own = textOf(first.runs).trim();
  const others = blocks.slice(1).some((b) => b.t === 'h' && b.level === 1);
  if (own && (!others || headingKey(own) === headingKey(title))) return { title: own, blocks: blocks.slice(1) };
  return { title, blocks };
}
