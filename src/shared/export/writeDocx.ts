/** Writes a Word document (.docx) with real headings, lists, tables, pictures and links. */
import { strToU8, zipSync, type Zippable } from 'fflate';
import { cleanText, EXTENSION, isPicture, paperOf, type Block, type ExportBook, type Inline, type PictureRun } from './book';
import { fitTable, leadOf, pageRoom, placeCells, turns } from './fitTable';

const x = (s: string) => cleanText(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Twentieths of a point, from millimetres. */
const tw = (mm: number) => Math.round((mm / 25.4) * 1440);
const EMU_PX = 9525;
const hex = (c: string | undefined) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c.slice(1).toUpperCase() : null);

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** Fonts that come with Nebulore aren't on other computers: name one that is there and looks alike. */
export function wordFont(book: ExportBook): string {
  if (book.look === 'manuscript') return 'Times New Roman';
  return book.font.mono ? 'Consolas' : book.font.serif ? 'Georgia' : 'Calibri';
}

export function writeDocx(book: ExportBook, now = new Date()): Uint8Array {
  const size = paperOf(book);
  const margin = size.margins ? size.margins[1] : book.look === 'manuscript' ? 25.4 : size.w < 170 ? 18 : 23;
  const [above, below] = size.margins ? [size.margins[0], size.margins[2]] : [margin, margin];
  const wide = tw(size.w - 2 * margin);
  const novel = book.look !== 'document';
  const rels: string[] = [];
  const links = new Map<string, string>();
  const media = new Map<string, string>();
  const lists: string[] = [];
  const files: Zippable = {};
  let marks = 0;
  let drawings = 0;
  const relation = (type: string, target: string, external = false) => {
    const id = `rId${rels.length + 10}`;
    rels.push(`<Relationship Id="${id}" Type="${REL}/${type}" Target="${x(target)}"${external ? ' TargetMode="External"' : ''}/>`);
    return id;
  };
  /** Bookmarks have at most 40 letters, digits and underscores. */
  const markName = (id: string) => `_${id.replace(/-/g, '_')}`;
  const bookmark = (id: string | undefined, inner: string) => {
    if (!id) return inner;
    marks++;
    return `<w:bookmarkStart w:id="${marks}" w:name="${markName(id)}"/>${inner}<w:bookmarkEnd w:id="${marks}"/>`;
  };

  const drawing = (r: PictureRun, room: number, side?: 'left' | 'right'): string => {
    const pic = book.pictures.get(r.picture);
    if (!pic) return r.alt ? `<w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">${x(r.alt)}</w:t></w:r>` : '';
    let rel = media.get(pic.id);
    if (!rel) {
      const name = `media/${pic.id}.${EXTENSION[pic.type]}`;
      files[`word/${name}`] = [pic.bytes, { level: 0 }];
      media.set(pic.id, (rel = relation('image', name)));
    }
    const roomEmu = room * 635;
    let w = r.share ? roomEmu * r.share : (r.px ?? pic.w) * EMU_PX;
    w = Math.min(w, side ? roomEmu / 2 : roomEmu);
    let h = (w * pic.h) / Math.max(1, pic.w);
    const tall = tw(size.h - above - below) * 635 * 0.85;
    if (h > tall) (w *= tall / h), (h = tall);
    const cx = Math.max(1, Math.round(w));
    const cy = Math.max(1, Math.round(h));
    const n = ++drawings;
    // Beside the text, or a part of it
    const open = side
      ? `<wp:anchor distT="0" distB="76200" distL="${side === 'right' ? 152400 : 0}" distR="${side === 'left' ? 152400 : 0}" simplePos="0" relativeHeight="${n}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="0"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:align>${side}</wp:align></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>38100</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:wrapSquare wrapText="bothSides"/>`
      : `<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>`;
    return `<w:r><w:drawing>${open}<wp:docPr id="${n}" name="Picture ${n}" descr="${x(r.alt)}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="Picture ${n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rel}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:${side ? 'anchor' : 'inline'}></w:drawing></w:r>`;
  };

  /** Text of a table that had to become smaller, in half points. */
  let textSize = 0;
  const runs = (list: Inline[], room: number): string =>
    list
      .map((r) => {
        if (isPicture(r)) return drawing(r, room);
        if (!r.text) return '';
        const external = r.href && !r.href.startsWith('#');
        const props = [
          r.href && !novel ? '<w:rStyle w:val="Hyperlink"/>' : r.code ? '<w:rStyle w:val="CodeText"/>' : '',
          r.font ? `<w:rFonts w:ascii="${x(r.font)}" w:hAnsi="${x(r.font)}" w:cs="${x(r.font)}"/>` : '',
          r.b ? '<w:b/>' : '',
          r.i ? '<w:i/>' : '',
          r.s ? '<w:strike/>' : '',
          hex(r.color) ? `<w:color w:val="${hex(r.color)}"/>` : '',
          textSize ? `<w:sz w:val="${textSize}"/><w:szCs w:val="${textSize}"/>` : '',
          r.u ? '<w:u w:val="single"/>' : '',
          hex(r.back) ? `<w:shd w:val="clear" w:color="auto" w:fill="${hex(r.back)}"/>` : '',
          r.sup ? '<w:vertAlign w:val="superscript"/>' : r.sub ? '<w:vertAlign w:val="subscript"/>' : '',
        ].join('');
        const text = r.text
          .split(/(\n|\t)/)
          .map((t) => (t === '\n' ? '<w:br/>' : t === '\t' ? '<w:tab/>' : t ? `<w:t xml:space="preserve">${x(t)}</w:t>` : ''))
          .join('');
        const run = `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${text}</w:r>`;
        if (!r.href) return run;
        if (!external) return `<w:hyperlink w:anchor="${markName(r.href.slice(1))}" w:history="1">${run}</w:hyperlink>`;
        let id = links.get(r.href);
        if (!id) links.set(r.href, (id = relation('hyperlink', r.href, true)));
        return `<w:hyperlink r:id="${id}" w:history="1">${run}</w:hyperlink>`;
      })
      .join('');

  interface At {
    /** Room for text and pictures, in twips. */
    room: number;
    style?: string;
    list?: { id: number; level: number };
    under: number;
    indent?: number;
    /** Not inside a list, a card or columns: a wide table may turn the page. */
    top?: boolean;
  }
  const para = (inner: string, props: string) => `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${inner}</w:p>`;

  const down = tw(size.h - 2 * margin);
  let sections = 0;
  /** The end of a stretch of pages that are upright, or on their side. */
  const section = (turned: boolean) => {
    const [w, h] = turned ? [size.h, size.w] : [size.w, size.h];
    return `<w:sectPr><w:footerReference w:type="default" r:id="rId3"/><w:pgSz w:w="${tw(w)}" w:h="${tw(h)}"${turned ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${tw(turned ? margin : above)}" w:right="${tw(margin)}" w:bottom="${tw(turned ? margin : below)}" w:left="${tw(margin)}" w:header="600" w:footer="600" w:gutter="0"/>${sections++ === 0 && book.titlePage ? '<w:titlePg/>' : ''}</w:sectPr>`;
  };
  // A paragraph holds it; as low as Word allows, so that it never needs a page of its own.
  const sectionEnd = (turned: boolean) => `<w:p><w:pPr><w:pStyle w:val="Small"/><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${section(turned)}</w:pPr></w:p>`;
  let turnedEnd = '';
  const roomAt = (room: number, top?: boolean) => pageRoom(book.size, room / 56.7, top ? down / 56.7 : 0, book.font.letter);

  const write = (blocks: Block[], at: At): string => {
    let after: Block['t'] | null = null;
    /** Pictures that stand beside the next paragraph. */
    let beside = '';
    const out = blocks
      .map((b): string => {
        const before = after;
        after = b.t;
        const indent = at.indent ? `<w:ind w:left="${at.indent}"/>` : '';
        switch (b.t) {
          case 'h': {
            const n = Math.min(6, b.level + at.under);
            return para(bookmark(b.id, runs(b.runs, at.room)), `<w:pStyle w:val="Heading${n}"/>${indent}`);
          }
          case 'p': {
            const style = at.style ?? (b.kind === 'milestone' ? 'Milestone' : b.kind === 'small' ? 'Small' : novel && before !== 'p' ? 'FirstParagraph' : '');
            const floats = beside;
            beside = '';
            // A justified line would be stretched by a line break in it.
            const align = b.align && b.align !== 'left' ? b.align : book.look === 'novel' && b.runs.some((r) => !isPicture(r) && r.text.includes('\n')) ? 'left' : '';
            return para(floats + runs(b.runs, at.room), `${style ? `<w:pStyle w:val="${style}"/>` : ''}${indent}${align ? `<w:jc w:val="${align}"/>` : ''}`);
          }
          case 'list': {
            const level = at.list ? Math.min(8, at.list.level + 1) : 0;
            lists.push(
              `<w:num w:numId="${lists.length + 1}"><w:abstractNumId w:val="${b.ordered ? 1 : 0}"/>${b.ordered ? `<w:lvlOverride w:ilvl="${level}"><w:startOverride w:val="${Math.max(0, b.start)}"/></w:lvlOverride>` : ''}</w:num>`
            );
            const id = lists.length;
            const left = 360 * (level + 1);
            return b.items
              .map((item) => {
                const [first, ...more] = item.blocks;
                const check = item.check === undefined ? '' : `<w:r><w:rPr><w:rFonts w:ascii="Segoe UI Symbol" w:hAnsi="Segoe UI Symbol" w:eastAsia="Segoe UI Symbol" w:cs="Segoe UI Symbol"/></w:rPr><w:t xml:space="preserve">${item.check ? '☑' : '☐'} </w:t></w:r>`;
                const number = item.check === undefined ? `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${id}"/></w:numPr>` : `<w:ind w:left="${left}" w:hanging="360"/>`;
                const lead = para(check + (first && (first.t === 'p' || first.t === 'h') ? runs(first.runs, at.room - left) : ''), `<w:pStyle w:val="ListParagraph"/>${number}`);
                const rest = first && first.t !== 'p' && first.t !== 'h' ? item.blocks : more;
                return lead + write(rest, { ...at, top: false, room: at.room - left, list: { id, level }, indent: left, style: 'ListParagraph' });
              })
              .join('');
          }
          case 'quote':
            return write(b.blocks, { ...at, top: false, style: 'Quote', room: at.room - 400 });
          case 'code':
            return para(runs([{ text: b.text.replace(/\n$/, '') }], at.room), `<w:pStyle w:val="Code"/>${indent}`);
          case 'table': {
            const fit = fitTable(b.rows, roomAt(at.room, at.top));
            const { count } = placeCells(b.rows);
            const all = fit.widths.reduce((n, w) => n + w, 0);
            const total = fit.turned ? down : at.room;
            const grid = fit.widths.map((w) => Math.max(20, Math.floor(fit.full ? (w / all) * total : w * book.size * 0.92 * 20)));
            const wideOf = (from: number, cols: number) => grid.slice(from, from + cols).reduce((n, w) => n + w, 0);
            const cellRoom = Math.round(100 * fit.scale);
            textSize = fit.scale < 1 ? Math.max(8, Math.floor(book.size * 2 * 0.92 * fit.scale)) : 0;
            /** Columns that a cell from a row above still covers. */
            const held = new Map<number, { rows: number; cols: number }>();
            const rowsXml = b.rows.map((r) => {
              let cells = '';
              let col = 0;
              const skip = () => {
                for (let h = held.get(col); h && h.rows > 0; h = held.get(col)) {
                  h.rows--;
                  cells += `<w:tc><w:tcPr><w:tcW w:w="${wideOf(col, h.cols)}" w:type="dxa"/>${h.cols > 1 ? `<w:gridSpan w:val="${h.cols}"/>` : ''}<w:vMerge/></w:tcPr><w:p/></w:tc>`;
                  col += h.cols;
                }
              };
              for (const c of r) {
                skip();
                const cols = c.cols ?? 1;
                if ((c.rows ?? 1) > 1) held.set(col, { rows: c.rows! - 1, cols });
                else held.delete(col);
                const fill = hex(c.fill) ?? (c.head ? 'F0F0ED' : null);
                const body = runs(c.head ? c.runs.map((q) => (isPicture(q) ? q : { ...q, b: true })) : c.runs, wideOf(col, cols) - 2 * cellRoom);
                cells += `<w:tc><w:tcPr><w:tcW w:w="${wideOf(col, cols)}" w:type="dxa"/>${cols > 1 ? `<w:gridSpan w:val="${cols}"/>` : ''}${(c.rows ?? 1) > 1 ? '<w:vMerge w:val="restart"/>' : ''}${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}</w:tcPr>${para(body, `<w:pStyle w:val="TableText"/>${c.align && c.align !== 'left' ? `<w:jc w:val="${c.align}"/>` : ''}`)}</w:tc>`;
                col += cols;
              }
              skip();
              while (col < count) {
                cells += `<w:tc><w:tcPr><w:tcW w:w="${grid[col]}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`;
                col++;
              }
              return `<w:tr><w:trPr><w:cantSplit/>${r.length && r.every((c) => c.head) ? '<w:tblHeader/>' : ''}</w:trPr>${cells}</w:tr>`;
            });
            textSize = 0;
            const margins = fit.scale < 1 ? `<w:tblCellMar><w:left w:w="${cellRoom}" w:type="dxa"/><w:right w:w="${cellRoom}" w:type="dxa"/></w:tblCellMar>` : '';
            const table = `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${fit.full ? wideOf(0, count) : 0}" w:type="${fit.full ? 'dxa' : 'auto'}"/>${fit.full ? '<w:tblLayout w:type="fixed"/>' : ''}${margins}</w:tblPr><w:tblGrid>${grid.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rowsXml.join('')}</w:tbl>${
              b.note ? para(runs([{ text: b.note }], at.room), '<w:pStyle w:val="Small"/>') : '<w:p><w:pPr><w:pStyle w:val="Small"/></w:pPr></w:p>'
            }`;
            if (!fit.turned) return table;
            turnedEnd = sectionEnd(true);
            return `${table}${turnedEnd}`;
          }
          case 'picture':
            if (b.float && b.align !== 'center') {
              beside += drawing(b.run, at.room, b.align);
              after = before;
              return '';
            }
            return para(drawing(b.run, at.room), `<w:pStyle w:val="Picture"/>${indent}${b.align !== 'left' ? `<w:jc w:val="${b.align}"/>` : ''}`);
          case 'columns':
          case 'card': {
            const cols = b.t === 'card' ? [b.blocks] : b.cols;
            const each = Math.floor(at.room / Math.max(1, cols.length));
            const border = b.t === 'card' ? '<w:tblStyle w:val="TableGrid"/>' : '';
            // A cell must end with a paragraph.
            const body = (c: Block[]) => {
              const inner = write(c, { ...at, top: false, room: each - 200, list: undefined, indent: undefined });
              return /<\/w:p>$|<w:p\/>$/.test(inner) ? inner : `${inner}<w:p/>`;
            };
            return `<w:tbl><w:tblPr>${border}<w:tblW w:w="${each * cols.length}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${each}"/>`.repeat(cols.length)}</w:tblGrid><w:tr>${cols
              .map((c) => `<w:tc><w:tcPr><w:tcW w:w="${each}" w:type="dxa"/></w:tcPr>${body(c)}</w:tc>`)
              .join('')}</w:tr></w:tbl><w:p><w:pPr><w:pStyle w:val="Small"/></w:pPr></w:p>`;
          }
          case 'line':
            return novel
              ? para(`<w:r><w:t>${book.look === 'manuscript' ? '#' : '* * *'}</w:t></w:r>`, '<w:pStyle w:val="SceneBreak"/>')
              : para('', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BBBBBB"/></w:pBdr>');
          case 'page':
            return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
        }
      })
      .join('');
    return beside ? out + para(beside, '') : out;
  };

  let body = '';
  if (book.titlePage) {
    body += para(`<w:r><w:t xml:space="preserve">${x(book.title)}</w:t></w:r>`, `<w:pStyle w:val="Title"/><w:spacing w:before="${tw(size.h * 0.26)}"/>`);
    if (book.author) body += para(`<w:r><w:t xml:space="preserve">${x(book.author)}</w:t></w:r>`, '<w:pStyle w:val="Subtitle"/>');
  }
  if (book.contents) {
    const deepest = Math.max(1, ...book.chapters.map((c) => Math.min(3, c.level)));
    // A real table of contents: Word fills in the page numbers with "Update field". The links work right away.
    const field = (kind: string, more = '') => `<w:r><w:fldChar w:fldCharType="${kind}"${more}/></w:r>`;
    body += para(`<w:r><w:t>Contents</w:t></w:r>`, `<w:pStyle w:val="ContentsTitle"/>${book.titlePage ? '<w:pageBreakBefore/>' : ''}`);
    body += book.chapters
      .map((c, i) =>
        para(
          `${i === 0 ? `${field('begin')}<w:r><w:instrText xml:space="preserve"> TOC \\o "1-${deepest}" \\h \\z \\u </w:instrText></w:r>${field('separate')}` : ''}<w:hyperlink w:anchor="${markName(c.id)}" w:history="1"><w:r><w:t xml:space="preserve">${x(c.title)}</w:t></w:r></w:hyperlink>${i === book.chapters.length - 1 ? field('end') : ''}`,
          `<w:pStyle w:val="TOC${Math.min(3, c.level)}"/>`
        )
      )
      .join('');
  }
  book.chapters.forEach((c, i) => {
    // Where the pages begin that a wide table turns on their side: before its heading
    const starts = new Set<number>();
    let done = 0;
    let withTitle = false;
    c.blocks.forEach((b, k) => {
      if (!turns(b, roomAt(wide, true))) return;
      const lead = leadOf(c.blocks.slice(done), k - done);
      if (done === 0 && lead.title) withTitle = true;
      // Two in a row: the pages before are at their end already.
      else if (k - lead.count > done || done === 0) starts.add(k - lead.count);
      done = k + 1;
    });
    if (withTitle && body && !(turnedEnd && body.endsWith(turnedEnd))) body += sectionEnd(false);
    const level = Math.min(3, c.level);
    const fresh = c.part || (i === 0 ? book.titlePage || book.contents : book.breaks || Boolean(book.chapters[i - 1].part));
    const space = c.part ? tw(size.h * 0.3) : novel && book.breaks ? tw(size.h * (book.look === 'manuscript' ? 0.25 : 0.14)) : null;
    // Space above a title at the top of a page is dropped by some programs, an empty line isn't.
    if (space !== null) body += para('', `<w:pStyle w:val="FirstParagraph"/>${fresh ? '<w:pageBreakBefore/>' : ''}<w:spacing w:before="0" w:after="0" w:line="${space}" w:lineRule="exact"/>`);
    const plain = novel ? `<w:rPr><w:b w:val="0"/>${book.look === 'novel' ? `<w:sz w:val="${Math.round(book.size * (c.part ? 4.2 : 3.2))}"/>` : ''}</w:rPr>` : '';
    body += para(
      bookmark(c.id, `<w:r>${plain}<w:t xml:space="preserve">${x(c.title)}</w:t></w:r>`),
      `<w:pStyle w:val="Heading${level}"/>${fresh && space === null ? '<w:pageBreakBefore/>' : ''}${space !== null ? '<w:spacing w:before="0" w:after="480"/>' : ''}${novel || c.part ? '<w:jc w:val="center"/>' : ''}`
    );
    let from = 0;
    for (const k of [...starts, c.blocks.length]) {
      body += write(c.blocks.slice(from, k), { room: wide, under: level, top: true });
      if (k < c.blocks.length) body += sectionEnd(false);
      from = k;
    }
  });

  const font = wordFont(book);
  const half = Math.round(book.size * 2);
  const line = book.look === 'manuscript' ? 480 : novel ? 312 : 300;
  const heading = (n: number) => {
    const sizes = book.look === 'manuscript' ? [1, 1, 1, 1, 1, 1] : [1.8, 1.45, 1.22, 1.08, 1, 1];
    const b = novel && n === 1 ? '' : '<w:b/>';
    return `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="${novel ? 'FirstParagraph' : 'Normal'}"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${n === 1 ? 360 : 280}" w:after="120" w:line="264" w:lineRule="auto"/><w:ind w:firstLine="0"/><w:jc w:val="left"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr>${b}<w:sz w:val="${Math.round(half * sizes[n - 1])}"/><w:szCs w:val="${Math.round(half * sizes[n - 1])}"/></w:rPr></w:style>`;
  };
  const style = (id: string, name: string, p: string, r = '', based = 'Normal') =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="${based}"/><w:qFormat/>${p ? `<w:pPr>${p}</w:pPr>` : ''}${r ? `<w:rPr>${r}</w:rPr>` : ''}</w:style>`;
  const flush = '<w:ind w:firstLine="0"/>';
  files['word/styles.xml'] = strToU8(`${HEAD}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/><w:sz w:val="${half}"/><w:szCs w:val="${half}"/><w:lang w:val="${x(book.language)}"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:widowControl/><w:spacing w:after="${novel ? 0 : 140}" w:line="${line}" w:lineRule="auto"/>${novel ? `<w:ind w:firstLine="${book.look === 'manuscript' ? 720 : 320}"/>` : ''}${book.look === 'novel' ? '<w:jc w:val="both"/>' : ''}</w:pPr></w:style>
<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/></w:style>
<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:tblPr><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`).join('')}</w:tblBorders></w:tblPr></w:style>
${[1, 2, 3, 4, 5, 6].map(heading).join('')}
${style('FirstParagraph', 'First Paragraph', flush)}
${style('Title', 'Title', `<w:spacing w:after="240" w:line="264" w:lineRule="auto"/>${flush}<w:jc w:val="center"/>`, `${novel ? '' : '<w:b/>'}<w:sz w:val="${Math.round(half * 2.4)}"/>`)}
${style('Subtitle', 'Subtitle', `${flush}<w:jc w:val="center"/>`, `<w:sz w:val="${Math.round(half * 1.2)}"/>`)}
${style('ContentsTitle', 'Contents Title', `<w:spacing w:after="240"/>${flush}<w:jc w:val="left"/>`, `<w:b/><w:sz w:val="${Math.round(half * 1.6)}"/>`)}
${[1, 2, 3].map((n) => style(`TOC${n}`, `toc ${n}`, `<w:tabs><w:tab w:val="right" w:pos="${wide}"/></w:tabs><w:spacing w:after="60" w:line="276" w:lineRule="auto"/><w:ind w:left="${(n - 1) * 300}" w:firstLine="0"/><w:jc w:val="left"/>`)).join('')}
${style('ListParagraph', 'List Paragraph', `<w:spacing w:after="60"/>${flush}<w:jc w:val="left"/>`)}
${style('Quote', 'Quote', `<w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="C9C9C9"/></w:pBdr><w:ind w:left="340" w:firstLine="0"/>`, '<w:color w:val="3D3D3D"/>')}
${style('Code', 'Code', `<w:pBdr>${['top', 'left', 'bottom', 'right'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="5" w:color="E3E3DF"/>`).join('')}</w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="F5F5F3"/><w:spacing w:before="120" w:after="160" w:line="252" w:lineRule="auto"/><w:ind w:left="100" w:right="100" w:firstLine="0"/><w:jc w:val="left"/>`, `<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:noProof/><w:sz w:val="${Math.round(half * 0.82)}"/>`)}
${style('Milestone', 'Milestone', `<w:keepNext/><w:spacing w:before="200" w:after="60"/>${flush}`, '<w:b/>')}
${style('Small', 'Small', `<w:spacing w:after="80" w:line="252" w:lineRule="auto"/>${flush}`, `<w:color w:val="5A5A5A"/><w:sz w:val="${Math.round(half * 0.82)}"/>`)}
${style('TableText', 'Table Text', `<w:spacing w:before="30" w:after="30" w:line="252" w:lineRule="auto"/>${flush}<w:jc w:val="left"/>`, `<w:sz w:val="${Math.round(half * 0.92)}"/>`)}
${style('Picture', 'Picture', `<w:spacing w:before="120" w:after="160" w:line="240" w:lineRule="auto"/>${flush}<w:jc w:val="left"/>`)}
${style('SceneBreak', 'Scene Break', `<w:spacing w:before="200" w:after="200"/>${flush}<w:jc w:val="center"/>`)}
${style('Footer', 'footer', `<w:spacing w:after="0"/>${flush}<w:jc w:val="center"/>`, '<w:color w:val="555555"/><w:sz w:val="18"/>')}
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="1F5FA8"/><w:u w:val="single"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="CodeText"><w:name w:val="Code Text"/><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:noProof/></w:rPr></w:style>
</w:styles>`);

  const level = (n: number, ordered: boolean) =>
    `<w:lvl w:ilvl="${n}"><w:start w:val="1"/><w:numFmt w:val="${ordered ? ['decimal', 'lowerLetter', 'lowerRoman'][n % 3] : 'bullet'}"/><w:lvlText w:val="${ordered ? `%${n + 1}.` : ['•', '◦', '▪'][n % 3]}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${360 * (n + 1)}" w:hanging="360"/></w:pPr></w:lvl>`;
  const nine = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  files['word/numbering.xml'] = strToU8(
    `${HEAD}<w:numbering ${NS}>${[false, true].map((o, i) => `<w:abstractNum w:abstractNumId="${i}"><w:multiLevelType w:val="multilevel"/>${nine.map((n) => level(n, o)).join('')}</w:abstractNum>`).join('')}${lists.join('')}</w:numbering>`
  );
  files['word/footer1.xml'] = strToU8(
    `${HEAD}<w:ftr ${NS}><w:p><w:pPr><w:pStyle w:val="Footer"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`
  );
  // A wide table at the very end: its pages are the last ones, without an empty one after them.
  const endsTurned = turnedEnd !== '' && body.endsWith(turnedEnd);
  const main = endsTurned ? body.slice(0, -turnedEnd.length) : body;
  const last = endsTurned ? /<w:sectPr>.*<\/w:sectPr>/.exec(turnedEnd)![0] : section(false);
  files['word/document.xml'] = strToU8(
    `${HEAD}<w:document ${NS}><w:body>${main}${last}</w:body></w:document>`
  );
  files['word/settings.xml'] = strToU8(`${HEAD}<w:settings ${NS}><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`);
  files['word/_rels/document.xml.rels'] = strToU8(
    `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${REL}/numbering" Target="numbering.xml"/><Relationship Id="rId3" Type="${REL}/footer" Target="footer1.xml"/><Relationship Id="rId4" Type="${REL}/settings" Target="settings.xml"/>${rels.join('')}</Relationships>`
  );
  const stamp = `${now.toISOString().slice(0, 19)}Z`;
  files['docProps/core.xml'] = strToU8(
    `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(book.title)}</dc:title><dc:creator>${x(book.author)}</dc:creator><dc:language>${x(book.language)}</dc:language><dcterms:created xsi:type="dcterms:W3CDTF">${stamp}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${stamp}</dcterms:modified></cp:coreProperties>`
  );
  files['_rels/.rels'] = strToU8(
    `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`
  );
  const kinds = new Map([...media.keys()].map((id) => book.pictures.get(id)!.type).map((t) => [EXTENSION[t], t]));
  const part = (name: string, type: string) => `<Override PartName="${name}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${type}+xml"/>`;
  files['[Content_Types].xml'] = strToU8(
    `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[...kinds].map(([e, t]) => `<Default Extension="${e}" ContentType="${t}"/>`).join('')}${part('/word/document.xml', 'document.main')}${part('/word/styles.xml', 'styles')}${part('/word/numbering.xml', 'numbering')}${part('/word/footer1.xml', 'footer')}${part('/word/settings.xml', 'settings')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`
  );
  return zipSync(files, { level: 6, mtime: now });
}
