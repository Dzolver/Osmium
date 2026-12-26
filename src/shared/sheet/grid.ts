/** What a sheet looks like on screen: texts, sizes, conditional colors and search. Pure. */
import { format as formatNumber, isDateFormat, parseNumber } from 'numfmt';
import { cellKey, keyCol, keyRow, type CellLook, type CfRule, type SheetBook, type SheetCell, type SheetTab } from './model';
import type { CellRange } from './refs';

/** A number without a format, as spreadsheets show it. */
export function plainNumber(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  const a = Math.abs(n);
  if (a !== 0 && (a >= 1e15 || a < 1e-9)) return n.toExponential(5).replace(/\.?0+e/, 'E').replace(/e/, 'E');
  return String(Number(n.toPrecision(11)));
}

export interface Shown {
  text: string;
  /** From the number format, e.g. red for negative amounts. */
  color?: string;
}

export function shownText(cell: SheetCell, look: CellLook, date1904 = false): Shown {
  const { v } = cell;
  if (v === null) return { text: '' };
  if (typeof v === 'boolean') return { text: v ? 'TRUE' : 'FALSE' };
  if (cell.error) return { text: String(v) };
  if (!look.format || look.format === '@') return { text: typeof v === 'number' ? plainNumber(v) : v };
  try {
    const value = typeof v === 'number' && date1904 && isDateFormat(look.format) ? v + 1462 : v;
    const text = String(formatNumber(look.format, value, { throws: true }));
    const m = typeof v === 'number' ? /^\[(red|blue|green|magenta|cyan|yellow|white|black)\]/i.exec(look.format.split(';')[v < 0 ? 1 : 0] ?? '') : null;
    return m ? { text, color: { red: '#E03131', blue: '#1C7ED6', green: '#2F9E44', magenta: '#C2255C', cyan: '#0C8599', yellow: '#E8B500', white: '#FFFFFF', black: '#000000' }[m[1].toLowerCase()] } : { text };
  } catch {
    return { text: typeof v === 'number' ? plainNumber(v) : String(v) };
  }
}

// ---- Sizes ----

export interface Axis {
  /** Where each row or column starts; one more at the end. */
  at: Float64Array;
  count: number;
}
export interface GridSizes {
  rows: Axis;
  cols: Axis;
}
/** Width of a text in a font, and the height of a wrapped text. */
export type Measure = (text: string, look: CellLook) => number;

export const FONT_PX = 4 / 3;
export const lineHeight = (look: CellLook) => Math.round((look.size ?? 10) * FONT_PX * 1.32);
export const CELL_PAD = 3;

