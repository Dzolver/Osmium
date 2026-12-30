import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import {
  EMPTY_LIST, KIN_WORDS, LIST_VIEWS, listText, parseList, type Condition, type KinWord, type ListQuery, type PropOp, type Source,
} from '../../shared/autolist/query';
import { columnName, noteFinder, plainKey, runList } from '../../shared/autolist/run';
import { listMarkdown } from '../../shared/autolist/toMarkdown';
import { mapEnv } from '../map/mapEnv';
import { listEnv } from './listEnv';
import { listPanel } from './listPanel';

type Kind = 'member' | 'alive' | 'in' | KinWord | 'linksTo' | 'linkedFrom' | 'tag' | 'name' | 'prop';
const KINDS: Array<[Kind, string]> = [
  ['member', 'a member of'], ['alive', 'alive, or still there'], ['in', 'in the place'],
  ['child', 'a child of'], ['parent', 'a parent of'], ['partner', 'a partner of'], ['sibling', 'a brother or sister of'], ['descendant', 'a descendant of'], ['ancestor', 'an ancestor of'],
  ['linksTo', 'linking to'], ['linkedFrom', 'linked from'], ['tag', 'tagged'], ['name', 'named with'], ['prop', 'detail'],
];
const OPS: Array<[PropOp, string]> = [
  ['is', 'is'], ['is not', 'is not'], ['contains', 'contains'], ['does not contain', 'does not contain'], ['>', 'more than'], ['<', 'less than'], ['>=', 'at least'], ['<=', 'at most'],
  ['before', 'before'], ['after', 'after'], ['is set', 'is filled in'], ['is empty', 'is empty'],
];
const kindOf = (c: Condition): Kind => (c.t === 'kin' ? c.as : c.t);
const valueOf = (c: Condition): string => {
  switch (c.t) {
    case 'member': case 'kin': return c.of;
    case 'in': return c.place;
    case 'linksTo': case 'linkedFrom': return c.note;
    case 'alive': return c.when ?? '';
    case 'tag': return c.tag;
    case 'name': return c.text;
    case 'prop': return c.value;
  }
};
function make(kind: Kind, value: string, was?: Condition): Condition {
  const not = was?.not ? { not: true } : {};
  if ((KIN_WORDS as readonly string[]).includes(kind)) return { t: 'kin', as: kind as KinWord, of: value, ...not };
  switch (kind) {
    case 'member': return { t: 'member', of: value, ...not };
    case 'in': return { t: 'in', place: value, ...not };
    case 'linksTo': case 'linkedFrom': return { t: kind, note: value, ...not };
    case 'tag': return { t: 'tag', tag: value.replace(/^#/, '').replace(/\s+/g, '-'), ...not };
    case 'name': return { t: 'name', text: value, ...not };
    case 'prop': return { t: 'prop', key: was?.t === 'prop' ? was.key : 'status', op: was?.t === 'prop' ? was.op : 'is', value, ...not };
    default: return { t: 'alive', ...(value ? { when: value } : {}), ...not };
  }
}
/** Not filled in yet: left out of the list. */
const complete = (c: Condition) => c.t === 'alive' || (c.t === 'prop' ? Boolean(c.key && (c.value || c.op === 'is set' || c.op === 'is empty')) : Boolean(valueOf(c)));

const STARTS: Array<[string, (self: string | null) => ListQuery]> = [
  ['Living members of a group', (self) => ({ ...EMPTY_LIST, title: 'Living members', where: [{ t: 'member', of: self ? 'this' : '' }, { t: 'alive' }] })],
  ['Everyone in a place', (self) => ({ ...EMPTY_LIST, title: 'Who is here', where: [{ t: 'in', place: self ? 'this' : '' }] })],
  ['A family', (self) => ({ ...EMPTY_LIST, title: 'Descendants', where: [{ t: 'kin', as: 'descendant', of: self ? 'this' : '' }], sort: [{ key: 'start', desc: false }], show: ['life'] })],
  ['Changed lately', () => ({ ...EMPTY_LIST, title: 'Changed lately', sort: [{ key: 'changed', desc: true }], show: ['changed'], limit: 10 })],
];

/** An input that suggests names; only a few, so that very large vaults stay quick. */
const Suggest: React.FC<{ value: string; label: string; placeholder?: string; from: (q: string) => string[]; onChange: (v: string) => void }> = ({ value, label, placeholder, from, onChange }) => {
  const id = React.useId();
  const [on, setOn] = useState(false);
  const found = useMemo(() => (on ? from(value.trim().toLowerCase()) : []), [on, value, from]);
  return (
    <>
      <input className="low-input" list={id} aria-label={label} placeholder={placeholder} value={value} onFocus={() => setOn(true)} onBlur={() => setOn(false)} onChange={(e) => onChange(e.target.value)} />
      <datalist id={id}>{found.map((n) => <option key={n} value={n} />)}</datalist>
    </>
  );
};
const few = (all: Iterable<string>, q: string, n = 40): string[] => {
  const out: string[] = [];
  for (const s of all) if (!q || s.toLowerCase().includes(q)) if (out.push(s) >= n) break;
  return out;
};

export interface ListBuilderProps {
  /** The lines of the list that is changed; absent for a new one. */
  text?: string;
  notePath: string;
  onClose: () => void;
  onSave: (text: string) => void;
  /** Go to the lines of the list in the note. */
  onSource?: () => void;
  /** Put what the list shows now in its place. */
  onKeep?: (markdown: string) => void;
}

/** The form for a list that builds itself, with the list beside it (0.36). */
export const ListBuilder: React.FC<ListBuilderProps> = ({ text, notePath, onClose, onSave, onSource, onKeep }) => {
  const fresh = text === undefined;
  const [q, setQ] = useState<ListQuery>(() => (fresh ? { ...STARTS[0][1](notePath), where: [{ t: 'alive' }], title: undefined } : parseList(text).query));
  const [begun, setBegun] = useState(!fresh);
  const set = (change: Partial<ListQuery>) => {
    setBegun(true);
    setQ((was) => ({ ...was, ...change }));
  };
  const { notes, entries } = mapEnv.get();
  const known = useMemo(() => {
    const tags = new Map<string, number>();
    const keys = new Map<string, { name: string; n: number }>();
    for (const n of Object.values(notes)) {
      for (const t of n.tags) tags.set(t, (tags.get(t) ?? 0) + 1);
      for (const k of Object.keys(n.frontmatter ?? {})) {
        const p = plainKey(k);
        if (['tags', 'tag', 'aliases', 'alias', 'font', 'paper', 'ink', 'quill', 'start', 'end', 'cssclass', 'position'].includes(p)) continue;
        const was = keys.get(p);
        if (was) was.n++;
        else keys.set(p, { name: k.replace(/[_-]+/g, ' '), n: 1 });
      }
    }
    const byUse = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]).map(([t]) => t);
    return {
      tags: byUse(tags), keys: [...keys.values()].sort((a, b) => b.n - a.n).map((k) => k.name),
      folders: entries.filter((e) => e.kind === 'folder').map((e) => e.path), titles: Object.values(notes).map((n) => n.title).sort((a, b) => a.length - b.length),
    };
  }, [notes, entries]);
  const self = notes[notePath]?.title;
  const names = useMemo(() => (s: string) => few(known.titles, s), [known]);
  const tags = useMemo(() => (s: string) => few(known.tags.map((t) => `#${t}`), s), [known]);
  const folders = useMemo(() => (s: string) => few(known.folders, s), [known]);
  const keys = useMemo(() => (s: string) => few([...known.keys, 'start', 'end', 'age', 'words'], s), [known]);
  const fields = useMemo(() => (s: string) => few(['name', 'start', 'end', 'age', 'changed', 'created', 'words', 'folder', 'group', 'location', ...known.keys], s), [known]);
  const lines = listText({ ...q, where: q.where.filter(complete), from: q.from.filter((f) => (f.t === 'tag' ? f.tag : f.folder)) });

  const view = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      const p = listPanel({ text: lines, notePath, onOpen: () => undefined });
      end = p.dispose;
      view.current?.replaceChildren(p.el);
    }, 90);
    let end = () => undefined as void;
    return () => { clearTimeout(timer); end(); };
  }, [lines, notePath]);

  const from = (i: number, s: Source | null) => set({ from: s ? (i < q.from.length ? q.from.map((f, n) => (n === i ? s : f)) : [...q.from, s]) : q.from.filter((_f, n) => n !== i) });
  const where = (i: number, c: Condition | null) => set({ where: c ? q.where.map((w, n) => (n === i ? c : w)) : q.where.filter((_w, n) => n !== i) });
  const sort = q.sort[0] ?? { key: 'name', desc: false };
  const columns = ['life', 'age', 'start', 'end', 'group', 'location', 'tags', 'excerpt', ...known.keys.slice(0, 14)].filter((k, i, a) => a.findIndex((x) => plainKey(x) === plainKey(k)) === i);
  for (const s of q.show) if (!columns.some((c) => plainKey(c) === plainKey(s))) columns.push(s);
  const toggle = (k: string) => set({ show: q.show.some((s) => plainKey(s) === plainKey(k)) ? q.show.filter((s) => plainKey(s) !== plainKey(k)) : [...q.show, k] });

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="modal-card list-form"
        role="dialog"
        aria-modal="true"
        aria-label={fresh ? 'New list' : 'Change list'}
        onSubmit={(e) => { e.preventDefault(); onSave(lines); }}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') onClose(); }}
      >
        <div>
          <h2>{fresh ? 'A list that builds itself' : 'Change this list'}</h2>
          {fresh && !begun && (
            <section>
              <h3>Start with</h3>
              <div className="list-picks">{STARTS.map(([name, start]) => <button key={name} type="button" onClick={() => set(start(self ? 'this' : null))}>{name}</button>)}</div>
            </section>
          )}
          <section>
            <h3>Title</h3>
            <input className="low-input" autoFocus aria-label="Title" placeholder="None" maxLength={120} value={q.title ?? ''} onChange={(e) => set({ title: e.target.value || undefined })} />
          </section>
          <section>
            <h3>Look in</h3>
            {q.from.map((f, i) => (
              <div className="list-row" key={i}>
                <select className="low-input" aria-label="Where to look" value={f.t} onChange={(e) => from(i, e.target.value === 'tag' ? { t: 'tag', tag: '' } : { t: 'folder', folder: '' })}>
                  <option value="tag">Notes with the tag</option>
                  <option value="folder">Notes in the folder</option>
                </select>
                {f.t === 'tag' ? <Suggest label="Tag" placeholder="#character" value={f.tag && `#${f.tag}`} from={tags} onChange={(v) => from(i, { t: 'tag', tag: v.replace(/^#/, '').replace(/[\s,#]+/g, '-') })} />
                  : <Suggest label="Folder" value={f.folder} from={folders} onChange={(folder) => from(i, { t: 'folder', folder })} />}
                <button type="button" className="icon-btn" aria-label="Take away" title="Take away" onClick={() => from(i, null)}><X size={15} /></button>
              </div>
            ))}
            <button type="button" className="low-btn add" onClick={() => from(q.from.length, { t: 'tag', tag: '' })}><Plus size={14} /> {q.from.length ? 'Look here too' : 'All notes. Only some?'}</button>
          </section>
          <section>
            <h3>Show notes that are</h3>
            {q.where.map((c, i) => (
              <div className="list-row" key={i}>
                <select className="low-input" aria-label="Are or are not" value={c.not ? 'not' : ''} onChange={(e) => where(i, { ...c, not: e.target.value ? true : undefined })}>
                  <option value="">are</option>
                  <option value="not">are not</option>
                </select>
                <select className="low-input" aria-label="What" value={kindOf(c)} onChange={(e) => where(i, make(e.target.value as Kind, c.t === 'alive' || c.t === 'tag' || c.t === 'prop' || c.t === 'name' || ['alive', 'tag', 'prop', 'name'].includes(e.target.value) ? '' : valueOf(c), c))}>
                  {KINDS.map(([k, name]) => <option key={k} value={k}>{name}</option>)}
                </select>
                {c.t === 'prop' ? (
                  <>
                    <Suggest label="Detail" placeholder="role" value={c.key} from={keys} onChange={(key) => where(i, { ...c, key })} />
                    <select className="low-input" aria-label="Compare" value={c.op} onChange={(e) => where(i, { ...c, op: e.target.value as PropOp })}>{OPS.map(([o, name]) => <option key={o} value={o}>{name}</option>)}</select>
                    {c.op !== 'is set' && c.op !== 'is empty' && <input className="low-input" aria-label="Value" value={c.value} onChange={(e) => where(i, { ...c, value: e.target.value })} />}
                  </>
                ) : c.t === 'alive' ? (
                  <input className="low-input" aria-label="Year or era" placeholder="Now, or a year or era" value={c.when ?? ''} onChange={(e) => where(i, make('alive', e.target.value, c))} />
                ) : c.t === 'tag' ? (
                  <Suggest label="Tag" placeholder="#character" value={c.tag && `#${c.tag}`} from={tags} onChange={(v) => where(i, make('tag', v, c))} />
                ) : c.t === 'name' ? (
                  <input className="low-input" aria-label="Part of the name" value={c.text} onChange={(e) => where(i, make('name', e.target.value, c))} />
                ) : (
                  <>
                    {!/^this$/i.test(valueOf(c)) && <Suggest label="Note" placeholder="Name of a note" value={valueOf(c)} from={names} onChange={(v) => where(i, make(kindOf(c), v.replace(/[[\]]/g, ''), c))} />}
                    {self && <label><input type="checkbox" checked={/^this$/i.test(valueOf(c))} onChange={(e) => where(i, make(kindOf(c), e.target.checked ? 'this' : '', c))} /> this note</label>}
                  </>
                )}
                <button type="button" className="icon-btn" aria-label="Take away" title="Take away" onClick={() => where(i, null)}><X size={15} /></button>
              </div>
            ))}
            <div className="list-row">
              <button type="button" className="low-btn add" onClick={() => set({ where: [...q.where, { t: 'member', of: '' }] })}><Plus size={14} /> Add a condition</button>
              {q.where.length > 1 && (
                <select className="low-input" aria-label="How conditions count" value={q.match} onChange={(e) => set({ match: e.target.value as ListQuery['match'] })}>
                  <option value="all">All of these</option>
                  <option value="any">Any of these</option>
                </select>
              )}
            </div>
          </section>
          <section>
            <h3>Look</h3>
            <div className="list-picks" role="radiogroup" aria-label="Look">{LIST_VIEWS.map((v) => <button key={v.id} type="button" role="radio" aria-checked={q.as === v.id} onClick={() => set({ as: v.id })}>{v.name}</button>)}</div>
          </section>
          {q.as !== 'count' && q.as !== 'names' && (
            <section>
              <h3>Beside each name</h3>
              <div className="list-picks">{columns.map((k) => <button key={k} type="button" aria-pressed={q.show.some((s) => plainKey(s) === plainKey(k))} onClick={() => toggle(k)}>{columnName(k)}</button>)}</div>
            </section>
          )}
          {q.as !== 'count' && (
            <section>
              <h3>Order</h3>
              <div className="list-row">
                <Suggest label="Sort by" value={sort.key} from={fields} onChange={(key) => set({ sort: key && !(key === 'name' && !sort.desc) ? [{ key, desc: sort.desc }, ...q.sort.slice(1)] : [] })} />
                <select className="low-input" aria-label="Direction" value={sort.desc ? 'desc' : ''} onChange={(e) => set({ sort: [{ key: sort.key || 'name', desc: e.target.value !== '' }, ...q.sort.slice(1)] })}>
                  <option value="">A to Z, small to large</option>
                  <option value="desc">Z to A, large to small</option>
                </select>
              </div>
              <div className="list-row">
                <Suggest label="Group by" placeholder="Group by, for example faction" value={q.group ?? ''} from={fields} onChange={(v) => set({ group: v || undefined })} />
                <input className="low-input" inputMode="numeric" aria-label="At most" placeholder="No limit" value={q.limit ?? ''} onChange={(e) => { const n = parseInt(e.target.value, 10); set({ limit: n > 0 ? Math.min(n, 5000) : undefined }); }} />
              </div>
            </section>
          )}
        </div>
        <div>
          <h3>What it shows now</h3>
          <div className="list-view" ref={view} />
          <div className="list-end">
            {onSource && <button type="button" className="low-btn" onClick={onSource}>Edit as text</button>}
            {onKeep && <button type="button" className="low-btn" title="The list stops following the vault and becomes ordinary text" onClick={() => { const { query } = parseList(lines); onKeep(listMarkdown(query, runList(query, listEnv.get(notePath)), noteFinder(notes))); }}>Turn into text</button>}
            <button type="button" className="low-btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="low-btn primary">{fresh ? 'Insert' : 'Save'}</button>
          </div>
        </div>
      </form>
    </div>
  );
};
