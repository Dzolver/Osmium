/** What can be done with books (0.33): each step changes ordinary notes through the vault. */
import { useCallback, useMemo, useRef } from 'react';
import { BOOKS_FOLDER, bookContent, chapterContent, chapterLabel, CUTS_NAME, cutEntry, findBooks, UNTITLED, withChapters, type Book, type NewBook } from '../../shared/book/book';
import { getPosixBasename, getPosixDirname, stripMdExtension } from '../../shared/constants';
import { DEFAULT_LAYOUT, layoutText, type BookLayout } from '../../shared/book/paper';
import { safeNoteName } from '../../shared/strata/noteEdits';
import { setFrontmatter } from '../../shared/parser/frontmatterEdit';
import type { VaultSnapshot } from '../../shared/types';
import type { ExportPreset } from '../../shared/mcp';
import { getEditorView } from '../components/Editor/editorRegistry';
import { hiddenUntil, textChange } from '../components/Editor/hiddenProperties';
import { smartTyping } from '../../shared/book/typing';
import { references } from './references';

const LAST = 'osmium.book.last.';
const remember = (book: string, chapter: string) => {
  try {
    localStorage.setItem(LAST + book, chapter);
  } catch {
    /* opens at the first chapter next time */
  }
};
const lastOf = (book: string): string | null => {
  try {
    return localStorage.getItem(LAST + book);
  } catch {
    return null;
  }
};

interface Host {
  snapshot: VaultSnapshot | null;
  onSnapshot: (s: VaultSnapshot) => void;
  /** Puts a note in the current tab; `from` is the note whose tab it takes. */
  openHere: (path: string, from: string | null) => Promise<void>;
  /** A file was written without an editor. */
  onWritten: (path: string, content: string) => void;
  /** Writes what is still being typed. */
  flush: () => Promise<void>;
  rename: (from: string, to: string) => Promise<void>;
  remove: (path: string) => Promise<void>;
  addImages: (note: string, files: File[]) => Promise<string[]>;
  toast: (text: string) => void;
}

