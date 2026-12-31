import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, FolderOpen, GripVertical } from 'lucide-react';
import { PAGE_SIZES, type ExportFormat, type ExportLook, type PageSize } from '../../shared/export/book';
import type { ExportPreset } from '../../shared/mcp';
import type { ParsedNote, VaultEntry } from '../../shared/types';
import { stripMdExtension } from '../../shared/constants';
import { FontPicker } from '../components/Common/FontPicker';
import { resolveFont } from '../../shared/fonts';
import { exportItems, type ExportItem } from './exportList';
import { ExportCancelled, Exporter, lookFont, type ExportSettings } from './makeExport';
import { errorText, ExportPreview } from './ExportPreview';
import './export.css';

const FORMATS: Array<[ExportFormat, string, string]> = [
  ['pdf', 'PDF', 'To print or send. Looks the same everywhere.'],
  ['docx', 'Word', 'To edit further, or for an editor or publisher.'],
  ['epub', 'EPUB', 'For e-readers and book shops.'],
  ['html', 'Web page', 'One file that opens in any browser.'],
];
const LOOKS: Array<[ExportLook, string, string]> = [
  ['document', 'Document', 'Headings on the left, space between paragraphs'],
  ['novel', 'Novel', 'Centered chapter titles, indented paragraphs'],
  ['manuscript', 'Manuscript', 'Double spacing, as publishers ask for'],
];
/** What the preview can't show exactly. */
const HINTS: Record<ExportFormat, string> = {
  pdf: '',
  docx: 'Word may break lines and pages a little differently.',
  epub: 'E-readers make their own pages, in the size and font their reader has chosen.',
  html: 'A web page is one long page. Each step here is one screen.',
};
/** With more notes than this, the preview waits until it is asked for. */
const MANY = 150;
/** Narrower windows show either the settings or the preview. */
const ROOMY = '(min-width: 1100px)';

type Choices = Omit<ExportSettings, 'title'>;
const STORE = 'osmium.export';
const DEFAULTS: Choices = { format: 'pdf', author: '', look: 'document', page: 'A4', font: '', size: 11, titlePage: false, contents: false, breaks: true, parts: true, leaveOutTags: true };

function remembered(): Partial<Choices> {
  try {
    const o = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(o).filter(([k, v]) => k in DEFAULTS && typeof v === typeof DEFAULTS[k as keyof Choices]));
  } catch {
    return {};
  }
}

