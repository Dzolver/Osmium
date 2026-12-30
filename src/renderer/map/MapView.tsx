import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronRight, Clock, Download, ImageDown, Maximize, NotebookText, Redo2, Settings2, SquareDashed, Undo2, X } from 'lucide-react';
import { mapName } from '../../shared/map/locations';
import { type MapPlace } from '../../shared/map/mapTypes';
import { missingPacks } from '../../shared/map/stamps';
import type { MapIndexEntry, ParsedNote, UserProfile, VaultEntry, VaultSnapshot } from '../../shared/types';
import { useBoardPeers } from '../components/Canvas/boardPeers';
import { MapEngine, TOOLS } from './engine';
import { cardKey, MapCard } from './MapCard';
import { MapPanel } from './MapPanel';
import { mapPrefs } from './mapPrefs';
import { MapSearch, type MapSpot } from './MapSearch';
import { MapSetup } from './MapSetup';
import { NewMapDialog } from './NewMapDialog';
import { useStamps } from './PackList';
import type { MapView2D } from './paint';
import { prepareImage } from '../images/compressImage';
import { stamps } from './stampStore';
import { TimeBar, useWorldTime } from './TimeBar';
import { worldTime } from './worldTime';
import './map.css';

interface Props {
  path: string;
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  live: boolean;
  readOnly: boolean;
  profile: UserProfile | null;
  /** Go to this note, place or border on the map; `at` changes with every request. */
  focus: { what: MapSpot; at: number } | null;
  onSnapshot: (s: VaultSnapshot) => void;
  onToast: (message: string) => void;
  onOpenNote: (path: string) => void;
  onCreateNote: (title: string, folder: string) => Promise<string>;
}

const NO_IDS: ReadonlySet<string> = new Set();
const viewKey = (path: string) => `osmium.map.view:${path}`;
function savedView(path: string): MapView2D | null {
  try {
    const v = JSON.parse(localStorage.getItem(viewKey(path)) ?? 'null') as MapView2D | null;
    return v && [v.x, v.y, v.z].every(Number.isFinite) && v.z > 0 ? v : null;
  } catch {
    return null;
  }
}
const folderOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

