/** Between a file (SheetBook) and the spreadsheet editor (Univer's workbook data). Pure. */
import { cellKey, keyCol, keyRow, newTab, type BorderSide, type CellLook, type CfRule, type DvRule, type FilterColumn, type SheetBook, type SheetCell, type SheetFilter, type SheetFont, type SheetTab, type TextRun } from './model';
import { isGoogleOnly, parseRange, rangeName, shiftFormula, type CellRange } from './refs';

/* The parts of Univer's data that Nebulore uses. Numbers are its enums. */
type Style = Record<string, unknown>;
export interface UniverCell {
  v?: string | number | boolean | null;
  t?: number | null;
  f?: string | null;
  si?: string | null;
  s?: string | Style | null;
  p?: { body?: { dataStream?: string; textRuns?: Array<{ st: number; ed: number; ts?: Style }> } } | null;
}
interface UniverRange {
  startRow: number;
  endRow: number;
  startColumn: number;
  endColumn: number;
}
export interface UniverSheet {
  id: string;
  name: string;
  tabColor?: string;
  hidden?: number;
  freeze?: { xSplit: number; ySplit: number; startRow: number; startColumn: number };
  rowCount?: number;
  columnCount?: number;
  defaultColumnWidth?: number;
  defaultRowHeight?: number;
  mergeData?: UniverRange[];
  cellData?: Record<string, Record<string, UniverCell | null> | undefined>;
  rowData?: Record<string, { h?: number; ia?: number; ah?: number; hd?: number; s?: string | Style | null } | undefined>;
  columnData?: Record<string, { w?: number; hd?: number; s?: string | Style | null } | undefined>;
  showGridlines?: number;
  rightToLeft?: number;
}
export interface UniverBook {
  id: string;
  name: string;
  appVersion?: string;
  locale?: string;
  dateSystem?: string;
  styles?: Record<string, Style | null | undefined>;
  defaultStyle?: Style;
  sheetOrder: string[];
  sheets: Record<string, UniverSheet>;
  resources?: Array<{ name: string; data: string }>;
}

const CF = 'SHEET_CONDITIONAL_FORMATTING_PLUGIN';
const DV = 'SHEET_DATA_VALIDATION_PLUGIN';
const FILTER = 'SHEET_FILTER_PLUGIN';
const NAMES = 'SHEET_DEFINED_NAME_PLUGIN';

const BORDERS = ['none', 'thin', 'hair', 'dotted', 'dashed', 'dashDot', 'dashDotDot', 'double', 'medium', 'mediumDashed', 'mediumDashDot', 'mediumDashDotDot', 'slantDashDot', 'thick'];
const SIDE: Record<BorderSide, string> = { top: 't', right: 'r', bottom: 'b', left: 'l' };
const ALIGN = ['', 'left', 'center', 'right', 'justify', 'justify', 'distributed'] as const;
const VALIGN = ['', 'top', 'middle', 'bottom'] as const;

const toRange = (g: CellRange): UniverRange => ({ startRow: g.r1, endRow: g.r2, startColumn: g.c1, endColumn: g.c2 });
const fromRange = (g: UniverRange, rows: number, cols: number): CellRange => ({
  r1: Number.isFinite(g.startRow) ? Math.max(0, g.startRow) : 0,
  c1: Number.isFinite(g.startColumn) ? Math.max(0, g.startColumn) : 0,
  r2: Number.isFinite(g.endRow) ? g.endRow : rows - 1,
  c2: Number.isFinite(g.endColumn) ? g.endColumn : cols - 1,
});
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

function fontStyle(f: SheetFont): Style {
  return {
    ...(f.name ? { ff: f.name } : {}),
    ...(f.size ? { fs: f.size } : {}),
    ...(f.bold ? { bl: 1 } : {}),
    ...(f.italic ? { it: 1 } : {}),
    ...(f.underline ? { ul: { s: 1 } } : {}),
    ...(f.strike ? { st: { s: 1 } } : {}),
    ...(f.color ? { cl: { rgb: f.color } } : {}),
    ...(f.super ? { va: f.super === 'sub' ? 2 : 3 } : {}),
  };
}

export function toStyle(look: CellLook): Style {
  const bd: Record<string, unknown> = {};
  for (const [side, b] of Object.entries(look.border ?? {})) bd[SIDE[side as BorderSide]] = { s: Math.max(1, BORDERS.indexOf(b.style)), cl: { rgb: b.color ?? '#000000' } };
  return {
    ...fontStyle(look),
    ...(look.fill ? { bg: { rgb: look.fill } } : {}),
    ...(look.align ? { ht: look.align === 'distributed' ? 6 : ALIGN.indexOf(look.align as 'left') } : {}),
    vt: look.valign ? VALIGN.indexOf(look.valign) : 3,
    ...(look.wrap ? { tb: 3 } : {}),
    ...(look.rotate ? { tr: look.rotate === 255 ? { a: 0, v: 1 } : { a: -look.rotate } } : {}),
    ...(look.format ? { n: { pattern: look.format } } : {}),
    ...(look.indent ? { pd: { l: 2 + look.indent * 9 } } : {}),
    ...(look.border ? { bd } : {}),
  };
}

