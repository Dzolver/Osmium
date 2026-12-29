import React, { useSyncExternalStore } from 'react';
import { Download, Trash2 } from 'lucide-react';
import { STAMP_PACKS, STARTER_PACK } from '../../shared/map/stamps';
import { stamps } from './stampStore';

const previews = import.meta.glob<string>('./assets/preview-*.webp', { eager: true, query: '?url', import: 'default' });
let seen = 0;
stamps.subscribe(() => void seen++);
/** Draw again when a pack arrives or goes. */
export const useStamps = () => useSyncExternalStore((fn) => stamps.subscribe(fn), () => seen);

/** The stamp packs that can be downloaded (0.30). */
export const PackList: React.FC = () => {
  useStamps();
  return (
    <div className="map-packs">
      {STAMP_PACKS.filter((p) => p !== STARTER_PACK).map((p) => {
        const s = stamps.states.find((q) => q.id === p.id);
        const count = Object.keys(p.stamps).length;
        return (
          <section key={p.id} className="map-packrow">
            <header>
              <b>{p.name}</b>
              <small>{count} stamps, {Math.max(1, Math.round(p.bytes / 1000))} KB</small>
            </header>
            <img src={previews[`./assets/preview-${p.id}.webp`]} alt={`Some of the stamps: ${Object.keys(p.stamps).slice(0, 5).join(', ')}`} />
            {s?.error && <small className="nd-error" role="alert">{s.error}</small>}
            {s?.installed ? (
              <button className="low-btn" aria-label={`Remove ${p.name}`} onClick={() => void window.osmium.removeMapPack(p.id)}><Trash2 size={13} /> Remove</button>
            ) : (
              <button className="low-btn" aria-label={`Download ${p.name}`} disabled={s?.busy} onClick={() => void window.osmium.downloadMapPack(p.id)}>
                <Download size={13} /> {s?.busy ? 'Downloading…' : 'Download'}
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
};
