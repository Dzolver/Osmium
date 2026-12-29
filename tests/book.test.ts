import { describe, expect, it } from 'vitest';
import { bookContent, chapterContent, chapterLabel, findBooks, withChapters } from '../src/shared/book/book';
import { NameIndex } from '../src/shared/book/names';
import { backspaceKey, enterKey, smartTyping } from '../src/shared/book/typing';
import { parseMarkdownNote } from '../src/shared/parser/markdownParser';
import { rewriteWikiLinksInContent } from '../src/shared/parser/linkRewriter';
import type { ParsedNote, ResolvedLink } from '../src/shared/types';

const note = (path: string, content: string): ParsedNote => parseMarkdownNote(path, content, { modifiedAt: 1, createdAt: 1 });
const all = (...list: ParsedNote[]) => Object.fromEntries(list.map((n) => [n.path, n]));
const linked = (n: ParsedNote): ResolvedLink[] => n.links.map((l) => ({ isResolved: true, targetPath: `${l.target}.md` }) as ResolvedLink);

describe('books (0.33)', () => {
  const chapters = ['Books/Tide/The Quay.md', 'Books/Tide/Untitled chapter.md', 'Books/Tide/The End.md'];
  it('is a folder with a book note and chapters in the order of its list', () => {
    const b = note('Books/Tide/Tide.md', withChapters(bookContent({ title: 'Tide', author: 'M: "Q"', shelf: 'Fantasy', goal: 80000 }), [chapters[2], chapters[0]]));
    const notes = all(b, ...chapters.map((p) => note(p, chapterContent('One two three.'))), note('Books/Tide/Ideas.md', 'x'), note('Other.md', '#book'));
    const [book, ...more] = findBooks(notes, { [b.path]: linked(b) });
    expect(more).toEqual([]);
    expect(book).toMatchObject({ title: 'Tide', author: 'M: "Q"', shelf: 'Fantasy', goal: 80000, words: 9 });
    // The one that isn't in the list comes last.
    expect(book.chapters.map((c) => `${c.number} ${chapterLabel(c)}`)).toEqual(['1 The End', '2 The Quay', '3 Chapter 3']);
    expect(notes[chapters[0]].tags).toEqual(['chapter']);
  });
  it('changes only the list, and renaming a chapter keeps its place', () => {
    const own = `${bookContent({ title: 'T' })}Before\n\n1. [[Books/Tide/The Quay|The Quay]]\n2. [[Books/Tide/The End|The End]]\n\nMy notes\n1. not a link\n`;
    const next = withChapters(own, [...chapters].reverse());
    expect(next).toContain('Before\n\n1. [[Books/Tide/The End|The End]]\n2. [[Books/Tide/Untitled chapter|Chapter 2]]\n3. [[Books/Tide/The Quay|The Quay]]\n\nMy notes\n1. not a link');
    const { updated } = rewriteWikiLinksInContent(next, { oldPath: chapters[0], newPath: 'Books/Tide/The Pier.md', isMarkdown: true });
    expect(updated).toContain('3. [[Books/Tide/The Pier|');
    expect(withChapters('# T\n\nText', [chapters[0]])).toBe('# T\n\nText\n\n## Chapters\n\n1. [[Books/Tide/The Quay|The Quay]]\n');
  });
});

