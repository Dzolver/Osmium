import React, { useState } from 'react';
import { dropSide, type Side } from '../../panes';

/** Lies over a pane while a tab is dragged: shows where it would go. */
export const PaneDrop: React.FC<{ onOver: () => void; onDrop: (side: Side | 'middle') => void }> = ({ onOver, onDrop }) => {
  const [side, setSide] = useState<Side | 'middle' | null>(null);
  const at = (e: React.DragEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return dropSide(e.clientX - r.left, e.clientY - r.top, r.width, r.height);
  };
  return (
    <div
      className="pane-drop"
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setSide(at(e));
        onOver();
      }}
      onDragLeave={() => setSide(null)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onDrop(at(e));
      }}
    >
      {side && <i className={side} />}
    </div>
  );
};
