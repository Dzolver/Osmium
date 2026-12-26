/** Tables on the clipboard (Google Sheets, Excel, LibreOffice, web pages) → a sheet, or a Markdown table. */
import { shownText } from '../../shared/sheet/grid';
import { cellKey, newTab, type BorderSide, type CellLook, type CellValue, type SheetBook, type SheetBorder, type SheetCell, type SheetFont, type TextRun } from '../../shared/sheet/model';
import { cellName } from '../../shared/sheet/refs';

const MAX_PASTE = 400_000;
const FAMILY = /^[\p{L}\p{N} _-]+$/u;

let pen: CanvasRenderingContext2D | null = null;
/** Any CSS color (names too) as #RRGGBB; nothing for a color that can't be seen. */
function hexColor(css: string): string | undefined {
  if (!css || /^(inherit|initial|unset|transparent|currentcolor|windowtext)$/i.test(css)) return undefined;
  pen ??= document.createElement('canvas').getContext('2d')!;
  pen.fillStyle = '#010203';
  pen.fillStyle = css;
  const v = String(pen.fillStyle);
  return /^#[0-9a-f]{6}$/i.test(v) && !(v === '#010203' && css.toLowerCase() !== v) ? v.toUpperCase() : undefined;
}

/** "=R[-1]C[0]*2" (as Google puts it on the clipboard) → "B1*2". */
export function fromR1C1(formula: string, r: number, c: number): string | null {
  let bad = false;
  const out = formula.replace(/^=/, '').replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'|(?<![A-Za-z0-9_.])R(\[-?\d+\]|\d+)?C(\[-?\d+\]|\d+)?(?![A-Za-z0-9_(.])/g, (all, row?: string, col?: string) => {
    if (all[0] === '"' || all[0] === "'") return all;
    const at = (t: string | undefined, own: number) => (t === undefined ? [own, false] : t[0] === '[' ? [own + Number(t.slice(1, -1)), false] : [Number(t) - 1, true]) as [number, boolean];
    const [rr, ra] = at(row, r);
    const [cc, ca] = at(col, c);
    if (rr < 0 || cc < 0) {
      bad = true;
      return all;
    }
    const m = /^([A-Z]+)(\d+)$/.exec(cellName(rr, cc))!;
    return `${ca ? '$' : ''}${m[1]}${ra ? '$' : ''}${m[2]}`;
  });
  return bad ? null : out;
}

export interface ClipboardTable {
  book: SheetBook;
  rows: number;
  cols: number;
}

