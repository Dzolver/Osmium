/**
 * Saves changes to an .xlsx file by editing the file itself: sheets, cells and settings that weren't
 * touched keep their exact bytes, so charts, images, pivot tables and anything else Nebulore doesn't
 * know stay as they were.
 */
import { zipSync, type Zippable } from 'fflate';
import { BUILT_IN_FORMATS, partText, pxToPt, pxToWidth, readRels, readXlsx, relsName, workbookPart, type Parts } from './xlsxRead';
import { cellKey, keyCol, keyRow, type BorderSide, type CellLook, type CfRule, type DvRule, type SheetBook, type SheetCell, type SheetFont, type SheetTab, type SheetFilter } from './model';
import { cellName, isGoogleOnly, parseRange, rangeName, toFileFormula, type CellRange } from './refs';
import { attrsOf, child, escapeXml, findElement, kids, parseXml } from './xml';

const encoder = new TextEncoder();
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const attr = (name: string, v: string | number | undefined | null | false) => (v === undefined || v === null || v === false ? '' : ` ${name}="${escapeXml(String(v))}"`);

// ---- Parts of the sheet's XML ----

/** The order the format asks for. */
const ORDER = [
  'sheetPr', 'dimension', 'sheetViews', 'sheetFormatPr', 'cols', 'sheetData', 'sheetCalcPr', 'sheetProtection', 'protectedRanges', 'scenarios', 'autoFilter', 'sortState',
  'dataConsolidate', 'customSheetViews', 'mergeCells', 'phoneticPr', 'conditionalFormatting', 'dataValidations', 'hyperlinks', 'printOptions', 'pageMargins', 'pageSetup',
  'headerFooter', 'rowBreaks', 'colBreaks', 'customProperties', 'cellWatches', 'ignoredErrors', 'smartTags', 'drawing', 'legacyDrawing', 'legacyDrawingHF', 'picture',
  'oleObjects', 'controls', 'webPublishItems', 'tableParts', 'extLst',
];

/** Replace every element of this name with `next`, or put it where it belongs. */
export function setElement(xml: string, name: string, next: string): string {
  const dataEnd = name === 'sheetData' || ORDER.indexOf(name) < ORDER.indexOf('sheetData') ? 0 : findElement(xml, 'sheetData')?.end ?? 0;
  let at = -1;
  for (let e = findElement(xml, name, dataEnd); e; e = findElement(xml, name, at)) {
    xml = xml.slice(0, e.start) + xml.slice(e.end);
    if (at < 0) at = e.start;
    else at = Math.min(at, e.start);
  }
  if (!next) return xml;
  if (at < 0) {
    for (const later of ORDER.slice(ORDER.indexOf(name) + 1)) {
      const e = findElement(xml, later, dataEnd);
      if (e && (at < 0 || e.start < at)) at = e.start;
    }
    if (at < 0) at = xml.lastIndexOf('</');
  }
  return xml.slice(0, at) + next + xml.slice(at);
}

const argb = (hex: string) => `FF${hex.replace('#', '').toUpperCase()}`;
const colorXml = (hex: string | undefined, tag = 'color') => (hex ? `<${tag} rgb="${argb(hex)}"/>` : '');

function fontXml(f: SheetFont, tag: 'font' | 'rPr'): string {
  return (
    `<${tag}>` +
    (tag === 'rPr' && f.name ? `<rFont${attr('val', f.name)}/>` : '') +
    (f.bold ? '<b/>' : '') +
    (f.italic ? '<i/>' : '') +
    (f.strike ? '<strike/>' : '') +
    (f.underline ? '<u/>' : '') +
    (f.super ? `<vertAlign val="${f.super === 'sub' ? 'subscript' : 'superscript'}"/>` : '') +
    (f.size ? `<sz val="${f.size}"/>` : '') +
    colorXml(f.color) +
    (tag === 'font' && f.name ? `<name${attr('val', f.name)}/>` : '') +
    `</${tag}>`
  );
}

const textXml = (t: string) => `<t${/^\s|\s$|[\n\t]|\s\s/.test(t) ? ' xml:space="preserve"' : ''}>${escapeXml(t)}</t>`;

const literal = (v: SheetCell['v']) => (typeof v === 'number' ? String(v) : typeof v === 'boolean' ? String(v).toUpperCase() : `"${String(v ?? '').replace(/"/g, '""')}"`);
/** Functions only Google Sheets has are wrapped the way Google itself saves them. */
function formulaXml(cell: SheetCell): string {
  const f = cell.f!;
  if (cell.wrapped || isGoogleOnly(f)) return `<f>${escapeXml(`IFERROR(__xludf.DUMMYFUNCTION("${f.replace(/"/g, '""')}"),${literal(cell.v)})`)}</f>`;
  return cell.ref ? `<f t="array"${attr('ref', cell.ref)}>${escapeXml(toFileFormula(f))}</f>` : `<f>${escapeXml(toFileFormula(f))}</f>`;
}

