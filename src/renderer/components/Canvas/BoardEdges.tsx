import React from 'react';
import { drawEdge, type Pt } from '../../../shared/canvas/canvasRoute';
import type { KinLine } from '../../../shared/canvas/family';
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

/** A line of a family tree. One for a child of two parents, though the board keeps an arrow from each. */
export const FamilyLine = React.memo<{ line: KinLine; selected: boolean }>(({ line, selected }) => {
  const e = line.edges[0];
  const w = e.thick ? 4 : 2.25;
  return (
    <g className={`bd-edge kin ${selected ? 'sel' : ''}`} data-edge={line.id} style={boardTint(e.color)}>
      {selected && <path className="glow" d={line.path} />}
      <path className="line" d={line.path} strokeWidth={w} strokeDasharray={e.dash ? `${w * 3} ${w * 2.6}` : undefined} />
      {line.dot && <circle cx={line.dot.x} cy={line.dot.y} r={4.5} />}
      <path className="grab" d={line.path} />
    </g>
  );
});
FamilyLine.displayName = 'FamilyLine';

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
