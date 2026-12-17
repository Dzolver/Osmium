/** Gallery collage maths: sizes, first placement and the gentle "bubble" overlap relaxation. */
import { findFreeSpot } from './canvasLayout';

export interface CollageItem {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export const COLLAGE_GAP = 14;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** A pleasantly varied width per image (170–270 px), stable for the same path. */
export function collageWidth(id: string): number {
  return 170 + (hash(id) % 101);
}

/** Tiny, stable tilt for the collage look (−2.2° … 2.2°). */
export function collageTilt(id: string): number {
  return ((hash(`${id}#tilt`) % 45) - 22) / 10;
}

/** Height for a width and an aspect ratio (w / h), clamped so panoramas and strips stay usable. */
export function collageHeight(w: number, aspect: number | undefined): number {
  const a = aspect && Number.isFinite(aspect) && aspect > 0 ? Math.min(3, Math.max(0.33, aspect)) : 4 / 3;
  return Math.round(w / a);
}

/**
 * Organic masonry for many images at once: shortest-column-first, columns as wide as the widest
 * item, each image nudged within its column for a hand-laid look. Centred on (cx, cy).
 */
export function masonry(items: Array<{ id: string; w: number; h: number }>, cx = 0, cy = 0): CollageItem[] {
  if (items.length === 0) return [];
  const colW = Math.max(...items.map((i) => i.w)) + COLLAGE_GAP;
  const avgH = items.reduce((t, i) => t + i.h, 0) / items.length;
  // Aim for a roughly 16:10 overall shape.
  const cols = Math.max(1, Math.round(Math.sqrt((items.length * avgH * 1.6) / colW)));
  const heights = new Array<number>(cols).fill(0);
  const out: CollageItem[] = [];
  for (const it of items) {
    let c = 0;
    for (let k = 1; k < cols; k++) if (heights[k] < heights[c]) c = k;
    const slack = colW - COLLAGE_GAP - it.w;
    const nudge = slack > 0 ? (hash(`${it.id}#x`) % (slack + 1)) : 0;
    out.push({ id: it.id, x: c * colW + nudge, y: heights[c], w: it.w, h: it.h });
    heights[c] += it.h + COLLAGE_GAP + (hash(`${it.id}#y`) % 10);
  }
  const totalW = cols * colW;
  const totalH = Math.max(...heights);
  for (const o of out) {
    o.x += cx - totalW / 2;
    o.y += cy - totalH / 2;
  }
  return out;
}

/** Place items without a position: a few near the centre among the others, many as a new masonry block. */
export function placeNewItems(placed: CollageItem[], toPlace: Array<{ id: string; w: number; h: number }>): CollageItem[] {
  if (toPlace.length === 0) return [];
  if (placed.length === 0) return masonry(toPlace);
  if (toPlace.length > 12) {
    const b = collageBounds(placed)!;
    const block = masonry(toPlace);
    const bb = collageBounds(block)!;
    const dx = b.maxX + 80 - bb.minX;
    const dy = (b.minY + b.maxY) / 2 - (bb.minY + bb.maxY) / 2;
    return block.map((it) => ({ ...it, x: it.x + dx, y: it.y + dy }));
  }
  const rects = placed.map((p) => ({ x: p.x, y: p.y, width: p.w, height: p.h }));
  const out: CollageItem[] = [];
  for (const it of toPlace) {
    const spot = findFreeSpot(rects, 0, 0, it.w, it.h, 24, COLLAGE_GAP);
    rects.push({ x: spot.x, y: spot.y, width: it.w, height: it.h });
    out.push({ id: it.id, x: spot.x, y: spot.y, w: it.w, h: it.h });
  }
  return out;
}

/**
 * One step of overlap relaxation: overlapping items push each other apart along the shallower
 * axis by `strength` of the overlap (small values give the soft bubble motion). `fixedId` (the
 * item being dragged) never moves. Uses a spatial grid so large galleries stay fast.
 * Returns the largest distance any item moved.
 */
export function relaxStep(items: CollageItem[], fixedId: string | null, strength = 0.2, gap = COLLAGE_GAP): number {
  const cell = 320;
  const grid = new Map<string, number[]>();
  const key = (cx: number, cy: number) => `${cx},${cy}`;
  items.forEach((it, i) => {
    const x0 = Math.floor(it.x / cell);
    const x1 = Math.floor((it.x + it.w) / cell);
    const y0 = Math.floor(it.y / cell);
    const y1 = Math.floor((it.y + it.h) / cell);
    for (let cx = x0; cx <= x1; cx++)
      for (let cy = y0; cy <= y1; cy++) {
        const k = key(cx, cy);
        const list = grid.get(k);
        if (list) list.push(i);
        else grid.set(k, [i]);
      }
  });

  const dx = new Float64Array(items.length);
  const dy = new Float64Array(items.length);
  const seen = new Set<number>();
  for (const list of grid.values()) {
    for (let p = 0; p < list.length; p++) {
      for (let q = p + 1; q < list.length; q++) {
        const i = Math.min(list[p], list[q]);
        const j = Math.max(list[p], list[q]);
        const pairKey = i * 1_000_003 + j;
        if (seen.has(pairKey)) continue;
        seen.add(pairKey);
        const a = items[i];
        const b = items[j];
        const ox = Math.min(a.x + a.w + gap - b.x, b.x + b.w + gap - a.x);
        const oy = Math.min(a.y + a.h + gap - b.y, b.y + b.h + gap - a.y);
        if (ox <= 0 || oy <= 0) continue;
        const aFixed = a.id === fixedId;
        const bFixed = b.id === fixedId;
        if (aFixed && bFixed) continue;
        // Push along the axis that needs the smaller move; direction from centre to centre.
        const acx = a.x + a.w / 2;
        const bcx = b.x + b.w / 2;
        const acy = a.y + a.h / 2;
        const bcy = b.y + b.h / 2;
        let px = 0;
        let py = 0;
        if (ox < oy) px = (acx <= bcx ? -1 : 1) * ox;
        else py = (acy <= bcy ? -1 : 1) * oy;
        const shareA = aFixed ? 0 : bFixed ? 1 : 0.5;
        const shareB = bFixed ? 0 : aFixed ? 1 : 0.5;
        dx[i] += px * shareA * strength;
        dy[i] += py * shareA * strength;
        dx[j] -= px * shareB * strength;
        dy[j] -= py * shareB * strength;
      }
    }
  }
  let maxMove = 0;
  items.forEach((it, i) => {
    if (it.id === fixedId) return;
    // Cap per-step movement so pushes look like a soft drift, not a jump.
    const mx = Math.max(-24, Math.min(24, dx[i]));
    const my = Math.max(-24, Math.min(24, dy[i]));
    it.x += mx;
    it.y += my;
    maxMove = Math.max(maxMove, Math.abs(mx), Math.abs(my));
  });
  return maxMove;
}

export function collageBounds(items: CollageItem[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (items.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const it of items) {
    minX = Math.min(minX, it.x);
    minY = Math.min(minY, it.y);
    maxX = Math.max(maxX, it.x + it.w);
    maxY = Math.max(maxY, it.y + it.h);
  }
  return { minX, minY, maxX, maxY };
}
