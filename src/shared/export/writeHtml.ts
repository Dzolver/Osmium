/** Writes an export as HTML: for the PDF, for a web page, and the chapters of an EPUB (as XHTML). */
import { cleanText, isPicture, paperOf, type Block, type Chapter, type ExportBook, type Inline, type PictureRun } from './book';
import { fitTable, leadOf, pageRoom, TABLE_TEXT, turns, within, type Room } from './fitTable';

export const esc = (s: string): string => cleanText(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface HtmlTarget {
  /** Address of a picture. */
  picture: (id: string) => string;
  /** Address of a place inside the export ("#n2-1"). */
  place: (href: string) => string;
  /** Room for tables. */
  room: Room;
  /** Tables that are too wide can be scrolled instead of broken. */
  scroll?: boolean;
}

const color = (c: string | undefined) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c : null);

function pictureHtml(r: PictureRun, book: ExportBook, to: HtmlTarget, block = false): string {
  const pic = book.pictures.get(r.picture);
  if (!pic) return r.alt ? `<em>${esc(r.alt)}</em>` : '';
  const width = r.share ? `${Math.round(r.share * 1000) / 10}%` : r.px ? `${Math.round(r.px)}px` : '';
  return `<img src="${esc(to.picture(r.picture))}" alt="${esc(r.alt)}"${width ? ` style="width:${width}"` : ''}${block ? '' : ' class="inline"'}/>`;
}

export function runsHtml(runs: Inline[], book: ExportBook, to: HtmlTarget): string {
  return runs
    .map((r) => {
      if (isPicture(r)) return pictureHtml(r, book, to);
      let h = esc(r.text).replace(/\n/g, '<br/>');
      if (!h) return '';
      if (r.code) h = `<code>${h}</code>`;
      if (r.b) h = `<strong>${h}</strong>`;
      if (r.i) h = `<em>${h}</em>`;
      if (r.u) h = `<u>${h}</u>`;
      if (r.s) h = `<s>${h}</s>`;
      if (r.sup) h = `<sup>${h}</sup>`;
      if (r.sub) h = `<sub>${h}</sub>`;
      const style = [color(r.color) && `color:${r.color}`, color(r.back) && `background-color:${r.back}`, r.font && `font-family:'${r.font.replace(/[^\p{L}\p{N} -]/gu, '')}'`].filter(Boolean).join(';');
      if (style) h = `<span style="${esc(style)}">${h}</span>`;
      if (r.href) h = `<a href="${esc(r.href.startsWith('#') ? to.place(r.href) : r.href)}">${h}</a>`;
      return h;
    })
    .join('');
}

