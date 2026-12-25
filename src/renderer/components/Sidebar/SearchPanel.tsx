import React, { useEffect, useState } from 'react';
import { FileText } from 'lucide-react';
import type { ParsedNote, VaultEntry, VaultSearchHit } from '../../../shared/types';
import { FilterSuggestInput } from '../Common/FilterSuggestInput';

interface SearchPanelProps {
  query: string;
  entries: VaultEntry[];
  allTags: Array<{ tag: string; count: number }>;
  notes: Record<string, ParsedNote>;
  onQueryChange: (q: string) => void;
  onOpenNote: (path: string) => void;
}

export const SearchPanel: React.FC<SearchPanelProps> = ({
  query,
  entries,
  allTags,
  notes,
  onQueryChange,
  onOpenNote,
}) => {
  const [hits, setHits] = useState<VaultSearchHit[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!query.trim()) {
      setHits([]);
      return;
    }
    setLoading(true);
    const timer = setTimeout(() => {
      window.osmium
        .searchVault(query)
        .then((res) => {
          if (!cancelled) {
            setHits(res);
            setLoading(false);
          }
        })
        .catch(() => {
          if (!cancelled) setLoading(false);
        });
    }, 100);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div style={{ padding: '8px', borderBottom: '1px solid var(--border-subtle)' }}>
        <FilterSuggestInput
          value={query}
          onChange={onQueryChange}
          entries={entries}
          allTags={allTags}
          notes={notes}
          showSearchIcon
          placeholder="Search text, folder:, tag:#, prop:..."
          style={{ fontSize: 12 }}
        />
        <div style={{ marginTop: 5, fontSize: 11, color: 'var(--text-muted)' }}>
          Supports <code>folder:...</code>, <code>tag:#...</code>, <code>-tag:#...</code>,{' '}
          <code>path:...</code>, <code>prop:k=v</code>
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '6px' }}>
        {loading && (
          <div style={{ padding: 12, color: 'var(--text-muted)', fontSize: 12 }}>
            Searching vault...
          </div>
        )}
        {!loading && query.trim() && hits.length === 0 && (
          <div style={{ padding: 14, color: 'var(--text-muted)', fontSize: 13 }}>
            No matching notes found.
          </div>
        )}
        {hits.map((hit) => (
          <div
            key={hit.path}
            onClick={() => onOpenNote(hit.path)}
            style={{
              padding: '8px 10px',
              borderRadius: 'var(--radius-md)',
              cursor: 'pointer',
              marginBottom: 4,
              background: 'color-mix(in srgb, var(--bg-surface) 60%, transparent)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 500 }}>
              <FileText size={13} color="var(--accent-blue)" />
              <span style={{ fontSize: 13 }}>{hit.title}</span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
              {hit.path}
            </div>
            {hit.matches.length > 0 && (
              <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 3 }}>
                {hit.matches.map((m, idx) => (
                  <div
                    key={idx}
                    style={{
                      fontSize: 12,
                      color: 'var(--text-secondary)',
                      background: 'var(--bg-primary)',
                      padding: '3px 6px',
                      borderRadius: 'var(--radius-sm)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <span style={{ color: 'var(--text-muted)', marginRight: 6 }}>L{m.line}</span>
                    {m.text}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
