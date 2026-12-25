import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ExternalLink,
  FilePlus,
  FileText,
  KanbanSquare,
  LayoutGrid,
  Link2,
  MessageSquare,
  Pencil,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  getPosixBasename,
  getPosixDirname,
  KANBAN_CARD_COLORS,
  stripMdExtension,
} from '../../../shared/constants';
import type {
  KanbanCard,
  KanbanCardColor,
  KanbanComment,
  UserProfile,
  VaultEntry,
} from '../../../shared/types';

interface KanbanCardModalProps {
  boardPath: string;
  columnTitle: string;
  card: KanbanCard;
  entries: VaultEntry[];
  localProfile: UserProfile | null;
  onUpdateCard: (
    patch: Partial<
      Pick<
        KanbanCard,
        'title' | 'basicDescription' | 'detailedDescription' | 'color' | 'linkedNotes'
      >
    >
  ) => void;
  onArchiveCard: () => void;
  onDeleteCard: () => void;
  onAddComment: (input: Omit<KanbanComment, 'id' | 'createdAt'>) => void;
  onDeleteComment: (commentId: string) => void;
  onCreateLinkedNoteWithoutOpening: (initialTitle: string) => Promise<string>;
  onRenameVaultFile: (oldPath: string, newPath: string) => Promise<string>;
  onOpenLinkedFile: (path: string) => void;
  onClose: () => void;
}

