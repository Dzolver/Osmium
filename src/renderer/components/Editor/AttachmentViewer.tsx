import React from 'react';
import { FolderSearch } from 'lucide-react';
import type { VaultEntry } from '../../../shared/types';
import { classifyAttachment } from '../../../shared/constants';

interface AttachmentViewerProps {
  entry: VaultEntry;
  onReveal: (path: string) => void;
}

export const AttachmentViewer: React.FC<AttachmentViewerProps> = ({ entry, onReveal }) => {
  const category = classifyAttachment(entry.extension);
  const url = window.osmium.getAssetUrl(entry.path);

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 28,
        background: 'var(--bg-editor)',
        gap: 16,
        overflow: 'auto',
      }}
    >
      {category === 'image' && (
        <img
          src={url}
          alt={entry.name}
          style={{
            maxWidth: '90%',
            maxHeight: '72vh',
            borderRadius: 8,
            border: '1px solid var(--border-subtle)',
            boxShadow: '0 12px 32px rgba(10, 12, 16, 0.45)',
          }}
        />
      )}

      {category === 'audio' && (
        <audio controls src={url} style={{ width: 400, maxWidth: '90%' }} />
      )}

      {category === 'pdf' && (
        <iframe
          src={url}
          title={entry.name}
          style={{
            width: '100%',
            height: '76vh',
            border: '1px solid var(--border-subtle)',
            borderRadius: 8,
          }}
        />
      )}

      {category === 'other' && (
        <div style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
          Preview unavailable for <code>{entry.extension || 'binary'}</code> files.
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{entry.path}</span>
        <button className="low-btn" onClick={() => onReveal(entry.path)}>
          <FolderSearch size={14} /> Reveal in Folder
        </button>
      </div>
    </div>
  );
};
