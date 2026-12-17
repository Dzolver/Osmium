import React, { useMemo, useState } from 'react';
import { ArrowRightLeft, FileText, ImageOff, Trash2, X } from 'lucide-react';
import type { ParsedNote, VaultEntry } from '../../../shared/types';

export interface RemovedImage {
  imagePath: string;
  fromNote: string;
}

interface Props {
  item: RemovedImage;
  remaining: number;
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  onMoveToNote: (imagePath: string, notePath: string) => Promise<void>;
  onDeletePermanently: (imagePath: string) => Promise<void>;
  onKeep: () => void;
}

/**
 * Shown when an image is removed from the last note that used it: move it to another note
 * (the Gallery entry then points there) or delete the file permanently.
 */
export const ImageRemovedModal: React.FC<Props> = ({
  item,
  remaining,
  entries,
  notes,
  onMoveToNote,
  onDeletePermanently,
  onKeep,
}) => {
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const imageName = item.imagePath.split('/').pop() ?? item.imagePath;
  const fromTitle = notes[item.fromNote]?.title ?? item.fromNote.split('/').pop()?.replace(/\.md$/i, '');

  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries
      .filter((e) => e.kind === 'markdown')
      .map((e) => ({ path: e.path, title: notes[e.path]?.title ?? e.basename }))
      .filter((n) => !q || n.title.toLowerCase().includes(q) || n.path.toLowerCase().includes(q))
      .sort((a, b) => {
        // Notes whose title starts with the query first, then the note it came from.
        const sa = q && a.title.toLowerCase().startsWith(q) ? 0 : 1;
        const sb = q && b.title.toLowerCase().startsWith(q) ? 0 : 1;
        return sa - sb || a.title.localeCompare(b.title);
      })
      .slice(0, 8);
  }, [entries, notes, query]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onKeep()}>
      <div className="modal-card image-removed-modal" role="dialog" aria-labelledby="img-removed-title">
        <div className="irm-head">
          <ImageOff size={16} />
          <span id="img-removed-title">Image removed from “{fromTitle}”</span>
          <button className="icon-btn" onClick={onKeep} disabled={busy} title="Keep it for now">
            <X size={14} />
          </button>
        </div>
        <div className="irm-body">
          <img className="irm-thumb" src={window.osmium.getAssetUrl(item.imagePath)} alt={imageName} />
          <div className="irm-text">
            <div className="irm-name" title={item.imagePath}>
              {imageName}
            </div>
            <div className="irm-hint">No other note uses this image. Move it to another note, or delete it.</div>
          </div>
        </div>

        <div className="irm-section-label">
          <ArrowRightLeft size={13} /> Move to another note
        </div>
        <input
          className="low-input"
          autoFocus
          placeholder="Search notes…"
          value={query}
          disabled={busy}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && candidates[0]) void run(() => onMoveToNote(item.imagePath, candidates[0].path));
            if (e.key === 'Escape') onKeep();
          }}
        />
        <div className="irm-results">
          {candidates.map((c) => (
            <button
              key={c.path}
              className="irm-result"
              disabled={busy}
              onClick={() => void run(() => onMoveToNote(item.imagePath, c.path))}
              title={c.path}
            >
              <FileText size={13} />
              <span className="ellipsis">{c.title}</span>
              {c.path === item.fromNote && <span className="irm-tag">original</span>}
            </button>
          ))}
          {candidates.length === 0 && <div className="irm-hint">No notes match.</div>}
        </div>

        {error && <div className="irm-error">{error}</div>}

        <div className="irm-actions">
          {confirmDelete ? (
            <>
              <span className="irm-warn">Delete {imageName} forever? This can’t be undone.</span>
              <button className="low-btn" disabled={busy} onClick={() => setConfirmDelete(false)}>
                Cancel
              </button>
              <button className="low-btn danger" disabled={busy} onClick={() => void run(() => onDeletePermanently(item.imagePath))}>
                <Trash2 size={13} /> Delete
              </button>
            </>
          ) : (
            <>
              <button className="low-btn danger" disabled={busy} onClick={() => setConfirmDelete(true)}>
                <Trash2 size={13} /> Delete permanently
              </button>
              <span style={{ flex: 1 }} />
              <button className="low-btn" disabled={busy} onClick={onKeep} title="Leave the file in the vault; it stays in the Gallery as unused">
                Keep for now{remaining > 1 ? ` (${remaining - 1} more)` : ''}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
