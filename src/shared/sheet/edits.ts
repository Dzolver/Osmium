/** Changes to a sheet that Claude can ask for, and reading a part of one as plain rows. Pure. */
import { shownText } from './grid';
import { cellKey, type CellValue, type SheetBook } from './model';
import { cellName, parseCell, parseRange, rangeName, type CellRange } from './refs';

export interface SheetEdits {
  sheet?: string;
  addSheets?: string[];
  cells?: Array<{ at: string; values: CellValue[][] }>;
  format?: Array<{
    range: string;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    color?: string;
    fill?: string | null;
    size?: number;
    align?: 'left' | 'center' | 'right';
    wrap?: boolean;
    numberFormat?: string;
  }>;
  merge?: string[];
  unmerge?: string[];
  columnWidths?: Array<{ columns: string; width: number }>;
  freeze?: { rows?: number; columns?: number };
}

export const MAX_EDIT_CELLS = 20_000;
export const MAX_READ_CELLS = 5_000;

/** Throws a message that says what is wrong with the request. */
export function checkEdits(e: SheetEdits, valuesOnly: boolean): void {
  let n = 0;
  for (const c of e.cells ?? []) {
    if (!parseCell(c.at)) throw new Error(`cells: "${c.at}" is not a cell like B2.`);
    for (const row of c.values) n += row.length;
  }
  if (n > MAX_EDIT_CELLS) throw new Error(`Up to ${MAX_EDIT_CELLS} cells can be written at once.`);
  for (const r of [...(e.merge ?? []), ...(e.unmerge ?? []), ...(e.format ?? []).map((f) => f.range), ...(e.columnWidths ?? []).map((w) => w.columns)]) if (!parseRange(r)) throw new Error(`"${r}" is not a range like A1:C3.`);
  if (!valuesOnly) return;
  if (e.format?.length || e.merge?.length || e.unmerge?.length || e.columnWidths?.length || e.addSheets?.length || e.freeze || e.cells?.some((c) => c.values.some((row) => row.some((v) => typeof v === 'string' && v.startsWith('=')))))
    throw new Error('A .csv file only holds values. Create an .xlsx file for formulas, colors, merged cells or several sheets.');
}

export function describeEdits(e: SheetEdits): string {
  const lines = [
    ...(e.addSheets?.length ? [`New sheets: ${e.addSheets.join(', ')}`] : []),
    ...(e.cells ?? []).map((c) => `${c.at}:\n${c.values.map((row) => row.map((v) => (v === null ? '(empty)' : String(v))).join(' | ')).join('\n')}`),
    ...(e.merge?.length ? [`Merge ${e.merge.join(', ')}`] : []),
    ...(e.unmerge?.length ? [`Unmerge ${e.unmerge.join(', ')}`] : []),
    ...(e.format?.length ? [`Format ${e.format.map((f) => f.range).join(', ')}`] : []),
    ...(e.columnWidths?.length ? [`Column widths of ${e.columnWidths.map((w) => w.columns).join(', ')}`] : []),
    ...(e.freeze ? ['Freeze rows or columns'] : []),
  ];
  const text = lines.join('\n');
  return text.length > 6000 ? `${text.slice(0, 6000)}\n…` : text;
}

export interface SheetPart {
  sheets: Array<{ name: string; rows: number; columns: number; hidden?: boolean }>;
  sheet: string;
  range: string;
  rows: Array<Array<CellValue>>;
  merged?: string[];
  more?: string;
}

export function readPart(book: SheetBook, sheet: string | undefined, range: string | undefined, show: 'values' | 'formulas' | 'text'): SheetPart {
  const tab = sheet ? book.tabs.find((t) => t.name.toLowerCase() === sheet.toLowerCase()) : (book.tabs.find((t) => !t.hidden) ?? book.tabs[0]);
  const names = book.tabs.map((t) => t.name).join(', ');
  if (!tab) throw new Error(`There is no sheet "${sheet}". The sheets are: ${names}.`);
  const asked = range ? parseRange(range) : null;
  if (range && !asked) throw new Error(`"${range}" is not a range like A1:C30.`);
  const g: CellRange = {
    r1: asked?.r1 ?? 0, c1: asked?.c1 ?? 0,
    r2: Math.max(asked?.r1 ?? 0, Math.min(asked?.r2 ?? Infinity, Math.max(tab.rowCount, (asked?.r1 ?? 0) + 1) - 1)),
    c2: Math.max(asked?.c1 ?? 0, Math.min(asked?.c2 ?? Infinity, Math.max(tab.colCount, (asked?.c1 ?? 0) + 1) - 1)),
  };
  const width = g.c2 - g.c1 + 1;
  const last = Math.min(g.r2, g.r1 + Math.max(1, Math.floor(MAX_READ_CELLS / width)) - 1);
  const rows: CellValue[][] = [];
  for (let r = g.r1; r <= last; r++) {
    const row: CellValue[] = [];
    for (let c = g.c1; c <= g.c2; c++) {
      const cell = tab.cells.get(cellKey(r, c));
      row.push(!cell ? null : show === 'formulas' && cell.f ? `=${cell.f}` : show === 'text' ? shownText(cell, book.looks[cell.s] ?? {}, book.date1904).text || null : cell.v);
    }
    rows.push(row);
  }
  const merged = tab.merges.filter((m) => m.r1 <= last && m.r2 >= g.r1 && m.c1 <= g.c2 && m.c2 >= g.c1).slice(0, 200).map(rangeName);
  return {
    sheets: book.tabs.map((t) => ({ name: t.name, rows: t.rowCount, columns: t.colCount, ...(t.hidden ? { hidden: true } : {}) })),
    sheet: tab.name, range: rangeName({ ...g, r2: last }), rows,
    ...(merged.length ? { merged } : {}),
    ...(last < g.r2 ? { more: `Only part of the range. Go on with ${cellName(last + 1, g.c1)}:${cellName(g.r2, g.c2)}.` } : {}),
  };
}
