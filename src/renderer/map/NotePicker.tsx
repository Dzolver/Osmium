import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { FilePlus, MapPin } from 'lucide-react';
import { matchesQuery } from '../../shared/indexing/queryFilter';
import type { ParsedNote } from '../../shared/types';
import { NOTE_DRAG } from './engine';

const ROW = 50;

/** Every note of the vault, searchable, to put on the map (0.30). Only the rows in view are built. */
export const NotePicker: React.FC<{
  notes: Record<string, ParsedNote>;
  onMap: ReadonlySet<string>;
  chosen: string | null;
  onChoose: (path: string | null) => void;
  onCreate: (title: string) => void;
}> = ({ notes, onMap, chosen, onChoose, onCreate }) => {
  const [query, setQuery] = useState('');
  const [only, setOnly] = useState<'all' | 'off'>('all');
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(320);
  const box = useRef<HTMLDivElement>(null);
  const q = useDeferredValue(query.trim());

  const list = useMemo(() => {
    let all = Object.values(notes);
    if (only === 'off') all = all.filter((n) => !onMap.has(n.path.toLowerCase()));
    if (!q) return all.sort((a, b) => b.modifiedAt - a.modifiedAt);
    const low = q.toLowerCase();
    if (/[:#]/.test(q)) all = all.filter((n) => matchesQuery({ path: n.path, title: n.title, tags: n.tags, frontmatter: n.frontmatter }, q));
    else {
      const words = low.split(/\s+/);
      all = all.filter((n) => {
        const text = `${n.title}\n${n.path}\n${n.aliases.join('\n')}\n${n.tags.join('\n')}`.toLowerCase();
        return words.every((w) => text.includes(w));
      });
    }
    // Titles that start with the text come first, then titles that hold it.
    const rank = (n: ParsedNote) => { const i = n.title.toLowerCase().indexOf(low); return i === 0 ? 0 : i > 0 ? 1 : 2; };
    return all.map((n) => ({ n, r: rank(n) })).sort((a, b) => a.r - b.r || a.n.title.localeCompare(b.n.title)).map((v) => v.n);
  }, [notes, only, onMap, q]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const size = new ResizeObserver(() => setHeight(el.clientHeight));
    size.observe(el);
    return () => size.disconnect();
  }, []);
  useEffect(() => {
    if (box.current) box.current.scrollTop = 0;
    setTop(0);
  }, [q, only]);

  const from = Math.max(0, Math.floor(top / ROW) - 4);
  const to = Math.min(list.length, Math.ceil((top + height) / ROW) + 4);
  return (
    <>
      <input
        className="low-input"
        type="search"
        placeholder="Find a note, #tag or folder:name"
        aria-label="Find a note"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="map-row">
        <button className={`low-btn map-chip ${only === 'off' ? 'on' : ''}`} aria-pressed={only === 'off'} onClick={() => setOnly((v) => (v === 'all' ? 'off' : 'all'))}>
          Not on this map
        </button>
        <span className="map-count">{list.length.toLocaleString()} {list.length === 1 ? 'note' : 'notes'}</span>
      </div>
      <div className="map-notes" ref={box} role="listbox" aria-label="Notes" onScroll={(e) => setTop(e.currentTarget.scrollTop)}>
        <div style={{ height: list.length * ROW, position: 'relative' }}>
          {list.slice(from, to).map((n, i) => {
            const folder = n.path.includes('/') ? n.path.slice(0, n.path.lastIndexOf('/')) : '';
            const here = onMap.has(n.path.toLowerCase());
            return (
              <button
                key={n.path}
                role="option"
                aria-selected={chosen === n.path}
                className="map-note"
                style={{ top: (from + i) * ROW, height: ROW - 4 }}
                draggable
                title={n.path}
                onDragStart={(e) => {
                  e.dataTransfer.setData(NOTE_DRAG, n.path);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onClick={() => onChoose(chosen === n.path ? null : n.path)}
              >
                <span>
                  <b>{n.title}</b>
                  <small>{[folder, ...n.tags.slice(0, 3).map((t) => `#${t}`)].filter(Boolean).join('  ') || 'No tags'}</small>
                </span>
                {here && <MapPin size={15} aria-label="On this map" />}
              </button>
            );
          })}
        </div>
      </div>
      <button className="low-btn" onClick={() => onCreate(query.trim())}>
        <FilePlus size={14} /> {query.trim() && !/[:#]/.test(query) ? `New note “${query.trim().slice(0, 30)}”` : 'New note'}
      </button>
    </>
  );
};
