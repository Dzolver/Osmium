import React, { useEffect, useState } from 'react';
import {
  ClipboardCheck,
  Check,
  Copy,
  Crown,
  FileText,
  FolderOpen,
  GitFork,
  Globe,
  Link2,
  Lock,
  Radio,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Unlock,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import type {
  SyncLogSnapshot,
  SyncPreferences,
  SyncSessionState,
  UserProfile,
} from '../../../shared/types';
import { PendingChangesPanel } from './PendingChangesPanel';

interface SyncSessionModalProps {
  syncState: SyncSessionState;
  userProfile: UserProfile | null;
  onClose: () => void;
  onOpenProfileModal: () => void;
  onOpenJoinModal: () => void;
  onClaimOwnership: () => Promise<void>;
  onForkAsOwner: () => Promise<void>;
  onStartSession: (enableTunnel: boolean) => Promise<void>;
  onStopSession: () => Promise<void>;
  onDisconnect: () => Promise<void>;
  onEnableTunnel: () => Promise<void>;
  onDisableTunnel: () => Promise<void>;
  onUpdateSyncPrefs: (prefs: SyncPreferences) => Promise<void>;
  onUnlockSelection: (notePath: string, lockId: string) => Promise<void>;
  onShowToast: (msg: string) => void;
  /** Open straight on a tab (e.g. 'review' from the "changes to review" badge). */
  initialTab?: 'overview' | 'controls' | 'locks' | 'logs' | 'review';
}

export const SyncSessionModal: React.FC<SyncSessionModalProps> = ({
  syncState,
  userProfile,
  onClose,
  onOpenProfileModal,
  onOpenJoinModal,
  onClaimOwnership,
  onForkAsOwner,
  onStartSession,
  onStopSession,
  onDisconnect,
  onEnableTunnel,
  onDisableTunnel,
  onUpdateSyncPrefs,
  onUnlockSelection,
  onShowToast,
  initialTab,
}) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'controls' | 'locks' | 'logs' | 'review'>(
    initialTab ?? 'overview'
  );
  const pendingChanges = syncState.pendingChanges ?? [];
  const [copiedType, setCopiedType] = useState<'lan' | 'tunnel' | 'log' | null>(null);
  const [logSnapshot, setLogSnapshot] = useState<SyncLogSnapshot | null>(null);
  const [excludeInput, setExcludeInput] = useState(
    syncState.syncPrefs.excludePatterns.join(', ')
  );
  const [syncAttachments, setSyncAttachments] = useState(
    syncState.syncPrefs.syncAttachments
  );
  const [syncPreferences, setSyncPreferences] = useState(
    syncState.syncPrefs.syncPreferences
  );
  const [maxAttachmentMb, setMaxAttachmentMb] = useState(
    syncState.syncPrefs.maxAttachmentSizeMb
  );
  const [busy, setBusy] = useState(false);
  const [inviteChoice, setInviteChoice] = useState(0);

  /** Run a session-control call, showing any error as a toast. */
  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await fn();
      if (done) onShowToast(done);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const loadAuditLog = () => {
    void window.osmium
      .getLastSyncLog()
      .then(setLogSnapshot)
      .catch(() => {});
  };

  useEffect(() => {
    if (activeTab === 'logs') {
      loadAuditLog();
    }
  }, [activeTab]);

  const isHosting = syncState.mode === 'hosting';
  const isConnected = syncState.mode === 'connected';
  const allLocks = Object.values(syncState.locksByNote).flat();

  const copyLink = async (url: string | null, kind: 'lan' | 'tunnel') => {
    if (!url) return;
    await navigator.clipboard.writeText(url);
    setCopiedType(kind);
    onShowToast('Sync invite link copied to clipboard');
    setTimeout(() => setCopiedType(null), 2000);
  };

  const handleSavePrefs = async () => {
    setBusy(true);
    try {
      const patterns = excludeInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await onUpdateSyncPrefs({
        excludePatterns: patterns,
        syncAttachments,
        syncPreferences,
        maxAttachmentSizeMb: Math.max(1, Math.min(250, Number(maxAttachmentMb) || 25)),
      });
      onShowToast('Fine-grained sync controls saved');
    } finally {
      setBusy(false);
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
        style={{
          width: 780,
          maxWidth: '94vw',
          maxHeight: '88vh',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'row',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Feature Summary & Controls Column (inspired by Osmium/Obsidian Sync reference) */}
        <div
          style={{
            width: 280,
            padding: 20,
            background: 'var(--bg-primary)',
            borderRight: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <div>
            <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-primary)' }}>
              Sync securely.
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4, lineHeight: 1.5 }}>
              Real-time Master-hosted vault collaboration with zero latency for the owner &amp; encrypted delta sync.
            </div>
          </div>

          <button
            className={`tree-row ${activeTab === 'overview' ? 'active' : ''}`}
            style={{ margin: 0, padding: '9px 10px', alignItems: 'flex-start', gap: 9 }}
            onClick={() => setActiveTab('overview')}
          >
            <Users size={16} color="var(--accent-plum)" style={{ marginTop: 2, flexShrink: 0 }} />
            <div style={{ textAlign: 'left' }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                Collaboration
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                Shared Vaults, invite links, live cursors &amp; Master status.
              </div>
            </div>
          </button>

          <button
            className={`tree-row ${activeTab === 'locks' ? 'active' : ''}`}
            style={{ margin: 0, padding: '9px 10px', alignItems: 'flex-start', gap: 9 }}
            onClick={() => setActiveTab('locks')}
          >
            <Lock size={16} color="var(--accent-amber)" style={{ marginTop: 2, flexShrink: 0 }} />
            <div style={{ textAlign: 'left' }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                Selection Locks ({allLocks.length})
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                Active session locks preventing edits by other users.
              </div>
            </div>
          </button>

          <button
            className={`tree-row ${activeTab === 'controls' ? 'active' : ''}`}
            style={{ margin: 0, padding: '9px 10px', alignItems: 'flex-start', gap: 9 }}
            onClick={() => setActiveTab('controls')}
          >
            <SlidersHorizontal
              size={16}
              color="var(--accent-teal)"
              style={{ marginTop: 2, flexShrink: 0 }}
            />
            <div style={{ textAlign: 'left' }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                Fine-grained control
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                Decide which files &amp; preferences sync in this session.
              </div>
            </div>
          </button>

          {syncState.isMasterOfVault && (
            <button
              className={`tree-row ${activeTab === 'review' ? 'active' : ''}`}
              style={{ margin: 0, padding: '9px 10px', alignItems: 'flex-start', gap: 9 }}
              onClick={() => setActiveTab('review')}
            >
              <ClipboardCheck size={16} color="var(--accent-amber)" style={{ marginTop: 2, flexShrink: 0 }} />
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                  Changes to review ({pendingChanges.length})
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                  New files, images, renames &amp; deletes wait for your approval.
                </div>
              </div>
            </button>
          )}

          <button
            className={`tree-row ${activeTab === 'logs' ? 'active' : ''}`}
            style={{ margin: 0, padding: '9px 10px', alignItems: 'flex-start', gap: 9 }}
            onClick={() => setActiveTab('logs')}
          >
            <FileText
              size={16}
              color="var(--accent-blue)"
              style={{ marginTop: 2, flexShrink: 0 }}
            />
            <div style={{ textAlign: 'left' }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                Session Audit Log
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                Inspect &amp; copy every edit, connect, and sync event.
              </div>
            </div>
          </button>

          <div
            style={{
              marginTop: 'auto',
              paddingTop: 12,
              borderTop: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Your Profile</span>
              <button
                className="icon-btn"
                style={{ fontSize: 11, padding: '2px 6px' }}
                onClick={onOpenProfileModal}
              >
                {userProfile ? 'Edit' : 'Set up'}
              </button>
            </div>
            {userProfile ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: '50%',
                    background: userProfile.avatarColor,
                    color: '#fff',
                    fontSize: 11,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {userProfile.initials}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)' }}>
                    {userProfile.displayName}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{userProfile.handle}</div>
                </div>
              </div>
            ) : (
              <button className="low-btn primary" onClick={onOpenProfileModal}>
                Create Collaborator Profile
              </button>
            )}
            <button className="low-btn" onClick={onOpenJoinModal}>
              <Link2 size={13} /> Join Another Session...
            </button>
          </div>
        </div>

        {/* Right Shared Vaults Panel */}
        <div
          style={{
            flex: 1,
            padding: 20,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
            background: 'var(--bg-elevated)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-primary)' }}>
                Shared vaults — {syncState.vaultName || 'No Vault'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                Minimum compatible Osmium version: v{syncState.minAppVersion} • E2EE AES-256-GCM
              </div>
            </div>
            <button className="icon-btn" onClick={onClose}>
              <X size={16} />
            </button>
          </div>

          {activeTab === 'overview' && (
            <>
              {/* Master Ownership Check / Actions */}
              {syncState.needsOwnershipClaim && (
                <div
                  style={{
                    padding: 12,
                    borderRadius: 'var(--radius-md)',
                    background: 'color-mix(in srgb, var(--accent-amber) 12%, var(--bg-primary))',
                    border: '1px solid color-mix(in srgb, var(--accent-amber) 38%, transparent)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Crown size={14} color="var(--accent-amber)" /> Unclaimed Legacy Vault
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    This vault was created before Syncing was enabled. Claim Master Ownership to host sync sessions for this vault.
                  </div>
                  <div>
                    <button
                      className="low-btn primary"
                      disabled={busy}
                      onClick={() => {
                        if (!userProfile) {
                          onOpenProfileModal();
                          return;
                        }
                        setBusy(true);
                        void onClaimOwnership().finally(() => setBusy(false));
                      }}
                    >
                      <Crown size={13} /> Claim Vault Ownership
                    </button>
                  </div>
                </div>
              )}

              {!syncState.isMasterOfVault && !syncState.needsOwnershipClaim && !isConnected && (
                <div
                  style={{
                    padding: 12,
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-primary)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Shield size={14} color="var(--accent-blue)" /> Synced Collaborator Copy
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    This vault is owned by <strong>{syncState.vaultOwnerName || 'Vault Master'}</strong>. Only the Vault Master can initiate Start Sync Session (SSS). You can join their live link or fork this copy into a brand new vault of your own.
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="low-btn" onClick={onOpenJoinModal}>
                      <Link2 size={13} /> Reconnect via Invite Link
                    </button>
                    <button className="low-btn" onClick={() => void onForkAsOwner()}>
                      <GitFork size={13} /> Fork as My Vault...
                    </button>
                  </div>
                </div>
              )}

              {/* Host Controls */}
              {syncState.isMasterOfVault && (
                <div
                  style={{
                    padding: 14,
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-primary)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Radio size={14} color={isHosting ? 'var(--accent-sage)' : 'var(--text-muted)'} />
                        {isHosting ? 'Sync Session Live (Hosting)' : 'Master Host Ready (Zero Local Latency)'}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                        {isHosting
                          ? `Listening locally on port ${syncState.port}. Your edits save with 0 ms delay and broadcast live.`
                          : 'Click Start Sync Session (SSS) to open your vault to collaborators via shareable link.'}
                      </div>
                    </div>

                    {isHosting ? (
                      <button
                        className="low-btn"
                        style={{ borderColor: 'var(--accent-rose)', color: 'var(--accent-rose)' }}
                        disabled={busy}
                        onClick={() => {
                          setBusy(true);
                          void onStopSession().finally(() => setBusy(false));
                        }}
                      >
                        Stop Sync Session
                      </button>
                    ) : (
                      <button
                        className="low-btn primary"
                        disabled={busy}
                        onClick={() => {
                          if (!userProfile) {
                            onOpenProfileModal();
                            return;
                          }
                          setBusy(true);
                          void onStartSession(false).finally(() => setBusy(false));
                        }}
                      >
                        <Radio size={14} /> Start Sync Session (SSS)
                      </button>
                    )}
                  </div>

                  {isHosting && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 10, borderTop: '1px solid var(--border-subtle)' }}>
                      {/* People asking to join (0.12) */}
                      {(syncState.joinRequests ?? []).map((req) => (
                        <div
                          key={req.requestId}
                          className="sync-join-request"
                          style={{
                            padding: 10,
                            borderRadius: 'var(--radius-md)',
                            border: '1px solid color-mix(in srgb, var(--accent-amber) 45%, transparent)',
                            background: 'color-mix(in srgb, var(--accent-amber) 10%, var(--bg-surface))',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 8,
                          }}
                        >
                          <div style={{ fontSize: 13, color: 'var(--text-primary)' }}>
                            <strong>{req.profile.displayName}</strong>
                            {req.profile.handle ? ` (${req.profile.handle})` : ''} wants to join.
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            Key fingerprint <span style={{ fontFamily: 'monospace' }}>{req.fingerprint}</span> · Osmium {req.appVersion}. If you expected them, the fingerprint they see in their profile should match.
                          </div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button className="low-btn primary" disabled={busy} onClick={() => void act(() => window.osmium.approveSyncJoin(req.requestId, 'edit'))}>
                              <Check size={13} /> Let in, can edit
                            </button>
                            <button className="low-btn" disabled={busy} onClick={() => void act(() => window.osmium.approveSyncJoin(req.requestId, 'view'))}>
                              Let in, view only
                            </button>
                            <button className="low-btn" disabled={busy} onClick={() => void act(() => window.osmium.denySyncJoin(req.requestId))}>
                              <X size={13} /> Deny
                            </button>
                          </div>
                        </div>
                      ))}

                      {/* Who may join, and for how long the link works (0.12) */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12, color: 'var(--text-secondary)' }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={syncState.requireApproval !== false}
                            onChange={(e) => void act(() => window.osmium.setSyncRequireApproval(e.target.checked))}
                          />
                          Ask me before someone joins
                        </label>
                        <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          Link works
                          <select
                            className="low-input"
                            style={{ fontSize: 12, padding: '2px 6px' }}
                            value={inviteChoice}
                            onChange={(e) => {
                              const minutes = Number(e.target.value);
                              setInviteChoice(minutes);
                              void act(() => window.osmium.rotateSyncInvite(minutes), 'New invite link created');
                            }}
                          >
                            <option value={0}>until you stop</option>
                            <option value={60}>for 1 hour</option>
                            <option value={1440}>for 24 hours</option>
                            <option value={10080}>for 7 days</option>
                          </select>
                          <button
                            className="low-btn"
                            style={{ fontSize: 11, padding: '3px 8px' }}
                            disabled={busy}
                            title="Make a new link. People already here stay; the old link stops working."
                            onClick={() => void act(() => window.osmium.rotateSyncInvite(inviteChoice), 'New invite link created')}
                          >
                            <RefreshCw size={12} /> New link
                          </button>
                        </span>
                      </div>
                      {syncState.inviteExpiresAt ? (
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: -4 }}>
                          This link stops working at {new Date(syncState.inviteExpiresAt).toLocaleString()}.
                        </div>
                      ) : null}

                      {/* LAN Invite Link */}
                      {syncState.lanShareUrl && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 5 }}>
                            <Wifi size={12} color="var(--accent-teal)" /> Local Network / VPN Invite Link (LAN / Tailscale)
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <input
                              className="low-input"
                              readOnly
                              value={syncState.lanShareUrl}
                              style={{ flex: 1, fontFamily: 'monospace', fontSize: 11 }}
                              onFocus={(e) => e.target.select()}
                            />
                            <button
                              className="low-btn"
                              onClick={() => void copyLink(syncState.lanShareUrl, 'lan')}
                            >
                              {copiedType === 'lan' ? <Check size={13} color="var(--accent-sage)" /> : <Copy size={13} />}
                              Copy
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Internet Cloudflare Quick Tunnel */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 5 }}>
                            <Globe size={12} color="var(--accent-plum)" /> Internet Quick Tunnel (Cloudflare)
                          </div>
                          {syncState.tunnelStatus === 'active' ? (
                            <button className="low-btn" style={{ fontSize: 11, padding: '3px 8px' }} onClick={() => void onDisableTunnel()}>
                              Disable Tunnel
                            </button>
                          ) : (
                            <button
                              className="low-btn"
                              style={{ fontSize: 11, padding: '3px 8px' }}
                              disabled={syncState.tunnelStatus === 'starting' || syncState.tunnelStatus === 'downloading-binary'}
                              onClick={() => void onEnableTunnel()}
                            >
                              {syncState.tunnelStatus === 'downloading-binary'
                                ? 'Downloading cloudflared...'
                                : syncState.tunnelStatus === 'starting'
                                  ? 'Starting Tunnel...'
                                  : 'Create 1-Click Internet Link'}
                            </button>
                          )}
                        </div>

                        {syncState.tunnelError && (
                          <div style={{ fontSize: 12, color: 'var(--accent-rose)' }}>
                            {syncState.tunnelError}
                          </div>
                        )}

                        {syncState.tunnelShareUrl && (
                          <div style={{ display: 'flex', gap: 6 }}>
                            <input
                              className="low-input"
                              readOnly
                              value={syncState.tunnelShareUrl}
                              style={{ flex: 1, fontFamily: 'monospace', fontSize: 11 }}
                              onFocus={(e) => e.target.select()}
                            />
                            <button
                              className="low-btn primary"
                              onClick={() => void copyLink(syncState.tunnelShareUrl, 'tunnel')}
                            >
                              {copiedType === 'tunnel' ? <Check size={13} /> : <Copy size={13} />}
                              Copy Internet Link
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Collaborator Session Banner */}
              {isConnected && (
                <div
                  style={{
                    padding: 12,
                    borderRadius: 'var(--radius-md)',
                    background: 'color-mix(in srgb, var(--accent-teal) 12%, var(--bg-primary))',
                    border: '1px solid color-mix(in srgb, var(--accent-teal) 38%, transparent)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                      Connected to {syncState.vaultOwnerName}&rsquo;s Sync Session
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      {syncState.myAccess === 'view'
                        ? 'View only: you can read and follow along, but not edit.'
                        : 'Live CRDT collaboration active. Changes sync automatically with Master.'}
                    </div>
                  </div>
                  <button
                    className="low-btn"
                    onClick={() => void onDisconnect()}
                  >
                    Disconnect
                  </button>
                </div>
              )}

              {/* Collaborator Roster Card (inspired by screenshot Shared Vaults list) */}
              <div
                style={{
                  borderRadius: 'var(--radius-lg)',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-surface)',
                  padding: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                  Active Session Members ({syncState.peers.length || (userProfile ? 1 : 0)})
                </div>

                {syncState.peers.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    No live sync session running yet.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {syncState.peers.map((peer) => (
                      <div
                        key={peer.peerId ?? peer.profile.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '6px 4px',
                          borderBottom: '1px solid var(--border-subtle)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span
                            style={{
                              width: 28,
                              height: 28,
                              borderRadius: '50%',
                              background: peer.profile.avatarColor,
                              color: '#fff',
                              fontSize: 11,
                              fontWeight: 700,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            {peer.profile.initials}
                          </span>
                          <div>
                            <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)' }}>
                              {peer.profile.displayName}
                              {peer.profile.id === userProfile?.id ? ' (You)' : ''}
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                              {peer.activeNotePath ? `Viewing ${peer.activeNotePath}` : peer.profile.handle}
                            </div>
                          </div>
                        </div>
                        {isHosting && peer.peerId ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <select
                              className="low-input"
                              style={{ fontSize: 12, padding: '2px 6px' }}
                              value={peer.role === 'viewer' ? 'view' : 'edit'}
                              title={peer.fingerprint ? `Key ${peer.fingerprint}` : undefined}
                              onChange={(e) =>
                                void act(() => window.osmium.setSyncPeerAccess(peer.peerId!, e.target.value === 'view' ? 'view' : 'edit'))
                              }
                            >
                              <option value="edit">Can edit</option>
                              <option value="view">View only</option>
                            </select>
                            <button
                              className="low-btn"
                              style={{ fontSize: 11, padding: '3px 8px' }}
                              title="Remove them from this session. They can ask to join again."
                              onClick={() => void act(() => window.osmium.kickSyncPeer(peer.peerId!, false), `${peer.profile.displayName} removed`)}
                            >
                              Remove
                            </button>
                            <button
                              className="low-btn"
                              style={{ fontSize: 11, padding: '3px 8px', color: 'var(--accent-rose)' }}
                              title="Remove them and keep their profile key out until the session stops."
                              onClick={() => void act(() => window.osmium.kickSyncPeer(peer.peerId!, true), `${peer.profile.displayName} removed and blocked`)}
                            >
                              Block
                            </button>
                          </span>
                        ) : (
                          <span style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 500 }}>
                            {peer.role === 'owner' ? 'Owner' : peer.role === 'viewer' ? 'View only' : 'Can edit'}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === 'locks' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                Select text in any note and right-click → <strong>Lock Selection</strong> to prevent other users from editing those words during this session. Session Master can force-unlock any selection.
              </div>
              {allLocks.length === 0 ? (
                <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                  No active selection locks in this session.
                </div>
              ) : (
                allLocks.map((lock) => {
                  const canUnlock =
                    syncState.isMasterOfVault || lock.ownerProfileId === userProfile?.id;
                  return (
                    <div
                      key={lock.lockId}
                      style={{
                        padding: 10,
                        borderRadius: 'var(--radius-md)',
                        background: 'var(--bg-primary)',
                        border: '1px solid var(--border-subtle)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>
                          {lock.notePath}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                          &ldquo;{lock.snippetPreview}&rdquo;
                        </div>
                        <div style={{ fontSize: 11, color: lock.ownerColor, marginTop: 2 }}>
                          Locked by {lock.ownerName}
                        </div>
                      </div>
                      {canUnlock && (
                        <button
                          className="low-btn"
                          onClick={() => void onUnlockSelection(lock.notePath, lock.lockId)}
                        >
                          <Unlock size={12} /> Unlock
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {activeTab === 'controls' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                Configure which files, attachments, and vault settings synchronize across collaborators.
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={syncAttachments}
                  disabled={!syncState.isMasterOfVault}
                  onChange={(e) => setSyncAttachments(e.target.checked)}
                />
                <span>Sync media attachments (images, audio, PDFs)</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={syncPreferences}
                  disabled={!syncState.isMasterOfVault}
                  onChange={(e) => setSyncPreferences(e.target.checked)}
                />
                <span>Sync graph layout &amp; theme preferences to collaborators</span>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12 }}>
                <span style={{ color: 'var(--text-secondary)' }}>
                  Excluded paths / glob patterns (comma-separated)
                </span>
                <input
                  className="low-input"
                  value={excludeInput}
                  disabled={!syncState.isMasterOfVault}
                  onChange={(e) => setExcludeInput(e.target.value)}
                  placeholder="e.g. Private/**, Drafts/*.tmp"
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12 }}>
                <span style={{ color: 'var(--text-secondary)' }}>
                  Max attachment file size (MB)
                </span>
                <input
                  type="number"
                  min={1}
                  max={250}
                  className="low-input"
                  style={{ width: 120 }}
                  value={maxAttachmentMb}
                  disabled={!syncState.isMasterOfVault}
                  onChange={(e) => setMaxAttachmentMb(Number(e.target.value))}
                />
              </label>

              {syncState.isMasterOfVault ? (
                <div>
                  <button className="low-btn primary" disabled={busy} onClick={() => void handleSavePrefs()}>
                    Save Fine-Grained Controls
                  </button>
                </div>
              ) : (
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Only the Vault Master can modify shared sync controls.
                </div>
              )}
            </div>
          )}

          {activeTab === 'review' && (
            <PendingChangesPanel changes={pendingChanges} live={isHosting} onShowToast={onShowToast} />
          )}

          {activeTab === 'logs' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1, minHeight: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  File: <code style={{ fontSize: 11 }}>{logSnapshot?.logPath || '.osmium/sync-logs/last-session.log'}</code>
                </div>
                <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  <button className="low-btn" style={{ padding: '4px 8px', fontSize: 12 }} onClick={loadAuditLog}>
                    <RefreshCw size={12} /> Refresh
                  </button>
                  <button
                    className="low-btn primary"
                    style={{ padding: '4px 8px', fontSize: 12 }}
                    onClick={async () => {
                      const text = logSnapshot?.text || '';
                      await navigator.clipboard.writeText(text);
                      setCopiedType('log');
                      onShowToast('Copied last sync session log');
                      setTimeout(() => setCopiedType(null), 2000);
                    }}
                  >
                    {copiedType === 'log' ? <Check size={12} /> : <Copy size={12} />} Copy Log
                  </button>
                  <button
                    className="low-btn"
                    style={{ padding: '4px 8px', fontSize: 12 }}
                    onClick={() => void window.osmium.openSyncLogsFolder()}
                  >
                    <FolderOpen size={12} /> Open Folder
                  </button>
                </div>
              </div>

              <pre
                style={{
                  flex: 1,
                  minHeight: 260,
                  maxHeight: 400,
                  overflow: 'auto',
                  margin: 0,
                  padding: 10,
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-primary)',
                  border: '1px solid var(--border-subtle)',
                  fontFamily: 'Consolas, monospace',
                  fontSize: 12,
                  lineHeight: 1.5,
                  color: 'var(--text-primary)',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {logSnapshot?.text || 'No sync session events recorded yet.'}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
