/** The osmium_book tool (0.33): Claude reads and builds books, one note per chapter. */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { bookContent, BOOKS_FOLDER, chapterContent, findBooks, UNTITLED, withChapters, type Book } from '../../shared/book/book';
import { layoutText, PAPERS, readLayout } from '../../shared/book/paper';
import { setFrontmatter } from '../../shared/parser/frontmatterEdit';
import { safeNoteName } from '../../shared/strata/noteEdits';
import type { MapToolHelpers } from './mapTool';

interface Args {
  op: 'list' | 'create' | 'edit' | 'add_chapters' | 'order';
  book?: string;
  title?: string;
  author?: string;
  shelf?: string;
  goal?: number;
  page?: string;
  chapters?: Array<{ title?: string; text?: string }>;
  after?: string;
  order?: string[];
}

export function registerBookTool(server: McpServer, h: Omit<MapToolHelpers, 'resolve' | 'alive'>): void {
  const { runtime, text, fail, snap } = h;
  const all = () => findBooks(snap().notes, snap().resolvedLinksBySource);
  const show = (b: Book) => ({
    book: b.path, title: b.title, author: b.author, shelf: b.shelf, words: b.words, goalInWords: b.goal || null, page: layoutText(b.layout),
    chapters: b.chapters.map((c) => ({ number: c.number, title: c.title || null, note: c.path, words: c.words })),
  });
  server.registerTool(
    'osmium_book',
    {
      title: 'Books',
      description:
        'List, create or change books. A book is a folder with a note about the book and one note per chapter, tagged `chapter`; the chapter order is the numbered list in the book note. ' +
        'list: all books with their chapters. create: a new book, with chapters if given. edit: author, shelf, word goal or page (paper, margins, text size, spacing). add_chapters: new chapters at the end or after another one. order: all chapters in their new order. ' +
        'Read and change the text of a chapter with osmium_read_note and osmium_edit_note, rename one with osmium_rename. Chapter text has no title heading: the title is the file name. Separate scenes with a line `---`.',
      inputSchema: {
        op: z.enum(['list', 'create', 'edit', 'add_chapters', 'order']),
        book: z.string().optional().describe('Title of the book or path of its note'),
        title: z.string().min(1).max(120).optional().describe('create'),
        author: z.string().max(120).optional(),
        shelf: z.string().max(60).optional().describe('Name of the shelf, for example a series'),
        goal: z.number().int().min(0).max(1e7).optional().describe('Words the book should have; 0 for none'),
        page: z.string().max(200).optional().describe(`Paper, margins in mm (top, side, bottom), text size in points and line spacing: "A5; margins 18 16 21; text 10; spacing 1.6". Everything after the paper is optional. Papers: ${PAPERS.map((p) => p.id).join(', ')}, or a size like "160 x 240 mm"`),
        chapters: z.array(z.object({ title: z.string().max(120).optional().describe('Leave out for a chapter that only has a number'), text: z.string().max(500_000).optional() })).min(1).max(100).optional(),
        after: z.string().optional().describe('add_chapters: title or note path of the chapter before the new ones'),
        order: z.array(z.string()).max(2000).optional().describe('order: titles or note paths of all chapters'),
      },
    },
    async (raw: unknown) => {
      try {
        const a = raw as Args;
        if (a.op === 'list') {
          runtime.ensureAllowed('read');
          return text({ books: all().map(show) });
        }
        runtime.ensureAllowed('write');
        const change = async (path: string, next: string, summary: string, mustExist = false) => {
          const r = await runtime.changeFile({ clientId: h.client(), tool: 'osmium_book', summary, path, next, mustExist });
          if (!r.applied) throw new Error(r.message);
          return r.path;
        };
        /** Writes the notes of new chapters and returns their paths. */
        const write = async (folder: string, list: NonNullable<Args['chapters']>) => {
          const taken = new Set(snap().entries.map((e) => e.path.toLowerCase()));
          const out: string[] = [];
          for (const c of list) {
            const name = safeNoteName(c.title ?? '') || UNTITLED;
            let path = `${folder}/${name}.md`;
            for (let n = 1; taken.has(path.toLowerCase()); n++) path = `${folder}/${name} ${n}.md`;
            taken.add(path.toLowerCase());
            out.push(await change(path, chapterContent(c.text ? `${c.text.trim()}\n` : ''), `New chapter ${name}`));
          }
          return out;
        };
        if (a.op === 'create') {
          const name = safeNoteName(a.title ?? '');
          if (!name) return fail('create needs a title.');
          const taken = new Set(snap().entries.map((e) => e.path.toLowerCase()));
          let folder = `${BOOKS_FOLDER}/${name}`;
          for (let n = 1; taken.has(folder.toLowerCase()); n++) folder = `${BOOKS_FOLDER}/${name} ${n}`;
          const chapters = await write(folder, a.chapters ?? [{}]);
          const path = await change(`${folder}/${name}.md`, withChapters(bookContent({ title: name, author: a.author, shelf: a.shelf, goal: a.goal, layout: readLayout(a.page) }), chapters), `New book ${name}`);
          return text({ message: 'The book is on the bookshelf.', book: path, chapters });
        }
        const want = (a.book ?? '').trim().toLowerCase();
        const book = all().find((b) => b.path.toLowerCase() === want || b.path.toLowerCase() === `${want}.md` || b.title.toLowerCase() === want);
        if (!book) return fail(`There is no book "${a.book ?? ''}". Books: ${all().map((b) => b.title).join(', ') || 'none'}.`);
        const chapter = (name: string): string => {
          const low = name.trim().toLowerCase();
          const c = book.chapters.find((q) => q.path.toLowerCase() === low || q.path.toLowerCase() === `${low}.md` || q.title.toLowerCase() === low || `chapter ${q.number}` === low);
          if (!c) throw new Error(`There is no chapter "${name}" in ${book.title}.`);
          return c.path;
        };
        const now = await h.readFile(book.path);
        const paths = book.chapters.map((c) => c.path);
        if (a.op === 'edit') {
          const set = Object.fromEntries(Object.entries({ author: a.author, shelf: a.shelf, goal: a.goal, page: a.page === undefined ? undefined : layoutText(readLayout(a.page)) }).filter(([, v]) => v !== undefined));
          if (!Object.keys(set).length) return fail('edit needs author, shelf, goal or page. Rename a book with osmium_rename on its note.');
          await change(book.path, setFrontmatter(now, set), `Edit book ${book.title}`, true);
          return text({ message: 'Changed.', ...show({ ...book, ...set, layout: a.page === undefined ? book.layout : readLayout(a.page) }) });
        }
        if (a.op === 'order') {
          const next = (a.order ?? []).map(chapter);
          if (new Set(next).size !== paths.length || next.length !== paths.length) return fail(`order needs each of the ${paths.length} chapters once: ${book.chapters.map((c) => c.title || `Chapter ${c.number}`).join(', ')}.`);
          await change(book.path, withChapters(now, next), `New chapter order in ${book.title}`, true);
          return text({ message: 'The chapters are in their new order.', order: next });
        }
        if (!a.chapters?.length) return fail('add_chapters needs chapters.');
        const at = a.after ? paths.indexOf(chapter(a.after)) + 1 : paths.length;
        const added = await write(book.folder, a.chapters);
        const next = [...paths.slice(0, at), ...added, ...paths.slice(at)];
        await change(book.path, withChapters(now, next), `${added.length} new ${added.length === 1 ? 'chapter' : 'chapters'} in ${book.title}`, true);
        return text({ message: 'Added.', added, order: next });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    }
  );
}
