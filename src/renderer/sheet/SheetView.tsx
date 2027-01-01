import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FileSpreadsheet, FolderSearch, Link2 } from 'lucide-react';
import { getPosixBasename } from '../../shared/constants';
import { isTextSheet, type SheetBook, type SheetTab } from '../../shared/sheet/model';
import type { SheetEdits } from '../../shared/sheet/edits';
import { sheetLink } from '../../shared/sheet/links';
import type { UserProfile } from '../../shared/types';
import { useSheetPeers } from './sheetPeers';
import { holdSave, messageOf, onGoTo, openSheets, sheetSaved, sheetTask, takePlace, watchSheet, type SheetState } from './sheetStore';
import { SheetFind, type SheetFindHandle } from './SheetFind';
import type { SheetHost } from './univerHost';

interface SheetViewProps {
  path: string;
  live: boolean;
  readOnly: boolean;
  profile: UserProfile | null;
  onReveal: (path: string) => void;
  /** A new sheet file was made from this one. */
  onCreated: (path: string) => void;
  onToast: (message: string) => void;
}

/** The sheet editor that was used last, for keys pressed while the cell editor has the focus. */
let lastUsed: HTMLElement | null = null;

const SAVE_AFTER = 900;
const LIVE_SAVE_AFTER = 2000;
const IDLE_AFTER = 15_000;

const tabKeys = ['name', 'hidden', 'color', 'gridlines', 'rightToLeft', 'freeze', 'cols', 'rows', 'cells', 'merges', 'filter', 'cf', 'dv'] as const;
const plain = (v: unknown): unknown => (v instanceof Map ? [...v] : v);
const sameTab = (a: SheetTab, b: SheetTab) => tabKeys.every((k) => a[k] === b[k] || (k !== 'cells' && JSON.stringify(plain(a[k])) === JSON.stringify(plain(b[k]))));
/** Nothing differs from the file that was opened. */
const sameBook = (a: SheetBook, b: SheetBook) => a.tabs.length === b.tabs.length && a.names === b.names && a.tabs.every((t, i) => sameTab(t, b.tabs[i]));

/** What a .csv file can't hold. */
function beyondCsv(b: SheetBook): boolean {
  const t = b.tabs[0];
  if (b.tabs.length > 1 || t.merges.length || t.cf.length || t.dv.length) return true;
  for (const c of t.cells.values()) if (c.f || c.rich || Object.keys(b.looks[c.s] ?? {}).some((k) => k !== 'format' && k !== 'size' && k !== 'name' && k !== 'valign')) return true;
  return false;
}

