/**
 * How wide the columns of a table should be, so that it never runs past the margin (0.33.1). Lengths
 * are in em of the table's text, told from the letters: PDF, Word and EPUB are all written without
 * measuring anything. Pure.
 */
import { isPicture, textOf, type Block, type Inline, type TableCell } from './book';

export interface Room {
  /** Width there is. */
  room: number;
  /** Smallest text that can still be read, as a part of the normal size. */
  least: number;
  /** Width of a letter in the font of the export, in em. Without it, that of an ordinary book font. */
  letter?: Letter;
  /** The same for a page on its side. */
  turned?: { room: number; least: number };
}
export type Letter = (c: string, bold: boolean) => number;
export interface TableFit {
  /** Size of the text: 1 is normal. */
  scale: number;
  /** Width of each column at that size. */
  widths: number[];
  /** The table takes all the room there is. Otherwise it is as wide as its text. */
  full: boolean;
  /** It only fits on a page on its side. */
  turned: boolean;
  /** Even so, some words have to be broken. */
  tight: boolean;
}

/** Space beside the text of a cell, with the line. */
const PAD = 1.35;
/** Longer words, such as web addresses, may be broken. */
const LONGEST = 16;
/** Text wider than this goes on in the next line. */
const LINE = 34;

const NARROW = /[ilj.,:;'’!|]/;
const SLIM = /[tfrIJs()[\]\s-]/;
const WIDE = /[mwMW@%—…]/;
const FULL = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]/;
const UPPER = /[\p{Lu}&#]/u;
const usual: Letter = (c, bold) =>
  (FULL.test(c) || c > '\uffff' ? 1 : WIDE.test(c) ? 0.9 : UPPER.test(c) ? 0.7 : NARROW.test(c) ? 0.31 : SLIM.test(c) ? 0.42 : 0.56) * (bold ? 1.1 : 1);
function widthOf(text: string, bold: boolean, letter: Letter): number {
  let n = 0;
  for (const c of text) n += letter(c, bold);
  return n;
}
const code: Letter = (c) => (FULL.test(c) ? 1 : 0.56);

/** The widest line, and the widest part that shouldn't be broken. */
function needs(runs: Inline[], head: boolean, letter: Letter): { line: number; word: number } {
  let line = 0;
  let word = 0;
  let l = 0;
  let w = 0;
  const endWord = () => {
    // Half of a long address is still better than text nobody can read.
    word = Math.max(word, w > LONGEST ? LONGEST / 2 : w);
    w = 0;
  };
  for (const r of runs) {
    if (isPicture(r)) {
      endWord();
      l += Math.min(12, (r.px ?? 200) / 16);
      word = Math.max(word, 3);
      continue;
    }
    for (const part of r.text.split(/(\n|\s+|(?<=\p{L})-(?=\p{L})|[\u2e80-\u9fff\uac00-\ud7af])/u)) {
      if (!part) continue;
      const n = widthOf(part, Boolean(r.b || head), r.code ? code : letter);
      if (part.includes('\n')) {
        endWord();
        line = Math.max(line, l);
        l = 0;
        continue;
      }
      l += n;
      if (/^\s+$/.test(part)) endWord();
      else if (part === '-' || (part.length === 1 && FULL.test(part))) (w += n), endWord();
      else w += n;
    }
  }
  endWord();
  // A little to spare: a number must not lose its last digit to the next line.
  return { line: Math.max(line, l), word: word * 1.05 };
}

/** The column each cell begins in: cells that reach down from rows above take their places. */
export function placeCells(rows: TableCell[][]): { count: number; at: number[][] } {
  const held: number[] = [];
  let count = 1;
  const at = rows.map((row) => {
    const places: number[] = [];
    let col = 0;
    for (const cell of row) {
      while (held[col] > 0) held[col++]--;
      places.push(col);
      const cols = Math.max(1, cell.cols ?? 1);
      for (let i = 0; i < cols; i++) held[col + i] = Math.max(1, cell.rows ?? 1) - 1;
      col += cols;
    }
    count = Math.max(count, col);
    for (; col < held.length; col++) if (held[col] > 0) held[col]--;
    return places;
  });
  return { count: Math.max(count, held.length), at };
}

const sum = (l: number[]) => l.reduce((a, b) => a + b, 0);

export function fitTable(rows: TableCell[][], r: Room): TableFit {
  const { count, at } = placeCells(rows);
  const line = new Array<number>(count).fill(PAD);
  const word = new Array<number>(count).fill(PAD);
  const joined: Array<{ from: number; cols: number; line: number; word: number }> = [];
  let long = false;
  rows.forEach((row, y) =>
    row.forEach((cell, x) => {
      const n = needs(cell.runs, Boolean(cell.head), r.letter ?? usual);
      long ||= n.line > LINE;
      const c = at[y][x];
      if ((cell.cols ?? 1) > 1) return void joined.push({ from: c, cols: cell.cols!, ...n });
      line[c] = Math.max(line[c], Math.min(LINE, n.line) + PAD);
      word[c] = Math.max(word[c], n.word + PAD);
    })
  );
  for (const j of joined)
    for (const [list, need] of [[line, Math.min(LINE, j.line) + PAD], [word, j.word + PAD]] as const) {
      const more = (need - sum(list.slice(j.from, j.from + j.cols))) / j.cols;
      if (more > 0) for (let i = 0; i < j.cols; i++) list[j.from + i] += more;
    }
  for (let i = 0; i < count; i++) line[i] = Math.max(line[i], word[i]);

  if (!long && sum(line) <= r.room * 0.96) return { scale: 1, widths: line, full: false, turned: false, tight: false };
  // Long text in a narrow column makes tall rows: better a little smaller, if that is enough.
  const easy = word.map((w, i) => Math.max(w, Math.min(line[i], 10)));
  if (r.room / sum(easy) >= Math.max(r.least, 0.86)) word.splice(0, count, ...easy);
  const least = sum(word);
  const at1 = (room: number, scale: number, turned: boolean, tight: boolean): TableFit => {
    const has = room / scale;
    // Every column gets its longest word; what is left goes to those with more to say.
    const over = has - sum(word);
    const more = line.map((l, i) => l - word[i]);
    const all = sum(more);
    const widths = over > 0 ? word.map((w, i) => w + over * (all > 0 ? more[i] / all : 1 / count)) : word.map((w) => (w * has) / sum(word));
    return { scale, widths, full: true, turned, tight };
  };
  const upright = Math.min(1, r.room / least);
  if (upright >= r.least) return at1(r.room, upright, false, false);
  if (!r.turned) return at1(r.room, r.least, false, true);
  const side = Math.min(1, r.turned.room / least);
  return at1(r.turned.room, Math.max(r.turned.least, side), true, side < r.turned.least);
}

/** Size of text in tables, against the text around them. */
export const TABLE_TEXT = 0.92;
/** The room on a page, for text of `size` points. Lengths in millimetres. */
export function pageRoom(size: number, across: number, down: number, letter?: Letter): Room {
  const em = size * TABLE_TEXT;
  const ems = (mm: number) => ((mm / 25.4) * 72) / em;
  return { room: ems(across), least: Math.min(1, 6.3 / em), letter, ...(down > across ? { turned: { room: ems(down), least: Math.min(1, 5 / em) } } : {}) };
}
/** Room inside something that takes `less` em of the text around, and of which there are `parts`. No page turns for that. */
export const within = (r: Room, less: number, parts = 1): Room => ({ room: Math.max(4, (r.room - less / TABLE_TEXT) / parts), least: r.least, letter: r.letter });

/**
 * How many blocks before a table that turns the page go with it: its heading and a line or two, which
 * would otherwise stay behind on a page of their own. `title` tells whether the chapter's title does too.
 */
export function leadOf(blocks: Block[], at: number): { count: number; title: boolean } {
  let count = 0;
  while (count < 4 && at - count > 0) {
    const b = blocks[at - count - 1];
    if (b.t !== 'h' && !(b.t === 'p' && !b.runs.some(isPicture) && textOf(b.runs).length <= 240)) break;
    count++;
  }
  return { count, title: count === at };
}
export const turns = (b: Block, r: Room): boolean => b.t === 'table' && r.turned !== undefined && fitTable(b.rows, r).turned;
