/** Reads .xlsx files (Excel, Google Sheets, LibreOffice). Macros and outside links are never run or followed. */
import { unzipSync } from 'fflate';
import { cellKey, keyCol, keyRow, KEY, MAX_CELLS, newTab, type BorderSide, type CellLook, type CfRule, type DvRule, type FilterColumn, type SheetFilter, type SheetBook, type SheetFont, type SheetTab, type TextRun } from './model';
import { fromFileFormula, MAX_COLS, MAX_ROWS, parseCell, parseRange, rangeName, shiftFormula, type CellRange } from './refs';
import { attrsOf, child, findElement, kids, parseXml, unescapeXml, type XmlNode } from './xml';

const MAX_UNPACKED = 700 * 1024 * 1024;
export type Parts = Record<string, Uint8Array>;

/** Unpack, refusing files that would unfold into something enormous. */
export function unzipParts(bytes: Uint8Array): Parts {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('This file is protected with a password or is in the old Excel format. Save it as .xlsx without a password.');
  let total = 0;
  let count = 0;
  try {
    return unzipSync(bytes, {
      filter: (f) => {
        total += f.originalSize;
        if (++count > 20_000 || total > MAX_UNPACKED) throw new Error('too large');
        return !f.name.endsWith('/');
      },
    });
  } catch (err) {
    throw new Error(err instanceof Error && err.message === 'too large' ? 'This file is too large to open.' : 'This file is damaged or isn’t an .xlsx file.');
  }
}

const decoder = new TextDecoder();
export const partText = (parts: Parts, name: string) => (parts[name] ? decoder.decode(parts[name]) : '');

export function resolvePart(from: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const out = from.split('/').slice(0, -1);
  for (const p of target.split('/')) {
    if (p === '..') out.pop();
    else if (p !== '.') out.push(p);
  }
  return out.join('/');
}
export const relsName = (part: string) => part.replace(/([^/]+)$/, '_rels/$1.rels');

export interface Rel {
  id: string;
  type: string;
  target: string;
  external: boolean;
}
export function readRels(parts: Parts, part: string): Rel[] {
  const xml = partText(parts, relsName(part));
  if (!xml) return [];
  return kids(child(parseXml(xml), 'Relationships'), 'Relationship').map((r) => ({
    id: r.attrs.Id,
    type: (r.attrs.Type ?? '').split('/').pop()!,
    target: r.attrs.TargetMode === 'External' ? r.attrs.Target : resolvePart(part, r.attrs.Target ?? ''),
    external: r.attrs.TargetMode === 'External',
  }));
}

// ---- Colors and styles ----

const INDEXED =
  '000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'.split(
    ' '
  );

function tinted(hex: string, tint: number): string {
  if (!tint) return hex;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let l = (max + min) / 2;
  const d = max - min;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs((h % 2) - 1));
  const m = l - c / 2;
  const rgb = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
  return `#${rgb.map((v) => Math.round(Math.min(1, Math.max(0, v + m)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

export function readTheme(parts: Parts, name: string | undefined): string[] {
  const scheme = name ? child(child(child(parseXml(partText(parts, name)), 'theme'), 'themeElements'), 'clrScheme') : undefined;
  const hex = (n: string, fallback: string) => {
    const c = child(scheme, n)?.children[0];
    const v = c?.attrs.lastClr ?? c?.attrs.val ?? '';
    return `#${/^[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : fallback}`;
  };
  // Files count light before dark.
  return [
    hex('lt1', 'FFFFFF'), hex('dk1', '000000'), hex('lt2', 'EEEEEE'), hex('dk2', '444444'), hex('accent1', '4472C4'), hex('accent2', 'ED7D31'),
    hex('accent3', 'A5A5A5'), hex('accent4', 'FFC000'), hex('accent5', '5B9BD5'), hex('accent6', '70AD47'), hex('hlink', '0563C1'), hex('folHlink', '954F72'),
  ];
}

