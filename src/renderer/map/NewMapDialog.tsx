import React, { useEffect, useRef, useState } from 'react';
import { Dices } from 'lucide-react';
import { cleanName, newMapId, serializeMap, worldOf } from '../../shared/map/mapDoc';
import { MAP_PAPERS, MAP_SIZES, type MapDoc, type MapPaper, type MapSize, type MapStyle } from '../../shared/map/mapTypes';
import { MAP_SCALES, newMap, type MapScale, type MapStart } from '../../shared/map/newMap';
import { cornerNotations } from '../../shared/map/notations';
import type { World } from '../../shared/map/world';
import { drawWholeMap, mapArtReady } from './mapPicture';
import { onPaper, PaperPicker, StylePicker } from './MapSetup';
import './map.css';

const SHOWS: Array<[MapScale, string]> = [
  ['world', 'Continents, seas and kingdoms.'],
  ['region', 'One country or island, with its roads and villages.'],
  ['town', 'Streets, walls and single houses.'],
];
const START: Array<[MapStart, string, string]> = [
  ['random', 'Random land', 'Coasts, mountains and rivers are there. Change what you like.'],
  ['empty', 'Open sea', 'Only water. Throw marbles or brush to raise land.'],
  ['land', 'All land', 'No sea. Good for a region or a town.'],
];
const SIZES: Array<[MapSize, string, string]> = [
  ['8k', 'Large', '7680 × 4320 pixels. Four times the room; best for a world.'],
  ['4k', 'Medium', '3840 × 2160 pixels. A smaller file; best for a town.'],
];
const someSeed = () => Math.floor(Math.random() * 1e6);
const kmOf = (scale: MapScale) => MAP_SCALES[scale].km * MAP_SIZES[MAP_SCALES[scale].size].w;

const Cards = <T extends string>({ label, value, items, onPick }: { label: string; value: T; items: ReadonlyArray<readonly [T, string, string]>; onPick: (v: T) => void }) => (
  <div className="map-cards" role="radiogroup" aria-label={label} style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
    {items.map(([v, name, text]) => (
      <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => onPick(v)}>
        <b>{name}</b>
        <small>{text}</small>
      </button>
    ))}
  </div>
);

