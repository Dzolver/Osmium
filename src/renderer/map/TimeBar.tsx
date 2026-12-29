import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react';
import type { Timed } from '../../shared/map/mapTypes';
import { motionAllowed } from '../theme/motion';
import { eraAt, worldTime } from './worldTime';
import './timebar.css';

export const useWorldTime = (): number => useSyncExternalStore(worldTime.subscribe, worldTime.version);

/** The years the scale covers: the chronology, and everything recorded on the map. */
export function scaleOfTime(marks: readonly number[]): [number, number] {
  const r = worldTime.range;
  const all = [...(r ?? []), ...marks, ...(worldTime.year === null ? [] : [worldTime.year])];
  if (!all.length) return [0, 1000];
  const lo = all.reduce((a, b) => Math.min(a, b));
  const hi = all.reduce((a, b) => Math.max(a, b));
  return hi - lo >= 10 ? [lo, hi] : [Math.max(0, lo - 50), hi + 50];
}

/**
 * The time scale (0.34): one year for all maps, Strata and Chronology. `marks` are the years in which
 * something changes here; playing goes from one to the next.
 */
export const TimeBar: React.FC<{ marks: readonly number[]; edits?: boolean; className?: string }> = ({ marks, edits, className }) => {
  useWorldTime();
  const { year, playing } = worldTime;
  const [typed, setTyped] = useState<string | null>(null);
  const [lo, hi] = scaleOfTime(marks);
  const at = (y: number) => `${(Math.min(1, Math.max(0, (y - lo) / (hi - lo || 1))) * 100).toFixed(3)}%`;
  const now = year ?? hi;
  const before = [...marks].reverse().find((m) => m < now);
  const after = year === null ? undefined : marks.find((m) => m > now);
  const eras = useMemo(() => {
    const deep = worldTime.eras.reduce((n, e) => Math.max(n, e.depth), 0);
    return { deep, list: [...worldTime.eras].sort((a, b) => a.depth - b.depth || a.from - b.from) };
  }, [worldTime.eras]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (y: number | null) => {
    worldTime.play(false);
    worldTime.set(y);
  };
  usePlay(playing, marks, lo, hi);
  const enter = () => {
    if (typed === null) return;
    const n = parseInt(typed, 10);
    if (Number.isFinite(n)) go(n);
    setTyped(null);
  };
  const era = year === null ? undefined : eraAt(year);
  return (
    <section className={`time-bar${className ? ` ${className}` : ''}`} aria-label="Time scale" data-always={year === null}>
      <button className="icon-btn" title={playing ? 'Stop' : 'Play through the years'} aria-label={playing ? 'Stop' : 'Play through the years'} onClick={() => { if (!playing && (year === null || year >= hi)) worldTime.set(lo); worldTime.play(!playing); }}>
        {playing ? <Pause size={16} /> : <Play size={16} />}
      </button>
      <button className="icon-btn" title="Change before" aria-label="Change before" disabled={before === undefined} onClick={() => go(before!)}><ChevronLeft size={17} /></button>
      <button className="icon-btn" title="Next change" aria-label="Next change" disabled={after === undefined} onClick={() => go(after!)}><ChevronRight size={17} /></button>
      <div className="time-track">
        <div className="time-eras" aria-hidden="true">
          {eras.list.map((e, i) => (
            <i key={`${e.name}${i}`} title={e.name} data-odd={i % 2 === 1} className={era === e ? 'on' : ''} style={{ left: at(e.from), width: `calc(${at(e.to + 1)} - ${at(e.from)})`, top: `${(e.depth / (eras.deep + 1)) * 100}%`, height: `${100 / (eras.deep + 1)}%` }}>
              <span>{e.name}</span>
            </i>
          ))}
        </div>
        <div className="time-marks" aria-hidden="true">{marks.slice(0, 400).map((m) => <i key={m} style={{ left: at(m) }} />)}</div>
        <input
          type="range" min={lo} max={hi} step={1} value={now} aria-label="Year" aria-valuetext={year === null ? 'Always' : `${year}${era ? `, ${era.name}` : ''}`}
          onChange={(e) => go(Number(e.target.value))}
          onKeyDown={(e) => { if (e.key !== 'Tab' && !e.ctrlKey && !e.metaKey) e.stopPropagation(); }}
        />
      </div>
      <label className="time-year">
        <span className="time-era">{era?.name ?? (year === null ? '' : 'Year')}</span>
        <input
          className="low-input" inputMode="numeric" aria-label="Year" placeholder="Year" value={typed ?? (year === null ? '' : String(year))}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setTyped(e.target.value.replace(/\D/g, '').slice(0, 7))}
          onBlur={enter}
          onKeyDown={(e) => {
            if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
            if (e.key === 'Enter') enter();
            else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') (e.preventDefault(), setTyped(null), go(Math.max(0, now + (e.key === 'ArrowUp' ? 1 : -1))));
          }}
        />
      </label>
      <button className="low-btn time-always" aria-pressed={year === null} title={edits ? 'No year: you see the map as it is in the end, and what you change counts for all years' : 'No year: the maps as they are in the end'} onClick={() => go(null)}>Always</button>
      <button className="icon-btn" title="Close the time scale" aria-label="Close the time scale" onClick={() => worldTime.show(false)}><X size={15} /></button>
    </section>
  );
};

