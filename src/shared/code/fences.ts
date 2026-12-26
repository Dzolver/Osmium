/** Code blocks (``` or ~~~) of a note. Pure; the same rules as maskCodeRegions. */
export interface Fence {
  /** From the start of the opening line to the end of the closing one (or of the text). */
  from: number;
  to: number;
  /** End of the opening line. */
  headTo: number;
  /** What stands behind the opening marks: "cpp". */
  info: string;
  marks: string;
  /** Start of the closing line, or -1 when the block was never closed. */
  footFrom: number;
}

export function codeFences(text: string): Fence[] {
  if (!text.includes('```') && !text.includes('~~~')) return [];
  const out: Fence[] = [];
  const re = /^([ \t]*)(`{3,}|~{3,})([^\r\n]*)/gm;
  let open: Fence | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const end = m.index + m[0].length;
    if (!open) {
      // "```x```" on one line is inline code.
      if (m[2][0] === '`' && m[3].includes('`')) continue;
      open = { from: m.index, to: text.length, headTo: end, info: m[3].trim(), marks: m[2], footFrom: -1 };
      out.push(open);
    } else if (m[2][0] === open.marks[0] && m[2].length >= open.marks.length && m[3].trim() === '') {
      open.footFrom = m.index;
      open.to = end;
      open = null;
    }
  }
  return out;
}

/** The block a position belongs to. */
export function fenceAt(fences: readonly Fence[], pos: number): Fence | null {
  let lo = 0;
  let hi = fences.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const f = fences[mid];
    if (pos < f.from) hi = mid - 1;
    else if (pos > f.to) lo = mid + 1;
    else return f;
  }
  return null;
}
