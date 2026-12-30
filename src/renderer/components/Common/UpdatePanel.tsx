import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, ExternalLink, Loader2, RefreshCw, RotateCw, Sparkles } from 'lucide-react';
import type { UpdaterStatus } from '../../../shared/types';

const formatBytes = (n?: number) => {
  if (!n) return '';
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
};

const METHOD_NOTE: Record<NonNullable<UpdaterStatus['method']>, string> = {
  patch: 'Small update — installs in a few seconds, no reinstall.',
  installer: 'Full update — Nebulore downloads the new version and installs it when it restarts.',
  manual: 'This copy of Nebulore can’t update itself (Mac, portable or .deb version). Download the new version from GitHub and install it over this one.',
};

const timeAgo = (t?: number) => {
  if (!t) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
};

function ProgressBar({ status }: { status: UpdaterStatus }) {
  const pct = Math.max(0, Math.min(100, status.progress ?? 0));
  return (
    <div className="upd-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className="upd-progress-bar" style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Title-bar button: "Update to x.y.z" → progress → "Restart to update". */
export const UpdatePill: React.FC<{ status: UpdaterStatus; onOpenDetails: () => void }> = ({ status, onOpenDetails }) => {
  if (status.state === 'available') {
    return (
      <button
        className="upd-pill titlebar-interactive"
        title={status.method === 'manual' ? 'Open the download page' : 'Download and install now'}
        onClick={() => void window.osmium.downloadUpdate()}
        onContextMenu={(e) => {
          e.preventDefault();
          onOpenDetails();
        }}
      >
        <Sparkles size={12} />
        {status.method === 'manual' ? `Nebulore ${status.availableVersion} available` : `Update to ${status.availableVersion}`}
      </button>
    );
  }
  if (status.state === 'downloading') {
    return (
      <button className="upd-pill busy titlebar-interactive" onClick={onOpenDetails} title={status.message}>
        <Loader2 size={12} className="upd-spin" />
        Updating {Math.round(status.progress ?? 0)}%
      </button>
    );
  }
  if (status.state === 'downloaded') {
    return (
      <button className="upd-pill ready titlebar-interactive" onClick={() => void window.osmium.installUpdateNow()} title={status.message}>
        <RotateCw size={12} />
        Restart to update
      </button>
    );
  }
  return null;
};

interface PanelProps {
  status: UpdaterStatus;
  updateFeedUrl: string;
  onUpdateFeedUrl: (next: string) => void;
  onShowReleaseNotes: () => void;
}

/** Settings → Updates: check GitHub, see what's new, download & install in the app. */
export const UpdatePanel: React.FC<PanelProps> = ({ status, updateFeedUrl, onUpdateFeedUrl, onShowReleaseNotes }) => {
  const [feedDraft, setFeedDraft] = useState(updateFeedUrl);
  useEffect(() => setFeedDraft(updateFeedUrl), [updateFeedUrl]);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);

  const checking = status.state === 'checking';
  const check = () => void window.osmium.checkForUpdates();

  return (
    <div className="upd-panel">
      <div className="upd-head">
        <div>
          <div className="upd-title">Nebulore {status.currentVersion}</div>
          <div className="upd-sub">
            {status.state === 'up-to-date' && (
              <span className="upd-ok">
                <CheckCircle2 size={13} /> You’re up to date
              </span>
            )}
            {status.state === 'checking' && 'Checking GitHub for updates…'}
            {status.state === 'idle' && 'Updates come from the official GitHub releases.'}
            {status.state === 'error' && (
              <span className="upd-err">
                <AlertCircle size={13} /> {status.message}
              </span>
            )}
            {(status.state === 'available' || status.state === 'downloading' || status.state === 'downloaded') &&
              `Version ${status.availableVersion} is available`}
            {status.checkedAt && status.state !== 'checking' && <span className="upd-muted"> · checked {timeAgo(status.checkedAt)}</span>}
          </div>
        </div>
        <div className="upd-actions">
          <button className="low-btn" onClick={onShowReleaseNotes}>
            What’s new
          </button>
          {(status.state === 'idle' || status.state === 'up-to-date' || status.state === 'error' || status.state === 'checking') && (
            <button className="low-btn" onClick={check} disabled={checking}>
              {checking ? <Loader2 size={13} className="upd-spin" /> : <RefreshCw size={13} />}
              Check for updates
            </button>
          )}
        </div>
      </div>

      {(status.state === 'available' || status.state === 'downloading' || status.state === 'downloaded') && (
        <div className="upd-card">
          <div className="upd-card-title">
            <Sparkles size={14} /> {status.releaseName || `Nebulore ${status.availableVersion}`}
          </div>
          {status.highlights && status.highlights.length > 0 && (
            <ul className="upd-highlights">
              {status.highlights.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          )}
          {status.method && <div className="upd-note">{METHOD_NOTE[status.method]}</div>}

          {status.state === 'downloading' && (
            <>
              <ProgressBar status={status} />
              <div className="upd-muted">
                {status.message}
                {status.totalBytes ? ` ${formatBytes(status.downloadedBytes)} of ${formatBytes(status.totalBytes)}` : ''}
              </div>
            </>
          )}

          <div className="upd-card-actions">
            {status.state === 'available' && status.method !== 'manual' && (
              <button className="low-btn primary" onClick={() => void window.osmium.downloadUpdate()}>
                <Download size={13} /> Update now
              </button>
            )}
            {status.state === 'available' && status.method === 'manual' && (
              <button className="low-btn primary" onClick={() => void window.osmium.openReleasePage()}>
                <ExternalLink size={13} /> Download from GitHub
              </button>
            )}
            {status.state === 'downloaded' && (
              <button className="low-btn primary" onClick={() => void window.osmium.installUpdateNow()}>
                <RotateCw size={13} /> Restart to finish updating
              </button>
            )}
            {status.releaseUrl && (
              <button className="low-btn" onClick={() => void window.osmium.openReleasePage()}>
                <ExternalLink size={13} /> Release page
              </button>
            )}
          </div>
        </div>
      )}

      {status.state === 'error' && status.error && <div className="upd-muted upd-detail">Details: {status.error}</div>}

      <details className="upd-advanced">
        <summary>Advanced: update source</summary>
        <div className="upd-muted" style={{ margin: '6px 0' }}>
          Leave empty to use the official releases at github.com/Dzolver/Osmium. You can point to another GitHub
          repository or an https folder with a signed live-patch.json. Updates must always be signed by the Nebulore
          release key.
        </div>
        <input
          className="low-input"
          value={feedDraft}
          onChange={(e) => setFeedDraft(e.target.value)}
          onBlur={() => {
            if (feedDraft.trim() !== updateFeedUrl.trim()) onUpdateFeedUrl(feedDraft.trim());
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') setFeedDraft(updateFeedUrl);
          }}
          placeholder="https://github.com/Dzolver/Osmium"
          style={{ width: '100%', fontSize: 12 }}
        />
      </details>
    </div>
  );
};