/** The table on the clipboard, or null when it isn't (mostly) a table. */
export function readClipboardTable(html: string): ClipboardTable | null {
  if (!/<table/i.test(html) || html.length > 60_000_000) return null;
  // A document made this way runs no scripts and loads nothing.
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const tables = [...doc.querySelectorAll('table')].filter((t) => !t.parentElement?.closest('table'));
  if (tables.length !== 1) return null;
  const table = tables[0];
  const fromSheets = /google-sheets-html-origin|schemas-microsoft-com:office:excel|content="LibreOffice|ProgId content=Excel/i.test(html);
  if (!fromSheets) {
    const around = (doc.body.textContent ?? '').trim().length - (table.textContent ?? '').trim().length;
    if (around > 40) return null;
  }

  // Excel keeps its styles in classes.
  const classes = new Map<string, string>();
  for (const s of doc.querySelectorAll('style')) for (const m of (s.textContent ?? '').matchAll(/(?:^|[\s,}])(?:td)?\.([\w-]+)\s*\{([^}]*)\}/g)) classes.set(m[1], m[2]);
  const base = /(?:^|[\s,}])td\s*\{([^}]*)\}/.exec([...doc.querySelectorAll('style')].map((s) => s.textContent).join('\n'))?.[1] ?? '';
  const probe = document.createElement('span');
  const numberFormat = (css: string) => {
    const m = /mso-number-format:\s*("(?:[^"\\]|\\.)*"|[^;]+)/.exec(css)?.[1].trim();
    if (!m) return undefined;
    const t = m.replace(/^"|"$/g, '').replace(/\\([0-9A-Fa-f]{4})/g, (_a, h: string) => String.fromCharCode(parseInt(h, 16))).replace(/\\(.)/g, '$1');
    return ({ General: undefined, Fixed: '0.00', Standard: '#,##0.00', Percent: '0.00%', 'Short Date': 'yyyy-mm-dd', 'Medium Date': 'd-mmm-yy', '@': '@' } as Record<string, string | undefined>)[t] ?? (t === 'General' ? undefined : t);
  };

  const looks: CellLook[] = [{ name: 'Arial', size: 10 }];
  const known = new Map<string, number>([[JSON.stringify(looks[0]), 0]]);
  const lookId = (l: CellLook) => {
    const key = JSON.stringify(l);
    let i = known.get(key);
    if (i === undefined) known.set(key, (i = looks.push(l) - 1));
    return i;
  };
  const pt = (v: string) => (v.endsWith('pt') ? parseFloat(v) : v.endsWith('px') ? Math.round(parseFloat(v) * 7.5) / 10 : undefined);
  const fontOf = (st: CSSStyleDeclaration): SheetFont => {
    const out: SheetFont = {};
    const name = st.fontFamily.split(',')[0].replace(/["']/g, '').trim();
    if (name && FAMILY.test(name) && !/^(docs-|inherit|sans-serif|serif|monospace)/.test(name)) out.name = name;
    const size = pt(st.fontSize);
    if (size) out.size = size;
    if (st.fontWeight === 'bold' || Number(st.fontWeight) >= 600) out.bold = true;
    if (st.fontStyle === 'italic') out.italic = true;
    const line = `${st.textDecoration} ${st.textDecorationLine}`;
    if (/underline/.test(line)) out.underline = true;
    if (/line-through/.test(line)) out.strike = true;
    const color = hexColor(st.color);
    // Black is what every program writes for "no color": leave it to the page.
    if (color && color !== '#000000') out.color = color;
    return out;
  };
  const borderOf = (st: CSSStyleDeclaration, side: BorderSide): SheetBorder | undefined => {
    const style = st.getPropertyValue(`border-${side}-style`);
    const width = parseFloat(st.getPropertyValue(`border-${side}-width`)) * (st.getPropertyValue(`border-${side}-width`).endsWith('pt') ? 4 / 3 : 1);
    const color = hexColor(st.getPropertyValue(`border-${side}-color`));
    if (!style || style === 'none' || style === 'hidden' || !(width > 0) || /^#CCCCCC$/i.test(color ?? '')) return undefined;
    return { style: style === 'double' ? 'double' : style === 'dotted' ? 'dotted' : style === 'dashed' ? 'dashed' : width >= 2.6 ? 'thick' : width >= 1.7 ? 'medium' : 'thin', color: color ?? '#000000' };
  };
  const styleOf = (el: HTMLElement): { st: CSSStyleDeclaration; css: string } => {
    const css = [base, ...[...el.classList].map((c) => classes.get(c) ?? ''), el.getAttribute('style') ?? ''].join(';');
    probe.style.cssText = css;
    if (el.getAttribute('bgcolor')) probe.style.backgroundColor ||= el.getAttribute('bgcolor')!;
    return { st: probe.style, css };
  };

  /** The text with its own styles, as pieces. */
  const runsOf = (cell: HTMLElement, own: SheetFont): TextRun[] => {
    const out: TextRun[] = [];
    const walk = (n: Node, font: SheetFont) => {
      if (n.nodeType === 3) {
        const text = (n.nodeValue ?? '').replace(/[\r\n\t ]+/g, ' ');
        if (text) out.push({ text, ...font });
        return;
      }
      if (n.nodeType !== 1) return;
      const el = n as HTMLElement;
      if (el.tagName === 'BR') {
        out.push({ text: '\n', ...font });
        return;
      }
      if (/^(STYLE|SCRIPT)$/.test(el.tagName)) return;
      const f: SheetFont = { ...font };
      if (/^(B|STRONG)$/.test(el.tagName)) f.bold = true;
      if (/^(I|EM)$/.test(el.tagName)) f.italic = true;
      if (/^(U|INS)$/.test(el.tagName)) f.underline = true;
      if (/^(S|DEL|STRIKE)$/.test(el.tagName)) f.strike = true;
      if (el.getAttribute('style') || el.classList.length) {
        const css = [...[...el.classList].map((c) => classes.get(c) ?? ''), el.getAttribute('style') ?? ''].join(';');
        probe.style.cssText = css;
        const st = probe.style;
        Object.assign(f, fontOf(st));
        if (st.fontWeight === 'normal' || st.fontWeight === '400') delete f.bold;
        if (st.fontStyle === 'normal') delete f.italic;
        if (st.textDecoration === 'none') {
          delete f.underline;
          delete f.strike;
        }
        if (hexColor(st.color) === '#000000') delete f.color;
      }
      el.childNodes.forEach((x) => walk(x, f));
    };
    cell.childNodes.forEach((x) => walk(x, own));
    // Join equal neighbors, trim the ends.
    const joined: TextRun[] = [];
    for (const r of out) {
      const { text, ...font } = r;
      const last = joined[joined.length - 1];
      const { text: before, ...lastFont } = last ?? { text: '' };
      if (last && JSON.stringify(lastFont) === JSON.stringify(font)) last.text = before + text;
      else joined.push({ ...r });
    }
    if (joined.length) {
      joined[0].text = joined[0].text.replace(/^[ \n]+/, '');
      joined[joined.length - 1].text = joined[joined.length - 1].text.replace(/[ \n]+$/, '');
    }
    return joined.map((r) => ({ ...r, text: r.text.replace(/ ?\n ?/g, '\n').replace(/\u00a0/g, ' ') })).filter((r) => r.text);
  };

  const tab = newTab('Sheet1');
  let col = 0;
  for (const c of table.querySelectorAll('col')) {
    const w = parseFloat(c.getAttribute('width') ?? '') || parseFloat((c as HTMLElement).style.width);
    for (let i = 0; i < (Number(c.getAttribute('span')) || 1); i++, col++) if (w > 0 && w < 2000) tab.cols.set(col, { w: Math.round(w) });
  }
  const taken = new Set<number>();
  let r = -1;
  let count = 0;
  for (const tr of table.rows) {
    r++;
    const h = parseFloat(tr.style.height) || parseFloat(tr.getAttribute('height') ?? '');
    if (h > 26 && h < 2000) tab.rows.set(r, { h: Math.round(tr.style.height.endsWith('pt') ? (h * 4) / 3 : h) });
    let c = 0;
    for (const td of tr.cells) {
      if (++count > MAX_PASTE) return null;
      while (taken.has(cellKey(r, c))) c++;
      const [dr, dc] = [Math.max(1, Math.min(10_000, td.rowSpan)), Math.max(1, Math.min(1000, td.colSpan))];
      if (dr > 1 || dc > 1) tab.merges.push({ r1: r, c1: c, r2: r + dr - 1, c2: c + dc - 1 });
      if (dr * dc < 100_000) for (let i = 0; i < dr; i++) for (let j = 0; j < dc; j++) taken.add(cellKey(r + i, c + j));

      const { st, css } = styleOf(td);
      const font = fontOf(st);
      if (td.tagName === 'TH') font.bold = true;
      const look: CellLook = { ...looks[0], ...font };
      const fill = hexColor(st.backgroundColor);
      if (fill && fill !== '#FFFFFF') look.fill = fill;
      if (/^(left|center|right|justify)$/.test(st.textAlign)) look.align = st.textAlign as CellLook['align'];
      const v = st.verticalAlign || td.getAttribute('valign') || '';
      if (v === 'top' || v === 'middle') look.valign = v;
      if (/normal|pre-wrap/.test(st.whiteSpace) || st.wordWrap === 'break-word') look.wrap = true;
      const border = Object.fromEntries((['left', 'right', 'top', 'bottom'] as const).flatMap((s) => { const b = borderOf(st, s); return b ? [[s, b]] : []; })) as CellLook['border'];
      if (Object.keys(border!).length) look.border = border;
      const format = numberFormat(css) ?? googleFormat(td.getAttribute('data-sheets-numberformat'));
      if (format) look.format = format;

      const runs = runsOf(td, font);
      const text = runs.map((x) => x.text).join('');
      const cell: SheetCell = { v: valueOf(td, text, look.format), s: 0 };
      const f = td.getAttribute('data-sheets-formula');
      const formula = f ? fromR1C1(f, r, c) : null;
      if (formula) cell.f = formula;
      if (runs.length > 1 && typeof cell.v === 'string' && !cell.f) cell.rich = runs;
      // One style for the whole text: it belongs to the cell.
      if (runs.length === 1 && typeof cell.v === 'string') {
        const { text: _t, ...only } = runs[0];
        Object.assign(look, only);
      }
      cell.s = lookId(look);
      for (let i = 0; i < Math.min(dr, 200); i++) for (let j = 0; j < Math.min(dc, 200); j++) if (i || j) if (look.border || look.fill) tab.cells.set(cellKey(r + i, c + j), { v: null, s: cell.s });
      if (cell.v !== null || cell.f || cell.s) tab.cells.set(cellKey(r, c), cell);
      tab.colCount = Math.max(tab.colCount, c + dc);
      c += dc;
    }
    tab.rowCount = Math.max(tab.rowCount, r + 1);
  }
  for (const g of tab.merges) tab.rowCount = Math.max(tab.rowCount, g.r2 + 1);
  if (tab.rowCount * tab.colCount < 2) return null;
  // Only what was copied is known: formulas that look outside of it keep their value.
  for (const cell of tab.cells.values()) if (cell.f && !staysInside(cell.f, tab.rowCount, tab.colCount)) delete cell.f;
  return { book: { kind: 'xlsx', tabs: [tab], looks, date1904: false, names: [], unseen: [] }, rows: tab.rowCount, cols: tab.colCount };
}

function staysInside(f: string, rows: number, cols: number): boolean {
  if (/!/.test(f.replace(/"(?:[^"]|"")*"/g, ''))) return false;
  for (const m of f.replace(/"(?:[^"]|"")*"/g, '').matchAll(/(?<![A-Za-z0-9_.])\$?([A-Z]{1,3})\$?(\d{1,7})(?![A-Za-z0-9_(])/g)) {
    const c = [...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
    if (c > cols || Number(m[2]) > rows) return false;
  }
  return true;
}

function googleFormat(json: string | null): string | undefined {
  if (!json) return undefined;
  try {
    const d = JSON.parse(json) as Record<string, unknown>;
    return typeof d['2'] === 'string' ? d['2'] : undefined;
  } catch {
    return undefined;
  }
}

function valueOf(td: HTMLElement, text: string, format: string | undefined): CellValue {
  const g = td.getAttribute('data-sheets-value');
  if (g) {
    try {
      // {"1":2,"2":"text"} text, {"1":3,"3":12.5} number, {"1":4,"4":1} yes or no
      const d = JSON.parse(g) as Record<string, unknown>;
      if (d['1'] === 3 && typeof d['3'] === 'number') return d['3'];
      if (d['1'] === 4) return d['4'] === 1;
      if (d['1'] === 2 && typeof d['2'] === 'string') return d['2'] || null;
    } catch {
      // Not what Google writes: use the text.
    }
  }
  const x = td.getAttribute('x:num');
  if (x !== null && x !== '' && Number.isFinite(Number(x))) return Number(x);
  if (td.hasAttribute('x:bool')) return td.getAttribute('x:bool')!.toUpperCase() === 'TRUE';
  const sd = td.getAttribute('sdval');
  if (sd && Number.isFinite(Number(sd))) return Number(sd);
  if (text === '') return null;
  if (format === '@' || td.hasAttribute('x:str')) return text;
  if (/^(TRUE|FALSE)$/.test(text)) return text === 'TRUE';
  const n = /^-?(?:0|[1-9]\d{0,14})(?:\.\d+)?$/.test(text) ? Number(text) : NaN;
  return Number.isNaN(n) ? text : n;
}

/** A Markdown table with the same words; bold, italic and links are the only styles it can hold. */
export function toMarkdownTable(p: ClipboardTable): string {
  const { book, rows, cols } = p;
  const tab = book.tabs[0];
  const line = (r: number) =>
    `| ${Array.from({ length: cols }, (_x, c) => {
      const cell = tab.cells.get(cellKey(r, c));
      if (!cell || cell.v === null) return '';
      const look = book.looks[cell.s] ?? {};
      const t = shownText(cell, look, false).text.trim().replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s+/g, ' ');
      return look.bold && r > 0 && t ? `**${t}**` : t;
    }).join(' | ')} |`;
  return [line(0), `|${' --- |'.repeat(cols)}`, ...Array.from({ length: rows - 1 }, (_x, i) => line(i + 1))].join('\n');
}
