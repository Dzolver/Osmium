import React from 'react';
import { FolderSearch } from 'lucide-react';
import type { VaultEntry } from '../../../shared/types';
import { classifyAttachment } from '../../../shared/constants';
import { foreignSheet } from '../../../shared/sheet/model';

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
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-subtle)',
            boxShadow: 'var(--shadow-float)',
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
            borderRadius: 'var(--radius-md)',
          }}
        />
      )}

      {category === 'other' && (
        <div style={{ color: 'var(--text-secondary)', fontSize: 14, maxWidth: 460, lineHeight: 1.5, textAlign: 'center' }}>
          {foreignSheet(entry.path) ?? (
            <>
              Preview unavailable for <code>{entry.extension || 'binary'}</code> files.
            </>
          )}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{entry.path}</span>
        <button className="low-btn" onClick={() => onReveal(entry.path)}>
          <FolderSearch size={14} /> Reveal in Folder
        </button>
      </div>
    </div>
  );
};
