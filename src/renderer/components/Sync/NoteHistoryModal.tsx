import React, { useEffect, useState } from 'react';
import { History, RotateCcw, X } from 'lucide-react';
import type { NoteRevisionDetail, NoteRevisionMeta } from '../../../shared/types';

interface NoteHistoryModalProps {
  notePath: string;
  onClose: () => void;
  onRestored: (nextContent: string) => void;
}

export const NoteHistoryModal: React.FC<NoteHistoryModalProps> = ({
  notePath,
  onClose,
  onRestored,
}) => {
  const [revisions, setRevisions] = useState<NoteRevisionMeta[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<NoteRevisionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    window.osmium
      .getNoteHistory(notePath)
      .then((list) => {
        if (cancelled) return;
        setRevisions(list);
        if (list.length > 0) {
          setSelectedId(list[0].revisionId);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [notePath]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    window.osmium
      .getRevisionDiff(notePath, selectedId)
      .then((d) => {
        if (!cancelled) setDetail(d);
      })
      .catch(() => {
        if (!cancelled) setDetail(null);
      });
    return () => {
      cancelled = true;
    };
  }, [notePath, selectedId]);

  const handleRestore = async () => {
    if (!selectedId) return;
    setRestoring(true);
    try {
      const nextContent = await window.osmium.restoreRevision(notePath, selectedId);
      onRestored(nextContent);
      onClose();
    } finally {
      setRestoring(false);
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
          width: 820,
          maxWidth: '94vw',
          height: '78vh',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            padding: '12px 16px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <History size={16} color="var(--accent-plum)" />
            <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
              Version History — {notePath}
            </span>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
          {/* Left Timeline */}
          <div
            style={{
              width: 260,
              borderRight: '1px solid var(--border-subtle)',
              overflowY: 'auto',
              padding: 8,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            {loading ? (
              <div style={{ padding: 12, fontSize: 12, color: 'var(--text-muted)' }}>
                Loading edit history...
              </div>
            ) : revisions.length === 0 ? (
              <div style={{ padding: 12, fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                No revisions recorded yet for this note. Checkpoints are saved automatically as edits are made.
              </div>
            ) : (
              revisions.map((rev) => (
                <button
                  key={rev.revisionId}
                  className={`tree-row ${selectedId === rev.revisionId ? 'active' : ''}`}
                  style={{
                    margin: 0,
                    padding: '8px 10px',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: 3,
                  }}
                  onClick={() => setSelectedId(rev.revisionId)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%' }}>
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: '50%',
                        background: rev.authorColor,
                        flexShrink: 0,
                      }}
                    />
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                      {rev.authorName}
                    </span>
                    <span style={{ fontSize: 10.5, color: 'var(--text-muted)', marginLeft: 'auto' }}>
                      {rev.deltaSummary}
                    </span>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', paddingLeft: 14 }}>
                    {new Date(rev.timestamp).toLocaleString()}
                  </div>
                </button>
              ))
            )}
          </div>

          {/* Right Diff View */}
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
            {detail ? (
              <>
                <div
                  style={{
                    padding: '10px 14px',
                    borderBottom: '1px solid var(--border-subtle)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    background: 'var(--bg-primary)',
                  }}
                >
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    Edited by <strong style={{ color: 'var(--text-primary)' }}>{detail.authorName}</strong> •{' '}
                    {new Date(detail.timestamp).toLocaleString()}
                  </div>
                  <button
                    className="low-btn primary"
                    disabled={restoring}
                    onClick={() => void handleRestore()}
                  >
                    <RotateCcw size={13} />
                    {restoring ? 'Restoring...' : 'Restore This Version'}
                  </button>
                </div>

                <div
                  style={{
                    flex: 1,
                    overflow: 'auto',
                    padding: 12,
                    fontFamily: 'Consolas, monospace',
                    fontSize: 12,
                    lineHeight: 1.55,
                  }}
                >
                  {detail.diffLines.map((line, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: '1px 8px',
                        whiteSpace: 'pre-wrap',
                        borderRadius: 3,
                        background:
                          line.type === 'add'
                            ? 'color-mix(in srgb, var(--accent-sage) 16%, transparent)'
                            : line.type === 'remove'
                              ? 'color-mix(in srgb, var(--accent-rose) 16%, transparent)'
                              : 'transparent',
                        color:
                          line.type === 'add'
                            ? 'var(--accent-sage)'
                            : line.type === 'remove'
                              ? 'var(--accent-rose)'
                              : 'var(--text-secondary)',
                      }}
                    >
                      {line.type === 'add' ? '+ ' : line.type === 'remove' ? '- ' : '  '}
                      {line.text}
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div style={{ padding: 20, fontSize: 12.5, color: 'var(--text-muted)' }}>
                Select a revision to inspect changes.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
