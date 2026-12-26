import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, ArrowLeft, ArrowRight, Ellipsis, LayoutGrid, LayoutList, ListFilter, Pencil, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { getPosixBasename, KANBAN_CARD_COLORS } from '../../../shared/constants';
import {
  addKanbanCard,
  addKanbanColumn,
  addKanbanComment,
  archiveAllCardsInColumn,
  archiveKanbanCard,
  deleteArchivedEntry,
  deleteKanbanCard,
  deleteKanbanColumn,
  deleteKanbanComment,
  moveKanbanCard,
  parseKanbanDocument,
  renameKanbanColumn,
  reorderKanbanColumns,
  restoreArchivedEntry,
  undoKanbanRemoval,
  updateKanbanCard,
  updateKanbanColumnColor,
  type KanbanRemoval,
} from '../../../shared/kanban/kanbanUtils';
import type { KanbanBoardDocument, KanbanCard, KanbanCardColor, KanbanColumn, UserProfile, VaultEntry } from '../../../shared/types';
import { MenuButton, MenuItem } from '../Common/MenuButton';
import { dayName } from '../../start/StartScreen';
import { KanbanCardModal } from './KanbanCardModal';
import { KanbanCardTile, type CardActions } from './KanbanCardTile';
import { cardTint, COLOR_KEYS, ColorDots, LinkIcon, linkName } from './kanbanParts';

interface KanbanBoardProps {
  boardPath: string;
  rawContent: string;
  entries: VaultEntry[];
  localProfile: UserProfile | null;
  onSaveBoard: (nextJson: string) => void;
  onCreateNoteForCard: (initialTitle: string) => Promise<string>;
  onRenameVaultFile: (oldPath: string, newPath: string) => Promise<string>;
  onOpenFile: (path: string) => void;
}

const UNDO_FOR = 8000;

function findCard(board: KanbanBoardDocument, id: string | null): { col: KanbanColumn; card: KanbanCard; colIndex: number; index: number } | null {
  for (let colIndex = 0; id && colIndex < board.columns.length; colIndex++) {
    const col = board.columns[colIndex];
    const index = col.cards.findIndex((c) => c.id === id);
    if (index >= 0) return { col, card: col.cards[index], colIndex, index };
  }
  return null;
}

