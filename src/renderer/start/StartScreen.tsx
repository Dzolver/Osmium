import React, { useEffect, useMemo, useState } from 'react';
import type { AppConfig, UpdaterStatus, VaultEntry, VaultSnapshot } from '../../shared/types';
import type { CityTower } from '../../shared/vaultCity';
import { NewVaultDialog, type VaultKind } from './NewVaultDialog';
import { VaultCloud } from './VaultCloud';

interface Props {
  /** Osmium is still opening the last vault: the city only, no choices yet. */
  booting: boolean;
  /** Fading out over the app. */
  leaving: boolean;
  phase: string;
  status: UpdaterStatus;
  appConfig: AppConfig;
  snapshot: VaultSnapshot | null;
  city: CityTower[];
  noteColor: (path: string) => string | undefined;
  themeKey: string;
  onClose: () => void;
  onOpenNote: (path: string) => void;
  onOpenExisting: () => void;
  onCreateVault: (kind: VaultKind, examples: boolean) => void;
  onJoinSync: () => void;
  onOpenRecent: (path: string) => void;
  onShowOnStart: (on: boolean) => void;
}

export function latestNotes(entries: VaultEntry[], count: number): VaultEntry[] {
  const top: VaultEntry[] = [];
  for (const e of entries) {
    if (e.kind !== 'markdown') continue;
    if (top.length === count && e.modifiedAt <= top[count - 1].modifiedAt) continue;
    top.push(e);
    top.sort((a, b) => b.modifiedAt - a.modifiedAt);
    if (top.length > count) top.pop();
  }
  return top;
}

export function dayName(at: number, now = Date.now()): string {
  const day = (t: number) => new Date(new Date(t).toDateString()).getTime();
  const ago = Math.round((day(now) - day(at)) / 86_400_000);
  if (ago <= 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  if (ago < 7) return new Date(at).toLocaleDateString(undefined, { weekday: 'long' });
  return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: ago > 300 ? 'numeric' : undefined });
}

const Mark: React.FC = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
    <path d="M12 2l8.700 5L12 12 3.300 7z" />
    <path d="M2.800 8.300L11.300 13.200V22L2.800 17z" opacity=".55" />
    <path d="M21.200 8.300L12.700 13.200V22l8.500-5z" opacity=".3" />
  </svg>
);

/** The start screen (0.17): the vault as a city of points, recent notes and other vaults. */
export const StartScreen: React.FC<Props> = (p) => {
  const [lit, setLit] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [making, setMaking] = useState(false);
  const entries = p.snapshot?.entries;
  const recent = useMemo(() => latestNotes(entries ?? [], 4), [entries]);
  const known = p.appConfig.recentVaults.find((v) => v.path === p.appConfig.lastVaultPath);
  const name = p.snapshot?.vaultName ?? (p.booting ? known?.name : undefined);
  const others = p.appConfig.recentVaults.filter((v) => v.path !== p.snapshot?.vaultPath);
  const noteCount = p.snapshot ? Object.keys(p.snapshot.notes).length : 0;
  const { onClose, booting, snapshot } = p;

  useEffect(() => {
    if (booting || !snapshot) return;
    const key = (e: KeyboardEvent) => {
      // A dialog on top of this screen closes first.
      if (e.key === 'Escape' && !document.querySelector('.modal-backdrop')) onClose();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [booting, snapshot, onClose]);

  const downloading = p.status.state === 'downloading' && typeof p.status.progress === 'number';
  const vaults = choosing || !p.snapshot;

  return (
    <div
      className={`startup-splash start${p.booting ? ' booting' : ''}${p.leaving ? ' leaving' : ''}`}
      role={p.booting ? 'status' : 'dialog'}
      aria-label={p.booting ? undefined : 'Start'}
    >
      <VaultCloud city={p.city} lit={lit} onPick={p.booting || !p.snapshot ? undefined : p.onOpenNote} themeKey={p.themeKey} />
      <div className="start-top">
        <Mark /> Osmium <span>{p.status.currentVersion}</span>
      </div>
      <div className="start-main">
        <h1>{name ?? 'Your notes, on your computer'}</h1>
        {p.booting ? (
          <p>{downloading ? `Updating, ${Math.round(p.status.progress!)}%` : p.phase}</p>
        ) : p.snapshot ? (
          <p>
            {noteCount.toLocaleString()} {noteCount === 1 ? 'note' : 'notes'}
            {recent[0] && `. Last changed: ${recent[0].basename}.`}
          </p>
        ) : (
          <p>A vault is a folder of plain Markdown files. Open one you have, or start a new one.</p>
        )}

        {!p.booting && !vaults && (
          <>
            <button className="start-go" autoFocus onClick={p.onClose}>
              Open vault
            </button>
            {recent.length > 0 && (
              <section onMouseLeave={() => setLit(null)}>
                <h2>Recently changed</h2>
                {recent.map((e) => (
                  <button key={e.path} className="start-row" onMouseEnter={() => setLit(e.path)} onFocus={() => setLit(e.path)} onBlur={() => setLit(null)} onClick={() => p.onOpenNote(e.path)}>
                    <span className="tree-dot" style={{ '--dot': p.noteColor(e.path) } as React.CSSProperties} />
                    <b>{e.basename}</b>
                    <span>{dayName(e.modifiedAt)}</span>
                  </button>
                ))}
              </section>
            )}
          </>
        )}

        {!p.booting && vaults && (
          <>
            {others.length > 0 && (
              <section className="start-vaults">
                <h2>{p.snapshot ? 'Other vaults' : 'Recent vaults'}</h2>
                <div>
                  {others.map((v) => (
                    <button key={v.path} className="start-row" title={v.path} onClick={() => p.onOpenRecent(v.path)}>
                      <b>{v.name}</b>
                      <span>{v.path}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}
            <div className="start-choices">
              <button className={p.snapshot ? 'low-btn' : 'start-go'} onClick={p.onOpenExisting}>
                Open a folder
              </button>
              <button className="low-btn" onClick={() => setMaking(true)}>
                New vault
              </button>
              <button className="low-btn" onClick={p.onJoinSync}>
                Join a live session
              </button>
            </div>
          </>
        )}
      </div>
      {making && (
        <NewVaultDialog
          onClose={() => setMaking(false)}
          onCreate={(kind, examples) => {
            setMaking(false);
            p.onCreateVault(kind, examples);
          }}
        />
      )}
      <div className="start-foot">
        {!p.booting && p.snapshot && (
          <>
            <button className="start-link" onClick={() => setChoosing(!choosing)}>
              {choosing ? 'Back' : 'Switch or add a vault'}
            </button>
            <button className="start-link" onClick={p.onClose}>
              Close
            </button>
            <label>
              <input type="checkbox" checked={p.appConfig.startScreen === true} onChange={(e) => p.onShowOnStart(e.target.checked)} />
              Show this when Osmium opens
            </label>
          </>
        )}
      </div>
    </div>
  );
};