/** Years pass evenly, and stop for a moment where something changes. */
function usePlay(on: boolean, marks: readonly number[], lo: number, hi: number): void {
  const key = marks.join();
  useEffect(() => {
    if (!on || driver) return;
    const me = (driver = {});
    const stops = marks.filter((m) => m > lo);
    const rest = Math.min(1150, 24_000 / Math.max(1, stops.length));
    const speed = (hi - lo) / Math.min(14_000, Math.max(4000, stops.length * 900));
    let y = worldTime.year ?? lo;
    let then = performance.now();
    let hold = 0;
    const timer = window.setInterval(() => {
      const t = performance.now();
      const dt = t - then;
      then = t;
      if (t < hold) return;
      if (!motionAllowed()) {
        // From change to change, without the years between.
        const next = stops.find((m) => m > y) ?? hi;
        y = next;
        hold = t + 1500;
      } else {
        const next = stops.find((m) => m > y);
        y += speed * dt;
        if (next !== undefined && y >= next) {
          y = next;
          hold = t + rest;
        }
      }
      worldTime.set(Math.min(hi, y));
      if (y >= hi) worldTime.play(false);
    }, 40);
    return () => {
      clearInterval(timer);
      if (driver === me) driver = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, key, lo, hi]);
}
/** Several time scales can be in view; one of them moves the year. */
let driver: object | null = null;

/** From when until when something is there. Empty: always. */
export const TimeFields: React.FC<{ item: Timed; onChange: (t: { s?: number; e?: number }) => void }> = ({ item, onChange }) => {
  useWorldTime();
  if (!worldTime.shown && item.s === undefined && item.e === undefined) return null;
  const field = (k: 's' | 'e', label: string, empty: string) => <YearField key={`${k}${item[k] ?? ''}`} label={label} empty={empty} value={item[k]} onSave={(v) => onChange({ s: item.s, e: item.e, [k]: v })} />;
  return <div className="map-years">{field('s', 'From year', 'Always')}{field('e', 'Until year', 'Open')}</div>;
};
const YearField: React.FC<{ label: string; empty: string; value: number | undefined; onSave: (v: number | undefined) => void }> = ({ label, empty, value, onSave }) => {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  const save = () => {
    const v = text === '' ? undefined : parseInt(text, 10);
    if (v !== value) onSave(v);
  };
  return (
    <label className="map-field">
      <span>{label}</span>
      <input className="low-input" inputMode="numeric" placeholder={empty} value={text} onChange={(e) => setText(e.target.value.replace(/\D/g, '').slice(0, 7))} onBlur={save} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') save(); }} />
    </label>
  );
};
