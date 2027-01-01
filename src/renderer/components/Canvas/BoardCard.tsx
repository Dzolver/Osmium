import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { ExternalLink, FileSpreadsheet, FileText, Network, UserRound } from 'lucide-react';
import { getPosixBasename } from '../../../shared/constants';
import { SIDES } from '../../../shared/canvas/canvasRoute';
import type { CanvasNode, ParsedNote, VaultSnapshot } from '../../../shared/types';
import { linkName } from '../Kanban/kanbanParts';
import { boardTint, textCss } from './boardLook';
import { inkLines } from '../../../shared/canvas/canvasInk';
import { isSheetPath } from '../../../shared/sheet/model';
import { SheetCard } from './SheetCard';
import { NoteMap } from './NoteMap';
import { QuillFrame } from './QuillFrame';
import { initials } from './people';

export interface CardActions {
  /** The text while typing, and the height it needs. */
  onText: (id: string, text: string, needs: number) => void;
  onDone: () => void;
  onOpen: (path: string) => void;
  /** Other cells of a sheet became its first view. */
  onTarget: (id: string, target: string) => void;
}

interface Props {
  node: CanvasNode;
  selected: boolean;
  /** The only selected item: shows its handles. */
  single: boolean;
  editing: boolean;
  target: boolean;
  /** Explain the dots, until a few arrows are on the board. */
  hints: boolean;
  notes: Record<string, ParsedNote>;
  backlinks: VaultSnapshot['backlinksByTarget'];
  actions: CardActions;
  /** Of a person: apart, so that the card is only drawn again when one of them changes. */
  name?: string;
  about?: string;
  picture?: string;
  /** Not alive in the year that is shown. */
  away?: boolean;
  /** Outlines drawn with a quill. */
  quill?: boolean;
  /** For a sheet: the board it is on, and how much that is enlarged. */
  board?: string;
  sharp?: number;
  readOnly?: boolean;
}

const DOTS = { top: 'Add a parent, or drag to one', bottom: 'Add a child, or drag to one', left: 'Add a partner, or drag to one', right: 'Add a partner, or drag to one' };

const EditableText: React.FC<{ node: CanvasNode; value: string; hint: string; editing: boolean; style: React.CSSProperties; actions: CardActions }> = ({
  node, value, hint, editing, style, actions,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!editing || !el) return;
    el.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }, [editing]);
  // Two elements, not one that changes: what was typed has replaced the text React put there, and taking that away again fails (0.41).
  if (!editing)
    return (
      <div key="shown" className="bd-text" style={style} data-hint={hint}>
        {value}
      </div>
    );
  return (
    <div
      key="typed"
      ref={ref}
      className="bd-text editing"
      style={style}
      data-hint={hint}
      role="textbox"
      aria-multiline={node.type !== 'group'}
      aria-label={hint}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck
      onInput={(e) => {
        const el = e.currentTarget;
        // An emptied box keeps a line break behind; drop it so the hint shows again.
        const text = el.innerText.replace(/\n$/, '');
        if (!text) el.replaceChildren();
        actions.onText(node.id, text, el.scrollHeight);
      }}
      onBlur={() => actions.onDone()}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || (e.key === 'Enter' && (node.type === 'group' || e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.closest<HTMLElement>('.bd-stage')?.focus({ preventScroll: true });
        } else if (!(e.ctrlKey || e.metaKey)) e.stopPropagation();
      }}
    >
      {/* Set once: React must not touch it while someone types. */}
      <InitialText text={value} />
    </div>
  );
};
const InitialText = React.memo<{ text: string }>(({ text }) => <>{text}</>, () => true);

/** A drawing. Only its lines can be clicked, so what lies under it stays within reach. */
const InkCard: React.FC<{ node: CanvasNode; selected: boolean; single: boolean }> = ({ node, selected, single }) => {
  const lines = useMemo(() => inkLines(node.ink!), [node.ink]);
  return (
    <div
      className={`bd-card ink${selected ? ' sel' : ''}${single ? ' single' : ''}`}
      data-node={node.id}
      style={{ left: node.x, top: node.y, width: node.width, height: node.height, ...boardTint(node.color) }}
    >
      <svg viewBox={`0 0 ${node.ink!.w} ${node.ink!.h}`} preserveAspectRatio="none" role="img" aria-label="Drawing">
        {lines.map((l, i) => (
          <React.Fragment key={i}>
            <path d={l.d} strokeWidth={l.w} />
            <path className="grab" d={l.track} />
          </React.Fragment>
        ))}
      </svg>
      <div className="bd-resize" />
    </div>
  );
};

