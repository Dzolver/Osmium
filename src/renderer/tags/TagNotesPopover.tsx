import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Hash, Search, X } from 'lucide-react';
import type { ParsedNote } from '../../shared/types';
import { lifespanTagTitle } from './tagEvents';

interface Props {
  tag: string;
  x: number;
  y: number;
  notes: Record<string, ParsedNote>;
  onOpen: (path: string) => void;
  /** Search the vault for the tag (sidebar search). */
  onSearch?: (tag: string) => void;
  onClose: () => void;
}

const LIMIT = 200;

/** Notes that carry a tag (or a tag nested under it), shown where the tag was clicked. */
export const TagNotesPopover: React.FC<Props> = ({ tag, x, y, notes, onOpen, onSearch, onClose }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [filter, setFilter] = useState('');
  const key = tag.toLowerCase();
  const matches = useMemo(() => {
    const out: Array<{ path: string; title: string; via: string }> = [];
    for (const n of Object.values(notes)) {
      const hit = n.tags.find((t) => {
        const l = t.toLowerCase();
        return l === key || l.startsWith(`${key}/`);
      });
      if (hit) out.push({ path: n.path, title: n.title, via: hit });
    }
    return out.sort((a, b) => a.title.localeCompare(b.title));
  }, [notes, key]);
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return (f ? matches.filter((m) => m.title.toLowerCase().includes(f)) : matches).slice(0, LIMIT);
  }, [matches, filter]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown, true);
    };
  }, [onClose]);

  const life = lifespanTagTitle(tag);
  const left = Math.max(8, Math.min(x, window.innerWidth - 330));
  const top = Math.max(8, Math.min(y + 12, window.innerHeight - 380));
  return (
    <div className="tag-popover" ref={ref} role="dialog" aria-label={`Notes tagged #${tag}`} style={{ left, top }}>
      <div className="tag-popover-head">
        <Hash size={14} />
        <strong>{tag}</strong>
        <span className="tag-popover-count">
          {matches.length} {matches.length === 1 ? 'note' : 'notes'}
        </span>
        {onSearch && (
          <button
            className="icon-btn"
            title="Search for this tag"
            aria-label="Search for this tag"
            onClick={() => {
              onSearch(tag);
              onClose();
            }}
          >
            <Search size={13} />
          </button>
        )}
        <button className="icon-btn" aria-label="Close" onClick={onClose}>
          <X size={13} />
        </button>
      </div>
      {life && <div className="tag-popover-life">{life} (sets the note's lifespan in Chronology)</div>}
      {matches.length > 8 && (
        <input
          className="low-input tag-popover-filter"
          placeholder="Filter…"
          autoFocus
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      )}
      <div className="tag-popover-list">
        {shown.map((m) => (
          <button
            key={m.path}
            className="tag-popover-item"
            title={m.path}
            onClick={() => {
              onOpen(m.path);
              onClose();
            }}
          >
            <FileText size={13} />
            <span className="tag-popover-title">{m.title}</span>
            {m.via.toLowerCase() !== key && <span className="tag-popover-via">#{m.via}</span>}
          </button>
        ))}
        {!matches.length && <div className="tag-popover-empty">No notes have this tag yet.</div>}
        {(filter ? shown.length >= LIMIT : matches.length > LIMIT) && (
          <div className="tag-popover-empty">Showing the first {LIMIT}. Type to narrow it down.</div>
        )}
      </div>
    </div>
  );
};
