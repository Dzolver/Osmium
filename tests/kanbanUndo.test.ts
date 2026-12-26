import { describe, expect, it } from 'vitest';
import {
  addKanbanCard, archiveAllCardsInColumn, archiveKanbanCard, deleteArchivedEntry, deleteKanbanCard, deleteKanbanColumn, moveKanbanCard, undoKanbanRemoval,
} from '../src/shared/kanban/kanbanUtils';
import type { KanbanBoardDocument } from '../src/shared/types';

function board(): KanbanBoardDocument {
  let doc: KanbanBoardDocument = {
    version: 1,
    displayMode: 'detailed',
    columns: ['A', 'B', 'C'].map((t) => ({ id: t, title: t, color: 'default', cards: [] })),
    archived: [],
  };
  for (const [col, title] of [['A', 'a1'], ['A', 'a2'], ['A', 'a3'], ['B', 'b1']]) doc = addKanbanCard(doc, col, { title }).doc;
  return doc;
}
const titles = (d: KanbanBoardDocument) => d.columns.map((c) => `${c.id}:${c.cards.map((k) => k.title).join(',')}`);

describe('undoing on the board', () => {
  it('puts a deleted card back in its place and keeps what changed since', () => {
    const doc = board();
    const card = doc.columns[0].cards[1];
    const removal = { kind: 'card' as const, card, columnId: 'A', index: 1 };
    const later = addKanbanCard(deleteKanbanCard(doc, card.id), 'B', { title: 'new' }).doc;
    const back = undoKanbanRemoval(later, removal);
    expect(titles(back)).toEqual(['A:a1,a2,a3', 'B:b1,new', 'C:']);
    expect(undoKanbanRemoval(back, removal)).toBe(back);
  });

  it('brings a card home to the first column when its own is gone', () => {
    const doc = board();
    const card = doc.columns[1].cards[0];
    const gone = deleteKanbanColumn(deleteKanbanCard(doc, card.id), 'B');
    expect(titles(undoKanbanRemoval(gone, { kind: 'card', card, columnId: 'B', index: 0 }))).toEqual(['A:b1,a1,a2,a3', 'C:']);
  });

  it('puts a column back without doubling a card that is somewhere else by now', () => {
    const doc = board();
    const column = doc.columns[0];
    const gone = deleteKanbanColumn(doc, 'A');
    const elsewhere = undoKanbanRemoval(gone, { kind: 'card', card: column.cards[0], columnId: 'C', index: 0 });
    expect(titles(undoKanbanRemoval(elsewhere, { kind: 'column', column, index: 0 }))).toEqual(['A:a2,a3', 'B:b1', 'C:a1']);
  });

  it('returns archived cards to their old order', () => {
    const doc = board();
    const cards = doc.columns[0].cards.map((c, index) => ({ id: c.id, columnId: 'A', index }));
    const later = addKanbanCard(archiveAllCardsInColumn(doc, 'A'), 'A', { title: 'new' }).doc;
    const back = undoKanbanRemoval(later, { kind: 'archived', cards });
    expect(titles(back)[0]).toBe('A:a1,a2,a3,new');
    expect(back.archived).toEqual([]);
    const one = archiveKanbanCard(doc, cards[1].id);
    expect(titles(undoKanbanRemoval(one, { kind: 'archived', cards: [cards[1]] }))[0]).toBe('A:a1,a2,a3');
  });

  it('returns a deleted archive entry', () => {
    const doc = archiveKanbanCard(board(), board().columns[0].cards[0]?.id ?? '');
    const filled = doc.archived.length ? doc : archiveKanbanCard(doc, doc.columns[0].cards[0].id);
    const entry = filled.archived[0];
    const back = undoKanbanRemoval(deleteArchivedEntry(filled, entry.id), { kind: 'entry', entry, index: 0 });
    expect(back.archived).toEqual([entry]);
  });

  it('moves a card down by keyboard to the next place', () => {
    const doc = board();
    expect(titles(moveKanbanCard(doc, doc.columns[0].cards[0].id, 'A', 2))[0]).toBe('A:a2,a1,a3');
  });
});
