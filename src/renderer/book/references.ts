/**
 * Names of notes in the text you are writing (0.33): which one the cursor is on, for the Reference
 * panel, and where to underline them. One per window; editors report to it, the panel listens.
 */
import { NameIndex } from '../../shared/book/names';
import { isBookNote } from '../../shared/book/book';
import type { ParsedNote } from '../../shared/types';

const MARK_KEY = 'osmium.names.mark';
const inBook = (n: ParsedNote) => isBookNote(n) || n.tags.some((t) => t.toLowerCase() === 'chapter');

class References {
  private notes: Record<string, ParsedNote> = {};
  private built: Record<string, ParsedNote> | null = null;
  private made: NameIndex | null = null;
  private listeners = new Set<() => void>();
  private version = 0;
  /** The note shown in the panel. */
  shown: string | null = null;
  pinned = false;
  /** Names in the note that is being written, in the order they appear. */
  inText: { path: string; names: string[] } = { path: '', names: [] };
  /** Underline names in chapters. */
  mark = ((): boolean => {
    try {
      return localStorage.getItem(MARK_KEY) !== 'off';
    } catch {
      return true;
    }
  })();

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getVersion = (): number => this.version;
  private tell(): void {
    this.version++;
    for (const fn of [...this.listeners]) fn();
  }

  setNotes(notes: Record<string, ParsedNote>): void {
    if (notes === this.notes) return;
    this.notes = notes;
    if (this.shown && !notes[this.shown]) this.show(null);
  }
  /** Built when first needed, and again only when a name was added, changed or removed. */
  index(): NameIndex {
    if (this.made && this.built !== this.notes && sameNames(this.built!, this.notes)) this.built = this.notes;
    if (!this.made || this.built !== this.notes) {
      this.made = new NameIndex(this.notes, inBook);
      this.built = this.notes;
    }
    return this.made;
  }

  setMark(on: boolean): void {
    this.mark = on;
    try {
      localStorage.setItem(MARK_KEY, on ? 'on' : 'off');
    } catch {
      /* until the window closes */
    }
    this.tell();
  }
  show(path: string | null, pin = false): void {
    if (this.shown === path && this.pinned === (pin && path !== null)) return;
    this.shown = path;
    this.pinned = pin && path !== null;
    this.tell();
  }
  setPinned(on: boolean): void {
    this.pinned = on && this.shown !== null;
    this.tell();
  }
  /** The cursor moved in a note. Between names the last one stays. */
  look(note: string, line: string, at: number): void {
    if (this.pinned) return;
    const hit = this.index().nameAt(line, at);
    if (hit && hit.path !== note) this.show(hit.path);
  }
  scan(note: string, text: string): void {
    const names = [...new Set(this.index().find(text.slice(0, 400_000)).map((h) => h.path))].filter((p) => p !== note);
    if (this.inText.path === note && this.inText.names.join('\n') === names.join('\n')) return;
    this.inText = { path: note, names };
    if (!this.pinned && (!this.shown || this.shown === note)) this.shown = names[0] ?? null;
    this.tell();
  }
}

function sameNames(a: Record<string, ParsedNote>, b: Record<string, ParsedNote>): boolean {
  const keys = Object.keys(b);
  if (Object.keys(a).length !== keys.length) return false;
  return keys.every((k) => {
    const p = a[k];
    const q = b[k];
    return p === q || (p !== undefined && p.title === q.title && p.aliases.join('|') === q.aliases.join('|') && inBook(p) === inBook(q));
  });
}

export const references = new References();
