/** Draws a moodboard as a picture or a PDF, without the screen: any size, nothing cut off. */
import { boundsOf, framesInOrder, isInside, isSolid, textStyleOf, type Box } from '../../../shared/canvas/canvasDoc';
import { kinLines } from '../../../shared/canvas/family';
import { drawEdge, EdgeRouter } from '../../../shared/canvas/canvasRoute';
import { inkLines } from '../../../shared/canvas/canvasInk';
import { activeVision } from '../../../shared/colorVision';
import { resolveFont } from '../../../shared/fonts';
import { cleanLook, handFont, isDarkPaper, pageColors } from '../../../shared/paper';
import type { QuillLine } from '../../../shared/quill';
import { drawTile } from '../../paper/texture';
import { frameLine, quillHead, quillPath } from './QuillFrame';
import type { CanvasDocument, CanvasNode, ParsedNote, VaultSnapshot } from '../../../shared/types';
import { getPosixBasename } from '../../../shared/constants';
import { isSheetPath, type SheetBook } from '../../../shared/sheet/model';
import { drawSheet, readBook, sheetColorsOf } from '../../sheet/drawSheet';
import { linkName } from '../Kanban/kanbanParts';
import { boardHex, paperHex } from './boardLook';
import { noteMapData } from './noteMapData';
import { initials, personLook } from './people';

export interface ExportLook {
  notes: Record<string, ParsedNote>;
  backlinks: VaultSnapshot['backlinksByTarget'];
  /** Finds a picture that a note shows. */
  picture?: (target: string) => string | undefined;
}
type Rgb = [number, number, number];

const MAX_SIDE = 12_000;
const MAX_PIXELS = 60_000_000;
const PAD = 40;

const probe = () => {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  return c.getContext('2d', { willReadFrequently: true })!;
};
function toRgb(ctx: CanvasRenderingContext2D, color: string): Rgb {
  ctx.fillStyle = '#000';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const d = ctx.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2]];
}
const css = (c: Rgb, a = 1) => `rgba(${c.map(Math.round).join(',')},${a})`;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => a[i] * t + b[i] * (1 - t)) as Rgb;

/** Break text to a width, also inside words that are too long. */
export function wrapText(text: string, width: number, measure: (s: string) => number): Array<{ text: string; last: boolean }> {
  const out: Array<{ text: string; last: boolean }> = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/(?<=\s)/)) {
      if (measure((line + word).trimEnd()) <= width) {
        line += word;
        continue;
      }
      if (line) out.push({ text: line.trimEnd(), last: false });
      line = '';
      let rest = word;
      while (rest && measure(rest.trimEnd()) > width) {
        let n = 1;
        const chars = [...rest];
        while (n < chars.length && measure(chars.slice(0, n + 1).join('')) <= width) n++;
        out.push({ text: chars.slice(0, n).join(''), last: false });
        rest = chars.slice(n).join('');
      }
      line = rest;
    }
    out.push({ text: line.trimEnd(), last: true });
  }
  return out;
}

async function loadImages(files: string[]): Promise<Map<string, ImageBitmap>> {
  const out = new Map<string, ImageBitmap>();
  await Promise.all(
    [...new Set(files)].map(async (file) => {
      try {
        const blob = await (await fetch(window.osmium.getAssetUrl(file))).blob();
        if (/svg/.test(blob.type) || /\.svg$/i.test(file)) {
          const img = new Image();
          img.src = URL.createObjectURL(new Blob([blob], { type: 'image/svg+xml' }));
          await img.decode();
          out.set(file, await createImageBitmap(img, { resizeWidth: Math.max(img.naturalWidth || 0, 1200) }));
          URL.revokeObjectURL(img.src);
        } else out.set(file, await createImageBitmap(blob));
      } catch {
        // Left out of the picture; its frame stays.
      }
    })
  );
  return out;
}

