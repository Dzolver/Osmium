/**
 * The page a book is written on (0.39). It has its own size, margins and line spacing, apart from
 * those of notes, and keeps its size and its line breaks when the interface is made larger or smaller.
 */
export interface BookPage {
  /** Size of the text, width of the page and its margins, in px at 100%. */
  size: number;
  width: number;
  side: number;
  top: number;
  bottom: number;
  spacing: number;
  /** The whole page, larger or smaller; line breaks stay. */
  zoom: number;
  /** Thin lines where the margins end. */
  guides: boolean;
}
type Size = Exclude<keyof BookPage, 'guides'>;
export const DEFAULT_BOOK_PAGE: BookPage = { size: 20, width: 920, side: 92, top: 84, bottom: 120, spacing: 1.7, zoom: 1, guides: true };
/** Least, most, step. */
export const BOOK_PAGE_LIMITS: Record<Size, [number, number, number]> = {
  size: [12, 36, 1], width: [480, 1400, 20], side: [16, 300, 4], top: [16, 400, 4], bottom: [16, 400, 4], spacing: [1, 3, 0.05], zoom: [0.5, 2, 0.1],
};

export function cleanBookPage(raw: unknown): BookPage {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_BOOK_PAGE };
  for (const key of Object.keys(BOOK_PAGE_LIMITS) as Size[]) {
    const [min, max, step] = BOOK_PAGE_LIMITS[key];
    const v = r[key];
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = Math.round(Math.round(Math.min(max, Math.max(min, v)) / step) * step * 100) / 100;
  }
  // At least a few words fit between the margins.
  out.side = Math.min(out.side, Math.floor((out.width - 240) / 2));
  if (typeof r.guides === 'boolean') out.guides = r.guides;
  return out;
}

/**
 * `--bk` is one px of the page, with the scale of the interface taken out of it. In a narrow pane the
 * side margins give way first, then the page shrinks a little, and only then line breaks change.
 */
export function bookPageVars(p: BookPage): Record<string, string> {
  const px = (n: number) => `calc(${n} * var(--bk))`;
  const text = p.width - 2 * p.side;
  const own = `${p.zoom}px / var(--ui-scale, 1)`;
  return {
    '--bk': `clamp(calc(${own} * 0.9), calc((100cqw - 90px) / ${text}), calc(${own}))`,
    // The text is as wide as set, whatever became of the margins.
    '--bk-width': `calc(${text} * var(--bk) + 2 * var(--bk-side) + 2px)`,
    '--bk-side': `clamp(24px, calc((100cqw - 42px - ${text} * var(--bk)) / 2), ${px(p.side)})`,
    '--bk-top': px(p.top),
    '--bk-bottom': px(p.bottom),
    '--ts-body-size': px(p.size),
    '--ts-body-spacing': String(p.spacing),
  };
}
