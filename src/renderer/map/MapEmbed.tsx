import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronRight, Clock, ExternalLink, Map as MapIcon, Maximize, Pin, SquareDashed } from 'lucide-react';
import { mapName } from '../../shared/map/locations';
import type { MapIndexEntry } from '../../shared/types';
import type { SheetPanelOptions } from '../sheet/SheetPanel';
import { MapEngine } from './engine';
import { cardKey, MapCard } from './MapCard';
import { mapEnv } from './mapEnv';
import { mapArtReady } from './mapPicture';
import { mapPrefs } from './mapPrefs';
import { MapSearch } from './MapSearch';
import type { MapView2D } from './paint';
import { TimeBar } from './TimeBar';
import { worldTime } from './worldTime';
import './map.css';

interface Saved {
  view?: MapView2D;
  height?: number;
  /** The start in the link that it was moved away from. */
  from: string;
  at: number;
}
const KEY = 'osmium.map.embeds';
const MIN_H = 180;
const MAX_H = 1000;
const all = (): Record<string, Saved> => {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Saved>) ?? {};
  } catch {
    return {};
  }
};
function save(key: string, change: Partial<Saved>, from: string): void {
  try {
    const list = all();
    list[key] = { ...list[key], ...change, from, at: Date.now() };
    const keys = Object.keys(list);
    if (keys.length > 300) for (const k of keys.sort((a, b) => list[a].at - list[b].at).slice(0, keys.length - 300)) delete list[k];
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // The view is a convenience: without storage the link's own is shown.
  }
}
const clampH = (h: number) => Math.round(Math.min(MAX_H, Math.max(MIN_H, h)));

