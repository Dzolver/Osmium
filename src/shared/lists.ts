/**
 * Lists that behave like a word processor's (0.15). The note stays plain Markdown: numbers are saved
 * as `1.`, `2.` …, nested items are indented under the text of their parent, and checkboxes are
 * `- [ ]` / `- [x]`. Everything here works on arrays of lines, so it can be tested without an editor.
 */

export interface ListItem {
  /** Leading whitespace, and its width in columns (a tab counts to the next multiple of 4). */
  indent: string;
  col: number;
  /** `-`, `*`, `+`, or `12.` / `12)`. */
  marker: string;
  ordered: boolean;
  number: number;
  /** Spaces after the marker ('' when the line ends there). */
  gap: string;
  /** `[ ] ` or `[x] ` with its space, or '' when this isn't a checkbox. */
  box: string;
  checked: boolean;
  text: string;
  /** Offset in the line where the text starts. */
  textAt: number;
  /** Column where the text (or the checkbox) starts; nested items are indented to here. */
  childCol: number;
}

const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+|$)(\[[ xX]\](?:[ \t]+|$))?(.*)$/;
const RULE = /^[ \t]*([-*_])([ \t]*\1){2,}[ \t]*$/;

function width(ws: string, from = 0): number {
  let c = from;
  for (const ch of ws) c += ch === '\t' ? 4 - (c % 4) : 1;
  return c - from;
}
const indentCol = (line: string) => width(/^[ \t]*/.exec(line)![0]);
const isBlank = (line: string) => line.trim() === '';

export function parseItem(line: string): ListItem | null {
  const m = ITEM.exec(line);
  if (!m || RULE.test(line)) return null;
  const [, indent, marker, gap, box = '', text] = m;
  const col = width(indent);
  const ordered = /\d/.test(marker);
  const gapCols = width(gap, col + marker.length);
  return {
    indent, col, marker, ordered, gap, box, text,
    number: ordered ? parseInt(marker, 10) : 0,
    checked: /[xX]/.test(box),
    textAt: indent.length + marker.length + gap.length + box.length,
    // Five or more spaces after a marker start a code block, not deeper text.
    childCol: col + marker.length + (gapCols >= 1 && gapCols <= 4 ? gapCols : 1),
  };
}

/** A child of `parent`: indented by two or more columns (strictly it should reach the text). */
const nestedIn = (col: number, parent: ListItem) => col >= Math.min(parent.col + 2, parent.childCol);

/** The lines around `at` that belong to one list: items, their continuation lines, single blanks. */
export function listBlock(lines: readonly string[], at: number, max = 2000): { from: number; to: number } | null {
  const inside = (i: number) => parseItem(lines[i]) !== null || (!isBlank(lines[i]) && indentCol(lines[i]) >= 2);
  let start = at;
  if (!inside(start)) return null;
  let to = start;
  for (let i = start - 1; i >= 0 && start - i < max; i--) {
    if (inside(i)) start = i;
    else if (!(isBlank(lines[i]) && i > 0 && inside(i - 1))) break;
  }
  for (let i = to + 1; i < lines.length && i - to < max; i++) {
    if (inside(i)) to = i;
    else if (!(isBlank(lines[i]) && i + 1 < lines.length && inside(i + 1))) break;
  }
  return { from: start, to };
}

interface Level {
  item: ListItem;
  next: number;
  /** How far this item's children move because its number got wider or narrower. */
  shift: number;
}

function reindent(line: string, by: number): string {
  if (by === 0 || isBlank(line)) return line;
  const ws = /^[ \t]*/.exec(line)![0];
  return ' '.repeat(Math.max(0, width(ws) + by)) + line.slice(ws.length);
}

/**
 * Number the ordered items of a list in sequence. The first item of each list keeps its number, so
 * a list can start at 5; items in `fresh` (just moved or created) start at 1 when they come first.
 * Children move along when a number changes width (9. → 10.).
 */