/** Keeps what is typed while a new chapter is being opened. Text from an input method goes its own way. */
function typeAhead(): { take: () => string; stop: () => void } {
  let text = '';
  const onKey = (e: KeyboardEvent) => {
    if (e.isComposing || e.key === 'Process' || e.ctrlKey || e.metaKey || (e.altKey && !e.getModifierState('AltGraph'))) return;
    if (e.key === 'Enter') text += '\n\n';
    else if (e.key === 'Backspace') text = text.slice(0, -1);
    else if (e.key.length === 1) {
      const smart = smartTyping(text.slice(text.lastIndexOf('\n') + 1), e.key);
      text = smart ? text.slice(0, text.length - smart.back) + smart.insert : text + e.key;
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  window.addEventListener('keydown', onKey, true);
  return { take: () => text, stop: () => window.removeEventListener('keydown', onKey, true) };
}

/** Runs when the editor of a note is there, at most a few seconds later. */
export function withEditor(path: string, act: (view: NonNullable<ReturnType<typeof getEditorView>>['view']) => void, tries = 60): void {
  const found = getEditorView(path);
  if (found?.path === path) return act(found.view);
  if (tries > 0) setTimeout(() => withEditor(path, act, tries - 1), 50);
}

export function useBooks(host: Host) {
  const h = useRef(host);
  h.current = host;
  const { snapshot } = host;
  if (snapshot) references.setNotes(snapshot.notes);
  const books = useMemo(() => (snapshot ? findBooks(snapshot.notes, snapshot.resolvedLinksBySource) : []), [snapshot?.notes, snapshot?.resolvedLinksBySource]);
  const now = useRef(books);
  now.current = books;
  const byChapter = useMemo(() => new Map(books.flatMap((b) => b.chapters.map((c) => [c.path, b] as const))), [books]);

  /** Changes a note in its editor when it is open, so undo and live sessions keep working. */
  const edit = async (path: string, change: (text: string) => string) => {
    const open = getEditorView(path);
    if (open?.path === path) {
      const { view } = open;
      const text = view.state.doc.toString();
      const changes = textChange(text, change(text).replace(/\r\n?/g, '\n'));
      if (changes) view.dispatch({ changes });
      return;
    }
    const text = await window.osmium.readFile(path);
    const next = change(text);
    if (next === text) return;
    h.current.onSnapshot(await window.osmium.writeFile(path, next));
    h.current.onWritten(path, next);
  };
  const guard = async <T,>(work: () => Promise<T>): Promise<T | null> => {
    try {
      return await work();
    } catch (err) {
      h.current.toast(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : 'That did not work.');
      return null;
    }
  };
  const goTo = async (path: string, from: string | null, at: 'start' | 'end' | null = null) => {
    await h.current.openHere(path, from);
    withEditor(path, (view) => {
      const text = view.state.doc.toString();
      const anchor = at === 'end' ? text.replace(/\s+$/, '').length : hiddenUntil(text);
      if (at) view.dispatch({ selection: { anchor: Math.min(view.state.doc.length, Math.max(anchor, hiddenUntil(text))) }, scrollIntoView: at === 'end' });
      view.focus();
    });
  };
  const busy = useRef(false);

  const openBook = useCallback(async (b: Book) => {
    const last = lastOf(b.path);
    const c = b.chapters.find((q) => q.path === last) ?? b.chapters[0];
    if (c) await goTo(c.path, null);
    else await addChapter(b, null);
  }, []);
  const openChapter = useCallback(async (b: Book, path: string, from: string | null, at: 'start' | 'end' | null = null) => {
    remember(b.path, path);
    await goTo(path, from, at);
  }, []);

  /** `after`: the chapter it follows; null puts it last. `split`: where the text was cut in that chapter. */
  const addChapter = useCallback(async (b: Book, after: string | null, rest = '', split?: number) => {
    if (busy.current) return;
    busy.current = true;
    const ahead = split === undefined ? null : typeAhead();
    try {
      await guard(async () => {
        const res = await window.osmium.createNote(`${b.folder ? `${b.folder}/` : ''}${UNTITLED}.md`, chapterContent(rest ? `${rest}\n` : ''));
        h.current.onSnapshot(res.snapshot);
        const known = (now.current.find((q) => q.path === b.path) ?? b).chapters.map((c) => c.path).filter((p) => p !== res.path);
        const at = after ? known.indexOf(after) + 1 : known.length;
        await edit(b.path, (t) => withChapters(t, [...known.slice(0, at), res.path, ...known.slice(at)]));
        // Letters typed while the chapter was being made belong in it.
        let extra = '';
        const open = after ? getEditorView(after) : null;
        if (split !== undefined && open?.path === after) {
          const doc = open.view.state.doc;
          extra = doc.sliceString(Math.min(split, doc.length)).trim();
          if (extra) open.view.dispatch({ changes: { from: split, to: doc.length, insert: '\n' } });
        }
        await h.current.flush();
        remember(b.path, res.path);
        await goTo(res.path, after, 'start');
        await new Promise<void>((done) => {
          const late = setTimeout(done, 4000);
          withEditor(res.path, (view) => {
            clearTimeout(late);
            const text = extra + (ahead?.take() ?? '');
            ahead?.stop();
            const p = view.state.selection.main.head;
            if (text) view.dispatch({ changes: { from: p, insert: text }, selection: { anchor: p + text.length }, userEvent: 'input' });
            done();
          });
        });
      });
    } finally {
      ahead?.stop();
      busy.current = false;
    }
  }, []);

  const order = useCallback((b: Book, paths: string[]) => void guard(() => edit(b.path, (t) => withChapters(t, paths))), []);
  const renameChapter = useCallback(async (path: string, title: string) => {
    const name = safeNoteName(title) || UNTITLED;
    if (name === stripMdExtension(getPosixBasename(path))) return;
    const dir = getPosixDirname(path);
    const taken = (p: string) => h.current.snapshot?.entries.some((e) => e.path.toLowerCase() === p.toLowerCase() && e.path !== path);
    let to = `${dir ? `${dir}/` : ''}${name}.md`;
    for (let n = 2; taken(to); n++) to = `${dir ? `${dir}/` : ''}${name} ${n}.md`;
    await guard(async () => {
      await h.current.flush();
      const b = now.current.find((q) => q.chapters.some((c) => c.path === path));
      await h.current.rename(path, to);
      if (b) {
        remember(b.path, to);
        await edit(b.path, (t) => withChapters(t, b.chapters.map((c) => (c.path === path ? to : c.path))));
      }
    });
  }, []);
  const removeChapter = useCallback(async (b: Book, path: string, open: boolean) => {
    await guard(async () => {
      const i = b.chapters.findIndex((c) => c.path === path);
      const next = b.chapters[i + 1] ?? b.chapters[i - 1];
      if (open && next) await openChapter(b, next.path, path);
      await edit(b.path, (t) => withChapters(t, b.chapters.filter((c) => c.path !== path).map((c) => c.path)));
      await h.current.remove(path);
    });
  }, []);
  /** Puts a chapter's text at the end of the one before it. */
  const joinChapter = useCallback(async (b: Book, path: string) => {
    const i = b.chapters.findIndex((c) => c.path === path);
    if (i < 1) return;
    const prev = b.chapters[i - 1];
    await guard(async () => {
      await h.current.flush();
      const text = await window.osmium.readFile(path);
      const body = text.slice(hiddenUntil(text)).trim();
      await openChapter(b, prev.path, path, 'end');
      if (body) await edit(prev.path, (t) => `${t.replace(/\s+$/, '')}\n\n---\n\n${body}\n`);
      await edit(b.path, (t) => withChapters(t, b.chapters.filter((c) => c.path !== path).map((c) => c.path)));
      await h.current.remove(path);
    });
  }, []);

  const createBook = useCallback(async (b: NewBook, cover: File | null) => {
    await guard(async () => {
      const name = safeNoteName(b.title) || 'New book';
      const folders = new Set((h.current.snapshot?.entries ?? []).map((e) => e.path.toLowerCase()));
      let folder = `${BOOKS_FOLDER}/${name}`;
      for (let n = 2; folders.has(folder.toLowerCase()); n++) folder = `${BOOKS_FOLDER}/${name} ${n}`;
      const res = await window.osmium.createNote(`${folder}/${name}.md`, bookContent({ ...b, title: name }));
      h.current.onSnapshot(res.snapshot);
      if (cover) await setCover(res.path, cover);
      await addChapter({ path: res.path, folder, title: name, author: '', shelf: '', goal: 0, cover: '', layout: b.layout ?? DEFAULT_LAYOUT, chapters: [], words: 0, changed: 0 }, null);
    });
  }, []);
  const setCover = async (path: string, file: File | null) => {
    if (!file) return edit(path, (t) => setFrontmatter(t, {}, ['cover']));
    const [picture] = await h.current.addImages(path, [file]);
    if (picture) await edit(path, (t) => setFrontmatter(t, { cover: `[[${picture}]]` }));
  };
  const updateBook = useCallback(async (b: Book, change: { title: string; author: string; shelf: string; goal: number; layout: BookLayout }, cover: File | null | undefined) => {
    await guard(async () => {
      await edit(b.path, (t) => setFrontmatter(t, { author: change.author, shelf: change.shelf, goal: change.goal, page: layoutText(change.layout) }));
      if (cover !== undefined) await setCover(b.path, cover);
      const name = safeNoteName(change.title);
      if (name && name !== b.title) await h.current.rename(b.path, `${b.folder ? `${b.folder}/` : ''}${name}.md`);
    });
  }, []);
  const setLayout = useCallback((b: Book, layout: BookLayout) => guard(() => edit(b.path, (t) => setFrontmatter(t, { page: layoutText(layout) }))), []);
  /** Moves the selected text out of the chapter, into a note beside the book. */
  const cutOut = useCallback(async (b: Book, chapter: string) => {
    const open = getEditorView(chapter);
    if (open?.path !== chapter) return;
    const { view } = open;
    const { from, to } = view.state.selection.main;
    const text = view.state.doc.sliceString(from, to);
    if (!text.trim()) return h.current.toast('Select the passage first.');
    const c = b.chapters.find((q) => q.path === chapter);
    await guard(async () => {
      const path = `${b.folder ? `${b.folder}/` : ''}${CUTS_NAME}.md`;
      const entry = cutEntry(text, c ? chapterLabel(c) : b.title, new Date().toLocaleDateString());
      if (h.current.snapshot?.notes[path]) await edit(path, (t) => t.replace(/\s*$/, '') + entry);
      else h.current.onSnapshot((await window.osmium.createNote(path, `# ${CUTS_NAME}\n\nPassages taken out of ${b.title}.${entry}`)).snapshot);
      view.dispatch({ changes: { from, to }, userEvent: 'delete.cut' });
      view.focus();
      h.current.toast(`Moved to “${CUTS_NAME}”`);
    });
  }, []);

  const exportPreset = (b: Book): ExportPreset => ({
    scope: b.folder, paths: b.chapters.map((c) => c.path), titles: Object.fromEntries(b.chapters.map((c) => [c.path, chapterLabel(c)])), title: b.title, author: b.author, look: 'novel', page: 'book', layout: b.layout, size: b.layout.size, titlePage: true, contents: true,
    ...(b.cover ? { cover: b.cover } : {}),
  });

  return { books, byChapter, openBook, openChapter, addChapter, order, renameChapter, removeChapter, joinChapter, createBook, updateBook, setLayout, cutOut, exportPreset };
}
export type BookActions = ReturnType<typeof useBooks>;
