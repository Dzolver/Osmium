/** Sheets that notes and the editor are showing: read once, shared, and read again when the file changes. */
import type { SheetEdits } from '../../shared/sheet/edits';
import type { SheetBook } from '../../shared/sheet/model';
import type { VaultEntry } from '../../shared/types';
import SheetWorker from './sheetWorker?worker&inline';
import type { SheetTask } from './sheetWorker';

type Reply<T extends SheetTask> = T extends { do: 'read' } ? SheetBook : Uint8Array;

let worker: Worker | null = null;
let nextId = 1;
const jobs = new Map<number, { done: (r: never) => void; fail: (e: Error) => void }>();
let idle: ReturnType<typeof setTimeout> | null = null;

function stopWorker(err?: Error): void {
  worker?.terminate();
  worker = null;
  for (const j of jobs.values()) j.fail(err ?? new Error('Stopped.'));
  jobs.clear();
}

export function sheetTask<T extends SheetTask>(task: T): Promise<Reply<T>> {
  if (idle) clearTimeout(idle);
  if (!worker) {
    worker = new SheetWorker();
    worker.onmessage = (e: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
      const job = jobs.get(e.data.id);
      jobs.delete(e.data.id);
      if (e.data.error !== undefined) job?.fail(new Error(e.data.error));
      else job?.done(e.data.result as never);
      // Give the memory back when nobody has needed it for a while.
      if (!jobs.size) idle = setTimeout(() => stopWorker(), 60_000);
    };
    worker.onerror = () => stopWorker(new Error('This file is too large to read.'));
  }
  return new Promise((done, fail) => {
    const id = nextId++;
    jobs.set(id, { done: done as never, fail });
    worker!.postMessage({ id, task });
  });
}

export interface SheetState {
  book: SheetBook | null;
  error: string | null;
  stamp: string;
  /** The file itself, for the editor. */
  bytes: Uint8Array | null;
}

interface Item {
  state: SheetState;
  loading: Promise<void> | null;
  again: boolean;
  seen: number | null;
  users: Set<(s: SheetState) => void>;
  drop: ReturnType<typeof setTimeout> | null;
}
const items = new Map<string, Item>();

async function load(path: string, item: Item): Promise<void> {
  if (item.loading) {
    item.again = true;
    return item.loading;
  }
  item.loading = (async () => {
    do {
      item.again = false;
      try {
        const file = await window.osmium.readSheet(path);
        if (file.stamp === item.state.stamp && item.state.book) continue;
        const book = await sheetTask({ do: 'read', path, bytes: file.bytes });
        item.state = { book, error: null, stamp: file.stamp, bytes: file.bytes };
      } catch (err) {
        item.state = { book: null, error: messageOf(err), stamp: '', bytes: null };
      }
    } while (item.again);
  })();
  await item.loading;
  item.loading = null;
  for (const u of [...item.users]) u(item.state);
}

export const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'This file can’t be read.').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');

/** Follow a sheet. `show` gets it now or as soon as it is read, and again after every change. */
export function watchSheet(path: string, show: (s: SheetState) => void): () => void {
  let item = items.get(path);
  if (!item) items.set(path, (item = { state: { book: null, error: null, stamp: '', bytes: null }, loading: null, again: false, seen: null, users: new Set(), drop: null }));
  if (item.drop) clearTimeout(item.drop);
  item.drop = null;
  item.users.add(show);
  if (item.state.book) show(item.state);
  else void load(path, item);
  const own = item;
  return () => {
    own.users.delete(show);
    if (own.users.size) return;
    if (own.drop) clearTimeout(own.drop);
    own.drop = setTimeout(() => {
      if (!own.users.size && items.get(path) === own) items.delete(path);
    }, 20_000);
  };
}

/** The editor saved this version: panels show it without reading the file again. */
export function sheetSaved(path: string, book: SheetBook, stamp: string, bytes: Uint8Array): void {
  const item = items.get(path);
  if (!item) return;
  item.state = { book, error: null, stamp, bytes };
  for (const u of [...item.users]) u(item.state);
}

/** Files in the vault changed: read the ones on screen again. */
export function sheetsChanged(entries: VaultEntry[]): void {
  if (!items.size) return;
  const times = new Map<string, number>();
  for (const e of entries) if (items.has(e.path)) times.set(e.path, e.modifiedAt);
  for (const [path, item] of items) {
    const at = times.get(path) ?? null;
    const was = item.seen;
    item.seen = at;
    if (was !== at && was !== null) void load(path, item);
  }
}
/** Another person or app may have written the file while its time stayed the same. */
export function sheetTouched(path: string): void {
  const item = items.get(path);
  if (item) void load(path, item);
}

// ---- Where to open a sheet: "Sheet1!B7" ----

const places = new Map<string, string>();
const goers = new Map<string, Set<(target: string) => void>>();
/** The sheet is about to be opened (or is open already): go to this cell. */
export function goToPlace(path: string, target: string): void {
  if (!target) return;
  const open = goers.get(path);
  if (open?.size) open.forEach((g) => g(target));
  else places.set(path, target);
}
export function takePlace(path: string): string | null {
  const p = places.get(path) ?? null;
  places.delete(path);
  return p;
}
export function onGoTo(path: string, go: (target: string) => void): () => void {
  const set = goers.get(path) ?? new Set();
  goers.set(path, set.add(go));
  return () => {
    set.delete(go);
    if (!set.size) goers.delete(path);
  };
}

/** Sheets open in a tab: changes from Claude go through them, so that they can be undone there. */
export const openSheets = new Map<string, (edits: SheetEdits) => Promise<void>>();

// ---- Sheets that still have something to write ----

const waiting = new Set<() => Promise<void>>();
export function holdSave(flush: () => Promise<void>): () => void {
  waiting.add(flush);
  return () => waiting.delete(flush);
}
/** Write every open sheet now, e.g. before a live session starts. */
export const flushSheets = () => Promise.all([...waiting].map((f) => f())).then(() => undefined);