export function renumber(lines: readonly string[], from: number, to: number, fresh: ReadonlySet<number> = new Set()): string[] {
  const out = lines.slice();
  const stack: Level[] = [];
  for (let i = from; i <= to; i++) {
    const line = lines[i];
    if (isBlank(line)) continue;
    const item = parseItem(line);
    const col = item ? item.col : indentCol(line);
    let sibling: Level | null = null;
    while (stack.length && !nestedIn(col, stack[stack.length - 1].item)) sibling = stack.pop()!;
    const shift = stack.reduce((n, l) => n + l.shift, 0);
    if (!item) {
      if (sibling) stack.length = 0; // plain text at this depth ends the list
      out[i] = reindent(line, shift);
      continue;
    }
    if (!item.ordered) {
      out[i] = reindent(line, shift);
      stack.push({ item, next: 0, shift: 0 });
      continue;
    }
    const follows = sibling?.item.ordered && sibling.item.marker.slice(-1) === item.marker.slice(-1);
    const n = follows ? sibling!.next : fresh.has(i) ? 1 : item.number;
    const marker = `${n}${item.marker.slice(-1)}`;
    out[i] = reindent(item.indent + marker + line.slice(item.indent.length + item.marker.length), shift);
    stack.push({ item, next: n + 1, shift: marker.length - item.marker.length });
  }
  return out;
}

export interface LevelInfo {
  /** 0 for a top-level item. */
  depth: number;
  /** How many ordered lists this one is inside, for 1. → a. → i. */
  orderedDepth: number;
}

/** Nesting of each item in from..to. */
export function levels(lines: readonly string[], from: number, to: number): Map<number, LevelInfo> {
  const out = new Map<number, LevelInfo>();
  const stack: ListItem[] = [];
  for (let i = from; i <= to; i++) {
    if (isBlank(lines[i])) continue;
    const item = parseItem(lines[i]);
    const col = item ? item.col : indentCol(lines[i]);
    while (stack.length && !nestedIn(col, stack[stack.length - 1])) stack.pop();
    if (!item) continue;
    out.set(i, { depth: stack.length, orderedDepth: stack.filter((s) => s.ordered).length });
    stack.push(item);
  }
  return out;
}