function cellXml(r: number, c: number, cell: SheetCell): string {
  const head = `<c r="${cellName(r, c)}"${cell.s ? ` s="${cell.s}"` : ''}`;
  const { v } = cell;
  if (cell.f || (cell.spill && v !== null)) {
    const f = cell.f ? formulaXml(cell) : `<f>${escapeXml(`IFERROR(__xludf.DUMMYFUNCTION("""COMPUTED_VALUE"""),${literal(v)})`)}</f>`;
    if (v === null || v === '') return `${head} t="str">${f}<v></v></c>`;
    if (cell.error) return `${head} t="e">${f}<v>${escapeXml(String(v))}</v></c>`;
    if (typeof v === 'number') return `${head}>${f}<v>${v}</v></c>`;
    if (typeof v === 'boolean') return `${head} t="b">${f}<v>${v ? 1 : 0}</v></c>`;
    return `${head} t="str">${f}<v>${escapeXml(v)}</v></c>`;
  }
  if (v === null || v === '') return cell.s ? `${head}/>` : '';
  if (cell.error) return `${head} t="e"><v>${escapeXml(String(v))}</v></c>`;
  if (typeof v === 'number') return `${head}><v>${v}</v></c>`;
  if (typeof v === 'boolean') return `${head} t="b"><v>${v ? 1 : 0}</v></c>`;
  const runs = cell.rich?.map(({ text, ...font }) => `<r>${Object.keys(font).length ? fontXml(font, 'rPr') : ''}${textXml(text)}</r>`).join('');
  return `${head} t="inlineStr"><is>${runs || textXml(v)}</is></c>`;
}

