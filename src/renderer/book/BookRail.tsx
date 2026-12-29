import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Ellipsis, Plus } from 'lucide-react';
import { chapterLabel, type Book } from '../../shared/book/book';

const DAY = 'osmium.book.day.';
/** Words written today: the total now, compared to the first time the book was seen today. */
function useToday(book: Book): number {
  const day = new Date().toLocaleDateString('sv');
  const start = useMemo(() => {
    try {
      const o = JSON.parse(localStorage.getItem(DAY + book.path) ?? 'null') as { day: string; words: number } | null;
      if (o?.day === day) return o.words;
      localStorage.setItem(DAY + book.path, JSON.stringify({ day, words: book.words }));
    } catch {
      /* counts from now on */
    }
    return book.words;
  }, [book.path, day]);
  return Math.max(0, book.words - start);
}

export interface BookRailProps {
  book: Book;
  active: string;
  readOnly: boolean;
  onOpen: (path: string) => void;
  onAdd: () => void;
  onOrder: (paths: string[]) => void;
  onRemove: (path: string) => void;
  onJoin: (path: string) => void;
  onShelf: () => void;
}

/** The chapters of a book beside the page (0.33). */
export const BookRail: React.FC<BookRailProps> = ({ book, active, readOnly, onOpen, onAdd, onOrder, onRemove, onJoin, onShelf }) => {
  const known = book.chapters.map((c) => c.path);
  const [order, setOrder] = useState<string[] | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const today = useToday(book);
  useEffect(() => setOrder(null), [known.join('\n')]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as HTMLElement).closest('.rail-menu')) setMenu(null);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
    };
  }, [menu]);
  const byPath = new Map(book.chapters.map((c) => [c.path, c]));
  const shown = (order ?? known).flatMap((p) => byPath.get(p) ?? []);
  const moved = (path: string, to: number) => {
    const next = shown.map((c) => c.path);
    const from = next.indexOf(path);
    if (from < 0 || to < 0 || to >= next.length || from === to) return null;
    next.splice(to, 0, ...next.splice(from, 1));
    return next;
  };
  const done = book.goal ? Math.min(1, book.words / book.goal) : 0;
  return (
    <nav className="book-rail" aria-label={`Chapters of ${book.title}`}>
      <button type="button" className="rail-title" title="Back to the bookshelf" onClick={onShelf}>
        <ArrowLeft size={15} />
        <span>{book.title}</span>
      </button>
      <ol>
        {shown.map((c, at) => (
          <li
            key={c.path}
            className={`${c.path === active ? 'active' : ''} ${dragged === c.path ? 'dragged' : ''}`}
            draggable={!readOnly}
            onDragStart={(e) => {
              setDragged(c.path);
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', chapterLabel(c));
            }}
            onDragOver={(e) => {
              if (!dragged) return;
              e.preventDefault();
              const next = dragged !== c.path && moved(dragged, at);
              if (next) setOrder(next);
            }}
            onDrop={(e) => e.preventDefault()}
            onDragEnd={() => {
              setDragged(null);
              if (order) onOrder(order);
            }}
          >
            <button type="button" className="rail-chapter" aria-current={c.path === active ? 'page' : undefined} onClick={() => onOpen(c.path)}>
              <i>{at + 1}</i>
              <span>{c.title || 'Untitled'}</span>
              <small>{c.words.toLocaleString()}</small>
            </button>
            {!readOnly && (
              <button type="button" className="icon-btn" aria-label={`More for ${chapterLabel(c)}`} aria-expanded={menu === c.path} onClick={() => setMenu(menu === c.path ? null : c.path)}>
                <Ellipsis size={14} />
              </button>
            )}
            {menu === c.path && (
              <div className="rail-menu" role="menu" onClick={() => setMenu(null)}>
                <button role="menuitem" disabled={at === 0} onClick={() => { const n = moved(c.path, at - 1); if (n) onOrder(n); }}>Move up</button>
                <button role="menuitem" disabled={at === shown.length - 1} onClick={() => { const n = moved(c.path, at + 1); if (n) onOrder(n); }}>Move down</button>
                <button role="menuitem" disabled={at === 0} onClick={() => onJoin(c.path)}>Join with the one before</button>
                <button role="menuitem" onClick={() => onRemove(c.path)}>Move to the trash</button>
              </div>
            )}
          </li>
        ))}
      </ol>
      {!readOnly && (
        <button type="button" className="low-btn rail-add" onClick={onAdd}>
          <Plus size={14} /> Chapter
        </button>
      )}
      <div className="rail-foot">
        {book.goal > 0 && <progress max={1} value={done} aria-label="Words written" />}
        <span>
          {book.words.toLocaleString()}
          {book.goal > 0 ? ` of ${book.goal.toLocaleString()} words` : ' words'}
        </span>
        {today > 0 && <span>{today.toLocaleString()} today</span>}
      </div>
    </nav>
  );
};
