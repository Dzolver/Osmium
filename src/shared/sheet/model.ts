/** A spreadsheet file in memory: what notes show and what the editor starts from. */
import type { CellRange } from './refs';

export type CellValue = string | number | boolean | null;

export interface SheetFont {
  name?: string;
  /** Points. */
  size?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  /** #RRGGBB. Missing: the page's text color. */
  color?: string;
  super?: 'sub' | 'super';
}
export interface SheetBorder {
  style: string;
  color?: string;
}
export type BorderSide = 'left' | 'right' | 'top' | 'bottom';

export interface CellLook extends SheetFont {
  fill?: string;
  align?: 'left' | 'center' | 'right' | 'justify' | 'distributed';
  valign?: 'top' | 'middle' | 'bottom';
  wrap?: boolean;
  rotate?: number;
  indent?: number;
  /** Number format, e.g. "M/d/yyyy". */
  format?: string;
  border?: Partial<Record<BorderSide, SheetBorder>>;
}

export interface TextRun extends SheetFont {
  text: string;
}

export interface SheetCell {
  v: CellValue;
  /** Without "=". */
  f?: string;
  /** #DIV/0! and the like: `v` holds the text. */
  error?: boolean;
  /** Index into SheetBook.looks. */
  s: number;
  rich?: TextRun[];
  /** Range of an array formula. */
  ref?: string;
  /** Saved the way Google Sheets writes functions that Excel doesn't have. */
  wrapped?: boolean;
  /** A result that a wrapped formula put here from another cell. */
  spill?: boolean;
}

export interface CfRule {
  ranges: CellRange[];
  /** As in the file: cellIs, containsText, colorScale, timePeriod… */
  type: string;
  operator?: string;
  text?: string;
  period?: string;
  formulas: string[];
  look?: CellLook;
  stop?: boolean;
  rank?: { value: number; percent: boolean; bottom: boolean };
  above?: { above: boolean; equal: boolean };
  scale?: Array<{ type: string; value?: string; color: string }>;
  bar?: { min: { type: string; value?: string }; max: { type: string; value?: string }; color: string };
  /** Icons by value, lowest first, as in the file. */
  icons?: { set: string; reverse?: boolean; showValue: boolean; stops: Array<{ type: string; value?: string; above?: boolean }> };
  priority: number;
  /** Kinds Nebulore can't draw (icon sets), as written in the file: kept when saving. */
  raw?: string;
}

export interface DvRule {
  ranges: CellRange[];
  type: string;
  operator?: string;
  formula1?: string;
  formula2?: string;
  allowBlank: boolean;
  /** An arrow to choose from the list. */
  arrow: boolean;
  strict: boolean;
  error?: string;
  prompt?: string;
}

/** What a filter column lets through. */
export interface FilterColumn {
  /** Counted from the filter's first column. */
  col: number;
  values?: string[];
  blank?: boolean;
  and?: boolean;
  tests?: Array<{ op: string; value: string }>;
  /** Kinds Nebulore can't edit (top 10, colors, dates), as written in the file. */
  raw?: string;
}
export interface SheetFilter extends CellRange {
  columns?: FilterColumn[];
}

export interface SheetTab {
  name: string;
  /** Part inside the file; empty for a new sheet or a text file. */
  part: string;
  hidden: boolean;
  color?: string;
  gridlines: boolean;
  rightToLeft: boolean;
  freeze: { rows: number; cols: number };
  /** Pixels. */
  defaultWidth: number;
  defaultHeight: number;
  cols: Map<number, { w?: number; hidden?: boolean; s?: number }>;
  /** `h` in pixels when the file fixes it; else the row fits its text. */
  rows: Map<number, { h?: number; hidden?: boolean; s?: number }>;
  cells: Map<number, SheetCell>;
  merges: CellRange[];
  filter: SheetFilter | null;
  cf: CfRule[];
  dv: DvRule[];
  links: Map<number, string>;
  /** Past the last row and column with something in it. */
  rowCount: number;
  colCount: number;
}

export interface SheetBook {
  kind: 'xlsx' | 'csv';
  tabs: SheetTab[];
  looks: CellLook[];
  date1904: boolean;
  names: Array<{ name: string; ref: string; tab?: number }>;
  /** Kept in the file but not shown: "charts", "images", "pivot tables", "macros". */
  unseen: string[];
}

export const KEY = 16_384;
export const cellKey = (r: number, c: number) => r * KEY + c;
export const keyRow = (k: number) => Math.floor(k / KEY);
export const keyCol = (k: number) => k % KEY;

export function newTab(name: string, part = ''): SheetTab {
  return {
    name, part, hidden: false, gridlines: true, rightToLeft: false, freeze: { rows: 0, cols: 0 }, defaultWidth: 100, defaultHeight: 21,
    cols: new Map(), rows: new Map(), cells: new Map(), merges: [], filter: null, cf: [], dv: [], links: new Map(), rowCount: 0, colCount: 0,
  };
}

export const emptyBook = (sheet = 'Sheet1'): SheetBook => ({ kind: 'xlsx', tabs: [newTab(sheet.slice(0, 31) || 'Sheet1')], looks: [{ name: 'Arial', size: 10 }], date1904: false, names: [], unseen: [] });

/** Files that open as a sheet. */
export const SHEET_EXTENSIONS = ['xlsx', 'xlsm', 'csv', 'tsv'] as const;
const extOf = (path: string) => (/\.([a-z0-9]+)$/i.exec(path)?.[1] ?? '').toLowerCase();
export const isSheetPath = (path: string) => (SHEET_EXTENSIONS as readonly string[]).includes(extOf(path));
export const isTextSheet = (path: string) => /^(csv|tsv)$/.test(extOf(path));
/** Spreadsheets that must be saved as .xlsx first, and why. */
export function foreignSheet(path: string): string | null {
  const e = extOf(path);
  if (e === 'gsheet') return 'This is only a link to Google Sheets; the cells are not in it. In Google Sheets choose File > Download > Microsoft Excel (.xlsx) and put that file in your vault.';
  if (e === 'xls' || e === 'ods' || e === 'xlsb' || e === 'numbers') return `Nebulore can’t open .${e} files. Save it as .xlsx in the app it comes from and put that file in your vault.`;
  return null;
}

export const MAX_SHEET_BYTES = 60 * 1024 * 1024;
export const MAX_CELLS = 2_000_000;
