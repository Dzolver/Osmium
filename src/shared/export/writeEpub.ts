/** Writes an EPUB 3 file, with the older table of contents for old readers. */
import { strToU8, zipSync, type Zippable } from 'fflate';
import { EXTENSION, eachBlock, isPicture, textOf, type Chapter, type ExportBook } from './book';
import { bookCss, chapterHtml, contentsHtml, esc, READER_ROOM } from './writeHtml';

const page = (book: ExportBook, title: string, body: string, kind = '') => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${esc(book.language)}" xml:lang="${esc(book.language)}">
<head><title>${esc(title || 'Untitled')}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body${kind ? ` epub:type="${kind}"` : ''}>${body}</body></html>`;

const headings = (c: Chapter) => {
  const out: Array<{ id: string; text: string }> = [];
  const top = Math.min(...c.blocks.flatMap((b) => (b.t === 'h' ? [b.level] : [])));
  for (const b of c.blocks) if (b.t === 'h' && b.level === top && b.id && textOf(b.runs).trim()) out.push({ id: b.id, text: textOf(b.runs).trim() });
  return out;
};

export function writeEpub(book: ExportBook, id: string, now = new Date()): Uint8Array {
  const fileOf = (c: string) => `${c.split('-')[0]}.xhtml`;
  // "#n2" opens the file, "#n2-1" a heading in it.
  const place = (href: string) => (href.includes('-') ? `${fileOf(href.slice(1))}${href}` : fileOf(href.slice(1)));
  const used = new Set<string>(book.cover ? [book.cover] : []);
  for (const c of book.chapters)
    eachBlock(c.blocks, (b) => {
      if (b.t === 'picture') used.add(b.run.picture);
      const runs = 'runs' in b ? b.runs : b.t === 'table' ? b.rows.flatMap((r) => r.flatMap((x) => x.runs)) : [];
      for (const r of runs) if (isPicture(r)) used.add(r.picture);
    });
  const pictures = [...book.pictures.values()].filter((p) => used.has(p.id));
  const pictureFile = (pid: string) => `images/${pid}.${EXTENSION[book.pictures.get(pid)!.type]}`;
  const to = { picture: pictureFile, place, room: { ...READER_ROOM, letter: book.font.letter } };
  const files: Zippable = {
    // First, and not compressed: that is how readers recognize the format.
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(
      '<?xml version="1.0" encoding="utf-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
    ),
    'book/style.css': strToU8(
      // Readers bring their own fonts and sizes; pages of an EPUB have no fixed height.
      bookCss(book).replace(/(\d+)vh/g, (_m, n: string) => (n === '88' ? '88vh' : '3em')) + '.cover { margin-top: 25%; }\n.page { break-after: page; page-break-after: always; }\n'
    ),
  };
  const spine: Array<{ id: string; file: string }> = [];
  const add = (key: string, title: string, body: string, kind = '') => {
    files[`book/${key}.xhtml`] = strToU8(page(book, title, body, kind));
    spine.push({ id: key, file: `${key}.xhtml` });
  };
  if (book.cover && book.pictures.has(book.cover)) add('cover', 'Cover', `<div style="text-align:center"><img src="${esc(pictureFile(book.cover))}" alt="${esc(book.title)}" style="max-width:100%;max-height:100%"/></div>`, 'cover');
  if (book.titlePage) add('title', book.title, `<section class="cover"><h1>${esc(book.title)}</h1>${book.author ? `<p>${esc(book.author)}</p>` : ''}</section>`);
  if (book.contents) add('contents', 'Contents', `<h1>Contents</h1>${contentsHtml(book, place)}`);
  for (const c of book.chapters) add(c.id, c.title, chapterHtml(c, book, to));
  for (const p of pictures) files[`book/${pictureFile(p.id)}`] = [p.bytes, { level: p.type === 'image/svg+xml' ? 6 : 0 }];

  // Contents of the reader: parts hold their chapters, chapters their main headings.
  interface Point { href: string; text: string; under: Point[] }
  const roots: Point[] = [];
  const open: Array<{ level: number; under: Point[] }> = [{ level: 0, under: roots }];
  for (const c of book.chapters) {
    while (open.length > 1 && open[open.length - 1].level >= c.level) open.pop();
    const point: Point = { href: fileOf(c.id), text: c.title || 'Untitled', under: headings(c).map((h) => ({ href: `${fileOf(c.id)}#${h.id}`, text: h.text, under: [] })) };
    open[open.length - 1].under.push(point);
    if (c.part) open.push({ level: c.level, under: point.under });
  }
  const list = (points: Point[]): string => `<ol>${points.map((p) => `<li><a href="${esc(p.href)}">${esc(p.text)}</a>${p.under.length ? list(p.under) : ''}</li>`).join('')}</ol>`;
  files['book/nav.xhtml'] = strToU8(page(book, 'Contents', `<nav epub:type="toc" id="toc"><h1>Contents</h1>${list(roots)}</nav>`));
  let order = 0;
  const ncx = (points: Point[]): string =>
    points.map((p) => `<navPoint id="p${++order}" playOrder="${order}"><navLabel><text>${esc(p.text)}</text></navLabel><content src="${esc(p.href)}"/>${ncx(p.under)}</navPoint>`).join('');
  const depth = (points: Point[]): number => (points.length ? 1 + Math.max(...points.map((p) => depth(p.under))) : 0);
  files['book/toc.ncx'] = strToU8(
    `<?xml version="1.0" encoding="utf-8"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${esc(id)}"/><meta name="dtb:depth" content="${depth(roots)}"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head><docTitle><text>${esc(book.title)}</text></docTitle><navMap>${ncx(roots)}</navMap></ncx>`
  );
  files['book/book.opf'] = strToU8(`<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="${esc(book.language)}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">${esc(id)}</dc:identifier><dc:title>${esc(book.title || 'Untitled')}</dc:title><dc:language>${esc(book.language)}</dc:language>${
    book.author ? `<dc:creator>${esc(book.author)}</dc:creator>` : ''
  }<meta property="dcterms:modified">${now.toISOString().slice(0, 19)}Z</meta>${book.cover && book.pictures.has(book.cover) ? `<meta name="cover" content="${book.cover}"/>` : ''}</metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="css" href="style.css" media-type="text/css"/>
${spine.map((s) => `<item id="${s.id}" href="${s.file}" media-type="application/xhtml+xml"/>`).join('')}
${pictures.map((p) => `<item id="${p.id}" href="${pictureFile(p.id)}" media-type="${p.type}"${p.id === book.cover ? ' properties="cover-image"' : ''}/>`).join('')}</manifest>
<spine toc="ncx">${spine.map((s) => `<itemref idref="${s.id}"/>`).join('')}</spine></package>`);
  return zipSync(files, { level: 6, mtime: now });
}
