import { normalizeVaultPath } from '../constants';
import type {
  KanbanArchivedEntry,
  KanbanBoardDocument,
  KanbanCard,
  KanbanCardColor,
  KanbanColumn,
  KanbanComment,
} from '../types';

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createDefaultKanbanBoard(): KanbanBoardDocument {
  return {
    version: 1,
    displayMode: 'detailed',
    columns: [
      { id: makeId('col'), title: 'Backlog & Ideas', color: 'default', cards: [] },
      { id: makeId('col'), title: 'In Progress', color: 'teal', cards: [] },
      { id: makeId('col'), title: 'Lore & Continuity Review', color: 'amber', cards: [] },
      { id: makeId('col'), title: 'Completed', color: 'sage', cards: [] },
    ],
    archived: [],
  };
}

export function parseKanbanDocument(raw: string): KanbanBoardDocument {
  try {
    const parsed = JSON.parse(raw) as Partial<KanbanBoardDocument>;
    const columns: KanbanColumn[] = Array.isArray(parsed.columns)
      ? parsed.columns.map((col) => ({
          id: typeof col.id === 'string' && col.id ? col.id : makeId('col'),
          title: typeof col.title === 'string' ? col.title : 'Untitled Column',
          color: (col.color as KanbanCardColor) ?? 'default',
          cards: Array.isArray(col.cards)
            ? col.cards.map((c) => ({
                id: typeof c.id === 'string' && c.id ? c.id : makeId('card'),
                title: typeof c.title === 'string' ? c.title : 'Untitled Task',
                basicDescription: typeof c.basicDescription === 'string' ? c.basicDescription : '',
                detailedDescription:
                  typeof c.detailedDescription === 'string' ? c.detailedDescription : '',
                color: (c.color as KanbanCardColor) ?? 'default',
                linkedNotes: Array.isArray(c.linkedNotes)
                  ? c.linkedNotes.filter((p): p is string => typeof p === 'string')
                  : [],
                comments: Array.isArray(c.comments) ? c.comments : [],
                createdAt: typeof c.createdAt === 'number' ? c.createdAt : Date.now(),
                updatedAt: typeof c.updatedAt === 'number' ? c.updatedAt : Date.now(),
              }))
            : [],
        }))
      : createDefaultKanbanBoard().columns;

    const archived: KanbanArchivedEntry[] = Array.isArray(parsed.archived)
      ? parsed.archived.map((a) => ({
          id: typeof a.id === 'string' && a.id ? a.id : makeId('arch'),
          title: typeof a.title === 'string' ? a.title : 'Archived Task',
          basicDescription: typeof a.basicDescription === 'string' ? a.basicDescription : '',
          detailedDescription:
            typeof a.detailedDescription === 'string' ? a.detailedDescription : '',
          color: (a.color as KanbanCardColor) ?? 'default',
          linkedNotes: Array.isArray(a.linkedNotes) ? a.linkedNotes : [],
          comments: Array.isArray(a.comments) ? a.comments : [],
          originalColumnTitle:
            typeof a.originalColumnTitle === 'string' ? a.originalColumnTitle : 'Unknown Column',
          originalColumnId:
            typeof a.originalColumnId === 'string' ? a.originalColumnId : '',
          archivedAt: typeof a.archivedAt === 'number' ? a.archivedAt : Date.now(),
          createdAt: typeof a.createdAt === 'number' ? a.createdAt : Date.now(),
        }))
      : [];

    return {
      version: 1,
      displayMode: parsed.displayMode === 'simple' ? 'simple' : 'detailed',
      columns,
      archived,
    };
  } catch {
    return createDefaultKanbanBoard();
  }
}

export function addKanbanColumn(
  doc: KanbanBoardDocument,
  title: string,
  color: KanbanCardColor = 'default'
): KanbanBoardDocument {
  const trimmed = title.trim() || 'New Column';
  return {
    ...doc,
    columns: [...doc.columns, { id: makeId('col'), title: trimmed, color, cards: [] }],
  };
}

