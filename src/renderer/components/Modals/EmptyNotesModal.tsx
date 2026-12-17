import React, { useMemo, useState } from 'react';
import { Eraser, ExternalLink, Link2, Tags, Trash2, X } from 'lucide-react';
import type { ParsedNote, ResolvedLink } from '../../../shared/types';
import { findEmptyNotes, type EmptyNote } from '../../../shared/emptyNotes';

interface Props {
  notes: Record<string, ParsedNote>;
  backlinksByTarget: Record<string, ResolvedLink[]>;
  onOpenNote: (path: string) => void;
  onTrash: (paths: string[]) => Promise<void>;
  onClose: () => void;
}

/** Pre-selected: completely empty, no properties, nothing links to it. */
const safeToRemove = (n: EmptyNote) => n.kind === 'empty' && !n.hasProperties && n.backlinks === 0;

const ago = (t: number) => {
  const d = Math.round((Date.now() - t) / 86_400_000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};

/** "Clean up vault": review notes with no text and move the selected ones to the system trash. */
export const EmptyNotesModal: React.FC<Props> = ({ notes, backlinksByTarget, onOpenNote, onTrash, onClose }) => {
  const found = useMemo(() => findEmptyNotes(notes, backlinksByTarget), [notes, backlinksByTarget]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(found.filter(safeToRemove).map((n) => n.path)));
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const empty = found.filter((n) => n.kind === 'empty');
  const titleOnly = found.filter((n) => n.kind === 'title-only');
  const toggle = (p: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  const chosen = found.filter((n) => selected.has(n.path));

  const section = (title: string, hint: string, list: EmptyNote[]) =>
    list.length > 0 && (
      <div className="enm-section">
        <div className="enm-section-head">
          <span>
            {title} <span className="enm-count">{list.length}</span>
          </span>
          <button
            className="enm-link"
            onClick={() =>
              setSelected((s) => {
                const all = list.every((n) => s.has(n.path));
                const next = new Set(s);
                for (const n of list) {
                  if (all) next.delete(n.path);
                  else next.add(n.path);
                }
                return next;
              })
            }
          >
            {list.every((n) => selected.has(n.path)) ? 'Select none' : 'Select all'}
          </button>
        </div>
        <div className="enm-hint">{hint}</div>
        <div className="enm-list">
          {list.map((n) => (
            <label key={n.path} className={`enm-row ${selected.has(n.path) ? 'on' : ''}`}>
              <input type="checkbox" checked={selected.has(n.path)} onChange={() => toggle(n.path)} disabled={busy} />
              <span className="enm-main">
                <span className="enm-title">{n.title}</span>
                <span className="enm-path">{n.path}</span>
              </span>
              {n.hasProperties && (
                <span className="enm-badge" title="Has properties (frontmatter)">
                  <Tags size={11} /> props
                </span>
              )}
              {n.backlinks > 0 && (
                <span className="enm-badge warn" title="Other notes link here; those links would stop working">
                  <Link2 size={11} /> {n.backlinks}
                </span>
              )}
              <span className="enm-date">{ago(n.modifiedAt)}</span>
              <button
                className="icon-btn"
                title="Open"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenNote(n.path);
                  onClose();
                }}
              >
                <ExternalLink size={13} />
              </button>
            </label>
          ))}
        </div>
      </div>
    );

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal-card empty-notes-modal" role="dialog" aria-labelledby="enm-title">
        <div className="irm-head">
          <Eraser size={16} />
          <span id="enm-title">Clean up empty notes</span>
          <button className="icon-btn" onClick={onClose} disabled={busy}>
            <X size={14} />
          </button>
        </div>

        {done !== null ? (
          <div className="enm-done">
            Moved {done} {done === 1 ? 'note' : 'notes'} to the trash. You can restore them from your system’s trash.
          </div>
        ) : found.length === 0 ? (
          <div className="enm-done">No empty notes — your vault is tidy.</div>
        ) : (
          <>
            {section('Empty', 'No text at all. Ones with properties or links pointing to them are not pre-selected.', empty)}
            {section('Only a title', 'Just a heading such as “# Untitled”. Some may be placeholders you meant to keep.', titleOnly)}
          </>
        )}

        <div className="irm-actions">
          <span className="enm-hint" style={{ flex: 1 }}>
            {done === null && found.length > 0 ? 'Notes go to your system’s trash, so they can be restored.' : ''}
          </span>
          <button className="low-btn" onClick={onClose} disabled={busy}>
            {done !== null || found.length === 0 ? 'Close' : 'Cancel'}
          </button>
          {done === null && found.length > 0 && (
            <button
              className="low-btn danger"
              disabled={busy || chosen.length === 0}
              onClick={async () => {
                setBusy(true);
                await onTrash(chosen.map((n) => n.path));
                setDone(chosen.length);
                setBusy(false);
              }}
            >
              <Trash2 size={13} /> Move {chosen.length} to trash
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
