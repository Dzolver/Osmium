import React, { useMemo } from 'react';
import { ovalLine, quillLine, roundBox, seedOf, type QPt, type QuillLine } from '../../../shared/quill';
import type { CanvasNode } from '../../../shared/types';

/** The outline of a card, drawn by hand. Null for what has none: plain text and sticky notes. */
export function frameLine(n: CanvasNode, x = 0, y = 0): QuillLine | null {
  const kind = n.type === 'text' ? (n.person ? 'person' : n.shape ?? 'card') : n.type;
  if (n.ink || kind === 'plain' || kind === 'sticky') return null;
  const [w, h] = [n.width, n.height];
  const box = (): QPt[] => {
    if (kind === 'ellipse') return ovalLine(x, y, w, h);
    if (kind === 'decision') return [[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2], [x + w / 2 + 4, y - 3]];
    return roundBox(x, y, w, h, kind === 'pill' ? h / 2 : kind === 'group' ? 12 : 7);
  };
  return quillLine(box(), kind === 'group' ? 1.9 : 2.3, seedOf(n.id), { wobble: 0.9, dry: kind === 'group' ? 0.42 : 0.3, closed: true, step: 4 });
}

export const QuillFrame: React.FC<{ node: CanvasNode }> = React.memo(
  ({ node }) => {
    const l = useMemo(() => frameLine(node), [node]);
    return l && (
      <svg className="bd-quill" aria-hidden="true">
        <path d={l.d} strokeWidth={l.w} />
      </svg>
    );
  },
  (a, b) => a.node.width === b.node.width && a.node.height === b.node.height && a.node.shape === b.node.shape && a.node.type === b.node.type && a.node.person === b.node.person
);
QuillFrame.displayName = 'QuillFrame';

let probe: SVGPathElement | null = null;
const sampled = new Map<string, QPt[][]>();
/** The points along the lines of an SVG path. */
function pointsOf(d: string): QPt[][] {
  const had = sampled.get(d);
  if (had) return had;
  probe ??= document.createElementNS('http://www.w3.org/2000/svg', 'path');
  const out = d.split(/(?=M)/).filter((p) => p.length > 1).map((part) => {
    probe!.setAttribute('d', part);
    const l = probe!.getTotalLength();
    const k = Math.max(1, Math.ceil(l / 5));
    return Array.from({ length: k + 1 }, (_, i) => {
      const p = probe!.getPointAtLength((l * i) / k);
      return [p.x, p.y] as QPt;
    });
  });
  if (sampled.size > 3000) sampled.clear();
  sampled.set(d, out);
  return out;
}

/** A line of the board, drawn with the quill. */
export function quillPath(d: string, width: number, id: string, dash?: boolean): QuillLine {
  const seed = seedOf(id);
  const lines = pointsOf(d).map((p, i) => quillLine(p, width * 1.15, seed + i, { wobble: 1, dry: 0.32, step: 4, dash: dash ? [width * 4, width * 3] : undefined }));
  return { d: lines.map((l) => l.d).join(''), w: lines[0]?.w ?? width };
}
/** An arrowhead in two strokes. */
export const quillHead = ([tip, a, b]: ReadonlyArray<{ x: number; y: number }>, width: number, id: string): QuillLine =>
  quillLine([[a.x, a.y], [(a.x + tip.x) / 2, (a.y + tip.y) / 2], [tip.x, tip.y], [(b.x + tip.x) / 2, (b.y + tip.y) / 2], [b.x, b.y]], width * 1.15, seedOf(id) + 3, { dry: 0.12 });