/** A map of the vault (0.30): drawing it, putting notes on it, and travelling between maps. */
export const MapView: React.FC<Props> = (props) => {
  const { path, entries, notes, live, readOnly, profile, focus } = props;
  useWorldTime();
  const latest = useRef(props);
  latest.current = props;
  const stage = useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<MapEngine | null>(null);
  const [problem, setProblem] = useState('');
  const [here, setHere] = useState(path);
  const [saving, setSaving] = useState<number | null>(null);
  const [linking, setLinking] = useState<MapPlace | null>(null);
  const [hidePacks, setHidePacks] = useState(false);
  const { peers, move } = useBoardPeers(here, live, profile, NO_IDS);
  const moveRef = useRef(move);
  moveRef.current = move;
  /** Names from the outermost map inwards, for each map. */
  const names = useRef(new Map<string, string[]>());
  const [index, setIndex] = useState<MapIndexEntry[]>([]);

  const maps = useMemo(() => entries.filter((e) => e.kind === 'map').map((e) => e.path).sort((a, b) => a.localeCompare(b)), [entries]);
  const mapsKey = entries.filter((e) => e.kind === 'map').map((e) => `${e.path}:${e.modifiedAt}`).join('|');
  useEffect(() => {
    let on = true;
    void window.osmium.getMapIndex().then((all) => {
      if (!on) return;
      names.current = new Map(all.map((m) => [m.path.toLowerCase(), m.names]));
      setIndex(all);
    }).catch(() => undefined);
    return () => { on = false; };
  }, [mapsKey]);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    let e: MapEngine | null = null;
    let on = true;
    setProblem('');
    void (async () => {
      try {
        await Promise.all([stamps.start(), document.fonts.load('20px "IM Fell English"'), document.fonts.load('italic 20px "IM Fell English"')]);
        if (!on) return;
        e = new MapEngine(el, {
          live, readOnly,
          onSnapshot: (s) => latest.current.onSnapshot(s),
          onToast: (m) => latest.current.onToast(m),
          prefix: (p) => names.current.get(p.toLowerCase()) ?? [mapName(p)],
          exists: (p) => latest.current.entries.some((q) => q.path.toLowerCase() === p.toLowerCase()),
          onPointer: (x, y) => moveRef.current(x, y),
          onTravel: (_trail, p) => setHere(p),
        });
        await e.open(path, savedView(path));
        if (!on) return;
        if (import.meta.env.MODE === 'smoke') (window as unknown as { __map?: MapEngine }).__map = e;
        setEngine(e);
      } catch (err) {
        if (!on) return;
        e?.dispose();
        e = null;
        const text = err instanceof Error ? err.message : '';
        setProblem(/WebGL/.test(text) ? 'Maps need WebGL 2, which isn’t available on this computer. Updating the graphics driver usually helps.' : text || 'This map can’t be opened.');
      }
    })();
    return () => {
      on = false;
      if (e?.ready) {
        try {
          const first = e.trail[0];
          localStorage.setItem(viewKey(path), JSON.stringify(first ? first.view : e.view));
        } catch {
          /* storage unavailable */
        }
      }
      e?.dispose();
      setEngine(null);
    };
    // The view stays while a session starts or ends; see the next effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  useEffect(() => {
    if (!engine) return;
    engine.hooks.live = live;
    engine.hooks.readOnly = readOnly;
    if (readOnly && engine.tool !== 'look') engine.pick('look');
  }, [engine, live, readOnly]);

  useEffect(() => {
    if (!engine || !focus) return;
    void engine.goTo(path, focus.what);
    // Only when something new is asked for, not when the map changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, focus]);

  const createMap = useCallback(async (file: string, content: string) => {
    const dir = folderOf(engine?.file.path ?? path);
    const res = await window.osmium.createMap(dir ? `${dir}/${file}.osmap` : `${file}.osmap`, content);
    latest.current.onSnapshot(res.snapshot);
    return res.path;
  }, [engine, path]);

  const addStamps = async (files: File[]): Promise<string[]> => {
    const paths: string[] = [];
    for (const file of files) {
      try {
        const { bytes } = await prepareImage(file);
        const res = await window.osmium.saveStampPicture(bytes, file.name);
        latest.current.onSnapshot(res.snapshot);
        paths.push(res.path);
      } catch (err) {
        latest.current.onToast(err instanceof Error ? err.message : 'The picture could not be added.');
      }
    }
    return paths;
  };
  const createNote = async (title: string): Promise<string | null> => {
    try {
      return await props.onCreateNote(title || 'New note', folderOf(here));
    } catch (err) {
      props.onToast(err instanceof Error ? err.message : 'The note could not be created.');
      return null;
    }
  };
  /** The note that describes the map in view; it is made when there is none. */
  const openAbout = async () => {
    if (!engine) return;
    const about = engine.doc.settings.about;
    if (about && entries.some((e) => e.path === about)) return props.onOpenNote(about);
    if (readOnly) return props.onToast('This map has no description note yet.');
    try {
      const res = await window.osmium.createMapNote(engine.file.path);
      props.onSnapshot(res.snapshot);
      engine.edit(() => engine.file.set({ settings: { ...engine.doc.settings, about: res.path } }), false);
      await engine.file.flush();
      props.onOpenNote(res.path);
    } catch (err) {
      props.onToast(err instanceof Error ? err.message : 'The note could not be created.');
    }
  };
  const savePicture = async () => {
    if (!engine || saving !== null) return;
    setSaving(0);
    try {
      const bytes = await engine.picture(setSaving);
      if (await window.osmium.saveExport(mapName(engine.file.path), bytes)) props.onToast('Picture saved.');
    } catch (err) {
      props.onToast(err instanceof Error ? err.message : 'The picture could not be saved.');
    }
    setSaving(null);
  };

  return (
    <div className={`map-view${readOnly ? ' reading' : ''}${worldTime.shown ? ' timed' : ''}`}>
      <div className="map-stage" ref={stage} />
      {!engine && !problem && <div className="map-wait">Opening the map…</div>}
      {problem && <div className="map-wait" role="alert">{problem}</div>}
      {engine && (
        <Overlay
          engine={engine}
          readOnly={readOnly}
          notes={notes}
          maps={maps}
          index={index}
          onAbout={() => void openAbout()}
          onToast={props.onToast}
          saving={saving}
          hidePacks={hidePacks}
          onHidePacks={() => setHidePacks(true)}
          onPicture={() => void savePicture()}
          onOpenNote={props.onOpenNote}
          onNewMap={setLinking}
          onCreateNote={createNote}
          onAddStamps={addStamps}
        >
          {peers.map((p) => p.x !== null && p.y !== null && <Peer key={p.id} engine={engine} x={p.x} y={p.y} name={p.name} color={p.color} />)}
        </Overlay>
      )}
      {linking && engine && (
        <NewMapDialog
          name={linking.name}
          scale="town"
          onClose={() => setLinking(null)}
          onCreate={async (file, content) => {
            const made = await createMap(file, content);
            engine.updatePlace(linking.id, { map: made });
            engine.say('Linked. Click the place in Look to travel there.');
          }}
        />
      )}
    </div>
  );
};

const Peer: React.FC<{ engine: MapEngine; x: number; y: number; name: string; color: string }> = ({ engine, x, y, name, color }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const put = () => {
      const [a, b] = engine.toScreen(x, y);
      if (ref.current) ref.current.style.transform = `translate(${a}px, ${b}px)`;
    };
    put();
    return engine.onView(put);
  }, [engine, x, y]);
  return (
    <div className="bd-peer" ref={ref} style={{ color }}>
      <svg width="18" height="20" viewBox="0 0 18 20" aria-hidden="true"><path d="M1 1l6 17 3-7 7-3z" fill="currentColor" stroke="#fff" strokeWidth="1.5" /></svg>
      <span style={{ background: color }}>{name}</span>
    </div>
  );
};

