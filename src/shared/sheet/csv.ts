/** Text tables (.csv, .tsv): read and written so that untouched values stay exactly as they were. */
import { cellKey, keyCol, keyRow, MAX_CELLS, newTab, type SheetBook } from './model';

export interface CsvShape {
  delimiter: string;
  newline: string;
  bom: boolean;
  encoding: 'utf-8' | 'utf-16le' | 'utf-16be' | 'euc-kr' | 'windows-1252';
  endsWithNewline: boolean;
}

function decode(bytes: Uint8Array): { text: string; encoding: CsvShape['encoding']; bom: boolean } {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(bytes), encoding: 'utf-16le', bom: true };
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(bytes), encoding: 'utf-16be', bom: true };
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8', bom };
  } catch {
    // Excel on Korean Windows saves .csv in its own encoding.
    try {
      return { text: new TextDecoder('euc-kr', { fatal: true }).decode(bytes), encoding: 'euc-kr', bom: false };
    } catch {
      return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'windows-1252', bom: false };
    }
  }
}

function guessDelimiter(text: string, tsv: boolean): string {
  if (tsv) return '\t';
  const count = new Map([[',', 0], [';', 0], ['\t', 0], ['|', 0]]);
  let quoted = false;
  let lines = 0;
  for (let i = 0; i < text.length && lines < 5; i++) {
    const ch = text[i];
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === '\n') lines++;
    else if (!quoted && count.has(ch)) count.set(ch, count.get(ch)! + 1);
  }
  const [best, n] = [...count].sort((a, b) => b[1] - a[1])[0];
  return n ? best : ',';
}

export function parseCsvText(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let i = 0;
  const end = () => {
    row.push(cell);
    cell = '';
  };
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) end();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      end();
      rows.push(row);
      row = [];
    } else cell += ch;
    i++;
  }
  if (cell !== '' || row.length) {
    end();
    rows.push(row);
  }
  return rows;
}

/** A number only when writing it back gives the same text: "007", "1e5" and "1.50" stay text. */
export function csvValue(text: string): string | number {
  if (text === '' || text.length > 17 || !/^-?(0|[1-9]\d*)(\.\d+)?$/.test(text)) return text;
  const n = Number(text);
  return String(n) === text ? n : text;
}

export function readCsv(bytes: Uint8Array, name: string, tsv = false): { book: SheetBook; shape: CsvShape } {
  const { text, encoding, bom } = decode(bytes);
  const delimiter = guessDelimiter(text, tsv);
  const rows = parseCsvText(text, delimiter);
  const tab = newTab(name.replace(/\.[^.]+$/, '').slice(0, 31) || 'Sheet1');
  let count = 0;
  rows.forEach((row, r) =>
    row.forEach((t, c) => {
      if (t === '') return;
      if (++count > MAX_CELLS) throw new Error('This file has too many cells to open.');
      tab.cells.set(cellKey(r, c), { v: csvValue(t), s: 0 });
      tab.colCount = Math.max(tab.colCount, c + 1);
    })
  );
  tab.rowCount = rows.length;
  return {
    book: { kind: 'csv', tabs: [tab], looks: [{}], date1904: false, names: [], unseen: [] },
    shape: { delimiter, newline: /\r\n/.test(text) ? '\r\n' : '\n', bom, encoding, endsWithNewline: /[\r\n]$/.test(text) || text === '' },
  };
}

export function writeCsv(cells: Map<number, { v: unknown }>, shape: CsvShape): Uint8Array {
  let rows = 0;
  let cols = 0;
  for (const [k, cell] of cells)
    if (cell.v !== null && cell.v !== undefined && cell.v !== '') {
      rows = Math.max(rows, keyRow(k) + 1);
      cols = Math.max(cols, keyCol(k) + 1);
    }
  const quote = (v: unknown) => {
    const t = v === null || v === undefined ? '' : v === true ? 'TRUE' : v === false ? 'FALSE' : String(v);
    return t.includes(shape.delimiter) || /["\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const lines: string[] = [];
  for (let r = 0; r < rows; r++) {
    const line: string[] = [];
    for (let c = 0; c < cols; c++) line.push(quote(cells.get(cellKey(r, c))?.v));
    lines.push(line.join(shape.delimiter));
  }
  const text = lines.join(shape.newline) + (shape.endsWithNewline && lines.length ? shape.newline : '');
  if (shape.encoding === 'utf-16le') {
    const out = new Uint8Array(text.length * 2 + 2);
    out.set([0xff, 0xfe]);
    for (let i = 0; i < text.length; i++) {
      out[i * 2 + 2] = text.charCodeAt(i) & 255;
      out[i * 2 + 3] = text.charCodeAt(i) >> 8;
    }
    return out;
  }
  // Other encodings become UTF-8 with a mark, which Excel and Sheets both read correctly.
  const mark = shape.bom || shape.encoding !== 'utf-8' ? '\ufeff' : '';
  return new TextEncoder().encode(mark + text);
}