export function hexOf(color: unknown): string | undefined {
  const rgb = (color as { rgb?: unknown } | null | undefined)?.rgb;
  if (typeof rgb !== 'string') return undefined;
  const m = /^#?([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(rgb.trim());
  if (m) return `#${m[1].toUpperCase()}`;
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(rgb.trim());
  if (short) return `#${short.slice(1).map((c) => c + c).join('')}`.toUpperCase();
  const f = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(rgb);
  return f ? `#${f.slice(1, 4).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('').toUpperCase()}` : undefined;
}
const flag = (v: unknown) => v === 1 || v === true;
const drop = <T extends object>(o: T): T => {
  for (const k of Object.keys(o) as Array<keyof T>) if (o[k] === undefined) delete o[k];
  return o;
};

function fromFont(s: Style): SheetFont {
  return drop({
    name: typeof s.ff === 'string' && s.ff ? s.ff.split(',')[0].replace(/["']/g, '').trim() : undefined,
    size: typeof s.fs === 'number' ? s.fs : undefined,
    bold: flag(s.bl) || undefined,
    italic: flag(s.it) || undefined,
    underline: flag((s.ul as Style)?.s) || undefined,
    strike: flag((s.st as Style)?.s) || undefined,
    color: hexOf(s.cl),
    super: s.va === 2 ? ('sub' as const) : s.va === 3 ? ('super' as const) : undefined,
  });
}

export function fromStyle(s: Style): CellLook {
  const border: NonNullable<CellLook['border']> = {};
  for (const [side, k] of Object.entries(SIDE)) {
    const b = (s.bd as Record<string, { s?: number; cl?: unknown } | null> | undefined)?.[k];
    if (b?.s) border[side as BorderSide] = { style: BORDERS[b.s] ?? 'thin', color: hexOf(b.cl) ?? '#000000' };
  }
  const tr = s.tr as { a?: number; v?: number } | null | undefined;
  const left = (s.pd as { l?: number } | null | undefined)?.l ?? 0;
  return drop({
    ...fromFont(s),
    fill: hexOf(s.bg),
    align: (ALIGN[s.ht as number] || undefined) as CellLook['align'],
    valign: s.vt === 3 ? ('bottom' as const) : ((VALIGN[s.vt as number] || undefined) as CellLook['valign']),
    wrap: s.tb === 3 || undefined,
    rotate: tr?.v ? 255 : tr?.a ? -tr.a : undefined,
    format: (s.n as { pattern?: string } | null | undefined)?.pattern || undefined,
    indent: left > 5 ? Math.round((left - 2) / 9) || undefined : undefined,
    border: Object.keys(border).length ? border : undefined,
  });
}

// ---- Rules ----

const NUMBER_OPS = ['greaterThan', 'greaterThanOrEqual', 'lessThan', 'lessThanOrEqual', 'between', 'notBetween', 'equal', 'notEqual'];
const TEXT_TYPES = ['beginsWith', 'endsWith', 'containsText', 'notContainsText', 'containsBlanks', 'notContainsBlanks', 'containsErrors', 'notContainsErrors'];

const ICONS = ['3Arrows', '3ArrowsGray', '4Arrows', '4ArrowsGray', '5Arrows', '5ArrowsGray', '3Triangles', '3TrafficLights1', '3TrafficLights2', '3Signs', '3Symbols', '3Symbols2', '3Flags', '4RedToBlack', '4TrafficLights', '3Stars', '4Rating', '5Rating', '5Quarters', '5Boxes'];

function toCf(r: CfRule): Record<string, unknown> | null {
  if (r.icons && ICONS.includes(r.icons.set)) {
    // The file goes from the lowest value up, the editor from the highest down.
    const n = r.icons.stops.length;
    const config = r.icons.stops.map((s, i) => ({
      operator: s.above ? 'greaterThan' : 'greaterThanOrEqual', value: { type: s.type, ...(s.value !== undefined ? { value: Number.isFinite(Number(s.value)) ? Number(s.value) : s.value } : {}) },
      iconType: r.icons!.set, iconId: String(r.icons!.reverse ? i : n - 1 - i),
    }));
    return { type: 'iconSet', isShowValue: r.icons.showValue, config: config.reverse() };
  }
  const mark = (subType: string, more: object) => ({ type: 'highlightCell', subType, style: toStyleParts(r.look ?? {}), ...more });
  const num = (t: string | undefined) => (t !== undefined && t.trim() !== '' && Number.isFinite(Number(t)) ? Number(t) : null);
  if (r.type === 'cellIs' && r.operator && NUMBER_OPS.includes(r.operator)) {
    const [a, b] = r.formulas.map(num);
    if (r.operator === 'between' || r.operator === 'notBetween') {
      if (a !== null && b !== null && a !== undefined && b !== undefined) return mark('number', { operator: r.operator, value: [a, b] });
    } else if (a !== null && a !== undefined) return mark('number', { operator: r.operator, value: a });
    const text = /^"((?:[^"]|"")*)"$/.exec(r.formulas[0] ?? '');
    if (text && (r.operator === 'equal' || r.operator === 'notEqual')) return mark('text', { operator: r.operator, value: text[1].replace(/""/g, '"') });
    // Compared with another cell: the same test as a formula.
    const at = r.ranges[0];
    const op = { greaterThan: '>', greaterThanOrEqual: '>=', lessThan: '<', lessThanOrEqual: '<=', equal: '=', notEqual: '<>' }[r.operator];
    if (op && r.formulas[0]) return mark('formula', { value: `=${colLetter(at.c1)}${at.r1 + 1}${op}${r.formulas[0]}` });
    return null;
  }
  if (TEXT_TYPES.includes(r.type)) return mark('text', { operator: r.type, value: r.text ?? '' });
  if (r.type === 'timePeriod' && r.period) return mark('timePeriod', { operator: r.period });
  if (r.type === 'duplicateValues' || r.type === 'uniqueValues') return mark(r.type, {});
  if (r.type === 'top10' && r.rank) return mark('rank', { isBottom: r.rank.bottom, isPercent: r.rank.percent, value: r.rank.value });
  if (r.type === 'aboveAverage' && r.above) return mark('average', { operator: r.above.above ? (r.above.equal ? 'greaterThanOrEqual' : 'greaterThan') : r.above.equal ? 'lessThanOrEqual' : 'lessThan' });
  if (r.type === 'expression' && r.formulas[0]) return mark('formula', { value: `=${r.formulas[0]}` });
  const value = (s: { type: string; value?: string }) => ({ type: s.type === 'formula' ? 'formula' : s.type, ...(s.value !== undefined ? { value: s.type === 'formula' ? `=${s.value}` : (num(s.value) ?? s.value) } : {}) });
  if (r.scale) return { type: 'colorScale', config: r.scale.map((s, index) => ({ index, color: s.color, value: value(s) })) };
  if (r.bar) return { type: 'dataBar', isShowValue: true, config: { min: value(r.bar.min), max: value(r.bar.max), isGradient: false, positiveColor: r.bar.color, nativeColor: r.bar.color } };
  return null;
}
const colLetter = (c: number): string => (c >= 26 ? colLetter(Math.floor(c / 26) - 1) : '') + String.fromCharCode(65 + (c % 26));
/** Conditional formats only carry what they change. */
function toStyleParts(look: CellLook): Style {
  const s = toStyle(look);
  delete s.vt;
  return s;
}