function sanitizeNoteTitle(raw: string): string {
  const cleaned = raw.replace(/[\\/:*?"<>|#^\[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned ? cleaned.slice(0, 80) : 'Untitled Note';
}

export const KanbanCardModal: React.FC<KanbanCardModalProps> = ({
  boardPath,
  columnTitle,
  card,
  entries,
  localProfile,
  onUpdateCard,
  onArchiveCard,
  onDeleteCard,
  onAddComment,
  onDeleteComment,
  onCreateLinkedNoteWithoutOpening,
  onRenameVaultFile,
  onOpenLinkedFile,
  onClose,
}) => {
  const [title, setTitle] = useState(card.title);
  const [basicDesc, setBasicDesc] = useState(card.basicDescription);
  const [detailedDesc, setDetailedDesc] = useState(card.detailedDescription);
  const [selectedSnippet, setSelectedSnippet] = useState('');
  const [descContextMenu, setDescContextMenu] = useState<{
    x: number;
    y: number;
    text: string;
  } | null>(null);

  const [renamingLinkPath, setRenamingLinkPath] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const justCommittedRenameRef = useRef(0);
  const inlineRenameInputRef = useRef<HTMLInputElement | null>(null);

  const [showLinkPicker, setShowLinkPicker] = useState(false);
  const [linkSearch, setLinkSearch] = useState('');
  const [commentText, setCommentText] = useState('');

  useEffect(() => {
    setTitle(card.title);
    setBasicDesc(card.basicDescription);
    setDetailedDesc(card.detailedDescription);
  }, [card.id, card.title, card.basicDescription, card.detailedDescription]);

  useEffect(() => {
    if (renamingLinkPath && inlineRenameInputRef.current) {
      inlineRenameInputRef.current.focus();
      inlineRenameInputRef.current.select();
    }
  }, [renamingLinkPath]);

  useEffect(() => {
    const close = () => setDescContextMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  const linkableEntries = useMemo(() => {
    const linkedSet = new Set(card.linkedNotes.map((p) => p.toLowerCase()));
    const q = linkSearch.trim().toLowerCase();
    return entries
      .filter((e) => e.kind === 'markdown' || e.kind === 'kanban' || e.kind === 'canvas')
      .filter((e) => e.path.toLowerCase() !== boardPath.toLowerCase())
      .filter((e) => !linkedSet.has(e.path.toLowerCase()))
      .filter(
        (e) =>
          !q ||
          e.name.toLowerCase().includes(q) ||
          e.path.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [entries, card.linkedNotes, boardPath, linkSearch]);

  const handleCreateNoteFromDetails = async (rawName?: string) => {
    const baseName = sanitizeNoteTitle(rawName || selectedSnippet || 'Untitled Task Note');
    const createdPath = await onCreateLinkedNoteWithoutOpening(baseName);
    const nextLinks = Array.from(new Set([...card.linkedNotes, createdPath]));
    onUpdateCard({ linkedNotes: nextLinks });
    // Enter immediate inline-rename mode without opening the note tab
    setRenamingLinkPath(createdPath);
    setRenameDraft(stripMdExtension(getPosixBasename(createdPath)));
    setSelectedSnippet('');
    setDescContextMenu(null);
  };

  const commitInlineRename = async (cancel = false) => {
    const targetPath = renamingLinkPath;
    if (!targetPath) return;
    setRenamingLinkPath(null);
    justCommittedRenameRef.current = Date.now();
    if (cancel) return;

    const currentBase = stripMdExtension(getPosixBasename(targetPath));
    const desiredBase = sanitizeNoteTitle(renameDraft);
    if (!desiredBase || desiredBase === currentBase) return;

    const dir = getPosixDirname(targetPath);
    const desiredPath = dir ? `${dir}/${desiredBase}.md` : `${desiredBase}.md`;
    try {
      const actualPath = await onRenameVaultFile(targetPath, desiredPath);
      const updatedLinks = card.linkedNotes.map((p) => (p === targetPath ? actualPath : p));
      onUpdateCard({ linkedNotes: Array.from(new Set(updatedLinks)) });
    } catch {
      // Keep original path if rename rejected
    }
  };

  const handleSubmitComment = (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = commentText.trim();
    if (!text) return;
    onAddComment({
      authorProfileId: localProfile?.id ?? 'local-user',
      authorName: localProfile?.displayName ?? 'Local Author',
      authorInitials: localProfile?.initials ?? 'LA',
      authorColor: localProfile?.avatarColor ?? '#5E9EA0',
      text,
    });
    setCommentText('');
  };

  const renderEntryIcon = (relPath: string) => {
    const lower = relPath.toLowerCase();
    if (lower.endsWith('.kanban')) {
      return <KanbanSquare size={14} color="var(--accent-plum)" />;
    }
    if (lower.endsWith('.canvas')) {
      return <LayoutGrid size={14} color="var(--accent-amber)" />;
    }
    return <FileText size={14} color="var(--accent-teal)" />;
  };

  const palette = KANBAN_CARD_COLORS[card.color] ?? KANBAN_CARD_COLORS.default;

  return (
    <div
      className="modal-backdrop"
      style={{ alignItems: 'center', paddingTop: 0 }}
      onClick={onClose}
    >
      <div
        className="modal-card"
        style={{
          width: 760,
          maxWidth: '94vw',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          borderTop: `3px solid ${palette.border}`,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div
          style={{
            padding: '12px 18px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            background: 'var(--bg-primary)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                padding: '2px 8px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              {columnTitle}
            </span>

            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              {(Object.keys(KANBAN_CARD_COLORS) as KanbanCardColor[]).map((colorKey) => {
                const info = KANBAN_CARD_COLORS[colorKey];
                return (
                  <button
                    key={colorKey}
                    title={`Card color: ${info.label}`}
                    onClick={() => onUpdateCard({ color: colorKey })}
                    style={{
                      width: 15,
                      height: 15,
                      borderRadius: '50%',
                      background: info.border,
                      border:
                        card.color === colorKey
                          ? '2px solid var(--text-primary)'
                          : '1px solid rgba(255,255,255,0.18)',
                    }}
                  />
                );
              })}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              className="low-btn"
              style={{ padding: '4px 9px', fontSize: 12 }}
              onClick={onArchiveCard}
              title="Move task to Archived tab as a lightweight entry"
            >
              <Archive size={13} color="var(--accent-amber)" /> Archive
            </button>
            <button
              className="low-btn"
              style={{
                padding: '4px 9px',
                fontSize: 12,
                color: 'var(--accent-rose)',
                borderColor: 'color-mix(in srgb, var(--accent-rose) 38%, transparent)',
              }}
              onClick={onDeleteCard}
              title="Delete card permanently"
            >
              <Trash2 size={13} /> Delete
            </button>
            <button className="icon-btn" onClick={onClose} title="Close">
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Scrollable Details Body */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: 18,
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          }}
        >
          {/* Card Title */}
          <input
            className="low-input"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              onUpdateCard({ title: e.target.value });
            }}
            placeholder="Task / milestone title..."
            style={{
              fontSize: 20,
              fontWeight: 600,
              padding: '8px 10px',
              background: 'var(--bg-primary)',
            }}
          />

          {/* Basic Description */}
          <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
              Basic Description (Shown on Board Card)
            </span>
            <input
              className="low-input"
              value={basicDesc}
              onChange={(e) => {
                setBasicDesc(e.target.value);
                onUpdateCard({ basicDescription: e.target.value });
              }}
              placeholder="Short 1-line summary of this task or world-building milestone..."
            />
          </label>

          {/* Detailed Description with Highlight-to-Create-Note */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                Detailed Description (Highlight words to turn into a new linked note)
              </span>
              {selectedSnippet && (
                <button
                  className="low-btn primary"
                  style={{ padding: '3px 9px', fontSize: 12 }}
                  onClick={() => void handleCreateNoteFromDetails(selectedSnippet)}
                >
                  <FilePlus size={12} /> Create Note &ldquo;
                  {sanitizeNoteTitle(selectedSnippet).slice(0, 26)}&rdquo;
                </button>
              )}
            </div>

            <textarea
              className="low-input"
              rows={6}
              value={detailedDesc}
              onChange={(e) => {
                setDetailedDesc(e.target.value);
                onUpdateCard({ detailedDescription: e.target.value });
              }}
              onSelect={(e) => {
                const ta = e.currentTarget;
                const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd).trim();
                setSelectedSnippet(sel);
              }}
              onContextMenu={(e) => {
                const ta = e.currentTarget;
                const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd).trim();
                if (!sel) return;
                e.preventDefault();
                setDescContextMenu({ x: e.clientX, y: e.clientY, text: sel });
              }}
              placeholder="Write detailed lore, task checklists, scene beats, or requirements here. Highlight any phrase and click Create Note to spawn a linked note without leaving this card..."
              style={{
                resize: 'vertical',
                minHeight: 110,
                lineHeight: 1.55,
                fontFamily: 'var(--font-sans)',
              }}
            />
          </div>

          {/* Linked Notes & Linked Kanban Boards (List Style) */}
          <div
            style={{
              padding: 12,
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Link2 size={14} color="var(--accent-teal)" /> Linked Notes, Canvases &amp; Kanban Boards ({card.linkedNotes.length})
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  className="low-btn"
                  style={{ padding: '4px 9px', fontSize: 12 }}
                  onClick={() => setShowLinkPicker((v) => !v)}
                >
                  <Link2 size={12} /> Link Existing
                </button>
                <button
                  className="low-btn primary"
                  style={{ padding: '4px 9px', fontSize: 12 }}
                  onClick={() => void handleCreateNoteFromDetails()}
                >
                  <FilePlus size={12} /> New Linked Note
                </button>
              </div>
            </div>

            {showLinkPicker && (
              <div
                style={{
                  padding: 8,
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-strong)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <input
                  className="low-input"
                  value={linkSearch}
                  onChange={(e) => setLinkSearch(e.target.value)}
                  placeholder="Search .md notes, .kanban boards, or .canvas files..."
                  autoFocus
                />
                <div style={{ maxHeight: 150, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 3 }}>
                  {linkableEntries.length === 0 ? (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: 6 }}>
                      No matching notes or boards available to link.
                    </div>
                  ) : (
                    linkableEntries.map((entry) => (
                      <button
                        key={entry.path}
                        className="tree-row"
                        style={{ margin: 0, justifyContent: 'space-between', padding: '5px 8px' }}
                        onClick={() => {
                          onUpdateCard({
                            linkedNotes: Array.from(new Set([...card.linkedNotes, entry.path])),
                          });
                          setShowLinkPicker(false);
                          setLinkSearch('');
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 7, color: 'var(--text-primary)' }}>
                          {renderEntryIcon(entry.path)}
                          <span>{entry.kind === 'markdown' ? entry.basename : entry.name}</span>
                        </span>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{entry.path}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}

            {card.linkedNotes.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                No linked notes or boards yet. Create one directly from this card or link existing vault files.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {card.linkedNotes.map((linkPath) => {
                  const isRenaming = renamingLinkPath === linkPath;
                  const displayName = linkPath.toLowerCase().endsWith('.md')
                    ? stripMdExtension(getPosixBasename(linkPath))
                    : getPosixBasename(linkPath);

                  return (
                    <div
                      key={linkPath}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '6px 9px',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-surface)',
                        border: isRenaming
                          ? '1px solid var(--accent-teal)'
                          : '1px solid var(--border-subtle)',
                      }}
                    >
                      {renderEntryIcon(linkPath)}

                      {isRenaming ? (
                        <input
                          ref={inlineRenameInputRef}
                          className="low-input"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void commitInlineRename(false);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              void commitInlineRename(true);
                            }
                          }}
                          onBlur={() => void commitInlineRename(false)}
                          style={{
                            flex: 1,
                            padding: '2px 7px',
                            fontSize: 13,
                          }}
                          placeholder="Name this new note..."
                        />
                      ) : (
                        <button
                          style={{
                            flex: 1,
                            textAlign: 'left',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            color: 'var(--text-primary)',
                            fontSize: 13,
                            fontWeight: 500,
                            cursor: 'pointer',
                            minWidth: 0,
                          }}
                          onClick={() => {
                            if (Date.now() - justCommittedRenameRef.current < 160) return;
                            onOpenLinkedFile(linkPath);
                          }}
                          title={`Open ${linkPath}`}
                        >
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {displayName}
                          </span>
                          <span style={{ fontSize: 11, color: 'var(--text-muted)', flexShrink: 0 }}>
                            {linkPath}
                          </span>
                          <ExternalLink size={11} color="var(--text-muted)" style={{ marginLeft: 'auto', flexShrink: 0 }} />
                        </button>
                      )}

                      {linkPath.toLowerCase().endsWith('.md') && !isRenaming && (
                        <button
                          className="icon-btn"
                          title="Rename Note"
                          onClick={() => {
                            setRenamingLinkPath(linkPath);
                            setRenameDraft(stripMdExtension(getPosixBasename(linkPath)));
                          }}
                        >
                          <Pencil size={12} />
                        </button>
                      )}

                      <button
                        className="icon-btn"
                        title="Unlink from Card"
                        onClick={() =>
                          onUpdateCard({
                            linkedNotes: card.linkedNotes.filter((p) => p !== linkPath),
                          })
                        }
                      >
                        <X size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Comments Section Below Card Details */}
          <div
            style={{
              padding: 12,
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <MessageSquare size={14} color="var(--accent-blue)" /> Comments ({card.comments.length})
            </div>

            {card.comments.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                No comments yet. Leave progress notes, lore questions, or review feedback below.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {card.comments.map((cm) => (
                  <div
                    key={cm.id}
                    style={{
                      display: 'flex',
                      gap: 10,
                      padding: '8px 10px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <span
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: '50%',
                        background: cm.authorColor,
                        color: '#fff',
                        fontSize: 11,
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        marginTop: 2,
                      }}
                    >
                      {cm.authorInitials}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                          {cm.authorName}
                        </span>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {new Date(cm.createdAt).toLocaleString()}
                        </span>
                        <button
                          className="icon-btn"
                          style={{ marginLeft: 'auto' }}
                          title="Delete Comment"
                          onClick={() => onDeleteComment(cm.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                      <div
                        style={{
                          fontSize: 13,
                          color: 'var(--text-secondary)',
                          marginTop: 4,
                          whiteSpace: 'pre-wrap',
                          lineHeight: 1.45,
                        }}
                      >
                        {cm.text}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleSubmitComment} style={{ display: 'flex', gap: 8, marginTop: 2 }}>
              <input
                className="low-input"
                style={{ flex: 1 }}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Write a comment..."
              />
              <button type="submit" className="low-btn primary" disabled={!commentText.trim()}>
                <Send size={12} /> Post
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Right-click menu on selected text inside Detailed Description */}
      {descContextMenu && (
        <div
          className="context-menu"
          style={{
            left: Math.min(descContextMenu.x, window.innerWidth - 250),
            top: Math.min(descContextMenu.y, window.innerHeight - 100),
            width: 240,
            zIndex: 4000,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            className="context-menu-item"
            onClick={() => void handleCreateNoteFromDetails(descContextMenu.text)}
          >
            <FilePlus size={14} color="var(--accent-teal)" /> Create &amp; Link Note &ldquo;
            {sanitizeNoteTitle(descContextMenu.text).slice(0, 20)}&rdquo;
          </button>
        </div>
      )}
    </div>
  );
};