export function renameKanbanColumn(
  doc: KanbanBoardDocument,
  colId: string,
  nextTitle: string
): KanbanBoardDocument {
  const trimmed = nextTitle.trim();
  if (!trimmed) return doc;
  return {
    ...doc,
    columns: doc.columns.map((c) => (c.id === colId ? { ...c, title: trimmed } : c)),
  };
}

export function updateKanbanColumnColor(
  doc: KanbanBoardDocument,
  colId: string,
  color: KanbanCardColor
): KanbanBoardDocument {
  return {
    ...doc,
    columns: doc.columns.map((c) => (c.id === colId ? { ...c, color } : c)),
  };
}

export function reorderKanbanColumns(
  doc: KanbanBoardDocument,
  fromIndex: number,
  toIndex: number
): KanbanBoardDocument {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= doc.columns.length ||
    toIndex >= doc.columns.length
  ) {
    return doc;
  }
  const next = [...doc.columns];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return { ...doc, columns: next };
}

export function deleteKanbanColumn(doc: KanbanBoardDocument, colId: string): KanbanBoardDocument {
  return {
    ...doc,
    columns: doc.columns.filter((c) => c.id !== colId),
  };
}

export function addKanbanCard(
  doc: KanbanBoardDocument,
  colId: string,
  input: {
    title: string;
    basicDescription?: string;
    detailedDescription?: string;
    color?: KanbanCardColor;
    linkedNotes?: string[];
  }
): { doc: KanbanBoardDocument; card: KanbanCard } {
  const now = Date.now();
  const card: KanbanCard = {
    id: makeId('card'),
    title: input.title.trim() || 'Untitled Task',
    basicDescription: input.basicDescription?.trim() ?? '',
    detailedDescription: input.detailedDescription ?? '',
    color: input.color ?? 'default',
    linkedNotes: Array.from(new Set(input.linkedNotes ?? [])),
    comments: [],
    createdAt: now,
    updatedAt: now,
  };
  return {
    card,
    doc: {
      ...doc,
      columns: doc.columns.map((col) =>
        col.id === colId ? { ...col, cards: [...col.cards, card] } : col
      ),
    },
  };
}

export function updateKanbanCard(
  doc: KanbanBoardDocument,
  cardId: string,
  patch: Partial<
    Pick<
      KanbanCard,
      'title' | 'basicDescription' | 'detailedDescription' | 'color' | 'linkedNotes'
    >
  >
): KanbanBoardDocument {
  const now = Date.now();
  return {
    ...doc,
    columns: doc.columns.map((col) => ({
      ...col,
      cards: col.cards.map((c) =>
        c.id === cardId
          ? {
              ...c,
              ...patch,
              linkedNotes:
                patch.linkedNotes !== undefined
                  ? Array.from(new Set(patch.linkedNotes))
                  : c.linkedNotes,
              updatedAt: now,
            }
          : c
      ),
    })),
  };
}

export function moveKanbanCard(
  doc: KanbanBoardDocument,
  cardId: string,
  targetColId: string,
  targetIndex?: number
): KanbanBoardDocument {
  let foundCard: KanbanCard | null = null;
  let sourceColId = '';
  let sourceIndex = -1;

  for (const col of doc.columns) {
    const idx = col.cards.findIndex((c) => c.id === cardId);
    if (idx !== -1) {
      foundCard = col.cards[idx];
      sourceColId = col.id;
      sourceIndex = idx;
      break;
    }
  }
  if (!foundCard) return doc;
  const destExists = doc.columns.some((c) => c.id === targetColId);
  if (!destExists) return doc;

  const updatedCard: KanbanCard = { ...foundCard, updatedAt: Date.now() };
  const strippedCols = doc.columns.map((col) =>
    col.id === sourceColId
      ? { ...col, cards: col.cards.filter((c) => c.id !== cardId) }
      : col
  );

  return {
    ...doc,
    columns: strippedCols.map((col) => {
      if (col.id !== targetColId) return col;
      const cards = [...col.cards];
      let insertAt = targetIndex === undefined ? cards.length : targetIndex;
      if (sourceColId === targetColId && sourceIndex !== -1 && insertAt > sourceIndex) {
        insertAt = Math.max(0, insertAt - 1);
      }
      insertAt = Math.max(0, Math.min(cards.length, insertAt));
      cards.splice(insertAt, 0, updatedCard);
      return { ...col, cards };
    }),
  };
}

