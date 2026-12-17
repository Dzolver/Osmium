/**
 * Gallery grid: images snap to a grid of square cells and pack together like Tetris blocks
 * (CSS grid "dense" packing). Each image spans cols × rows cells; resizing one makes the others
 * reflow. The grid scrolls vertically (fixed columns) or horizontally (fixed rows).
 */

export type GalleryDirection = 'vertical' | 'horizontal';

export interface GalleryGrid {
  /** Image paths in the user's order (images not listed yet appear first, newest first). */
  order: string[];
  /** path -> [column span, row span] */
  spans: Record<string, [number, number]>;
  direction: GalleryDirection;
  /** Target cell size in px (the real size stretches to fill the width/height exactly). */
  cell: number;
}

export const GALLERY_CELL_MIN = 90;
export const GALLERY_CELL_MAX = 360;
export const GALLERY_MAX_SPAN = 6;
export const GALLERY_GAP = 8;

export function resolveGalleryGrid(raw: unknown): GalleryGrid {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<GalleryGrid>;
  const spans: Record<string, [number, number]> = {};
  if (r.spans && typeof r.spans === 'object') {
    for (const [k, v] of Object.entries(r.spans)) {
      if (Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n) && n >= 1 && n <= GALLERY_MAX_SPAN)) {
        spans[k] = [v[0], v[1]];
      }
    }
  }
  return {
    order: Array.isArray(r.order) ? r.order.filter((x): x is string => typeof x === 'string') : [],
    spans,
    direction: r.direction === 'horizontal' ? 'horizontal' : 'vertical',
    cell:
      typeof r.cell === 'number' && Number.isFinite(r.cell)
        ? Math.min(GALLERY_CELL_MAX, Math.max(GALLERY_CELL_MIN, Math.round(r.cell)))
        : 180,
  };
}

/** Put images in the saved order; images not in it yet go first (they're the newest). */
export function orderImages<T extends { path: string; modifiedAt: number }>(images: T[], order: string[]): T[] {
  const index = new Map(order.map((p, i) => [p, i]));
  const known = images.filter((i) => index.has(i.path)).sort((a, b) => index.get(a.path)! - index.get(b.path)!);
  const fresh = images.filter((i) => !index.has(i.path)).sort((a, b) => b.modifiedAt - a.modifiedAt);
  return [...fresh, ...known];
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** A first size from the picture's shape: wide → 2×1, tall → 1×2, some feature tiles 2×2. */
export function defaultSpan(path: string, aspect: number | undefined): [number, number] {
  if (!aspect || !Number.isFinite(aspect)) return [1, 1];
  if (aspect >= 2.2) return [3, 1];
  if (aspect >= 1.55) return [2, 1];
  if (aspect <= 0.6) return [1, 2];
  if (hash(path) % 7 === 0) return [2, 2];
  return [1, 1];
}

/** Keep a span inside the grid's fixed dimension (columns when vertical, rows when horizontal). */
export function clampSpan(span: [number, number], direction: GalleryDirection, fixedCount: number): [number, number] {
  const max = Math.max(1, Math.min(GALLERY_MAX_SPAN, fixedCount));
  const c = Math.max(1, Math.min(direction === 'vertical' ? max : GALLERY_MAX_SPAN, span[0]));
  const r = Math.max(1, Math.min(direction === 'horizontal' ? max : GALLERY_MAX_SPAN, span[1]));
  return [c, r];
}

/** Move `id` to the position of `targetId` (the others shift to make room). */
export function moveInOrder(order: string[], id: string, targetId: string): string[] {
  if (id === targetId) return order;
  const from = order.indexOf(id);
  const to = order.indexOf(targetId);
  if (from < 0 || to < 0) return order;
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}

/** How many cells fit across the fixed dimension, and their exact size to fill it. */
export function gridMetrics(available: number, cell: number, gap = GALLERY_GAP): { count: number; size: number } {
  const count = Math.max(1, Math.floor((available + gap) / (cell + gap)));
  const size = Math.max(40, (available - gap * (count - 1)) / count);
  return { count, size };
}
