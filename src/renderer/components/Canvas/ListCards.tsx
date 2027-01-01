import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { CANVAS_CARD_COLORS } from '../../../shared/constants';
import { listLines, MOST_CARDS, type CardArrange, type CardLook } from '../../../shared/canvas/cardList';
import type { CanvasNode, CanvasShape } from '../../../shared/types';
import { BOARD_COLORS, boardTint } from './boardLook';

const SHAPES: Array<[CanvasShape, string]> = [
  ['card', 'Card'], ['sticky', 'Sticky note'], ['step', 'Step'], ['pill', 'Start or end'], ['ellipse', 'Ellipse'], ['decision', 'Decision'], ['plain', 'Text'],
];
const ARRANGE: Array<[CardArrange, string]> = [['grid', 'Grid'], ['row', 'Row'], ['column', 'Column']];
/** The last choice, until the window closes. */
let last: { shape: CanvasShape; color: string; arrange: CardArrange } = { shape: 'card', color: 'default', arrange: 'grid' };

/** Paste a list, get a card for each line. */
export const ListCards: React.FC<{
  /** A chosen card: the new ones can look like it. */
  like: CanvasNode | null;
  onMake: (lines: string[], look: CardLook, arrange: CardArrange) => void;
  onClose: () => void;
}> = ({ like, onMake, onClose }) => {
  const [text, setText] = useState('');
  const [same, setSame] = useState(Boolean(like));
  const [shape, setShape] = useState(last.shape);
  const [color, setColor] = useState(last.color);
  const [arrange, setArrange] = useState(last.arrange);
  const lines = useMemo(() => listLines(text), [text]);
  const make = () => {
    if (!lines.length) return;
    last = { shape, color, arrange };
    onMake(lines, same && like ? { shape: like.shape ?? 'card', color: like.color ?? 'default', style: like.style, width: like.width, height: like.height } : { shape, color }, arrange);
  };
  return (
    <form
      className="bd-list"
      role="dialog"
      aria-label="Cards from a list"
      onPointerDown={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault();
        make();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
        else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          make();
        }
      }}
    >
      <header>
        <b>Cards from a list</b>
        <button type="button" className="icon-btn" title="Close" aria-label="Close" onClick={onClose}>
          <X size={15} />
        </button>
      </header>
      <textarea className="low-input" autoFocus rows={9} value={text} onChange={(e) => setText(e.target.value)} aria-label="List, one card for each line" placeholder={'Type or paste a list.\nEach line becomes a card.'} spellCheck={false} />
      {like && (
        <label className="bd-list-same">
          <input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} /> Same format as the selected card
        </label>
      )}
      {!(same && like) && (
        <>
          <label className="bd-list-row">
            <span>Shape</span>
            <select className="low-input" value={shape} onChange={(e) => setShape(e.target.value as CanvasShape)}>
              {SHAPES.map(([s, name]) => <option key={s} value={s}>{name}</option>)}
            </select>
          </label>
          <div className="bd-list-row">
            <span>Color</span>
            <div className="kb-dots" role="radiogroup" aria-label="Color">
              {BOARD_COLORS.map((c) => {
                const name = c === 'default' ? 'No color' : CANVAS_CARD_COLORS[c].label;
                return <button key={c} type="button" role="radio" aria-checked={color === c} title={name} aria-label={name} style={boardTint(c)} onClick={() => setColor(c)} />;
              })}
            </div>
          </div>
        </>
      )}
      <div className="bd-list-row">
        <span>Place as</span>
        <div className="bd-list-seg" role="radiogroup" aria-label="Place as">
          {ARRANGE.map(([a, name]) => (
            <button key={a} type="button" role="radio" aria-checked={arrange === a} onClick={() => setArrange(a)}>{name}</button>
          ))}
        </div>
      </div>
      <button className="low-btn primary" disabled={!lines.length}>
        {lines.length ? `Add ${lines.length} ${lines.length === 1 ? 'card' : 'cards'}` : 'Add cards'}
      </button>
      {lines.length === MOST_CARDS && <small>Up to {MOST_CARDS} at a time.</small>}
    </form>
  );
};
