import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  Check,
  Eye,
  FilePlus2,
  FolderPlus,
  Image as ImageIcon,
  PenLine,
  Trash2,
  X,
} from 'lucide-react';
import type { SyncPendingChange } from '../../../shared/types';
import { sniffImageType } from '../../../shared/images';

/** Raster types only: SVG from a collaborator is never rendered. */
const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
};

interface PendingChangesPanelProps {
  changes: SyncPendingChange[];
  /** True while a Sync Session is running (rejected changes are undone for collaborators too). */
  live: boolean;
  onShowToast: (msg: string) => void;
}

function describe(change: SyncPendingChange): { icon: React.ReactNode; verb: string } {
  switch (change.kind) {
    case 'create':
      if (change.entryKind === 'folder')
        return { icon: <FolderPlus size={15} />, verb: 'New folder' };
      if (change.entryKind === 'file') return { icon: <ImageIcon size={15} />, verb: 'New file' };
      return { icon: <FilePlus2 size={15} />, verb: `New ${change.entryKind ?? 'note'}` };
    case 'write':
      return { icon: <ImageIcon size={15} />, verb: 'Replaced file' };
    case 'rename':
      return { icon: <PenLine size={15} />, verb: 'Renamed' };
    case 'move':
      return { icon: <ArrowRight size={15} />, verb: 'Moved' };
    case 'delete':
      return { icon: <Trash2 size={15} />, verb: 'Deleted' };
    case 'calendar':
      return { icon: <CalendarClock size={15} />, verb: 'Calendar change' };
    default:
      return { icon: <PenLine size={15} />, verb: 'Changed' };
  }
}

function formatBytes(n?: number): string {
  if (n === undefined) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function timeAgo(at: number): string {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(at).toLocaleDateString();
}

/**
 * The Vault Master's review list for collaborator changes held by the session vault.
 * Text edits to existing notes never show up here: they are applied live.
 */
export const PendingChangesPanel: React.FC<PendingChangesPanelProps> = ({
  changes,
  live,
  onShowToast,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    text?: string;
    imageUrl?: string;
    bytes?: number;
  } | null>(null);

  useEffect(() => {
    if (previewId && !changes.some((c) => c.id === previewId)) {
      setPreviewId(null);
      setPreview(null);
    }
  }, [changes, previewId]);

  const run = async (id: string, fn: () => Promise<unknown>) => {
    setBusyId(id);
    try {
      await fn();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const decide = (change: SyncPendingChange, decision: 'approve' | 'reject') =>
    run(change.id, async () => {
      await window.osmium.reviewSyncPendingChange(change.id, decision);
      onShowToast(decision === 'approve' ? 'Change saved to your vault' : 'Change rejected');
    });

  const decideAll = (decision: 'approve' | 'reject') =>
    run('all', async () => {
      const res = await window.osmium.reviewAllSyncPendingChanges(decision);
      if (res.errors.length > 0) onShowToast(res.errors[0]);
      else
        onShowToast(
          decision === 'approve' ? 'All changes saved to your vault' : 'All changes rejected'
        );
    });

  const togglePreview = (change: SyncPendingChange) =>
    run(change.id, async () => {
      if (previewId === change.id) {
        setPreviewId(null);
        setPreview(null);
        return;
      }
      const res = await window.osmium.previewSyncPendingChange(change.id);
      let imageUrl: string | undefined;
      if (res.dataBase64) {
        const bytes = Uint8Array.from(atob(res.dataBase64), (c) => c.charCodeAt(0));
        // Only show real images (checked by their bytes, never by the file name).
        const type = IMAGE_MIME[sniffImageType(bytes) ?? ''];
        if (type) imageUrl = URL.createObjectURL(new Blob([bytes], { type }));
      }
      setPreview({ text: res.text, imageUrl, bytes: res.bytes });
      setPreviewId(change.id);
    });

  useEffect(
    () => () => {
      if (preview?.imageUrl) URL.revokeObjectURL(preview.imageUrl);
    },
    [preview]
  );

  if (changes.length === 0) {
    return (
      <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
        Nothing to review. Collaborators&apos; text edits to existing notes are saved live; new
        files, images, renames, moves and deletes will wait here for you.
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
        These collaborator changes are in the session but not in your vault yet.
        {live
          ? ' Rejecting one also undoes it for everyone in the session.'
          : ' The session has ended; approving saves a change to your vault, rejecting discards it.'}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button
          className="low-btn primary"
          disabled={busyId !== null}
          onClick={() => void decideAll('approve')}
        >
          <Check size={14} /> Approve all ({changes.length})
        </button>
        <button
          className="low-btn"
          disabled={busyId !== null}
          onClick={() => void decideAll('reject')}
        >
          <X size={14} /> Reject all
        </button>
      </div>
      {changes.map((change) => {
        const { icon, verb } = describe(change);
        const canPreview =
          (change.kind === 'create' && change.entryKind !== 'folder') || change.kind === 'write';
        return (
          <div
            key={change.id}
            style={{
              padding: 10,
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-surface)',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ color: 'var(--accent-amber)', display: 'flex' }}>{icon}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 13,
                    color: 'var(--text-primary)',
                    fontWeight: 600,
                    wordBreak: 'break-all',
                  }}
                >
                  {verb}: {change.kind === 'calendar' && change.calendar
                    ? `${change.calendar.monthsPerYear} months × ${change.calendar.daysPerMonth} days${
                        change.conflicts ? ` (${change.conflicts} dates won't fit)` : ''
                      }`
                    : change.path}
                  {change.newPath ? (
                    <>
                      {' '}
                      <ArrowRight size={11} style={{ verticalAlign: 'middle' }} /> {change.newPath}
                    </>
                  ) : null}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {change.authorName} · {timeAgo(change.at)}
                  {change.bytes !== undefined ? ` · ${formatBytes(change.bytes)}` : ''}
                  {change.kind === 'delete' ? ' · goes to your system trash' : ''}
                </div>
              </div>
              {canPreview && (
                <button
                  className="icon-btn"
                  title="Preview"
                  disabled={busyId !== null}
                  onClick={() => void togglePreview(change)}
                >
                  <Eye size={14} />
                </button>
              )}
              <button
                className="icon-btn"
                title="Approve: save to your vault"
                disabled={busyId !== null}
                onClick={() => void decide(change, 'approve')}
              >
                <Check size={14} color="var(--accent-sage)" />
              </button>
              <button
                className="icon-btn"
                title="Reject"
                disabled={busyId !== null}
                onClick={() => void decide(change, 'reject')}
              >
                <X size={14} color="var(--accent-rose, #c0616b)" />
              </button>
            </div>
            {previewId === change.id && preview && (
              <div
                style={{
                  maxHeight: 220,
                  overflow: 'auto',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-primary)',
                  padding: 8,
                  fontSize: 12,
                }}
              >
                {preview.imageUrl ? (
                  <img
                    src={preview.imageUrl}
                    alt=""
                    style={{ maxWidth: '100%', maxHeight: 200, display: 'block' }}
                  />
                ) : preview.text !== undefined ? (
                  <pre
                    style={{
                      margin: 0,
                      whiteSpace: 'pre-wrap',
                      fontFamily: 'var(--font-mono, monospace)',
                    }}
                  >
                    {preview.text || '(empty)'}
                  </pre>
                ) : (
                  <span style={{ color: 'var(--text-muted)' }}>
                    No preview for this file ({formatBytes(preview.bytes)}).
                  </span>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
