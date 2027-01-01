import React, { useLayoutEffect, useRef } from 'react';
import {
  AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignJustify, AlignLeft, AlignRight, AlignStartHorizontal, AlignStartVertical,
  ArrowDownToLine, ArrowLeftRight, ArrowUpToLine, Bold, Check, Copy, FilePlus2, Frame, Italic, LayoutGrid, ListPlus, MoreHorizontal, Strikethrough, Trash2, FoldVertical,
  AlignHorizontalDistributeCenter, AlignVerticalDistributeCenter, BringToFront, SendToBack, Network, FileText, ImageOff, ImagePlus, Plus, Square, UserRound, UserRoundPlus, Users,
} from 'lucide-react';
import { CANVAS_CARD_COLORS } from '../../../shared/constants';
import { CANVAS_FONT_SIZES, textStyleOf } from '../../../shared/canvas/canvasDoc';
import { listLines } from '../../../shared/canvas/cardList';
import type { Relative } from '../../../shared/canvas/family';
import { resolveFont } from '../../../shared/fonts';
import type { CanvasEdge, CanvasNode, CanvasShape, CanvasTextStyle } from '../../../shared/types';
import { FontPicker } from '../Common/FontPicker';
import { MenuButton, MenuItem } from '../Common/MenuButton';
import { BOARD_COLORS, boardTint } from './boardLook';

export type ArrangeKind = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'across' | 'down';

interface Props {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  /** Middle of the selection and its top and bottom, in the stage. */
  anchor: { x: number; top: number; bottom: number };
  stage: HTMLElement | null;
  onColor: (color: string) => void;
  onStyle: (style: Partial<CanvasTextStyle>) => void;
  onShape: (shape: CanvasShape) => void;
  onEdge: (change: Partial<CanvasEdge> | 'flip', live?: boolean) => void;
  onTidy: (direction: 'right' | 'down') => void;
  onArrange: (kind: ArrangeKind) => void;
  onFrame: () => void;
  onOrder: (to: 'front' | 'back') => void;
  onDuplicate: () => void;
  onMakeNote: () => void;
  onEditMap: () => void;
  onDelete: () => void;
  /** One card for each line of the chosen one. */
  onSplitLines: () => void;
  /** Add a relative to the chosen person, or a child to the chosen couple. */
  onRelative: (as: Relative) => void;
  onPortrait: (remove?: boolean) => void;
  onPersonNote: () => void;
  onRelativesFromNote: () => void;
  onPerson: (on: boolean) => void;
  onArrangeFamily: () => void;
  /** Whether families arrange themselves. */
  freeFamilies: boolean;
  onFreeFamilies: (free: boolean) => void;
}

const SHAPES: Array<[CanvasShape, string]> = [
  ['card', 'Card'], ['step', 'Step'], ['decision', 'Decision'], ['pill', 'Start or end'], ['ellipse', 'Ellipse'], ['sticky', 'Sticky note'], ['plain', 'Text'],
];

const RELATIVES: Array<[Relative, string, string]> = [
  ['parent', 'Parent', 'Add a parent. The upper dot does the same'],
  ['partner', 'Partner', 'Add a partner. The dots on the sides do the same'],
  ['child', 'Child', 'Add a child. The lower dot does the same'],
  ['sibling', 'Sibling', 'Add a brother or sister'],
];
const NoCheck = (() => <i className="bd-nocheck" />) as unknown as typeof Bold;

const ALIGN = [
  ['left', 'Align left', AlignLeft],
  ['center', 'Center', AlignCenter],
  ['right', 'Align right', AlignRight],
  ['justify', 'Justify', AlignJustify],
] as const;
const VALIGN = [
  ['top', 'Text at the top', ArrowUpToLine],
  ['middle', 'Text in the middle', FoldVertical],
  ['bottom', 'Text at the bottom', ArrowDownToLine],
] as const;

const Tool: React.FC<{ title: string; on?: boolean; onClick: () => void; children: React.ReactNode }> = ({ title, on, onClick, children }) => (
  // Pressing a button must not take the caret out of the card being written in.
  <button className={`icon-btn ${on ? 'active' : ''}`} title={title} aria-label={title} aria-pressed={on} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
    {children}
  </button>
);

