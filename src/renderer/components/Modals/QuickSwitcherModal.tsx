import React, { useEffect, useMemo, useState } from 'react';
import { FilePlus, FileText, LayoutGrid, Map as MapIcon, Search } from 'lucide-react';
import type { VaultEntry } from '../../../shared/types';

interface QuickSwitcherModalProps {
  entries: VaultEntry[];
  onClose: () => void;
  onOpenEntry: (path: string) => void;
  onCreateNote: (title: string) => void;
}

export const QuickSwitcherModal: React.FC<QuickSwitcherModalProps> = ({
  entries,
  onClose,
  onOpenEntry,
  onCreateNote,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);

  const candidates = useMemo(() => {
    const files = entries.filter((e) => e.kind !== 'folder');
    const q = query.trim().toLowerCase();
    if (!q) return files.slice(0, 25);
    // Best matches first: the exact name, then names starting with it, then names and paths
    // containing it. (Before 0.13.2 the first 25 hits in vault order were shown, which could hide
    // the exact note in a large vault.)
    const rank = (e: VaultEntry) => {
      const name = e.basename.toLowerCase();
      if (name === q) return 0;
      if (name.startsWith(q)) return 1;
      const i = name.indexOf(q);
      if (i >= 0) return 2 + Math.min(i, 50) / 100;
      return e.path.toLowerCase().includes(q) ? 3 : -1;
    };
    const hits: Array<{ e: VaultEntry; r: number }> = [];
    for (const e of files) {
      const r = rank(e);
      if (r >= 0) hits.push({ e, r });
    }
    hits.sort((a, b) => a.r - b.r || a.e.basename.length - b.e.basename.length);
    return hits.slice(0, 25).map((h) => h.e);
  }, [entries, query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((i) => Math.min(Math.max(0, candidates.length - 1), i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (candidates[selectedIdx]) {
        onOpenEntry(candidates[selectedIdx].path);
        onClose();
      } else if (query.trim()) {
        onCreateNote(query.trim());
        onClose();
      }
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} onKeyDown={handleKeyDown}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 14px',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <Search size={16} color="var(--accent-teal)" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find or create a note..."
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              fontSize: 14,
              color: 'var(--text-primary)',
            }}
          />
        </div>

        <div style={{ maxHeight: 340, overflowY: 'auto', padding: 6 }}>
          {candidates.map((item, idx) => (
            <button
              key={item.path}
              onClick={() => {
                onOpenEntry(item.path);
                onClose();
              }}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '8px 10px',
                borderRadius: 'var(--radius-sm)',
                background: idx === selectedIdx ? 'var(--bg-active)' : 'transparent',
                textAlign: 'left',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {item.kind === 'map' ? (
                  <MapIcon size={14} color="var(--accent-amber)" />
                ) : item.kind === 'canvas' ? (
                  <LayoutGrid size={14} color="var(--accent-amber)" />
                ) : (
                  <FileText size={14} color="var(--accent-blue)" />
                )}
                <span style={{ fontWeight: 500 }}>{item.basename}</span>
              </span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{item.path}</span>
            </button>
          ))}

          {query.trim() && (
            <button
              onClick={() => {
                onCreateNote(query.trim());
                onClose();
              }}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 10px',
                marginTop: 4,
                borderRadius: 'var(--radius-sm)',
                background: candidates.length === 0 ? 'var(--bg-active)' : 'transparent',
                color: 'var(--accent-teal)',
              }}
            >
              <FilePlus size={14} />
              <span>Create note &ldquo;{query.trim()}&rdquo;</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
