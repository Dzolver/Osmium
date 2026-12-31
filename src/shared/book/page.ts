/** How the pages of books are shown (0.39): the same for all of them. Their size and margins are part of each book, see paper.ts. */
import { layoutFor, type BookLayout } from './paper';

export interface BookPage {
  /** The whole page, larger or smaller; what stands on each page stays. */
  zoom: number;
  /** Thin lines where the margins end. */
  guides: boolean;
}
export const DEFAULT_BOOK_PAGE: BookPage = { zoom: 1, guides: true };
export const ZOOM_LIMITS: [number, number, number] = [0.5, 2, 0.1];

export function cleanBookPage(raw: unknown): BookPage {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const [min, max] = ZOOM_LIMITS;
  return {
    zoom: typeof r.zoom === 'number' && Number.isFinite(r.zoom) ? Math.round(Math.min(max, Math.max(min, r.zoom)) * 10) / 10 : 1,
    guides: typeof r.guides === 'boolean' ? r.guides : true,
  };
}

/** One point in millimetres. */
export const PT = 25.4 / 72;
/** Room between two sheets. */
export const SHEET_GAP = 24;
/** Lines of text that the number and title of a chapter take on its first page. */
export const HEAD_LINES = 4;
/** Screen px per mm at 100%: a text of the usual size for this paper is 20 px. */
export const pxPerMm = (l: Pick<BookLayout, 'w' | 'h'>): number => 20 / (layoutFor(l.w, l.h).size * PT);

/** Every size of the page as a multiple of `--mm`. */
export function paperVars(l: BookLayout): Record<string, string> {
  const mm = (n: number) => `calc(${Math.round(n * 1000) / 1000} * var(--mm))`;
  return {
    '--page-w': mm(l.w),
    '--page-h': mm(l.h),
    '--page-side': mm(l.side),
    '--page-top': mm(l.top),
    '--page-bottom': mm(l.bottom),
    '--ts-body-size': mm(l.size * PT),
    '--ts-body-spacing': String(l.spacing),
    '--head': `${Math.round(HEAD_LINES * l.spacing * 100) / 100}em`,
  };
}
/**
 * `--mm` is one millimetre of the paper on the screen. The scale of the interface is taken out of it.
 * In a narrow pane the whole page gets smaller, so that every page keeps its lines.
 */
export function bookPageVars(l: BookLayout, p: BookPage): Record<string, string> {
  const own = `${Math.round(pxPerMm(l) * p.zoom * 1000) / 1000}px / var(--ui-scale, 1)`;
  return { '--mm': `clamp(calc(${own} * 0.55), calc((100cqw - 40px) / ${l.w}), calc(${own}))`, ...paperVars(l) };
}
