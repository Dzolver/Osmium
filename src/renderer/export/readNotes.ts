/** Turns notes, as the reading view shows them, into the blocks an export is written from (0.32). */
import type { ParsedNote, VaultEntry } from '../../shared/types';
import type { Block, Inline, Picture, PictureRun, TableCell, TextRun } from '../../shared/export/book';
import { isPicture, textOf } from '../../shared/export/book';
import { createTargetResolver, renderMarkdownToHtml } from '../components/Editor/markdownRender';

export interface NoteReader {
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  leaveOutTags: boolean;
  /** Loads a picture of the vault; null when it can't be read. */
  picture: (src: string) => Promise<Picture | null>;
  /** What stands in the place of a sheet or map. */
  shown: (path: string, target: string) => Promise<Block[]>;
}

type Look = Omit<TextRun, 'text'>;

const BLOCKS = new Set('P DIV H1 H2 H3 H4 H5 H6 UL OL LI BLOCKQUOTE PRE TABLE HR SECTION ARTICLE HEADER FOOTER MAIN ASIDE FIGURE FIGCAPTION DL DT DD DETAILS SUMMARY CENTER ADDRESS'.split(' '));
const isBlock = (n: Node): boolean => n.nodeType === 1 && (BLOCKS.has((n as Element).tagName) || [...(n as Element).children].some((c) => BLOCKS.has(c.tagName)));