function colorOf(n: XmlNode | undefined, theme: string[]): string | undefined {
  if (!n) return undefined;
  const a = n.attrs;
  const tint = Number(a.tint) || 0;
  if (a.rgb && /^([0-9a-f]{2})?[0-9a-f]{6}$/i.test(a.rgb)) return tinted(`#${a.rgb.slice(-6).toUpperCase()}`, tint);
  if (a.theme !== undefined && theme[Number(a.theme)]) return tinted(theme[Number(a.theme)], tint);
  // 64 and 65 are "whatever the window uses".
  if (a.indexed !== undefined && INDEXED[Number(a.indexed)]) return tinted(`#${INDEXED[Number(a.indexed)]}`, tint);
  return undefined;
}

const on = (n: XmlNode | undefined) => (n && n.attrs.val !== '0' && n.attrs.val !== 'false' && n.attrs.val !== 'none' ? true : undefined);

function fontOf(n: XmlNode | undefined, theme: string[]): SheetFont {
  const f: SheetFont = {};
  if (!n) return f;
  const name = (child(n, 'name') ?? child(n, 'rFont'))?.attrs.val;
  if (name) f.name = name.slice(0, 80);
  const size = Number(child(n, 'sz')?.attrs.val);
  if (size > 0 && size < 500) f.size = size;
  if (on(child(n, 'b'))) f.bold = true;
  if (on(child(n, 'i'))) f.italic = true;
  if (on(child(n, 'u'))) f.underline = true;
  if (on(child(n, 'strike'))) f.strike = true;
  const color = child(n, 'color');
  // The theme's plain text color means "text": it follows the page instead of being fixed.
  if (color && !(color.attrs.theme === '1' && !Number(color.attrs.tint))) {
    const c = colorOf(color, theme);
    if (c) f.color = c;
  }
  const va = child(n, 'vertAlign')?.attrs.val;
  if (va === 'superscript') f.super = 'super';
  if (va === 'subscript') f.super = 'sub';
  return f;
}

function fillOf(n: XmlNode | undefined, theme: string[], dxf = false): string | undefined {
  const p = child(n, 'patternFill');
  if (p) {
    const type = p.attrs.patternType;
    if (type === 'none' || (!type && !dxf)) return undefined;
    // In conditional formats a solid fill is stored as the background color.
    return dxf ? colorOf(child(p, 'bgColor'), theme) ?? colorOf(child(p, 'fgColor'), theme) : type === 'gray125' || type === 'lightGray' ? undefined : colorOf(child(p, 'fgColor'), theme);
  }
  return colorOf(child(kids(child(n, 'gradientFill'), 'stop')[0], 'color'), theme);
}

function borderOf(n: XmlNode | undefined, theme: string[]): CellLook['border'] {
  const out: NonNullable<CellLook['border']> = {};
  for (const [name, side] of [['left', 'left'], ['start', 'left'], ['right', 'right'], ['end', 'right'], ['top', 'top'], ['bottom', 'bottom']] as Array<[string, BorderSide]>) {
    const b = child(n, name);
    if (b?.attrs.style && b.attrs.style !== 'none') out[side] = { style: b.attrs.style, color: colorOf(child(b, 'color'), theme) };
  }
  return Object.keys(out).length ? out : undefined;
}

export const BUILT_IN_FORMATS: Record<number, string> = {
  1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??', 14: 'm/d/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm',
  17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'm/d/yyyy h:mm', 37: '#,##0 ;(#,##0)', 38: '#,##0 ;[Red](#,##0)',
  39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@',
};

function alignOf(n: XmlNode | undefined, look: CellLook): void {
  const a = child(n, 'alignment')?.attrs;
  if (!a) return;
  if (a.horizontal === 'left' || a.horizontal === 'center' || a.horizontal === 'right' || a.horizontal === 'justify' || a.horizontal === 'distributed') look.align = a.horizontal;
  else if (a.horizontal === 'centerContinuous') look.align = 'center';
  if (a.vertical === 'top' || a.vertical === 'bottom') look.valign = a.vertical;
  else if (a.vertical === 'center') look.valign = 'middle';
  if (a.wrapText === '1' || a.wrapText === 'true') look.wrap = true;
  const r = Number(a.textRotation);
  if (r) look.rotate = r === 255 ? 255 : r > 90 ? 90 - r : r;
  if (Number(a.indent) > 0) look.indent = Math.min(50, Number(a.indent));
}

