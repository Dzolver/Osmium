import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Map as MapIcon, MapPin, Search, SquareDashed, X } from 'lucide-react';
import type { MapIndexEntry, ParsedNote } from '../../shared/types';
import type { MapEngine } from './engine';

/** Something on a map, by name; for notes the name is their path. */
export interface MapSpot {
  kind: 'note' | 'place' | 'border';
  name: string;
}
interface Row {
  key: string;
  kind: 'note' | 'place' | 'border' | 'map';
  title: string;
  /** Worked out for the rows that are shown. */
  where: () => string;
  rank: number;
  go: () => void;
}
const MOST = 40;
const ICONS = { note: FileText, place: MapPin, border: SquareDashed, map: MapIcon };

/** Find a note, place or border on this map or any other, and go there (0.31). */
export const MapSearch: React.FC<{
  engine: MapEngine;
  notes: Record<string, ParsedNote>;
  index: readonly MapIndexEntry[];
}> = ({ engine, notes, index }) => {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const { doc, file } = engine;
  const q = text.trim().toLowerCase();

  const rows = useMemo((): Row[] => {
    if (!open) return [];
    const words = q.split(/\s+/).filter(Boolean);
    const rank = (title: string, more = ''): number => {
      const low = title.toLowerCase();
      const all = `${low}\n${more.toLowerCase()}`;
      if (!words.every((w) => all.includes(w))) return -1;
      return low === q ? 0 : low.startsWith(q) ? 1 : low.includes(q) || words.every((w) => low.includes(w)) ? 2 : 7; // Only an alias or tag fits.
    };
    const out: Row[] = [];
    const add = (r: Omit<Row, 'rank'>, title: string, more = '', later = 0) => {
      const n = rank(title, more);
      if (n >= 0) out.push({ ...r, rank: n + later });
    };
    for (const p of doc.places)
      add({ key: p.id, kind: 'place', title: p.name, where: () => engine.whereIs({ x: p.at?.[0] ?? p.x, y: p.at?.[1] ?? p.y }).join(' › '), go: () => void engine.reveal({ kind: 'place', id: p.id }) }, p.name, '', q ? 0 : 4 - p.r);
    for (const b of doc.borders) add({ key: b.id, kind: 'border', title: b.name, where: () => 'Border', go: () => void engine.reveal({ kind: 'border', id: b.id }) }, b.name, '', q ? 0 : 1);
    if (q) {
      for (const n of doc.notes) {
        const note = notes[n.file];
        const title = note?.title ?? n.file;
        add({ key: n.id, kind: 'note', title, where: () => engine.whereIs(n).join(' › '), go: () => void engine.reveal({ kind: 'pin', id: n.id }) }, title, note ? `${note.aliases.join('\n')}\n${note.tags.join('\n')}` : '');
      }
      // Other maps come after this one.
      for (const m of index) {
        if (m.path.toLowerCase() === file.path.toLowerCase()) continue;
        const where = () => `Map: ${m.names.join(' › ')}`;
        const go = (what: MapSpot) => () => void engine.goTo(m.path, what);
        for (const p of m.places) add({ key: `${m.path}/p/${p}`, kind: 'place', title: p, where, go: go({ kind: 'place', name: p }) }, p, '', 4);
        for (const b of m.borders) add({ key: `${m.path}/b/${b}`, kind: 'border', title: b, where, go: go({ kind: 'border', name: b }) }, b, '', 4);
        for (const f of m.notes) {
          const note = notes[f];
          const title = note?.title ?? f;
          add({ key: `${m.path}/n/${f}`, kind: 'note', title, where, go: go({ kind: 'note', name: f }) }, title, note ? `${note.aliases.join('\n')}\n${note.tags.join('\n')}` : '', 4);
        }
      }
    }
    const seen = new Set<string>();
    return out
      .sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title))
      .filter((r) => !seen.has(r.key) && Boolean(seen.add(r.key)))
      .slice(0, MOST);
  }, [open, q, doc, file, notes, index, engine]);

  useEffect(() => setAt(0), [q]);
  useEffect(() => { box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [at]);
  // Ctrl+F anywhere on the map looks on the map.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = root.current?.closest('.map-view, .map-embed');
    if (!host) return;
    const find = (e: Event) => {
      const k = e as KeyboardEvent;
      if (!(k.ctrlKey || k.metaKey) || k.shiftKey || k.altKey || k.key.toLowerCase() !== 'f') return;
      k.preventDefault();
      k.stopPropagation();
      input.current?.focus();
      input.current?.select();
    };
    host.addEventListener('keydown', find);
    return () => host.removeEventListener('keydown', find);
  }, []);

  const pick = (r: Row | undefined) => {
    if (!r) return;
    setOpen(false);
    input.current?.blur();
    engine.focus();
    r.go();
  };
  return (
    <div className="map-search" ref={root} data-open={open} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <label>
        <Search size={15} aria-hidden="true" />
        <input
          ref={input}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls="map-found"
          aria-label="Find a note or place on the map"
          placeholder="Find a note or place"
          value={text}
          onFocus={() => setOpen(true)}
          onChange={(e) => { setText(e.target.value); setOpen(true); }}
          onKeyDown={(e) => {
            if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setAt((v) => Math.max(0, Math.min(rows.length - 1, v + (e.key === 'ArrowDown' ? 1 : -1))));
            } else if (e.key === 'Enter') pick(rows[at]);
            else if (e.key === 'Escape') {
              if (text) setText('');
              else { setOpen(false); engine.focus(); }
            }
          }}
        />
        {text && <button type="button" className="icon-btn" aria-label="Clear" title="Clear" onMouseDown={(e) => e.preventDefault()} onClick={() => { setText(''); input.current?.focus(); }}><X size={14} /></button>}
      </label>
      {open && (rows.length > 0 || q) && (
        <div className="map-found" id="map-found" role="listbox" ref={box}>
          {rows.map((r, i) => {
            const Icon = ICONS[r.kind];
            return (
              <button key={r.key} type="button" role="option" aria-selected={i === at} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)}>
                <Icon size={15} aria-hidden="true" />
                <span><b>{r.title}</b><small>{r.where()}</small></span>
              </button>
            );
          })}
          {!rows.length && <p>Nothing on your maps has this name.</p>}
        </div>
      )}
    </div>
  );
};