function fromCf(rule: Record<string, unknown>, ranges: CellRange[], stop: boolean, priority: number): CfRule | null {
  const base = { ranges, priority, formulas: [] as string[], ...(stop ? { stop } : {}) };
  const value = (v: { type?: string; value?: unknown } | undefined) => drop({ type: v?.type ?? 'num', value: v?.value === undefined ? undefined : String(v.value).replace(/^=/, '') });
  if (rule.type === 'colorScale') return { ...base, type: 'colorScale', scale: (rule.config as Array<{ color: string; value: { type: string; value?: unknown } }>).map((s) => ({ ...value(s.value), color: hexOf({ rgb: s.color }) ?? '#FFFFFF' })) };
  if (rule.type === 'dataBar') {
    const c = rule.config as { min: { type: string }; max: { type: string }; positiveColor: string };
    return { ...base, type: 'dataBar', bar: { min: value(c.min), max: value(c.max), color: hexOf({ rgb: c.positiveColor }) ?? '#638EC6' } };
  }
  if (rule.type === 'iconSet') {
    const c = rule.config as Array<{ operator: string; value: { type: string; value?: unknown }; iconType: string; iconId: string }>;
    const n = c.length;
    const kind = c[0]?.iconType ?? '';
    const set = ICONS.includes(kind) && kind.startsWith(String(n)) ? kind : { 4: '4Arrows', 5: '5Arrows' }[n] ?? '3Arrows';
    return {
      ...base, type: 'iconSet',
      icons: drop({
        set, reverse: (n > 1 && c.every((x, i) => x.iconId === String(n - 1 - i))) || undefined, showValue: rule.isShowValue !== false,
        stops: c.map((x, i) => drop({ ...(i === n - 1 ? { type: 'percent', value: '0' } : value(x.value)), above: (i < n - 1 && x.operator === 'greaterThan') || undefined })).reverse(),
      }),
    };
  }
  if (rule.type !== 'highlightCell') return null;
  const look = fromStyle((rule.style as Style) ?? {});
  const op = rule.operator as string;
  switch (rule.subType) {
    case 'number':
      return { ...base, type: 'cellIs', operator: op, formulas: (Array.isArray(rule.value) ? rule.value : [rule.value ?? 0]).map(String), look };
    case 'text':
      return op === 'equal' || op === 'notEqual'
        ? { ...base, type: 'cellIs', operator: op, formulas: [`"${String(rule.value ?? '').replace(/"/g, '""')}"`], look }
        : { ...base, type: op, text: /Blanks|Errors/.test(op) ? undefined : String(rule.value ?? ''), look };
    case 'timePeriod':
      return { ...base, type: 'timePeriod', period: op, look };
    case 'duplicateValues':
    case 'uniqueValues':
      return { ...base, type: rule.subType, look };
    case 'rank':
      return { ...base, type: 'top10', rank: { value: Number(rule.value) || 10, percent: Boolean(rule.isPercent), bottom: Boolean(rule.isBottom) }, look };
    case 'average':
      return { ...base, type: 'aboveAverage', above: { above: op.startsWith('greater'), equal: op.endsWith('OrEqual') }, look };
    case 'formula':
      return { ...base, type: 'expression', formulas: [String(rule.value ?? '').replace(/^=/, '')], look };
  }
  return null;
}