export function deleteKanbanCard(doc: KanbanBoardDocument, cardId: string): KanbanBoardDocument {
  return {
    ...doc,
    columns: doc.columns.map((col) => ({
      ...col,
      cards: col.cards.filter((c) => c.id !== cardId),
    })),
  };
}

export function archiveKanbanCard(doc: KanbanBoardDocument, cardId: string): KanbanBoardDocument {
  let targetCard: KanbanCard | null = null;
  let originCol: KanbanColumn | null = null;
  for (const col of doc.columns) {
    const found = col.cards.find((c) => c.id === cardId);
    if (found) {
      targetCard = found;
      originCol = col;
      break;
    }
  }
  if (!targetCard || !originCol) return doc;

  const entry: KanbanArchivedEntry = {
    id: targetCard.id,
    title: targetCard.title,
    basicDescription: targetCard.basicDescription,
    detailedDescription: targetCard.detailedDescription,
    color: targetCard.color,
    linkedNotes: targetCard.linkedNotes,
    comments: targetCard.comments,
    originalColumnId: originCol.id,
    originalColumnTitle: originCol.title,
    archivedAt: Date.now(),
    createdAt: targetCard.createdAt,
  };

  return {
    ...doc,
    columns: doc.columns.map((col) =>
      col.id === originCol!.id
        ? { ...col, cards: col.cards.filter((c) => c.id !== cardId) }
        : col
    ),
    archived: [entry, ...doc.archived],
  };
}

export function archiveAllCardsInColumn(
  doc: KanbanBoardDocument,
  colId: string
): KanbanBoardDocument {
  const col = doc.columns.find((c) => c.id === colId);
  if (!col || col.cards.length === 0) return doc;
  const now = Date.now();
  const entries: KanbanArchivedEntry[] = col.cards.map((card, i) => ({
    id: card.id,
    title: card.title,
    basicDescription: card.basicDescription,
    detailedDescription: card.detailedDescription,
    color: card.color,
    linkedNotes: card.linkedNotes,
    comments: card.comments,
    originalColumnId: col.id,
    originalColumnTitle: col.title,
    archivedAt: now + i,
    createdAt: card.createdAt,
  }));
  return {
    ...doc,
    columns: doc.columns.map((c) => (c.id === colId ? { ...c, cards: [] } : c)),
    archived: [...entries.reverse(), ...doc.archived],
  };
}

export function restoreArchivedEntry(
  doc: KanbanBoardDocument,
  archivedId: string,
  targetColId?: string
): KanbanBoardDocument {
  const entry = doc.archived.find((a) => a.id === archivedId);
  if (!entry || doc.columns.length === 0) return doc;

  const destCol =
    (targetColId && doc.columns.find((c) => c.id === targetColId)) ||
    doc.columns.find((c) => c.id === entry.originalColumnId) ||
    doc.columns[0];

  const restoredCard: KanbanCard = {
    id: entry.id,
    title: entry.title,
    basicDescription: entry.basicDescription,
    detailedDescription: entry.detailedDescription,
    color: entry.color,
    linkedNotes: entry.linkedNotes,
    comments: entry.comments,
    createdAt: entry.createdAt,
    updatedAt: Date.now(),
  };

  return {
    ...doc,
    columns: doc.columns.map((c) =>
      c.id === destCol.id ? { ...c, cards: [...c.cards, restoredCard] } : c
    ),
    archived: doc.archived.filter((a) => a.id !== archivedId),
  };
}

export function deleteArchivedEntry(
  doc: KanbanBoardDocument,
  archivedId: string
): KanbanBoardDocument {
  return {
    ...doc,
    archived: doc.archived.filter((a) => a.id !== archivedId),
  };
}

/** Something just taken off a board, with enough to put it back where it was. */
export type KanbanRemoval =
  | { kind: 'column'; column: KanbanColumn; index: number }
  | { kind: 'card'; card: KanbanCard; columnId: string; index: number }
  | { kind: 'entry'; entry: KanbanArchivedEntry; index: number }
  | { kind: 'archived'; cards: Array<{ id: string; columnId: string; index: number }> };

