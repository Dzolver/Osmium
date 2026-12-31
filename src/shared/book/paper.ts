/**
 * The paper of a book (0.40): its size, margins, text size and line spacing, in millimetres and
 * points as on real paper. Written as one readable line in the book's note, for example
 * `page: "A5; margins 18 16 21; text 10; spacing 1.6"`. Pure.
 */
export interface Paper {
  id: string;
  name: string;
  /** Millimetres. */
  w: number;
  h: number;
  about: string;
}
export const PAPERS: readonly Paper[] = [
  { id: 'A6', name: 'A6', w: 105, h: 148, about: 'Pocket book' },
  { id: 'Pocket', name: 'Pocket 4.25 × 6.87 in', w: 108, h: 174.5, about: 'Mass-market paperback' },
  { id: 'B6', name: 'B6', w: 125, h: 176, about: 'Light novel, manga' },
  { id: 'Digest', name: 'Digest 5.5 × 8.5 in', w: 139.7, h: 215.9, about: 'Paperback' },
  { id: 'A5', name: 'A5', w: 148, h: 210, about: 'Novel' },
  { id: 'Trade', name: 'Trade 6 × 9 in', w: 152.4, h: 228.6, about: 'Trade paperback' },
  { id: 'Royal', name: 'Royal 6.14 × 9.21 in', w: 156, h: 234, about: 'Hardcover' },
  { id: 'B5', name: 'B5', w: 176, h: 250, about: 'Textbook' },
  { id: 'Square', name: 'Square 210 mm', w: 210, h: 210, about: 'Picture book' },
  { id: 'A4', name: 'A4', w: 210, h: 297, about: 'Documents, rule books' },
  { id: 'Letter', name: 'US Letter 8.5 × 11 in', w: 215.9, h: 279.4, about: 'Documents in North America' },
  { id: 'Legal', name: 'US Legal 8.5 × 14 in', w: 215.9, h: 355.6, about: 'Long documents' },
  { id: 'A3', name: 'A3', w: 297, h: 420, about: 'Large format, twice A4' },
];
export const A4 = PAPERS.find((p) => p.id === 'A4')!;
export const PAPER_MIN = 60;
export const PAPER_MAX = 600;

export interface BookLayout {
  /** One of PAPERS, or 'Custom'. */
  paper: string;
  w: number;
  h: number;
  top: number;
  side: number;
  bottom: number;
  /** Points. */
  size: number;
  spacing: number;
}
export const LAYOUT_LIMITS: Record<'top' | 'side' | 'bottom' | 'size' | 'spacing', [number, number, number]> = {
  top: [5, 80, 1], side: [5, 80, 1], bottom: [5, 80, 1], size: [6, 24, 0.5], spacing: [1, 3, 0.05],
};
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const near = (v: number, step: number) => Math.round(Math.round(v / step) * step * 100) / 100;

/** What suits a paper of this size: about 60 letters in a line and a little more room below than above. */
export function layoutFor(w: number, h: number, paper = 'Custom'): BookLayout {
  return {
    paper, w, h,
    top: Math.round(clamp(h * 0.086, 9, 40)), side: Math.round(clamp(w * 0.108, 9, 40)), bottom: Math.round(clamp(h * 0.1, 11, 45)),
    size: near(clamp(9 + (w - 105) * 0.024, 7, 16), 0.5), spacing: 1.6,
  };
}
export const DEFAULT_LAYOUT: BookLayout = layoutFor(148, 210, 'A5');

export function cleanLayout(l: BookLayout): BookLayout {
  const known = PAPERS.find((p) => p.id === l.paper);
  const out = { ...l, paper: known ? known.id : 'Custom', w: known?.w ?? near(clamp(l.w, PAPER_MIN, PAPER_MAX), 0.1), h: known?.h ?? near(clamp(l.h, PAPER_MIN, PAPER_MAX), 0.1) };
  for (const [k, [min, max, step]] of Object.entries(LAYOUT_LIMITS) as Array<[keyof typeof LAYOUT_LIMITS, [number, number, number]]>) out[k] = near(clamp(Number.isFinite(l[k]) ? l[k] : layoutFor(out.w, out.h)[k], min, max), step);
  // Room for a few words and a few lines.
  out.side = Math.min(out.side, Math.floor((out.w - 40) / 2));
  const spare = out.h - 45;
  if (out.top + out.bottom > spare) {
    const k = spare / (out.top + out.bottom);
    out.top = Math.max(1, Math.floor(out.top * k));
    out.bottom = Math.max(1, Math.floor(out.bottom * k));
  }
  return out;
}

export const layoutText = (l: BookLayout): string =>
  `${l.paper === 'Custom' ? `${l.w} x ${l.h} mm` : l.paper}; margins ${l.top} ${l.side} ${l.bottom}; text ${l.size}; spacing ${l.spacing}`;

/** Reads that line; what is missing or wrong is filled in to suit the paper. */
export function readLayout(v: unknown): BookLayout {
  if (typeof v !== 'string' || !v.trim() || v.length > 300) return DEFAULT_LAYOUT;
  const [first, ...rest] = v.split(';').map((s) => s.trim());
  const size = first.match(/^([\d.]+)\s*[x×]\s*([\d.]+)/i);
  const known = PAPERS.find((p) => p.id.toLowerCase() === first.toLowerCase());
  if (!known && !size) return DEFAULT_LAYOUT;
  const base = known ? layoutFor(known.w, known.h, known.id) : layoutFor(clamp(Number(size![1]) || 148, PAPER_MIN, PAPER_MAX), clamp(Number(size![2]) || 210, PAPER_MIN, PAPER_MAX));
  for (const part of rest) {
    const n = (part.match(/[\d.]+/g) ?? []).map(Number).filter(Number.isFinite);
    if (/^margins/i.test(part) && n.length === 3) [base.top, base.side, base.bottom] = n;
    else if (/^text/i.test(part) && n.length) base.size = n[0];
    else if (/^spacing/i.test(part) && n.length) base.spacing = n[0];
  }
  return cleanLayout(base);
}

/** In words, how large a page is beside A4. */
export function besideA4(w: number, h: number): string {
  const part = (w * h) / (A4.w * A4.h);
  if (Math.abs(part - 1) < 0.015) return Math.abs(w - A4.w) < 1 ? 'the same size as A4' : 'as much paper as A4';
  const [, words] = ([[0.25, 'a quarter of A4'], [0.5, 'half of A4'], [2, 'twice A4']] as const).find(([v]) => Math.abs(part / v - 1) < 0.02) ?? [0, ''];
  return words || `${Math.round(part * 100)}% of A4`;
}

/** The same book on another paper: what was set by hand keeps its proportion. */
export function withPaper(l: BookLayout, paper: string, w: number, h: number): BookLayout {
  const was = layoutFor(l.w, l.h);
  const now = layoutFor(w, h, paper);
  for (const k of ['top', 'side', 'bottom', 'size'] as const) if (l[k] !== was[k]) now[k] = (l[k] * now[k]) / was[k];
  return cleanLayout({ ...now, spacing: l.spacing });
}