function toDv(r: DvRule): Record<string, unknown> | null {
  if (!['list', 'whole', 'decimal', 'date', 'time', 'textLength', 'custom'].includes(r.type)) return null;
  const literal = r.type === 'list' ? /^"((?:[^"]|"")*)"$/.exec(r.formula1 ?? '') : null;
  const f = (t: string | undefined) => (t === undefined ? undefined : r.type === 'custom' || r.type === 'list' || !Number.isFinite(Number(t)) ? `=${t}` : t);
  // How Google Sheets and this editor save checkboxes.
  if (r.type === 'list' && /^"TRUE,FALSE"$/i.test(r.formula1 ?? '')) return drop({ type: 'checkbox', allowBlank: r.allowBlank, showErrorMessage: true, errorStyle: r.strict ? 1 : 2 });
  return drop({
    type: r.type, operator: r.operator, allowBlank: r.allowBlank,
    formula1: literal ? literal[1].replace(/""/g, '"') : f(r.formula1), formula2: f(r.formula2),
    showDropDown: r.arrow || undefined, showErrorMessage: true, errorStyle: r.strict ? 1 : 2, error: r.error,
    prompt: r.prompt, showInputMessage: r.prompt ? true : undefined,
    // Plain text with an arrow; Univer's other styles recolor the cells.
    renderMode: r.type === 'list' ? 1 : undefined,
  });
}

function fromDv(r: Record<string, unknown>, ranges: CellRange[]): DvRule | null {
  let type = String(r.type ?? '');
  let f1 = r.formula1 === undefined || r.formula1 === null ? undefined : String(r.formula1);
  const several = type === 'listMultiple';
  if (several) type = 'list';
  if (type === 'checkbox') {
    type = 'list';
    f1 = `${f1 || 'TRUE'},${r.formula2 || 'FALSE'}`;
  }
  if (type === 'any' || type === 'none' || !type) return null;
  const plain = (t: string | undefined) => t?.replace(/^=/, '');
  return drop({
    ranges, type, operator: r.operator as string | undefined, allowBlank: r.allowBlank !== false,
    formula1: type === 'list' && f1 !== undefined && !f1.startsWith('=') ? `"${f1.replace(/"/g, '""')}"` : plain(f1),
    formula2: type === 'list' ? undefined : plain(r.formula2 === undefined || r.formula2 === null ? undefined : String(r.formula2)),
    arrow: r.showDropDown !== false, strict: !several && (r.errorStyle === 1 || r.errorStyle === undefined), error: r.error as string | undefined, prompt: r.prompt as string | undefined,
  });
}

// ---- Filters ----

const inRange = (g: CellRange, k: number) => keyRow(k) >= g.r1 && keyRow(k) <= g.r2 && keyCol(k) >= g.c1 && keyCol(k) <= g.c2;

interface UniverFilterColumn {
  colId: number;
  filters?: { blank?: boolean; filters?: string[] };
  customFilters?: { and?: number; customFilters: Array<{ val: string | number; operator?: string }> };
  colorFilters?: unknown;
}
const toFilter = (c: FilterColumn, first: number): UniverFilterColumn => ({
  colId: c.col + first,
  ...(c.tests
    ? { customFilters: { ...(c.and ? { and: 1 } : {}), customFilters: c.tests.map((t) => ({ val: t.value !== '' && Number.isFinite(Number(t.value)) ? Number(t.value) : t.value, ...(t.op === 'equal' ? {} : { operator: t.op }) })) } }
    : { filters: { ...(c.blank ? { blank: true } : {}), filters: c.values ?? [] } }),
});
function fromFilter(c: UniverFilterColumn, first: number): FilterColumn | null {
  const col = c.colId - first;
  if (c.customFilters) return drop({ col, and: c.customFilters.and === 1 || undefined, tests: c.customFilters.customFilters.map((t) => ({ op: t.operator ?? 'equal', value: String(t.val ?? '') })) });
  if (c.filters) return drop({ col, values: (c.filters.filters ?? []).map(String), blank: c.filters.blank || undefined });
  return null;
}

// ---- Rich text ----

function toDoc(runs: TextRun[]): UniverCell['p'] {
  let at = 0;
  const textRuns = runs.map(({ text, ...font }) => {
    const st = at;
    at += text.length;
    return { st, ed: at, ts: fontStyle(font) };
  });
  const text = runs.map((r) => r.text).join('').replace(/\n/g, '\r');
  const paragraphs = [...text].flatMap((ch, i) => (ch === '\r' ? [{ startIndex: i }] : []));
  paragraphs.push({ startIndex: text.length });
  return { id: 'd', documentStyle: {}, body: { dataStream: `${text}\r\n`, textRuns, paragraphs, sectionBreaks: [{ startIndex: text.length + 1 }] } } as UniverCell['p'];
}

