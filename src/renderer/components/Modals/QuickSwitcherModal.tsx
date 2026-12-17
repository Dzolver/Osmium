import React, { useEffect, useMemo, useState } from 'react';
import { FilePlus, FileText, LayoutGrid, Search } from 'lucide-react';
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
    return files
      .filter(
        (e) =>
          e.basename.toLowerCase().includes(q) ||
          e.path.toLowerCase().includes(q)
      )
      .slice(0, 25);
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
          <Search size={16} color="#5E9EA0" />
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
              fontSize: 14.5,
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
                {item.kind === 'canvas' ? (
                  <LayoutGrid size={14} color="#C49A6C" />
                ) : (
                  <FileText size={14} color="#6B8CAE" />
                )}
                <span style={{ fontWeight: 500 }}>{item.basename}</span>
              </span>
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{item.path}</span>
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
