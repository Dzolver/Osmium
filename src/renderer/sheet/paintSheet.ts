/** Draws a part of a sheet on a canvas, in the colors of the theme. */
import { CELL_PAD, FONT_PX, indexAt, lineHeight, linesOf, lookOf, shownText, type CfTester, type GridSizes } from '../../shared/sheet/grid';
import { cellKey, type CellLook, type SheetBook, type SheetTab, type TextRun } from '../../shared/sheet/model';
import { colName, type CellRange } from '../../shared/sheet/refs';

import { forDark, hexOfRgb, onPaper, rgbOf } from './sheetColors';

export interface SheetColors {
  dark: boolean;
  eink: boolean;
  page: string;
  ink: string;
  soft: string;
  grid: string;
  head: string;
  accent: string;
  mark: string;
}

function luminance(color: string): number {
  const [r, g, b] = rgbOf(color).map((c) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

/** A text color that can be read on its background: the file's own, unless it would disappear. */
export function readable(color: string | undefined, back: string, ink: string): string {
  if (color && contrast(color, back) >= 2.6) return color;
  if (contrast(ink, back) >= 4) return ink;
  return luminance(back) > 0.35 ? '#1D1D1F' : '#F5F5F7';
}

const turned = new Map<string, string>();
/** A color of the file on this page: as it is, or its dark twin. */
function onPage(color: string, c: SheetColors): string {
  if (!c.dark && !c.eink && c.page === '#ffffff') return color;
  const key = color + c.page;
  let v = turned.get(key);
  if (!v) {
    if (turned.size > 5000) turned.clear();
    turned.set(key, (v = hexOfRgb(c.dark ? forDark(rgbOf(color), rgbOf(c.page)) : onPaper(rgbOf(color), rgbOf(c.page), c.eink))));
  }
  return v;
}

const SAFE = /^[\p{L}\p{N} _-]+$/u;
export function fontOf(look: CellLook, scale = 1): string {
  const size = (look.size ?? 10) * FONT_PX * scale * (look.super ? 0.7 : 1);
  const name = look.name && SAFE.test(look.name) ? `"${look.name}", ` : '';
  return `${look.italic ? 'italic ' : ''}${look.bold ? 700 : 400} ${size}px ${name}Inter, "Segoe UI", system-ui, sans-serif`;
}

export function makeMeasure(): (text: string, look: CellLook) => number {
  const ctx = document.createElement('canvas').getContext('2d')!;
  let font = '';
  return (text, look) => {
    const f = fontOf(look);
    if (f !== font) ctx.font = font = f;
    return ctx.measureText(text).width;
  };
}

export interface PaintInput {
  book: SheetBook;
  tab: SheetTab;
  sizes: GridSizes;
  cf: CfTester;
  /** Top left of the scrolled part, in sheet pixels. */
  x: number;
  y: number;
  zoom: number;
  width: number;
  height: number;
  colors: SheetColors;
  head: { w: number; h: number };
  selected: CellRange | null;
  found: Set<number>;
  current: number | null;
}

const DASH: Record<string, number[]> = { dotted: [1, 2], hair: [1, 2], dashed: [4, 3], mediumDashed: [6, 3], dashDot: [5, 2, 1, 2], mediumDashDot: [6, 3, 2, 3], dashDotDot: [5, 2, 1, 2, 1, 2], mediumDashDotDot: [6, 3, 2, 3, 2, 3], slantDashDot: [6, 3, 2, 3] };
const THICK: Record<string, number> = { medium: 2, mediumDashed: 2, mediumDashDot: 2, mediumDashDotDot: 2, slantDashDot: 2, thick: 3, double: 1 };

export function paintSheet(ctx: CanvasRenderingContext2D, p: PaintInput): void {
  const { tab, sizes, zoom, colors, head } = p;
  const { rows, cols } = sizes;
  ctx.save();
  ctx.fillStyle = colors.page;
  ctx.fillRect(0, 0, p.width, p.height);
  const fr = Math.min(tab.freeze.rows, rows.count);
  const fc = Math.min(tab.freeze.cols, cols.count);
  const fh = rows.at[fr] * zoom;
  const fw = cols.at[fc] * zoom;
  const bodyW = p.width - head.w;
  const bodyH = p.height - head.h;

  /** One quarter: frozen or scrolled in each direction. `ox`, `oy` turn sheet pixels into screen ones. */
  const area = (left: number, top: number, w: number, h: number, ox: number, oy: number) => {
    if (w <= 0 || h <= 0) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, w, h);
    ctx.clip();
    const c1 = indexAt(cols, (left - ox) / zoom);
    const c2 = indexAt(cols, (left + w - ox) / zoom);
    const r1 = indexAt(rows, (top - oy) / zoom);
    const r2 = indexAt(rows, (top + h - oy) / zoom);
    cells(p, ctx, r1, r2, c1, c2, ox, oy);
    ctx.restore();
  };
  const ox = head.w - p.x * zoom;
  const oy = head.h - p.y * zoom;
  area(head.w + fw, head.h + fh, bodyW - fw, bodyH - fh, ox, oy);
  if (fr) area(head.w + fw, head.h, bodyW - fw, Math.min(fh, bodyH), ox, head.h);
  if (fc) area(head.w, head.h + fh, Math.min(fw, bodyW), bodyH - fh, head.w, oy);
  if (fr && fc) area(head.w, head.h, Math.min(fw, bodyW), Math.min(fh, bodyH), head.w, head.h);
  ctx.strokeStyle = colors.soft;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (fr) {
    ctx.moveTo(head.w, Math.round(head.h + fh) - 0.5);
    ctx.lineTo(p.width, Math.round(head.h + fh) - 0.5);
  }
  if (fc) {
    ctx.moveTo(Math.round(head.w + fw) - 0.5, head.h);
    ctx.lineTo(Math.round(head.w + fw) - 0.5, p.height);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Row numbers and column letters
  ctx.fillStyle = colors.head;
  ctx.fillRect(0, 0, p.width, head.h);
  ctx.fillRect(0, 0, head.w, p.height);
  ctx.font = '500 11px Inter, "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const sel = p.selected;
  const headCell = (text: string, x: number, y: number, w: number, h: number, on: boolean) => {
    if (on) {
      ctx.save();
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = colors.accent;
      ctx.fillRect(x, y, w, h);
      ctx.restore();
    }
    ctx.fillStyle = on ? colors.ink : colors.soft;
    ctx.fillText(text, x + w / 2, y + h / 2 + 0.5);
  };
  const strip = (axis: 'x' | 'y', from: number, to: number, off: number, skip: number) => {
    const a = axis === 'x' ? cols : rows;
    ctx.save();
    ctx.beginPath();
    if (axis === 'x') ctx.rect(skip, 0, p.width - skip, head.h);
    else ctx.rect(0, skip, head.w, p.height - skip);
    ctx.clip();
    ctx.strokeStyle = colors.grid;
    ctx.beginPath();
    for (let i = from; i <= to; i++) {
      const s = a.at[i] * zoom + off;
      const len = (a.at[i + 1] - a.at[i]) * zoom;
      if (len < 1) continue;
      const on = sel !== null && (axis === 'x' ? i >= sel.c1 && i <= sel.c2 : i >= sel.r1 && i <= sel.r2);
      const e = Math.round(s + len) - 0.5;
      if (axis === 'x') {
        if (len > 14) headCell(colName(i), s, 0, len, head.h, on);
        ctx.moveTo(e, head.h - 5);
        ctx.lineTo(e, head.h);
      } else {
        if (len > 9) headCell(String(i + 1), 0, s, head.w, len, on);
        ctx.moveTo(head.w - 5, e);
        ctx.lineTo(head.w, e);
      }
    }
    ctx.stroke();
    ctx.restore();
  };
  strip('x', indexAt(cols, p.x + cols.at[fc]), indexAt(cols, p.x + bodyW / zoom), ox, head.w + fw);
  if (fc) strip('x', 0, fc - 1, head.w, head.w);
  strip('y', indexAt(rows, p.y + rows.at[fr]), indexAt(rows, p.y + bodyH / zoom), oy, head.h + fh);
  if (fr) strip('y', 0, fr - 1, head.h, head.h);
  ctx.fillStyle = colors.head;
  ctx.fillRect(0, 0, head.w, head.h);
  ctx.strokeStyle = colors.grid;
  ctx.beginPath();
  ctx.moveTo(0, head.h - 0.5);
  ctx.lineTo(p.width, head.h - 0.5);
  ctx.moveTo(head.w - 0.5, 0);
  ctx.lineTo(head.w - 0.5, p.height);
  ctx.stroke();
  ctx.restore();
}

function cells(p: PaintInput, ctx: CanvasRenderingContext2D, r1: number, r2: number, c1: number, c2: number, ox: number, oy: number): void {
  const { book, tab, sizes, zoom, colors } = p;
  const X = (c: number) => Math.round(sizes.cols.at[Math.min(c, sizes.cols.count)] * zoom + ox);
  const Y = (r: number) => Math.round(sizes.rows.at[Math.min(r, sizes.rows.count)] * zoom + oy);
  const merges = tab.merges.filter((g) => g.r1 <= r2 && g.r2 >= r1 && g.c1 <= c2 && g.c2 >= c1);
  const hidden = new Map<number, CellRange>();
  for (const g of merges) for (let r = Math.max(g.r1, r1); r <= Math.min(g.r2, r2); r++) for (let c = Math.max(g.c1, c1); c <= Math.min(g.c2, c2); c++) hidden.set(cellKey(r, c), g);

  if (tab.gridlines && zoom > 0.3) {
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let r = r1; r <= r2 + 1; r++) {
      ctx.moveTo(X(c1), Y(r) - 0.5);
      ctx.lineTo(X(c2 + 1), Y(r) - 0.5);
    }
    for (let c = c1; c <= c2 + 1; c++) {
      ctx.moveTo(X(c) - 0.5, Y(r1));
      ctx.lineTo(X(c) - 0.5, Y(r2 + 1));
    }
    ctx.stroke();
  }

  interface Box {
    r: number;
    c: number;
    x: number;
    y: number;
    w: number;
    h: number;
    look: CellLook;
    back: string;
    merged: boolean;
  }
  const boxes: Box[] = [];
  const add = (r: number, c: number, g: CellRange | null) => {
    const x = X(c);
    const y = Y(r);
    const w = X((g?.c2 ?? c) + 1) - x;
    const h = Y((g?.r2 ?? r) + 1) - y;
    if (w <= 0 || h <= 0) return;
    const cell = tab.cells.get(cellKey(r, c));
    const own = lookOf(book, tab, r, c, cell);
    const hit = tab.cf.length ? p.cf.at(r, c, cell) : null;
    const mixed = hit ? { ...own, ...hit.look } : own;
    const look = mixed.fill ? { ...mixed, fill: onPage(mixed.fill, colors) } : mixed;
    if (look.fill) {
      ctx.fillStyle = look.fill;
      ctx.fillRect(x - (tab.gridlines ? 1 : 0), y - (tab.gridlines ? 1 : 0), w + (tab.gridlines ? 1 : 0), h + (tab.gridlines ? 1 : 0));
    } else if (g) {
      ctx.fillStyle = colors.page;
      ctx.fillRect(x, y, w - 1, h - 1);
    }
    if (hit?.bar) {
      ctx.fillStyle = onPage(hit.bar.color, colors);
      ctx.globalAlpha = 0.75;
      ctx.fillRect(x + 1, y + 1, (w - 3) * hit.bar.part, h - 3);
      ctx.globalAlpha = 1;
    }
    boxes.push({ r, c, x, y, w, h, look, back: look.fill ?? colors.page, merged: g !== null });
  };
  for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (!hidden.has(cellKey(r, c))) add(r, c, null);
  for (const g of merges) add(g.r1, g.c1, g);
  // Text that starts left of the view can reach into it.
  const reach: Box[] = [];
  if (c1 > 0)
    for (let r = r1; r <= r2; r++)
      for (let c = c1 - 1; c >= Math.max(0, c1 - 12); c--) {
        const cell = tab.cells.get(cellKey(r, c));
        if (cell && cell.v !== null) {
          const look = lookOf(book, tab, r, c, cell);
          if (typeof cell.v === 'string' && !look.wrap && (!look.align || look.align === 'left')) reach.push({ r, c, x: X(c), y: Y(r), w: X(c + 1) - X(c), h: Y(r + 1) - Y(r), look, back: colors.page, merged: false });
          break;
        }
      }

  // Borders
  for (const b of boxes) {
    if (!b.look.border) continue;
    for (const [side, line] of Object.entries(b.look.border)) {
      const w = THICK[line.style] ?? 1;
      ctx.strokeStyle = line.color ? onPage(line.color, colors) : colors.ink;
      ctx.lineWidth = w;
      ctx.setLineDash(DASH[line.style] ?? []);
      ctx.beginPath();
      const [l, t, r, bt] = [b.x - 0.5, b.y - 0.5, b.x + b.w - 0.5, b.y + b.h - 0.5];
      if (side === 'left') ctx.moveTo(l, t), ctx.lineTo(l, bt);
      else if (side === 'right') ctx.moveTo(r, t), ctx.lineTo(r, bt);
      else if (side === 'top') ctx.moveTo(l, t), ctx.lineTo(r, t);
      else ctx.moveTo(l, bt), ctx.lineTo(r, bt);
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);

  // Text
  if (zoom > 0.18) for (const b of [...reach, ...boxes]) text(p, ctx, b, X);

  // Search results and the selected cell
  for (const b of boxes) {
    const k = cellKey(b.r, b.c);
    if (p.found.has(k)) {
      ctx.save();
      ctx.globalAlpha = k === p.current ? 0.5 : 0.26;
      ctx.fillStyle = colors.mark;
      ctx.fillRect(b.x, b.y, b.w - 1, b.h - 1);
      ctx.restore();
    }
    const s = p.selected;
    if (k === p.current || (s && b.r === s.r1 && b.c === s.c1)) {
      ctx.strokeStyle = k === p.current ? colors.mark : colors.accent;
      ctx.lineWidth = 2;
      ctx.strokeRect(b.x, b.y, b.w - 1, b.h - 1);
    }
  }
}

function text(p: PaintInput, ctx: CanvasRenderingContext2D, b: { r: number; c: number; x: number; y: number; w: number; h: number; look: CellLook; back: string; merged: boolean }, X: (c: number) => number): void {
  const { book, tab, zoom, colors, sizes } = p;
  const cell = tab.cells.get(cellKey(b.r, b.c));
  if (!cell || (cell.v === null && !cell.f)) return;
  const { look } = b;
  // Some programs save formulas without their results; those are worked out when the sheet is opened.
  const shown = cell.v === null ? { text: `=${cell.f}`, color: undefined } : shownText(cell, look, book.date1904);
  if (!shown.text) return;
  const pad = CELL_PAD * zoom + (look.indent ?? 0) * 9 * zoom;
  const lh = lineHeight(look) * zoom;
  ctx.font = fontOf(look, zoom);
  const measure = (t: string) => ctx.measureText(t).width;
  const align = look.align === 'justify' || look.align === 'distributed' ? 'left' : (look.align ?? (typeof cell.v === 'number' ? 'right' : typeof cell.v === 'boolean' || cell.error ? 'center' : 'left'));
  const inner = b.w - pad - CELL_PAD * zoom;
  const isNumber = typeof cell.v === 'number';
  let lines = linesOf(shown.text, look.wrap && !look.rotate ? Math.max(4, inner) : null, measure);
  if (isNumber && !look.wrap && measure(shown.text) > inner + 2) lines = ['#'.repeat(Math.max(1, Math.floor(inner / Math.max(1, measure('#')))))];

  // Text runs over empty neighbors, as in every spreadsheet.
  let [l, r] = [b.x, b.x + b.w];
  if (!look.wrap && !isNumber && !b.merged && !look.rotate) {
    const need = Math.max(...lines.map(measure)) + pad;
    const free = (c: number) => c >= 0 && c < sizes.cols.count && (tab.cells.get(cellKey(b.r, c))?.v ?? null) === null && !tab.merges.some((g) => b.r >= g.r1 && b.r <= g.r2 && c >= g.c1 && c <= g.c2);
    if (align !== 'right') for (let c = b.c + 1; r - b.x < (align === 'center' ? (need + b.w) / 2 : need) + 4 && free(c); c++) r = X(c + 1);
    if (align !== 'left') for (let c = b.c - 1; b.x + b.w - l < (align === 'center' ? (need + b.w) / 2 : need) + 4 && free(c); c--) l = X(c);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(l, b.y, r - l - 1, b.h - 1);
  ctx.clip();
  const own = shown.color ?? look.color;
  const color = readable(own && onPage(own, colors), b.back, colors.ink);
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  if (look.rotate) {
    ctx.translate(b.x + b.w / 2, b.y + b.h / 2);
    ctx.rotate(look.rotate === 255 ? Math.PI / 2 : (-look.rotate * Math.PI) / 180);
    ctx.textAlign = 'center';
    lines.forEach((t, i) => ctx.fillText(t, 0, (i - (lines.length - 1) / 2) * lh));
    ctx.restore();
    return;
  }
  const total = lines.length * lh;
  const y0 = total > b.h ? b.y + 1 : look.valign === 'top' ? b.y + 2 * zoom : look.valign === 'middle' ? b.y + (b.h - total) / 2 : b.y + b.h - total - 1 * zoom;
  const x0 = (w: number) => (align === 'right' ? b.x + b.w - CELL_PAD * zoom - w : align === 'center' ? b.x + (b.w - w) / 2 : b.x + pad);
  ctx.textAlign = 'left';
  if (cell.rich) richLines(ctx, cell.rich, lines, look, zoom, (w) => x0(w), y0, lh, b.y + b.h, (c) => readable(c ?? look.color ? onPage((c ?? look.color)!, colors) : undefined, b.back, colors.ink));
  else
    lines.forEach((t, i) => {
      const y = y0 + (i + 0.5) * lh;
      if (y - lh > b.y + b.h) return;
      const w = measure(t);
      const x = x0(w);
      ctx.fillText(t, x, y);
      decorate(ctx, look, x, y, w, zoom);
    });
  ctx.restore();
}

function decorate(ctx: CanvasRenderingContext2D, look: CellLook, x: number, y: number, w: number, zoom: number): void {
  const size = (look.size ?? 10) * FONT_PX * zoom;
  const thick = Math.max(1, size / 15);
  if (look.underline) ctx.fillRect(x, y + size * 0.42, w, thick);
  if (look.strike) ctx.fillRect(x, y, w, thick);
}

/** Text with several styles: walk through the lines and the styled pieces together. */
function richLines(ctx: CanvasRenderingContext2D, runs: TextRun[], lines: string[], look: CellLook, zoom: number, x0: (w: number) => number, y0: number, lh: number, bottom: number, colorOf: (c: string | undefined) => string): void {
  const full = runs.map((r) => r.text).join('');
  const styles = runs.flatMap((r) => [...r.text].length ? Array<TextRun>(r.text.length).fill(r) : []);
  let at = 0;
  lines.forEach((line, i) => {
    const start = Math.max(at, full.indexOf(line, at));
    at = start + line.length;
    const y = y0 + (i + 0.5) * lh;
    if (y - lh > bottom || !line) return;
    const parts: Array<{ text: string; look: CellLook; w: number }> = [];
    for (let j = 0; j < line.length; ) {
      const run = styles[start + j];
      let k = j;
      while (k < line.length && styles[start + k] === run) k++;
      const { text: _t, ...font } = run ?? { text: '' };
      const own: CellLook = { ...look, bold: font.bold, italic: font.italic, underline: font.underline, strike: font.strike, ...font };
      ctx.font = fontOf(own, zoom);
      const t = line.slice(j, k);
      parts.push({ text: t, look: own, w: ctx.measureText(t).width });
      j = k;
    }
    let x = x0(parts.reduce((s, q) => s + q.w, 0));
    for (const q of parts) {
      ctx.font = fontOf(q.look, zoom);
      ctx.fillStyle = colorOf(q.look.color);
      const dy = q.look.super === 'super' ? -lh * 0.2 : q.look.super === 'sub' ? lh * 0.18 : 0;
      ctx.fillText(q.text, x, y + dy);
      decorate(ctx, q.look, x, y, q.w, zoom);
      x += q.w;
    }
  });
}