/** A map in a note: drag to move, scroll after a click, search, and travel into linked maps. */
const MapEmbed: React.FC<{ o: SheetPanelOptions }> = ({ o }) => {
  const { notes } = useSyncExternalStore(mapEnv.subscribe, mapEnv.get);
  const latest = useRef(o);
  latest.current = o;
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<MapEngine | null>(null);
  const [problem, setProblem] = useState('');
  const [seen, setSeen] = useState(false);
  const [index, setIndex] = useState<MapIndexEntry[]>([]);
  const names = useRef(new Map<string, string[]>());
  const key = `${o.path}\n${o.slot}`;
  const [height, setHeight] = useState(() => clampH(all()[key]?.height ?? 380));
  const sized = useRef(all()[key]?.height !== undefined);
  useSyncExternalStore(engine?.subscribe ?? nothing, engine?.getVersion ?? zero);

  // Maps further down a long note wait until they come near.
  useEffect(() => {
    const near = new IntersectionObserver((e) => { if (e.some((q) => q.isIntersecting)) setSeen(true); }, { rootMargin: '400px' });
    if (box.current) near.observe(box.current);
    return () => near.disconnect();
  }, []);

  useEffect(() => {
    const el = stage.current;
    if (!el || !seen) return;
    let e: MapEngine | null = null;
    let on = true;
    let timer = 0;
    const start = latest.current.target;
    void (async () => {
      try {
        const [, list] = await Promise.all([mapArtReady(), window.osmium.getMapIndex().catch(() => [])]);
        if (!on) return;
        names.current = new Map(list.map((m) => [m.path.toLowerCase(), m.names]));
        setIndex(list);
        e = new MapEngine(el, {
          live: false, readOnly: true, small: true,
          onSnapshot: () => undefined, onToast: () => undefined, onPointer: () => undefined, onTravel: () => undefined,
          prefix: (p) => names.current.get(p.toLowerCase()) ?? [mapName(p)],
          exists: (p) => mapEnv.get().entries.some((q) => q.path.toLowerCase() === p.toLowerCase()),
          // Scrolling the note goes on over a map that isn't being used.
          wheel: (w) => w.ctrlKey || w.metaKey || Boolean(box.current?.contains(document.activeElement)),
          onDoubleClick: () => latest.current.onOpen(e!.file.path),
        });
        const kept = all()[key];
        const view = kept?.from === start ? kept.view : undefined;
        await e.open(latest.current.path, view);
        if (!on) return;
        // As high as the whole map needs, until someone makes it another height.
        if (!sized.current && el.clientWidth) {
          setHeight(Math.min(620, clampH((el.clientWidth * e.doc.h) / e.doc.w)));
          await new Promise((r) => setTimeout(r, 40));
          if (!on) return;
        }
        if (!view && start) e.startAt(start);
        else if (!view) e.whole();
        e.onView(() => {
          clearTimeout(timer);
          timer = window.setTimeout(() => { if (e && !e.busy && !e.trail.length) save(key, { view: viewOf(e) }, latest.current.target); }, 400);
        });
        setEngine(e);
      } catch (err) {
        if (!on) return;
        e?.dispose();
        e = null;
        const text = err instanceof Error ? err.message : '';
        setProblem(/WebGL/.test(text) ? 'Maps need WebGL 2, which isn’t available on this computer.' : text || 'This map can’t be opened.');
      }
    })();
    return () => {
      on = false;
      clearTimeout(timer);
      e?.dispose();
      setEngine(null);
    };
  }, [seen, key]);

  // Someone wrote another start into the link.
  const before = useRef(o.target);
  useEffect(() => {
    if (before.current === o.target) return;
    before.current = o.target;
    if (engine && !engine.trail.length && engine.where !== o.target) engine.startAt(o.target);
  }, [engine, o.target]);

  const grip = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    const y = e.clientY;
    const h = height;
    let now = h;
    sized.current = true;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => setHeight((now = clampH(h + ev.clientY - y)));
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      save(key, { height: now, ...(engine && !engine.trail.length ? { view: viewOf(engine) } : {}) }, latest.current.target);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  const path = engine?.file.path ?? o.path;
  return (
    <div className="map-embed" ref={box} style={{ height }} role="region" aria-label={`Map: ${mapName(path)}`}>
      <div className="map-stage" ref={stage} />
      {!engine && <div className="map-wait">{problem || <span><MapIcon size={16} aria-hidden="true" /> {mapName(o.path)}</span>}</div>}
      {engine && (
        <>
          <div className="map-top">
            {engine.trail.length > 0 && (
              <nav className="map-crumbs" aria-label="Maps you came through">
                {engine.trail.map((s, i) => (
                  <React.Fragment key={s.path}>
                    <button type="button" onClick={() => void engine.back(i)}>{mapName(s.path)}</button>
                    <ChevronRight size={14} aria-hidden="true" />
                  </React.Fragment>
                ))}
                <b aria-current="page">{mapName(path)}</b>
              </nav>
            )}
            <MapSearch engine={engine} notes={notes} index={index} />
            <span className="map-gap" />
            <div className="map-buttons">
              {o.onSetDefault && !engine.trail.length && <button type="button" className="icon-btn" title="Everyone who opens this note starts at this view" aria-label="Start the note at this view" onClick={() => { const t = engine.where; save(key, { view: { ...engine.view } }, t); before.current = t; o.onSetDefault!(t); }}><Pin size={15} /></button>}
              <button type="button" className={`icon-btn${mapPrefs.borders ? ' active' : ''}`} title={mapPrefs.borders ? 'Hide borders' : 'Show borders'} aria-label="Borders" aria-pressed={mapPrefs.borders} onClick={() => mapPrefs.setBorders(!mapPrefs.borders)}><SquareDashed size={15} /></button>
              {(engine.years.length > 0 || worldTime.shown) && <button type="button" className={`icon-btn${worldTime.shown ? ' active' : ''}`} title="Time scale" aria-label="Time scale" aria-pressed={worldTime.shown} onClick={() => worldTime.show(!worldTime.shown)}><Clock size={15} /></button>}
              <button type="button" className="icon-btn" title="Whole map" aria-label="Whole map" onClick={() => engine.whole()}><Maximize size={15} /></button>
              <button type="button" className="icon-btn" title="Open the map (or double-click it)" aria-label="Open the map" onClick={() => o.onOpen(path)}><ExternalLink size={15} /></button>
            </div>
          </div>
          {worldTime.shown && <TimeBar className="in-map" marks={engine.years} />}
          {engine.card && !engine.busy && <MapCard key={cardKey(engine.card)} engine={engine} readOnly notes={notes} onOpenNote={o.onOpen} card={engine.card} />}
        </>
      )}
      <div className="map-grip" title="Drag to change the height" onPointerDown={grip} />
    </div>
  );
};
/** What to keep: nothing while the whole map is in view, so that it fits at any size. */
const viewOf = (e: MapEngine): MapView2D | undefined => (e.isWhole() ? undefined : { ...e.view });
const nothing = () => () => undefined;
const zero = () => 0;

export const renderMapEmbed = (o: SheetPanelOptions): React.ReactElement => <MapEmbed o={o} />;
