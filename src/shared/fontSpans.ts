/**
 * Fonts for a piece of text inside a note: `<span data-font="cinzel">words</span>`.
 * The value is a bundled font id or an installed font name; it is resolved through the font
 * catalog when rendering, so notes never carry raw CSS.
 */

export const FONT_SPAN_CLOSE = '</span>';

export function fontSpanOpen(font: string): string {
  return `<span data-font="${font.replace(/["<>]/g, '')}">`;
}

export interface FontSpanMatch {
  font: string;
  openFrom: number;
  innerFrom: number;
  innerTo: number;
  closeTo: number;
}

/** Find font spans on one line, matching each with its balancing </span> (inner spans allowed). */
export function findFontSpans(line: string): FontSpanMatch[] {
  const out: FontSpanMatch[] = [];
  const open = /<span data-font="([^"<>]{1,60})">/g;
  let m: RegExpExecArray | null;
  while ((m = open.exec(line)) !== null) {
    const innerFrom = m.index + m[0].length;
    const tag = /<span\b[^>]*>|<\/span>/g;
    tag.lastIndex = innerFrom;
    let depth = 1;
    let t: RegExpExecArray | null;
    while ((t = tag.exec(line)) !== null) {
      depth += t[0] === '</span>' ? -1 : 1;
      if (depth === 0) {
        out.push({ font: m[1], openFrom: m.index, innerFrom, innerTo: t.index, closeTo: t.index + t[0].length });
        break;
      }
    }
  }
  return out;
}

/** Remove font spans that fully cover `text` (used for "Remove font"). */
export function stripFontSpans(text: string): string {
  let out = text;
  for (;;) {
    const spans = findFontSpans(out);
    if (spans.length === 0) return out;
    const s = spans[0];
    out = out.slice(0, s.openFrom) + out.slice(s.innerFrom, s.innerTo) + out.slice(s.closeTo);
  }
}
