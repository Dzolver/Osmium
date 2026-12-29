import React, { useState } from 'react';
import { MAP_SIZES, type MapSize } from '../../shared/map/mapTypes';
import { MAP_SCALES, newMapText, type MapScale, type MapStart } from '../../shared/map/newMap';
import { cleanName } from '../../shared/map/mapDoc';

const START: Array<[MapStart, string]> = [['empty', 'Open sea'], ['random', 'Random land'], ['land', 'All land']];

export const Seg = <T extends string | number>({ label, value, items, onPick }: { label: string; value: T; items: ReadonlyArray<readonly [T, string]>; onPick: (v: T) => void }) => (
  <div className="map-seg" role="radiogroup" aria-label={label}>
    {items.map(([v, name]) => (
      <button key={String(v)} type="button" role="radio" aria-checked={v === value} onClick={() => onPick(v)}>
        {name}
      </button>
    ))}
  </div>
);

/** What to call a new map and what it shows (0.30). */
export const NewMapDialog: React.FC<{
  name?: string;
  scale?: MapScale;
  onClose: () => void;
  /** Creates the file; throws when it can't. */
  onCreate: (fileName: string, content: string) => Promise<void>;
}> = ({ name: first = '', scale: firstScale = 'world', onClose, onCreate }) => {
  const [name, setName] = useState(first);
  const [scale, setScale] = useState<MapScale>(firstScale);
  const [size, setSize] = useState<MapSize>(MAP_SCALES[firstScale].size);
  const [start, setStart] = useState<MapStart>(MAP_SCALES[firstScale].start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { w, h } = MAP_SIZES[size];
  const pick = (s: MapScale) => {
    setScale(s);
    setSize(MAP_SCALES[s].size);
    setStart(MAP_SCALES[s].start);
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const file = (cleanName(name).replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '') || (scale === 'world' ? 'World' : MAP_SCALES[scale].name)).slice(0, 100);
    setBusy(true);
    setError('');
    try {
      // Let the button show that it is working first.
      await new Promise((r) => setTimeout(r, 20));
      await onCreate(file, newMapText(scale, { size, start }));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The map could not be created.');
      setBusy(false);
    }
  };
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        className="modal-card map-new"
        role="dialog"
        aria-modal="true"
        aria-label="New map"
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
        }}
      >
        <h2>New map</h2>
        <label className="map-field">
          <span>Name</span>
          <input className="low-input" autoFocus value={name} maxLength={100} placeholder={scale === 'world' ? 'World' : MAP_SCALES[scale].name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} />
        </label>
        <div className="map-field">
          <span>What it shows</span>
          <Seg label="What it shows" value={scale} items={(Object.keys(MAP_SCALES) as MapScale[]).map((s) => [s, MAP_SCALES[s].name] as const)} onPick={pick} />
        </div>
        <div className="map-field">
          <span>Size</span>
          <Seg label="Size" value={size} items={[['8k', '8K, most room'], ['4k', '4K']] as const} onPick={setSize} />
          <small>{w} × {h} pixels</small>
        </div>
        <div className="map-field">
          <span>Start with</span>
          <Seg label="Start with" value={start} items={START} onPick={setStart} />
          {start === 'empty' && <small>Throw marbles to raise land out of the sea.</small>}
        </div>
        {error && <p className="nd-error" role="alert">{error}</p>}
        <div className="map-row end">
          <button type="button" className="low-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="low-btn primary" disabled={busy}>{busy ? 'Creating…' : 'Create map'}</button>
        </div>
      </form>
    </div>
  );
};
