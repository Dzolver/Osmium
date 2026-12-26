/** Just enough XML for spreadsheet files: fast on large sheets, no DOM needed (runs in a worker). */

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const unescapeXml = (s: string) =>
  s.includes('&')
    ? s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (all, e: string) => {
        if (e[0] !== '#') return NAMED[e] ?? all;
        const n = e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
        return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
      })
    : s;
export const escapeXml = (s: string) =>
  // Characters XML can't hold at all are left out.
  // eslint-disable-next-line no-control-regex
  s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;'));

export type Attrs = Record<string, string>;
export function attrsOf(tag: string): Attrs {
  const out: Attrs = {};
  const re = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tag))) out[m[1]] = unescapeXml(m[2] ?? m[3]);
  return out;
}

export interface XmlNode {
  /** Without a namespace prefix. */
  name: string;
  attrs: Attrs;
  children: XmlNode[];
  text: string;
  /** The element as written in the file. */
  start: number;
  end: number;
}

/** Read a small part (styles, workbook…) into a tree. */
export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: '', attrs: {}, children: [], text: '', start: 0, end: xml.length };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!(?!-)[^>]*>|<(\/?)([\w:.-]+)([^>]*?)(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1];
    const [, cdata, closing, tag, attrs, empty, text] = m;
    if (cdata !== undefined) top.text += cdata;
    else if (text !== undefined) top.text += unescapeXml(text);
    else if (tag && closing) {
      if (stack.length > 1) stack.pop()!.end = re.lastIndex;
    } else if (tag) {
      const node: XmlNode = { name: tag.slice(tag.indexOf(':') + 1), attrs: attrs.trim() ? attrsOf(attrs) : {}, children: [], text: '', start: m.index, end: re.lastIndex };
      top.children.push(node);
      if (!empty) stack.push(node);
      if (stack.length > 200) throw new Error('The file is nested too deeply.');
    }
  }
  return root;
}

export const child = (n: XmlNode | undefined, name: string) => n?.children.find((c) => c.name === name);
export const kids = (n: XmlNode | undefined, name: string) => n?.children.filter((c) => c.name === name) ?? [];

/** Where a top-level element of a sheet starts and ends. Skips over the cells quickly. */
export function findElement(xml: string, name: string, from = 0): { start: number; end: number; open: string } | null {
  const re = new RegExp(`<(?:\\w+:)?${name}(?=[\\s/>])[^>]*>`, 'g');
  re.lastIndex = from;
  const m = re.exec(xml);
  if (!m) return null;
  if (m[0].endsWith('/>')) return { start: m.index, end: re.lastIndex, open: m[0] };
  const prefix = /^<(\w+:)?/.exec(m[0])![1] ?? '';
  const close = `</${prefix}${name}>`;
  const at = xml.indexOf(close, re.lastIndex);
  return { start: m.index, end: at < 0 ? xml.length : at + close.length, open: m[0] };
}