export function blocksHtml(blocks: Block[], book: ExportBook, to: HtmlTarget, under = 0): string {
  const go = (b: Block[], less = 0, parts = 1) => blocksHtml(b, book, { ...to, room: within(to.room, less, parts) }, under);
  const inner = (runs: Inline[]) => runsHtml(runs, book, to);
  return blocks
    .map((b): string => {
      switch (b.t) {
        case 'h': {
          const n = Math.min(6, b.level + under);
          return `<h${n}${b.id ? ` id="${b.id}"` : ''}>${inner(b.runs)}</h${n}>`;
        }
        case 'p':
          return `<p${b.kind ? ` class="${b.kind}"` : ''}${b.align && b.align !== 'left' ? ` style="text-align:${b.align}"` : ''}>${inner(b.runs)}</p>`;
        case 'list': {
          const tag = b.ordered ? 'ol' : 'ul';
          const items = b.items
            .map((i) => {
              const mark = i.check === undefined ? '' : `<span class="check">${i.check ? '☑' : '☐'}</span> `;
              // One paragraph alone needs no paragraph of its own.
              const [first, ...more] = i.blocks;
              return `<li${mark ? ' class="checked"' : ''}>${mark}${first?.t === 'p' ? inner(first.runs) + go(more, 1.6) : go(i.blocks, 1.6)}</li>`;
            })
            .join('');
          return `<${tag}${b.ordered && b.start !== 1 ? ` start="${b.start}"` : ''}>${items}</${tag}>`;
        }
        case 'quote':
          return `<blockquote>${go(b.blocks, 1.3)}</blockquote>`;
        case 'code':
          return `<pre><code>${esc(b.text)}</code></pre>`;
        case 'table': {
          const row = (r: (typeof b.rows)[number]) =>
            `<tr>${r
              .map((c) => {
                const tag = c.head ? 'th' : 'td';
                const style = [c.align && `text-align:${c.align}`, color(c.fill) && `background-color:${c.fill}`].filter(Boolean).join(';');
                return `<${tag}${c.cols && c.cols > 1 ? ` colspan="${c.cols}"` : ''}${c.rows && c.rows > 1 ? ` rowspan="${c.rows}"` : ''}${style ? ` style="${style}"` : ''}>${inner(c.runs)}</${tag}>`;
              })
              .join('')}</tr>`;
          const head = b.rows[0]?.length && b.rows[0].every((c) => c.head) ? 1 : 0;
          const fit = fitTable(b.rows, to.room);
          const rolls = to.scroll && fit.tight;
          const all = fit.widths.reduce((n, w) => n + w, 0);
          const size = fit.scale < 1 && !rolls ? ` style="font-size:${Math.round(fit.scale * TABLE_TEXT * 1000) / 1000}em"` : '';
          const cols = fit.full && !rolls ? `<colgroup>${fit.widths.map((w) => `<col style="width:${Math.round((w / all) * 10000) / 100}%"/>`).join('')}</colgroup>` : '';
          const [open, end] = rolls ? ['<div class="rolls">', '</div>'] : ['', ''];
          return `${open}<table${cols ? ' class="full"' : ''}${size}>${cols}${head ? `<thead>${row(b.rows[0])}</thead>` : ''}<tbody>${b.rows.slice(head).map(row).join('')}</tbody></table>${b.note ? `<p class="small">${esc(b.note)}</p>` : ''}${end}`;
        }
        case 'picture':
          return `<div class="picture ${b.float ? `float-${b.align}` : b.align}"${b.float && b.run.px ? ` style="width:${Math.round(b.run.px)}px"` : b.float && b.run.share ? ` style="width:${b.run.share * 100}%"` : ''}>${pictureHtml(b.float ? { ...b.run, px: undefined, share: 1 } : b.run, book, to, true)}</div>`;
        case 'columns':
          return `<div class="columns">${b.cols.map((c) => `<div>${go(c, 1.6 * (b.cols.length - 1), b.cols.length)}</div>`).join('')}</div>`;
        case 'card':
          return `<div class="card">${go(b.blocks, 2.3)}</div>`;
        case 'line':
          return '<hr/>';
        case 'page':
          return '<div class="page"></div>';
      }
    })
    .join('\n');
}

export const chapterHtml = (c: Chapter, book: ExportBook, to: HtmlTarget): string => {
  const n = Math.min(3, c.level);
  const title = `<h${n} class="title">${esc(c.title)}</h${n}>`;
  // Wide tables have pages on their side, together with what introduces them.
  const parts: string[] = [];
  let from = 0;
  let whole = false;
  c.blocks.forEach((b, i) => {
    if (!turns(b, to.room)) return;
    const lead = leadOf(c.blocks.slice(from), i - from);
    const start = i - lead.count;
    const first = from === 0 && lead.title;
    whole ||= first;
    parts.push(blocksHtml(c.blocks.slice(from, start), book, to, n), `<div class="turned">${first ? title : ''}${blocksHtml(c.blocks.slice(start, i + 1), book, to, n)}</div>`);
    from = i + 1;
  });
  parts.push(blocksHtml(c.blocks.slice(from), book, to, n));
  return `<section class="${c.part ? 'part' : 'chapter'}" id="${c.id}">${whole ? '' : `${title}\n`}${parts.filter(Boolean).join('\n')}</section>`;
};

