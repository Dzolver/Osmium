/** The editor as a page of a book (0.33): Enter, quotes, scene breaks, the chapter's name above the text, and names of notes. */
import { completionStatus } from '@codemirror/autocomplete';
import { Prec, StateEffect, type EditorState, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, keymap, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { backspaceKey, enterKey, smartTyping, type TextEdit } from '../../shared/book/typing';
import { UNTITLED } from '../../shared/book/book';
import { hiddenUntil } from '../components/Editor/hiddenProperties';
import { inCode } from '../code/editorCode';
import { pager } from './pager';
import { references } from './references';

export interface ChapterPage {
  number: number;
  title: string;
  /** Curly quotes, long dashes. */
  smart: boolean;
  onRename: (title: string) => void;
  /** A new chapter behind this one, with the text that stood behind the cursor. */
  onSplit: (rest: string, at: number) => void;
  onGo: (step: 1 | -1) => void;
  /** How many pages it has; 0 when it is too long for pages. */
  onPages?: (n: number) => void;
}
type PageRef = { current: ChapterPage | null };

const put = (view: EditorView, e: TextEdit, event: string): true => {
  view.dispatch({ changes: { from: e.from, to: e.to, insert: e.insert }, selection: { anchor: e.cursor }, scrollIntoView: true, userEvent: event });
  return true;
};
const free = (s: EditorState) => !s.readOnly && s.selection.main.empty && s.selection.ranges.length === 1 && completionStatus(s) !== 'active' && !inCode(s, s.selection.main.head);

const isBreak = (text: string) => /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(text);
class BreakWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'chapter-break';
    el.textContent = '* * *';
    return el;
  }
}
const breakMark = Decoration.replace({ widget: new BreakWidget() });
const breakLine = Decoration.line({ class: 'chapter-break-line' });

export function chapterMode(page: PageRef, isLive: () => boolean): Extension {
  const on = () => page.current !== null && isLive();
  const start = (s: EditorState) => hiddenUntil(s.doc.sliceString(0, 40_000));

  const keys = Prec.highest(
    keymap.of([
      {
        key: 'Enter',
        run: (view) => {
          if (!on() || !free(view.state)) return false;
          const r = enterKey(view.state.doc.toString(), view.state.selection.main.head, start(view.state));
          if (!r) return false;
          put(view, r, r.kind === 'chapter' ? 'delete.split' : 'input');
          if (r.kind === 'chapter') page.current!.onSplit(r.rest, r.cursor);
          return true;
        },
        shift: (view) => {
          if (!on() || view.state.readOnly) return false;
          view.dispatch(view.state.replaceSelection('\n'), { scrollIntoView: true, userEvent: 'input' });
          return true;
        },
      },
      {
        key: 'Backspace',
        run: (view) => {
          if (!on() || !free(view.state)) return false;
          const r = backspaceKey(view.state.doc.toString(), view.state.selection.main.head, start(view.state));
          return r ? put(view, r, 'delete.backward') : false;
        },
      },
      { key: 'Alt-ArrowDown', run: () => (on() ? (page.current!.onGo(1), true) : false) },
      { key: 'Alt-ArrowUp', run: () => (on() ? (page.current!.onGo(-1), true) : false) },
    ])
  );

  const typing = EditorView.inputHandler.of((view, from, to, text) => {
    if (!on() || !page.current!.smart || text.length !== 1 || view.composing || view.state.readOnly || inCode(view.state, from)) return false;
    const line = view.state.doc.lineAt(from);
    const r = smartTyping(line.text.slice(0, from - line.from), text);
    if (!r || from - r.back < line.from) return false;
    view.dispatch({ changes: { from: from - r.back, to, insert: r.insert }, selection: { anchor: from - r.back + r.insert.length }, scrollIntoView: true, userEvent: 'input.type' });
    return true;
  });

  const breaks = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = this.build(view);
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.viewportChanged || u.selectionSet || u.transactions.some((t) => t.effects.length)) this.decorations = this.build(u.view);
      }
      build(view: EditorView): DecorationSet {
        if (!on()) return Decoration.none;
        const out: Range<Decoration>[] = [];
        const here = view.state.doc.lineAt(view.state.selection.main.head).number;
        const min = start(view.state);
        for (const { from, to } of view.visibleRanges)
          for (let p = from; p <= to; ) {
            const line = view.state.doc.lineAt(p);
            if (line.from >= min && isBreak(line.text)) {
              out.push(breakLine.range(line.from));
              if (line.number !== here) out.push(breakMark.range(line.from, line.to));
            }
            p = line.to + 1;
          }
        return Decoration.set(out, true);
      }
    },
    { decorations: (v) => v.decorations }
  );

  /** Number and title, scrolling with the text. */
  const head = ViewPlugin.fromClass(
    class {
      dom = document.createElement('div');
      number = document.createElement('div');
      input = document.createElement('input');
      constructor(readonly view: EditorView) {
        this.dom.className = 'chapter-head';
        this.number.className = 'chapter-number';
        this.input.className = 'chapter-title';
        this.input.setAttribute('aria-label', 'Title of the chapter');
        this.input.placeholder = 'Add a title';
        this.input.maxLength = 120;
        this.input.addEventListener('keydown', (e) => {
          if ((e.key === 'Enter' && !e.isComposing) || e.key === 'Escape' || e.key === 'ArrowDown') {
            e.preventDefault();
            if (e.key === 'Escape') this.input.value = page.current?.title ?? '';
            view.focus();
          }
          e.stopPropagation();
        });
        this.input.addEventListener('blur', () => {
          const p = page.current;
          const v = this.input.value.trim();
          if (p && v !== p.title) p.onRename(v || UNTITLED);
        });
        this.dom.append(this.number, this.input);
        view.scrollDOM.append(this.dom);
        this.update();
      }
      update() {
        const p = on() ? page.current : null;
        this.dom.hidden = !p;
        if (!p) return;
        this.number.textContent = `Chapter ${p.number}`;
        this.input.readOnly = this.view.state.readOnly;
        if (document.activeElement !== this.input && this.input.value !== p.title) this.input.value = p.title;
      }
      destroy() {
        this.dom.remove();
      }
    }
  );
  return [keys, typing, breaks, head, pager(on, (n) => page.current?.onPages?.(n))];
}

