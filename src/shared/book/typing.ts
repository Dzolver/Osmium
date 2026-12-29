/** What Enter, Backspace and quotes do while writing a chapter (0.33). Pure, on plain text. */

export interface TextEdit {
  from: number;
  to: number;
  insert: string;
  cursor: number;
}
export type EnterResult = ({ kind: 'paragraph' | 'break' } & TextEdit) | ({ kind: 'chapter'; rest: string } & TextEdit) | null;

const BREAK = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
/** Lists, quotes, headings, tables and code have an Enter of their own. */
const OWN = /^\s*(?:[-*+]\s|\d+[.)]\s|>|\||```|~~~|:::|@@|#{1,6}\s)/;

/**
 * Enter starts a paragraph. Again on the empty line: a section break. Again after that: a new
 * chapter, which takes the text behind the cursor with it. `start` is where the visible text begins.
 */
export function enterKey(text: string, at: number, start = 0): EnterResult {
  const from = text.lastIndexOf('\n', at - 1) + 1;
  const nl = text.indexOf('\n', at);
  const end = nl < 0 ? text.length : nl;
  const line = text.slice(Math.max(from, start), end);
  if (line.trim()) {
    if (OWN.test(line)) return null;
    const left = text.slice(Math.max(from, start), at);
    // Without spaces left at the end of one paragraph or the start of the next
    const a = at - (/[ \t]*$/.exec(left)![0].length);
    const b = at + /^[ \t]*/.exec(text.slice(at, end))![0].length;
    // At the end of a paragraph with an empty line below, one new line is enough.
    const insert = '\n\n';
    return { kind: 'paragraph', from: a, to: b, insert, cursor: a + insert.length };
  }
  const before = text.slice(start, at).replace(/\s+$/, '');
  if (!before) return null;
  const last = before.slice(before.lastIndexOf('\n') + 1);
  const rest = text.slice(at).replace(/^\s+/, '');
  if (BREAK.test(last)) {
    const kept = before.slice(0, before.length - last.length).replace(/\s+$/, '');
    // A break at the very start separates nothing.
    if (!kept) return null;
    return { kind: 'chapter', from: start + kept.length, to: text.length, insert: '\n', cursor: start + kept.length, rest };
  }
  if (OWN.test(last)) return null;
  const insert = '\n\n---\n\n';
  return { kind: 'break', from: start + before.length, to: text.length - rest.length, insert, cursor: start + before.length + insert.length };
}

/** Backspace at the start of a paragraph joins it to the one before; after a section break it takes the break away. */
export function backspaceKey(text: string, at: number, start = 0): TextEdit | null {
  if (at <= start || text[at - 1] !== '\n') return null;
  const before = text.slice(start, at).replace(/\s+$/, '');
  if (!before || at - (start + before.length) < 2) return null;
  const last = before.slice(before.lastIndexOf('\n') + 1);
  if (BREAK.test(last)) {
    const kept = before.slice(0, before.length - last.length).replace(/\s+$/, '');
    const insert = kept ? '\n\n' : '';
    return { from: start + kept.length, to: at, insert, cursor: start + kept.length + insert.length };
  }
  const rest = text.slice(at, at + 1);
  const insert = rest && !/\s/.test(rest) && /[\p{L}\p{N}.,;:!?”’"')]$/u.test(before) ? ' ' : '';
  return { from: start + before.length, to: at, insert, cursor: start + before.length + insert.length };
}

/** Curly quotes, long dashes and ellipses while typing. Null: type it as it is. */
export function smartTyping(before: string, typed: string): { back: number; insert: string } | null {
  if (typed === '"' || typed === "'") {
    const opens = !before || /[\s([{“‘—–-]$/u.test(before);
    // '90s and the like need the other one, which is easily put in by hand.
    return { back: 0, insert: typed === '"' ? (opens ? '“' : '”') : opens ? '‘' : '’' };
  }
  if (typed === '.' && /(?:^|[^.])\.\.$/.test(before)) return { back: 2, insert: '…' };
  if (typed !== '-' && typed.length === 1 && /[^-\n]--$/.test(before) && !/<!--$/.test(before)) return { back: 2, insert: `—${typed}` };
  return null;
}
