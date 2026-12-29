import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, FilePlus, Link2, Pencil, Trash2, X } from 'lucide-react';
import {
  getPosixBasename,
  getPosixDirname,
  stripMdExtension,
} from '../../../shared/constants';
import type {
  KanbanCard,
  KanbanColumn,
  KanbanComment,
  UserProfile,
  VaultEntry,
} from '../../../shared/types';

import { ColorDots, LinkIcon, linkName } from './kanbanParts';

interface KanbanCardModalProps {
  boardPath: string;
  columns: KanbanColumn[];
  columnId: string;
  card: KanbanCard;
  entries: VaultEntry[];
  localProfile: UserProfile | null;
  onMoveTo: (columnId: string) => void;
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
  columns,
  columnId,
  card,
  entries,
  localProfile,
  onMoveTo,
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
    const key = (e: KeyboardEvent) => {
      // Fields and menus inside use Escape first.
      if (e.key === 'Escape' && !e.defaultPrevented) onClose();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', key);
    };
  }, [onClose]);

  const linkableEntries = useMemo(() => {
    const linkedSet = new Set(card.linkedNotes.map((p) => p.toLowerCase()));
    const q = linkSearch.trim().toLowerCase();
    return entries
      .filter((e) => e.kind === 'markdown' || e.kind === 'kanban' || e.kind === 'canvas' || e.kind === 'map')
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

  return (
    <div className="modal-backdrop live-backdrop" onClick={onClose}>
      <div className="modal-card card-win" role="dialog" aria-label={card.title} onClick={(e) => e.stopPropagation()}>
        <div className="card-main">
          <textarea
            className="card-title"
            aria-label="Card title"
            rows={1}
            value={title}
            placeholder="Untitled card"
            onChange={(e) => {
              const next = e.target.value.replace(/\n/g, ' ');
              setTitle(next);
              onUpdateCard({ title: next });
            }}
          />
          <label>
            <span>Summary, shown on the card</span>
            <input
              className="low-input"
              value={basicDesc}
              placeholder="One line about it"
              onChange={(e) => {
                setBasicDesc(e.target.value);
                onUpdateCard({ basicDescription: e.target.value });
              }}
            />
          </label>
          <label>
            <span className="card-line">
              Details
              {selectedSnippet && (
                <button
                  className="low-btn"
                  title="Make a note with this name and link it to the card"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.preventDefault();
                    void handleCreateNoteFromDetails(selectedSnippet);
                  }}
                >
                  <FilePlus size={13} /> New note “{sanitizeNoteTitle(selectedSnippet).slice(0, 26)}”
                </button>
              )}
            </span>
            <textarea
              className="low-input card-details"
              rows={7}
              value={detailedDesc}
              placeholder="Anything you need to remember. Select words here to turn them into a linked note."
              onChange={(e) => {
                setDetailedDesc(e.target.value);
                onUpdateCard({ detailedDescription: e.target.value });
              }}
              onSelect={(e) => {
                const ta = e.currentTarget;
                setSelectedSnippet(ta.value.slice(ta.selectionStart, ta.selectionEnd).trim());
              }}
              onContextMenu={(e) => {
                const ta = e.currentTarget;
                const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd).trim();
                if (!sel) return;
                e.preventDefault();
                setDescContextMenu({ x: e.clientX, y: e.clientY, text: sel });
              }}
            />
          </label>

          <section>
            <h3>Comments{card.comments.length > 0 && <span className="view-count">{card.comments.length}</span>}</h3>
            {card.comments.map((cm) => (
              <div key={cm.id} className="card-comment">
                <span className="live-avatar" style={{ background: cm.authorColor }} aria-hidden="true">
                  {cm.authorInitials}
                </span>
                <div>
                  <b>{cm.authorName}</b> <small>{new Date(cm.createdAt).toLocaleString()}</small>
                  <p>{cm.text}</p>
                </div>
                <button className="icon-btn" title="Delete this comment" aria-label="Delete this comment" onClick={() => onDeleteComment(cm.id)}>
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
            <form className="card-line" onSubmit={handleSubmitComment}>
              <input className="low-input" aria-label="New comment" value={commentText} placeholder="Write a comment" onChange={(e) => setCommentText(e.target.value)} />
              <button type="submit" className="low-btn" disabled={!commentText.trim()}>
                Post
              </button>
            </form>
          </section>
        </div>

        <aside className="card-side">
          <button className="icon-btn card-close" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            <X size={16} />
          </button>
          <label>
            <span>Column</span>
            <select className="low-input" value={columnId} onChange={(e) => onMoveTo(e.target.value)}>
              {columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
          <div>
            <span>Color</span>
            <ColorDots value={card.color} label="Card color" onPick={(color) => onUpdateCard({ color })} />
          </div>
          <div>
            <span>Linked notes and boards</span>
            {card.linkedNotes.map((path) =>
              renamingLinkPath === path ? (
                <input
                  key={path}
                  ref={inlineRenameInputRef}
                  className="low-input"
                  aria-label="Note name"
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onBlur={() => void commitInlineRename(false)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
                    e.preventDefault();
                    void commitInlineRename(e.key === 'Escape');
                  }}
                />
              ) : (
                <div key={path} className="card-link">
                  <button
                    data-peek-path={path}
                    onClick={() => {
                      if (Date.now() - justCommittedRenameRef.current < 160) return;
                      onOpenLinkedFile(path);
                    }}
                  >
                    <LinkIcon path={path} size={14} />
                    <span>{linkName(path)}</span>
                  </button>
                  {path.toLowerCase().endsWith('.md') && (
                    <button
                      className="icon-btn"
                      title="Rename the note"
                      aria-label={`Rename ${linkName(path)}`}
                      onClick={() => {
                        setRenamingLinkPath(path);
                        setRenameDraft(stripMdExtension(getPosixBasename(path)));
                      }}
                    >
                      <Pencil size={13} />
                    </button>
                  )}
                  <button
                    className="icon-btn"
                    title="Unlink. The note itself stays."
                    aria-label={`Unlink ${linkName(path)}`}
                    onClick={() => onUpdateCard({ linkedNotes: card.linkedNotes.filter((p) => p !== path) })}
                  >
                    <X size={13} />
                  </button>
                </div>
              )
            )}
            {showLinkPicker && (
              <div className="card-picker">
                <input
                  className="low-input"
                  aria-label="Find a note to link"
                  autoFocus
                  value={linkSearch}
                  placeholder="Find a note or board"
                  onChange={(e) => setLinkSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Escape') return;
                    e.preventDefault();
                    setShowLinkPicker(false);
                  }}
                />
                <div>
                  {linkableEntries.length === 0 && <p className="kb-quiet">Nothing matches.</p>}
                  {linkableEntries.map((entry) => (
                    <button
                      key={entry.path}
                      title={entry.path}
                      onClick={() => {
                        onUpdateCard({ linkedNotes: Array.from(new Set([...card.linkedNotes, entry.path])) });
                        setShowLinkPicker(false);
                        setLinkSearch('');
                      }}
                    >
                      <LinkIcon path={entry.path} size={14} />
                      <span>{linkName(entry.path)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="card-line">
              <button className="low-btn" aria-expanded={showLinkPicker} onClick={() => setShowLinkPicker((v) => !v)}>
                <Link2 size={13} /> Link
              </button>
              <button className="low-btn" title="Make a note and link it here" onClick={() => void handleCreateNoteFromDetails(selectedSnippet || card.title)}>
                <FilePlus size={13} /> New note
              </button>
            </div>
          </div>
          <footer>
            <button className="low-btn" onClick={onArchiveCard}>
              <Archive size={13} /> Archive
            </button>
            <button className="low-btn danger" onClick={onDeleteCard}>
              <Trash2 size={13} /> Delete
            </button>
          </footer>
        </aside>
      </div>

      {descContextMenu && (
        <div
          className="context-menu"
          style={{ left: Math.min(descContextMenu.x, window.innerWidth - 270), top: Math.min(descContextMenu.y, window.innerHeight - 60), zIndex: 4000 }}
          onClick={(e) => e.stopPropagation()}
        >
          <button className="context-menu-item" onClick={() => void handleCreateNoteFromDetails(descContextMenu.text)}>
            <FilePlus size={15} /> New linked note “{sanitizeNoteTitle(descContextMenu.text).slice(0, 20)}”
          </button>
        </div>
      )}
    </div>
  );
};
