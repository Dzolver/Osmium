import React from 'react';
import { Archive, Link2, MessageSquare, Text } from 'lucide-react';
import type { KanbanCard } from '../../../shared/types';
import { cardTint, LinkIcon, linkName } from './kanbanParts';

const LINKS_SHOWN = 3;

export interface CardActions {
  open: (id: string) => void;
  archive: (id: string) => void;
  openFile: (path: string) => void;
  /** Move with the keyboard: columns sideways, places up or down. */
  nudge: (id: string, dx: number, dy: number) => void;
  dragStart: (id: string, height: number) => void;
  dragOver: (id: string, after: boolean) => void;
  dragEnd: () => void;
}

interface Props {
  card: KanbanCard;
  detailed: boolean;
  dragging: boolean;
  /** Being dragged, with a gap open for it somewhere else. */
  away: boolean;
  actions: CardActions;
}

/** One card. Memoized: while a card is dragged over a long board, the others don't render again. */
export const KanbanCardTile = React.memo<Props>(({ card, detailed, dragging, away, actions }) => {
  const extra = card.linkedNotes.length - LINKS_SHOWN;
  const facts = card.comments.length > 0 || Boolean(card.detailedDescription) || (!detailed && card.linkedNotes.length > 0);
  return (
    <div
      className={`kanban-card${dragging ? ' dragging' : ''}${away ? ' away' : ''}${card.color !== 'default' ? ' tinted' : ''}`}
      data-card-id={card.id}
      style={cardTint(card.color)}
      role="button"
      tabIndex={0}
      aria-label={card.title}
      draggable
      onDragStart={(e) => {
        e.stopPropagation();
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', card.id);
        actions.dragStart(card.id, e.currentTarget.offsetHeight);
      }}
      onDragOver={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        actions.dragOver(card.id, e.clientY - r.top > r.height / 2);
      }}
      onDragEnd={actions.dragEnd}
      onClick={() => actions.open(card.id)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (e.key === 'Enter' || e.key === ' ') actions.open(card.id);
        else if (e.altKey && step) actions.nudge(card.id, step[0], step[1]);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div className="kb-card-title">{card.title}</div>
      {detailed && card.basicDescription && <p>{card.basicDescription}</p>}
      {detailed && card.linkedNotes.length > 0 && (
        <div className="kb-links">
          {card.linkedNotes.slice(0, LINKS_SHOWN).map((path) => (
            <button
              key={path}
              data-peek-path={path}
              aria-label={`Open ${linkName(path)}`}
              onClick={(e) => {
                e.stopPropagation();
                actions.openFile(path);
              }}
            >
              <LinkIcon path={path} size={12} />
              <span>{linkName(path)}</span>
            </button>
          ))}
          {extra > 0 && <span>and {extra} more</span>}
        </div>
      )}
      {facts && (
        <div className="kb-facts">
          {card.detailedDescription && <Text size={13} aria-label="Has details" />}
          {!detailed && card.linkedNotes.length > 0 && (
            <span title="Linked notes">
              <Link2 size={13} /> {card.linkedNotes.length}
            </span>
          )}
          {card.comments.length > 0 && (
            <span title="Comments">
              <MessageSquare size={13} /> {card.comments.length}
            </span>
          )}
        </div>
      )}
      <button
        className="icon-btn kb-card-archive"
        title="Archive"
        aria-label={`Archive ${card.title}`}
        onClick={(e) => {
          e.stopPropagation();
          actions.archive(card.id);
        }}
      >
        <Archive size={14} />
      </button>
    </div>
  );
});