export const BoardCard: React.FC<Props> = React.memo(({ node, selected, single, editing, target, hints, notes, backlinks, actions, name, about, picture, away, quill, board, sharp, readOnly }) => {
  if (node.ink) return <InkCard node={node} selected={selected} single={single} />;
  const sheet = node.type === 'file' && !node.person && isSheetPath(node.file ?? '');
  const shape = sheet ? 'sheet-card' : node.person ? 'person' : node.type === 'text' ? node.shape ?? 'card' : node.type;
  const note = node.file ? notes[node.file] : undefined;
  const hub = node.files?.[0];
  return (
    <div
      className={`bd-card ${shape}${selected ? ' sel' : ''}${single ? ' single' : ''}${target ? ' target' : ''}${away ? ' away' : ''}${node.color && node.color !== 'default' ? ' tinted' : ''}`}
      data-node={node.id}
      style={{ left: node.x, top: node.y, width: node.width, height: node.height, ...boardTint(node.color) }}
    >
      <div className="bd-body">
        {shape === 'decision' && (
          <svg className="bd-diamond" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path d="M50 0L100 50 50 100 0 50Z" vectorEffect="non-scaling-stroke" />
          </svg>
        )}
        {node.person && (
          <>
            <div className="bd-portrait" aria-hidden="true">
              {picture ? <img src={window.osmium.getAssetUrl(picture)} alt="" draggable={false} loading="lazy" /> : initials(name ?? '') || <UserRound size={24} />}
            </div>
            {node.type === 'text' && editing ? (
              <EditableText node={node} value={node.text ?? ''} hint="Name" editing style={{}} actions={actions} />
            ) : (
              <div className="bd-who">
                <b>{name || 'Unknown'}</b>
                {about && <span>{about}</span>}
              </div>
            )}
            {node.type === 'file' && node.file && (
              <button className="icon-btn" title="Open this note" aria-label={`Open the note of ${name}`} onClick={() => actions.onOpen(node.file!)}>
                <ExternalLink size={13} />
              </button>
            )}
          </>
        )}
        {node.type === 'text' && !node.person && (
          <EditableText node={node} value={node.text ?? ''} hint="Double-click to write" editing={editing} style={textCss(node)} actions={actions} />
        )}
        {node.type === 'group' && (
          <EditableText node={node} value={node.label ?? ''} hint="Name this frame" editing={editing} style={{ fontSize: node.style?.size }} actions={actions} />
        )}
        {sheet && (
          <>
            <header>
              <FileSpreadsheet size={14} />
              <b>{getPosixBasename(node.file!)}</b>
              <button className="icon-btn" title="Open this sheet" aria-label="Open this sheet" onClick={() => actions.onOpen(node.file!)}>
                <ExternalLink size={13} />
              </button>
            </header>
            <SheetCard node={node} board={board ?? ''} sharp={sharp ?? 1} onOpen={actions.onOpen} onTarget={readOnly ? undefined : actions.onTarget} />
          </>
        )}
        {node.type === 'file' && !node.person && !sheet && (
          <>
            <header>
              <FileText size={14} />
              <b>{note?.title || linkName(node.file ?? '')}</b>
              {node.file && (
                <button className="icon-btn" title="Open this note" aria-label="Open this note" onClick={() => actions.onOpen(node.file!)}>
                  <ExternalLink size={13} />
                </button>
              )}
            </header>
            <p>{note ? note.excerpt || 'Nothing written yet.' : node.file?.toLowerCase().endsWith('.md') ? 'This note is no longer in the vault.' : 'Double-click to open.'}</p>
            {note && note.tags.length > 0 && <small>{note.tags.slice(0, 4).map((t) => `#${t}`).join('  ')}</small>}
          </>
        )}
        {node.type === 'image' &&
          (node.file ? (
            <img src={window.osmium.getAssetUrl(node.file)} alt={node.text || linkName(node.file)} draggable={false} loading="lazy" />
          ) : (
            <p>No image chosen.</p>
          ))}
        {node.type === 'map' && (
          <>
            <header>
              <Network size={14} />
              <b>
                {hub ? notes[hub]?.title || linkName(hub) : 'Note map'}
                {(node.files?.length ?? 0) > 1 && ` and ${node.files!.length - 1} more`}
              </b>
            </header>
            <div className="bd-map-box" title="Click to open this graph">
              <NoteMap files={node.files ?? NONE} width={node.width - 4} height={node.height - 42} notes={notes} backlinks={backlinks} />
            </div>
          </>
        )}
      </div>
      {quill && <QuillFrame node={node} />}
      {SIDES.map((side) => (
        <div key={side} className={`bd-dot ${side}`} data-side={side} title={node.person ? DOTS[side] : hints ? 'Click to add the next one, drag to connect' : undefined} />
      ))}
      <div className="bd-resize" />
    </div>
  );
});
BoardCard.displayName = 'BoardCard';
const NONE: string[] = [];
