import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { searchBook, type SheetHit } from '../../shared/sheet/grid';
import type { SheetBook } from '../../shared/sheet/model';
import { cellName, quoteSheet } from '../../shared/sheet/refs';
import type { SheetHost } from './univerHost';

export interface SheetFindHandle {
  open: () => void;
  /** Cells changed: what was found may be somewhere else. */
  changed: () => void;
}

interface Props {
  host: React.RefObject<SheetHost | null>;
  disabled: boolean;
}

/** Search in the sheet editor (0.41): all sheets of the file, by what the cells show. */
export const SheetFind = React.forwardRef<SheetFindHandle, Props>(({ host, disabled }, ref) => {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SheetHit[] | null>(null);
  const [at, setAt] = useState(-1);
  const [tabs, setTabs] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const book = useRef<SheetBook | null>(null);
  const state = useRef({ query, hits, at });
  state.current = { query, hits, at };
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const later = (run: () => void, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(run, ms);
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const show = (list: SheetHit[], i: number) => {
    setHits(list);
    setAt(list.length ? i : -1);
    const names = book.current?.tabs.map((t) => t.name) ?? [];
    setTabs(names);
    host.current?.mark(list.map((h) => ({ sheet: names[h.tab], r: h.r, c: h.c })), list.length ? i : -1);
  };
  const search = (text: string, go = true) => {
    if (!text.trim()) {
      setHits(null);
      setAt(-1);
      host.current?.mark([], -1);
      return;
    }
    book.current ??= host.current?.read() ?? null;
    if (!book.current) return;
    const list = searchBook(book.current, text);
    if (!go) return show(list, Math.min(Math.max(0, state.current.at), list.length - 1));
    // From the selected cell on, then around.
    const from = host.current?.place();
    const tab = book.current.tabs.findIndex((t) => t.name === from?.sheet);
    const near = from ? list.findIndex((h) => h.tab > tab || (h.tab === tab && (h.r > from.r || (h.r === from.r && h.c >= from.c)))) : 0;
    show(list, Math.max(0, near));
  };
  const step = (by: number) => {
    const { hits: list, at: i } = state.current;
    if (!list?.length) return search(query);
    show(list, (i + by + list.length) % list.length);
  };
  const close = () => {
    setQuery('');
    search('');
    host.current?.focus();
  };
  useImperativeHandle(ref, () => ({
    open: () => {
      input.current?.focus();
      input.current?.select();
    },
    changed: () => {
      book.current = null;
      if (state.current.query.trim()) later(() => search(state.current.query, false), 700);
    },
  }));

  const hit = hits?.[at];
  return (
    <div className="sheet-search" role="search">
      <label title="Search all sheets of this file (Ctrl+F)">
        <Search size={14} aria-hidden />
        <input
          ref={input}
          value={query}
          disabled={disabled}
          placeholder="Search"
          aria-label="Search this file"
          spellCheck={false}
          onChange={(e) => {
            const text = e.target.value;
            setQuery(text);
            later(() => search(text), 160);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              step(e.shiftKey ? -1 : 1);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              close();
            } else if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
          }}
        />
        <span role="status">
          {hits && (hits.length ? `${at + 1} of ${hits.length >= 2000 ? '2000+' : hits.length}` : 'No results')}
          {hit && tabs.length > 1 && <small>{`${quoteSheet(tabs[hit.tab])}!${cellName(hit.r, hit.c)}`}</small>}
        </span>
      </label>
      {query && (
        <>
          <button className="icon-btn" title="Previous result (Shift+Enter)" aria-label="Previous result" disabled={!hits?.length} onClick={() => step(-1)}><ChevronUp size={15} /></button>
          <button className="icon-btn" title="Next result (Enter)" aria-label="Next result" disabled={!hits?.length} onClick={() => step(1)}><ChevronDown size={15} /></button>
          <button className="icon-btn" title="Clear the search (Esc)" aria-label="Clear the search" onClick={close}><X size={14} /></button>
        </>
      )}
    </div>
  );
});
SheetFind.displayName = 'SheetFind';