describe('writing keys (0.33)', () => {
  const press = (t: string) => {
    const at = t.indexOf('|');
    const text = t.replace('|', '');
    const r = enterKey(text, at);
    if (!r) return null;
    const next = text.slice(0, r.from) + r.insert + text.slice(r.to);
    return { kind: r.kind, text: `${next.slice(0, r.cursor)}|${next.slice(r.cursor)}`, ...(r.kind === 'chapter' ? { rest: r.rest } : {}) };
  };
  it('once a paragraph, twice a section, three times a chapter', () => {
    const one = press('She left.|')!;
    expect(one).toEqual({ kind: 'paragraph', text: 'She left.\n\n|' });
    const two = press(one.text)!;
    expect(two).toEqual({ kind: 'break', text: 'She left.\n\n---\n\n|' });
    expect(press(two.text)).toEqual({ kind: 'chapter', text: 'She left.|\n', rest: '' });
  });
  it('takes the text behind the cursor along', () => {
    const one = press('She left. |He stayed.\n\nLater.')!;
    expect(one.text).toBe('She left.\n\n|He stayed.\n\nLater.');
    expect(press('She left.\n\n|\n\nHe stayed.')!.text).toBe('She left.\n\n---\n\n|He stayed.');
    expect(press('She left.\n\n---\n\n|\n\nHe stayed.\n\nLater.')).toEqual({ kind: 'chapter', text: 'She left.|\n', rest: 'He stayed.\n\nLater.' });
  });
  it('leaves lists, quotes, headings and the start of a chapter alone', () => {
    for (const t of ['- a|', '1. a|', '> a|', '# a|', '|', '\n|', '---\n\n|']) expect(press(t)).toBeNull();
    // The properties above the text aren't text.
    const fm = '---\ntags: [chapter]\n---\n';
    expect(enterKey(`${fm}`, fm.length, fm.length)).toBeNull();
    expect(enterKey(`${fm}Hi`, fm.length + 2, fm.length)).toMatchObject({ kind: 'paragraph' });
  });
  it('takes breaks and paragraphs back', () => {
    const back = (t: string) => {
      const at = t.indexOf('|');
      const text = t.replace('|', '');
      const r = backspaceKey(text, at);
      return r && `${text.slice(0, r.from)}${r.insert}|${text.slice(r.to)}`;
    };
    expect(back('a.\n\n|b')).toBe('a. |b');
    expect(back('a.\n\n|')).toBe('a.|');
    expect(back('a.\n\n---\n\n|b')).toBe('a.\n\n|b');
    expect(back('a|b')).toBeNull();
    expect(back('|a')).toBeNull();
    expect(back('a\n|b')).toBeNull();
  });
  it('writes curly quotes, dashes and ellipses', () => {
    const type = (keys: string) => [...keys].reduce((t, k) => { const r = smartTyping(t, k); return r ? t.slice(0, t.length - r.back) + r.insert : t + k; }, '');
    expect(type('"It\'s late," she said. "Go--now..."')).toBe('“It’s late,” she said. “Go—now…”');
    expect(type('---\nx')).toBe('---\nx');
    expect(type('a ("b")')).toBe('a (“b”)');
  });
});

describe('names in the text (0.33)', () => {
  const index = new NameIndex(all(note('Aria.md', '---\naliases: [The Lamplighter]\n---\n'), note('Old Harbor.md', ''), note('Harbor.md', ''), note('Rose.md', ''), note('12.md', ''), note('아리아.md', ''), note('x/Ch.md', '')), (n) => n.path.startsWith('x/'));
  const found = (t: string) => index.find(t).map((h) => `${t.slice(h.from, h.to)}>${h.path}`);
  it('finds titles and other names, the longest first', () => {
    expect(found('At the Old Harbor, Aria’s lamp; the Lamplighter knew the Harbor.')).toEqual(['Old Harbor>Old Harbor.md', 'Aria>Aria.md', 'the Lamplighter>Aria.md', 'Harbor>Harbor.md']);
    expect(found('The Lamplighter came.')).toEqual(['The Lamplighter>Aria.md']);
    expect(found('She rose at 12. Rose woke. Arias')).toEqual(['Rose>Rose.md']);
    expect(found('그때 아리아가 말했다.')).toEqual(['아리아>아리아.md']);
  });
  it('knows the name at the cursor', () => {
    const t = 'Then Aria left.';
    expect(index.nameAt(t, 7)?.path).toBe('Aria.md');
    expect(index.nameAt(t, 10)?.path).toBe('Aria.md');
    expect(index.nameAt(t, 13)).toBeNull();
  });
  it('is quick with 20,000 notes', () => {
    const many = new NameIndex(Object.fromEntries(Array.from({ length: 20_000 }, (_, i) => [`N/${i}.md`, { title: `Entry ${i} of Lore`, path: `N/${i}.md`, aliases: [], tags: [] } as unknown as ParsedNote])));
    const text = 'Entry 7 of Lore stands beside the gate where nobody waits. '.repeat(200);
    const t = performance.now();
    expect(many.find(text)).toHaveLength(200);
    expect(performance.now() - t).toBeLessThan(200);
  });
});