export const SheetView: React.FC<SheetViewProps> = ({ path, live, readOnly, profile, onReveal, onCreated, onToast }) => {
  const box = useRef<HTMLDivElement>(null);
  const host = useRef<SheetHost | null>(null);
  const find = useRef<SheetFindHandle>(null);
  const root = useRef<HTMLDivElement>(null);
  // Cells are typed into an element outside this one, so the keys are caught on the window.
  useEffect(() => {
    const el = root.current!;
    const used = () => void (lastUsed = el);
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.code !== 'KeyF') return;
      const at = document.activeElement;
      if (!el.contains(at) && !(lastUsed === el && (at === document.body || at?.closest('[id*="univer"], [class*="univer-"]')))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      find.current?.open();
    };
    el.addEventListener('pointerdown', used, true);
    el.addEventListener('focusin', used, true);
    window.addEventListener('keydown', key, true);
    used();
    return () => {
      window.removeEventListener('keydown', key, true);
      if (lastUsed === el) lastUsed = null;
    };
  }, []);
  /** The version on screen: the file it came from and the one last written. */
  const base = useRef<{ book: SheetBook; bytes: Uint8Array; stamp: string } | null>(null);
  const dirty = useRef(false);
  const saving = useRef<Promise<void> | null>(null);
  /** How long reading the sheet out of the editor takes: very large ones are saved less often. */
  const cost = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [phase, setPhase] = useState<'opening' | 'open' | 'failed'>('opening');
  const [error, setError] = useState('');
  const [status, setStatus] = useState<'' | 'saving' | 'saved' | 'locked'>('');
  const [conflict, setConflict] = useState<SheetState | 'gone' | null>(null);
  const [csvLoss, setCsvLoss] = useState(false);
  const [unseen, setUnseen] = useState<string[]>([]);
  const { editor, claim } = useSheetPeers(path, live, profile);
  const name = getPosixBasename(path);
  const latest = useRef({ live, onToast, conflict });
  latest.current = { live, onToast, conflict };

  const save = useCallback(async (): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (saving.current) await saving.current;
    const from = base.current;
    if (!dirty.current || !from || !host.current || latest.current.conflict) return;
    dirty.current = false;
    let book: SheetBook | null;
    try {
      const t = performance.now();
      book = host.current.read();
      cost.current = performance.now() - t;
    } catch (err) {
      dirty.current = true;
      console.error('Sheet: the changes could not be read', err);
      setStatus('locked');
      setError('Nebulore could not save the last change. Undo it, or save a copy.');
      return;
    }
    if (!book) return;
    const after = book;
    saving.current = (async () => {
      setStatus('saving');
      try {
        const bytes = sameBook(after, from.book) ? from.bytes : await sheetTask({ do: 'write', path, bytes: from.bytes, before: from.book, after });
        const res = await window.osmium.saveSheet(path, bytes, from.stamp);
        if (base.current !== from) return;
        if (res.ok) {
          from.stamp = res.stamp;
          sheetSaved(path, after, res.stamp, bytes);
          setError('');
          setStatus(dirty.current ? 'saving' : 'saved');
          if (isTextSheet(path)) setCsvLoss(beyondCsv(after));
          return;
        }
        dirty.current = true;
        if (res.reason === 'locked') {
          // Excel keeps a file to itself while it is open there: try again until it is closed.
          setStatus('locked');
          setError(`Another app has ${name} open, so Nebulore can’t save. It tries again every few seconds; close the file there.`);
          timer.current = setTimeout(() => void save(), 5000);
        } else if (res.reason === 'gone') setConflict('gone');
        else {
          const file = await window.osmium.readSheet(path);
          setConflict({ book: await sheetTask({ do: 'read', path, bytes: file.bytes }), bytes: file.bytes, stamp: file.stamp, error: null });
        }
      } catch (err) {
        dirty.current = true;
        setStatus('locked');
        setError(`Not saved: ${messageOf(err)}`);
      }
    })();
    await saving.current;
    saving.current = null;
  }, [path, name]);

  const changed = useCallback((byPerson = true) => {
    dirty.current = true;
    find.current?.changed();
    if (byPerson) {
      claim(true);
      if (idle.current) clearTimeout(idle.current);
      idle.current = setTimeout(() => claim(false), IDLE_AFTER);
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), Math.max(latest.current.live ? LIVE_SAVE_AFTER : SAVE_AFTER, Math.min(8000, cost.current * 10)));
  }, [save, claim]);

  const show = useCallback(
    (s: SheetState) => {
      if (!s.book || !s.bytes || !host.current) return;
      base.current = { book: s.book, bytes: s.bytes, stamp: s.stamp };
      dirty.current = false;
      setConflict(null);
      setStatus('');
      setError('');
      setUnseen(s.book.unseen);
      setCsvLoss(false);
      host.current.open(s.book, name);
      find.current?.changed();
    },
    [name]
  );

  /** Closed while the file could not be written: the changes go into a copy, so nothing is lost. */
  const rescue = useCallback(async () => {
    const from = base.current;
    const book = dirty.current && from ? host.current?.read() : null;
    if (!from || !book) return;
    dirty.current = false;
    const bytes = await sheetTask({ do: 'write', path, bytes: from.bytes, before: from.book, after: book });
    const res = await window.osmium.createSheet(path.replace(/(\.[^.]+)$/, ' (my copy)$1'), bytes);
    latest.current.onToast(`${name} could not be changed. Your version is saved as ${getPosixBasename(res.path)}.`);
  }, [path, name]);

  useEffect(() => {
    let gone = false;
    let stop = () => {};
    let queued: SheetState | null = null;
    const act = (s: SheetState) => {
      if (gone) return;
      if (!host.current) {
        queued = s;
        return;
      }
      if (s.error) {
        // A file that is on screen stays there: it may only be away for a moment.
        if (!base.current) {
          setPhase('failed');
          setError(s.error);
        }
        return;
      }
      if (!base.current) {
        show(s);
        const place = takePlace(path);
        if (place) host.current.goTo(place);
        setPhase('open');
      } else if (s.stamp !== base.current.stamp && !saving.current) {
        if (dirty.current) setConflict(s);
        else show(s);
      }
    };
    void import('./univerHost').then(
      ({ createHost }) => {
        if (gone || !box.current) return;
        host.current = createHost(box.current, changed);
        if (queued) act(queued);
      },
      () => !gone && (setPhase('failed'), setError('The sheet editor could not be loaded.'))
    );
    stop = watchSheet(path, act);
    const off = onGoTo(path, (t) => host.current?.goTo(t));
    const release = holdSave(async () => {
      await host.current?.endTyping();
      await save();
    });
    // Closing the window: write what is left first, then close.
    let closing = false;
    const beforeClose = (e: BeforeUnloadEvent) => {
      if (closing || !host.current || !(dirty.current || host.current.typing())) return;
      closing = true;
      e.preventDefault();
      void host.current
        .endTyping()
        .then(save)
        .then(rescue)
        .catch(() => undefined)
        .finally(() => window.close());
    };
    window.addEventListener('beforeunload', beforeClose);
    return () => {
      gone = true;
      window.removeEventListener('beforeunload', beforeClose);
      off();
      release();
      const h = host.current;
      if (idle.current) clearTimeout(idle.current);
      // Closing: write what is left. `save` reads the sheet at once, so the editor can go right after.
      const last = h ? h.endTyping().then(save, save).then(rescue) : Promise.resolve();
      void last
        .catch((err) => latest.current.onToast(`${name}: the last changes are not saved. ${messageOf(err)}`))
        .finally(() => {
          stop();
          if (timer.current) clearTimeout(timer.current);
          h?.dispose();
          if (host.current !== h) return;
          host.current = null;
          base.current = null;
        });
    };
  }, [path, name, changed, save, show, rescue]);

  const locked = readOnly || Boolean(editor);
  useEffect(() => host.current?.setEditable(!locked), [locked, phase]);

  // Claude changes a sheet that is open here, in view of the person.
  useEffect(() => {
    if (phase !== 'open') return;
    const apply = async (edits: SheetEdits) => {
      if (!host.current || conflict) throw new Error('The sheet has changes that are not saved. The user has to look at it first.');
      if (locked) throw new Error(editor ? `${editor.name} is editing this sheet now.` : 'This sheet can only be viewed.');
      await host.current.endTyping();
      await host.current.apply(edits);
      changed();
      await save();
      if (dirty.current) throw new Error('The change is made but could not be saved to the file yet.');
    };
    openSheets.set(path, apply);
    return () => void (openSheets.get(path) === apply && openSheets.delete(path));
  }, [path, phase, conflict, locked, editor, changed, save]);

  const saveCopy = async (xlsx: boolean) => {
    const from = base.current;
    const book = host.current?.read();
    if (!from || !book) return;
    try {
      const stem = path.replace(/\.[^.]+$/, '');
      const ext = path.slice(stem.length);
      const bytes = xlsx ? await sheetTask({ do: 'create', book }) : await sheetTask({ do: 'write', path, bytes: from.bytes, before: from.book, after: book });
      const res = await window.osmium.createSheet(xlsx ? `${stem}.xlsx` : `${stem} (my copy)${ext}`, bytes);
      if (!xlsx && conflict && conflict !== 'gone') show(conflict);
      else if (!xlsx) dirty.current = false;
      onToast(`Saved as ${getPosixBasename(res.path)}`);
      onCreated(res.path);
    } catch (err) {
      onToast(messageOf(err));
    }
  };

  const copyLink = () => {
    const target = host.current?.selection() ?? '';
    const usable = /[|\][#]/.test(target) ? '' : target;
    void navigator.clipboard.writeText(sheetLink({ from: 0, to: 0, file: name, target: usable, embed: false }, usable)).then(
      () => onToast('Link copied. Paste it on its own line in a note to show these cells.'),
      () => onToast('Could not copy the link')
    );
  };

  const banner = conflict
    ? {
        text: conflict === 'gone' ? `${name} was moved or deleted while you were editing it.` : `${name} was changed by another app or person. Your last changes are not saved.`,
        actions: (
          <>
            {conflict !== 'gone' && (
              <button className="low-btn" onClick={() => show(conflict)}>
                Load the new version
              </button>
            )}
            <button className="low-btn primary" onClick={() => void saveCopy(false)}>
              Save mine as a copy
            </button>
          </>
        ),
      }
    : status === 'locked'
      ? { text: error, actions: <button className="low-btn" onClick={() => void save()}>Try again</button> }
      : editor && !readOnly
        ? { text: `${editor.name} is editing this sheet. You see the changes as they are saved, and can edit when they are done.`, actions: null }
        : csvLoss
          ? {
              text: 'A .csv file keeps only the values. Colors, merged cells and formulas need an .xlsx file.',
              actions: <button className="low-btn primary" onClick={() => void saveCopy(true)}>Save as .xlsx</button>,
            }
          : null;

  return (
    <div ref={root} className="sheet-editor">
      <div className="sheet-editor-bar">
        <FileSpreadsheet size={15} aria-hidden />
        <span className="sheet-editor-name" title={path}>{name}</span>
        <span className="sheet-editor-status" role="status">
          {readOnly ? 'View only' : status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : ''}
        </span>
        <span className="grow" />
        <SheetFind ref={find} host={host} disabled={phase !== 'open'} />
        {unseen.length > 0 && (
          <span className="sheet-editor-note" title="They stay in the file and are still there in Excel and Google Sheets.">
            Not shown here: {unseen.join(', ')}
          </span>
        )}
        <button className="icon-btn" title="Copy a link to the selected cells" aria-label="Copy a link to the selected cells" onClick={copyLink} disabled={phase !== 'open'}>
          <Link2 size={15} />
        </button>
        <button className="icon-btn" title="Show the file in its folder" aria-label="Show the file in its folder" onClick={() => onReveal(path)}>
          <FolderSearch size={15} />
        </button>
      </div>
      {banner && (
        <div className="sheet-editor-banner" role="alert">
          <span>{banner.text}</span>
          {banner.actions}
        </div>
      )}
      <div className="sheet-editor-body">
        <div ref={box} className="sheet-editor-host" />
        {phase !== 'open' && <div className="sheet-editor-wait">{phase === 'failed' ? error : 'Opening…'}</div>}
      </div>
    </div>
  );
};