/** The label shown for a number: 1. 2. 3. → a. b. c. → i. ii. iii. → 1. again, like Word. */
export function orderedLabel(n: number, orderedDepth: number, delimiter = '.'): string {
  const style = orderedDepth % 3;
  if (style === 1 && n > 0) {
    let s = '';
    for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(97 + ((k - 1) % 26)) + s;
    return s + delimiter;
  }
  if (style === 2 && n > 0 && n < 4000) {
    const roman: Array<[number, string]> = [
      [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i'],
    ];
    let s = '';
    let k = n;
    for (const [v, r] of roman) while (k >= v) { s += r; k -= v; }
    return s + delimiter;
  }
  return n + delimiter;
}

/** The last line that belongs to the item at `i`: its children and continuation lines. */
function itemEnd(lines: readonly string[], i: number): number {
  const item = parseItem(lines[i])!;
  let end = i;
  for (let k = i + 1; k < lines.length; k++) {
    if (isBlank(lines[k])) continue;
    if (!nestedIn(parseItem(lines[k])?.col ?? indentCol(lines[k]), item)) break;
    end = k;
  }
  return end;
}

function withMarkerOf(line: string, model: ListItem): string {
  const it = parseItem(line)!;
  if (it.ordered === model.ordered) return line;
  const marker = model.ordered ? '1.' : model.marker;
  return it.indent + marker + ' ' + line.slice(it.indent.length + it.marker.length + it.gap.length);
}

function moveItems(lines: readonly string[], first: number, last: number, by: number, model: ListItem | null): string[] {
  const top = parseItem(lines[first])!;
  let end = last;
  for (let i = first; i <= last; i++) if (parseItem(lines[i])) end = Math.max(end, itemEnd(lines, i));
  const out = lines.slice();
  const fresh = new Set<number>();
  for (let i = first; i <= end; i++) {
    const it = parseItem(lines[i]);
    const before = it?.childCol;
    out[i] = reindent(lines[i], by);
    if (it && it.col === top.col && i <= last) {
      fresh.add(i);
      if (model) out[i] = withMarkerOf(out[i], model);
      // Changing `-` to `1.` moves the text: keep this item's children under it.
      const after = parseItem(out[i])!.childCol - by;
      if (after !== before) {
        const own = Math.min(itemEnd(lines, i), end);
        for (let k = i + 1; k <= own; k++) out[k] = reindent(lines[k], by + after - before!);
        i = own;
      }
    }
  }
  // Items that followed at the old level are now the first children of the moved one.
  const next = by < 0 ? lines.findIndex((l, i) => i > end && !isBlank(l)) : -1;
  if (next >= 0 && parseItem(lines[next])?.col === top.col) fresh.add(next);
  const block = listBlock(out, first)!;
  return renumber(out, block.from, block.to, fresh);
}

/** The first and last item lines in a..b, or null when the selection doesn't start in an item. */
function selectedItems(lines: readonly string[], a: number, b: number): [number, number] | null {
  if (!parseItem(lines[a])) return null;
  let last = a;
  for (let i = a; i <= b; i++) if (parseItem(lines[i])) last = i;
  return [a, last];
}

/** Tab: make the item (and everything in it) a child of the item above. Null when it can't be. */
export function indentItems(lines: readonly string[], a: number, b: number): string[] | null {
  const sel = selectedItems(lines, a, b);
  if (!sel) return null;
  const item = parseItem(lines[a])!;
  let above: ListItem | null = null;
  let child: ListItem | null = null;
  for (let i = a - 1; i >= 0; i--) {
    const it = parseItem(lines[i]);
    if (!it) {
      if (isBlank(lines[i]) ? i > 0 && isBlank(lines[i - 1]) : indentCol(lines[i]) < 2) break;
      continue;
    }
    if (nestedIn(it.col, item)) {
      if (!child || it.col <= child.col) child = it;
      continue;
    }
    if (nestedIn(item.col, it)) break; // that's the parent: this is already its first child
    above = it;
    break;
  }
  if (!above) return null;
  return moveItems(lines, sel[0], sel[1], above.childCol - item.col, child);
}

/** Shift+Tab: move the item up to its parent's level. Null at the top level. */
export function outdentItems(lines: readonly string[], a: number, b: number): string[] | null {
  const sel = selectedItems(lines, a, b);
  if (!sel) return null;
  const item = parseItem(lines[a])!;
  if (item.col === 0) return null;
  let parent: ListItem | null = null;
  for (let i = a - 1; i >= 0 && !parent; i--) {
    const it = parseItem(lines[i]);
    if (it ? nestedIn(item.col, it) : !isBlank(lines[i]) && indentCol(lines[i]) < 2) {
      if (!it) break;
      parent = it;
    }
  }
  return moveItems(lines, sel[0], sel[1], (parent?.col ?? 0) - item.col, parent);
}

export type EnterResult = { lines: string[]; line: number; at: number };

/** Enter inside an item. Null when the normal line break should happen. */
export function enterInList(lines: readonly string[], i: number, at: number): EnterResult | null {
  const item = parseItem(lines[i]);
  if (!item || at < item.textAt) return null;
  if (item.text.trim() === '') {
    // Enter on an empty item: step out one level, and leave the list at the top level.
    const out = outdentItems(lines, i, i);
    if (out) return { lines: out, line: i, at: out[i].length };
    const plain = lines.slice();
    plain[i] = '';
    const next = i + 1 < plain.length && listBlock(plain, i + 1);
    return { lines: next ? renumber(plain, next.from, next.to) : plain, line: i, at: 0 };
  }
  const line = lines[i];
  const marker = item.ordered ? `${item.number + 1}${item.marker.slice(-1)}` : item.marker;
  const head = item.indent + marker + (item.gap || ' ') + (item.box ? '[ ] ' : '');
  const out = lines.slice();
  out.splice(i, 1, line.slice(0, at).replace(/[ \t]+$/, (s) => (at === line.length ? s : '')), head + line.slice(at).replace(/^[ \t]+/, ''));
  const block = listBlock(out, i)!;
  const numbered = renumber(out, block.from, block.to);
  return { lines: numbered, line: i + 1, at: parseItem(numbered[i + 1])!.textAt };
}

/** Backspace right before an item's text: checkbox first, then one level out, then plain text. */
export function backspaceInList(lines: readonly string[], i: number, at: number): EnterResult | null {
  const item = parseItem(lines[i]);
  if (!item || at !== item.textAt) return null;
  if (item.box) {
    const out = lines.slice();
    out[i] = lines[i].slice(0, item.textAt - item.box.length) + item.text;
    return { lines: out, line: i, at: item.textAt - item.box.length };
  }
  const outdented = outdentItems(lines, i, i);
  if (outdented) return { lines: outdented, line: i, at: parseItem(outdented[i])!.textAt };
  const out = lines.slice();
  out[i] = item.text;
  const next = i + 1 < out.length && listBlock(out, i + 1);
  return { lines: next && next.from > i ? renumber(out, next.from, next.to) : out, line: i, at: 0 };
}

export type ListKind = 'bullet' | 'ordered' | 'task';
const kindOf = (it: ListItem): ListKind => (it.box ? 'task' : it.ordered ? 'ordered' : 'bullet');

/** Toolbar buttons: turn lines into this kind of list, or back into plain text if they all are. */
export function toggleList(lines: readonly string[], a: number, b: number, kind: ListKind): string[] {
  const targets: number[] = [];
  for (let i = a; i <= b; i++) if (!isBlank(lines[i]) || a === b) targets.push(i);
  const all = targets.length > 0 && targets.every((i) => { const it = parseItem(lines[i]); return it && kindOf(it) === kind; });
  const out = lines.slice();
  let n = 0;
  for (const i of targets) {
    const it = parseItem(lines[i]);
    if (all) {
      out[i] = it!.text;
      continue;
    }
    const indent = it ? it.indent : /^[ \t]*/.exec(lines[i])![0];
    const text = it ? it.text : lines[i].slice(indent.length).replace(/^#{1,6}[ \t]+/, '');
    if (!it || it.col === 0) n++;
    // A numbered item keeps its number when it becomes a checkbox.
    out[i] = indent + (kind === 'ordered' ? `${it && it.col > 0 ? 1 : n}. ` : kind === 'task' ? (it?.ordered ? `${it.marker} [ ] ` : '- [ ] ') : '- ') + text;
  }
  if (all) return out;
  const fresh = new Set(targets);
  for (const i of targets) {
    const block = listBlock(out, i);
    if (block) return renumber(out, block.from, block.to, fresh);
  }
  return out;
}

/** Ctrl+Enter: check or uncheck; lines that aren't checkboxes become unchecked ones. */
export function toggleChecks(lines: readonly string[], a: number, b: number): string[] {
  const targets: number[] = [];
  for (let i = a; i <= b; i++) if (!isBlank(lines[i]) || a === b) targets.push(i);
  const items = targets.map((i) => parseItem(lines[i]));
  if (!items.every((it) => it?.box)) {
    const out = lines.slice();
    targets.forEach((i, k) => {
      const it = items[k];
      if (it?.box) return;
      if (it) out[i] = lines[i].slice(0, it.textAt) + (it.gap ? '' : ' ') + '[ ] ' + it.text;
      else out[i] = toggleList([lines[i]], 0, 0, 'task')[0];
    });
    return out;
  }
  const check = !items.every((it) => it!.checked);
  const out = lines.slice();
  for (const i of targets) out[i] = setChecked(lines[i], check);
  return out;
}

export function setChecked(line: string, checked: boolean): string {
  const it = parseItem(line);
  if (!it?.box) return line;
  const at = it.textAt - it.box.length;
  return `${line.slice(0, at)}[${checked ? 'x' : ' '}]${line.slice(at + 3)}`;
}

/** `- `, `1. ` or `[] ` typed in an empty item changes what kind of item it is. */
export function changeKind(before: string): string | null {
  const item = parseItem(before);
  if (!item || !item.gap) return null;
  const typed = item.text;
  if (/^[-*+]$/.test(typed)) return `${item.indent}${typed} `;
  if (/^1[.)]$/.test(typed)) return `${item.indent}${typed} `;
  return null;
}

/** Text typed before a space that makes a checkbox: `[]`, `[ ]`, `[x]`, `-[]`, `- []`, `1. []`. */
export function checkboxShortcut(before: string): string | null {
  const m = /^([ \t]*)(?:([-*+])[ \t]*|(\d{1,9}[.)])[ \t]+)?\[([ xX]?)\]$/.exec(before);
  if (!m) return null;
  return `${m[1]}${m[2] ?? m[3] ?? '-'} [${/x/i.test(m[4]) ? 'x' : ' '}] `;
}