function fromDoc(p: NonNullable<UniverCell['p']>): { text: string; rich?: TextRun[] } {
  const stream = (p.body?.dataStream ?? '').replace(/\r\n$/, '');
  // Marks for links and other objects inside the text.
  // eslint-disable-next-line no-control-regex
  const show = (t: string) => t.replace(/\r/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f]/g, '');
  const runs: TextRun[] = [];
  let at = 0;
  for (const r of p.body?.textRuns ?? []) {
    if (r.st > at) runs.push({ text: show(stream.slice(at, r.st)) });
    const text = show(stream.slice(r.st, Math.min(r.ed, stream.length)));
    if (text) runs.push({ text, ...fromFont(r.ts ?? {}) });
    at = Math.max(at, r.ed);
  }
  if (at < stream.length) runs.push({ text: show(stream.slice(at)) });
  const text = show(stream);
  const styled = runs.length > 1 || (runs.length === 1 && Object.keys(runs[0]).length > 1);
  return styled ? { text, rich: runs } : { text };
}

// ---- Books ----

const ROOM = { rows: 200, cols: 26 };

/** What the editor opens. `heights` has the height of rows that fit their text. */
export function toUniver(book: SheetBook, name: string, heights: (tab: SheetTab) => Map<number, number>): UniverBook {
  const styles: UniverBook['styles'] = {};
  const plain = book.looks[0] ?? {};
  const base = { name: plain.name, size: plain.size ?? 10 };
  book.looks.forEach((look, i) => (styles[`x${i}`] = toStyle({ ...look, name: look.name ?? base.name, size: look.size ?? base.size })));
  const cf: Record<string, unknown[]> = {};
  const dv: Record<string, unknown[]> = {};
  const filter: Record<string, unknown> = {};
  const sheets: UniverBook['sheets'] = {};
  book.tabs.forEach((tab, i) => {
    const id = `s${i}`;
    const cellData: NonNullable<UniverSheet['cellData']> = {};
    // Results that an array formula puts into the cells next to it come from the formula again.
    const arrays = [...tab.cells].flatMap(([k, c]) => {
      const g = c.f && c.ref ? parseRange(c.ref) : null;
      return g && (g.r1 !== g.r2 || g.c1 !== g.c2) ? [{ k, g }] : [];
    });
    const fromArray = (k: number) => arrays.length > 0 && arrays.some((a) => inRange(a.g, k));
    for (const [k, c] of tab.cells) {
      const cell: UniverCell = {};
      if (c.s) cell.s = `x${c.s}`;
      if (c.v !== null && !fromArray(k)) {
        cell.v = typeof c.v === 'boolean' ? (c.v ? 1 : 0) : c.v;
        cell.t = typeof c.v === 'number' ? 2 : typeof c.v === 'boolean' ? 3 : 1;
      }
      if (c.f) cell.f = `=${c.f}`;
      if (c.rich) cell.p = toDoc(c.rich);
      (cellData[keyRow(k)] ??= {})[keyCol(k)] = cell;
    }
    const auto = heights(tab);
    const rowData: NonNullable<UniverSheet['rowData']> = {};
    for (const [r, h] of auto) rowData[r] = { h, ah: h, ia: 1 };
    for (const [r, info] of tab.rows) rowData[r] = { ...(info.h !== undefined ? { h: info.h, ia: 0 } : rowData[r]), ...(info.hidden ? { hd: 1 } : {}), ...(info.s ? { s: `x${info.s}` } : {}) };
    const columnData: NonNullable<UniverSheet['columnData']> = {};
    for (const [c, info] of tab.cols) columnData[c] = { ...(info.w !== undefined ? { w: info.w } : {}), ...(info.hidden ? { hd: 1 } : {}), ...(info.s ? { s: `x${info.s}` } : {}) };
    const { rows, cols } = tab.freeze;
    sheets[id] = {
      id, name: tab.name, tabColor: tab.color ?? '', hidden: tab.hidden ? 1 : 0,
      freeze: rows || cols ? { xSplit: cols, ySplit: rows, startRow: rows || -1, startColumn: cols || -1 } : { xSplit: 0, ySplit: 0, startRow: -1, startColumn: -1 },
      rowCount: Math.max(tab.rowCount + ROOM.rows, 1000), columnCount: Math.max(tab.colCount + 6, ROOM.cols),
      defaultColumnWidth: tab.defaultWidth, defaultRowHeight: tab.defaultHeight, mergeData: tab.merges.map(toRange), cellData, rowData, columnData,
      showGridlines: tab.gridlines ? 1 : 0, rightToLeft: tab.rightToLeft ? 1 : 0,
    };
    cf[id] = tab.cf.flatMap((r, n) => {
      const rule = toCf(r);
      return rule ? [{ cfId: `f${n}`, ranges: r.ranges.map(toRange), stopIfTrue: Boolean(r.stop), rule }] : [];
    });
    dv[id] = tab.dv.flatMap((r, n) => {
      const rule = toDv(r);
      return rule ? [{ uid: `v${n}`, ranges: r.ranges.map(toRange), ...rule }] : [];
    });
    if (tab.filter) {
      const f = tab.filter;
      // Rows a filter hides are hidden by the filter, so that it can show them again.
      const out = f.columns?.length && f.columns.every((c) => !c.raw) ? [...tab.rows].filter(([r, i]) => i.hidden && r > f.r1 && r <= f.r2).map(([r]) => r) : [];
      for (const r of out) delete rowData[r]!.hd;
      filter[id] = { ref: toRange(f), filterColumns: (f.columns ?? []).filter((c) => !c.raw).map((c) => toFilter(c, f.c1)), cachedFilteredOut: out };
    }
  });
  const names = Object.fromEntries(book.names.filter((n) => n.tab === undefined).map((n, i) => [`n${i}`, { id: `n${i}`, name: n.name, formulaOrRefString: `=${n.ref}`, localSheetId: 'AllDefaultWorkbook' }]));
  return {
    id: 'book', name, appVersion: '', locale: 'enUS', ...(book.date1904 ? { dateSystem: '1904' } : {}), styles,
    defaultStyle: toStyle({ ...plain, ...base }), sheetOrder: book.tabs.map((_t, i) => `s${i}`), sheets,
    resources: [
      { name: CF, data: JSON.stringify(cf) },
      { name: DV, data: JSON.stringify(dv) },
      { name: FILTER, data: JSON.stringify(filter) },
      { name: NAMES, data: JSON.stringify(names) },
    ],
  };
}

