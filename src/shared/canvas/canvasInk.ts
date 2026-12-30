/** Drawings made with the quill on a board: strokes that are kept as one item. Pure. */
import { quillLine, thinOut, type QPt, type QuillLine } from '../quill';
import type { CanvasInk, CanvasNode } from '../types';

export const NIBS = [
  { w: 1.8, name: 'Fine' },
  { w: 3.4, name: 'Medium' },
  { w: 6.5, name: 'Broad' },
] as const;

const r1 = (v: number) => Math.round(v * 10) / 10;

interface Stroke {
  w: number;
  pts: QPt[];
}
export const strokesOf = (ink: CanvasInk): Stroke[] =>
  ink.s.map(({ w, p }) => ({ w, pts: Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2], p[i * 2 + 1]] as QPt) }));

/** An item around strokes that are given in the coordinates of the board. */
export function inkNode(id: string, strokes: readonly Stroke[], color?: string): CanvasNode {
  let [x, y, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of strokes)
    for (const [px, py] of s.pts) {
      const pad = s.w / 2 + 2;
      x = Math.min(x, px - pad);
      y = Math.min(y, py - pad);
      r = Math.max(r, px + pad);
      b = Math.max(b, py + pad);
    }
  // Items have a smallest size; a dot sits in the middle of it.
  const room = (from: number, to: number) => (to - from < 24 ? (from + to) / 2 - 12 : from);
  const [x0, y0] = [Math.floor(room(x, r)), Math.floor(room(y, b))];
  const width = Math.max(24, Math.ceil(r - x0));
  const height = Math.max(24, Math.ceil(b - y0));
  return {
    id, type: 'text', text: '', x: x0, y: y0, width, height, ...(color && color !== 'default' ? { color } : {}),
    ink: { w: width, h: height, s: strokes.map((s) => ({ w: s.w, p: s.pts.flatMap(([px, py]) => [r1(px - x0), r1(py - y0)]) })) },
  };
}

/** What was drawn, with only the points it needs. */
export const penStroke = (pts: readonly QPt[], w: number): Stroke => ({ w, pts: thinOut(pts, 0.35) });

/** Add a stroke to a drawing that still has the size it was drawn at; null when it hasn't. */
export function addStroke(n: CanvasNode, stroke: Stroke): CanvasNode | null {
  if (!n.ink || n.ink.w !== n.width || n.ink.h !== n.height) return null;
  const old = strokesOf(n.ink).map((s) => ({ w: s.w, pts: s.pts.map(([x, y]) => [x + n.x, y + n.y] as QPt) }));
  return { ...n, ...inkNode(n.id, [...old, stroke], n.color) };
}

/** Between two strokes of a word or a sketch: near in place. */
export function isNextTo(n: CanvasNode, stroke: Stroke, by = 60): boolean {
  return stroke.pts.some(([x, y]) => x > n.x - by && x < n.x + n.width + by && y > n.y - by && y < n.y + n.height + by);
}

export const inkLines = (ink: CanvasInk): Array<QuillLine & { track: string }> =>
  strokesOf(ink).map((s, i) => ({ ...quillLine(s.pts, s.w, i * 13 + s.pts.length), track: `M${s.pts.map(([x, y]) => `${x} ${y}`).join('L')}${s.pts.length === 1 ? 'h0.1' : ''}` }));