/** The kanban board (redesigned in 0.18). The file format is unchanged. */
export const KanbanBoard: React.FC<KanbanBoardProps> = (props) => {
  const { boardPath, rawContent, entries, localProfile } = props;
  const board = useMemo(() => parseKanbanDocument(rawContent), [rawContent]);
  const [showArchive, setShowArchive] = useState(false);
  const [query, setQuery] = useState('');
  const [colorFilter, setColorFilter] = useState<KanbanCardColor | 'all'>('all');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [addingColumn, setAddingColumn] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [drag, setDrag] = useState<{ id: string; height: number } | null>(null);
  const [drop, setDrop] = useState<{ colId: string; index: number } | null>(null);
  const [dragCol, setDragCol] = useState<number | null>(null);
  const [dropCol, setDropCol] = useState<number | null>(null);

  const [undo, setUndo] = useState<{ text: string; removal: KanbanRemoval } | null>(null);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), UNDO_FOR);
    return () => clearTimeout(t);
  }, [undo]);
  useEffect(() => setUndo(null), [boardPath]);

  const commit = (next: KanbanBoardDocument) => {
    if (next !== board) props.onSaveBoard(JSON.stringify(next, null, 2));
  };

  // ---- taking things away, always with a way back
  const archiveCard = (id: string) => {
    const at = findCard(board, id);
    if (!at) return;
    commit(archiveKanbanCard(board, id));
    setUndo({ text: `Archived “${at.card.title}”`, removal: { kind: 'archived', cards: [{ id, columnId: at.col.id, index: at.index }] } });
  };
  const deleteCard = (id: string) => {
    const at = findCard(board, id);
    if (!at) return;
    commit(deleteKanbanCard(board, id));
    setUndo({ text: `Deleted “${at.card.title}”`, removal: { kind: 'card', card: at.card, columnId: at.col.id, index: at.index } });
  };
  const archiveColumn = (col: KanbanColumn) => {
    commit(archiveAllCardsInColumn(board, col.id));
    setUndo({
      text: `Archived ${col.cards.length} ${col.cards.length === 1 ? 'card' : 'cards'} from “${col.title}”`,
      removal: { kind: 'archived', cards: col.cards.map((c, index) => ({ id: c.id, columnId: col.id, index })) },
    });
  };
  const deleteColumn = (col: KanbanColumn, index: number) => {
    commit(deleteKanbanColumn(board, col.id));
    const n = col.cards.length;
    setUndo({
      text: n ? `Deleted “${col.title}” and its ${n} ${n === 1 ? 'card' : 'cards'}` : `Deleted “${col.title}”`,
      removal: { kind: 'column', column: col, index },
    });
  };

  // ---- cards get one stable set of actions, so moving one doesn't render them all
  const run: CardActions = {
    open: setSelectedId,
    archive: archiveCard,
    openFile: props.onOpenFile,
    nudge: (id, dx, dy) => {
      const at = findCard(board, id);
      if (!at) return;
      const target = board.columns[at.colIndex + dx];
      if (!target) return;
      const index = dx ? Math.min(at.index, target.cards.length) : dy > 0 ? at.index + 2 : at.index - 1;
      if (!dx && (index < 0 || index > at.col.cards.length)) return;
      commit(moveKanbanCard(board, id, target.id, index));
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(id)}"]`)?.focus());
    },
    dragStart: (id, height) => {
      setDragCol(null);
      // The browser takes the picture of the card first; then it can fade.
      setTimeout(() => setDrag({ id, height }), 0);
    },
    dragOver: (id, after) => {
      if (!drag) return;
      const at = findCard(board, id);
      if (!at) return;
      const next = { colId: at.col.id, index: at.index + (after ? 1 : 0) };
      setDrop((prev) => (prev?.colId === next.colId && prev.index === next.index ? prev : next));
    },
    dragEnd: () => {
      setDrag(null);
      setDrop(null);
    },
  };
  const latest = useRef(run);
  latest.current = run;
  const actions = useMemo<CardActions>(
    () => ({
      open: (id) => latest.current.open(id),
      archive: (id) => latest.current.archive(id),
      openFile: (path) => latest.current.openFile(path),
      nudge: (id, dx, dy) => latest.current.nudge(id, dx, dy),
      dragStart: (id, height) => latest.current.dragStart(id, height),
      dragOver: (id, after) => latest.current.dragOver(id, after),
      dragEnd: () => latest.current.dragEnd(),
    }),
    []
  );

  const q = query.trim().toLowerCase();
  const has = (c: Pick<KanbanCard, 'title' | 'basicDescription' | 'detailedDescription' | 'linkedNotes'>, extra = '') =>
    !q || [c.title, c.basicDescription, c.detailedDescription, extra, ...c.linkedNotes].some((t) => t.toLowerCase().includes(q));
  const filtering = q !== '' || colorFilter !== 'all';
  const matches = (c: KanbanCard) => (colorFilter === 'all' || c.color === colorFilter) && has(c);
  const archived = board.archived.filter((a) => has(a, a.originalColumnTitle));

  const total = board.columns.reduce((n, c) => n + c.cards.length, 0);
  const detailed = board.displayMode === 'detailed';
  const selected = findCard(board, selectedId);

  const dropHere = (e: React.DragEvent, col: KanbanColumn, index: number) => {
    e.preventDefault();
    if (dragCol !== null) commit(reorderKanbanColumns(board, dragCol, index));
    else if (drag) commit(moveKanbanCard(board, drag.id, col.id, drop?.colId === col.id ? drop.index : col.cards.length));
    setDragCol(null);
    setDropCol(null);
    actions.dragEnd();
  };

  // While a gap shows where the card will go, its old place closes, so the columns keep their length.
  const from = drag ? findCard(board, drag.id) : null;
  const leaving = Boolean(from && drop && !(drop.colId === from.col.id && (drop.index === from.index || drop.index === from.index + 1)));

  /** Where the card would land; not beside its own place, where nothing would change. */
  const slotAt = (col: KanbanColumn, index: number) => {
    if (!drag || drop?.colId !== col.id || drop.index !== index) return null;
    const own = col.cards.findIndex((c) => c.id === drag.id);
    if (own >= 0 && (index === own || index === own + 1)) return null;
    return <div className="kanban-drop-slot" style={{ height: drag.height }} />;
  };

  return (
    <div className="kb">
      <div className="view-bar">
        <h2 title={boardPath}>{getPosixBasename(boardPath).replace(/\.kanban$/i, '')}</h2>
        <span className="view-count">
          {showArchive ? `${board.archived.length.toLocaleString()} archived` : `${total.toLocaleString()} ${total === 1 ? 'card' : 'cards'}`}
        </span>
        <span className="grow" />
        <div className="explorer-filter view-filter">
          <Search size={14} />
          <input
            className="low-input"
            aria-label={showArchive ? 'Filter archived cards' : 'Filter cards'}
            placeholder={showArchive ? 'Filter archived cards' : 'Filter cards'}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
          />
        </div>
        {!showArchive && (
          <>
            <MenuButton
              title="Show one color"
              icon={<ListFilter size={15} />}
              className={`icon-btn${colorFilter !== 'all' ? ' active' : ''}`}
              align="right"
            >
              {(close) => {
                const pick = (c: KanbanCardColor | 'all') => () => {
                  setColorFilter(c);
                  close();
                };
                return (
                  <>
                    <MenuItem onPick={pick('all')}>All cards</MenuItem>
                    {COLOR_KEYS.map((key) => (
                      <MenuItem key={key} icon={<span className="kb-dot" style={cardTint(key)} />} onPick={pick(key)}>
                        {key === 'default' ? 'No color' : KANBAN_CARD_COLORS[key].label}
                      </MenuItem>
                    ))}
                  </>
                );
              }}
            </MenuButton>
            <div className="seg" role="group" aria-label="Card size">
              <button className={`icon-btn${detailed ? ' active' : ''}`} title="Cards with details" aria-label="Cards with details" aria-pressed={detailed} onClick={() => commit({ ...board, displayMode: 'detailed' })}>
                <LayoutGrid size={15} />
              </button>
              <button className={`icon-btn${detailed ? '' : ' active'}`} title="Titles only" aria-label="Titles only" aria-pressed={!detailed} onClick={() => commit({ ...board, displayMode: 'simple' })}>
                <LayoutList size={15} />
              </button>
            </div>
          </>
        )}
        <button className={`tool-text${showArchive ? ' pressed' : ''}`} aria-pressed={showArchive} onClick={() => setShowArchive(!showArchive)}>
          <Archive size={15} /> {showArchive ? 'Back to the board' : 'Archive'}
          {!showArchive && board.archived.length > 0 && <span className="view-count">{board.archived.length}</span>}
        </button>
      </div>

      {showArchive ? (
        <div className="kb-archive">
          {archived.length === 0 && (
            <p className="kb-quiet">{q ? 'No archived card matches.' : 'Nothing archived yet. Finished cards you archive are kept here, out of the way of the board.'}</p>
          )}
          {archived.map((entry) => (
            <div key={entry.id} className="kb-entry">
              <span className="kb-dot" style={cardTint(entry.color)} />
              <div>
                <b>{entry.title}</b>
                {entry.basicDescription && <p>{entry.basicDescription}</p>}
                {entry.linkedNotes.length > 0 && (
                  <div className="kb-links">
                    {entry.linkedNotes.map((path) => (
                      <button key={path} data-peek-path={path} onClick={() => props.onOpenFile(path)}>
                        <LinkIcon path={path} size={12} />
                        <span>{linkName(path)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <span className="kb-from" title={new Date(entry.archivedAt).toLocaleString()}>
                {entry.originalColumnTitle}, {dayName(entry.archivedAt)}
              </span>
              <button className="low-btn" disabled={!board.columns.length} onClick={() => commit(restoreArchivedEntry(board, entry.id))}>
                <RotateCcw size={13} /> Restore
              </button>
              <button
                className="icon-btn"
                title="Delete"
                aria-label={`Delete ${entry.title}`}
                onClick={() => {
                  commit(deleteArchivedEntry(board, entry.id));
                  setUndo({ text: `Deleted “${entry.title}”`, removal: { kind: 'entry', entry, index: board.archived.indexOf(entry) } });
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="kb-columns">
          {board.columns.map((col, colIdx) => {
            const cards = filtering ? col.cards.filter(matches) : col.cards;
            const last = colIdx === board.columns.length - 1;
            return (
              <section
                key={col.id}
                className={`kanban-column${dragCol === colIdx ? ' moving' : ''}${
                  dragCol !== null && dropCol === colIdx && dragCol !== colIdx ? (dragCol < colIdx ? ' land-after' : ' land-before') : ''
                }${drag && drop?.colId === col.id ? ' col-drop-active' : ''}`}
                aria-label={col.title}
                style={cardTint(col.color)}
                onDragOver={(e) => {
                  if (dragCol === null && !drag) return;
                  e.preventDefault();
                  if (dragCol !== null) setDropCol(colIdx);
                  else {
                    // Over a card the card decides. Below the last one means the end of the column.
                    const tiles = e.currentTarget.querySelectorAll('.kanban-card, .kanban-drop-slot');
                    const below = !tiles.length || e.clientY > tiles[tiles.length - 1].getBoundingClientRect().bottom;
                    const end = col.cards.length;
                    setDrop((prev) => (prev?.colId === col.id && (!below || prev.index === end) ? prev : { colId: col.id, index: end }));
                  }
                }}
                onDrop={(e) => dropHere(e, col, colIdx)}
              >
                <header
                  draggable={renaming !== col.id}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', col.title);
                    setTimeout(() => setDragCol(colIdx), 0);
                  }}
                  onDragEnd={() => {
                    setDragCol(null);
                    setDropCol(null);
                  }}
                >
                  <span className="kb-dot" />
                  {renaming === col.id ? (
                    <ColumnName
                      value={col.title}
                      onDone={(title) => {
                        setRenaming(null);
                        if (title !== null) commit(renameKanbanColumn(board, col.id, title));
                      }}
                    />
                  ) : (
                    <h3 title="Double-click to rename, drag to move" onDoubleClick={() => setRenaming(col.id)}>
                      {col.title}
                    </h3>
                  )}
                  <span className="view-count">{filtering ? `${cards.length} of ${col.cards.length}` : col.cards.length}</span>
                  <MenuButton title="Column options" icon={<Ellipsis size={15} />} align="right">
                    {(close) => {
                      const go = (f: () => void) => () => {
                        close();
                        f();
                      };
                      return (
                        <>
                          <MenuItem icon={<Pencil size={15} />} onPick={go(() => setRenaming(col.id))}>Rename</MenuItem>
                          <MenuItem icon={<ArrowLeft size={15} />} disabled={colIdx === 0} onPick={go(() => commit(reorderKanbanColumns(board, colIdx, colIdx - 1)))}>
                            Move left
                          </MenuItem>
                          <MenuItem icon={<ArrowRight size={15} />} disabled={last} onPick={go(() => commit(reorderKanbanColumns(board, colIdx, colIdx + 1)))}>
                            Move right
                          </MenuItem>
                          <div className="menu-label">Color</div>
                          <ColorDots value={col.color} label="Column color" onPick={(c) => go(() => commit(updateKanbanColumnColor(board, col.id, c)))()} />
                          <div className="menu-sep" />
                          <MenuItem icon={<Archive size={15} />} disabled={!col.cards.length} onPick={go(() => archiveColumn(col))}>
                            Archive all cards
                          </MenuItem>
                          <MenuItem icon={<Trash2 size={15} color="var(--accent-rose)" />} onPick={go(() => deleteColumn(col, colIdx))}>
                            {col.cards.length ? 'Delete column and cards' : 'Delete column'}
                          </MenuItem>
                        </>
                      );
                    }}
                  </MenuButton>
                </header>

                <div className="kb-cards">
                  {cards.map((card) => (
                    <React.Fragment key={card.id}>
                      {drag && slotAt(col, col.cards.indexOf(card))}
                      <KanbanCardTile card={card} detailed={detailed} dragging={drag?.id === card.id} away={leaving && drag?.id === card.id} actions={actions} />
                    </React.Fragment>
                  ))}
                  {slotAt(col, col.cards.length)}
                  {cards.length === 0 && !drag && addingTo !== col.id && (
                    <p className="kb-quiet">{filtering && col.cards.length ? 'No card matches.' : 'No cards yet'}</p>
                  )}
                </div>

                {addingTo === col.id ? (
                  <QuickAdd
                    placeholder="What needs doing?"
                    label={`New card in ${col.title}`}
                    onAdd={(title) => commit(addKanbanCard(board, col.id, { title }).doc)}
                    onClose={() => setAddingTo(null)}
                  />
                ) : (
                  <button className="kb-add" onClick={() => setAddingTo(col.id)}>
                    <Plus size={15} /> Add a card
                  </button>
                )}
              </section>
            );
          })}
          <div className="kb-new-column">
            {addingColumn ? (
              <QuickAdd placeholder="Column name" label="New column" onAdd={(title) => commit(addKanbanColumn(board, title))} onClose={() => setAddingColumn(false)} />
            ) : (
              <button className="kb-add" onClick={() => setAddingColumn(true)}>
                <Plus size={15} /> Add a column
              </button>
            )}
          </div>
        </div>
      )}

      {undo && (
        <div className="kb-undo" role="status">
          <span>{undo.text}</span>
          <button
            onClick={() => {
              commit(undoKanbanRemoval(board, undo.removal));
              setUndo(null);
            }}
          >
            Undo
          </button>
        </div>
      )}

      {selected && (
        <KanbanCardModal
          boardPath={boardPath}
          columns={board.columns}
          columnId={selected.col.id}
          card={selected.card}
          entries={entries}
          localProfile={localProfile}
          onMoveTo={(colId) => commit(moveKanbanCard(board, selected.card.id, colId))}
          onUpdateCard={(patch) => commit(updateKanbanCard(board, selected.card.id, patch))}
          onArchiveCard={() => {
            archiveCard(selected.card.id);
            setSelectedId(null);
          }}
          onDeleteCard={() => {
            deleteCard(selected.card.id);
            setSelectedId(null);
          }}
          onAddComment={(input) => commit(addKanbanComment(board, selected.card.id, input))}
          onDeleteComment={(commentId) => commit(deleteKanbanComment(board, selected.card.id, commentId))}
          onCreateLinkedNoteWithoutOpening={props.onCreateNoteForCard}
          onRenameVaultFile={props.onRenameVaultFile}
          onOpenLinkedFile={(path) => {
            setSelectedId(null);
            props.onOpenFile(path);
          }}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
};

const ColumnName: React.FC<{ value: string; onDone: (title: string | null) => void }> = ({ value, onDone }) => {
  const [text, setText] = useState(value);
  const done = useRef(false);
  const finish = (title: string | null) => {
    if (done.current) return; // Enter, then the blur that follows
    done.current = true;
    onDone(title);
  };
  return (
    <input
      className="low-input"
      aria-label="Column name"
      autoFocus
      value={text}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => finish(text)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter') finish(text);
        else if (e.key === 'Escape') finish(null);
      }}
    />
  );
};

/** Type a title and press Enter; the field stays for the next one. Escape or leaving it empty closes it. */
const QuickAdd: React.FC<{ placeholder: string; label: string; onAdd: (title: string) => void; onClose: () => void }> = ({ placeholder, label, onAdd, onClose }) => {
  const [text, setText] = useState('');
  const box = useRef<HTMLFormElement>(null);
  const add = () => {
    if (!text.trim()) return;
    onAdd(text);
    setText('');
    requestAnimationFrame(() => box.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  };
  return (
    <form
      ref={box}
      className="kb-quick"
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget) && !text.trim()) onClose();
      }}
    >
      <textarea
        className="low-input"
        rows={2}
        aria-label={label}
        placeholder={placeholder}
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            add();
          } else if (e.key === 'Escape') onClose();
        }}
      />
      <div>
        <button type="submit" className="low-btn primary" disabled={!text.trim()}>
          Add
        </button>
        <button type="button" className="low-btn" onClick={onClose}>
          Done
        </button>
      </div>
    </form>
  );
};
