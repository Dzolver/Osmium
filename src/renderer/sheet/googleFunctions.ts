/** Functions of Google Sheets that the editor's engine doesn't have. */
type Value = string | number | boolean | null;
type Arg = Value | Value[][] | undefined;

const flat = (args: Arg[]): Value[] => args.flatMap((a) => (Array.isArray(a) ? a.flat() : a === undefined ? [] : [a]));
const text = (v: Value | undefined) => (v === null || v === undefined ? '' : v === true ? 'TRUE' : v === false ? 'FALSE' : String(v));
const one = (a: Arg): Value | undefined => (Array.isArray(a) ? a[0]?.[0] : a);
const yes = (a: Arg, missing: boolean) => {
  const v = one(a);
  return v === undefined || v === null ? missing : v === true || v === 1 || String(v).toUpperCase() === 'TRUE';
};
const compare = (a: Value, b: Value): number => {
  const rank = (v: Value) => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : typeof v === 'boolean' ? 2 : 3);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (typeof a === 'string' && typeof b === 'string') return a.localeCompare(b, undefined, { sensitivity: 'accent' });
  return Number(a) - Number(b);
};

export function splitText(source: string, delimiter: string, each = true, removeEmpty = true): Value[] {
  if (!delimiter) return [source];
  const parts = each ? source.split(new RegExp(`[${delimiter.replace(/[\\\]^-]/g, '\\$&')}]`)) : source.split(delimiter);
  const out = removeEmpty ? parts.filter((p) => p !== '') : parts;
  return (out.length ? out : ['']).map((p) => (p.trim() !== '' && /^-?\d+(\.\d+)?$/.test(p.trim()) ? Number(p) : p));
}

export function sortN(range: Value[][], n = 1, ties = 0, ...keys: Array<[column: number, up: boolean]>): Value[][] {
  const by = keys.length ? keys : [[0, true] as [number, boolean]];
  const order = (a: Value[], b: Value[]) => {
    for (const [c, up] of by) {
      const d = compare(a[c] ?? null, b[c] ?? null);
      if (d) return up ? d : -d;
    }
    return 0;
  };
  const rows = range.map((r, i) => ({ r, i })).sort((a, b) => order(a.r, b.r) || a.i - b.i).map((x) => x.r);
  const max = Math.max(1, Math.floor(n));
  if (ties === 1) return rows.filter((r, i) => i < max || order(r, rows[max - 1]) === 0);
  if (ties === 2) return rows.filter((r, i) => i === 0 || order(r, rows[i - 1]) !== 0).slice(0, max);
  if (ties === 3) {
    let kinds = 0;
    return rows.filter((r, i) => (i === 0 || order(r, rows[i - 1]) !== 0 ? ++kinds : kinds) <= max);
  }
  return rows.slice(0, max);
}

interface Param {
  name: string;
  detail: string;
  example: string;
  require?: 0 | 1;
  repeat?: 0 | 1;
}
export interface GoogleFunction {
  name: string;
  about: string;
  params: Param[];
  run: (...args: Arg[]) => Value | Value[][];
}

export const GOOGLE_FUNCTIONS: GoogleFunction[] = [
  {
    name: 'COUNTUNIQUE', about: 'Counts the different values in a list or range.',
    params: [{ name: 'value1', detail: 'The first value or range.', example: 'A1:A20', require: 1 }, { name: 'value2', detail: 'More values or ranges.', example: 'C1:C20', repeat: 1 }],
    run: (...args) => new Set(flat(args).filter((v) => v !== null && v !== '').map((v) => `${typeof v}:${text(v).toLowerCase()}`)).size,
  },
  {
    name: 'SPLIT', about: 'Divides text at a character and puts each part in its own cell in the row.',
    params: [
      { name: 'text', detail: 'The text to divide.', example: 'A1', require: 1 },
      { name: 'delimiter', detail: 'The character or characters to divide at.', example: '","', require: 1 },
      { name: 'split_by_each', detail: 'TRUE divides at each character of the delimiter on its own.', example: 'TRUE' },
      { name: 'remove_empty_text', detail: 'TRUE leaves out empty parts.', example: 'TRUE' },
    ],
    run: (source, delimiter, each, empty) => [splitText(text(one(source)), text(one(delimiter)), yes(each, true), yes(empty, true))],
  },
  {
    name: 'JOIN', about: 'Joins values into one text, with a separator between them.',
    params: [
      { name: 'delimiter', detail: 'What to put between the values.', example: '", "', require: 1 },
      { name: 'value_or_array1', detail: 'The first value or range.', example: 'A1:A5', require: 1 },
      { name: 'value_or_array2', detail: 'More values or ranges.', example: 'B1:B5', repeat: 1 },
    ],
    run: (delimiter, ...rest) => flat(rest).map(text).join(text(one(delimiter))),
  },
  {
    name: 'ARRAYFORMULA', about: 'Shows all results of a formula that works on whole ranges.',
    params: [{ name: 'array_formula', detail: 'A range or a calculation with ranges.', example: 'A1:A10*2', require: 1 }],
    run: (v) => (v === undefined ? null : v),
  },
  {
    name: 'TO_TEXT', about: 'Turns a number into text.',
    params: [{ name: 'value', detail: 'The value to turn into text.', example: 'A1', require: 1 }],
    run: (v) => text(one(v)),
  },
  {
    name: 'SORTN', about: 'Gives the first rows of a range after sorting it.',
    params: [
      { name: 'range', detail: 'The rows to sort.', example: 'A2:C20', require: 1 },
      { name: 'n', detail: 'How many rows to give. 1 if left out.', example: '5' },
      { name: 'display_ties_mode', detail: '0: just n rows. 1: also rows equal to the last one. 2: without repeats. 3: n different rows with their repeats.', example: '0' },
      { name: 'sort_column', detail: 'Number of the column to sort by, 1 for the first.', example: '1' },
      { name: 'is_ascending', detail: 'TRUE from small to large, FALSE from large to small.', example: 'TRUE' },
    ],
    run: (range, n, ties, ...by) => {
      const keys: Array<[number, boolean]> = [];
      for (let i = 0; i < by.length; i += 2) if (one(by[i]) !== undefined && one(by[i]) !== null) keys.push([Number(one(by[i])) - 1, yes(by[i + 1], true)]);
      return sortN(Array.isArray(range) ? range : [[range ?? null]], Number(one(n) ?? 1) || 1, Number(one(ties) ?? 0) || 0, ...keys);
    },
  },
];
