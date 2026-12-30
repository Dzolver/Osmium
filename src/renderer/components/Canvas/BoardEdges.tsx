import React from 'react';
import { drawEdge, type Pt } from '../../../shared/canvas/canvasRoute';
import type { KinLine } from '../../../shared/canvas/family';
import type { CanvasEdge } from '../../../shared/types';
import { boardTint } from './boardLook';
import { quillHead, quillPath } from './QuillFrame';

const tri = (h: [Pt, Pt, Pt]) => h.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

/** One arrow. Drawn again only when it, its path or its selection changes. */
export const BoardEdge = React.memo<{ edge: CanvasEdge; points: Pt[]; selected: boolean; quill?: boolean }>(({ edge, points, selected, quill }) => {
  const d = drawEdge(edge, points);
  const q = quill ? quillPath(d.line, d.width, edge.id, edge.dash) : null;
  return (
    <g className={`bd-edge ${selected ? 'sel' : ''}`} data-edge={edge.id} style={boardTint(edge.color)}>
      {selected && <path className="glow" d={d.line} />}
      {q ? (
        <path className="line" d={q.d} strokeWidth={q.w} />
      ) : (
        <path className="line" d={d.line} strokeWidth={d.width} strokeDasharray={edge.dash ? `${d.width * 3} ${d.width * 2.6}` : undefined} />
      )}
      {d.heads.map((h, i) => {
        const l = q && quillHead(h, d.width, edge.id);
        return l ? <path key={i} className="line" d={l.d} strokeWidth={l.w} /> : <polygon key={i} points={tri(h)} />;
      })}
      <path className="grab" d={d.line} />
    </g>
  );
});
BoardEdge.displayName = 'BoardEdge';

/** A line of a family tree. One for a child of two parents, though the board keeps an arrow from each. */
export const FamilyLine = React.memo<{ line: KinLine; selected: boolean; quill?: boolean }>(({ line, selected, quill }) => {
  const e = line.edges[0];
  const w = e.thick ? 4 : 2.25;
  const q = quill ? quillPath(line.path, w, line.id, e.dash) : null;
  return (
    <g className={`bd-edge kin ${selected ? 'sel' : ''}`} data-edge={line.id} style={boardTint(e.color)}>
      {selected && <path className="glow" d={line.path} />}
      <path className="line" d={q?.d ?? line.path} strokeWidth={q?.w ?? w} strokeDasharray={e.dash && !q ? `${w * 3} ${w * 2.6}` : undefined} />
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