/** The part of the board to draw; frames keep the room for their name. */
export function exportArea(nodes: readonly CanvasNode[]): Box | null {
  const b = boundsOf(nodes.map((n) => (n.type === 'group' ? { ...n, y: n.y - 28, height: n.height + 28 } : n)));
  return b && { x: b.x - PAD, y: b.y - PAD, width: b.width + PAD * 2, height: b.height + PAD * 2 };
}

export async function drawBoard(doc: CanvasDocument, area: Box, look: ExportLook, wanted = 2): Promise<HTMLCanvasElement> {
  const scale = Math.min(wanted, MAX_SIDE / area.width, MAX_SIDE / area.height, Math.sqrt(MAX_PIXELS / (area.width * area.height)));
  /** The sheets on it; null when a file can't be read. */
  const books = new Map<CanvasNode, SheetBook | null>();
  await Promise.all(doc.nodes.filter((n) => n.type === 'file' && !n.person && n.file && isSheetPath(n.file)).map(async (n) => books.set(n, await readBook(n.file!).catch(() => null))));
  const sheetColors = books.size ? sheetColorsOf() : null;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(area.width * scale));
  canvas.height = Math.max(1, Math.round(area.height * scale));
  const ctx = canvas.getContext('2d')!;
  const p = probe();
  const root = getComputedStyle(document.documentElement);
  const eink = document.documentElement.dataset.appearance === 'eink';
  const page = eink ? {} : cleanLook(doc.look);
  const colors = pageColors(page, activeVision());
  const side = page.paper ? (isDarkPaper(page.paper) ? 'dark' : 'light') : undefined;
  const token = (name: string) => toRgb(p, colors?.[name] ?? (root.getPropertyValue(name).trim() || '#888'));
  const bg = token('--bg-editor');
  const up = token('--bg-elevated');
  const ink = token('--text-primary');
  const soft = token('--text-secondary');
  const accent = token('--accent-teal');
  const uiFont = page.quill ? resolveFont(handFont(page.quill))!.stack : getComputedStyle(document.body).fontFamily;
  /** The letter hand is small for its size. */
  const grow = page.quill === 'letter' ? 1.3 : 1;
  const tint = (n: { color?: string }): Rgb | null => {
    const hex = eink ? null : boardHex(n.color, side);
    return hex ? toRgb(p, hex) : null;
  };

  const inView = (n: Box) => n.x < area.x + area.width && n.x + n.width > area.x && n.y < area.y + area.height && n.y + n.height > area.y;
  const nodes = doc.nodes.filter(inView);
  const who = new Map(nodes.filter((n) => n.person).map((n) => [n.id, personLook(n, look.notes, look.picture ?? (() => undefined))]));
  const images = await loadImages([...nodes.filter((n) => n.type === 'image' && n.file).map((n) => n.file!), ...[...who.values()].flatMap((w) => w.picture ?? [])]);
  const fonts = new Set(nodes.map((n) => resolveFont(n.style?.font)?.stack).filter((f): f is string => Boolean(f)));
  if (page.quill) fonts.add(uiFont);
  await Promise.all([...fonts].flatMap((f) => [`400 16px ${f}`, `700 16px ${f}`].map((s) => document.fonts.load(s).catch(() => []))));

  ctx.scale(scale, scale);
  ctx.translate(-area.x, -area.y);
  ctx.fillStyle = css(bg);
  ctx.fillRect(area.x, area.y, area.width, area.height);
  if (page.paper) {
    ctx.fillStyle = ctx.createPattern(drawTile(page.paper), 'repeat')!;
    ctx.fillRect(area.x, area.y, area.width, area.height);
  }
  ctx.lineJoin = 'round';
  const strokeLine = (l: QuillLine, color: string) => {
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineCap = 'round';
    ctx.lineWidth = l.w;
    ctx.strokeStyle = color;
    ctx.stroke(new Path2D(l.d));
    ctx.restore();
  };
  /** The outline of a card, by hand when the board has a quill. */
  const outline = (n: CanvasNode, color: string, width: number) => {
    const l = page.quill ? frameLine(n, n.x, n.y) : null;
    if (l) return void framesLater.push(() => strokeLine(l, color));
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  };
  let framesLater: Array<() => void> = [];

  const line = (s: string, x: number, y: number, size: number, width: number, color: Rgb, weight = 400) => {
    ctx.font = `${weight} ${size * grow}px ${uiFont}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = css(color);
    let t = s;
    if (ctx.measureText(t).width > width) {
      while (t.length > 1 && ctx.measureText(`${t}…`).width > width) t = t.slice(0, -1);
      t += '…';
    }
    ctx.fillText(t, x, y);
  };

  const shape = (n: CanvasNode) => {
    const kind = n.type === 'text' ? n.shape ?? 'card' : n.type;
    ctx.beginPath();
    if (kind === 'decision') {
      ctx.moveTo(n.x + n.width / 2, n.y);
      ctx.lineTo(n.x + n.width, n.y + n.height / 2);
      ctx.lineTo(n.x + n.width / 2, n.y + n.height);
      ctx.lineTo(n.x, n.y + n.height / 2);
      ctx.closePath();
    } else if (kind === 'ellipse') ctx.ellipse(n.x + n.width / 2, n.y + n.height / 2, n.width / 2, n.height / 2, 0, 0, Math.PI * 2);
    else ctx.roundRect(n.x, n.y, n.width, n.height, kind === 'pill' ? n.height / 2 : kind === 'sticky' ? 3 : kind === 'group' ? 14 : 10);
    return kind;
  };

  const drawNode = (n: CanvasNode) => {
    const c = tint(n);
    if (n.ink) {
      ctx.save();
      ctx.translate(n.x, n.y);
      ctx.scale(n.width / n.ink.w, n.height / n.ink.h);
      for (const l of inkLines(n.ink)) strokeLine(l, css(c ?? ink));
      ctx.restore();
      return;
    }
    framesLater = [];
    ctx.save();
    const kind = shape(n);
    if (kind === 'group') {
      ctx.fillStyle = css(c ?? ink, eink ? 0 : 0.035);
      ctx.fill();
      outline(n, css(c ?? (page.quill ? soft : ink), eink || page.quill ? 1 : c ? 0.6 : 0.24), 1.5);
      if (n.label) line(n.label, n.x + 2, n.y - 9, n.style?.size ?? 14, n.width - 4, c ?? soft, 600);
      ctx.restore();
      framesLater.forEach((f) => f());
      return;
    }
    const paper = kind === 'sticky' && !eink;
    const white: Rgb = [255, 255, 255];
    if (kind !== 'plain') {
      ctx.globalAlpha = page.quill && !paper ? 0.62 : 1;
      ctx.fillStyle = css(eink ? bg : paper ? mix(n.color && paperHex(n.color) ? toRgb(p, paperHex(n.color)!) : soft, white, 0.62) : mix(c ?? up, up, 0.15));
      ctx.fill();
      ctx.globalAlpha = 1;
      if (!paper) {
        outline(n, css(eink ? ink : c ?? ink, eink || page.quill ? 1 : c ? 0.6 : 0.2), 1.5);
      }
    }
    const textColor: Rgb = paper ? [26, 26, 26] : ink;
    ctx.clip();
    const person = who.get(n.id);
    if (person) {
      const r = 30;
      const cx = n.x + 10 + r;
      const cy = n.y + n.height / 2;
      const img = person.picture ? images.get(person.picture) : undefined;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      if (!eink) (ctx.fillStyle = css(mix(c ?? soft, up, 0.22))), ctx.fill();
      ctx.save();
      ctx.clip();
      if (img) {
        const k = Math.max((r * 2) / img.width, (r * 2) / img.height);
        ctx.drawImage(img, cx - (img.width * k) / 2, cy - r - (img.height * k - r * 2) * 0.2, img.width * k, img.height * k);
      }
      ctx.restore();
      if (eink) (ctx.strokeStyle = css(ink)), ctx.stroke();
      if (!img) {
        ctx.font = `600 19px ${uiFont}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = css(mix(c ?? soft, ink, 0.72));
        ctx.fillText(initials(person.name), cx, cy + 1);
      }
      ctx.restore();
      const w = n.width - 94;
      ctx.font = `600 ${15 * grow}px ${uiFont}`;
      const rows = wrapText(person.name || 'Unknown', w, (t) => ctx.measureText(t).width).slice(0, 2);
      let y = cy - (rows.length * 19 + (person.about ? 18 : 0)) / 2 + 14.5;
      for (const row of rows) line(row.text, n.x + 82, y, 15, w, ink, 600), (y += 19);
      if (person.about) line(person.about, n.x + 82, y + 0.5, 12.5, w, soft);
    } else if (n.type === 'image' && n.file) {
      const img = images.get(n.file);
      if (img) {
        const k = Math.max(n.width / img.width, n.height / img.height);
        ctx.drawImage(img, n.x + (n.width - img.width * k) / 2, n.y + (n.height - img.height * k) / 2, img.width * k, img.height * k);
      }
    } else if (n.type === 'text' && n.text) {
      const s = textStyleOf(n);
      const family = resolveFont(s.font)?.stack ?? uiFont;
      ctx.font = `${s.italic ? 'italic ' : ''}${s.bold ? 700 : kind === 'plain' ? 600 : 400} ${s.size * (family === uiFont ? grow : 1)}px ${family}`;
      const px = kind === 'decision' ? n.width * 0.22 : kind === 'ellipse' ? n.width * 0.13 : kind === 'plain' ? 6 : 14;
      const py = kind === 'plain' ? 4 : 12;
      const w = n.width - px * 2;
      const lh = s.size * 1.45;
      const rows = wrapText(n.text, w, (t) => ctx.measureText(t).width);
      const total = rows.length * lh;
      const y0 = s.valign === 'top' ? n.y + py : s.valign === 'bottom' ? n.y + n.height - py - total : n.y + (n.height - total) / 2;
      ctx.fillStyle = css(textColor);
      ctx.textBaseline = 'middle';
      rows.forEach((r, i) => {
        const y = Math.max(y0, n.y + (total > n.height ? py : -Infinity)) + (i + 0.5) * lh;
        const free = w - ctx.measureText(r.text).width;
        const gaps = r.text.split(' ').length - 1;
        ctx.wordSpacing = s.align === 'justify' && !r.last && gaps > 0 ? `${free / gaps}px` : '0px';
        const x = n.x + px + (s.align === 'center' ? free / 2 : s.align === 'right' ? free : 0);
        ctx.textAlign = 'left';
        ctx.fillText(r.text, x, y);
        if (s.strike) ctx.fillRect(x, y, ctx.measureText(r.text).width, Math.max(1, s.size / 14));
        ctx.wordSpacing = '0px';
      });
    } else if (books.has(n)) {
      line(getPosixBasename(n.file!), n.x + 14, n.y + 25, 14, n.width - 28, ink, 600);
      const book = books.get(n);
      ctx.save();
      ctx.translate(n.x + 2, n.y + 40);
      ctx.beginPath();
      ctx.roundRect(0, 0, n.width - 4, n.height - 42, [0, 0, 8, 8]);
      ctx.clip();
      if (book) drawSheet(ctx, book, n.target ?? '', n.width - 4, n.height - 42, sheetColors!);
      ctx.restore();
    } else if (n.type === 'file' && n.file) {
      const note = look.notes[n.file];
      line(note?.title || linkName(n.file), n.x + 14, n.y + 27, 14, n.width - 28, ink, 600);
      ctx.font = `400 ${13 * grow}px ${uiFont}`;
      const rows = wrapText(note?.excerpt ?? '', n.width - 28, (t) => ctx.measureText(t).width);
      ctx.fillStyle = css(soft);
      rows.slice(0, Math.max(0, Math.floor((n.height - 44) / 19))).forEach((r, i) => ctx.fillText(r.text, n.x + 14, n.y + 50 + i * 19));
    } else if (n.type === 'map') {
      const files = n.files ?? [];
      const title = files[0] ? look.notes[files[0]]?.title || linkName(files[0]) : 'Note map';
      line(files.length > 1 ? `${title} and ${files.length - 1} more` : title, n.x + 14, n.y + 27, 14, n.width - 28, ink, 600);
      const map = noteMapData(files, look.backlinks, (f) => f in look.notes);
      const bx = n.x + 2;
      const by = n.y + 40;
      const w = n.width - 4;
      const h = n.height - 42;
      const at = map.notes.map((m) => ({ x: bx + w / 2 + m.x * (w / 2 - 54), y: by + h / 2 - 6 + m.y * (h / 2 - 28) }));
      ctx.strokeStyle = css(ink, 0.28);
      ctx.lineWidth = 1.2;
      for (const [a, b] of map.links) {
        ctx.beginPath();
        ctx.moveTo(at[a].x, at[a].y);
        ctx.lineTo(at[b].x, at[b].y);
        ctx.stroke();
      }
      map.notes.forEach((m, i) => {
        ctx.beginPath();
        ctx.arc(at[i].x, at[i].y, m.hub ? 9 : 5, 0, Math.PI * 2);
        ctx.fillStyle = css(m.hub ? (eink ? ink : accent) : soft);
        ctx.fill();
        if (m.hub || map.notes.length <= 16) {
          ctx.font = `${m.hub ? 600 : 500} 11px ${uiFont}`;
          ctx.textAlign = 'center';
          ctx.fillStyle = css(m.hub ? ink : soft);
          ctx.fillText((look.notes[m.path]?.title || linkName(m.path)).slice(0, 22), at[i].x, at[i].y + (m.hub ? 22 : 18));
        }
      });
    }
    ctx.restore();
    framesLater.forEach((f) => f());
  };

  nodes.filter((n) => n.type === 'group').forEach(drawNode);
  const all = new Map(doc.nodes.map((n) => [n.id, n]));
  const solid = doc.nodes.filter(isSolid);
  const router = new EdgeRouter();
  const labels: Array<() => void> = [];
  const tag = (text: string, x: number, y: number, color: Rgb) => {
    ctx.font = `500 ${12.5 * grow}px ${uiFont}`;
    const w = ctx.measureText(text).width + 16;
    ctx.fillStyle = css(bg);
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 11, w, 22, 6);
    ctx.fill();
    ctx.fillStyle = css(color);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  };
  for (const e of doc.edges) {
    if (e.kin) continue;
    const points = router.route(e, all, solid);
    if (!points) continue;
    const d = drawEdge(e, points);
    const c = tint(e) ?? (eink ? ink : soft);
    if (page.quill) {
      strokeLine(quillPath(d.line, d.width, e.id, e.dash), css(c));
      for (const h of d.heads) strokeLine(quillHead(h, d.width, e.id), css(c));
      if (e.label) labels.push(() => tag(e.label!, d.label.x, d.label.y, tint(e) ?? ink));
      continue;
    }
    ctx.strokeStyle = ctx.fillStyle = css(c);
    ctx.lineWidth = d.width;
    ctx.setLineDash(e.dash ? [d.width * 3, d.width * 2.6] : []);
    ctx.lineCap = 'round';
    ctx.stroke(new Path2D(d.line));
    ctx.setLineDash([]);
    for (const h of d.heads) {
      ctx.beginPath();
      h.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.closePath();
      ctx.fill();
    }
    if (e.label)
      labels.push(() => tag(e.label!, d.label.x, d.label.y, tint(e) ?? ink));
  }
  for (const l of kinLines(doc)) {
    const e = l.edges[0];
    const c = tint(e) ?? (eink ? ink : soft);
    ctx.strokeStyle = ctx.fillStyle = css(c);
    ctx.lineWidth = e.thick ? 4 : 2.25;
    ctx.setLineDash(e.dash ? [ctx.lineWidth * 3, ctx.lineWidth * 2.6] : []);
    ctx.lineCap = 'round';
    if (page.quill) strokeLine(quillPath(l.path, ctx.lineWidth, l.id, e.dash), css(c));
    else ctx.stroke(new Path2D(l.path));
    ctx.setLineDash([]);
    if (l.dot) {
      ctx.beginPath();
      ctx.arc(l.dot.x, l.dot.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    if (l.label) labels.push(() => tag(l.label!, l.labelAt.x, l.labelAt.y, tint(e) ?? ink));
  }
  nodes.filter((n) => n.type !== 'group').forEach(drawNode);
  labels.forEach((l) => l());
  images.forEach((i) => i.close());
  return canvas;
}

const blobOf = (c: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Uint8Array>((resolve, reject) =>
    c.toBlob(async (b) => (b ? resolve(new Uint8Array(await b.arrayBuffer())) : reject(new Error('The picture is too large to make.'))), type, quality)
  );

export async function boardPng(doc: CanvasDocument, look: ExportLook, only?: ReadonlySet<string>): Promise<Uint8Array> {
  const frames = doc.nodes.filter((n) => n.type === 'group' && only?.has(n.id));
  const chosen = only?.size ? doc.nodes.filter((n) => only.has(n.id) || frames.some((f) => isInside(n, f))) : doc.nodes;
  const area = exportArea(chosen);
  if (!area) throw new Error('The board is empty.');
  const ids = new Set(chosen.map((n) => n.id));
  const part = only?.size ? { ...doc, nodes: chosen, edges: doc.edges.filter((e) => ids.has(e.fromNode) && ids.has(e.toNode)) } : doc;
  return blobOf(await drawBoard(part, area, look), 'image/png');
}

/** A PDF with one page for each frame, or one page for the whole board. */
export async function boardPdf(doc: CanvasDocument, look: ExportLook): Promise<Uint8Array> {
  const frames = framesInOrder(doc.nodes);
  const areas = frames.length ? frames.map((f) => ({ x: f.x - 24, y: f.y - 40, width: f.width + 48, height: f.height + 64 })) : [exportArea(doc.nodes)];
  const pages: PdfPage[] = [];
  for (const area of areas) {
    if (!area) throw new Error('The board is empty.');
    const c = await drawBoard(doc, area, look);
    pages.push({ jpeg: await blobOf(c, 'image/jpeg', 0.93), pixelWidth: c.width, pixelHeight: c.height, width: area.width, height: area.height });
  }
  return makePdf(pages);
}

export interface PdfPage {
  jpeg: Uint8Array;
  pixelWidth: number;
  pixelHeight: number;
  width: number;
  height: number;
}

/** A plain PDF with one picture per page. */
export function makePdf(pages: PdfPage[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const put = (d: string | Uint8Array) => {
    const b = typeof d === 'string' ? enc.encode(d) : d;
    parts.push(b);
    size += b.length;
  };
  const object = (n: number, body: string, stream?: Uint8Array) => {
    offsets[n] = size;
    put(`${n} 0 obj\n${body}\n`);
    if (stream) {
      put('stream\n');
      put(stream);
      put('\nendstream\n');
    }
    put('endobj\n');
  };
  put('%PDF-1.4\n');
  put(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
  pages.forEach((p, i) => {
    const n = 3 + i * 3;
    // Pages can't be larger than 14400 points.
    const k = Math.min(0.75, 14_000 / Math.max(p.width, p.height));
    const w = (p.width * k).toFixed(2);
    const h = (p.height * k).toFixed(2);
    const draw = enc.encode(`q ${w} 0 0 ${h} 0 0 cm /P Do Q`);
    object(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /P ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    object(n + 1, `<< /Length ${draw.length} >>`, draw);
    object(
      n + 2,
      `<< /Type /XObject /Subtype /Image /Width ${p.pixelWidth} /Height ${p.pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`,
      p.jpeg
    );
  });
  const count = 3 + pages.length * 3;
  const xref = size;
  put(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  put(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