const clean = <T extends object>(o: T): T => {
  for (const k of Object.keys(o) as Array<keyof T>) if (o[k] === undefined) delete o[k];
  return o;
};

export function readStyles(xml: string, theme: string[]): { looks: CellLook[]; dxfs: CellLook[] } {
  const root = child(parseXml(xml), 'styleSheet');
  const formats = new Map<number, string>(Object.entries(BUILT_IN_FORMATS).map(([k, v]) => [Number(k), v]));
  for (const f of kids(child(root, 'numFmts'), 'numFmt')) formats.set(Number(f.attrs.numFmtId), f.attrs.formatCode ?? '');
  const fonts = kids(child(root, 'fonts'), 'font').map((f) => fontOf(f, theme));
  const fills = kids(child(root, 'fills'), 'fill').map((f) => fillOf(f, theme));
  const borders = kids(child(root, 'borders'), 'border').map((b) => borderOf(b, theme));
  const looks = kids(child(root, 'cellXfs'), 'xf').map((x) => {
    const look: CellLook = { ...fonts[Number(x.attrs.fontId) || 0], fill: fills[Number(x.attrs.fillId) || 0], border: borders[Number(x.attrs.borderId) || 0] };
    const f = formats.get(Number(x.attrs.numFmtId));
    if (f && f !== 'General') look.format = f;
    alignOf(x, look);
    return clean(look);
  });
  const dxfs = kids(child(root, 'dxfs'), 'dxf').map((d) => {
    const look: CellLook = { ...fontOf(child(d, 'font'), theme), fill: fillOf(child(d, 'fill'), theme, true), border: borderOf(child(d, 'border'), theme) };
    delete look.name;
    delete look.size;
    const f = child(d, 'numFmt')?.attrs.formatCode;
    if (f) look.format = f;
    return clean(look);
  });
  return { looks: looks.length ? looks : [{}], dxfs };
}

// ---- Text ----

const tidyText = (s: string) => s.replace(/\r\n?/g, '\n').replace(/_x([0-9A-F]{4})_/g, (_a, h: string) => (h === '000D' ? '' : String.fromCharCode(parseInt(h, 16))));

export function readText(si: XmlNode, theme: string[]): { text: string; rich?: TextRun[] } {
  const runs = kids(si, 'r');
  if (!runs.length) return { text: tidyText(kids(si, 't').map((t) => t.text).join('')) };
  const rich = runs.map((r) => ({ text: tidyText(kids(r, 't').map((t) => t.text).join('')), ...fontOf(child(r, 'rPr'), theme) })).filter((r) => r.text);
  return { text: rich.map((r) => r.text).join(''), rich };
}

// ---- Sheets ----

export const widthToPx = (w: number) => Math.max(0, Math.round(w * 7 + 5));
export const pxToWidth = (px: number) => Math.round(Math.max(0, (px - 5) / 7) * 100) / 100;
export const ptToPx = (pt: number) => Math.round((pt * 4) / 3);
export const pxToPt = (px: number) => Math.round(px * 0.75 * 100) / 100;

export const rangesOf = (sqref: string | undefined): CellRange[] => (sqref ?? '').split(/\s+/).map(parseRange).filter((g): g is CellRange => g !== null);

/** Google wraps functions Excel doesn't have; show the original. */
export function unwrapGoogle(f: string): { f: string; wrapped?: boolean; spill?: boolean } {
  const m = /^IFERROR\(__xludf\.DUMMYFUNCTION\("((?:[^"]|"")*)"\),[\s\S]*\)$/.exec(f);
  const inner = m?.[1].replace(/""/g, '"');
  if (!inner) return { f };
  return inner === '"COMPUTED_VALUE"' ? { f: '', spill: true } : { f: inner.replace(/^=/, ''), wrapped: true };
}

