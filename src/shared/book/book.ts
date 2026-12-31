/**
 * Books (0.33). A book is a folder with one note about the book, tagged `book`, and one note per
 * chapter, tagged `chapter`. The order is the numbered list of links in the book's note, so it can
 * be read and changed as plain text, and renaming a chapter keeps it in place. Pure.
 */
import { getPosixBasename, getPosixDirname, stripMdExtension } from '../constants';
import type { ParsedNote, ResolvedLink } from '../types';
import { layoutText, readLayout, type BookLayout } from './paper';

export const BOOKS_FOLDER = 'Books';
/** Passages taken out of the text, kept beside the book. */
export const CUTS_NAME = 'Cut passages';
export const UNTITLED = 'Untitled chapter';

export interface BookChapter {
  path: string;
  /** From 1, in the order of the book. */
  number: number;
  /** Empty while the chapter only has a number. */
  title: string;
  words: number;
}
export interface Book {
  /** The note about the book. */
  path: string;
  folder: string;
  title: string;
  author: string;
  shelf: string;
  /** Words the book should have; 0 when not set. */
  goal: number;
  /** Vault path of the cover picture. */
  cover: string;
  /** Its paper and margins (0.40). */
  layout: BookLayout;
  chapters: BookChapter[];
  words: number;
  /** When something in it last changed. */
  changed: number;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const hasTag = (n: ParsedNote | undefined, tag: string) => Boolean(n?.tags.some((t) => t.toLowerCase() === tag));
const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
export const chapterTitle = (path: string): string => {
  const name = stripMdExtension(getPosixBasename(path));
  return new RegExp(`^${UNTITLED}( \\d+)?$`, 'i').test(name) ? '' : name;
};
export const chapterLabel = (c: Pick<BookChapter, 'number' | 'title'>): string => c.title || `Chapter ${c.number}`;

/** `book: true` in the properties makes a note a book; the tag alone may mean something else in a vault. */
export const isBookNote = (n: ParsedNote | undefined): boolean => n?.frontmatter.book === true && hasTag(n, 'book');

export function findBooks(notes: Record<string, ParsedNote>, links: Record<string, ResolvedLink[]>): Book[] {
  const books = Object.values(notes).filter(isBookNote);
  if (!books.length) return [];
  const byFolder = new Map<string, ParsedNote[]>(books.map((b) => [getPosixDirname(b.path), []]));
  for (const n of Object.values(notes)) if (hasTag(n, 'chapter')) byFolder.get(getPosixDirname(n.path))?.push(n);
  return books
    .map((b): Book => {
      const folder = getPosixDirname(b.path);
      const left = new Map((byFolder.get(folder) ?? []).filter((n) => n.path !== b.path).map((n) => [n.path, n]));
      const order: ParsedNote[] = [];
      for (const l of links[b.path] ?? []) {
        const n = l.isResolved ? left.get(l.targetPath) : undefined;
        if (n) order.push(n), left.delete(n.path);
      }
      // Chapters that were put in the folder by hand come last.
      order.push(...[...left.values()].sort((p, q) => collator.compare(p.path, q.path)));
      const chapters = order.map((n, i) => ({ path: n.path, number: i + 1, title: chapterTitle(n.path), words: n.wordCount }));
      const goal = Number(String(b.frontmatter.goal ?? '').replace(/[\s,_]/g, ''));
      return {
        path: b.path, folder, title: b.title || stripMdExtension(getPosixBasename(b.path)), author: text(b.frontmatter.author), shelf: text(b.frontmatter.shelf),
        goal: Number.isFinite(goal) && goal > 0 ? Math.min(1e7, Math.round(goal)) : 0,
        cover: text(b.frontmatter.cover).replace(/^!?\[\[|(\|[^\]]*)?\]\]$/g, ''),
        layout: readLayout(b.frontmatter.page),
        chapters, words: chapters.reduce((n, c) => n + c.words, 0), changed: Math.max(b.modifiedAt, ...order.map((n) => n.modifiedAt)),
      };
    })
    .sort((p, q) => collator.compare(p.title, q.title));
}

const LISTED = /^\s*\d+[.)]\s+\[\[[^\]]+\]\]\s*$/;
const linkTo = (path: string) => stripMdExtension(path);

/** The book's note with its chapters in this order. Everything else in the note stays. */
export function withChapters(content: string, paths: readonly string[]): string {
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const lines = content.split(/\r?\n/);
  const list = paths.map((p, i) => `${i + 1}. [[${linkTo(p)}|${(chapterTitle(p) || `Chapter ${i + 1}`).replace(/[[\]|]/g, ' ')}]]`);
  const first = lines.findIndex((l) => LISTED.test(l));
  if (first >= 0) {
    const rest = lines.slice(first).filter((l) => !LISTED.test(l));
    return [...lines.slice(0, first), ...list, ...rest].join(eol);
  }
  const head = lines.findIndex((l) => /^#{1,6}\s+Chapters\s*$/i.test(l));
  if (head >= 0) return [...lines.slice(0, head + 1), '', ...list, ...(lines[head + 1]?.trim() ? [''] : []), ...lines.slice(head + 1)].join(eol);
  return `${content.replace(/\s*$/, '')}${eol}${eol}## Chapters${eol}${eol}${list.join(eol)}${eol}`;
}

export interface NewBook {
  title: string;
  author?: string;
  shelf?: string;
  goal?: number;
  layout?: BookLayout;
}
const yaml = (s: string) => JSON.stringify(s);
export const bookContent = (b: NewBook): string =>
  `---\ntags: [book]\nbook: true\nauthor: ${yaml(b.author ?? '')}\nshelf: ${yaml(b.shelf ?? '')}\ngoal: ${b.goal ?? 0}\n${b.layout ? `page: ${yaml(layoutText(b.layout))}\n` : ''}---\n# ${b.title}\n\n## Chapters\n\n`;
export const chapterContent = (text = ''): string => `---\ntags: [chapter]\n---\n${text}`;
/** Text of a chapter without its properties. */
export const cutEntry = (text: string, from: string, date: string): string => `\n\n---\n\n*${from}, ${date}*\n\n${text.trim()}\n`;

/** Colors of a cover without a picture; the same title always gets the same one. */
export function coverOf(title: string): { hue: number; kind: number } {
  let h = 2166136261;
  for (const c of title.toLowerCase()) h = Math.imul(h ^ c.codePointAt(0)!, 16777619) >>> 0;
  return { hue: h % 360, kind: (h >>> 9) % 4 };
}