/** Lines of a text, broken to a width when it wraps. */
export function linesOf(text: string, width: number | null, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    if (width === null || measure(para) <= width) {
      out.push(para);
      continue;
    }
    let line = '';
    for (const word of para.split(/(?<=[\s-])/)) {
      if (measure((line + word).trimEnd()) <= width) {
        line += word;
        continue;
      }
      if (line) out.push(line.trimEnd());
      line = word;
      while (measure(line.trimEnd()) > width && [...line].length > 1) {
        const chars = [...line];
        let n = 1;
        let hi = chars.length;
        while (n < hi) {
          const mid = Math.ceil((n + hi) / 2);
          if (measure(chars.slice(0, mid).join('')) <= width) n = mid;
          else hi = mid - 1;
        }
        out.push(chars.slice(0, n).join(''));
        line = chars.slice(n).join('');
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

const MEASURED = 30_000;

/** Heights of rows whose height the file leaves open, when their text needs more than one line. */
export function autoHeights(book: SheetBook, tab: SheetTab, measure: Measure): Map<number, number> {
  const out = new Map<number, number>();
  const covered = new Set<number>();
  for (const g of tab.merges) if (g.r1 !== g.r2 || g.c1 !== g.c2) covered.add(cellKey(g.r1, g.c1));
  let budget = MEASURED;
  for (const [k, cell] of tab.cells) {
    const r = keyRow(k);
    if (cell.v === null || tab.rows.get(r)?.h !== undefined || covered.has(k)) continue;
    const look = lookOf(book, tab, r, keyCol(k), cell);
    let h = lineHeight(look) + 2;
    if (typeof cell.v === 'string' && !look.rotate && (look.wrap || cell.v.includes('\n')) && budget-- > 0) {
      const w = tab.cols.get(keyCol(k))?.w ?? tab.defaultWidth;
      h = linesOf(cell.v, look.wrap ? Math.max(8, w - CELL_PAD * 2) : null, (t) => measure(t, look)).length * lineHeight(look) + 4;
    }
    h = Math.min(546, h);
    if (h > Math.max(tab.defaultHeight, out.get(r) ?? 0)) out.set(r, h);
  }
  return out;
}

export const lookOf = (book: SheetBook, tab: SheetTab, r: number, c: number, cell?: SheetCell): CellLook => {
  const s = cell ? cell.s : (tab.rows.get(r)?.s ?? tab.cols.get(c)?.s ?? 0);
  const look = book.looks[s] ?? {};
  const plain = book.looks[0];
  return look.size && look.name ? look : { ...look, size: look.size ?? plain?.size ?? 10, name: look.name ?? plain?.name };
};

export function gridSizes(tab: SheetTab, auto: Map<number, number>, min: { rows: number; cols: number }): GridSizes {
  const nr = Math.max(tab.rowCount + 20, min.rows);
  const nc = Math.max(tab.colCount + 4, min.cols);
  const rows = new Float64Array(nr + 1);
  for (let r = 0; r < nr; r++) {
    const info = tab.rows.get(r);
    rows[r + 1] = rows[r] + (info?.hidden ? 0 : (info?.h ?? auto.get(r) ?? tab.defaultHeight));
  }
  const cols = new Float64Array(nc + 1);
  for (let c = 0; c < nc; c++) {
    const info = tab.cols.get(c);
    cols[c + 1] = cols[c] + (info?.hidden ? 0 : (info?.w ?? tab.defaultWidth));
  }
  return { rows: { at: rows, count: nr }, cols: { at: cols, count: nc } };
}

/** The row or column at a position. */
export function indexAt(axis: Axis, pos: number): number {
  let lo = 0;
  let hi = axis.count - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (axis.at[mid] <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

// ---- Conditional formats ----

const DAY = 86_400_000;
/** Today as a spreadsheet date. */
export function todaySerial(now = new Date()): number {
  return Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(1899, 11, 30)) / DAY);
}

const inside = (g: CellRange, r: number, c: number) => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2;
const blend = (a: string, b: string, t: number) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('').toUpperCase()}`;

export interface CfHit {
  look: CellLook;
  /** Length of a data bar, 0 to 1. */
  bar?: { part: number; color: string };
}

/** Tests cells against the sheet's conditional formats. Formula rules are left to the editor. */
export class CfTester {
  private stats = new Map<CfRule, { numbers: number[]; counts: Map<string, number> }>();
  readonly skipped: boolean;
  constructor(private tab: SheetTab, private today = todaySerial(), private date1904 = false) {
    this.skipped = tab.cf.some((r) => r.type === 'expression' || r.type === 'iconSet');
  }

  private data(rule: CfRule) {
    let s = this.stats.get(rule);
    if (!s) {
      s = { numbers: [], counts: new Map() };
      for (const [k, cell] of this.tab.cells) {
        if (cell.v === null || !rule.ranges.some((g) => inside(g, keyRow(k), keyCol(k)))) continue;
        if (typeof cell.v === 'number') s.numbers.push(cell.v);
        const key = String(cell.v).toLowerCase();
        s.counts.set(key, (s.counts.get(key) ?? 0) + 1);
      }
      s.numbers.sort((a, b) => a - b);
      this.stats.set(rule, s);
    }
    return s;
  }

  private stop(rule: CfRule, s: { type: string; value?: string }): number {
    const { numbers: n } = this.data(rule);
    const lo = n[0] ?? 0;
    const hi = n[n.length - 1] ?? 0;
    const v = Number(s.value) || 0;
    if (s.type === 'min') return lo;
    if (s.type === 'max') return hi;
    if (s.type === 'percent') return lo + ((hi - lo) * v) / 100;
    if (s.type === 'percentile') {
      const at = ((n.length - 1) * v) / 100;
      const i = Math.floor(at);
      return (n[i] ?? 0) + ((n[i + 1] ?? n[i] ?? 0) - (n[i] ?? 0)) * (at - i);
    }
    return v;
  }

  private matches(rule: CfRule, cell: SheetCell | undefined): boolean {
    const v = cell?.v ?? null;
    const text = v === null ? '' : String(v).toLowerCase();
    const want = (rule.text ?? '').toLowerCase();
    switch (rule.type) {
      case 'containsBlanks':
        return text.trim() === '';
      case 'notContainsBlanks':
        return text.trim() !== '';
      case 'containsText':
        return want !== '' && text.includes(want);
      case 'notContainsText':
        return !text.includes(want);
      case 'beginsWith':
        return want !== '' && text.startsWith(want);
      case 'endsWith':
        return want !== '' && text.endsWith(want);
      case 'containsErrors':
        return Boolean(cell?.error);
      case 'notContainsErrors':
        return !cell?.error;
      case 'duplicateValues':
        return v !== null && (this.data(rule).counts.get(text) ?? 0) > 1;
      case 'uniqueValues':
        return v !== null && this.data(rule).counts.get(text) === 1;
      case 'cellIs': {
        const parts = rule.formulas.map((f) => /^"((?:[^"]|"")*)"$/.exec(f)?.[1].replace(/""/g, '"').toLowerCase() ?? (f.trim() !== '' && Number.isFinite(Number(f)) ? Number(f) : f.toUpperCase() === 'TRUE' ? 'true' : f.toUpperCase() === 'FALSE' ? 'false' : undefined));
        const [a, b] = parts;
        if (a === undefined || v === null) return false;
        const x = typeof a === 'number' ? (typeof v === 'number' ? v : null) : text;
        if (x === null) return rule.operator === 'notEqual';
        const cmp = (y: string | number) => (x < y ? -1 : x > y ? 1 : 0);
        switch (rule.operator) {
          case 'greaterThan':
            return cmp(a) > 0;
          case 'greaterThanOrEqual':
            return cmp(a) >= 0;
          case 'lessThan':
            return cmp(a) < 0;
          case 'lessThanOrEqual':
            return cmp(a) <= 0;
          case 'equal':
            return cmp(a) === 0;
          case 'notEqual':
            return cmp(a) !== 0;
          case 'between':
            return b !== undefined && cmp(a) >= 0 && cmp(b) <= 0;
          case 'notBetween':
            return b !== undefined && (cmp(a) < 0 || cmp(b) > 0);
        }
        return false;
      }
      case 'timePeriod': {
        if (typeof v !== 'number') return false;
        const day = Math.floor(v) + (this.date1904 ? 1462 : 0);
        const d = day - this.today;
        const week = (this.today - 1) % 7; // 0 = Sunday
        const date = (n: number) => new Date(Date.UTC(1899, 11, 30) + n * DAY);
        const months = (date(day).getUTCFullYear() - date(this.today).getUTCFullYear()) * 12 + date(day).getUTCMonth() - date(this.today).getUTCMonth();
        const from = -week;
        switch (rule.period) {
          case 'today':
            return d === 0;
          case 'yesterday':
            return d === -1;
          case 'tomorrow':
            return d === 1;
          case 'last7Days':
            return d <= 0 && d > -7;
          case 'thisWeek':
            return d >= from && d < from + 7;
          case 'lastWeek':
            return d >= from - 7 && d < from;
          case 'nextWeek':
            return d >= from + 7 && d < from + 14;
          case 'thisMonth':
            return months === 0;
          case 'lastMonth':
            return months === -1;
          case 'nextMonth':
            return months === 1;
        }
        return false;
      }
      case 'top10': {
        if (typeof v !== 'number' || !rule.rank) return false;
        const n = this.data(rule).numbers;
        const count = Math.max(1, rule.rank.percent ? Math.floor((n.length * rule.rank.value) / 100) : rule.rank.value);
        return rule.rank.bottom ? v <= n[Math.min(n.length, count) - 1] : v >= n[Math.max(0, n.length - count)];
      }
      case 'aboveAverage': {
        if (typeof v !== 'number' || !rule.above) return false;
        const n = this.data(rule).numbers;
        const avg = n.reduce((a, b) => a + b, 0) / (n.length || 1);
        return rule.above.above ? v > avg || (rule.above.equal && v === avg) : v < avg || (rule.above.equal && v === avg);
      }
    }
    return false;
  }

  at(r: number, c: number, cell: SheetCell | undefined): CfHit | null {
    let hit = null as CfHit | null;
    for (const rule of this.tab.cf) {
      if (!rule.ranges.some((g) => inside(g, r, c))) continue;
      let look: CellLook | null = null;
      if (rule.scale) {
        if (typeof cell?.v !== 'number') continue;
        const stops = rule.scale.map((s) => ({ at: this.stop(rule, s), color: s.color }));
        const v = cell.v;
        let i = 0;
        while (i < stops.length - 2 && v > stops[i + 1].at) i++;
        const [a, b] = [stops[i], stops[i + 1] ?? stops[i]];
        const t = b.at === a.at ? (v >= b.at ? 1 : 0) : Math.min(1, Math.max(0, (v - a.at) / (b.at - a.at)));
        look = { fill: blend(a.color, b.color, t) };
      } else if (rule.bar) {
        if (typeof cell?.v !== 'number') continue;
        const lo = Math.min(rule.bar.min.type === 'min' ? 0 : Infinity, this.stop(rule, rule.bar.min));
        const hi = this.stop(rule, rule.bar.max);
        hit = { look: hit?.look ?? {}, bar: { part: hi > lo ? Math.min(1, Math.max(0, (cell.v - lo) / (hi - lo))) : 0, color: rule.bar.color } };
        continue;
      } else if (this.matches(rule, cell)) look = rule.look ?? {};
      if (!look) continue;
      // The first rule wins where two set the same thing.
      hit = { ...hit, look: { ...look, ...hit?.look } };
      if (rule.stop) break;
    }
    return hit;
  }
}

// ---- Search ----

export interface SheetHit {
  tab: number;
  r: number;
  c: number;
}

/** Cells that contain the words, sheet by sheet in reading order. */
export function searchBook(book: SheetBook, query: string, limit = 2000): SheetHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const number = parseNumber(q)?.v;
  const out: SheetHit[] = [];
  book.tabs.forEach((tab, t) => {
    if (tab.hidden) return;
    const hits: number[] = [];
    for (const [k, cell] of tab.cells) {
      if (cell.v === null) continue;
      if (String(cell.v).toLowerCase().includes(q) || (typeof cell.v === 'number' && (cell.v === number || shownText(cell, book.looks[cell.s] ?? {}, book.date1904).text.toLowerCase().includes(q)))) hits.push(k);
    }
    for (const k of hits.sort((a, b) => a - b)) if (out.length < limit) out.push({ tab: t, r: keyRow(k), c: keyCol(k) });
  });
  return out;
}

/** The merged area a cell belongs to. */
export const mergeAt = (tab: SheetTab, r: number, c: number): CellRange | undefined => tab.merges.find((g) => inside(g, r, c));