/** Google doesn't say how far a formula reaches; the cells it filled do. */
function findReach(tab: SheetTab): void {
  for (const [k, cell] of tab.cells) {
    if (!cell.wrapped || cell.ref) continue;
    const [r, c] = [keyRow(k), keyCol(k)];
    let c2 = c;
    while (tab.cells.get(cellKey(r, c2 + 1))?.spill) c2++;
    let r2 = r;
    while (tab.cells.get(cellKey(r2 + 1, c))?.spill) r2++;
    if (c2 > c || r2 > r) cell.ref = rangeName({ r1: r, c1: c, r2, c2 });
  }
}

function readCells(xml: string, tab: SheetTab, strings: Array<{ text: string; rich?: TextRun[] }>, theme: string[], budget: { left: number }): void {
  const data = findElement(xml, 'sheetData');
  if (!data) return;
  const shared = new Map<string, { f: string; r: number; c: number }>();
  const body = xml.slice(data.start, data.end);
  const re = /<(?:\w+:)?row((?:\s[^>]*?)?)(\/?)>|<(?:\w+:)?c((?:\s[^>]*?)?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g;
  let m: RegExpExecArray | null;
  let row = -1;
  let col = -1;
  while ((m = re.exec(body))) {
    if (m[1] !== undefined && m[3] === undefined) {
      const a = attrsOf(m[1]);
      row = a.r ? Number(a.r) - 1 : row + 1;
      col = -1;
      if (!(row >= 0 && row < MAX_ROWS)) throw new Error('This file is damaged.');
      const info: { h?: number; hidden?: boolean; s?: number } = {};
      if (a.ht && Number(a.ht) >= 0) info.h = ptToPx(Number(a.ht));
      if (a.hidden === '1' || a.hidden === 'true') info.hidden = true;
      if (a.s && (a.customFormat === '1' || a.customFormat === 'true')) info.s = Number(a.s);
      if (Object.keys(info).length) tab.rows.set(row, info);
      continue;
    }
    const a = attrsOf(m[3]);
    const at = a.r ? parseCell(a.r) : { r: row, c: col + 1 };
    if (!at || at.c >= MAX_COLS) continue;
    row = at.r;
    col = at.c;
    const s = Number(a.s) || 0;
    const inner = m[4] ?? '';
    const vm = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(inner);
    const raw = vm ? unescapeXml(vm[1]) : null;
    if (--budget.left < 0) throw new Error('This file has too many cells to open.');
    const cell: SheetTab['cells'] extends Map<number, infer C> ? C : never = { v: null, s };
    if (a.t === 's' && raw !== null) {
      const t = strings[Number(raw)];
      if (t) {
        cell.v = t.text;
        if (t.rich) cell.rich = t.rich;
      }
    } else if (a.t === 'inlineStr') {
      const is = child(parseXml(inner), 'is');
      if (is) {
        const t = readText(is, theme);
        cell.v = t.text;
        if (t.rich) cell.rich = t.rich;
      }
    } else if (a.t === 'str') cell.v = raw === null ? null : tidyText(raw);
    else if (a.t === 'b') cell.v = raw === '1' || raw === 'true';
    else if (a.t === 'e') {
      cell.v = raw ?? '#ERROR!';
      cell.error = true;
    } else if (a.t === 'd' && raw) cell.v = raw;
    else if (raw !== null && raw !== '') {
      const n = Number(raw);
      cell.v = Number.isFinite(n) ? n : raw;
    }
    const fm = /<(?:\w+:)?f((?:\s[^>]*?)?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?f>)/.exec(inner);
    if (fm) {
      const fa = attrsOf(fm[1]);
      const own = unwrapGoogle(fm[2] ? fromFileFormula(unescapeXml(fm[2])) : '');
      const text = own.f;
      if (own.wrapped) cell.wrapped = true;
      if (own.spill) cell.spill = true;
      if (fa.t === 'shared' && fa.si !== undefined) {
        if (text) {
          shared.set(fa.si, { f: text, ...at });
          cell.f = text;
        } else {
          const base = shared.get(fa.si);
          if (base) cell.f = shiftFormula(base.f, at.r - base.r, at.c - base.c);
        }
      } else if (text && fa.t !== 'dataTable') cell.f = text;
      if (fa.t === 'array' && fa.ref) cell.ref = fa.ref;
    }
    tab.cells.set(cellKey(at.r, at.c), cell);
    if (cell.v !== null || cell.f || s) {
      if (cell.v !== null || cell.f) {
        tab.rowCount = Math.max(tab.rowCount, at.r + 1);
        tab.colCount = Math.max(tab.colCount, at.c + 1);
      }
    }
  }
}

function readCf(xml: string, n: XmlNode, dxfs: CellLook[], theme: string[]): CfRule[] {
  const ranges = rangesOf(n.attrs.sqref);
  if (!ranges.length) return [];
  return kids(n, 'cfRule').map((r) => {
    const a = r.attrs;
    const rule: CfRule = { ranges, type: a.type ?? '', formulas: kids(r, 'formula').map((f) => fromFileFormula(f.text)), priority: Number(a.priority) || 0 };
    if (a.operator) rule.operator = a.operator;
    if (a.text !== undefined) rule.text = a.text;
    if (a.timePeriod) rule.period = a.timePeriod;
    const icons = child(r, 'iconSet');
    if (icons && !child(r, 'extLst')) {
      rule.icons = clean({
        set: icons.attrs.iconSet ?? '3TrafficLights1', reverse: icons.attrs.reverse === '1' || undefined, showValue: icons.attrs.showValue !== '0',
        stops: kids(icons, 'cfvo').map((v) => clean({ type: v.attrs.type ?? 'percent', value: v.attrs.val, above: v.attrs.gte === '0' || undefined })),
      });
    } else if (a.type === 'iconSet' || child(r, 'extLst')) rule.raw = `${/^<[^>]*>/.exec(xml.slice(n.start))![0]}${xml.slice(r.start, r.end)}</${/^<([\w:]+)/.exec(xml.slice(n.start))![1]}>`;
    if (a.dxfId !== undefined) rule.look = dxfs[Number(a.dxfId)] ?? {};
    if (a.stopIfTrue === '1') rule.stop = true;
    if (a.type === 'top10') rule.rank = { value: Number(a.rank) || 10, percent: a.percent === '1', bottom: a.bottom === '1' };
    if (a.type === 'aboveAverage') rule.above = { above: a.aboveAverage !== '0', equal: a.equalAverage === '1' };
    const scale = child(r, 'colorScale') ?? child(r, 'dataBar');
    if (scale) {
      const stops = kids(scale, 'cfvo').map((v) => ({ type: v.attrs.type ?? 'num', value: v.attrs.val }));
      const colors = kids(scale, 'color').map((c) => colorOf(c, theme) ?? '#FFFFFF');
      if (a.type === 'colorScale') rule.scale = stops.map((s, i) => ({ ...s, color: colors[i] ?? '#FFFFFF' }));
      else if (stops.length > 1) rule.bar = { min: stops[0], max: stops[1], color: colors[0] ?? '#638EC6' };
    }
    return rule;
  });
}

function readDv(n: XmlNode): DvRule | null {
  const a = n.attrs;
  const ranges = rangesOf(a.sqref ?? child(n, 'sqref')?.text);
  if (!ranges.length || !a.type || a.type === 'none') return null;
  const f = (i: 1 | 2) => {
    const e = child(n, `formula${i}`);
    return e ? fromFileFormula(child(e, 'f')?.text ?? e.text) : undefined;
  };
  return clean({
    ranges, type: a.type, operator: a.operator, formula1: f(1), formula2: f(2), allowBlank: a.allowBlank === '1' || a.allowBlank === 'true',
    // The attribute's name says the opposite of what it does.
    arrow: a.showDropDown !== '1', strict: a.showErrorMessage === '1' && (a.errorStyle ?? 'stop') === 'stop', error: a.error, prompt: a.prompt,
  });
}

function readFilter(xml: string): SheetFilter | null {
  const at = findElement(xml, 'autoFilter');
  const node = at && child(parseXml(xml.slice(at.start, at.end)), 'autoFilter');
  const ref = parseRange(node?.attrs.ref ?? '');
  if (!at || !ref) return null;
  let from = at.start;
  const columns = kids(node ?? undefined, 'filterColumn').map((c): FilterColumn => {
    const e = findElement(xml, 'filterColumn', from)!;
    from = e.end;
    const col = Number(c.attrs.colId) || 0;
    const list = child(c, 'filters');
    const custom = child(c, 'customFilters');
    if (list && !kids(list, 'dateGroupItem').length) return clean({ col, values: kids(list, 'filter').map((f) => f.attrs.val ?? ''), blank: list.attrs.blank === '1' || undefined });
    if (custom) return clean({ col, and: custom.attrs.and === '1' || undefined, tests: kids(custom, 'customFilter').map((f) => ({ op: f.attrs.operator ?? 'equal', value: f.attrs.val ?? '' })) });
    return { col, raw: xml.slice(e.start, e.end) };
  });
  return columns.length ? { ...ref, columns } : ref;
}

function readSheet(parts: Parts, tab: SheetTab, strings: Array<{ text: string; rich?: TextRun[] }>, dxfs: CellLook[], theme: string[], unseen: Set<string>, budget: { left: number }): void {
  const xml = partText(parts, tab.part);
  if (!xml) return;
  const node = (name: string) => {
    const e = findElement(xml, name);
    return e ? parseXml(xml.slice(e.start, e.end)).children[0] : undefined;
  };
  const view = kids(node('sheetViews'), 'sheetView')[0];
  if (view) {
    tab.gridlines = view.attrs.showGridLines !== '0';
    tab.rightToLeft = view.attrs.rightToLeft === '1';
    const pane = child(view, 'pane');
    if (pane && /frozen/i.test(pane.attrs.state ?? '')) tab.freeze = { rows: Math.min(200, Number(pane.attrs.ySplit) || 0), cols: Math.min(100, Number(pane.attrs.xSplit) || 0) };
  }
  tab.color = colorOf(child(node('sheetPr'), 'tabColor'), theme);
  const fmt = node('sheetFormatPr');
  const w = Number(fmt?.attrs.defaultColWidth ?? 0) || (Number(fmt?.attrs.baseColWidth) || 8) + 0.71;
  tab.defaultWidth = widthToPx(w);
  tab.defaultHeight = Math.max(12, ptToPx(Number(fmt?.attrs.defaultRowHeight) || 15));
  for (const c of kids(node('cols'), 'col')) {
    const min = Number(c.attrs.min) - 1;
    const max = Math.min(MAX_COLS, Number(c.attrs.max));
    const info = clean({
      w: c.attrs.width !== undefined ? widthToPx(Number(c.attrs.width)) : undefined,
      hidden: c.attrs.hidden === '1' || c.attrs.hidden === 'true' || undefined,
      s: Number(c.attrs.style) || undefined,
    });
    // "All the other columns" is written as one long range: don't make 16,000 entries of it.
    for (let i = min; i >= 0 && i < Math.min(max, min + 1000); i++) tab.cols.set(i, info);
  }
  readCells(xml, tab, strings, theme, budget);
  findReach(tab);
  const after = findElement(xml, 'sheetData')?.end ?? 0;
  const tailXml = xml.slice(after);
  const tail = parseXml(tailXml);
  for (const g of kids(child(tail, 'mergeCells'), 'mergeCell')) {
    const r = parseRange(g.attrs.ref ?? '');
    if (r && (r.r1 !== r.r2 || r.c1 !== r.c2)) tab.merges.push(r);
  }
  for (const r of tab.merges) {
    tab.rowCount = Math.max(tab.rowCount, r.r2 + 1);
    tab.colCount = Math.max(tab.colCount, r.c2 + 1);
  }
  tab.filter = readFilter(tailXml);
  tab.cf = kids(tail, 'conditionalFormatting').flatMap((c) => readCf(tailXml, c, dxfs, theme)).sort((a, b) => a.priority - b.priority);
  tab.dv = kids(child(tail, 'dataValidations'), 'dataValidation').map(readDv).filter((d): d is DvRule => d !== null);
  const rels = readRels(parts, tab.part);
  for (const h of kids(child(tail, 'hyperlinks'), 'hyperlink')) {
    const g = parseRange(h.attrs.ref ?? '');
    const url = rels.find((r) => r.id === h.attrs['r:id'])?.target ?? (h.attrs.location ? `#${h.attrs.location}` : '');
    if (g && url) tab.links.set(cellKey(g.r1, g.c1), url);
  }
  for (const r of rels) {
    if (r.type === 'pivotTable') unseen.add('pivot tables');
    if (r.type === 'comments' || r.type === 'threadedComment') unseen.add('comments');
    if (r.type === 'drawing') {
      const inside = readRels(parts, r.target);
      if (inside.some((d) => d.type === 'chart' || d.type === 'chartEx')) unseen.add('charts');
      if (inside.some((d) => d.type === 'image')) unseen.add('images');
    }
  }
}

export function workbookPart(parts: Parts): string {
  const rel = readRels(parts, '').find((r) => r.type === 'officeDocument');
  return rel?.target && parts[rel.target] ? rel.target : 'xl/workbook.xml';
}

export function readXlsx(bytes: Uint8Array): { book: SheetBook; parts: Parts } {
  const parts = unzipParts(bytes);
  const wbPart = workbookPart(parts);
  const wb = child(parseXml(partText(parts, wbPart)), 'workbook');
  if (!wb) throw new Error('This file is damaged or isn’t an .xlsx file.');
  const rels = readRels(parts, wbPart);
  const byType = (t: string) => rels.find((r) => r.type === t)?.target;
  const theme = readTheme(parts, byType('theme'));
  const { looks, dxfs } = readStyles(partText(parts, byType('styles') ?? 'xl/styles.xml'), theme);
  const sst = child(parseXml(partText(parts, byType('sharedStrings') ?? 'xl/sharedStrings.xml')), 'sst');
  const strings = kids(sst, 'si').map((si) => readText(si, theme));
  const unseen = new Set<string>();
  if (parts['xl/vbaProject.bin']) unseen.add('macros');
  const budget = { left: MAX_CELLS };
  const tabs: SheetTab[] = [];
  for (const s of kids(child(wb, 'sheets'), 'sheet')) {
    const rel = rels.find((r) => r.id === (s.attrs['r:id'] ?? s.attrs.id));
    if (!rel) continue;
    const tab = newTab((s.attrs.name ?? '').slice(0, 100) || 'Sheet', rel.target);
    tab.hidden = s.attrs.state === 'hidden' || s.attrs.state === 'veryHidden';
    if (rel.type === 'worksheet') readSheet(parts, tab, strings, dxfs, theme, unseen, budget);
    else {
      unseen.add('charts');
      tab.hidden = true;
    }
    tabs.push(tab);
  }
  if (!tabs.length) throw new Error('This file has no sheets.');
  const names = kids(child(wb, 'definedNames'), 'definedName')
    .filter((n) => n.attrs.name && !n.attrs.name.startsWith('_xlnm.'))
    .map((n) => clean({ name: n.attrs.name, ref: n.text, tab: n.attrs.localSheetId !== undefined ? Number(n.attrs.localSheetId) : undefined }));
  const pr = child(wb, 'workbookPr');
  return { book: { kind: 'xlsx', tabs, looks, date1904: pr?.attrs.date1904 === '1' || pr?.attrs.date1904 === 'true', names, unseen: [...unseen].sort() }, parts };
}
export { KEY };
