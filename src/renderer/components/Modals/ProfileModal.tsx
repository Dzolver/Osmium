import React, { useEffect, useState } from 'react';
import { UserCheck, X } from 'lucide-react';
import { GRAPH_MUTED_SWATCHES } from '../../../shared/constants';
import { computeProfileInitials } from '../../../shared/sync/syncProtocol';
import type { UserProfile } from '../../../shared/types';

interface ProfileModalProps {
  existingProfile: UserProfile | null;
  requiredMessage?: string;
  onSave: (input: { displayName: string; handle: string; avatarColor: string }) => Promise<void>;
  onClose?: () => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  existingProfile,
  requiredMessage,
  onSave,
  onClose,
}) => {
  const [displayName, setDisplayName] = useState(existingProfile?.displayName ?? '');
  const [handle, setHandle] = useState(existingProfile?.handle ?? '');
  const [avatarColor, setAvatarColor] = useState(
    existingProfile?.avatarColor ?? GRAPH_MUTED_SWATCHES[0]
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const initials = computeProfileInitials(displayName || 'User');
  const [fingerprint, setFingerprint] = useState<string | null>(null);

  // Same fingerprint the Vault Master sees when you ask to join (SHA-256 of your public key).
  useEffect(() => {
    const key = existingProfile?.publicKey;
    if (!key || !globalThis.crypto?.subtle) return;
    void globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)).then((buf) => {
      const hex = Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 16)
        .toUpperCase();
      setFingerprint(hex.match(/.{4}/g)!.join('-'));
    });
  }, [existingProfile?.publicKey]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      setError('Display name is required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({
        displayName: displayName.trim(),
        handle: handle.trim() || displayName.trim().toLowerCase().replace(/\s+/g, '.'),
        avatarColor,
      });
      onClose?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      style={{ alignItems: 'center', paddingTop: 0 }}
      onClick={() => onClose?.()}
    >
      <form
        className="modal-card"
        style={{ width: 440, padding: 22, display: 'flex', flexDirection: 'column', gap: 16 }}
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <UserCheck size={18} color="var(--accent-teal)" />
            <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-primary)' }}>
              {existingProfile ? 'Collaborator Profile' : 'Create Your Osmium Profile'}
            </span>
          </div>
          {onClose && (
            <button type="button" className="icon-btn" onClick={onClose}>
              <X size={15} />
            </button>
          )}
        </div>

        <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          {requiredMessage ||
            'Every collaborator needs a local identity profile so edits, live cursors, selection locks, and version history are clearly attributed.'}
        </div>
        {fingerprint && (
          <div className="profile-fingerprint" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Your key fingerprint: <span style={{ fontFamily: 'monospace' }}>{fingerprint}</span>. A Vault Master
            sees this when you ask to join.
          </div>
        )}

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '10px 12px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--bg-primary)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: '50%',
              background: avatarColor,
              color: '#fff',
              fontWeight: 700,
              fontSize: 14,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {initials}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
              {displayName.trim() || 'Your Display Name'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {handle.trim() || 'name@example.com or handle'}
            </div>
          </div>
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12 }}>
          <span style={{ color: 'var(--text-secondary)' }}>Display Name *</span>
          <input
            className="low-input"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="e.g. Erica Xu"
            autoFocus
          />
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12 }}>
          <span style={{ color: 'var(--text-secondary)' }}>Handle or Email (optional)</span>
          <input
            className="low-input"
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder="e.g. erica@worldbuilders.org"
          />
        </label>

        <div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>
            Presence &amp; Lock Color
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {GRAPH_MUTED_SWATCHES.map((swatch) => (
              <button
                key={swatch}
                type="button"
                onClick={() => setAvatarColor(swatch)}
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: '50%',
                  background: swatch,
                  border:
                    avatarColor === swatch
                      ? '2px solid var(--text-primary)'
                      : '2px solid transparent',
                  cursor: 'pointer',
                }}
              />
            ))}
          </div>
        </div>

        {error && (
          <div style={{ fontSize: 12, color: 'var(--accent-rose)' }}>{error}</div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
          {onClose && (
            <button type="button" className="low-btn" onClick={onClose}>
              Cancel
            </button>
          )}
          <button type="submit" className="low-btn primary" disabled={saving}>
            {saving ? 'Saving...' : 'Save Profile'}
          </button>
        </div>
      </form>
    </div>
  );
};