export const contentsHtml = (book: ExportBook, place: (href: string) => string, pages?: Map<string, number>): string =>
  book.chapters
    .map((c) => `<p class="toc toc-${Math.min(4, c.level)}${c.part ? ' toc-part' : ''}"><a href="${esc(place(`#${c.id}`))}"><span>${esc(c.title)}</span>${pages ? `<i>${pages.get(c.id) ?? ''}</i>` : ''}</a></p>`)
    .join('\n');

/** Styles all HTML formats share. */
export function bookCss(book: ExportBook & { spacing?: number }): string {
  const novel = book.look === 'novel';
  const manuscript = book.look === 'manuscript';
  const heads = manuscript ? 'inherit' : `${book.font.stack}`;
  return `
body { font-family: ${book.font.stack}; line-height: ${book.spacing ?? (manuscript ? 2 : novel ? 1.45 : 1.55)}; color: #1b1b1b; background: #fff; overflow-wrap: break-word; }
h1, h2, h3, h4, h5, h6 { font-family: ${heads}; line-height: 1.25; margin: 1.5em 0 0.5em; break-after: avoid; page-break-after: avoid; font-weight: ${manuscript ? 400 : 700}; }
h1 { font-size: 1.9em; } h2 { font-size: 1.5em; } h3 { font-size: 1.25em; } h4 { font-size: 1.1em; } h5, h6 { font-size: 1em; }
.title { margin-top: 0; }
p { margin: 0 0 ${novel || manuscript ? '0' : '0.75em'}; orphans: 2; widows: 2; }
${
  novel || manuscript
    ? `.chapter > p + p, .chapter > blockquote p + p { text-indent: ${manuscript ? '0.5in' : '1.3em'}; }
.chapter > p.milestone, .chapter > p.small { text-indent: 0; }
.chapter > p { ${novel ? 'text-align: justify; hyphens: auto;' : ''} }
.title { text-align: center; font-weight: 400; font-size: ${manuscript ? '1em' : '1.7em'}; margin: ${manuscript ? '33vh 0 2em' : '18vh 0 2.2em'}; }
.chapter > hr { border: 0; text-align: center; margin: 1.4em 0; } .chapter > hr::after { content: "${manuscript ? '#' : '* * *'}"; }`
    : 'hr { border: 0; border-top: 1px solid #bbb; margin: 1.6em 0; }'
}
.part { text-align: center; } .part .title { margin: 35vh 0 0; text-align: center; font-size: 2.2em; }
a { color: ${novel || manuscript ? 'inherit' : '#1f5fa8'}; text-decoration: ${novel || manuscript ? 'none' : 'underline'}; }
ul, ol { margin: 0 0 0.75em; padding-left: 1.6em; } li { margin: 0.15em 0; } li > ul, li > ol { margin-bottom: 0; }
.checked { list-style: none; margin-left: -1.3em; } .check { font-family: 'Segoe UI Symbol', 'Apple Symbols', 'DejaVu Sans', sans-serif; }
blockquote { margin: 0.9em 0; padding: 0 0 0 1em; border-left: 3px solid #c9c9c9; color: #3d3d3d; } blockquote > p:last-child { margin-bottom: 0; }
pre { font-family: 'JetBrains Mono', Consolas, Menlo, monospace; font-size: 0.82em; line-height: 1.45; background: #f5f5f3; border: 1px solid #e3e3df; padding: 0.8em 1em; white-space: pre-wrap; margin: 0.9em 0; }
code { font-family: 'JetBrains Mono', Consolas, Menlo, monospace; font-size: 0.9em; } pre code { font-size: 1em; }
table { border-collapse: collapse; margin: 0.9em 0; max-width: 100%; font-size: ${TABLE_TEXT}em; line-height: 1.4; overflow-wrap: anywhere; } table.full { width: 100%; table-layout: fixed; } td, th { hyphens: manual; border: 1px solid #c4c4c4; padding: 0.3em 0.6em; text-align: left; vertical-align: top; } th { background: #f0f0ed; font-weight: 700; } tr { break-inside: avoid; page-break-inside: avoid; } thead { display: table-header-group; }
img { max-width: 100%; height: auto; } img.inline { vertical-align: middle; max-height: 12em; }
.picture { margin: 0.9em 0; break-inside: avoid; page-break-inside: avoid; } .picture img { max-height: 88vh; object-fit: contain; } .picture.center { text-align: center; } .picture.right { text-align: right; }
.float-left { float: left; margin: 0.2em 1.2em 0.6em 0; max-width: 50%; } .float-right { float: right; margin: 0.2em 0 0.6em 1.2em; max-width: 50%; }
.float-left img, .float-right img { width: 100%; } h1, h2, hr, section { clear: both; }
.columns { display: flex; gap: 1.6em; margin: 0.9em 0; } .columns > div { flex: 1 1 0; min-width: 0; }
.card { border: 1px solid #cfcfcf; padding: 0.7em 1em; margin: 0.9em 0; break-inside: avoid; page-break-inside: avoid; } .card > p:last-child { margin-bottom: 0; }
.milestone { font-weight: 700; margin: 1.1em 0 0.3em; break-after: avoid; page-break-after: avoid; } .small { font-size: 0.85em; color: #5a5a5a; }
.cover { text-align: center; } .cover h1 { font-size: 2.6em; margin: 0 0 0.5em; font-weight: ${novel ? 400 : 700}; } .cover p { font-size: 1.2em; text-indent: 0; }
.toc { margin: 0.25em 0; text-indent: 0; } .toc a { color: inherit; text-decoration: none; display: flex; justify-content: space-between; gap: 1.5em; } .toc span { min-width: 0; } .toc i { font-style: normal; font-variant-numeric: tabular-nums; }
.toc-2 { padding-left: 1.4em; } .toc-3 { padding-left: 2.8em; } .toc-4 { padding-left: 4.2em; } .toc-part { font-weight: 700; margin-top: 0.8em; }
`;
}

/** Room for tables in an EPUB: the width of a small e-reader. */
export const READER_ROOM: Room = { room: 30, least: 0.7 };
/** The screen of an e-reader, for the preview. Millimetres. */
const READER = { w: 122, h: 163, margin: 9 };

export interface Print {
  /** Page of each chapter, once it is known. */
  pages?: Map<string, number>;
  /** Shows how a Word document or an EPUB will look, roughly. */
  as?: 'docx' | 'epub';
}
/** The page the PDF is printed from. */
export function printHtml(book: ExportBook, picture: (id: string) => string, fonts: string, { pages, as }: Print = {}): string {
  const reader = as === 'epub';
  const size = reader ? READER : paperOf(book);
  const own = 'margins' in size ? size.margins : undefined;
  const small = size.w < 170;
  const [top, side, bottom] = reader ? [READER.margin, READER.margin, READER.margin] : own ?? (book.look === 'manuscript' ? [25.4, 25.4, 25.4] : as === 'docx' ? (small ? [18, 18, 18] : [23, 23, 23]) : small ? [18, 17, 20] : [22, 23, 24]);
  const breaks = book.breaks || reader;
  const cover = reader && book.cover && book.pictures.has(book.cover) ? book.cover : null;
  const to: HtmlTarget = { picture, place: (h) => h, room: reader ? { ...READER_ROOM, letter: book.font.letter } : pageRoom(book.size, size.w - 2 * side, size.h - 2 * side, book.font.letter) };
  return `<!doctype html>
<html lang="${esc(book.language)}"><head><meta charset="utf-8"/>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'"/>
<title>${esc(book.title)}</title><meta name="author" content="${esc(book.author)}"/>
<style>${fonts}
@page { size: ${size.w}mm ${size.h}mm; margin: ${top}mm ${side}mm ${bottom}mm; ${reader ? '' : `@bottom-center { content: counter(page); font: 9pt ${book.font.stack}; color: #555; }`} }
@page cover { @bottom-center { content: none; } }
@page turned { size: ${size.h}mm ${size.w}mm; margin: ${side}mm; }
html { font-size: ${book.size}pt; } body { margin: 0; }
${bookCss(own ? { ...book, spacing: book.layout!.spacing } : book).replace(/(\d+)vh/g, (_m, n: string) => (reader && n !== '88' ? '3em' : `${Math.round((Number(n) / 100) * (size.h - top - bottom))}mm`))}
.cover { page: cover; break-after: page; padding-top: ${Math.round(size.h * (reader ? 0.2 : 0.28))}mm; } .contents { break-after: page; } .contents h1 { margin-top: 0; }
.front { break-after: page; text-align: center; } .front img { max-height: ${size.h - top - bottom - 2}mm; }
.turned { page: turned; } .turned .title { margin: 0 0 1em; }
.part { break-before: page; break-after: page; } ${breaks ? '.chapter { break-before: page; }' : '.chapter + .chapter { margin-top: 2.5em; }'}
${breaks ? '' : '.title { margin: 0 0 1em; }'} .page { break-after: page; }
</style></head><body>
${cover ? `<div class="front"><img src="${esc(picture(cover))}" alt=""/></div>` : ''}
${book.titlePage ? `<div class="cover"><h1>${esc(book.title)}</h1>${book.author ? `<p>${esc(book.author)}</p>` : ''}</div>` : ''}
${book.contents ? `<nav class="contents"><h1>Contents</h1>${contentsHtml(book, (h) => h, reader ? undefined : (pages ?? new Map()))}</nav>` : ''}
${book.chapters.map((c) => chapterHtml(c, book, to)).join('\n')}
</body></html>`;
}

const SCREEN = { w: 1120, h: 760 };
/** One file with everything in it, for a browser. */
export function webHtml(book: ExportBook, picture: (id: string) => string, fonts: string, preview = false): string {
  const px = Math.round((book.size * 4) / 3 + 2);
  return `<!doctype html>
<html lang="${esc(book.language)}"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'"/>
<title>${esc(book.title)}</title><meta name="author" content="${esc(book.author)}"/>
<style>${fonts}
html { font-size: ${px}px; } body { margin: 0 auto; max-width: 42rem; padding: 3rem 1.25rem 6rem; }
${bookCss(book).replace(/(\d+)vh/g, (_m, n: string) => (n === '88' ? '88vh' : '3.5rem'))}
.contents { margin: 2rem 0 4rem; } .chapter + .chapter, .part + .chapter, .chapter + .part { margin-top: 4.5rem; } .cover { margin: 2rem 0 3rem; }
@media (max-width: 40rem) { .columns { display: block; } }
.rolls { overflow-x: auto; margin: 0.9em 0; } .rolls table { max-width: none; width: max-content; margin: 0; } .rolls :is(td, th) { max-width: 24em; overflow-wrap: break-word; }
${
  preview
    ? // One screen of a browser window for each page
      `@page { size: ${SCREEN.w}px ${SCREEN.h}px; margin: 0; }`
    : `@media print { html { font-size: ${book.size}pt; } body { max-width: none; padding: 0; } }`
}
</style></head><body>
${book.titlePage || book.chapters.length > 1 ? `<header class="cover"><h1>${esc(book.title)}</h1>${book.author ? `<p>${esc(book.author)}</p>` : ''}</header>` : ''}
${book.contents ? `<nav class="contents"><h2>Contents</h2>${contentsHtml(book, (h) => h)}</nav>` : ''}
<main>${book.chapters.map((c) => chapterHtml(c, book, { picture, place: (h) => h, room: { room: 39.5 / TABLE_TEXT, least: 0.8, letter: book.font.letter }, scroll: true })).join('\n')}</main>
</body></html>`;
}