/** The rows of the sheet; rows and cells that are the same keep their original text. */
function sheetDataXml(xml: string, before: SheetTab | null, after: SheetTab, prefix: string): string {
  const data = findElement(xml, 'sheetData');
  const oldRows = new Map<number, { open: string; cells: Map<number, string> }>();
  if (data && before) {
    const body = xml.slice(data.start, data.end);
    const re = /<(?:\w+:)?row((?:\s[^>]*?)?)\/?>|<(?:\w+:)?c((?:\s[^>]*?)?)(?:\/>|>[\s\S]*?<\/(?:\w+:)?c>)/g;
    let m: RegExpExecArray | null;
    let row = -1;
    let col = -1;
    while ((m = re.exec(body))) {
      if (m[1] !== undefined && m[2] === undefined) {
        const r = /\sr="(\d+)"/.exec(m[1]);
        row = r ? Number(r[1]) - 1 : row + 1;
        col = -1;
        oldRows.set(row, { open: m[1], cells: new Map() });
        continue;
      }
      const ref = /\sr="([A-Z]+)(\d+)"/.exec(m[2]);
      col = ref ? [...ref[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : col + 1;
      // A shared formula's first cell carries the text for the others: those are written out in full.
      const usable = ref !== null && !/<(?:\w+:)?f[^>]*\st="shared"/.test(m[0]);
      if (usable) oldRows.get(row)?.cells.set(col, m[0]);
    }
  }
  const rows = new Map<number, number[]>();
  for (const k of after.cells.keys()) {
    const list = rows.get(keyRow(k));
    if (list) list.push(keyCol(k));
    else rows.set(keyRow(k), [keyCol(k)]);
  }
  for (const r of after.rows.keys()) if (!rows.has(r)) rows.set(r, []);
  const out: string[] = [];
  const tag = (s: string) => withPrefix(s, prefix);
  for (const r of [...rows.keys()].sort((a, b) => a - b)) {
    const old = oldRows.get(r);
    const info = after.rows.get(r);
    let open: string;
    if (old && same(before?.rows.get(r), info)) open = tag(`<row${old.open.replace(/\sspans="[^"]*"/, '')}>`);
    else {
      const keep = old ? attrsOf(old.open) : {};
      open = tag(
        `<row r="${r + 1}"${info?.s ? ` s="${info.s}" customFormat="1"` : ''}${info?.h !== undefined ? ` ht="${pxToPt(info.h)}" customHeight="1"` : ''}${info?.hidden ? ' hidden="1"' : ''}` +
          `${attr('outlineLevel', keep.outlineLevel)}${attr('collapsed', keep.collapsed)}>`
      );
    }
    const cells = rows.get(r)!
      .sort((a, b) => a - b)
      .map((c) => {
        const k = cellKey(r, c);
        const cell = after.cells.get(k)!;
        const raw = old?.cells.get(c);
        return raw && same(before!.cells.get(k), cell) ? raw : tag(cellXml(r, c, cell));
      })
      .join('');
    if (cells || info || old) out.push(open.replace(/\/>$/, '>'), cells, tag('</row>'));
  }
  return tag('<sheetData>') + out.join('') + tag('</sheetData>');
}

/** Some programs write every tag with a prefix (<x:row>): do the same in their files. */
const withPrefix = (xml: string, prefix: string) => (prefix ? xml.replace(/<(\/?)(?=[A-Za-z])/g, `<$1${prefix}`) : xml);

function colsXml(cols: SheetTab['cols']): string {
  const list = [...cols].sort((a, b) => a[0] - b[0]);
  const out: string[] = [];
  for (let i = 0; i < list.length; i++) {
    const [from, info] = list[i];
    let to = from;
    while (list[i + 1]?.[0] === to + 1 && same(list[i + 1][1], info)) {
      i++;
      to++;
    }
    out.push(`<col min="${from + 1}" max="${to + 1}" width="${info.w !== undefined ? pxToWidth(info.w) : 9.14}"${info.w !== undefined ? ' customWidth="1"' : ''}${info.s ? ` style="${info.s}"` : ''}${info.hidden ? ' hidden="1"' : ''}/>`);
  }
  return out.length ? `<cols>${out.join('')}</cols>` : '';
}

function viewsXml(xml: string, tab: SheetTab): string {
  const e = findElement(xml, 'sheetViews');
  const old = e ? kids(parseXml(xml.slice(e.start, e.end)).children[0], 'sheetView')[0]?.attrs ?? {} : {};
  const { rows, cols } = tab.freeze;
  const pane = rows || cols
    ? `<pane${cols ? ` xSplit="${cols}"` : ''}${rows ? ` ySplit="${rows}"` : ''} topLeftCell="${cellName(rows, cols)}" activePane="${rows && cols ? 'bottomRight' : rows ? 'bottomLeft' : 'topRight'}" state="frozen"/>`
    : '';
  const keep = Object.entries(old).filter(([k]) => !['showGridLines', 'rightToLeft', 'topLeftCell', 'workbookViewId'].includes(k));
  return `<sheetViews><sheetView${tab.gridlines ? '' : ' showGridLines="0"'}${tab.rightToLeft ? ' rightToLeft="1"' : ''}${keep.map(([k, v]) => attr(k, v)).join('')} workbookViewId="${escapeXml(old.workbookViewId ?? '0')}">${pane}</sheetView></sheetViews>`;
}

function filterXml(f: SheetFilter): string {
  const columns = (f.columns ?? []).map((c) => {
    if (c.raw) return c.raw.replace(/<(\/?)\w+:/g, '<$1');
    const inner = c.tests
      ? `<customFilters${c.and ? ' and="1"' : ''}>${c.tests.map((t) => `<customFilter${t.op === 'equal' ? '' : attr('operator', t.op)}${attr('val', t.value)}/>`).join('')}</customFilters>`
      : `<filters${c.blank ? ' blank="1"' : ''}>${(c.values ?? []).map((v) => `<filter${attr('val', v)}/>`).join('')}</filters>`;
    return `<filterColumn colId="${c.col}">${inner}</filterColumn>`;
  });
  return `<autoFilter ref="${rangeName(f)}">${columns.join('')}</autoFilter>`;
}

const sqref = (ranges: CellRange[]) => ranges.map(rangeName).join(' ');

function cfXml(rules: CfRule[], dxf: (look: CellLook) => number): string {
  return rules
    .map((r, i) => {
      if (r.raw && r.type === 'iconSet') return r.raw.replace(/\spriority="\d+"/, ` priority="${i + 1}"`);
      const first = r.ranges[0];
      const at = cellName(first.r1, first.c1);
      const text = r.text?.replace(/"/g, '""') ?? '';
      const test: Record<string, string> = {
        containsText: `NOT(ISERROR(SEARCH("${text}",${at})))`, notContainsText: `ISERROR(SEARCH("${text}",${at}))`,
        beginsWith: `LEFT(${at},LEN("${text}"))="${text}"`, endsWith: `RIGHT(${at},LEN("${text}"))="${text}"`,
        containsBlanks: `LEN(TRIM(${at}))=0`, notContainsBlanks: `LEN(TRIM(${at}))>0`, containsErrors: `ISERROR(${at})`, notContainsErrors: `NOT(ISERROR(${at}))`,
      };
      const formulas = test[r.type] ? [test[r.type]] : r.formulas;
      const cfvo = (s: { type: string; value?: string }) => `<cfvo type="${escapeXml(s.type)}"${attr('val', s.value)}/>`;
      const body =
        formulas.map((f) => `<formula>${escapeXml(toFileFormula(f))}</formula>`).join('') +
        (r.scale ? `<colorScale>${r.scale.map(cfvo).join('')}${r.scale.map((s) => colorXml(s.color)).join('')}</colorScale>` : '') +
        (r.icons ? `<iconSet${attr('iconSet', r.icons.set)}${r.icons.showValue ? '' : ' showValue="0"'}${r.icons.reverse ? ' reverse="1"' : ''}>${r.icons.stops.map((s) => cfvo(s).replace('/>', s.above ? ' gte="0"/>' : '/>')).join('')}</iconSet>` : '') +
        (r.bar ? `<dataBar>${cfvo(r.bar.min)}${cfvo(r.bar.max)}${colorXml(r.bar.color)}</dataBar>` : '');
      const operator = r.operator ?? ({ containsText: 'containsText', notContainsText: 'notContains', beginsWith: 'beginsWith', endsWith: 'endsWith' } as Record<string, string>)[r.type];
      return (
        `<conditionalFormatting sqref="${sqref(r.ranges)}"><cfRule type="${escapeXml(r.type)}"${r.look ? ` dxfId="${dxf(r.look)}"` : ''} priority="${i + 1}"${r.stop ? ' stopIfTrue="1"' : ''}` +
        `${attr('operator', operator)}${attr('text', r.text)}${attr('timePeriod', r.period)}` +
        (r.rank ? `${r.rank.percent ? ' percent="1"' : ''}${r.rank.bottom ? ' bottom="1"' : ''} rank="${r.rank.value}"` : '') +
        (r.above ? `${r.above.above ? '' : ' aboveAverage="0"'}${r.above.equal ? ' equalAverage="1"' : ''}` : '') +
        (body ? `>${body}</cfRule>` : '/>') +
        '</conditionalFormatting>'
      );
    })
    .join('');
}

function dvXml(rules: DvRule[]): string {
  if (!rules.length) return '';
  return `<dataValidations count="${rules.length}">${rules
    .map(
      (r) =>
        `<dataValidation type="${escapeXml(r.type)}"${attr('operator', r.operator)}${r.allowBlank ? ' allowBlank="1"' : ''}${r.arrow ? '' : ' showDropDown="1"'}` +
        `${r.strict ? ' showErrorMessage="1"' : ' errorStyle="warning" showErrorMessage="1"'}${r.prompt ? ' showInputMessage="1"' : ''}${attr('error', r.error)}${attr('prompt', r.prompt)} sqref="${sqref(r.ranges)}">` +
        `${r.formula1 !== undefined ? `<formula1>${escapeXml(toFileFormula(r.formula1))}</formula1>` : ''}${r.formula2 !== undefined ? `<formula2>${escapeXml(toFileFormula(r.formula2))}</formula2>` : ''}</dataValidation>`
    )
    .join('')}</dataValidations>`;
}

// ---- Styles ----

/** Adds looks to styles.xml; what is there keeps its number. */
class StyleSheet {
  private added: Record<'numFmts' | 'fonts' | 'fills' | 'borders' | 'cellXfs' | 'dxfs', string[]> = { numFmts: [], fonts: [], fills: [], borders: [], cellXfs: [], dxfs: [] };
  private counts: Record<string, number> = {};
  private formats = new Map<string, number>();
  private known = new Map<string, number>();
  private nextFormat = 164;
  readonly prefix: string;

  constructor(private xml: string) {
    const root = child(parseXml(xml), 'styleSheet');
    this.prefix = /<(\w+:)?styleSheet/.exec(xml)?.[1] ?? '';
    for (const [list, item] of [['numFmts', 'numFmt'], ['fonts', 'font'], ['fills', 'fill'], ['borders', 'border'], ['cellXfs', 'xf'], ['dxfs', 'dxf']]) this.counts[list] = kids(child(root, list), item).length;
    for (const [id, code] of Object.entries(BUILT_IN_FORMATS)) this.formats.set(code, Number(id));
    for (const f of kids(child(root, 'numFmts'), 'numFmt')) {
      this.formats.set(f.attrs.formatCode, Number(f.attrs.numFmtId));
      this.nextFormat = Math.max(this.nextFormat, Number(f.attrs.numFmtId) + 1);
    }
  }

  private put(list: keyof StyleSheet['added'], xml: string): number {
    const key = `${list}:${xml}`;
    const had = this.known.get(key);
    if (had !== undefined) return had;
    this.added[list].push(xml);
    const i = this.counts[list] + this.added[list].length - 1;
    this.known.set(key, i);
    return i;
  }
  private format(code: string | undefined): number {
    if (!code || code === 'General') return 0;
    const had = this.formats.get(code);
    if (had !== undefined) return had;
    const id = this.nextFormat++;
    this.formats.set(code, id);
    this.added.numFmts.push(`<numFmt numFmtId="${id}"${attr('formatCode', code)}/>`);
    return id;
  }
  private border(b: CellLook['border']): string {
    const s = (side: BorderSide) => (b?.[side] ? `<${side} style="${escapeXml(b[side]!.style)}">${colorXml(b[side]!.color ?? '#000000')}</${side}>` : `<${side}/>`);
    return `<border>${s('left')}${s('right')}${s('top')}${s('bottom')}<diagonal/></border>`;
  }

  /** The number of a cell style for this look. */
  xf(look: CellLook): number {
    const font = this.put('fonts', fontXml(look, 'font'));
    const fill = look.fill ? this.put('fills', `<fill><patternFill patternType="solid">${colorXml(look.fill, 'fgColor')}<bgColor indexed="64"/></patternFill></fill>`) : 0;
    const border = look.border ? this.put('borders', this.border(look.border)) : 0;
    const fmt = this.format(look.format);
    const rotate = look.rotate === undefined ? undefined : look.rotate < 0 ? 90 - look.rotate : look.rotate;
    const align = `${attr('horizontal', look.align)}${attr('vertical', look.valign === 'middle' ? 'center' : look.valign)}${look.wrap ? ' wrapText="1"' : ''}${attr('textRotation', rotate)}${attr('indent', look.indent)}`;
    return this.put(
      'cellXfs',
      `<xf numFmtId="${fmt}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyFont="1"${fmt ? ' applyNumberFormat="1"' : ''}${fill ? ' applyFill="1"' : ''}${look.border ? ' applyBorder="1"' : ''}${align ? ` applyAlignment="1"><alignment${align}/></xf>` : '/>'}`
    );
  }
  dxf(look: CellLook): number {
    const font: SheetFont = { bold: look.bold, italic: look.italic, underline: look.underline, strike: look.strike, color: look.color };
    return this.put(
      'dxfs',
      `<dxf>${Object.values(font).some(Boolean) ? fontXml(font, 'font') : ''}${look.fill ? `<fill><patternFill patternType="solid">${colorXml(look.fill, 'fgColor')}${colorXml(look.fill, 'bgColor')}</patternFill></fill>` : ''}${look.border ? this.border(look.border) : ''}</dxf>`
    );
  }

  build(): string {
    let xml = this.xml;
    const order = ['numFmts', 'fonts', 'fills', 'borders', 'cellStyleXfs', 'cellXfs', 'cellStyles', 'dxfs', 'tableStyles', 'colors', 'extLst'];
    for (const [list, items] of Object.entries(this.added)) {
      if (!items.length) continue;
      const count = (this.counts[list] ?? 0) + items.length;
      const body = withPrefix(items.join(''), this.prefix);
      const e = findElement(xml, list);
      if (e) {
        const old = xml.slice(e.start, e.end);
        const open = /^<[^>]*>/.exec(old)![0].replace(/\/>$/, '>').replace(/\scount="\d*"/, '').replace(/>$/, ` count="${count}">`);
        const inner = old.endsWith('/>') && !old.includes('</') ? '' : old.slice(/^<[^>]*>/.exec(old)![0].length, old.lastIndexOf('</'));
        xml = `${xml.slice(0, e.start)}${open}${inner}${body}</${this.prefix}${list}>${xml.slice(e.end)}`;
      } else {
        let at = -1;
        for (const later of order.slice(order.indexOf(list) + 1)) if (at < 0) at = findElement(xml, later)?.start ?? -1;
        if (at < 0) at = xml.lastIndexOf('</');
        xml = `${xml.slice(0, at)}<${this.prefix}${list} count="${count}">${body}</${this.prefix}${list}>${xml.slice(at)}`;
      }
    }
    return xml;
  }
}

// ---- The whole file ----

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const SHEET_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml';
const emptySheet = `${HEAD}<worksheet xmlns="${NS}" xmlns:r="${REL}"><sheetFormatPr defaultRowHeight="15.75" defaultColWidth="12.63"/><sheetData/></worksheet>`;

/** A new file with one empty sheet. */
export function blankParts(sheet = 'Sheet1'): Parts {
  const files: Record<string, string> = {
    '[Content_Types].xml': `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${SHEET_TYPE}"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${HEAD}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets><sheet name="${escapeXml(sheet)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `${HEAD}<styleSheet xmlns="${NS}"><fonts count="1"><font><sz val="10"/><name val="Arial"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    'xl/worksheets/sheet1.xml': emptySheet,
  };
  return Object.fromEntries(Object.entries(files).map(([k, v]) => [k, encoder.encode(v)]));
}

export function packParts(parts: Parts): Uint8Array {
  const files: Zippable = {};
  // The list of types comes first, as other programs write it.
  for (const n of Object.keys(parts).sort((a, b) => Number(b === '[Content_Types].xml') - Number(a === '[Content_Types].xml'))) files[n] = [parts[n], { level: 6 }];
  return zipSync(files, { mtime: new Date(1980, 0, 1, 12) });
}

/** Excel tables must have the names of their header cells; keep them in step, or let the table go. */
function syncTables(parts: Parts, before: SheetTab, after: SheetTab): boolean {
  let keep = true;
  for (const rel of readRels(parts, after.part).filter((r) => r.type === 'table')) {
    let xml = partText(parts, rel.target);
    const table = child(parseXml(xml), 'table');
    const g = parseRange(table?.attrs.ref ?? '');
    if (!table || !g || table.attrs.headerRowCount === '0') continue;
    const names = kids(child(table, 'tableColumns'), 'tableColumn').map((c) => c.attrs.name);
    const row = (r: number, c0: number) => names.map((_n, i) => String(after.cells.get(cellKey(r, c0 + i))?.v ?? ''));
    let { r1, c1 } = g;
    if (!same(row(r1, c1), names)) {
      // Rows or columns were added before it: follow the headers.
      const wanted = String(before.cells.get(cellKey(r1, c1))?.v ?? '');
      for (const [k, cell] of after.cells) if (cell.v === wanted && same(row(keyRow(k), keyCol(k)), names)) [r1, c1] = [keyRow(k), keyCol(k)];
    }
    const now = row(r1, c1);
    if (now.some((n) => !n) || new Set(now.map((n) => n.toLowerCase())).size !== now.length) {
      keep = false;
      continue;
    }
    const ref = rangeName({ r1, c1, r2: r1 + g.r2 - g.r1, c2: c1 + g.c2 - g.c1 });
    if (ref === rangeName(g) && same(now, names)) continue;
    let i = 0;
    xml = xml.replace(/(<(?:\w+:)?tableColumn\s[^>]*?\bname=")[^"]*(")/g, (_a, x: string, y: string) => `${x}${escapeXml(now[i++] ?? '')}${y}`);
    xml = xml.split(`ref="${table.attrs.ref}"`).join(`ref="${ref}"`);
    parts[rel.target] = encoder.encode(xml);
  }
  return keep;
}

/**
 * Write `after` over the file it came from. `after.looks` starts with the looks of `before`; more may
 * follow. Returns the bytes of the new file.
 */
export function writeXlsx(source: Parts, before: SheetBook, after: SheetBook): Uint8Array {
  const parts: Parts = { ...source };
  const wbPart = workbookPart(parts);
  const wbRels = readRels(parts, wbPart);
  const stylePart = wbRels.find((r) => r.type === 'styles')?.target ?? 'xl/styles.xml';
  const styles = new StyleSheet(partText(parts, stylePart) || partText(blankParts(), 'xl/styles.xml'));
  const xfs = after.looks.map((_look, i) => (i < before.looks.length ? i : -1 - i));
  const xf = (i: number): number => {
    if (xfs[i] === undefined) return 0;
    if (xfs[i] < 0) xfs[i] = styles.xf(after.looks[i]);
    return xfs[i];
  };
  const mapped = <T extends { s?: number }>(m: Map<number, T>): Map<number, T> => {
    const out = new Map<number, T>();
    for (const [k, v] of m) out.set(k, v.s && v.s >= before.looks.length ? { ...v, s: xf(v.s) } : v);
    return out;
  };

  let wb = partText(parts, wbPart);
  let rels = partText(parts, relsName(wbPart));
  let types = partText(parts, '[Content_Types].xml');
  let formulasChanged = false;
  const old = new Map(before.tabs.map((t) => [t.part, t]));
  const entries: string[] = [];
  const oldEntries = kids(child(child(parseXml(wb), 'workbook'), 'sheets'), 'sheet').map((s) => s.attrs);
  let sheetId = Math.max(0, ...oldEntries.map((s) => Number(s.sheetId) || 0));
  let relId = Math.max(0, ...wbRels.map((r) => Number(/\d+$/.exec(r.id)?.[0]) || 0));
  const wbPrefix = /<(\w+:)?workbook/.exec(wb)?.[1] ?? '';

  for (const tab of after.tabs) {
    const was = (tab.part && old.get(tab.part)) || null;
    let part = tab.part;
    let id: string;
    if (was) id = wbRels.find((r) => r.target === part)!.id;
    else {
      let n = 1;
      const dir = wbPart.replace(/[^/]+$/, '');
      while (parts[`${dir}worksheets/sheet${n}.xml`]) n++;
      part = `${dir}worksheets/sheet${n}.xml`;
      parts[part] = encoder.encode(emptySheet);
      id = `rId${++relId}`;
      rels = rels.replace(/<\/(\w+:)?Relationships>\s*$/, (end, p = '') => `<${p}Relationship Id="${id}" Type="${REL}/worksheet" Target="worksheets/sheet${n}.xml"/>${end}`);
      types = types.replace(/<\/(\w+:)?Types>\s*$/, (end, p = '') => `<${p}Override PartName="/${part}" ContentType="${SHEET_TYPE}"/>${end}`);
    }
    const prior = oldEntries.find((e) => (e['r:id'] ?? e.id) === id);
    entries.push(`<sheet${attr('name', tab.name.slice(0, 31))} sheetId="${prior?.sheetId ?? ++sheetId}"${tab.hidden ? ` state="${prior?.state === 'veryHidden' ? 'veryHidden' : 'hidden'}"` : ''} r:id="${id}"/>`);

    const now: SheetTab = { ...tab, part, cells: mapped(tab.cells), rows: mapped(tab.rows), cols: mapped(tab.cols) };
    let xml = partText(parts, part);
    const original = xml;
    const prefix = /<(\w+:)?worksheet/.exec(xml)?.[1] ?? '';
    const set = (name: string, next: string) => {
      xml = setElement(xml, name, withPrefix(next, prefix));
    };
    const cellsChanged = !was || !sameCells(was, now);
    if (cellsChanged || !sameMap(was!.rows, now.rows)) {
      const next = sheetDataXml(xml, was, now, prefix);
      xml = setElement(xml, 'sheetData', next);
      xml = setElement(xml, 'dimension', '');
      if (!was || [...now.cells.values()].some((c) => c.f) || [...was.cells.values()].some((c) => c.f)) formulasChanged = true;
    }
    if (was ? !sameMap(was.cols, now.cols) : now.cols.size) set('cols', colsXml(now.cols));
    if (was ? !same([was.freeze, was.gridlines, was.rightToLeft], [now.freeze, now.gridlines, now.rightToLeft]) : true) set('sheetViews', viewsXml(xml, now));
    if ((was?.color ?? undefined) !== (now.color ?? undefined)) {
      const e = findElement(xml, 'sheetPr');
      const inner = e ? xml.slice(e.start, e.end).replace(/<(?:\w+:)?tabColor[^>]*\/>/, '') : '<sheetPr/>';
      const tabColor = now.color ? withPrefix(colorXml(now.color, 'tabColor'), prefix) : '';
      xml = setElement(xml, 'sheetPr', inner.endsWith('/>') && !inner.includes('</') ? withPrefix('<sheetPr>', prefix).replace('>', inner.slice(inner.indexOf('sheetPr') + 7, -2) + '>') + tabColor + withPrefix('</sheetPr>', prefix) : inner.replace(/^(<[^>]*>)/, `$1${tabColor}`));
    }
    if (!same(was?.merges ?? [], now.merges)) set('mergeCells', now.merges.length ? `<mergeCells count="${now.merges.length}">${now.merges.map((g) => `<mergeCell ref="${rangeName(g)}"/>`).join('')}</mergeCells>` : '');
    if (!same(was?.filter ?? null, now.filter)) set('autoFilter', now.filter ? filterXml(now.filter) : '');
    if (!same(was?.cf ?? [], now.cf)) set('conditionalFormatting', cfXml(now.cf, (l) => styles.dxf(l)));
    if (!same(was?.dv ?? [], now.dv)) set('dataValidations', dvXml(now.dv));
    if (was && cellsChanged && /<(?:\w+:)?tableParts/.test(xml) && !syncTables(parts, was, now)) set('tableParts', '');
    if (xml !== original) parts[part] = encoder.encode(xml);
  }

  // Sheets that were deleted.
  const gone = before.tabs.filter((t) => !after.tabs.some((a) => a.part === t.part));
  for (const t of gone) {
    const id = wbRels.find((r) => r.target === t.part)?.id;
    delete parts[t.part];
    delete parts[relsName(t.part)];
    if (id) rels = rels.replace(new RegExp(`<(?:\\w+:)?Relationship\\s[^>]*\\bId="${id}"[^>]*/>`), '');
    types = types.replace(new RegExp(`<(?:\\w+:)?Override\\s[^>]*PartName="/${t.part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*/>`), '');
    formulasChanged = true;
  }

  const order = (book: SheetBook) => book.tabs.map((t) => [t.part, t.name, t.hidden]);
  const sheetsChanged = !same(order(before), order(after));
  if (sheetsChanged) {
    const e = findElement(wb, 'sheets')!;
    wb = `${wb.slice(0, e.start)}${withPrefix(`<sheets>${entries.join('')}</sheets>`, wbPrefix)}${wb.slice(e.end)}`;
    // The sheet to open with may be gone.
    wb = wb.replace(/\s(?:activeTab|firstSheet)="\d+"/g, '');
  }
  if (sheetsChanged || !same(before.names, after.names)) wb = writeNames(wb, before, after, wbPrefix);
  if (formulasChanged) {
    const chain = wbRels.find((r) => r.type === 'calcChain');
    if (chain) {
      delete parts[chain.target];
      rels = rels.replace(new RegExp(`<(?:\\w+:)?Relationship\\s[^>]*\\bId="${chain.id}"[^>]*/>`), '');
      types = types.replace(/<(?:\w+:)?Override\s[^>]*calcChain[^>]*\/>/, '');
    }
    // Other programs work out every formula again when they open the file.
    const e = findElement(wb, 'calcPr');
    if (e) wb = wb.slice(0, e.start) + e.open.replace(/\sfullCalcOnLoad="[^"]*"/, '').replace(/\s*\/?>$/, ' fullCalcOnLoad="1"/>') + wb.slice(e.end);
    else {
      const later = ['oleSize', 'customWorkbookViews', 'pivotCaches', 'smartTagPr', 'smartTagTypes', 'webPublishing', 'fileRecoveryPr', 'webPublishObjects', 'extLst'].map((n) => findElement(wb, n)?.start).filter((n): n is number => n !== undefined);
      const at = later.length ? Math.min(...later) : wb.lastIndexOf('</');
      wb = `${wb.slice(0, at)}<${wbPrefix}calcPr fullCalcOnLoad="1"/>${wb.slice(at)}`;
    }
  }
  parts[wbPart] = encoder.encode(wb);
  parts[relsName(wbPart)] = encoder.encode(rels);
  parts['[Content_Types].xml'] = encoder.encode(types);
  parts[stylePart] = encoder.encode(styles.build());
  return packParts(parts);
}

function writeNames(wb: string, before: SheetBook, after: SheetBook, prefix: string): string {
  const e = findElement(wb, 'definedNames');
  const place = (i: number) => after.tabs.findIndex((t) => t.part && t.part === before.tabs[i]?.part);
  const inner: string[] = [];
  // Print areas and the like move along with their sheet.
  if (e)
    for (const n of kids(parseXml(wb.slice(e.start, e.end)).children[0], 'definedName')) {
      if (!n.attrs.name?.startsWith('_xlnm.')) continue;
      const local = n.attrs.localSheetId === undefined ? null : place(Number(n.attrs.localSheetId));
      if (local === -1) continue;
      inner.push(`<definedName${Object.entries(n.attrs).map(([k, v]) => attr(k, k === 'localSheetId' ? local! : v)).join('')}>${escapeXml(n.text)}</definedName>`);
    }
  for (const n of after.names) inner.push(`<definedName${attr('name', n.name)}${attr('localSheetId', n.tab)}>${escapeXml(toFileFormula(n.ref))}</definedName>`);
  const next = inner.length ? withPrefix(`<definedNames>${inner.join('')}</definedNames>`, prefix) : '';
  if (e) return wb.slice(0, e.start) + next + wb.slice(e.end);
  const at = findElement(wb, 'externalReferences')?.end ?? findElement(wb, 'sheets')!.end;
  return wb.slice(0, at) + next + wb.slice(at);
}

function sameMap<T>(a: Map<number, T>, b: Map<number, T>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (!b.has(k) || !same(v, b.get(k))) return false;
  return true;
}
export function sameCells(a: SheetTab, b: SheetTab): boolean {
  if (a.cells.size !== b.cells.size) return false;
  for (const [k, x] of a.cells) {
    const y = b.cells.get(k);
    if (!y || (x !== y && (x.v !== y.v || x.f !== y.f || x.s !== y.s || !same(x.rich, y.rich)))) return false;
  }
  return true;
}

/** A new .xlsx file from a book made here (pasted cells, a converted .csv). */
export function createXlsx(book: SheetBook): Uint8Array {
  const parts = blankParts(book.tabs[0]?.name);
  const base = readXlsx(packParts(parts)).book;
  // Number 0 is the plain look of the new file; everything else is added.
  const looks: CellLook[] = [...base.looks, ...book.looks];
  const shift = <T extends { s?: number }>(m: Map<number, T>) => new Map([...m].map(([k, v]) => [k, v.s !== undefined && Object.keys(book.looks[v.s] ?? {}).length ? { ...v, s: v.s + base.looks.length } : { ...v, ...(v.s !== undefined ? { s: 0 } : {}) }]));
  const tabs = book.tabs.map((t, i) => ({ ...t, part: i ? '' : base.tabs[0].part, cells: shift(t.cells), rows: shift(t.rows), cols: shift(t.cols) }));
  return writeXlsx(parts, base, { ...base, tabs, looks, names: book.names });
}
