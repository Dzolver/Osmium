import React, { useMemo, useState } from 'react';
import { FileDown, ImagePlus, Pencil, Plus } from 'lucide-react';
import { coverOf, type Book, type NewBook } from '../../shared/book/book';
import { DEFAULT_LAYOUT, type BookLayout } from '../../shared/book/paper';
import { PaperPicker } from './PaperPicker';
import type { VaultEntry } from '../../shared/types';


export const BookCover: React.FC<{ book: Pick<Book, 'title' | 'author'>; picture: string | null }> = ({ book, picture }) => {
  const { hue, kind } = coverOf(book.title);
  if (picture) return <img className="book-cover" src={picture} alt="" draggable={false} />;
  return (
    <span className={`book-cover made kind-${kind}`} style={{ '--hue': hue } as React.CSSProperties} aria-hidden="true">
      <b>{book.title}</b>
      <i>{book.author}</i>
    </span>
  );
};

type Form = { book: Book | null };

/** All books of the vault on shelves (0.33). */
export const BooksView: React.FC<{
  books: Book[];
  entries: VaultEntry[];
  author: string;
  readOnly: boolean;
  onOpen: (b: Book) => void;
  onCreate: (b: NewBook, cover: File | null) => Promise<void>;
  onUpdate: (b: Book, change: { title: string; author: string; shelf: string; goal: number; layout: BookLayout }, cover: File | null | undefined) => Promise<void>;
  onExport: (b: Book) => void;
}> = ({ books, entries, author, readOnly, onOpen, onCreate, onUpdate, onExport }) => {
  const [form, setForm] = useState<Form | null>(null);
  const shelves = useMemo(() => {
    const m = new Map<string, Book[]>();
    for (const b of books) (m.get(b.shelf) ?? m.set(b.shelf, []).get(b.shelf)!).push(b);
    // Books without a shelf first
    return [...m].sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)));
  }, [books]);
  const versions = useMemo(() => new Map(entries.filter((e) => e.kind === 'attachment').map((e) => [e.path, e.modifiedAt ?? 0])), [entries]);
  const picture = (b: Book) => (b.cover && versions.has(b.cover) ? window.osmium.getAssetUrl(b.cover) : null);
  return (
    <div className="books">
      <div className="books-in">
        <header>
          <h1>Books</h1>
          {!readOnly && books.length > 0 && (
            <button type="button" className="low-btn primary" onClick={() => setForm({ book: null })}>
              <Plus size={15} /> New book
            </button>
          )}
        </header>
        {books.length === 0 && (
          <div className="books-empty">
            <p>Write a book chapter by chapter, with your notes beside it.</p>
            {!readOnly && <button type="button" className="low-btn primary" onClick={() => setForm({ book: null })}>Start a book</button>}
          </div>
        )}
        {shelves.map(([shelf, list]) => (
          <section key={shelf} className="shelf" aria-label={shelf || 'Books'}>
            <ul>
              {list.map((b) => (
                <li key={b.path}>
                  <button type="button" className="book" onClick={() => onOpen(b)} aria-label={`${b.title}, ${b.chapters.length} chapters, ${b.words.toLocaleString()} words`}>
                    <BookCover book={b} picture={picture(b)} />
                  </button>
                  <div className="book-info">
                    <b title={b.title}>{b.title}</b>
                    <span>
                      {b.words.toLocaleString()}
                      {b.goal > 0 ? ` of ${b.goal.toLocaleString()}` : ' words'}
                    </span>
                    {b.goal > 0 && <progress max={1} value={Math.min(1, b.words / b.goal)} aria-label="Words written" />}
                    <div className="book-tools">
                      {!readOnly && <button type="button" className="icon-btn" aria-label={`Edit ${b.title}`} title="Title, shelf, goal, paper, cover" onClick={() => setForm({ book: b })}><Pencil size={14} /></button>}
                      <button type="button" className="icon-btn" aria-label={`Export ${b.title}`} title="Export" disabled={!b.chapters.length} onClick={() => onExport(b)}><FileDown size={14} /></button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <div className="shelf-board">{shelf}</div>
          </section>
        ))}
      </div>
      {form && (
        <BookForm
          key={form.book?.path ?? ''}
          book={form.book}
          author={author}
          shelves={[...new Set(books.map((b) => b.shelf).filter(Boolean))]}
          picture={form.book ? picture(form.book) : null}
          onClose={() => setForm(null)}
          onSave={async (v, cover) => {
            setForm(null);
            if (form.book) await onUpdate(form.book, v, cover);
            else await onCreate(v, cover ?? null);
          }}
        />
      )}
    </div>
  );
};

const BookForm: React.FC<{
  book: Book | null;
  author: string;
  shelves: string[];
  picture: string | null;
  onClose: () => void;
  onSave: (v: { title: string; author: string; shelf: string; goal: number; layout: BookLayout }, cover: File | null | undefined) => Promise<void>;
}> = ({ book, author, shelves, picture, onClose, onSave }) => {
  const [title, setTitle] = useState(book?.title ?? '');
  const [by, setBy] = useState(book?.author ?? author);
  const [shelf, setShelf] = useState(book?.shelf ?? '');
  const [goal, setGoal] = useState(String(book ? book.goal || '' : 80000));
  const [layout, setLayout] = useState(book?.layout ?? DEFAULT_LAYOUT);
  /** Undefined: as it was. Null: taken away. */
  const [cover, setCover] = useState<File | null | undefined>(undefined);
  const url = useMemo(() => (cover ? URL.createObjectURL(cover) : null), [cover]);
  React.useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const shown = cover === undefined ? picture : url;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        className="modal-card book-form"
        role="dialog"
        aria-modal="true"
        aria-label={book ? 'Edit book' : 'New book'}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) void onSave({ title: title.trim(), author: by.trim(), shelf: shelf.trim(), goal: Math.max(0, Math.round(Number(goal.replace(/[\s,.]/g, '')) || 0)), layout }, cover);
        }}
      >
        <div className="book-form-cover">
          <BookCover book={{ title: title || 'Your book', author: by }} picture={shown} />
          <label className="low-btn">
            <ImagePlus size={14} /> Cover picture
            <input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) setCover(f); e.target.value = ''; }} />
          </label>
          {shown && <button type="button" className="low-btn" onClick={() => setCover(null)}>Remove picture</button>}
        </div>
        <div className="book-form-fields">
          <h2>{book ? 'Edit book' : 'New book'}</h2>
          <label><span>Title</span><input className="low-input" autoFocus maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label><span>Author</span><input className="low-input" maxLength={120} value={by} onChange={(e) => setBy(e.target.value)} /></label>
          <label><span>Shelf</span><input className="low-input" maxLength={60} list="book-shelves" placeholder="For example a series" value={shelf} onChange={(e) => setShelf(e.target.value)} /></label>
          <datalist id="book-shelves">{shelves.map((s) => <option key={s} value={s} />)}</datalist>
          <label><span>Goal in words</span><input className="low-input" inputMode="numeric" value={goal} onChange={(e) => setGoal(e.target.value)} /></label>
          <PaperPicker layout={layout} onChange={setLayout} />
          <div className="export-buttons">
            <button type="button" className="low-btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="low-btn primary" disabled={!title.trim()}>{book ? 'Save' : 'Start writing'}</button>
          </div>
        </div>
      </form>
    </div>
  );
};
