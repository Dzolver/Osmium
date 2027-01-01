import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Check, Circle, Diamond, FileSpreadsheet, FileText, Frame, ImagePlus, LayoutTemplate, ListPlus, Network, RectangleHorizontal, Square, StickyNote, Type, UserRound,
} from 'lucide-react';
import { CANVAS_TEMPLATES, findElements, type CanvasElementId } from '../../../shared/canvas/canvasElements';
import { namesRelatives } from '../../../shared/canvas/family';
import type { ParsedNote, VaultEntry } from '../../../shared/types';
import { isSheetPath } from '../../../shared/sheet/model';
import { linkName } from '../Kanban/kanbanParts';

const PillIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <rect x="2" y="7" width="20" height="10" rx="5" />
  </svg>
);
const ICONS: Record<CanvasElementId, React.ComponentType<{ size?: number }>> = {
  person: UserRound, card: Square, step: RectangleHorizontal, decision: Diamond, pill: PillIcon, ellipse: Circle, sticky: StickyNote,
  plain: Type, group: Frame, file: FileText, sheet: FileSpreadsheet, map: Network, image: ImagePlus,
};

export interface BoardMenuState {
  /** `person`: the note of someone; `family`: whose family to build. */
  mode: 'elements' | 'file' | 'sheet' | 'map' | 'person' | 'family';
  /** Where it opens, in the stage. */
  x: number;
  y: number;
  /** Connects to something: no templates. */
  connect: boolean;
}

interface Props {
  state: BoardMenuState;
  stage: HTMLElement | null;
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  onElement: (id: CanvasElementId) => void;
  onTemplate: (id: string) => void;
  onNotes: (paths: string[]) => void;
  onClose: () => void;
}

/** The searchable list behind a right-click: elements and templates, or notes to choose from. */
export const BoardMenu: React.FC<Props> = ({ state, stage, entries, notes, onElement, onTemplate, onNotes, onClose }) => {
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const many = state.mode === 'map';
  const people = state.mode === 'person' || state.mode === 'family';

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (state.mode === 'elements') {
      const templates = state.connect
        ? []
        : CANVAS_TEMPLATES.filter((t) => !q || `template ${t.name} ${t.about}`.toLowerCase().includes(q));
      return [
        ...findElements(query).map((e) => ({ id: e.id as string, name: e.name, note: '', keyName: e.key, template: false })),
        ...templates.map((t) => ({ id: t.id, name: t.name, note: t.about, keyName: '', template: true })),
      ];
    }
    const words = q.split(/\s+/).filter(Boolean);
    const out: Array<{ id: string; name: string; note: string; keyName: string; template: boolean; rank: number }> = [];
    for (const e of entries) {
      if (state.mode === 'sheet' ? !isSheetPath(e.path) : e.kind !== 'markdown' && (many || people || (e.kind !== 'canvas' && e.kind !== 'kanban'))) continue;
      const name = notes[e.path]?.title || linkName(e.path);
      const lower = name.toLowerCase();
      if (!words.every((w) => lower.includes(w) || e.path.toLowerCase().includes(w))) continue;
      const folder = e.path.includes('/') ? e.path.slice(0, e.path.lastIndexOf('/')) : '';
      out.push({ id: e.path, name, note: folder, keyName: '', template: false, rank: (lower === q ? 0 : lower.startsWith(q) ? 1 : lower.includes(q) ? 2 : 3) + (state.mode === 'family' && !namesRelatives(notes[e.path]?.frontmatter) ? 4 : 0) });
    }
    return out.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name)).slice(0, 60);
  }, [state.mode, state.connect, query, entries, notes, many, people]);

  useEffect(() => setAt(0), [query, state.mode]);
  useEffect(() => input.current?.focus({ preventScroll: true }), [state]);
  useLayoutEffect(() => {
    const m = box.current;
    if (!m || !stage) return;
    m.style.left = `${Math.max(8, Math.min(stage.clientWidth - m.offsetWidth - 8, state.x))}px`;
    m.style.top = `${Math.max(8, Math.min(stage.clientHeight - m.offsetHeight - 8, state.y))}px`;
  }, [state, stage, picked, rows.length]);
  useEffect(() => {
    box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [at]);

  const choose = (i: number) => {
    const row = rows[i];
    if (!row) return;
    if (row.template) onTemplate(row.id);
    else if (state.mode === 'elements') onElement(row.id as CanvasElementId);
    else if (!many) onNotes([row.id]);
    else {
      setPicked((p) => (p.includes(row.id) ? p.filter((x) => x !== row.id) : [...p, row.id].slice(0, 50)));
      setQuery('');
      input.current?.focus();
    }
  };

  return (
    <div className="bd-menu" ref={box} role="dialog" aria-label={state.mode === 'elements' ? 'Add to the board' : 'Choose notes'} onPointerDown={(e) => e.stopPropagation()}>
      {many && picked.length > 0 && (
        <div className="bd-picked">
          {picked.map((p) => (
            <button key={p} title="Remove" onClick={() => setPicked((x) => x.filter((y) => y !== p))}>
              {notes[p]?.title || linkName(p)}
            </button>
          ))}
        </div>
      )}
      <input
        ref={input}
        className="low-input"
        role="combobox"
        aria-expanded="true"
        aria-controls="bd-menu-list"
        value={query}
        placeholder={state.mode === 'elements' ? (state.connect ? 'Add and connect…' : 'Add…') : many ? 'Choose one or more notes…' : state.mode === 'sheet' ? 'Choose a sheet…' : state.mode === 'family' ? 'Whose family?' : 'Choose a note…'}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
          else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (rows.length) setAt((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            // With notes chosen and nothing typed, Enter finishes.
            if (many && picked.length && !query.trim()) onNotes(picked);
            else choose(at);
          } else if (e.key === 'Backspace' && !query && picked.length) setPicked((p) => p.slice(0, -1));
        }}
      />
      <div className="bd-menu-list" id="bd-menu-list" role="listbox">
        {rows.map((r, i) => {
          const Icon = r.id === 'list' ? ListPlus : r.template ? LayoutTemplate : state.mode === 'elements' ? ICONS[r.id as CanvasElementId] : picked.includes(r.id) ? Check : state.mode === 'sheet' ? FileSpreadsheet : FileText;
          return (
            <React.Fragment key={`${r.template}${r.id}`}>
              {r.template && !rows[i - 1]?.template && <div className="bd-menu-head">Templates</div>}
              <button role="option" aria-selected={i === at} onPointerMove={() => i !== at && setAt(i)} onClick={() => choose(i)}>
                <Icon size={16} />
                <span>
                  {r.name}
                  {r.note && <small>{r.note}</small>}
                </span>
                {r.keyName && <kbd>{r.keyName}</kbd>}
              </button>
            </React.Fragment>
          );
        })}
        {rows.length === 0 && <p>{state.mode === 'sheet' && !query.trim() ? 'There are no sheets in this vault yet. Right-click the files to make one.' : `Nothing matches “${query.trim()}”.`}</p>}
      </div>
      {many && (
        <button className="low-btn primary" disabled={!picked.length} onClick={() => onNotes(picked)}>
          {picked.length > 1 ? `Map ${picked.length} notes together` : 'Map this note'}
        </button>
      )}
    </div>
  );
};
