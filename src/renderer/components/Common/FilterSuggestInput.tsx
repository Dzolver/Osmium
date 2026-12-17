import React, { useMemo, useState } from 'react';
import { Folder, Hash, Search, Tag } from 'lucide-react';
import {
  applyFilterSuggestion,
  buildFilterSuggestions,
  type FilterSuggestion,
} from '../../../shared/indexing/filterSuggestions';
import type { ParsedNote, VaultEntry } from '../../../shared/types';

interface FilterSuggestInputProps {
  value: string;
  onChange: (next: string) => void;
  entries: VaultEntry[];
  allTags: Array<{ tag: string; count: number }>;
  notes: Record<string, ParsedNote>;
  placeholder?: string;
  showSearchIcon?: boolean;
  style?: React.CSSProperties;
}

export const FilterSuggestInput: React.FC<FilterSuggestInputProps> = ({
  value,
  onChange,
  entries,
  allTags,
  notes,
  placeholder,
  showSearchIcon = false,
  style,
}) => {
  const [focused, setFocused] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);

  const suggestions = useMemo(
    () => buildFilterSuggestions(value, entries, allTags, notes, 10),
    [value, entries, allTags, notes]
  );

  const pickSuggestion = (item: FilterSuggestion) => {
    const next = applyFilterSuggestion(value, item.insertText);
    // Keep cursor open for operator-only hints (e.g. 'folder:')
    const suffix = item.kind === 'operator' ? '' : ' ';
    onChange(`${next}${suffix}`);
    setSelectedIdx(0);
  };

  const renderIcon = (kind: FilterSuggestion['kind']) => {
    if (kind === 'folder') return <Folder size={12} color="var(--accent-amber)" />;
    if (kind === 'tag') return <Hash size={12} color="var(--accent-sage)" />;
    if (kind === 'property') return <Tag size={12} color="var(--accent-blue)" />;
    return <Search size={12} color="var(--accent-teal)" />;
  };

  return (
    <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        {showSearchIcon && (
          <Search
            size={13}
            color="var(--text-muted)"
            style={{ position: 'absolute', left: 8, pointerEvents: 'none' }}
          />
        )}
        <input
          className="low-input"
          value={value}
          placeholder={placeholder}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 160)}
          onChange={(e) => {
            onChange(e.target.value);
            setSelectedIdx(0);
          }}
          onKeyDown={(e) => {
            if (!focused || suggestions.length === 0) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setSelectedIdx((i) => Math.min(suggestions.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setSelectedIdx((i) => Math.max(0, i - 1));
            } else if (e.key === 'Tab' || (e.key === 'Enter' && suggestions[selectedIdx])) {
              if (e.key === 'Tab') e.preventDefault();
              if (suggestions[selectedIdx]) {
                pickSuggestion(suggestions[selectedIdx]);
              }
            }
          }}
          style={{
            width: '100%',
            paddingLeft: showSearchIcon ? 26 : 9,
            ...style,
          }}
        />
      </div>

      {focused && suggestions.length > 0 && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            zIndex: 1300,
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-strong)',
            borderRadius: 'var(--radius-md)',
            boxShadow: '0 10px 26px rgba(10, 12, 16, 0.45)',
            maxHeight: 220,
            overflowY: 'auto',
            padding: 4,
          }}
        >
          {suggestions.map((s, idx) => (
            <button
              key={`${s.kind}-${s.label}-${idx}`}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                pickSuggestion(s);
              }}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                padding: '5px 8px',
                borderRadius: 'var(--radius-sm)',
                background: idx === selectedIdx ? 'var(--bg-active)' : 'transparent',
                color: 'var(--text-primary)',
                fontSize: 12,
                textAlign: 'left',
              }}
            >
              <span
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {renderIcon(s.kind)}
                <span>{s.label}</span>
              </span>
              {s.detail && (
                <span style={{ fontSize: 10.5, color: 'var(--text-muted)', flexShrink: 0 }}>
                  {s.detail}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
