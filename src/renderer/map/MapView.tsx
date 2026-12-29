import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronRight, Download, FileText, ImageDown, Maximize, Redo2, Undo2, X } from 'lucide-react';
import { mapName, pinNames } from '../../shared/map/locations';
import { isMapPath, type MapBorder, type MapPlace } from '../../shared/map/mapTypes';
import { missingPacks } from '../../shared/map/stamps';
import type { ParsedNote, UserProfile, VaultEntry, VaultSnapshot } from '../../shared/types';
import { useBoardPeers } from '../components/Canvas/boardPeers';
import { MapEngine, TOOLS, type Card } from './engine';
import { mapChanged } from './mapFile';
import { BorderColors, MapPanel, NameField } from './MapPanel';
import { NewMapDialog } from './NewMapDialog';
import { useStamps } from './PackList';
import type { MapView2D } from './paint';
import { stamps } from './stampStore';
import './map.css';

interface Props {
  path: string;
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  live: boolean;
  readOnly: boolean;
  profile: UserProfile | null;
  /** Show this note on the map; `at` changes with every request. */
  focus: { note: string; at: number } | null;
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

  const maps = useMemo(() => entries.filter((e) => e.kind === 'map').map((e) => e.path).sort((a, b) => a.localeCompare(b)), [entries]);
  const mapsKey = entries.filter((e) => e.kind === 'map').map((e) => `${e.path}:${e.modifiedAt}`).join('|');
  useEffect(() => {
    let on = true;
    void window.osmium.getMapIndex().then((all) => {
      if (on) names.current = new Map(all.map((m) => [m.path.toLowerCase(), m.names]));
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

  // Changes from outside: another program, Claude, or someone in a live session.
  useEffect(() => {
    const a = window.osmium.onVaultUpdated(({ events }) => {
      for (const ev of events) if (isMapPath(ev.path) && ev.eventType !== 'unlink') void mapChanged(ev.path);
    });
    const b = window.osmium.onSyncNoteTextUpdated(({ notePath, text }) => {
      if (isMapPath(notePath)) void mapChanged(notePath, text);
    });
    return () => { a(); b(); };
  }, []);

  useEffect(() => {
    if (!engine || !focus) return;
    const pin = engine.doc.notes.find((n) => n.file.toLowerCase() === focus.note.toLowerCase());
    if (!pin) return;
    engine.showPoint(pin.x, pin.y);
    engine.choose({ kind: 'pin', id: pin.id });
    engine.card = { kind: 'notes', pins: [pin.id], at: [pin.x, pin.y] };
    engine.emit();
  }, [engine, focus]);

  const createMap = useCallback(async (file: string, content: string) => {
    const dir = folderOf(engine?.file.path ?? path);
    const res = await window.osmium.createMap(dir ? `${dir}/${file}.osmap` : `${file}.osmap`, content);
    latest.current.onSnapshot(res.snapshot);
    return res.path;
  }, [engine, path]);

  const createNote = async (title: string): Promise<string | null> => {
    try {
      return await props.onCreateNote(title || 'New note', folderOf(here));
    } catch (err) {
      props.onToast(err instanceof Error ? err.message : 'The note could not be created.');
      return null;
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
    <div className="map-view">
      <div className="map-stage" ref={stage} />
      {!engine && !problem && <div className="map-wait">Opening the map…</div>}
      {problem && <div className="map-wait" role="alert">{problem}</div>}
      {engine && (
        <Overlay
          engine={engine}
          readOnly={readOnly}
          notes={notes}
          maps={maps}
          saving={saving}
          hidePacks={hidePacks}
          onHidePacks={() => setHidePacks(true)}
          onPicture={() => void savePicture()}
          onOpenNote={props.onOpenNote}
          onNewMap={setLinking}
          onCreateNote={createNote}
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
  saving: number | null;
  hidePacks: boolean;
  onHidePacks: () => void;
  onPicture: () => void;
  onOpenNote: (path: string) => void;
  onNewMap: (place: MapPlace) => void;
  onCreateNote: (title: string) => Promise<string | null>;
  children: React.ReactNode;
}

const Overlay: React.FC<OverlayProps> = (p) => {
  const { engine, readOnly, notes } = p;
  useSyncExternalStore(engine.subscribe, engine.getVersion);
  useStamps();
  const need = useMemo(() => missingPacks(engine.doc.stamps, stamps.here), [engine.doc.stamps, stamps.states]); // eslint-disable-line react-hooks/exhaustive-deps
  const dock = useRef<HTMLDivElement>(null);
  /** The last tip stays while it fades out. */
  const tip = useRef('');
  if (engine.tip) tip.current = engine.tip;
  const other = p.maps.filter((m) => m.toLowerCase() !== engine.file.path.toLowerCase());
  useEffect(() => dock.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }), [engine.tool]);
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
        <span className="map-gap" />
        <div className="map-buttons">
          {!readOnly && (
            <>
              <button className="icon-btn" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!engine.file.canUndo || engine.thrown} onClick={() => engine.undo()}><Undo2 size={17} /></button>
              <button className="icon-btn" title="Redo (Ctrl+Y)" aria-label="Redo" disabled={!engine.file.canRedo || engine.thrown} onClick={() => engine.redo()}><Redo2 size={17} /></button>
            </>
          )}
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
      {!engine.busy && engine.tool !== 'look' && (
        <aside className="map-panel" aria-label="Tool settings" data-tool={engine.tool}>
          <MapPanel engine={engine} notes={notes} maps={other} onOpenNote={p.onOpenNote} onNewMap={p.onNewMap} onCreateNote={p.onCreateNote} />
        </aside>
      )}
      {engine.card && !engine.busy && <MapCard key={`${engine.card.kind}:${'id' in engine.card ? engine.card.id : 'pin' in engine.card ? engine.card.pin : engine.card.pins.join()}`} {...p} card={engine.card} />}
      {!readOnly && (
        <div className="map-dock" role="toolbar" aria-label="Map tools" ref={dock}>
          {TOOLS.map((t) => <button key={t.id} aria-pressed={engine.tool === t.id} title={`${t.name} (${t.key})`} disabled={engine.busy} onClick={() => engine.pick(t.id)}>{t.name}</button>)}
        </div>
      )}
    </>
  );
};

/** What is at the point that was clicked, or a question about it. */
const MapCard: React.FC<OverlayProps & { card: NonNullable<Card> }> = ({ engine, readOnly, notes, card, onOpenNote }) => {
  const box = useRef<HTMLDivElement>(null);
  const [name, setName] = useState('');
  useLayoutEffect(() => {
    const el = box.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const put = () => {
      const [x, y] = engine.toScreen(...card.at);
      const right = x + 18 + el.offsetWidth < host.clientWidth - 10;
      el.style.left = `${Math.max(10, right ? x + 18 : x - 18 - el.offsetWidth)}px`;
      el.style.top = `${Math.max(56, Math.min(host.clientHeight - el.offsetHeight - 76, y - el.offsetHeight / 2))}px`;
    };
    put();
    const size = new ResizeObserver(put);
    size.observe(el);
    return () => size.disconnect();
  }, [engine, card]);
  const close = () => engine.closeCard();

  let body: React.ReactNode = null;
  if (card.kind === 'name') {
    const pin = engine.doc.notes.find((n) => n.id === card.pin);
    if (!pin) return null;
    const save = () => (name.trim() ? engine.nameSpot(pin.id, name.trim()) : close());
    body = (
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <h2>What is this place called?</h2>
        <p>There is no place or border here yet, so “{notes[pin.file]?.title ?? pin.file}” has no location of its own.</p>
        <input className="low-input" autoFocus aria-label="Name of the place" value={name} maxLength={80} placeholder="Name of the place" onChange={(e) => setName(e.target.value)} />
        <div className="map-row">
          <button type="submit" className="low-btn primary" disabled={!name.trim()}>Name it</button>
          <button type="button" className="low-btn" onClick={close}>Leave it open</button>
        </div>
      </form>
    );
  } else if (card.kind === 'border') {
    const b = engine.doc.borders.find((q) => q.id === card.id) as MapBorder | undefined;
    if (!b) return null;
    const inside = engine.doc.notes.filter((n) => pinNames(engine.doc, n).includes(b.name));
    body = engine.tool === 'borders' ? (
      <form onSubmit={(e) => { e.preventDefault(); close(); }}>
        <NameField label="Name of this area" value={b.name} autoFocus onSave={(v) => engine.updateBorder(b.id, { name: v })} />
        <BorderColors value={b.c} onPick={(c) => { engine.setOption('border', c); engine.updateBorder(b.id, { c }); }} />
        <div className="map-row">
          <button type="submit" className="low-btn primary">Done</button>
          <button type="button" className="low-btn" onClick={() => engine.removeBorder(b.id)}>Remove</button>
        </div>
      </form>
    ) : (
      <>
        <h2>{b.name}</h2>
        <p>{inside.length ? `${inside.length} ${inside.length === 1 ? 'note' : 'notes'} inside` : 'No notes inside yet.'}</p>
        <PinList pins={inside.slice(0, 30).map((n) => n.id)} {...{ engine, notes, readOnly, onOpenNote }} />
      </>
    );
  } else if (card.kind === 'place') {
    const q = engine.doc.places.find((x) => x.id === card.id);
    if (!q) return null;
    const pins = engine.doc.notes.filter((n) => n.place === q.id).map((n) => n.id);
    body = (
      <>
        <h2>{q.name}</h2>
        <small>{engine.whereIs({ x: q.x, y: q.y, place: q.id }).slice(0, -1).join(' › ')}</small>
        {pins.length ? <PinList pins={pins} {...{ engine, notes, readOnly, onOpenNote }} /> : <p>No notes here yet.</p>}
        {!readOnly && (
          <div className="map-row">
            <button className="low-btn" onClick={() => { engine.pick('notes'); engine.say(`Pick a note, then click ${q.name}.`, 8000); }}>Add a note</button>
            <button className="low-btn" onClick={() => { engine.pick('places'); engine.choose({ kind: 'place', id: q.id }); }}>Edit place</button>
          </div>
        )}
      </>
    );
  } else {
    const pins = card.pins.filter((id) => engine.doc.notes.some((n) => n.id === id));
    if (!pins.length) return null;
    const first = engine.doc.notes.find((n) => n.id === pins[0])!;
    body = (
      <>
        <small>{engine.whereIs(first).join(' › ')}</small>
        <PinList pins={pins} {...{ engine, notes, readOnly, onOpenNote }} />
      </>
    );
  }
  return (
    <div className="map-card" ref={box} role="dialog" aria-label="On the map" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); engine.focus(); } }}>
      <button className="icon-btn map-close" aria-label="Close" title="Close" onClick={close}><X size={15} /></button>
      {body}
    </div>
  );
};

const PinList: React.FC<{ engine: MapEngine; pins: string[]; notes: Record<string, ParsedNote>; readOnly: boolean; onOpenNote: (path: string) => void }> = ({ engine, pins, notes, readOnly, onOpenNote }) => (
  <div className="map-pins">
    {pins.map((id) => {
      const pin = engine.doc.notes.find((n) => n.id === id);
      if (!pin) return null;
      const note = notes[pin.file];
      return (
        <div key={id} className="map-pin">
          <button disabled={!note} title={pin.file} onClick={() => onOpenNote(pin.file)}>
            <FileText size={15} aria-hidden="true" />
            <span>
              <b>{note?.title ?? pin.file}</b>
              {note ? note.excerpt && <small>{note.excerpt.slice(0, 120)}</small> : <small>This note isn’t in the vault.</small>}
            </span>
          </button>
          {!readOnly && <button className="icon-btn" aria-label={`Take ${note?.title ?? pin.file} off the map`} title="Take off the map" onClick={() => engine.removePin(id)}><X size={14} /></button>}
        </div>
      );
    })}
  </div>
);
