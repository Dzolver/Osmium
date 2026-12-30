import React, { useEffect, useMemo, useRef, useState } from 'react';
import { languageChoices } from './highlight';

/** Pick the language of a code block; type to find one. */
export const LanguageMenu: React.FC<{ x: number; y: number; onPick: (info: string) => void; onClose: () => void }> = ({ x, y, onPick, onClose }) => {
  const [query, setQuery] = useState('');
  const [on, setOn] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const all = useMemo(languageChoices, []);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return all;
    const rank = (c: (typeof all)[number]) => (c.name.toLowerCase().startsWith(q) || c.info.startsWith(q) ? 0 : c.name.toLowerCase().includes(q) ? 1 : c.words?.includes(q) ? 2 : 3);
    return all.filter((c) => rank(c) < 3).sort((a, b) => rank(a) - rank(b));
  }, [all, query]);

  useEffect(() => {
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && close.current();
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, []);
  useEffect(() => {
    // In braces: scrolling returns a promise since Chromium 14x, which React would call as a clean-up.
    list.current?.querySelector('.is-on')?.scrollIntoView({ block: 'nearest' });
  }, [on, shown]);

  return (
    <div ref={box} className="context-menu code-menu" role="dialog" aria-label="Language of the code" style={{ left: Math.max(8, Math.min(x, window.innerWidth - 248)), top: Math.max(8, Math.min(y, window.innerHeight - 330)) }}>
      <input
        autoFocus
        type="text"
        value={query}
        placeholder="Find a language"
        aria-label="Find a language"
        spellCheck={false}
        onChange={(e) => {
          setQuery(e.target.value);
          setOn(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setOn((i) => Math.min(shown.length - 1, i + 1));
          else if (e.key === 'ArrowUp') setOn((i) => Math.max(0, i - 1));
          else if (e.key === 'Enter') shown[on] && onPick(shown[on].info);
          else if (e.key === 'Escape') onClose();
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      />
      <div ref={list} className="code-menu-list" role="listbox" aria-label="Languages">
        {shown.map((c, i) => (
          <button key={c.name} type="button" role="option" aria-selected={i === on} tabIndex={-1} className={`context-menu-item${i === on ? ' is-on' : ''}`} onPointerMove={() => setOn(i)} onClick={() => onPick(c.info)}>
            {c.name}
          </button>
        ))}
        {!shown.length && <p className="code-menu-none">No language with this name</p>}
      </div>
    </div>
  );
};
