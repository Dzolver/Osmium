/** Cell references: "B7", "A1:C3", "'My Sheet'!A1:C3", and moving them inside formulas. Pure. */

export interface CellRange {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

export const MAX_ROWS = 1_048_576;
export const MAX_COLS = 16_384;

export function colName(c: number): string {
  let s = '';
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

export function colIndex(name: string): number {
  let n = 0;
  for (const ch of name.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

export const cellName = (r: number, c: number) => `${colName(c)}${r + 1}`;

export function parseCell(ref: string): { r: number; c: number } | null {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(ref.trim());
  if (!m) return null;
  const r = Number(m[2]) - 1;
  const c = colIndex(m[1]);
  return r >= 0 && r < MAX_ROWS && c < MAX_COLS ? { r, c } : null;
}

/** "A1", "A1:C3", "B:D" or "2:5". */
export function parseRange(ref: string): CellRange | null {
  const [a, b = a] = ref.trim().split(':');
  const p = parseCell(a);
  const q = parseCell(b);
  if (p && q) return { r1: Math.min(p.r, q.r), c1: Math.min(p.c, q.c), r2: Math.max(p.r, q.r), c2: Math.max(p.c, q.c) };
  const cols = /^\$?([A-Za-z]{1,3})$/;
  const rows = /^\$?(\d{1,7})$/;
  const ca = cols.exec(a);
  const cb = cols.exec(b);
  if (ca && cb && ref.includes(':')) {
    const [x, y] = [colIndex(ca[1]), colIndex(cb[1])].sort((m, n) => m - n);
    return y < MAX_COLS ? { r1: 0, c1: x, r2: MAX_ROWS - 1, c2: y } : null;
  }
  const ra = rows.exec(a);
  const rb = rows.exec(b);
  if (ra && rb && ref.includes(':')) {
    const [x, y] = [Number(ra[1]) - 1, Number(rb[1]) - 1].sort((m, n) => m - n);
    return x >= 0 && y < MAX_ROWS ? { r1: x, c1: 0, r2: y, c2: MAX_COLS - 1 } : null;
  }
  return null;
}

export function rangeName(g: CellRange): string {
  if (g.r1 === 0 && g.r2 >= MAX_ROWS - 1) return `${colName(g.c1)}:${colName(g.c2)}`;
  if (g.c1 === 0 && g.c2 >= MAX_COLS - 1) return `${g.r1 + 1}:${g.r2 + 1}`;
  const a = cellName(g.r1, g.c1);
  return g.r1 === g.r2 && g.c1 === g.c2 ? a : `${a}:${cellName(g.r2, g.c2)}`;
}

/** "Sheet1!A1:C3" (as after the # of a link) → sheet and range; either may be missing. */
export function parseSheetTarget(text: string): { sheet: string | null; range: CellRange | null } {
  const t = text.trim();
  if (!t) return { sheet: null, range: null };
  const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.*)$/.exec(t);
  if (m) return { sheet: (m[1]?.replace(/''/g, "'") ?? m[2]).trim(), range: parseRange(m[3]) };
  const range = parseRange(t);
  return range ? { sheet: null, range } : { sheet: t.replace(/^'|'$/g, ''), range: null };
}

export const quoteSheet = (name: string) => (/^[\p{L}_][\p{L}\p{N}_.]*$/u.test(name) && !parseCell(name) ? name : `'${name.replace(/'/g, "''")}'`);

/** Split a formula into quoted parts (left alone) and the rest. */
function outsideQuotes(formula: string, change: (code: string) => string): string {
  return formula.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'|[^"']+/g, (part) => (part[0] === '"' || part[0] === "'" ? part : change(part)));
}

/** Move the relative references of a formula, as when it is filled into another cell. */
export function shiftFormula(formula: string, dr: number, dc: number): string {
  if (!dr && !dc) return formula;
  return outsideQuotes(formula, (code) =>
    code.replace(/(^|[^A-Za-z0-9_.$])(\$?)([A-Z]{1,3})(\$?)(\d{1,7})(?![A-Za-z0-9_(.])/g, (all, before: string, ac: string, col: string, ar: string, row: string) => {
      const c = ac ? colIndex(col) : colIndex(col) + dc;
      const r = ar ? Number(row) - 1 : Number(row) - 1 + dr;
      if (colIndex(col) >= MAX_COLS) return all;
      return c < 0 || r < 0 || c >= MAX_COLS || r >= MAX_ROWS ? `${before}#REF!` : `${before}${ac}${colName(c)}${ar}${r + 1}`;
    })
  );
}

/** Newer functions are saved with a prefix that people never see. */
const NEWER =
  /(^|[^A-Za-z0-9_.])(ACOT|ACOTH|AGGREGATE|ARABIC|BASE|BITAND|BITLSHIFT|BITOR|BITRSHIFT|BITXOR|BYCOL|BYROW|CEILING\.MATH|CHOOSECOLS|CHOOSEROWS|COMBINA|CONCAT|COT|COTH|CSC|CSCH|DAYS|DECIMAL|DROP|ENCODEURL|EXPAND|FILTER|FLOOR\.MATH|FORMULATEXT|HSTACK|IFNA|IFS|ISFORMULA|ISOWEEKNUM|LAMBDA|LET|MAKEARRAY|MAP|MAXIFS|MINIFS|NUMBERVALUE|RANDARRAY|REDUCE|REGEXEXTRACT|REGEXREPLACE|REGEXTEST|SCAN|SEC|SECH|SEQUENCE|SHEET|SHEETS|SORT|SORTBY|SWITCH|TAKE|TEXTAFTER|TEXTBEFORE|TEXTJOIN|TEXTSPLIT|TOCOL|TOROW|UNICHAR|UNICODE|UNIQUE|VSTACK|WRAPCOLS|WRAPROWS|XLOOKUP|XMATCH|XOR)\(/gi;
const WS = /^(FILTER|SORT)$/i;

export const toFileFormula = (f: string) =>
  outsideQuotes(f.replace(/^=/, ''), (code) => code.replace(NEWER, (_a, before: string, name: string) => `${before}_xlfn.${WS.test(name) ? '_xlws.' : ''}${name.toUpperCase()}(`));

export const fromFileFormula = (f: string) => outsideQuotes(f, (code) => code.replace(/_xlfn\.(?:_xlws\.)?|_xlws\.|_xlpm\./g, ''));

/** Functions only Google Sheets has. */
const GOOGLE_ONLY = /(^|[^A-Za-z0-9_.])(ARRAYFORMULA|COUNTUNIQUE|SPLIT|JOIN|TO_TEXT|REGEXMATCH|FLATTEN|QUERY|SORTN|ISBETWEEN|ISEMAIL|ISURL|IMPORTRANGE|GOOGLEFINANCE|SPARKLINE|TO_DATE|EPOCHTODATE|AVERAGE\.WEIGHTED)\(/i;
export const isGoogleOnly = (f: string) => GOOGLE_ONLY.test(f.replace(/"(?:[^"]|"")*"/g, '""')) && !/__xludf/.test(f);
