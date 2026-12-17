/** Placement helpers for the moodboard canvas (pure, unit-tested). */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Side = 'top' | 'right' | 'bottom' | 'left';

const overlaps = (a: Rect, b: Rect, gap: number) =>
  a.x < b.x + b.width + gap && a.x + a.width + gap > b.x && a.y < b.y + b.height + gap && a.y + a.height + gap > b.y;

/**
 * Find a free spot for a new card of size w×h as close as possible to (cx, cy) — its preferred
 * centre — so new cards never stack exactly on top of each other. Searches outward in rings
 * on the grid; falls back to the preferred spot if the area is completely full.
 */
export function findFreeSpot(
  existing: readonly Rect[],
  cx: number,
  cy: number,
  w: number,
  h: number,
  grid = 24,
  gap = 24
): { x: number; y: number } {
  const snap = (v: number) => Math.round(v / grid) * grid;
  const start = { x: snap(cx - w / 2), y: snap(cy - h / 2) };
  const free = (x: number, y: number) => !existing.some((r) => overlaps({ x, y, width: w, height: h }, r, gap));
  if (free(start.x, start.y)) return start;
  const step = grid * 2;
  for (let ring = 1; ring <= 40; ring++) {
    const candidates: Array<{ x: number; y: number; d: number }> = [];
    for (let i = -ring; i <= ring; i++) {
      for (const [dx, dy] of [
        [i, -ring],
        [i, ring],
        [-ring, i],
        [ring, i],
      ]) {
        const x = start.x + dx * step;
        const y = start.y + dy * step;
        candidates.push({ x, y, d: Math.hypot(dx * step, dy * step * 1.4) });
      }
    }
    candidates.sort((a, b) => a.d - b.d);
    const hit = candidates.find((c) => free(c.x, c.y));
    if (hit) return { x: hit.x, y: hit.y };
  }
  return start;
}

/**
 * Where to put a card created by dropping a connector on empty space: the card's side facing
 * the connector's start sits at the drop point. Returns the card position and that side.
 */
export function placeAtConnectorEnd(
  from: { x: number; y: number },
  drop: { x: number; y: number },
  w: number,
  h: number
): { x: number; y: number; side: Side } {
  const dx = drop.x - from.x;
  const dy = drop.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { x: drop.x, y: drop.y - h / 2, side: 'left' }
      : { x: drop.x - w, y: drop.y - h / 2, side: 'right' };
  }
  return dy >= 0
    ? { x: drop.x - w / 2, y: drop.y, side: 'top' }
    : { x: drop.x - w / 2, y: drop.y - h, side: 'bottom' };
}
