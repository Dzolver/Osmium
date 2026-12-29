import React, { useEffect, useRef, useState } from 'react';
import { mapName } from '../../shared/map/locations';
import { MAP_PAPERS, type MapDoc, type MapPaper, type MapSettings } from '../../shared/map/mapTypes';
import type { World } from '../../shared/map/world';
import type { ParsedNote } from '../../shared/types';
import type { MapEngine } from './engine';
import { Check, kmWide, NoteChoice, parseKm } from './MapPanel';
import { drawWholeMap } from './mapPicture';

/** The papers, each shown with the map itself on it. */
export const PaperPicker: React.FC<{ world: World; doc: MapDoc; value: MapPaper; onPick: (p: MapPaper) => void }> = ({ world, doc, value, onPick }) => {
  const root = useRef<HTMLDivElement>(null);
  const latest = useRef({ world, doc });
  latest.current = { world, doc };
  useEffect(() => {
    let i = 0;
    let timer = 0;
    const canvases = [...(root.current?.querySelectorAll('canvas') ?? [])];
    // One after the other, so that the panel is there at once.
    const next = () => {
      const c = canvases[i];
      const p = MAP_PAPERS[i++];
      if (!c || !p) return;
      try {
        drawWholeMap(c, latest.current.world, latest.current.doc, 260, { paper: p.id });
      } catch {
        return; // Without WebGL the names have to do.
      }
      timer = window.setTimeout(next, 12);
    };
    timer = window.setTimeout(next, 60);
    return () => clearTimeout(timer);
  }, [world]);
  return (
    <div className="map-papers" role="radiogroup" aria-label="Paper" ref={root}>
      {MAP_PAPERS.map((p) => (
        <button key={p.id} type="button" role="radio" aria-checked={value === p.id} onClick={() => onPick(p.id)}>
          <canvas width={260} height={146} />
          {p.name}
        </button>
      ))}
    </div>
  );
};

/** How the map in view looks, how large it is, and where else it is shown (0.31). */
export const MapSetup: React.FC<{ engine: MapEngine; notes: Record<string, ParsedNote>; onAbout: () => void; onToast: (m: string) => void }> = ({ engine, notes, onAbout, onToast }) => {
  const s = engine.doc.settings;
  const [coast, setCoast] = useState<number | null>(null);
  const [wide, setWide] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const save = (change: Partial<MapSettings>) => {
    engine.edit(() => engine.file.set({ settings: { ...engine.doc.settings, ...change } }), 'km' in change || 'grow' in change);
  };
  const dragged = useRef<number | null>(null);
  const endCoast = () => {
    if (dragged.current === null) return;
    const v = dragged.current;
    dragged.current = null;
    setCoast(null);
    engine.preview(null);
    if (v !== (s.coast ?? 0)) save({ coast: v || undefined });
  };
  // Closing the panel in the middle of a change keeps the change.
  const end = useRef(endCoast);
  end.current = endCoast;
  useEffect(() => () => end.current(), []);
  const saveWide = () => {
    const v = parseKm(wide);
    if (v) save({ km: v / engine.doc.w });
    setWide(null);
  };
  const about = s.about ? notes[s.about] : undefined;
  const strength = coast ?? s.coast ?? 0;
  return (
    <>
      <h2>{mapName(engine.file.path)}</h2>
      <h3>Paper</h3>
      <PaperPicker key={engine.file.path} world={engine.world} doc={engine.doc} value={s.paper ?? 'old'} onPick={(p) => save({ paper: p === 'old' ? undefined : p })} />
      <label className="map-range">
        <span>Coastline shadow<b>{strength ? `${strength}%` : 'Standard'}</b></span>
        <input
          type="range"
          min={0}
          max={100}
          value={strength}
          aria-valuetext={strength ? `${strength}%` : 'Standard'}
          onChange={(e) => {
            const v = Number(e.target.value);
            dragged.current = v;
            setCoast(v);
            engine.preview({ coast: v });
          }}
          onPointerUp={endCoast}
          onKeyUp={endCoast}
          onBlur={endCoast}
        />
      </label>
      <label className="map-inline"><span>This map is</span><input className="low-input" inputMode="decimal" value={wide ?? kmWide(engine.doc)} onChange={(e) => setWide(e.target.value)} onBlur={saveWide} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') saveWide(); }} /><span>km wide</span></label>
      <Check on={s.grow} onChange={(grow) => save({ grow })}>Trees and hills grow in the paint</Check>
      <Check on={s.gallery === true} onChange={(on) => { save({ gallery: on || undefined }); onToast(on ? 'This map is in the gallery now.' : 'Taken out of the gallery.'); }}>Show in the gallery</Check>
      <h3>Note about this map</h3>
      {choosing ? (
        <NoteChoice notes={notes} onClose={() => setChoosing(false)} onPick={(path) => { save({ about: path }); setChoosing(false); }} />
      ) : (
        <>
          <p>{about ? about.title : 'General information about the map. The gallery shows it beside the picture.'}</p>
          <div className="map-row">
            <button className="low-btn" onClick={onAbout}>{about ? 'Open note' : 'Make the note'}</button>
            <button className="low-btn" onClick={() => setChoosing(true)}>{about ? 'Use another' : 'Choose a note'}</button>
          </div>
        </>
      )}
      <h3>In a note</h3>
      <p>Drag this map from the file list into a note, or paste its link on a line of its own.</p>
      <button className="low-btn" onClick={() => void navigator.clipboard.writeText(`[[${engine.file.path}#${engine.where}]]`).then(() => onToast('Link copied. Paste it on its own line in a note.'), () => onToast('The link could not be copied.'))}>Copy link to this view</button>
    </>
  );
};
