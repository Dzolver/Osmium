import React from 'react';
import { FolderOpen, FolderPlus, Sparkles } from 'lucide-react';
import type { AppConfig } from '../../../shared/types';

interface VaultPickerModalProps {
  appConfig: AppConfig;
  canClose: boolean;
  onClose: () => void;
  onOpenExisting: () => void;
  onCreateVault: (withSample: boolean) => void;
  onJoinSync: () => void;
  onOpenRecent: (path: string) => void;
}

export const VaultPickerModal: React.FC<VaultPickerModalProps> = ({
  appConfig,
  canClose,
  onClose,
  onOpenExisting,
  onCreateVault,
  onJoinSync,
  onOpenRecent,
}) => {
  return (
    <div
      className="modal-backdrop"
      style={{ alignItems: 'center', paddingTop: 0 }}
      onClick={() => {
        if (canClose) onClose();
      }}
    >
      <div
        className="modal-card"
        style={{ width: 520, padding: 24, display: 'flex', flexDirection: 'column', gap: 18 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div>
          <div style={{ fontSize: 20, fontWeight: 600, color: 'var(--text-primary)' }}>Osmium</div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
            Local-first Markdown knowledge &amp; world-building workspace. Your notes stay as plain files on your disk.
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button
            className="low-btn primary"
            style={{ justifyContent: 'flex-start', padding: '10px 14px' }}
            onClick={onOpenExisting}
          >
            <FolderOpen size={16} color="var(--accent-teal)" />
            <span>Open Local Folder as Vault...</span>
          </button>

          <button
            className="low-btn"
            style={{ justifyContent: 'flex-start', padding: '10px 14px' }}
            onClick={() => onCreateVault(true)}
          >
            <Sparkles size={16} color="var(--accent-amber)" />
            <span>Create Starter World-Building Vault (Aethelgard Archive)...</span>
          </button>

          <button
            className="low-btn"
            style={{ justifyContent: 'flex-start', padding: '10px 14px' }}
            onClick={() => onCreateVault(false)}
          >
            <FolderPlus size={16} color="var(--accent-blue)" />
            <span>Create Empty Vault...</span>
          </button>

          <button
            className="low-btn"
            style={{ justifyContent: 'flex-start', padding: '10px 14px' }}
            onClick={onJoinSync}
          >
            <Sparkles size={16} color="var(--accent-plum)" />
            <span>Join Shared Sync Session via Link...</span>
          </button>
        </div>

        {appConfig.recentVaults.length > 0 && (
          <div>
            <div
              style={{
                fontSize: 11,
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                color: 'var(--text-muted)',
                marginBottom: 8,
              }}
            >
              Recent Vaults
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 190, overflowY: 'auto' }}>
              {appConfig.recentVaults.map((rv) => (
                <button
                  key={rv.path}
                  className="tree-row"
                  style={{ margin: 0, justifyContent: 'space-between', padding: '7px 10px' }}
                  onClick={() => onOpenRecent(rv.path)}
                >
                  <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{rv.name}</span>
                  <span
                    style={{
                      fontSize: 11.5,
                      color: 'var(--text-muted)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      maxWidth: 280,
                    }}
                  >
                    {rv.path}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {canClose && (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button className="low-btn" onClick={onClose}>
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