/** Everything for the selection, floating above it. */
export const BoardToolbar: React.FC<Props> = (p) => {
  const box = useRef<HTMLDivElement>(null);
  const { nodes, edges, anchor, stage } = p;
  const texts = nodes.filter((n) => n.type === 'text' && !n.person && !n.ink);
  const person = nodes.length === 1 && nodes[0].person ? nodes[0] : undefined;
  const people = nodes.filter((n) => n.person);
  const lines = nodes.length === 0;
  const first = nodes[0] ?? edges[0];
  const text = texts[0] && textStyleOf(texts[0]);
  const edge = edges[0];
  const kin = lines && Boolean(edge?.kin);
  const couple = kin && edges.length === 1 && edge.kin === 'partner';

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !stage) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    el.style.left = `${Math.max(8, Math.min(stage.clientWidth - w - 8, anchor.x - w / 2))}px`;
    const above = anchor.top - h - 18;
    // Below when there's no room above; at the bottom edge, clear of the zoom bar.
    el.style.top = `${above >= 8 ? above : Math.max(8, Math.min(stage.clientHeight - h - 72, anchor.bottom + 18))}px`;
  });

  const bump = (by: number) => {
    const size = text!.size;
    const next = by > 0 ? CANVAS_FONT_SIZES.find((s) => s > size) : [...CANVAS_FONT_SIZES].reverse().find((s) => s < size);
    if (next) p.onStyle({ size: next });
  };

  return (
    <div className="bd-tools" ref={box} role="toolbar" aria-label="Style" onPointerDown={(e) => e.stopPropagation()}>
      <MenuButton
        title="Color"
        icon={<i className="bd-swatch" style={boardTint(first?.color)} />}
      >
        {(close) => (
          <div className="kb-dots" role="radiogroup" aria-label="Color">
            {BOARD_COLORS.map((c) => {
              const name = c === 'default' ? 'No color' : CANVAS_CARD_COLORS[c].label;
              return (
                <button
                  key={c}
                  role="radio"
                  aria-checked={(first?.color ?? 'default') === c}
                  title={name}
                  aria-label={name}
                  style={boardTint(c)}
                  onClick={() => {
                    p.onColor(c);
                    close();
                  }}
                />
              );
            })}
          </div>
        )}
      </MenuButton>

      {person && (
        <>
          <i className="bd-sep" />
          <Plus size={14} className="bd-add" />
          {RELATIVES.map(([as, name, title]) => (
            <button key={as} className="tool-text" title={title} onMouseDown={(e) => e.preventDefault()} onClick={() => p.onRelative(as)}>
              {name}
            </button>
          ))}
          <i className="bd-sep" />
          <Tool title={person.portrait ? 'Choose another picture' : 'Choose a picture'} onClick={() => p.onPortrait()}>
            <ImagePlus size={15} />
          </Tool>
        </>
      )}
      {couple && (
        <>
          <i className="bd-sep" />
          <button className="tool-text" title="A child of these two" onClick={() => p.onRelative('child')}>
            <Plus size={14} /> <span>Child</span>
          </button>
        </>
      )}

      {text && (
        <>
          <MenuButton title="Shape" className="tool-text" icon={<span>{SHAPES.find(([s]) => s === (texts[0].shape ?? 'card'))![1]}</span>}>
            {(close) =>
              SHAPES.map(([s, name]) => (
                <MenuItem
                  key={s}
                  icon={(texts[0].shape ?? 'card') === s ? <Check size={14} /> : <i className="bd-nocheck" />}
                  onPick={() => {
                    p.onShape(s);
                    close();
                  }}
                >
                  {name}
                </MenuItem>
              ))
            }
          </MenuButton>
          <i className="bd-sep" />
          <FontPicker compact align="left" allowInstalled value={resolveFont(text.font)} defaultLabel="Interface font" onChange={(f) => p.onStyle({ font: f?.id.replace(/^system:/, '') })} />
          <Tool title="Smaller" onClick={() => bump(-1)}>
            <small>A</small>
          </Tool>
          <span className="bd-size">{text.size}</span>
          <Tool title="Bigger" onClick={() => bump(1)}>
            <big>A</big>
          </Tool>
          <i className="bd-sep" />
          <Tool title="Bold (Ctrl+B)" on={text.bold} onClick={() => p.onStyle({ bold: !text.bold })}>
            <Bold size={15} />
          </Tool>
          <Tool title="Italic (Ctrl+I)" on={text.italic} onClick={() => p.onStyle({ italic: !text.italic })}>
            <Italic size={15} />
          </Tool>
          <Tool title="Strikethrough" on={text.strike} onClick={() => p.onStyle({ strike: !text.strike })}>
            <Strikethrough size={15} />
          </Tool>
          <i className="bd-sep" />
          <MenuButton title="Text alignment" icon={React.createElement(ALIGN.find(([k]) => k === text.align)![2], { size: 15 })}>
            {() => (
              <div className="bd-align">
                <div role="group" aria-label="Across">
                  {ALIGN.map(([k, title, Icon]) => (
                    <Tool key={k} title={title} on={text.align === k} onClick={() => p.onStyle({ align: k })}>
                      <Icon size={15} />
                    </Tool>
                  ))}
                </div>
                <div role="group" aria-label="Up and down">
                  {VALIGN.map(([k, title, Icon]) => (
                    <Tool key={k} title={title} on={text.valign === k} onClick={() => p.onStyle({ valign: k })}>
                      <Icon size={15} />
                    </Tool>
                  ))}
                </div>
              </div>
            )}
          </MenuButton>
        </>
      )}

      {lines && edge && (
        <>
          <i className="bd-sep" />
          {!kin && <MenuButton title="Path" className="tool-text" icon={<span>{edge.path === 'curve' ? 'Curved' : edge.path === 'straight' ? 'Straight' : 'Right angles'}</span>}>
            {(close) =>
              (
                [
                  [undefined, 'Right angles'],
                  ['straight', 'Straight'],
                  ['curve', 'Curved'],
                ] as const
              ).map(([path, name]) => (
                <MenuItem
                  key={name}
                  icon={edge.path === path ? <Check size={14} /> : <i className="bd-nocheck" />}
                  onPick={() => {
                    p.onEdge({ path });
                    close();
                  }}
                >
                  {name}
                </MenuItem>
              ))
            }
          </MenuButton>}
          <Tool title={kin ? 'Dashed, for example for an adopted child or partners who parted' : 'Dashed'} on={edge.dash} onClick={() => p.onEdge({ dash: !edge.dash || undefined })}>
            <svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.4">
              <path d="M2 12h5M10 12h5M18 12h4" />
            </svg>
          </Tool>
          <Tool title="Thick" on={edge.thick} onClick={() => p.onEdge({ thick: !edge.thick || undefined })}>
            <svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="5.5">
              <path d="M2 12h20" />
            </svg>
          </Tool>
          {!kin && <>
          <i className="bd-sep" />
          <Tool title="Arrowhead at the start" on={edge.fromEnd === 'arrow'} onClick={() => p.onEdge({ fromEnd: edge.fromEnd === 'arrow' ? undefined : 'arrow' })}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M22 12H4M10 6l-6 6 6 6" />
            </svg>
          </Tool>
          <Tool title="Arrowhead at the end" on={edge.toEnd !== 'none'} onClick={() => p.onEdge({ toEnd: edge.toEnd === 'none' ? 'arrow' : 'none' })}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M2 12h18M14 6l6 6-6 6" />
            </svg>
          </Tool>
          <Tool title="Turn around" onClick={() => p.onEdge('flip')}>
            <ArrowLeftRight size={15} />
          </Tool>
          </>}
          {(edges.length === 1 || kin) && (
            <input
              className="low-input bd-label-input"
              key={edge.id}
              aria-label="Label"
              placeholder="Label"
              defaultValue={edge.label ?? ''}
              onChange={(e) => p.onEdge({ label: e.target.value || undefined }, true)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter' || e.key === 'Escape') stage?.focus({ preventScroll: true });
              }}
            />
          )}
        </>
      )}

      {nodes.length > 1 && (
        <>
          <i className="bd-sep" />
          <MenuButton title="Arrange" className="tool-text" icon={<><LayoutGrid size={15} /><span>Arrange</span></>}>
            {(close) => {
              const item = (name: string, Icon: typeof Bold, run: () => void) => (
                <MenuItem
                  key={name}
                  icon={<Icon size={14} />}
                  onPick={() => {
                    run();
                    close();
                  }}
                >
                  {name}
                </MenuItem>
              );
              return (
                <>
                  {people.length > 0 && item('Family tree', Users, p.onArrangeFamily)}
                  {item('Tidy, left to right', LayoutGrid, () => p.onTidy('right'))}
                  {item('Tidy, top to bottom', LayoutGrid, () => p.onTidy('down'))}
                  <hr />
                  {item('Line up left edges', AlignStartVertical, () => p.onArrange('left'))}
                  {item('Line up centers', AlignCenterVertical, () => p.onArrange('center'))}
                  {item('Line up top edges', AlignStartHorizontal, () => p.onArrange('top'))}
                  {item('Line up middles', AlignCenterHorizontal, () => p.onArrange('middle'))}
                  {nodes.length > 2 && item('Space evenly across', AlignHorizontalDistributeCenter, () => p.onArrange('across'))}
                  {nodes.length > 2 && item('Space evenly down', AlignVerticalDistributeCenter, () => p.onArrange('down'))}
                </>
              );
            }}
          </MenuButton>
        </>
      )}

      <i className="bd-sep" />
      {nodes.length > 0 && (
        <MenuButton title="More" icon={<MoreHorizontal size={16} />} align="right">
          {(close) => {
            const item = (name: string, Icon: typeof Bold, run: () => void) => (
              <MenuItem
                key={name}
                icon={<Icon size={14} />}
                onPick={() => {
                  run();
                  close();
                }}
              >
                {name}
              </MenuItem>
            );
            return (
              <>
                {person && item('Arrange the family', Users, p.onArrangeFamily)}
                {people.length > 0 && item('Families arrange themselves', p.freeFamilies ? NoCheck : Check, () => p.onFreeFamilies(!p.freeFamilies))}
                {person && <hr />}
                {person && item(person.type === 'file' ? 'Choose another note…' : 'Choose their note…', FileText, p.onPersonNote)}
                {person?.type === 'file' && item('Add relatives from their note', UserRoundPlus, p.onRelativesFromNote)}
                {person?.portrait && item('Remove the picture', ImageOff, () => p.onPortrait(true))}
                {!people.length && nodes.every((n) => (n.type === 'text' && !n.ink) || n.type === 'file') && item(nodes.length > 1 ? 'Turn into people' : 'Turn into a person', UserRound, () => p.onPerson(true))}
                {people.length > 0 && item(people.length > 1 ? 'Turn into cards' : 'Turn into a card', Square, () => p.onPerson(false))}
                {nodes.length === 1 && nodes[0].type === 'text' && !nodes[0].ink && item('Turn into a note', FilePlus2, p.onMakeNote)}
                {nodes.length === 1 && texts.length === 1 && listLines(nodes[0].text ?? '').length > 1 && item('A card for each line', ListPlus, p.onSplitLines)}
                {nodes.length === 1 && nodes[0].type === 'map' && item('Choose other notes…', Network, p.onEditMap)}
                {item('Put in a frame', Frame, p.onFrame)}
                {item('Duplicate', Copy, p.onDuplicate)}
                {item('Bring to front', BringToFront, () => p.onOrder('front'))}
                {item('Send to back', SendToBack, () => p.onOrder('back'))}
              </>
            );
          }}
        </MenuButton>
      )}
      <Tool title="Delete (Del)" onClick={p.onDelete}>
        <Trash2 size={15} />
      </Tool>
    </div>
  );
};
