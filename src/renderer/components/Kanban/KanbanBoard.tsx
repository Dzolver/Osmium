import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  FileText,
  GripVertical,
  KanbanSquare,
  LayoutGrid,
  LayoutList,
  Link2,
  MessageSquare,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  getPosixBasename,
  KANBAN_CARD_COLORS,
  stripMdExtension,
} from '../../../shared/constants';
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
  updateKanbanCard,
  updateKanbanColumnColor,
} from '../../../shared/kanban/kanbanUtils';
import type {
  KanbanBoardDocument,
  KanbanCard,
  KanbanCardColor,
  UserProfile,
  VaultEntry,
} from '../../../shared/types';
import { KanbanCardModal } from './KanbanCardModal';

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

export const KanbanBoard: React.FC<KanbanBoardProps> = ({
  boardPath,
  rawContent,
  entries,
  localProfile,
  onSaveBoard,
  onCreateNoteForCard,
  onRenameVaultFile,
  onOpenFile,
}) => {
  const board = useMemo(() => parseKanbanDocument(rawContent), [rawContent]);
  const [activeSubTab, setActiveSubTab] = useState<'board' | 'archived'>('board');
  const [filterQuery, setFilterQuery] = useState('');
  const [colorFilter, setColorFilter] = useState<KanbanCardColor | 'all'>('all');

  const [addingCol, setAddingCol] = useState(false);
  const [newColTitle, setNewColTitle] = useState('');
  const [editingColId, setEditingColId] = useState<string | null>(null);
  const [colTitleDraft, setColTitleDraft] = useState('');

  const [newCardColId, setNewCardColId] = useState<string | null>(null);
  const [newCardTitle, setNewCardTitle] = useState('');
  const [newCardBasicDesc, setNewCardBasicDesc] = useState('');

  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);

  // Drag states
  const [dragCardId, setDragCardId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ colId: string; index: number } | null>(null);
  const [dragColIdx, setDragColIdx] = useState<number | null>(null);
  const [dropColIdx, setDropColIdx] = useState<number | null>(null);

  const [archiveSearch, setArchiveSearch] = useState('');

  const commit = (next: KanbanBoardDocument) => {
    onSaveBoard(JSON.stringify(next, null, 2));
  };

  const selectedContext = useMemo(() => {
    if (!selectedCardId) return null;
    for (const col of board.columns) {
      const card = col.cards.find((c) => c.id === selectedCardId);
      if (card) return { col, card };
    }
    return null;
  }, [board.columns, selectedCardId]);

  const cardMatchesFilter = (card: KanbanCard): boolean => {
    if (colorFilter !== 'all' && card.color !== colorFilter) return false;
    const q = filterQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      card.title.toLowerCase().includes(q) ||
      card.basicDescription.toLowerCase().includes(q) ||
      card.detailedDescription.toLowerCase().includes(q) ||
      card.linkedNotes.some((p) => p.toLowerCase().includes(q))
    );
  };

  const filteredArchived = useMemo(() => {
    const q = archiveSearch.trim().toLowerCase();
    if (!q) return board.archived;
    return board.archived.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.basicDescription.toLowerCase().includes(q) ||
        a.originalColumnTitle.toLowerCase().includes(q) ||
        a.linkedNotes.some((p) => p.toLowerCase().includes(q))
    );
  }, [board.archived, archiveSearch]);

  const boardTitle = getPosixBasename(boardPath).replace(/\.kanban$/i, '');

  const handleAddColumnSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newColTitle.trim()) return;
    commit(addKanbanColumn(board, newColTitle));
    setNewColTitle('');
    setAddingCol(false);
  };

  const handleAddCardSubmit = (e: React.FormEvent, colId: string) => {
    e.preventDefault();
    if (!newCardTitle.trim()) return;
    const res = addKanbanCard(board, colId, {
      title: newCardTitle,
      basicDescription: newCardBasicDesc,
    });
    commit(res.doc);
    setNewCardTitle('');
    setNewCardBasicDesc('');
    setNewCardColId(null);
  };

  const renderLinkChipIcon = (p: string) => {
    const lower = p.toLowerCase();
    if (lower.endsWith('.kanban')) return <KanbanSquare size={11} color="var(--accent-plum)" />;
    if (lower.endsWith('.canvas')) return <LayoutGrid size={11} color="var(--accent-amber)" />;
    return <FileText size={11} color="var(--accent-teal)" />;
  };

  const totalActiveCards = board.columns.reduce((acc, col) => acc + col.cards.length, 0);

  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--bg-editor)',
      }}
    >
      {/* Top Board Toolbar */}
      <div
        style={{
          padding: '10px 16px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-editor)',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <KanbanSquare size={17} color="var(--accent-plum)" />
          <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
            {boardTitle}
          </span>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {board.columns.length} cols · {totalActiveCards} active · {board.archived.length} archived
          </span>
        </div>

        {/* Board vs Archive Tab Switcher */}
        <div
          style={{
            display: 'inline-flex',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-sm)',
            padding: 2,
          }}
        >
          <button
            className={`sidebar-tab ${activeSubTab === 'board' ? 'active' : ''}`}
            style={{ padding: '4px 10px', fontSize: 12 }}
            onClick={() => setActiveSubTab('board')}
          >
            Board
          </button>
          <button
            className={`sidebar-tab ${activeSubTab === 'archived' ? 'active' : ''}`}
            style={{ padding: '4px 10px', fontSize: 12 }}
            onClick={() => setActiveSubTab('archived')}
          >
            <Archive size={12} /> Archived ({board.archived.length})
          </button>
        </div>

        <div style={{ flex: 1 }} />

        {activeSubTab === 'board' && (
          <>
            {/* Search & Color Filter */}
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Search
                size={13}
                color="var(--text-muted)"
                style={{ position: 'absolute', left: 9 }}
              />
              <input
                className="low-input"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder="Filter cards or linked notes..."
                style={{ paddingLeft: 28, width: 190, fontSize: 12 }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                className="low-btn"
                style={{
                  padding: '3px 7px',
                  fontSize: 11,
                  borderColor: colorFilter === 'all' ? 'var(--accent-teal)' : undefined,
                }}
                onClick={() => setColorFilter('all')}
              >
                All
              </button>
              {(Object.keys(KANBAN_CARD_COLORS) as KanbanCardColor[])
                .filter((k) => k !== 'default')
                .map((k) => (
                  <button
                    key={k}
                    title={`Filter by ${KANBAN_CARD_COLORS[k].label}`}
                    onClick={() => setColorFilter((prev) => (prev === k ? 'all' : k))}
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: '50%',
                      background: KANBAN_CARD_COLORS[k].border,
                      border:
                        colorFilter === k
                          ? '2px solid var(--text-primary)'
                          : '1px solid rgba(255,255,255,0.2)',
                    }}
                  />
                ))}
            </div>

            {/* Simple vs Detailed Card Mode Switch */}
            <div
              style={{
                display: 'inline-flex',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                padding: 2,
              }}
              title="Toggle card display density"
            >
              <button
                className={`sidebar-tab ${board.displayMode === 'simple' ? 'active' : ''}`}
                style={{ padding: '4px 8px', fontSize: 12 }}
                onClick={() => commit({ ...board, displayMode: 'simple' })}
              >
                <LayoutList size={12} /> Simple
              </button>
              <button
                className={`sidebar-tab ${board.displayMode === 'detailed' ? 'active' : ''}`}
                style={{ padding: '4px 8px', fontSize: 12 }}
                onClick={() => commit({ ...board, displayMode: 'detailed' })}
              >
                <LayoutGrid size={12} /> Detailed
              </button>
            </div>
          </>
        )}
      </div>

      {/* Main Board Area */}
      {activeSubTab === 'board' ? (
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowX: 'auto',
            overflowY: 'hidden',
            padding: 16,
            display: 'flex',
            alignItems: 'flex-start',
            gap: 14,
          }}
        >
          {board.columns.map((col, colIdx) => {
            const palette = KANBAN_CARD_COLORS[col.color] ?? KANBAN_CARD_COLORS.default;
            const visibleCards = col.cards.filter(cardMatchesFilter);
            const isColDropActive =
              (dropTarget?.colId === col.id && dragCardId !== null) ||
              (dropColIdx === colIdx && dragColIdx !== null && dragColIdx !== colIdx);

            return (
              <div
                key={col.id}
                className={`kanban-column ${isColDropActive ? 'col-drop-active' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragColIdx !== null) {
                    setDropColIdx(colIdx);
                  } else if (dragCardId !== null) {
                    setDropTarget((prev) =>
                      prev?.colId === col.id
                        ? prev
                        : { colId: col.id, index: col.cards.length }
                    );
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragColIdx !== null) {
                    commit(reorderKanbanColumns(board, dragColIdx, colIdx));
                    setDragColIdx(null);
                    setDropColIdx(null);
                    return;
                  }
                  if (dragCardId) {
                    const targetIndex =
                      dropTarget?.colId === col.id ? dropTarget.index : col.cards.length;
                    commit(moveKanbanCard(board, dragCardId, col.id, targetIndex));
                    setDragCardId(null);
                    setDropTarget(null);
                  }
                }}
                style={{
                  width: 300,
                  minWidth: 300,
                  maxHeight: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  borderRadius: 'var(--radius-lg)',
                  background: 'var(--bg-elevated)',
                  border: `1px solid ${palette.border}`,
                  borderTop: `3px solid ${palette.border}`,
                }}
              >
                {/* Column Header */}
                <div
                  style={{
                    padding: '10px 10px 8px',
                    borderBottom: '1px solid var(--border-subtle)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <span
                    draggable
                    onDragStart={(e) => {
                      e.stopPropagation();
                      setDragColIdx(colIdx);
                      setDragCardId(null);
                    }}
                    onDragEnd={() => {
                      setDragColIdx(null);
                      setDropColIdx(null);
                    }}
                    title="Drag column to reorder"
                    style={{
                      cursor: 'grab',
                      color: 'var(--text-muted)',
                      display: 'inline-flex',
                    }}
                  >
                    <GripVertical size={14} />
                  </span>

                  {editingColId === col.id ? (
                    <input
                      className="low-input"
                      style={{ flex: 1, fontSize: 13, padding: '2px 6px' }}
                      value={colTitleDraft}
                      autoFocus
                      onChange={(e) => setColTitleDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          commit(renameKanbanColumn(board, col.id, colTitleDraft));
                          setEditingColId(null);
                        } else if (e.key === 'Escape') {
                          setEditingColId(null);
                        }
                      }}
                      onBlur={() => {
                        commit(renameKanbanColumn(board, col.id, colTitleDraft));
                        setEditingColId(null);
                      }}
                    />
                  ) : (
                    <div
                      onDoubleClick={() => {
                        setEditingColId(col.id);
                        setColTitleDraft(col.title);
                      }}
                      style={{
                        flex: 1,
                        fontSize: 13,
                        fontWeight: 600,
                        color: 'var(--text-primary)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        cursor: 'text',
                      }}
                      title="Double-click to rename column"
                    >
                      {col.title}
                    </div>
                  )}

                  <span
                    style={{
                      fontSize: 11,
                      padding: '1px 6px',
                      borderRadius: 999,
                      background: 'var(--bg-surface)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {col.cards.length}
                  </span>

                  <button
                    className="icon-btn"
                    title="Rename Column"
                    onClick={() => {
                      setEditingColId(col.id);
                      setColTitleDraft(col.title);
                    }}
                  >
                    <Pencil size={12} />
                  </button>

                  {colIdx > 0 && (
                    <button
                      className="icon-btn"
                      title="Move Column Left"
                      onClick={() => commit(reorderKanbanColumns(board, colIdx, colIdx - 1))}
                    >
                      <ArrowLeft size={12} />
                    </button>
                  )}
                  {colIdx < board.columns.length - 1 && (
                    <button
                      className="icon-btn"
                      title="Move Column Right"
                      onClick={() => commit(reorderKanbanColumns(board, colIdx, colIdx + 1))}
                    >
                      <ArrowRight size={12} />
                    </button>
                  )}

                  {col.cards.length > 0 && (
                    <button
                      className="icon-btn"
                      title="Archive All Tasks in Column"
                      onClick={() => commit(archiveAllCardsInColumn(board, col.id))}
                    >
                      <Archive size={12} color="var(--accent-amber)" />
                    </button>
                  )}

                  <button
                    className="icon-btn"
                    title="Delete Column"
                    onClick={() => commit(deleteKanbanColumn(board, col.id))}
                  >
                    <Trash2 size={12} color="var(--accent-rose)" />
                  </button>
                </div>

                {/* Column Accent Quick Swatches */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '4px 10px',
                    borderBottom: '1px solid var(--border-subtle)',
                    background: 'color-mix(in srgb, var(--bg-primary) 50%, transparent)',
                  }}
                >
                  {(Object.keys(KANBAN_CARD_COLORS) as KanbanCardColor[]).map((ck) => (
                    <button
                      key={ck}
                      title={`Column color: ${KANBAN_CARD_COLORS[ck].label}`}
                      onClick={() => commit(updateKanbanColumnColor(board, col.id, ck))}
                      style={{
                        padding: 0,
                        width: 10,
                        height: 10,
                        borderRadius: '50%',
                        background: KANBAN_CARD_COLORS[ck].border,
                        opacity: col.color === ck ? 1 : 0.45,
                        border:
                          col.color === ck ? '1.5px solid var(--text-primary)' : 'none',
                      }}
                    />
                  ))}
                </div>

                {/* Cards List */}
                <div
                  style={{
                    flex: 1,
                    minHeight: 60,
                    overflowY: 'auto',
                    padding: 8,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 7,
                  }}
                >
                  {visibleCards.map((card, cardIdx) => {
                    const realIdx = col.cards.findIndex((c) => c.id === card.id);
                    const cp = KANBAN_CARD_COLORS[card.color] ?? KANBAN_CARD_COLORS.default;
                    const showSlotBefore =
                      dragCardId !== null &&
                      dragCardId !== card.id &&
                      dropTarget?.colId === col.id &&
                      dropTarget.index === realIdx;

                    return (
                      <React.Fragment key={card.id}>
                        {showSlotBefore && <div className="kanban-drop-slot" />}
                        <div
                          className={`kanban-card ${dragCardId === card.id ? 'dragging' : ''}`}
                          draggable
                          onDragStart={(e) => {
                            e.stopPropagation();
                            setDragCardId(card.id);
                            setDragColIdx(null);
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', card.id);
                          }}
                          onDragOver={(e) => {
                            if (!dragCardId || dragCardId === card.id) return;
                            e.preventDefault();
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            const after = e.clientY - rect.top > rect.height / 2;
                            setDropTarget({
                              colId: col.id,
                              index: after ? realIdx + 1 : realIdx,
                            });
                          }}
                          onDrop={(e) => {
                            if (!dragCardId) return;
                            e.preventDefault();
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            const after = e.clientY - rect.top > rect.height / 2;
                            commit(
                              moveKanbanCard(
                                board,
                                dragCardId,
                                col.id,
                                after ? realIdx + 1 : realIdx
                              )
                            );
                            setDragCardId(null);
                            setDropTarget(null);
                          }}
                          onDragEnd={() => {
                            setDragCardId(null);
                            setDropTarget(null);
                          }}
                          onClick={() => setSelectedCardId(card.id)}
                          style={{
                            padding: board.displayMode === 'simple' ? '8px 10px' : '10px 11px',
                            borderRadius: 'var(--radius-md)',
                            background: cp.bg,
                            border: `1px solid ${cp.border}`,
                            borderLeft:
                              card.color !== 'default'
                                ? `3px solid ${cp.border}`
                                : `1px solid ${cp.border}`,
                            cursor: 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              justifyContent: 'space-between',
                              gap: 6,
                            }}
                          >
                            <div
                              style={{
                                fontSize: 13,
                                fontWeight: 600,
                                color: 'var(--text-primary)',
                                lineHeight: 1.35,
                              }}
                            >
                              {card.title}
                            </div>
                            <div
                              style={{ display: 'flex', gap: 2, flexShrink: 0 }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                className="icon-btn"
                                style={{ padding: 2 }}
                                title="Archive Task"
                                onClick={() => commit(archiveKanbanCard(board, card.id))}
                              >
                                <Archive size={12} color="var(--accent-amber)" />
                              </button>
                              <button
                                className="icon-btn"
                                style={{ padding: 2 }}
                                title="Delete Task"
                                onClick={() => commit(deleteKanbanCard(board, card.id))}
                              >
                                <Trash2 size={12} color="var(--accent-rose)" />
                              </button>
                            </div>
                          </div>

                          {board.displayMode === 'detailed' && card.basicDescription && (
                            <div
                              style={{
                                fontSize: 12,
                                color: 'var(--text-secondary)',
                                lineHeight: 1.4,
                              }}
                            >
                              {card.basicDescription}
                            </div>
                          )}

                          {board.displayMode === 'detailed' && card.linkedNotes.length > 0 && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                              {card.linkedNotes.slice(0, 4).map((lp) => (
                                <button
                                  key={lp}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 5,
                                    padding: '3px 6px',
                                    borderRadius: 'var(--radius-sm)',
                                    background: 'rgba(0,0,0,0.2)',
                                    border: '1px solid var(--border-subtle)',
                                    color: 'var(--text-primary)',
                                    fontSize: 12,
                                    textAlign: 'left',
                                    cursor: 'pointer',
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenFile(lp);
                                  }}
                                  title={`Open ${lp}`}
                                >
                                  {renderLinkChipIcon(lp)}
                                  <span
                                    style={{
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    {lp.toLowerCase().endsWith('.md')
                                      ? stripMdExtension(getPosixBasename(lp))
                                      : getPosixBasename(lp)}
                                  </span>
                                </button>
                              ))}
                              {card.linkedNotes.length > 4 && (
                                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                  +{card.linkedNotes.length - 4} more linked items
                                </span>
                              )}
                            </div>
                          )}

                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 10,
                              fontSize: 11,
                              color: 'var(--text-muted)',
                            }}
                          >
                            {card.linkedNotes.length > 0 && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                                <Link2 size={10} /> {card.linkedNotes.length}
                              </span>
                            )}
                            {card.comments.length > 0 && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                                <MessageSquare size={10} /> {card.comments.length}
                              </span>
                            )}
                            {card.detailedDescription && (
                              <span>Details</span>
                            )}
                          </div>
                        </div>
                        {cardIdx === visibleCards.length - 1 &&
                          dragCardId !== null &&
                          dragCardId !== card.id &&
                          dropTarget?.colId === col.id &&
                          dropTarget.index >= col.cards.length && (
                            <div className="kanban-drop-slot" />
                          )}
                      </React.Fragment>
                    );
                  })}

                  {visibleCards.length === 0 &&
                    dragCardId !== null &&
                    dropTarget?.colId === col.id && <div className="kanban-drop-slot" />}
                </div>

                {/* Add Card Footer */}
                <div
                  style={{
                    padding: 8,
                    borderTop: '1px solid var(--border-subtle)',
                  }}
                >
                  {newCardColId === col.id ? (
                    <form
                      onSubmit={(e) => handleAddCardSubmit(e, col.id)}
                      style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                    >
                      <input
                        className="low-input"
                        value={newCardTitle}
                        onChange={(e) => setNewCardTitle(e.target.value)}
                        placeholder="Card title..."
                        autoFocus
                      />
                      <input
                        className="low-input"
                        value={newCardBasicDesc}
                        onChange={(e) => setNewCardBasicDesc(e.target.value)}
                        placeholder="Basic description (optional)"
                      />
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="submit" className="low-btn primary" style={{ flex: 1 }}>
                          Add Card
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => setNewCardColId(null)}
                        >
                          <X size={14} />
                        </button>
                      </div>
                    </form>
                  ) : (
                    <button
                      className="low-btn"
                      style={{ width: '100%', fontSize: 12 }}
                      onClick={() => {
                        setNewCardColId(col.id);
                        setNewCardTitle('');
                        setNewCardBasicDesc('');
                      }}
                    >
                      <Plus size={13} /> Add Card
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {/* Add Column Trigger */}
          <div style={{ width: 260, minWidth: 260 }}>
            {addingCol ? (
              <form
                onSubmit={handleAddColumnSubmit}
                style={{
                  padding: 10,
                  borderRadius: 'var(--radius-lg)',
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <input
                  className="low-input"
                  value={newColTitle}
                  onChange={(e) => setNewColTitle(e.target.value)}
                  placeholder="Column title..."
                  autoFocus
                />
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="submit" className="low-btn primary" style={{ flex: 1 }}>
                    Create Column
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setAddingCol(false)}
                  >
                    <X size={14} />
                  </button>
                </div>
              </form>
            ) : (
              <button
                className="low-btn"
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderStyle: 'dashed',
                }}
                onClick={() => setAddingCol(true)}
              >
                <Plus size={14} /> Add Column
              </button>
            )}
          </div>
        </div>
      ) : (
        /* Scalable Non-Card Archived Tab View */
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            padding: 18,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
                Archived Tasks ({board.archived.length})
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                Completed or shelved tasks live here as lightweight stamped entries so your active Kanban board stays fast and uncluttered.
              </div>
            </div>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Search size={13} color="var(--text-muted)" style={{ position: 'absolute', left: 9 }} />
              <input
                className="low-input"
                value={archiveSearch}
                onChange={(e) => setArchiveSearch(e.target.value)}
                placeholder="Search archived history..."
                style={{ paddingLeft: 28, width: 240 }}
              />
            </div>
          </div>

          {filteredArchived.length === 0 ? (
            <div
              style={{
                padding: 28,
                textAlign: 'center',
                color: 'var(--text-muted)',
                borderRadius: 'var(--radius-md)',
                border: '1px dashed var(--border-subtle)',
                fontSize: 13,
              }}
            >
              No archived entries yet. Use the Archive button on any card or column to move completed tasks here.
            </div>
          ) : (
            <div
              style={{
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-elevated)',
                overflow: 'hidden',
              }}
            >
              {filteredArchived.map((entry, i) => (
                <div
                  key={entry.id}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '175px 150px 1fr auto',
                    alignItems: 'center',
                    gap: 12,
                    padding: '9px 14px',
                    borderTop: i === 0 ? 'none' : '1px solid var(--border-subtle)',
                    fontSize: 13,
                  }}
                >
                  <span style={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                    {new Date(entry.archivedAt).toLocaleString()}
                  </span>
                  <span
                    style={{
                      fontSize: 12,
                      padding: '2px 7px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg-surface)',
                      color: 'var(--text-secondary)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {entry.originalColumnTitle}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                      {entry.title}
                    </div>
                    {entry.basicDescription && (
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        {entry.basicDescription}
                      </div>
                    )}
                    {entry.linkedNotes.length > 0 && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                        {entry.linkedNotes.map((lp) => (
                          <button
                            key={lp}
                            className="tag-pill"
                            onClick={() => onOpenFile(lp)}
                            style={{ fontSize: 11 }}
                          >
                            {renderLinkChipIcon(lp)}{' '}
                            {lp.toLowerCase().endsWith('.md')
                              ? stripMdExtension(getPosixBasename(lp))
                              : getPosixBasename(lp)}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      className="low-btn"
                      style={{ padding: '4px 8px', fontSize: 12 }}
                      onClick={() => commit(restoreArchivedEntry(board, entry.id))}
                    >
                      <RotateCcw size={12} /> Restore
                    </button>
                    <button
                      className="low-btn"
                      style={{
                        padding: '4px 8px',
                        fontSize: 12,
                        color: 'var(--accent-rose)',
                      }}
                      onClick={() => commit(deleteArchivedEntry(board, entry.id))}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Card Details Modal */}
      {selectedContext && (
        <KanbanCardModal
          boardPath={boardPath}
          columnTitle={selectedContext.col.title}
          card={selectedContext.card}
          entries={entries}
          localProfile={localProfile}
          onUpdateCard={(patch) => commit(updateKanbanCard(board, selectedContext.card.id, patch))}
          onArchiveCard={() => {
            commit(archiveKanbanCard(board, selectedContext.card.id));
            setSelectedCardId(null);
          }}
          onDeleteCard={() => {
            commit(deleteKanbanCard(board, selectedContext.card.id));
            setSelectedCardId(null);
          }}
          onAddComment={(input) => commit(addKanbanComment(board, selectedContext.card.id, input))}
          onDeleteComment={(commentId) =>
            commit(deleteKanbanComment(board, selectedContext.card.id, commentId))
          }
          onCreateLinkedNoteWithoutOpening={onCreateNoteForCard}
          onRenameVaultFile={onRenameVaultFile}
          onOpenLinkedFile={(path) => {
            setSelectedCardId(null);
            onOpenFile(path);
          }}
          onClose={() => setSelectedCardId(null)}
        />
      )}
    </div>
  );
};