/** What to call a new map and what it shows, with a picture of the map that will be made (0.31). */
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
  const [start, setStart] = useState<MapStart>(firstScale === 'world' ? 'random' : MAP_SCALES[firstScale].start);
  const [seed, setSeed] = useState(someSeed);
  const [paper, setPaper] = useState<MapPaper>('old');
  const [style, setStyle] = useState<MapStyle>('ink');
  const [signs, setSigns] = useState(true);
  const [wide, setWide] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [made, setMade] = useState<{ doc: MapDoc; world: World; key: string } | null>(null);
  const picture = useRef<HTMLCanvasElement>(null);
  const { w, h } = MAP_SIZES[size];
  const typed = Number((wide ?? '').trim().replace(',', '.'));
  const badKm = wide !== null && !(Number.isFinite(typed) && typed > 0 && typed <= 1e6);
  const km = wide === null || badKm ? kmOf(scale) : typed;

  // The land itself takes a moment, so it is only made again when something about it changes.
  const key = `${scale}|${size}|${start}|${seed}`;
  useEffect(() => {
    let on = true;
    const timer = setTimeout(() => {
      void mapArtReady().then(() => {
        if (!on) return;
        const doc = newMap(scale, { size, start, seed });
        setMade({ doc, world: worldOf(doc), key });
      }).catch((err: unknown) => on && setError(err instanceof Error && /WebGL/.test(err.message) ? 'Maps need WebGL 2, which isn’t available on this computer.' : 'The preview can’t be shown.'));
    }, 40);
    return () => { on = false; clearTimeout(timer); };
  }, [key, scale, size, start, seed]);
  const finished = (doc: MapDoc): MapDoc => ({
    ...doc,
    stamps: signs ? [...doc.stamps, ...cornerNotations(doc.w, doc.h, newMapId)] : doc.stamps,
    settings: { ...doc.settings, km: km / doc.w, ...(paper === 'old' ? {} : { paper }), ...(style === 'ink' ? {} : { style }) },
  });
  const ready = made?.key === key;
  useEffect(() => {
    const c = picture.current;
    if (!made || !c) return;
    const doc = finished(made.doc);
    made.world.stamps = doc.stamps;
    const px = Math.min(1600, Math.round(c.clientWidth * Math.min(2, window.devicePixelRatio || 1)) || 900);
    try {
      drawWholeMap(c, made.world, doc, px, doc.settings);
    } catch {
      setError('Maps need WebGL 2, which isn’t available on this computer.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [made, signs, paper, style, km]);

  const pick = (s: MapScale) => {
    setScale(s);
    setSize(MAP_SCALES[s].size);
    setStart(s === 'world' ? 'random' : MAP_SCALES[s].start);
    setWide(null);
  };
  const standard = MAP_SCALES[scale].name;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const file = (cleanName(name).replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '') || standard).slice(0, 100);
    setBusy(true);
    setError('');
    try {
      // Let the button show that it is working first.
      await new Promise((r) => setTimeout(r, 20));
      await onCreate(file, serializeMap(finished(ready ? made.doc : newMap(scale, { size, start, seed }))));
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
        <div className="map-new-form">
          <h2>New map</h2>
          <label className="map-field">
            <span>Name</span>
            <input className="low-input" autoFocus value={name} maxLength={100} placeholder={standard} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} />
          </label>
          <div className="map-field">
            <span>What does it show?</span>
            <Cards label="What does it show?" value={scale} items={SHOWS.map(([s, text]) => [s, MAP_SCALES[s].name, text] as const)} onPick={pick} />
          </div>
          <div className="map-field">
            <span>What is there at the start?</span>
            <Cards label="What is there at the start?" value={start} items={START} onPick={setStart} />
          </div>
          <div className="map-field">
            <span>How large is the picture?</span>
            <Cards label="How large is the picture?" value={size} items={SIZES} onPick={setSize} />
          </div>
          <label className="map-field map-new-km">
            <span>How wide is the land in the picture?</span>
            <div className="map-inline"><input className="low-input" inputMode="decimal" aria-invalid={badKm} value={wide ?? String(Math.round(kmOf(scale) * 100) / 100)} onChange={(e) => setWide(e.target.value)} /><span>km from left to right. Roads and scales use it.</span></div>
          </label>
        </div>
        <div className="map-new-view">
          <div className="map-new-picture" data-ready={ready}>
            <canvas ref={picture} style={{ aspectRatio: `${w} / ${h}` }} />
            {!ready && !error && <span>Drawing…</span>}
          </div>
          <div className="map-row">
            <span className="map-new-note">{start === 'random' ? 'This is the map you will get.' : start === 'land' ? 'This is the map you will get, ready to paint.' : 'An empty sea. The land is up to you.'}</span>
            {start !== 'empty' && <button type="button" className="low-btn" onClick={() => setSeed(someSeed())}><Dices size={15} /> Try another</button>}
          </div>
          {made && <StylePicker world={made.world} doc={made.doc} value={style} paper={paper} onPick={setStyle} />}
          {made && onPaper(style) && (
            <details className="map-more">
              <summary>Paper: {MAP_PAPERS.find((p) => p.id === paper)!.name}</summary>
              <PaperPicker world={made.world} doc={made.doc} value={paper} style={style} onPick={setPaper} />
            </details>
          )}
          <label className="map-check"><span>Compass and scales in the corners</span><input type="checkbox" checked={signs} onChange={(e) => setSigns(e.target.checked)} /></label>
          {error && <p className="nd-error" role="alert">{error}</p>}
          <div className="map-row end">
            <button type="button" className="low-btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="low-btn primary" disabled={busy || badKm}>{busy ? 'Creating…' : 'Create map'}</button>
          </div>
        </div>
      </form>
    </div>
  );
};