/** The notes in their order. Drawn again only when that changes: it can have thousands of rows. */
const Order = React.memo<{ items: ExportItem[]; out: ReadonlySet<string>; locked: boolean; onToggle: (i: ExportItem) => void; onMove: (path: string, to: number) => void }>(({ items, out, locked, onToggle, onMove }) => {
  const [dragged, setDragged] = useState<string | null>(null);
  return (
    <ul className="export-list" aria-label="Notes, in order">
      {items.map((i, at) => (
        <li
          key={i.path}
          className={`${i.part ? 'part' : ''} ${dragged === i.path ? 'dragged' : ''}`}
          style={{ paddingLeft: 6 + Math.min(4, i.level - 1) * 14 }}
          draggable={!locked}
          onDragStart={(e) => { setDragged(i.path); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', i.title); }}
          onDragOver={(e) => { if (dragged) { e.preventDefault(); if (dragged !== i.path) onMove(dragged, at); } }}
          onDrop={(e) => e.preventDefault()}
          onDragEnd={() => setDragged(null)}
        >
          <GripVertical size={14} aria-hidden="true" />
          <label title={i.path}>
            <input type="checkbox" checked={!out.has(i.path)} disabled={locked} onChange={() => onToggle(i)} />
            <span>{i.title}</span>
          </label>
          <button type="button" className="icon-btn" aria-label={`Move ${i.title} up`} disabled={locked || at === 0} onClick={() => onMove(i.path, at - 1)}><ArrowUp size={13} /></button>
          <button type="button" className="icon-btn" aria-label={`Move ${i.title} down`} disabled={locked || at === items.length - 1} onClick={() => onMove(i.path, at + 1)}><ArrowDown size={13} /></button>
        </li>
      ))}
    </ul>
  );
});

/** Choose what to export and how it should look (0.32). */
export const ExportDialog: React.FC<{
  preset: ExportPreset;
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  vaultName: string;
  author: string;
  /** Writes what is still being typed. */
  onFlush: () => Promise<void>;
  onClose: () => void;
}> = ({ preset, entries, notes, vaultName, author, onFlush, onClose }) => {
  const [scope, setScope] = useState(preset.scope);
  const [s, setS] = useState<Choices>(() => {
    const own = remembered();
    const many = exportItems(entries, preset.scope, false).length > 1 || (preset.paths?.length ?? 0) > 1;
    const { scope: _s, paths: _p, title: _t, titles: _n, cover: _c, ...given } = preset;
    return { ...DEFAULTS, ...own, author: own.author || author, titlePage: many, contents: many, ...Object.fromEntries(Object.entries(given).filter(([, v]) => v !== undefined)) };
  });
  const set = (part: Partial<Choices>) => setS((o) => ({ ...o, ...part }));
  const nameOf = (sc: string) => (sc === '' ? vaultName : stripMdExtension(sc.split('/').pop()!));
  const [title, setTitle] = useState<string | null>(preset.title ?? null);
  const [order, setOrder] = useState<ExportItem[] | null>(null);
  const [out, setOut] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<{ share: number; text: string } | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<{ name: string; skipped: string[] } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const [big, setBig] = useState(false);
  const [roomy, setRoomy] = useState(() => window.matchMedia(ROOMY).matches);
  useEffect(() => {
    const m = window.matchMedia(ROOMY);
    const on = () => setRoomy(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  // What is still being typed is written first; then notes are read once and kept until the vault changes.
  const flushed = useRef<Promise<void> | null>(null);
  const exporter = useMemo(() => new Exporter({ entries, notes }), [entries, notes]);
  const [version, setVersion] = useState(0);
  useEffect(() => setVersion((v) => v + 1), [exporter]);

  const standard = useMemo<ExportItem[]>(() => {
    if (!preset.paths?.length || scope !== preset.scope) return exportItems(entries, scope, s.parts);
    // Notes that Claude picked, in the order it gave
    return preset.paths.flatMap((p) => exportItems(entries, p, s.parts)).map((i) => (preset.titles?.[i.path] ? { ...i, title: preset.titles[i.path] } : i));
  }, [entries, scope, s.parts, preset]);
  const items = order ?? standard;
  useEffect(() => setOrder(null), [scope, s.parts]);
  const chosen = items.filter((i) => !out.has(i.path));
  const count = chosen.filter((i) => !i.part).length;

  // This note, the folders around it, the whole vault
  const scopes = useMemo(() => {
    const list = [preset.scope];
    let p = preset.scope;
    while (p.includes('/')) list.push((p = p.slice(0, p.lastIndexOf('/'))));
    if (preset.scope !== '') list.push('');
    return list;
  }, [preset.scope]);
  const labelOf = (sc: string) =>
    preset.titles && sc === preset.scope ? `The book “${preset.title}”` : preset.paths?.length && sc === preset.scope ? `${preset.paths.length} chosen notes` : sc === '' ? 'The whole vault' : entries.find((e) => e.path === sc)?.kind === 'folder' || !/\.md$/i.test(sc) ? `The folder “${nameOf(sc)}”` : `The note “${nameOf(sc)}”`;

  const now = useRef({ items, out });
  now.current = { items, out };
  const move = useCallback((path: string, to: number) => {
    const { items } = now.current;
    const from = items.findIndex((i) => i.path === path);
    if (from < 0 || to < 0 || to >= items.length || to === from) return;
    const next = [...items];
    next.splice(to, 0, ...next.splice(from, 1));
    setOrder(next);
  }, []);
  const toggle = useCallback((item: ExportItem) => {
    const { items, out } = now.current;
    const next = new Set(out);
    // A folder takes its notes along.
    const all = item.part ? items.filter((i) => i.path === item.path || i.path.startsWith(`${item.path}/`)) : [item];
    const off = !next.has(item.path);
    for (const i of all) off ? next.add(i.path) : next.delete(i.path);
    setOut(next);
  }, []);

  const name = (title ?? nameOf(scope)).trim() || nameOf(scope);
  const settings: ExportSettings = { ...s, title: name, cover: preset.cover };
  const what = useMemo(() => JSON.stringify([version, s, name, chosen.map((i) => [i.path, i.title])]), [version, s, name, items, out]);
  const close = () => {
    abort.current?.abort();
    onClose();
  };
  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !count) return;
    setError('');
    setSaved(null);
    setBusy({ share: 0, text: 'Reading the notes' });
    const { titlePage: _a, contents: _b, ...keep } = s;
    try {
      localStorage.setItem(STORE, JSON.stringify(keep));
    } catch {
      /* the choices aren't remembered */
    }
    const ctl = new AbortController();
    abort.current = ctl;
    let shown = 0;
    const progress = (share: number, text: string) => {
      if (share < 0.8 && performance.now() - shown < 120) return;
      shown = performance.now();
      setBusy({ share, text });
    };
    try {
      await (flushed.current ??= onFlush());
      const { bytes, skipped } = await exporter.make(chosen, settings, false, progress, ctl.signal);
      setBusy({ share: 1, text: 'Choose where to save it' });
      const file = await window.osmium.saveDocument(name, bytes, s.format);
      if (file) setSaved({ name: file, skipped });
    } catch (err) {
      if (!(err instanceof ExportCancelled)) setError(errorText(err));
    } finally {
      abort.current = null;
      setBusy(null);
    }
  };

  const fixed = s.look === 'manuscript';
  return (
    <div className="modal-backdrop" onClick={busy ? undefined : close}>
      <form
        className={`modal-card export${big ? ' big' : roomy ? ' roomy' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Export"
        onClick={(e) => e.stopPropagation()}
        onSubmit={run}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape' && !e.defaultPrevented) big ? setBig(false) : close();
        }}
      >
        <div className="export-form">
          <h2>Export</h2>
          <div className="export-cards" role="radiogroup" aria-label="Format">
            {FORMATS.map(([id, name, text], i) => (
              <button key={id} type="button" role="radio" aria-checked={s.format === id} autoFocus={i === 0} onClick={() => set({ format: id })}>
                <b>{name}</b>
                <small>{text}</small>
              </button>
            ))}
          </div>
          <div className="export-two">
            <label className="export-field">
              <span>Title</span>
              <input className="low-input" value={title ?? nameOf(scope)} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="export-field">
              <span>Author</span>
              <input className="low-input" value={s.author} maxLength={200} onChange={(e) => set({ author: e.target.value })} />
            </label>
          </div>
          <div className="export-field">
            <span>Look</span>
            <div className="export-looks" role="radiogroup" aria-label="Look">
              {LOOKS.map(([id, name, text]) => (
                <button key={id} type="button" role="radio" aria-checked={s.look === id} title={text} onClick={() => set({ look: id })}>
                  <span className={`export-page ${id}`} aria-hidden="true" style={{ fontFamily: lookFont(id, s.font)?.stack ?? "'Times New Roman', serif" }}>
                    <b>The Harbor</b>
                    <i>The lamps were lit before the ships came in, and nobody asked why.</i>
                    <i>Aria counted them twice. One was missing.</i>
                    <i>She said nothing until the tide had turned.</i>
                  </span>
                  {name}
                </button>
              ))}
            </div>
          </div>
          <div className="export-row">
            {(s.format === 'pdf' || s.format === 'docx') && (
              <label className="export-field">
                <span>Page</span>
                <select className="low-input" value={s.page} onChange={(e) => set({ page: e.target.value as PageSize })}>
                  {s.layout && <option value="book">The book’s own, {s.layout.paper === 'Custom' ? `${s.layout.w} × ${s.layout.h} mm` : s.layout.paper}</option>}
                  {Object.entries(PAGE_SIZES).map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}
                </select>
              </label>
            )}
            <div className="export-field">
              <span>Font</span>
              {fixed ? <span className="export-fixed">Times New Roman</span> : <FontPicker align="left" value={resolveFont(s.font)} defaultLabel={lookFont(s.look, '')?.family ?? ''} onChange={(f) => set({ font: f?.id ?? '' })} />}
            </div>
            <label className="export-field">
              <span>Text size</span>
              <select className="low-input" value={s.size} onChange={(e) => set({ size: Number(e.target.value) })}>
                {[...new Set([9, 10, 11, 12, 13, 14, 16, s.size])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n} pt</option>)}
              </select>
            </label>
          </div>
        </div>
        <div className="export-side">
          <label className="export-field">
            <span>What to export</span>
            <select className="low-input" value={scope} onChange={(e) => { setScope(e.target.value); setOut(new Set()); const many = exportItems(entries, e.target.value, false).length > 1; set({ titlePage: many, contents: many }); }}>
              {scopes.map((sc) => <option key={sc} value={sc}>{labelOf(sc)}</option>)}
            </select>
          </label>
          {items.length > 1 && <Order items={items} out={out} locked={Boolean(busy)} onToggle={toggle} onMove={move} />}
          <div className="export-checks">
            <label><input type="checkbox" checked={s.titlePage} onChange={(e) => set({ titlePage: e.target.checked })} />Title page</label>
            <label><input type="checkbox" checked={s.contents} onChange={(e) => set({ contents: e.target.checked })} />Contents</label>
            {items.length > 1 && s.format !== 'epub' && s.format !== 'html' && <label><input type="checkbox" checked={s.breaks} onChange={(e) => set({ breaks: e.target.checked })} />Each note on a new page</label>}
            {scope !== '' && !entries.some((e) => e.kind === 'folder' && e.path.startsWith(`${scope}/`)) ? null : <label><input type="checkbox" checked={s.parts} onChange={(e) => set({ parts: e.target.checked })} />Folders as parts</label>}
            <label><input type="checkbox" checked={s.leaveOutTags} onChange={(e) => set({ leaveOutTags: e.target.checked })} />Leave out #tags</label>
          </div>
          <div className="export-end" aria-live="polite">
            {busy ? (
              <div className="export-busy">
                <progress max={1} value={busy.share} aria-label="Export" />
                <span>{busy.text}</span>
              </div>
            ) : saved ? (
              <p>
                Saved as <b>{saved.name}</b>.
                {saved.skipped.length > 0 && ` Not included, because they could not be read: ${saved.skipped.slice(0, 5).join(', ')}${saved.skipped.length > 5 ? '…' : ''}`}{' '}
                <button type="button" className="low-btn" onClick={() => void window.osmium.showExport()}><FolderOpen size={14} /> Show in folder</button>
              </p>
            ) : error ? (
              <p className="nd-error" role="alert">{error}</p>
            ) : (
              <p>{count === 0 ? 'Tick at least one note.' : count === 1 ? 'One note. Maps, sheets and pictures in it come along.' : `${count} notes. Links between them keep working.`}</p>
            )}
            <div className="export-buttons">
              <button type="button" className="low-btn" onClick={busy ? () => abort.current?.abort() : close}>{busy ? 'Stop' : saved ? 'Done' : 'Cancel'}</button>
              {!roomy && !busy && <button type="button" className="low-btn" disabled={!count} onClick={() => setBig(true)}><Eye size={15} /> Preview</button>}
              <button type="submit" className="low-btn primary" disabled={Boolean(busy) || !count}>{busy ? 'Exporting…' : saved ? 'Export again' : 'Export'}</button>
            </div>
          </div>
        </div>
        {(roomy || big) && count > 0 && (
          <ExportPreview
            what={what}
            scope={scope}
            make={async (progress, signal) => {
              await (flushed.current ??= onFlush());
              return exporter.make(chosen, settings, true, progress, signal);
            }}
            large={count > MANY ? count : null}
            paused={busy !== null}
            hint={HINTS[s.format]}
            big={big}
            onBig={setBig}
          />
        )}
      </form>
    </div>
  );
};
