import React, { useState } from 'react';
import type { VaultEntry } from '../../../shared/types';

interface RenameModalProps {
  entry: VaultEntry;
  onClose: () => void;
  onConfirm: (newPath: string, updateLinks: boolean) => void;
}

export const RenameModal: React.FC<RenameModalProps> = ({ entry, onClose, onConfirm }) => {
  const [newPath, setNewPath] = useState(entry.path);
  const [updateLinks, setUpdateLinks] = useState(true);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPath.trim();
    if (!trimmed) return;
    onConfirm(trimmed, updateLinks);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 440 }} onClick={(e) => e.stopPropagation()}>
        <form onSubmit={handleSubmit} style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ fontWeight: 600, fontSize: 15 }}>Rename / Move</div>
          <input
            className="low-input"
            autoFocus
            value={newPath}
            onChange={(e) => setNewPath(e.target.value)}
            style={{ width: '100%' }}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={updateLinks}
              onChange={(e) => setUpdateLinks(e.target.checked)}
            />
            Automatically update <code>[[wikilinks]]</code> and canvas references across vault
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="low-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="low-btn primary">
              Apply Rename
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
