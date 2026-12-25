import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CopyPlus,
  Download,
  FolderOpen,
  Link2,
  RefreshCw,
  X,
} from 'lucide-react';
import type { PendingSyncJoin, UserProfile, VaultSnapshot } from '../../../shared/types';

interface JoinSyncModalProps {
  initialLink?: string | null;
  initialPendingJoin?: PendingSyncJoin | null;
  userProfile: UserProfile | null;
  onSaveProfile: (input: { displayName: string; handle: string; avatarColor: string }) => Promise<void>;
  onCheckForUpdates: () => void;
  onClose: () => void;
  onConnected: (snapshot: VaultSnapshot) => Promise<void>;
  onShowToast: (msg: string) => void;
  /** True while the Vault Master is deciding whether to let us in. */
  waitingForApproval?: boolean;
}

export const JoinSyncModal: React.FC<JoinSyncModalProps> = ({
  initialLink,
  initialPendingJoin,
  userProfile,
  onSaveProfile,
  onCheckForUpdates,
  onClose,
  onConnected,
  onShowToast,
  waitingForApproval = false,
}) => {
  const [linkInput, setLinkInput] = useState(initialLink ?? '');
  const [pending, setPending] = useState<PendingSyncJoin | null>(initialPendingJoin ?? null);
  const [loading, setLoading] = useState(false);
  const [selectedFolder, setSelectedFolder] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [profileName, setProfileName] = useState(userProfile?.displayName ?? '');
  const [profileHandle, setProfileHandle] = useState(userProfile?.handle ?? '');

  useEffect(() => {
    if (initialLink && !initialPendingJoin) {
      void handleInspect(initialLink);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialLink]);

  const handleInspect = async (urlToInspect?: string) => {
    const raw = (urlToInspect ?? linkInput).trim();
    if (!raw) return;
    setLoading(true);
    setError(null);
    try {
      const res = await window.osmium.inspectSyncLink(raw);
      setPending(res);
      if (res.stage === 'ready' && res.snapshot) {
        await onConnected(res.snapshot);
        onShowToast(`Synced with ${res.vaultName}`);
        onClose();
      } else if (res.stage === 'error') {
        setError(res.errorMessage || 'Failed to connect');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to inspect sync link');
    } finally {
      setLoading(false);
    }
  };

  const handlePickDestination = async () => {
    const folder = await window.osmium.pickVaultFolder();
    if (folder) {
      setSelectedFolder(folder);
    }
  };

  const handleFinishIntoFolder = async (
    folderPath: string,
    strategy: 'override' | 'copy',
    customCopyPath?: string
  ) => {
    setLoading(true);
    setError(null);
    try {
      const res = await window.osmium.finalizeSyncJoin({
        folderPath,
        strategy,
        newCopyFolderPath: customCopyPath,
      });
      await onConnected(res.snapshot);
      onShowToast(
        strategy === 'copy'
          ? 'Created separate copy & joined sync session'
          : 'Synced vault & joined session'
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to finalize sync');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveInlineProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileName.trim()) return;
    setLoading(true);
    try {
      await onSaveProfile({
        displayName: profileName.trim(),
        handle: profileHandle.trim() || profileName.trim().toLowerCase().replace(/\s+/g, '.'),
        avatarColor: '#6B8CAE',
      });
      await handleInspect(pending?.linkUrl || linkInput);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      style={{ alignItems: 'center', paddingTop: 0 }}
      onClick={onClose}
    >
      <div
        className="modal-card"
        style={{ width: 540, padding: 22, display: 'flex', flexDirection: 'column', gap: 16 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Link2 size={17} color="var(--accent-teal)" />
            <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-primary)' }}>
              Join Shared Vault Sync Session
            </span>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        {/* Manual / Initial link entry */}
        {(!pending || pending.stage === 'error') && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Paste the <code style={{ color: 'var(--accent-teal)' }}>osmium://sync?...</code> invite link shared by the Vault Master.
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="low-input"
                style={{ flex: 1 }}
                value={linkInput}
                onChange={(e) => setLinkInput(e.target.value)}
                placeholder="osmium://sync?..."
                autoFocus
              />
              <button
                className="low-btn primary"
                disabled={loading || !linkInput.trim()}
                onClick={() => void handleInspect()}
              >
                {loading ? (waitingForApproval ? 'Waiting…' : 'Connecting...') : 'Connect'}
              </button>
            </div>
            {loading && waitingForApproval && (
              <div className="join-waiting" style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 8 }}>
                Waiting for the Vault Master to let you in. Your key fingerprint is shown in your profile, if they ask
                to check it.
              </div>
            )}
          </div>
        )}

        {/* Stage 1: Profile Required */}
        {pending?.stage === 'needs-profile' && (
          <form onSubmit={handleSaveInlineProfile} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Set up your collaborator profile before joining <strong>{pending.vaultName}</strong> so others can identify your edits and locks.
            </div>
            <input
              className="low-input"
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              placeholder="Your Display Name (e.g. Liam Cain)"
              required
              autoFocus
            />
            <input
              className="low-input"
              value={profileHandle}
              onChange={(e) => setProfileHandle(e.target.value)}
              placeholder="Handle or Email (optional)"
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="low-btn primary" disabled={loading}>
                {loading ? 'Connecting...' : 'Save Profile & Join'}
              </button>
            </div>
          </form>
        )}

        {/* Stage 2: Minimum Version Gate Failed */}
        {pending?.stage === 'upgrade-required' && (
          <div
            style={{
              padding: 14,
              borderRadius: 'var(--radius-md)',
              background: 'color-mix(in srgb, var(--accent-rose) 12%, var(--bg-primary))',
              border: '1px solid color-mix(in srgb, var(--accent-rose) 40%, transparent)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 7 }}>
              <Download size={16} color="var(--accent-rose)" /> Minimum Osmium Version Required (v{pending.requiredMinVersion})
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              {pending.errorMessage}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="low-btn primary" onClick={onCheckForUpdates}>
                Check for Updates Now
              </button>
            </div>
          </div>
        )}

        {/* Stage 3: Pick Local Destination Folder */}
        {pending?.stage === 'needs-folder' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Connected to <strong>{pending.vaultName}</strong> (Master: <strong>{pending.ownerName}</strong>). Choose a local folder on this machine to store your synced vault copy:
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="low-input"
                style={{ flex: 1 }}
                value={selectedFolder}
                onChange={(e) => setSelectedFolder(e.target.value)}
                placeholder="Choose an empty folder or an existing copy..."
              />
              <button className="low-btn" onClick={() => void handlePickDestination()}>
                <FolderOpen size={14} /> Browse
              </button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                className="low-btn primary"
                disabled={loading || !selectedFolder.trim()}
                onClick={() => void handleFinishIntoFolder(selectedFolder.trim(), 'override')}
              >
                {loading ? 'Syncing Files...' : 'Sync Into Folder'}
              </button>
            </div>
          </div>
        )}

        {/* Stage 4: Diverged Local Copy — Override vs Separate Copy */}
        {pending?.stage === 'diverged' && pending.existingVaultPath && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                padding: 12,
                borderRadius: 'var(--radius-md)',
                background: 'color-mix(in srgb, var(--accent-amber) 12%, var(--bg-primary))',
                border: '1px solid color-mix(in srgb, var(--accent-amber) 40%, transparent)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <AlertTriangle size={15} color="var(--accent-amber)" /> Local Copy Has Unsynced Changes
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                Your local copy at <code style={{ fontSize: 11 }}>{pending.existingVaultPath}</code> differs from {pending.ownerName}&rsquo;s live vault in{' '}
                <strong>{pending.divergedFiles?.length ?? 0}</strong> file(s). Choose how to proceed:
              </div>
            </div>

            <div
              style={{
                maxHeight: 130,
                overflowY: 'auto',
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                padding: 8,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              {(pending.divergedFiles ?? []).slice(0, 30).map((f) => (
                <div
                  key={f.path}
                  style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}
                >
                  <span style={{ color: 'var(--text-primary)' }}>{f.path}</span>
                  <span style={{ color: 'var(--accent-amber)', fontSize: 11 }}>{f.status}</span>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                className="low-btn primary"
                disabled={loading}
                style={{ justifyContent: 'flex-start', padding: '10px 12px' }}
                onClick={() =>
                  void handleFinishIntoFolder(pending.existingVaultPath!, 'override')
                }
              >
                <RefreshCw size={14} />
                <div style={{ textAlign: 'left' }}>
                  <div style={{ fontWeight: 600 }}>Override Local Vault with Master&rsquo;s Version</div>
                  <div style={{ fontSize: 11, opacity: 0.85 }}>
                    Backs up local edits into .osmium/sync-backup and aligns with the live session.
                  </div>
                </div>
              </button>

              <button
                className="low-btn"
                disabled={loading}
                style={{ justifyContent: 'flex-start', padding: '10px 12px' }}
                onClick={async () => {
                  const picked = await window.osmium.pickVaultFolder();
                  if (!picked) return;
                  await handleFinishIntoFolder(pending.existingVaultPath!, 'copy', picked);
                }}
              >
                <CopyPlus size={14} color="var(--accent-teal)" />
                <div style={{ textAlign: 'left' }}>
                  <div style={{ fontWeight: 600 }}>Keep Local Version &amp; Make Separate Session Copy</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    Preserves your modified vault intact and syncs this session into a separate folder.
                  </div>
                </div>
              </button>
            </div>
          </div>
        )}

        {error && <div style={{ fontSize: 12, color: 'var(--accent-rose)' }}>{error}</div>}
      </div>
    </div>
  );
};