const redraw = StateEffect.define<null>();
const nameMark = (path: string) => Decoration.mark({ class: 'note-name-mark', attributes: { 'data-name-path': path } });

/** Underlines names of notes in chapters and reports the one at the cursor, in every note. */
export function noteNames(notePath: string, page: PageRef, isLive: () => boolean): Extension {
  let lookTimer = 0;
  let scanTimer = 0;
  return [
    ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        off: () => void;
        seen = references.mark;
        constructor(readonly view: EditorView) {
          this.decorations = this.build(view);
          this.scan(300);
          this.off = references.subscribe(() => {
            if (references.mark === this.seen) return;
            this.seen = references.mark;
            view.dispatch({ effects: redraw.of(null) });
          });
        }
        update(u: ViewUpdate) {
          if (u.docChanged || u.viewportChanged || u.transactions.some((t) => t.effects.length)) this.decorations = this.build(u.view);
          if (u.selectionSet || u.docChanged) {
            clearTimeout(lookTimer);
            lookTimer = window.setTimeout(() => {
              const s = u.view.state;
              const line = s.doc.lineAt(s.selection.main.head);
              if (u.view.hasFocus) references.look(notePath, line.text.length > 20_000 ? '' : line.text, s.selection.main.head - line.from);
            }, 160);
          }
          if (u.docChanged) this.scan(900);
        }
        scan(ms: number) {
          clearTimeout(scanTimer);
          scanTimer = window.setTimeout(() => references.scan(notePath, this.view.state.doc.toString()), ms);
        }
        build(view: EditorView): DecorationSet {
          if (!page.current || !isLive() || !references.mark) return Decoration.none;
          const out: Range<Decoration>[] = [];
          for (const { from, to } of view.visibleRanges) {
            const a = view.state.doc.lineAt(from).from;
            for (const h of references.index().find(view.state.doc.sliceString(a, to))) if (h.path !== notePath) out.push(nameMark(h.path).range(a + h.from, a + h.to));
          }
          return Decoration.set(out, true);
        }
        destroy() {
          clearTimeout(lookTimer);
          clearTimeout(scanTimer);
          this.off();
        }
      },
      { decorations: (v) => v.decorations }
    ),
    EditorView.domEventHandlers({
      click: (e) => {
        const path = (e.target as HTMLElement | null)?.closest?.('[data-name-path]')?.getAttribute('data-name-path');
        if (path && !references.pinned) references.show(path);
        return false;
      },
    }),
  ];
}