/** Colors picked on a dark screen are darkened until they can be read on white paper. */
export function paperColor(css: string): string | undefined {
  let rgb: number[] | null = null;
  const m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?/.exec(css);
  if (m) rgb = m[4] === '0' ? null : [Number(m[1]), Number(m[2]), Number(m[3])];
  const h = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(css.trim())?.[1];
  if (h) rgb = (h.length === 3 ? [...h].map((c) => c + c) : h.match(/../g)!).map((c) => parseInt(c, 16));
  if (!rgb) return undefined;
  const light = (c: number[]) => {
    const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  let c = rgb;
  for (let i = 0; i < 20 && 1.05 / (light(c) + 0.05) < 4; i++) c = c.map((v) => v * 0.88);
  return `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

/** Spaces as a browser shows them: runs of them are one, none at the ends or around line breaks. */
function tidy(runs: Inline[]): Inline[] {
  const out: Inline[] = [];
  let space = true;
  for (const r of runs) {
    if (isPicture(r)) {
      out.push(r);
      space = false;
      continue;
    }
    let text = '';
    for (const c of r.text.replace(/[ \t\r\f]*\n[ \t\r\f]*/g, '\n')) {
      if (c === ' ' || c === '\t') {
        if (!space) text += ' ';
        space = true;
      } else {
        text += c;
        space = c === '\n';
      }
    }
    if (text) out.push({ ...r, text });
  }
  while (out.length) {
    const last = out[out.length - 1];
    if (isPicture(last)) break;
    last.text = last.text.replace(/\s+$/, '');
    if (last.text) break;
    out.pop();
  }
  return out;
}

export async function readNoteBlocks(content: string, reader: NoteReader): Promise<Block[]> {
  const root = document.implementation.createHTMLDocument('').body;
  root.innerHTML = renderMarkdownToHtml(content, reader.entries, reader.notes);
  const resolve = createTargetResolver(reader.entries);

  const pictureOf = async (img: Element): Promise<PictureRun | TextRun | null> => {
    const alt = img.getAttribute('alt') ?? '';
    const src = img.getAttribute('src') ?? '';
    const pic = src ? await reader.picture(src) : null;
    if (!pic) return alt ? { text: `[${alt}]`, i: true } : null;
    const wrap = img.closest<HTMLElement>('.osm-img');
    const width = wrap?.style.width || (img as HTMLElement).style.width || img.getAttribute('width') || '';
    const n = parseFloat(width);
    return { picture: pic.id, alt, ...(n > 0 ? (width.includes('%') ? { share: Math.min(1, n / 100) } : { px: n }) : {}) };
  };

  const inline = async (node: Node, look: Look, pre = false): Promise<Inline[]> => {
    if (node.nodeType === 3) {
      // Line breaks in the source are spaces; the ones to keep are <br>.
      const text = pre ? node.nodeValue! : node.nodeValue!.replace(/\s*\n\s*/g, ' ');
      return text ? [{ ...look, text }] : [];
    }
    if (node.nodeType !== 1) return [];
    const el = node as HTMLElement;
    const next: Look = { ...look };
    switch (el.tagName) {
      case 'BR':
        return [{ ...look, text: '\n' }];
      case 'IMG': {
        const p = await pictureOf(el);
        return p ? [p] : [];
      }
      case 'AUDIO': case 'VIDEO': case 'INPUT': case 'BUTTON': case 'SELECT': case 'TEXTAREA':
        return [];
      case 'STRONG': case 'B': case 'TH': next.b = true; break;
      case 'EM': case 'I': case 'CITE': case 'DFN': next.i = true; break;
      case 'U': case 'INS': next.u = true; break;
      case 'S': case 'DEL': case 'STRIKE': next.s = true; break;
      case 'CODE': case 'KBD': case 'SAMP': case 'TT': next.code = true; break;
      case 'SUP': next.sup = true; break;
      case 'SUB': next.sub = true; break;
      case 'MARK': next.back = '#fff1a8'; break;
      case 'A': {
        if (el.classList.contains('wikilink')) {
          const target = el.dataset.target ?? '';
          const heading = el.dataset.heading || undefined;
          const to = target ? resolve(target) : null;
          if (to?.kind === 'markdown') next.note = { path: to.path, heading };
          else if (!target && heading) next.note = { path: '', heading };
        } else {
          const href = el.getAttribute('href') ?? '';
          if (/^(https?|mailto):/i.test(href)) next.href = href;
        }
        break;
      }
    }
    if (el.classList.contains('tag-pill') && reader.leaveOutTags) {
      // In the middle of a sentence a tag is a word of it: "sailed to #location/old-harbor at dawn".
      const word = (el.dataset.osmiumTag ?? '').split('/').pop()!.replace(/[-_]+/g, ' ');
      return [{ ...look, text: word, tag: true } as TextRun & { tag?: boolean }];
    }
    if (el.style.color) next.color = paperColor(el.style.color);
    if (el.style.backgroundColor) next.back = paperBack(el.style.backgroundColor);
    if (el.dataset.font) next.font = /^\s*["']?([^,"']+)/.exec(el.style.fontFamily)?.[1];
    if (el.style.fontWeight && (Number(el.style.fontWeight) >= 600 || el.style.fontWeight === 'bold')) next.b = true;
    if (el.style.fontStyle === 'italic') next.i = true;
    const out: Inline[] = [];
    for (const c of [...el.childNodes]) out.push(...(await inline(c, next, pre)));
    return out;
  };

  /** A paragraph: its text, and pictures that stand beside or below it as blocks of their own. */
  const paragraph = async (nodes: Node[], align?: 'left' | 'center' | 'right'): Promise<Block[]> => {
    const floats: Block[] = [];
    const alone: Block[] = [];
    let runs: Inline[] = [];
    const out: Block[] = [];
    const flush = () => {
      const cleaned = withoutTags(tidy(runs));
      runs = [];
      if (cleaned.length) out.push({ t: 'p', runs: cleaned, ...(align ? { align } : {}) });
      out.push(...alone.splice(0));
    };
    for (const n of nodes) {
      const wrap = n.nodeType === 1 && (n as Element).classList.contains('osm-img') ? (n as HTMLElement) : null;
      if (wrap && !wrap.classList.contains('osm-img-inline')) {
        const img = wrap.querySelector('img');
        const run = img && (await pictureOf(img));
        if (!run) continue;
        if (!isPicture(run)) {
          runs.push(run);
          continue;
        }
        const side = wrap.classList.contains('osm-img-left') ? 'left' : wrap.classList.contains('osm-img-right') ? 'right' : null;
        if (side) floats.push({ t: 'picture', run, align: side, float: true });
        else {
          flush();
          out.push({ t: 'picture', run, align: wrap.classList.contains('osm-img-center') ? 'center' : 'left' });
        }
        continue;
      }
      runs.push(...(await inline(n, {})));
    }
    flush();
    // A plain Markdown picture alone in its paragraph
    const only = out.length === 1 && out[0].t === 'p' && out[0].runs.length === 1 && isPicture(out[0].runs[0]) ? out[0].runs[0] : null;
    return [...floats, ...(only ? [{ t: 'picture' as const, run: only, align: align ?? ('left' as const) }] : out)];
  };

  const withoutTags = (runs: Inline[]): Inline[] => {
    const isTag = (r: Inline) => !isPicture(r) && 'tag' in r;
    if (!runs.some(isTag)) return runs;
    const blank = (r: Inline) => !isPicture(r) && /^[\s,;·|]*$/.test(r.text);
    let end = runs.length;
    while (end > 0 && (isTag(runs[end - 1]) || blank(runs[end - 1]))) end--;
    let start = 0;
    while (start < end && (isTag(runs[start]) || blank(runs[start]))) start++;
    return tidy(runs.slice(start, end).map((r) => {
      const { tag: _tag, ...rest } = r as TextRun & { tag?: boolean };
      return rest as Inline;
    }));
  };

  const alignOf = (el: HTMLElement) => (['center', 'right'].includes(el.style.textAlign || el.getAttribute('align') || '') ? ((el.style.textAlign || el.getAttribute('align')) as 'center' | 'right') : undefined);

  const children = async (parent: Node, align?: 'left' | 'center' | 'right'): Promise<Block[]> => {
    const out: Block[] = [];
    let loose: Node[] = [];
    const flush = async () => {
      if (loose.length) out.push(...(await paragraph(loose, align)));
      loose = [];
    };
    for (const n of [...parent.childNodes]) {
      if (!isBlock(n)) {
        loose.push(n);
        continue;
      }
      await flush();
      out.push(...(await block(n as HTMLElement, align)));
    }
    await flush();
    return out;
  };

  const block = async (el: HTMLElement, inherited?: 'left' | 'center' | 'right'): Promise<Block[]> => {
    const align = el.tagName === 'CENTER' ? 'center' : (alignOf(el) ?? inherited);
    if (el.classList.contains('sheet-slot')) return reader.shown(el.dataset.sheetPath ?? '', el.dataset.sheetTarget ?? '');
    if (el.classList.contains('osmium-pagebreak-divider')) return [{ t: 'page' }];
    if (el.classList.contains('osm-ms-life')) return [{ t: 'p', kind: 'small', runs: tidy(await inline(el, {})) }];
    if (el.classList.contains('osm-ms-card-head')) {
      const date = el.querySelector('.osm-ms-date')?.textContent ?? '';
      const title = el.querySelector('.osm-ms-title')?.textContent ?? '';
      return [{ t: 'p', kind: 'milestone', runs: [{ text: title ? `${date} – ${title}` : date }] }];
    }
    if (el.classList.contains('osmium-columns-grid')) {
      const cols: Block[][] = [];
      for (const c of [...el.children]) cols.push(await children(c));
      return [{ t: 'columns', cols }];
    }
    if (el.classList.contains('embed-card')) return [{ t: 'card', blocks: await children(el) }];
    switch (el.tagName) {
      case 'H1': case 'H2': case 'H3': case 'H4': case 'H5': case 'H6': {
        const runs = withoutTags(tidy(await inlineAll(el)));
        return runs.length ? [{ t: 'h', level: Number(el.tagName[1]), runs }] : [];
      }
      case 'P': case 'SUMMARY': case 'FIGCAPTION': case 'DT':
        return paragraph([...el.childNodes], align);
      case 'HR':
        return [{ t: 'line' }];
      case 'PRE':
        return [{ t: 'code', text: el.textContent ?? '' }];
      case 'BLOCKQUOTE':
        return [{ t: 'quote', blocks: await children(el) }];
      case 'UL': case 'OL': {
        const items: Array<{ check?: boolean; blocks: Block[] }> = [];
        for (const li of [...el.children]) {
          const box = li.querySelector<HTMLInputElement>(':scope > input[type="checkbox"], :scope > p:first-child > input[type="checkbox"]');
          items.push({ ...(box ? { check: box.hasAttribute('checked') } : {}), blocks: await children(li) });
        }
        return items.length ? [{ t: 'list', ordered: el.tagName === 'OL', start: Number(el.getAttribute('start') ?? 1) || 0, items }] : [];
      }
      case 'TABLE': {
        const rows: TableCell[][] = [];
        for (const tr of [...el.querySelectorAll('tr')]) {
          const row: TableCell[] = [];
          for (const c of [...tr.children] as HTMLTableCellElement[]) {
            const a = c.getAttribute('align') || c.style.textAlign;
            row.push({
              runs: withoutTags(tidy(await inlineAll(c))),
              ...(c.tagName === 'TH' ? { head: true } : {}),
              ...(a === 'center' || a === 'right' ? { align: a } : {}),
              ...(c.colSpan > 1 ? { cols: c.colSpan } : {}),
              ...(c.rowSpan > 1 ? { rows: c.rowSpan } : {}),
            });
          }
          if (row.length) rows.push(row);
        }
        return rows.length ? [{ t: 'table', rows }] : [];
      }
      default:
        return children(el, align);
    }
  };
  const inlineAll = async (el: Element): Promise<Inline[]> => {
    const out: Inline[] = [];
    for (const c of [...el.childNodes]) out.push(...(await inline(c, {})));
    return out;
  };

  const blocks = await children(root);
  // Relations and properties: `allied:: [[The Guild]]` reads as "allied: The Guild"
  for (const b of blocks)
    if (b.t === 'p')
      b.runs.forEach((r, i) => {
        const prev = b.runs[i - 1];
        if (isPicture(r) || (prev && (isPicture(prev) || !prev.text.endsWith('\n')))) return;
        if (/^\p{L}[\p{L}\p{N} _-]{0,40}::\s/u.test(r.text)) r.text = r.text.replace(/::\s*/, ': ');
      });
  return blocks.filter((b) => b.t !== 'p' || b.runs.some((r) => isPicture(r) || r.text.trim()) || textOf(b.runs));
}

const paperBack = (css: string): string | undefined => {
  const m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?/.exec(css);
  if (!m) return /^#[0-9a-f]{6}$/i.test(css) ? css : undefined;
  const a = m[4] === undefined ? 1 : Number(m[4]);
  if (a === 0) return undefined;
  return `#${[1, 2, 3].map((k) => Math.round(Number(m[k]) * a + 255 * (1 - a)).toString(16).padStart(2, '0')).join('')}`;
};
