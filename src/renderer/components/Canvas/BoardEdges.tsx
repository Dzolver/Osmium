import React from 'react';
import { drawEdge, type Pt } from '../../../shared/canvas/canvasRoute';
import type { CanvasEdge } from '../../../shared/types';
import { boardTint } from './boardLook';

const tri = (h: [Pt, Pt, Pt]) => h.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

/** One arrow. Drawn again only when it, its path or its selection changes. */
export const BoardEdge = React.memo<{ edge: CanvasEdge; points: Pt[]; selected: boolean }>(({ edge, points, selected }) => {
  const d = drawEdge(edge, points);
  return (
    <g className={`bd-edge ${selected ? 'sel' : ''}`} data-edge={edge.id} style={boardTint(edge.color)}>
      {selected && <path className="glow" d={d.line} />}
      <path className="line" d={d.line} strokeWidth={d.width} strokeDasharray={edge.dash ? `${d.width * 3} ${d.width * 2.6}` : undefined} />
      {d.heads.map((h, i) => (
        <polygon key={i} points={tri(h)} />
      ))}
      <path className="grab" d={d.line} />
    </g>
  );
});
BoardEdge.displayName = 'BoardEdge';

export const BoardLabel = React.memo<{ edge: CanvasEdge; points: Pt[] }>(({ edge, points }) => {
  const { label } = drawEdge(edge, points);
  return (
    <div className="bd-label" style={{ left: label.x, top: label.y, ...boardTint(edge.color) }}>
      {edge.label}
    </div>
  );
});
BoardLabel.displayName = 'BoardLabel';

/** The arrow being drawn right now. */
export const DraftEdge: React.FC<{ points: Pt[] }> = ({ points }) => {
  const d = drawEdge({ fromSide: 'right', toSide: 'left', toEnd: 'arrow' }, points);
  return (
    <g className="bd-edge draft">
      <path className="line" d={d.line} strokeWidth={d.width} />
      {d.heads.map((h, i) => (
        <polygon key={i} points={tri(h)} />
      ))}
    </g>
  );
};
