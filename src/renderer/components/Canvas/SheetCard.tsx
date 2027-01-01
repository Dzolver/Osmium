import React, { useEffect, useRef } from 'react';
import { getPosixBasename } from '../../../shared/constants';
import type { CanvasNode } from '../../../shared/types';
import { SheetPanel, type SheetPanelOptions } from '../../sheet/SheetPanel';

interface Props {
  node: CanvasNode;
  /** Where the board is, so that each card keeps its own place in the sheet. */
  board: string;
  /** How much the board is enlarged, so the cells stay sharp. */
  sharp: number;
  onOpen: (path: string) => void;
  onTarget?: (id: string, target: string) => void;
}

/** A sheet on a board: the same view as in a note. It takes the mouse once its card is chosen. */
export const SheetCard: React.FC<Props> = ({ node, board, sharp, onOpen, onTarget }) => {
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<SheetPanel | null>(null);
  const path = node.file!;
  const options: SheetPanelOptions = {
    path, name: getPosixBasename(path), target: node.target ?? '', slot: `${board}#${node.id}`, fill: true, onOpen,
    ...(onTarget ? { onSetDefault: (t: string) => onTarget(node.id, t) } : {}),
  };
  const latest = useRef(options);
  latest.current = options;
  useEffect(() => {
    const p = new SheetPanel(latest.current);
    panel.current = p;
    box.current!.replaceChildren(p.el);
    return () => {
      panel.current = null;
      p.destroy();
    };
  }, [path, board, node.id]);
  useEffect(() => panel.current?.update(latest.current), [node.target]);
  useEffect(() => panel.current?.setSharp(sharp), [sharp, path]);
  return <div ref={box} className="bd-sheet" />;
};
