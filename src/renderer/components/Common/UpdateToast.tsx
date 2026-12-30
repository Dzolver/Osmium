import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { UpdaterStatus } from '../../../shared/types';

const KEY = 'osmium.update.later';
/** "Later" keeps quiet for a day, or until a newer version comes out. */
export const LATER_MS = 24 * 60 * 60 * 1000;

interface Later {
  version: string;
  at: number;
}

export function isPutOff(later: Later | null, version: string | undefined, now = Date.now()): boolean {
  return Boolean(later && version && later.version === version && now - later.at < LATER_MS && now >= later.at);
}

function readLater(): Later | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Later | null;
    return v && typeof v.version === 'string' && typeof v.at === 'number' ? v : null;
  } catch {
    return null;
  }
}

/** Bottom right: a new version is out, with Update now and Later. */
export const UpdateToast: React.FC<{ status: UpdaterStatus; onDetails: () => void }> = ({ status, onDetails }) => {
  const [later, setLater] = useState(readLater);
  /** Closed while downloading or ready; the title bar still shows it. */
  const [closed, setClosed] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const [, tick] = useState(0);
  // Come back after a day in a window that stays open.
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 10 * 60 * 1000);
    return () => clearInterval(t);
  }, []);

  const version = status.availableVersion;
  const failed = status.state === 'error' && started;
  const active = status.state === 'available' || status.state === 'downloading' || status.state === 'downloaded' || failed;
  if (!active || closed === status.state) return null;
  if (status.state === 'available' && isPutOff(later, version)) return null;

  const putOff = () => {
    const v = { version: version ?? '', at: Date.now() };
    try {
      localStorage.setItem(KEY, JSON.stringify(v));
    } catch {
      /* storage unavailable: quiet until the next start */
    }
    setLater(v);
    setClosed(status.state === 'available' ? null : status.state);
  };
  const manual = status.method === 'manual';
  const percent = Math.max(0, Math.min(100, Math.round(status.progress ?? 0)));

  return (
    <div className="update-toast" role="status" aria-live="polite">
      <b>
        {failed
          ? 'The update didn’t finish'
          : status.state === 'downloaded'
            ? `Nebulore ${version} is ready`
            : status.state === 'downloading'
              ? `Updating to Nebulore ${version}`
              : `Nebulore ${version} is available`}
      </b>
      {(status.state === 'downloading' || status.state === 'downloaded') && (
        <button className="icon-btn" title="Hide" aria-label="Hide" onClick={() => setClosed(status.state)}>
          <X size={14} />
        </button>
      )}
      {status.state === 'downloading' ? (
        <>
          <div className="upd-progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <div className="upd-progress-bar" style={{ width: `${percent}%` }} />
          </div>
          <p>{percent}%. You can keep working.</p>
        </>
      ) : (
        <>
          <p>
            {failed
              ? status.message
              : status.state === 'downloaded'
                ? 'Restart to finish. Your work is saved.'
                : manual
                  ? `You have ${status.currentVersion}. Download the new version and install it over this one.`
                  : `You have ${status.currentVersion}.`}{' '}
            {status.state === 'available' && (
              <button className="link" onClick={onDetails}>
                What changed
              </button>
            )}
          </p>
          <div>
            <button className="low-btn" onClick={failed ? () => setStarted(false) : putOff}>
              Later
            </button>
            {failed ? (
              <button className="low-btn primary" onClick={() => void window.osmium.checkForUpdates()}>
                Try again
              </button>
            ) : status.state === 'downloaded' ? (
              <button className="low-btn primary" onClick={() => void window.osmium.installUpdateNow()}>
                Restart now
              </button>
            ) : (
              <button
                className="low-btn primary"
                onClick={() => {
                  setStarted(true);
                  void window.osmium.downloadUpdate();
                }}
              >
                {manual ? 'Download' : 'Update now'}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
};
