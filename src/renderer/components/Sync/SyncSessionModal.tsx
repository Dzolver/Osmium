import React, { useEffect, useState } from 'react';
import { Check, ClipboardCheck, Copy, FileText, FolderOpen, Lock, RefreshCw, SlidersHorizontal, Unlock, Users, X } from 'lucide-react';
import type { SyncLogSnapshot, SyncPreferences, SyncSessionState, UserProfile } from '../../../shared/types';
import { PendingChangesPanel } from './PendingChangesPanel';

type Tab = 'overview' | 'controls' | 'locks' | 'logs' | 'review';

const Avatar: React.FC<{ profile: Pick<UserProfile, 'avatarColor' | 'initials'> }> = ({ profile }) => (
  <span className="live-avatar" style={{ background: profile.avatarColor }} aria-hidden="true">
    {profile.initials}
  </span>
);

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
  initialTab?: Tab;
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
  const [activeTab, setActiveTab] = useState<Tab>(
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
    onShowToast('Invite link copied');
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
      onShowToast('Saved');
    } finally {
      setBusy(false);
    }
  };

  const peopleHere = syncState.peers.length;
  const vault = syncState.vaultName || 'this vault';
  const status = isHosting
    ? { live: true, text: `Live, ${peopleHere} ${peopleHere === 1 ? 'person' : 'people'} here` }
    : isConnected
      ? { live: true, text: `You are in ${syncState.vaultOwnerName || 'the owner'}’s session` }
      : { live: false, text: 'Not live' };

  const tabs: Array<{ id: Tab; name: string; icon: React.ReactNode; count?: number }> = [
    { id: 'overview', name: 'Session', icon: <Users size={15} /> },
    ...(syncState.isMasterOfVault ? [{ id: 'review' as const, name: 'Changes to review', icon: <ClipboardCheck size={15} />, count: pendingChanges.length }] : []),
    { id: 'locks', name: 'Locked text', icon: <Lock size={15} />, count: allLocks.length },
    { id: 'controls', name: 'What is shared', icon: <SlidersHorizontal size={15} /> },
    { id: 'logs', name: 'Session log', icon: <FileText size={15} /> },
  ];

  const start = () => {
    if (!userProfile) return onOpenProfileModal();
    setBusy(true);
    void onStartSession(false).finally(() => setBusy(false));
  };
  const claim = () => {
    if (!userProfile) return onOpenProfileModal();
    setBusy(true);
    void onClaimOwnership().finally(() => setBusy(false));
  };
  const starting = syncState.tunnelStatus === 'starting' || syncState.tunnelStatus === 'downloading-binary';

  return (
    <div className="modal-backdrop live-backdrop" onClick={onClose}>
      <div className="modal-card live" role="dialog" aria-label="Live session" onClick={(e) => e.stopPropagation()}>
        <nav className="live-nav" aria-label="Live session">
          {tabs.map((t) => (
            <button key={t.id} className={activeTab === t.id ? 'active' : ''} aria-current={activeTab === t.id || undefined} onClick={() => setActiveTab(t.id)}>
              {t.icon}
              <span>{t.name}</span>
              {t.count ? <b>{t.count}</b> : null}
            </button>
          ))}
          <div className="live-me">
            {userProfile ? (
              <button title="Edit your profile" onClick={onOpenProfileModal}>
                <Avatar profile={userProfile} />
                <span>{userProfile.displayName}</span>
              </button>
            ) : (
              <button onClick={onOpenProfileModal}>
                <Users size={15} />
                <span>Set up your profile</span>
              </button>
            )}
          </div>
        </nav>

        <div className="live-main">
          <header>
            <div>
              <h2>{vault}</h2>
              <p className={status.live ? 'on' : ''}>
                <i aria-hidden="true" /> {status.text}
              </p>
            </div>
            <button className="icon-btn" aria-label="Close" title="Close" onClick={onClose}>
              <X size={16} />
            </button>
          </header>

          {activeTab === 'overview' && (
            <>
              {syncState.needsOwnershipClaim && (
                <section className="live-hero">
                  <h3>Is this vault yours?</h3>
                  <p>It was made before live sessions existed. Say it’s yours, and you can start sessions and decide who joins.</p>
                  <button className="low-btn primary" disabled={busy} onClick={claim}>
                    This is my vault
                  </button>
                </section>
              )}

              {!syncState.isMasterOfVault && !syncState.needsOwnershipClaim && !isConnected && (
                <section className="live-hero">
                  <h3>This is your copy of {syncState.vaultOwnerName || 'someone'}’s vault</h3>
                  <p>Only {syncState.vaultOwnerName || 'the owner'} can start a session for it. Join with their link, or turn this copy into a vault of your own.</p>
                  <div className="live-row">
                    <button className="low-btn primary" onClick={onOpenJoinModal}>
                      Join with a link
                    </button>
                    <button className="low-btn" onClick={() => void onForkAsOwner()}>
                      Make it my own vault
                    </button>
                  </div>
                </section>
              )}

              {syncState.isMasterOfVault && !isHosting && (
                <section className="live-hero">
                  <h3>Write in this vault together</h3>
                  <p>
                    Start a session and send the invite link. Edits to notes appear for everyone as they are typed. New files, renames and
                    deletions wait for your approval, and the session ends when you stop it.
                  </p>
                  <button className="low-btn primary" disabled={busy} onClick={start}>
                    Start live session
                  </button>
                </section>
              )}

              {isConnected && (
                <section className="live-hero">
                  <h3>{syncState.myAccess === 'view' ? 'You can read and follow along' : 'You can edit'}</h3>
                  <p>
                    {syncState.myAccess === 'view'
                      ? `${syncState.vaultOwnerName || 'The owner'} let you in to view only.`
                      : 'What you type appears for everyone as you type it.'}
                  </p>
                  <button className="low-btn" onClick={() => void onDisconnect()}>
                    Leave the session
                  </button>
                </section>
              )}

              {isHosting &&
                (syncState.joinRequests ?? []).map((req) => (
                  <section key={req.requestId} className="live-ask sync-join-request">
                    <h3>
                      {req.profile.displayName}
                      {req.profile.handle ? ` (${req.profile.handle})` : ''} wants to join
                    </h3>
                    <p>
                      Their key is <code>{req.fingerprint}</code>. To be sure it’s them, ask them to read out the key shown in their profile. They
                      use Nebulore {req.appVersion}.
                    </p>
                    <div className="live-row">
                      <button className="low-btn primary" disabled={busy} onClick={() => void act(() => window.osmium.approveSyncJoin(req.requestId, 'edit'))}>
                        Let in, can edit
                      </button>
                      <button className="low-btn" disabled={busy} onClick={() => void act(() => window.osmium.approveSyncJoin(req.requestId, 'view'))}>
                        Let in, view only
                      </button>
                      <button className="low-btn" disabled={busy} onClick={() => void act(() => window.osmium.denySyncJoin(req.requestId))}>
                        Deny
                      </button>
                    </div>
                  </section>
                ))}

              {isHosting && (
                <section>
                  <h3>Invite people</h3>
                  {syncState.lanShareUrl && (
                    <div className="live-link">
                      <label htmlFor="live-lan">On your network or VPN</label>
                      <div className="live-row">
                        <input id="live-lan" className="low-input" readOnly value={syncState.lanShareUrl} onFocus={(e) => e.target.select()} />
                        <button className="low-btn" onClick={() => void copyLink(syncState.lanShareUrl, 'lan')}>
                          {copiedType === 'lan' ? <Check size={14} /> : <Copy size={14} />} Copy
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="live-link">
                    <label htmlFor="live-tunnel">From anywhere</label>
                    {syncState.tunnelShareUrl ? (
                      <div className="live-row">
                        <input id="live-tunnel" className="low-input" readOnly value={syncState.tunnelShareUrl} onFocus={(e) => e.target.select()} />
                        <button className="low-btn primary" onClick={() => void copyLink(syncState.tunnelShareUrl, 'tunnel')}>
                          {copiedType === 'tunnel' ? <Check size={14} /> : <Copy size={14} />} Copy
                        </button>
                        <button className="low-btn" title="Close the internet link. People on your network stay." onClick={() => void onDisableTunnel()}>
                          Turn off
                        </button>
                      </div>
                    ) : (
                      <div className="live-row">
                        <button className="low-btn" disabled={starting} onClick={() => void onEnableTunnel()}>
                          {syncState.tunnelStatus === 'downloading-binary' ? 'Getting the tunnel ready…' : syncState.tunnelStatus === 'starting' ? 'Starting…' : 'Make an internet link'}
                        </button>
                        <span className="live-hint">Goes through a Cloudflare tunnel, encrypted end to end.</span>
                      </div>
                    )}
                    {syncState.tunnelError && <p className="live-error">{syncState.tunnelError}</p>}
                  </div>
                  <div className="live-options">
                    <label>
                      <input
                        type="checkbox"
                        checked={syncState.requireApproval !== false}
                        onChange={(e) => void act(() => window.osmium.setSyncRequireApproval(e.target.checked))}
                      />
                      Ask me before someone joins
                    </label>
                    <label>
                      Links work
                      <select
                        className="low-input"
                        value={inviteChoice}
                        onChange={(e) => {
                          const minutes = Number(e.target.value);
                          setInviteChoice(minutes);
                          void act(() => window.osmium.rotateSyncInvite(minutes), 'New invite link made');
                        }}
                      >
                        <option value={0}>until you stop</option>
                        <option value={60}>for 1 hour</option>
                        <option value={1440}>for 24 hours</option>
                        <option value={10080}>for 7 days</option>
                      </select>
                    </label>
                    <button
                      className="low-btn"
                      disabled={busy}
                      title="Make a new link. People already here stay; the old link stops working."
                      onClick={() => void act(() => window.osmium.rotateSyncInvite(inviteChoice), 'New invite link made')}
                    >
                      <RefreshCw size={13} /> New link
                    </button>
                  </div>
                  {syncState.inviteExpiresAt ? <p className="live-hint">This link stops working on {new Date(syncState.inviteExpiresAt).toLocaleString()}.</p> : null}
                </section>
              )}

              {peopleHere > 0 && (
                <section>
                  <h3>People here</h3>
                  {syncState.peers.map((peer) => (
                    <div className="live-person" key={peer.peerId ?? peer.profile.id}>
                      <Avatar profile={peer.profile} />
                      <div>
                        <b>
                          {peer.profile.displayName}
                          {peer.profile.id === userProfile?.id ? ' (you)' : ''}
                        </b>
                        <small>{peer.activeNotePath ? `In ${peer.activeNotePath.replace(/\.md$/i, '')}` : peer.profile.handle}</small>
                      </div>
                      {isHosting && peer.peerId ? (
                        <>
                          <select
                            className="low-input"
                            aria-label={`What ${peer.profile.displayName} can do`}
                            title={peer.fingerprint ? `Key ${peer.fingerprint}` : undefined}
                            value={peer.role === 'viewer' ? 'view' : 'edit'}
                            onChange={(e) => void act(() => window.osmium.setSyncPeerAccess(peer.peerId!, e.target.value === 'view' ? 'view' : 'edit'))}
                          >
                            <option value="edit">Can edit</option>
                            <option value="view">View only</option>
                          </select>
                          <button
                            className="low-btn"
                            title="Remove them from this session. They can ask to join again."
                            onClick={() => void act(() => window.osmium.kickSyncPeer(peer.peerId!, false), `${peer.profile.displayName} removed`)}
                          >
                            Remove
                          </button>
                          <button
                            className="low-btn danger"
                            title="Remove them and keep them out until the session ends."
                            onClick={() => void act(() => window.osmium.kickSyncPeer(peer.peerId!, true), `${peer.profile.displayName} removed and blocked`)}
                          >
                            Block
                          </button>
                        </>
                      ) : (
                        <span className="live-hint">{peer.role === 'owner' ? 'Owner' : peer.role === 'viewer' ? 'View only' : 'Can edit'}</span>
                      )}
                    </div>
                  ))}
                </section>
              )}

              <footer>
                {isHosting ? (
                  <button
                    className="low-btn danger"
                    disabled={busy}
                    onClick={() => {
                      setBusy(true);
                      void onStopSession().finally(() => setBusy(false));
                    }}
                  >
                    End the session
                  </button>
                ) : (
                  !isConnected &&
                  (syncState.isMasterOfVault || syncState.needsOwnershipClaim) && (
                    <button className="low-btn" onClick={onOpenJoinModal}>
                      Join someone else’s session
                    </button>
                  )
                )}
                <span className="live-hint">Encrypted end to end. Everyone needs Nebulore {syncState.minAppVersion} or newer.</span>
              </footer>
            </>
          )}

          {activeTab === 'review' && <PendingChangesPanel changes={pendingChanges} live={isHosting} onShowToast={onShowToast} />}

          {activeTab === 'locks' && (
            <>
              <p>Select text in a note, right-click it and choose Lock Selection. Nobody else can change those words while the session runs.</p>
              {allLocks.length === 0 && <p className="live-hint">No text is locked right now.</p>}
              {allLocks.map((lock) => (
                <div className="live-person" key={lock.lockId}>
                  <div>
                    <b>“{lock.snippetPreview}”</b>
                    <small>
                      {lock.notePath.replace(/\.md$/i, '')}, locked by {lock.ownerName}
                    </small>
                  </div>
                  {(syncState.isMasterOfVault || lock.ownerProfileId === userProfile?.id) && (
                    <button className="low-btn" onClick={() => void onUnlockSelection(lock.notePath, lock.lockId)}>
                      <Unlock size={13} /> Unlock
                    </button>
                  )}
                </div>
              ))}
            </>
          )}

          {activeTab === 'controls' && (
            <>
              <p>
                {syncState.isMasterOfVault
                  ? 'Choose what people in your sessions receive.'
                  : `Only ${syncState.vaultOwnerName || 'the owner'} can change what is shared.`}
              </p>
              <label className="setting-line">
                <input type="checkbox" checked={syncAttachments} disabled={!syncState.isMasterOfVault} onChange={(e) => setSyncAttachments(e.target.checked)} />
                <span>
                  Images, audio and PDFs
                  <small>
                    Up to{' '}
                    <input
                      type="number"
                      min={1}
                      max={250}
                      className="low-input"
                      aria-label="Largest file in MB"
                      value={maxAttachmentMb}
                      disabled={!syncState.isMasterOfVault || !syncAttachments}
                      onChange={(e) => setMaxAttachmentMb(Number(e.target.value))}
                    />{' '}
                    MB each
                  </small>
                </span>
              </label>
              <label className="setting-line">
                <input type="checkbox" checked={syncPreferences} disabled={!syncState.isMasterOfVault} onChange={(e) => setSyncPreferences(e.target.checked)} />
                <span>
                  Your theme and graph settings
                  <small>Others see the vault the way you do while they are in the session.</small>
                </span>
              </label>
              <div className="live-link">
                <label htmlFor="live-exclude">Never share these</label>
                <input
                  id="live-exclude"
                  className="low-input"
                  value={excludeInput}
                  disabled={!syncState.isMasterOfVault}
                  onChange={(e) => setExcludeInput(e.target.value)}
                  placeholder="Private/**, Drafts/*.tmp"
                />
                <span className="live-hint">Folders and files, separated by commas. ** means everything inside.</span>
              </div>
              {syncState.isMasterOfVault && (
                <footer>
                  <button className="low-btn primary" disabled={busy} onClick={() => void handleSavePrefs()}>
                    Save
                  </button>
                </footer>
              )}
            </>
          )}

          {activeTab === 'logs' && (
            <>
              <p>Everything that happened in the last session: who came and went, and which files changed.</p>
              <div className="live-row">
                <button
                  className="low-btn"
                  onClick={async () => {
                    await navigator.clipboard.writeText(logSnapshot?.text || '');
                    setCopiedType('log');
                    onShowToast('Session log copied');
                    setTimeout(() => setCopiedType(null), 2000);
                  }}
                >
                  {copiedType === 'log' ? <Check size={13} /> : <Copy size={13} />} Copy
                </button>
                <button className="low-btn" title={logSnapshot?.logPath || undefined} onClick={() => void window.osmium.openSyncLogsFolder()}>
                  <FolderOpen size={13} /> Open the folder
                </button>
                <button className="low-btn" onClick={loadAuditLog}>
                  <RefreshCw size={13} /> Refresh
                </button>
              </div>
              <pre>{logSnapshot?.text || 'No session yet.'}</pre>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