/** Results of array formulas, which the editor keeps apart from the cells. By sheet; keys are row and column. */
export interface Spill {
  ranges?: Record<string, Record<string, UniverRange> | undefined>;
  cells?: Record<string, Record<string, UniverCell | null> | undefined>;
}

const near = (a: number, b: number) => a === b || Math.abs(a - b) <= 1e-12 * Math.max(Math.abs(a), Math.abs(b));

/**
 * The file's new contents after editing. Whatever the editor didn't change is the same object as in
 * `book`, which is how the writer knows to leave it alone. `opened` is what toUniver returned.
 */
export function fromUniver(data: UniverBook, book: SheetBook, opened: UniverBook, spills: Record<string, Spill | undefined> = {}): SheetBook {
  const looks = [...book.looks];
  const plain = { name: book.looks[0]?.name, size: book.looks[0]?.size };
  const added = new Map<string, number>();
  const lookOf = (s: string | Style | null | undefined): number => {
    if (!s) return 0;
    if (typeof s === 'string') {
      const m = /^x(\d+)$/.exec(s);
      if (m && Number(m[1]) < book.looks.length) return Number(m[1]);
    }
    const style = typeof s === 'string' ? data.styles?.[s] : s;
    if (!style || !Object.keys(style).length) return 0;
    const look = drop({ ...plain, ...fromStyle(style) });
    const key = JSON.stringify(look);
    let i = added.get(key);
    if (i === undefined) {
      const had = book.looks.findIndex((l) => JSON.stringify({ ...plain, ...l }) === key);
      i = had >= 0 ? had : looks.push(look) - 1;
      added.set(key, i);
    }
    return i;
  };
  const resource = <T>(from: UniverBook, name: string): Record<string, T> => {
    try {
      return (JSON.parse(from.resources?.find((r) => r.name === name)?.data || '{}') as Record<string, T>) ?? {};
    } catch {
      return {};
    }
  };
  type Rule = { cfId?: string; uid?: string; ranges: UniverRange[]; stopIfTrue?: boolean; rule?: Record<string, unknown> } & Record<string, unknown>;
  const cfNow = resource<Rule[]>(data, CF);
  const cfWas = resource<Rule[]>(opened, CF);
  const dvNow = resource<Rule[]>(data, DV);
  const dvWas = resource<Rule[]>(opened, DV);
  const filters = resource<{ ref?: UniverRange; filterColumns?: UniverFilterColumn[]; cachedFilteredOut?: number[] } | null>(data, FILTER);

  const tabs = data.sheetOrder.flatMap((id): SheetTab[] => {
    const sheet = data.sheets[id];
    if (!sheet) return [];
    const m = /^s(\d+)$/.exec(id);
    const was = m ? book.tabs[Number(m[1])] : undefined;
    const tab = was ? { ...was } : newTab(sheet.name);
    tab.name = sheet.name;
    tab.hidden = Boolean(sheet.hidden);
    tab.color = sheet.tabColor ? hexOf({ rgb: sheet.tabColor }) : undefined;
    if (was && hexOf({ rgb: was.color ?? '' }) === tab.color) tab.color = was.color;
    tab.gridlines = sheet.showGridlines !== 0;
    tab.rightToLeft = sheet.rightToLeft === 1;
    const freeze = { rows: Math.max(0, sheet.freeze?.ySplit ?? 0), cols: Math.max(0, sheet.freeze?.xSplit ?? 0) };
    if (!same(freeze, tab.freeze)) tab.freeze = freeze;
    const rowCount = sheet.rowCount ?? 1000;
    const colCount = sheet.columnCount ?? 26;

    // Cells
    const cells = new Map<number, SheetCell>();
    const shared = new Map<string, { f: string; r: number; c: number }>();
    // Array formulas: where they reach, and what they put there.
    const arrays = new Map<number, CellRange>();
    for (const [r, row] of Object.entries(spills[id]?.ranges ?? {})) for (const [c, g] of Object.entries(row ?? {})) if (g && sheet.cellData?.[r]?.[c]?.f) arrays.set(cellKey(Number(r), Number(c)), fromRange(g, rowCount, colCount));
    const cellData = { ...sheet.cellData };
    const reached = new Map<number, number>();
    const isWrapped = (k: number) => {
      const f = sheet.cellData?.[keyRow(k)]?.[keyCol(k)]?.f?.replace(/^=/, '');
      const old = was?.cells.get(k);
      return Boolean(f && (isGoogleOnly(f) || (old?.wrapped && old.f === f)));
    };
    for (const [anchor, g] of arrays) {
      const failed = sheet.cellData?.[keyRow(anchor)]?.[keyCol(anchor)]?.v;
      if (typeof failed === 'string' && /^#(NAME\?|SPILL!)$/.test(failed)) continue;
      for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) {
        const got = spills[id]?.cells?.[r]?.[c];
        if (!got || cellKey(r, c) === anchor) continue;
        const own = cellData[r]?.[c];
        if (own?.f || own?.p) continue;
        cellData[r] = { ...cellData[r], [c]: { ...own, v: got.v, t: got.t } };
        reached.set(cellKey(r, c), anchor);
      }
    }
    const rowKeys = Object.keys(cellData);
    for (const r of rowKeys) for (const [c, u] of Object.entries(cellData[r] ?? {})) if (u?.f && u.si) shared.set(u.si, { f: u.f, r: Number(r), c: Number(c) });
    let changed = false;
    for (const rk of rowKeys) {
      const r = Number(rk);
      for (const [ck, u] of Object.entries(cellData[rk] ?? {})) {
        if (!u) continue;
        const c = Number(ck);
        const k = cellKey(r, c);
        const old = was?.cells.get(k);
        const cell: SheetCell = { v: null, s: lookOf(u.s) };
        let f = u.f || undefined;
        if (!f && u.si) {
          const from = shared.get(u.si);
          if (from) f = shiftFormula(from.f, r - from.r, c - from.c);
        }
        if (f) cell.f = f.replace(/^=/, '');
        if (u.p?.body && !cell.f) {
          const t = fromDoc(u.p);
          cell.v = t.text;
          if (t.rich) cell.rich = t.rich;
        } else if (u.v !== undefined && u.v !== null && u.v !== '') {
          cell.v = u.t === 3 ? u.v === 1 || u.v === true || u.v === '1' || u.v === 'TRUE' : typeof u.v === 'number' || typeof u.v === 'boolean' ? u.v : u.t === 2 && String(u.v).trim() !== '' && Number.isFinite(Number(u.v)) ? Number(u.v) : String(u.v);
          if (cell.f && typeof cell.v === 'string' && /^#(N\/A|NAME\?|REF!|VALUE!|DIV\/0!|NUM!|NULL!|SPILL!|CALC!|ERROR!|CONNECT!)$/.test(cell.v)) cell.error = true;
        }
        if (cell.v === null && !cell.f && !cell.s) continue;
        if (cell.f && isWrapped(k)) cell.wrapped = true;
        const by = reached.get(k);
        if (cell.v !== null && by !== undefined && isWrapped(by)) cell.spill = true;
        const reach = cell.f ? arrays.get(k) : undefined;
        if (reach && (reach.r1 !== reach.r2 || reach.c1 !== reach.c2)) cell.ref = rangeName(reach);
        if (old) {
          if (old.ref && old.f === cell.f) cell.ref ??= old.ref;
          // A function the editor doesn't know: the value from the file is still the right one.
          if (cell.f && cell.f === old.f && cell.error && !old.error) {
            cell.v = old.v;
            delete cell.error;
          }
          const value = typeof cell.v === 'number' && typeof old.v === 'number' ? near(cell.v, old.v) : cell.v === old.v || (cell.v === null && old.v === '') || (old.v === null && cell.v === '');
          if (value && cell.f === old.f && cell.s === old.s && cell.ref === old.ref && cell.wrapped === old.wrapped && cell.spill === old.spill && Boolean(cell.error) === Boolean(old.error) && sameRich(cell.rich, old.rich)) {
            cells.set(k, old);
            continue;
          }
        }
        cells.set(k, cell);
        changed = true;
      }
    }
    // An array formula the editor can't work out: its results from the file stay.
    if (was) for (const [k, old] of was.cells) {
      const now = old.f && old.ref ? cells.get(k) : undefined;
      const g = now && now.f === old.f && now.v === old.v && !arrays.has(k) ? parseRange(old.ref!) : null;
      if (g) for (const [n, cell] of was.cells) if (inRange(g, n) && (cells.get(n)?.v ?? null) === null) cells.set(n, cell);
    }
    if (was) for (const [k, old] of was.cells) if (!cells.has(k)) {
      if (old.v === null && !old.f && !old.s) cells.set(k, old);
      else changed = true;
    }
    tab.cells = changed || !was ? cells : was.cells;

    // Rows and columns
    const filtered = new Set(filters[id]?.cachedFilteredOut ?? []);
    const rows: SheetTab['rows'] = new Map();
    for (const [rk, info] of Object.entries(sheet.rowData ?? {})) {
      if (!info) continue;
      const r = Number(rk);
      const old = was?.rows.get(r);
      const next = drop({ h: info.ia === 0 && info.h !== undefined ? Math.round(info.h) : undefined, hidden: info.hd === 1 || filtered.has(r) || undefined, s: lookOf(info.s) || undefined });
      if (Object.keys(next).length) rows.set(r, old && same(drop({ h: old.h, hidden: old.hidden, s: old.s }), next) ? old : next);
    }
    for (const r of filtered) if (!rows.has(r)) rows.set(r, { hidden: true });
    tab.rows = rows;
    const cols: SheetTab['cols'] = new Map();
    for (const [ck, info] of Object.entries(sheet.columnData ?? {})) {
      if (!info) continue;
      const old = was?.cols.get(Number(ck));
      const next = drop({ w: info.w !== undefined ? Math.round(info.w) : undefined, hidden: info.hd === 1 || undefined, s: lookOf(info.s) || undefined });
      if (old && same(drop({ w: old.w, hidden: old.hidden, s: old.s }), next)) cols.set(Number(ck), old);
      else if (Object.keys(next).length) cols.set(Number(ck), next);
    }
    tab.cols = cols;
    const merges = (sheet.mergeData ?? []).map((g) => fromRange(g, rowCount, colCount));
    if (!same(merges, tab.merges)) tab.merges = merges;
    const ref = filters[id]?.ref;
    const filter: SheetFilter | null = ref ? fromRange(ref, rowCount, colCount) : null;
    if (filter) {
      const columns = (filters[id]?.filterColumns ?? []).flatMap((c) => fromFilter(c, filter.c1) ?? []);
      // Kinds the editor doesn't know stay while the filter does.
      if (was?.filter && was.filter.c1 === filter.c1) columns.push(...(was.filter.columns ?? []).filter((c) => c.raw && !columns.some((x) => x.col === c.col)));
      if (columns.length) filter.columns = columns.sort((a, b) => a.col - b.col);
    }
    if (!same(filter, tab.filter)) tab.filter = filter;

    // Rules: those that weren't touched stay exactly as in the file.
    const plainRule = (r: Rule) => JSON.stringify([r.ranges.map((g) => fromRange(g, rowCount, colCount)), r.stopIfTrue, sorted(r.rule ?? drop({ ...r, ranges: undefined, uid: undefined, cfId: undefined }))]);
    const keep = <T extends CfRule | DvRule>(now: Rule[] | undefined, before: Rule[] | undefined, mine: T[], key: 'cfId' | 'uid', make: (r: Rule, i: number) => T | null, hidden: (r: T) => boolean): T[] => {
      const old = new Map((before ?? []).map((r) => [r[key] as string, plainRule(r)]));
      const out = (now ?? []).flatMap((r, i) => {
        const n = /^[fv](\d+)$/.exec(String(r[key]));
        if (n && was && old.get(String(r[key])) === plainRule(r)) return [mine[Number(n[1])]];
        const next = make(r, i);
        return next ? [next] : [];
      });
      out.push(...mine.filter(hidden));
      return out.length === mine.length && out.every((r) => mine.includes(r)) ? mine : out;
    };
    const ranges = (r: Rule) => r.ranges.map((g) => fromRange(g, rowCount, colCount));
    tab.cf = keep<CfRule>(cfNow[id], cfWas[id], was?.cf ?? [], 'cfId', (r, i) => fromCf(r.rule ?? {}, ranges(r), Boolean(r.stopIfTrue), i + 1), (r) => toCf(r) === null);
    tab.dv = keep<DvRule>(dvNow[id], dvWas[id], was?.dv ?? [], 'uid', (r) => fromDv(r, ranges(r)), (r) => toDv(r) === null);
    return [tab];
  });
  const namesNow = resource<{ name: string; formulaOrRefString: string; localSheetId?: string }>(data, NAMES);
  const names = [
    ...Object.values(namesNow).map((n) => ({ name: n.name, ref: n.formulaOrRefString.replace(/^=/, '') })),
    ...book.names.filter((n) => n.tab !== undefined),
  ];
  const key = (list: SheetBook['names']) => JSON.stringify(list.map((n) => [n.name, n.ref, n.tab]).sort());
  return { ...book, looks, tabs, names: key(names) === key(book.names) ? book.names : names };
}

function sorted(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sorted);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && x !== null).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)]));
  return v;
}

/** Neighboring runs that look the same count as one. */
function sameRich(a: TextRun[] | undefined, b: TextRun[] | undefined): boolean {
  if (a === b) return true;
  const join = (runs: TextRun[] | undefined) => {
    const out: Array<[string, string]> = [];
    for (const { text, ...font } of runs ?? []) {
      const f = JSON.stringify(sorted(font));
      const last = out[out.length - 1];
      if (last?.[1] === f) last[0] += text;
      else out.push([text, f]);
    }
    return JSON.stringify(out);
  };
  return join(a) === join(b);
}