/**
 * Undo one removal on the board as it is now, so changes made since then (also by other people in a
 * live session) are kept. Doing it twice, or after the item came back another way, changes nothing.
 */
export function undoKanbanRemoval(doc: KanbanBoardDocument, removal: KanbanRemoval): KanbanBoardDocument {
  const put = <T>(list: T[], index: number, item: T): T[] => {
    const next = [...list];
    next.splice(Math.max(0, Math.min(list.length, index)), 0, item);
    return next;
  };
  const onBoard = (id: string) => doc.columns.some((c) => c.cards.some((k) => k.id === id)) || doc.archived.some((a) => a.id === id);
  if (removal.kind === 'column') {
    if (doc.columns.some((c) => c.id === removal.column.id)) return doc;
    // A card that was moved or restored in the meantime must not appear twice.
    const column = { ...removal.column, cards: removal.column.cards.filter((k) => !onBoard(k.id)) };
    return { ...doc, columns: put(doc.columns, removal.index, column) };
  }
  if (removal.kind === 'entry') {
    if (onBoard(removal.entry.id)) return doc;
    return { ...doc, archived: put(doc.archived, removal.index, removal.entry) };
  }
  if (removal.kind === 'card') {
    if (onBoard(removal.card.id) || !doc.columns.length) return doc;
    const home = doc.columns.some((c) => c.id === removal.columnId) ? removal.columnId : doc.columns[0].id;
    return { ...doc, columns: doc.columns.map((c) => (c.id === home ? { ...c, cards: put(c.cards, removal.index, removal.card) } : c)) };
  }
  // Archived cards: restore each one, lowest place first, so every index is right again.
  return [...removal.cards]
    .sort((a, b) => a.index - b.index)
    .reduce((d, { id, columnId, index }) => {
      if (!d.archived.some((a) => a.id === id)) return d;
      const back = restoreArchivedEntry(d, id, columnId);
      const col = back.columns.find((c) => c.cards.some((k) => k.id === id));
      return col ? moveKanbanCard(back, id, col.id, index) : back;
    }, doc);
}

export function addKanbanComment(
  doc: KanbanBoardDocument,
  cardId: string,
  input: Omit<KanbanComment, 'id' | 'createdAt'>
): KanbanBoardDocument {
  const trimmed = input.text.trim();
  if (!trimmed) return doc;
  const comment: KanbanComment = {
    ...input,
    id: makeId('cmt'),
    text: trimmed,
    createdAt: Date.now(),
  };
  return {
    ...doc,
    columns: doc.columns.map((col) => ({
      ...col,
      cards: col.cards.map((card) =>
        card.id === cardId
          ? { ...card, comments: [...card.comments, comment], updatedAt: Date.now() }
          : card
      ),
    })),
  };
}

export function deleteKanbanComment(
  doc: KanbanBoardDocument,
  cardId: string,
  commentId: string
): KanbanBoardDocument {
  return {
    ...doc,
    columns: doc.columns.map((col) => ({
      ...col,
      cards: col.cards.map((card) =>
        card.id === cardId
          ? {
              ...card,
              comments: card.comments.filter((cm) => cm.id !== commentId),
              updatedAt: Date.now(),
            }
          : card
      ),
    })),
  };
}

export function remapLinkedPathsInKanban(
  doc: KanbanBoardDocument,
  oldToNewLowerMap: Map<string, string>
): { doc: KanbanBoardDocument; changed: boolean } {
  let changed = false;
  const mapList = (paths: string[]) =>
    paths.map((p) => {
      const hit = oldToNewLowerMap.get(normalizeVaultPath(p).toLowerCase());
      if (hit && hit !== p) {
        changed = true;
        return hit;
      }
      return p;
    });

  const columns = doc.columns.map((col) => ({
    ...col,
    cards: col.cards.map((c) => ({
      ...c,
      linkedNotes: mapList(c.linkedNotes),
    })),
  }));
  const archived = doc.archived.map((a) => ({
    ...a,
    linkedNotes: mapList(a.linkedNotes),
  }));
  return { doc: { ...doc, columns, archived }, changed };
}
