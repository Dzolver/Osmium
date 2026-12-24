import React from 'react';
import { Hash } from 'lucide-react';

interface TagsPanelProps {
  tags: Array<{ tag: string; count: number }>;
  onSelectTag: (tag: string) => void;
}

export const TagsPanel: React.FC<TagsPanelProps> = ({ tags, onSelectTag }) => {
  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: 8 }}>
      <div
        style={{
          fontSize: 11.5,
          color: 'var(--text-muted)',
          padding: '4px 6px 8px',
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
        }}
      >
        Vault Tags ({tags.length})
      </div>
      {tags.length === 0 ? (
        <div style={{ padding: 12, color: 'var(--text-muted)', fontSize: 12.5 }}>
          No tags yet. Use <code>#tag</code> or YAML <code>tags:</code> in any note.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {tags.map((item) => (
            <button
              key={item.tag}
              className="tree-row"
              style={{ margin: 0, justifyContent: 'space-between' }}
              onClick={() => onSelectTag(item.tag)}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Hash size={13} color="var(--accent-sage)" />
                <span>{item.tag}</span>
              </span>
              <span
                style={{
                  fontSize: 11,
                  color: 'var(--text-muted)',
                  background: 'var(--bg-surface)',
                  padding: '1px 6px',
                  borderRadius: 999,
                }}
              >
                {item.count}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