interface OverlayProps {
  engine: MapEngine;
  readOnly: boolean;
  notes: Record<string, ParsedNote>;
  maps: string[];
  index: MapIndexEntry[];
  onAbout: () => void;
  onToast: (message: string) => void;
  saving: number | null;
  hidePacks: boolean;
  onHidePacks: () => void;
  onPicture: () => void;
  onOpenNote: (path: string) => void;
  onNewMap: (place: MapPlace) => void;
  onCreateNote: (title: string) => Promise<string | null>;
  onAddStamps: (files: File[]) => Promise<string[]>;
  children: React.ReactNode;
}

const Overlay: React.FC<OverlayProps> = (p) => {
  const { engine, readOnly, notes } = p;
  useSyncExternalStore(engine.subscribe, engine.getVersion);
  useStamps();
  const need = useMemo(() => missingPacks(engine.doc.stamps, stamps.here), [engine.doc.stamps, stamps.states]); // eslint-disable-line react-hooks/exhaustive-deps
  const dock = useRef<HTMLDivElement>(null);
  const { setup } = engine;
  const noBorders = !mapPrefs.borders;
  /** The last tip stays while it fades out. */
  const tip = useRef('');
  if (engine.tip) tip.current = engine.tip;
  const other = p.maps.filter((m) => m.toLowerCase() !== engine.file.path.toLowerCase());
  useEffect(() => {
    // In braces: scrolling returns a promise since Chromium 14x, which React would call as a clean-up.
    dock.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [engine.tool]);
  return (
    <>
      <div className="map-top">
        {engine.trail.length > 0 && (
          <nav className="map-crumbs" aria-label="Maps you came through">
            {engine.trail.map((s, i) => (
              <React.Fragment key={s.path}>
                <button onClick={() => void engine.back(i)}>{mapName(s.path)}</button>
                <ChevronRight size={14} aria-hidden="true" />
              </React.Fragment>
            ))}
            <b aria-current="page">{mapName(engine.file.path)}</b>
          </nav>
        )}
        <MapSearch engine={engine} notes={notes} index={p.index} />
        <span className="map-gap" />
        <div className="map-buttons">
          {!readOnly && (
            <>
              <button className="icon-btn" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!engine.file.canUndo || engine.thrown} onClick={() => engine.undo()}><Undo2 size={17} /></button>
              <button className="icon-btn" title="Redo (Ctrl+Y)" aria-label="Redo" disabled={!engine.file.canRedo || engine.thrown} onClick={() => engine.redo()}><Redo2 size={17} /></button>
            </>
          )}
          <button className={`icon-btn${noBorders ? '' : ' active'}`} title={noBorders ? 'Show borders' : 'Hide borders'} aria-label="Borders" aria-pressed={!noBorders} onClick={() => mapPrefs.setBorders(noBorders)}><SquareDashed size={16} /></button>
          <button className={`icon-btn${worldTime.shown ? ' active' : ''}`} title="Time scale: see and change the map in any year" aria-label="Time scale" aria-pressed={worldTime.shown} onClick={() => worldTime.show(!worldTime.shown)}><Clock size={16} /></button>
          <button className="icon-btn" title="Note about this map" aria-label="Note about this map" onClick={p.onAbout}><NotebookText size={16} /></button>
          {!readOnly && <button className={`icon-btn${setup ? ' active' : ''}`} title="Paper, shadows and more" aria-label="Map settings" aria-pressed={setup} disabled={engine.busy} onClick={() => engine.openSetup(!setup)}><Settings2 size={16} /></button>}
          <button className="icon-btn" title="Whole map (0)" aria-label="Whole map" onClick={() => engine.whole()}><Maximize size={16} /></button>
          <button className="icon-btn" title="Save as a picture" aria-label="Save as a picture" disabled={p.saving !== null} onClick={p.onPicture}><ImageDown size={17} /></button>
        </div>
      </div>
      <div className="map-tip" role="status" data-on={Boolean(engine.tip) || p.saving !== null}>
        {p.saving !== null ? `Drawing ${engine.doc.w} × ${engine.doc.h}… ${Math.round(p.saving * 100)}%` : tip.current}
      </div>
      {need.length > 0 && !p.hidePacks && (
        <div className="map-need">
          <span>This map uses stamps from {need.map((q) => q.name).join(', ')}. Until you download {need.length > 1 ? 'them' : 'it'}, pale ones stand in.</span>
          <button className="low-btn" disabled={need.every((q) => stamps.states.find((s) => s.id === q.id)?.busy)} onClick={() => need.forEach((q) => void window.osmium.downloadMapPack(q.id))}><Download size={14} /> Download</button>
          <button className="icon-btn" aria-label="Not now" title="Not now" onClick={p.onHidePacks}><X size={15} /></button>
        </div>
      )}
      {p.children}
      {!engine.busy && setup && !readOnly && (
        <aside className="map-panel" aria-label="Map settings" data-tool="setup">
          <MapSetup engine={engine} notes={notes} onAbout={p.onAbout} onToast={p.onToast} />
        </aside>
      )}
      {!engine.busy && engine.tool !== 'look' && (
        <aside className="map-panel" aria-label="Tool settings" data-tool={engine.tool}>
          <MapPanel engine={engine} notes={notes} maps={other} onOpenNote={p.onOpenNote} onNewMap={p.onNewMap} onCreateNote={p.onCreateNote} onAddStamps={p.onAddStamps} />
        </aside>
      )}
      {engine.card && !engine.busy && <MapCard key={cardKey(engine.card)} {...{ engine, readOnly, notes, onOpenNote: p.onOpenNote }} card={engine.card} />}
      {worldTime.shown && <TimeBar className="in-map" marks={engine.years} edits={!readOnly} />}
      {!readOnly && (
        <div className="map-dock" role="toolbar" aria-label="Map tools" ref={dock}>
          {TOOLS.map((t) => <button key={t.id} aria-pressed={engine.tool === t.id} title={`${t.name} (${t.key})`} disabled={engine.busy} onClick={() => engine.pick(t.id)}>{t.name}</button>)}
        </div>
      )}
    </>
  );
};
