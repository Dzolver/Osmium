import React, { useLayoutEffect, useRef } from 'react';
import { ExternalLink, FileText, Network } from 'lucide-react';
import { SIDES } from '../../../shared/canvas/canvasRoute';
import type { CanvasNode, ParsedNote, VaultSnapshot } from '../../../shared/types';
import { linkName } from '../Kanban/kanbanParts';
import { boardTint, textCss } from './boardLook';
import { NoteMap } from './NoteMap';

export interface CardActions {
  /** The text while typing, and the height it needs. */
  onText: (id: string, text: string, needs: number) => void;
  onDone: () => void;
  onOpen: (path: string) => void;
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
}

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
  if (!editing)
    return (
      <div className="bd-text" style={style} data-hint={hint}>
        {value}
      </div>
    );
  return (
    <div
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

export const BoardCard: React.FC<Props> = React.memo(({ node, selected, single, editing, target, hints, notes, backlinks, actions }) => {
  const shape = node.type === 'text' ? node.shape ?? 'card' : node.type;
  const note = node.file ? notes[node.file] : undefined;
  const hub = node.files?.[0];
  return (
    <div
      className={`bd-card ${shape}${selected ? ' sel' : ''}${single ? ' single' : ''}${target ? ' target' : ''}${node.color && node.color !== 'default' ? ' tinted' : ''}`}
      data-node={node.id}
      style={{ left: node.x, top: node.y, width: node.width, height: node.height, ...boardTint(node.color) }}
    >
      <div className="bd-body">
        {shape === 'decision' && (
          <svg className="bd-diamond" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path d="M50 0L100 50 50 100 0 50Z" vectorEffect="non-scaling-stroke" />
          </svg>
        )}
        {node.type === 'text' && (
          <EditableText node={node} value={node.text ?? ''} hint="Double-click to write" editing={editing} style={textCss(node)} actions={actions} />
        )}
        {node.type === 'group' && (
          <EditableText node={node} value={node.label ?? ''} hint="Name this frame" editing={editing} style={{ fontSize: node.style?.size }} actions={actions} />
        )}
        {node.type === 'file' && (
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
      {SIDES.map((side) => (
        <div key={side} className={`bd-dot ${side}`} data-side={side} title={hints ? 'Click to add the next one, drag to connect' : undefined} />
      ))}
      <div className="bd-resize" />
    </div>
  );
});
BoardCard.displayName = 'BoardCard';
const NONE: string[] = [];
