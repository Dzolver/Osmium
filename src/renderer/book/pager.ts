/**
 * Pages in the editor (0.40): when a sheet is full, the text goes on with the next one below it.
 * The text itself stays one note without breaks in it; the room between two sheets is a widget, also
 * in the middle of a paragraph. All lines are kept in the page while this is on, because where a page
 * ends depends on every line before it.
 */
import { StateEffect, StateField, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { breakPages, type Piece, type Row } from '../../shared/book/breaks';

/** Longer chapters are one long sheet. A chapter of a novel has about 25,000 letters. */
const LONGEST = 300_000;

interface Gap {
  pos: number;
  /** Before a whole line, or inside one. */
  block: boolean;
  height: number;
}
class GapWidget extends WidgetType {
  constructor(readonly gap: Gap) {
    super();
  }
  eq(o: GapWidget) {
    return o.gap.height === this.gap.height && o.gap.block === this.gap.block;
  }
  toDOM() {
    const el = document.createElement(this.gap.block ? 'div' : 'span');
    el.className = 'page-gap';
    el.style.height = `${this.gap.height}px`;
    el.setAttribute('aria-hidden', 'true');
    return el;
  }
  updateDOM(el: HTMLElement) {
    if ((el.tagName === 'DIV') !== this.gap.block) return false;
    el.style.height = `${this.gap.height}px`;
    return true;
  }
  get estimatedHeight() {
    return this.gap.block ? this.gap.height : -1;
  }
  ignoreEvent() {
    return false;
  }
}
const setGaps = StateEffect.define<Gap[]>();
const gapField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, tr) {
    set = set.map(tr.changes);
    for (const e of tr.effects)
      if (e.is(setGaps)) set = Decoration.set(e.value.map((g): Range<Decoration> => Decoration.widget({ widget: new GapWidget(g), block: g.block, side: -1000 }).range(g.pos)), true);
    return set;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** The rows of a line of text as they stand on the screen. */
function rowsOf(line: HTMLElement, box: DOMRect, zero: number): Row[] {
  const range = document.createRange();
  range.selectNodeContents(line);
  const mid: Array<{ top: number; bottom: number }> = [];
  for (const r of range.getClientRects()) {
    if (!r.height) continue;
    const last = mid[mid.length - 1];
    if (last && r.top < (last.top + last.bottom) / 2) {
      last.top = Math.min(last.top, r.top);
      last.bottom = Math.max(last.bottom, r.bottom);
    } else if (!last || r.top > last.top) mid.push({ top: r.top, bottom: r.bottom });
  }
  if (mid.length < 2) return [{ top: box.top - zero, bottom: box.bottom - zero }];
  return mid.map((_, i) => ({ top: (i ? (mid[i - 1].bottom + mid[i].top) / 2 : box.top) - zero, bottom: (i < mid.length - 1 ? (mid[i].bottom + mid[i + 1].top) / 2 : box.bottom) - zero }));
}
/** The first letter below this height in a line, as a place in its text. */
function letterBelow(line: HTMLElement, y: number): { node: Text; at: number } | null {
  const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const below = (node: Text, i: number) => {
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    const rects = range.getClientRects();
    // The space at the end of a row has no room of its own.
    const r = rects[rects.length - 1];
    return r ? (r.top + r.bottom) / 2 > y : false;
  };
  for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
    const n = node.length;
    if (!n || !below(node, n - 1)) continue;
    let [a, b] = [0, n - 1];
    while (a < b) {
      const m = (a + b) >> 1;
      if (below(node, m)) b = m;
      else a = m + 1;
    }
    return { node, at: a };
  }
  return null;
}

export function pager(isOn: () => boolean, onPages: (n: number) => void): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      sheets = document.createElement('div');
      gaps: Gap[] = [];
      pages = 0;
      on = false;
      typed = false;
      gone = false;
      /** Milliseconds the last look took; a long chapter is looked at again when the typing pauses. */
      cost = 0;
      later = 0;
      constructor(readonly view: EditorView) {
        this.sheets.className = 'page-sheets';
        this.sheets.setAttribute('aria-hidden', 'true');
        view.scrollDOM.prepend(this.sheets);
        this.follow();
        document.fonts.addEventListener('loadingdone', this.schedule);
        this.schedule();
      }
      /** Keep every line on the page, as the editor does for printing. */
      follow() {
        const on = isOn();
        const paged = on && this.view.state.doc.length <= LONGEST;
        const inner = (this.view as unknown as { viewState: { printing: boolean } }).viewState;
        if (inner && inner.printing !== paged) {
          inner.printing = paged;
          this.view.requestMeasure();
        }
        this.on = paged;
        this.sheets.hidden = !on;
        if (on && !paged) this.count(0);
      }
      update(u: ViewUpdate) {
        if (u.docChanged && u.transactions.some((t) => t.isUserEvent('input') || t.isUserEvent('delete') || t.isUserEvent('undo') || t.isUserEvent('redo'))) this.typed = true;
        this.follow();
        if (u.docChanged || u.geometryChanged || u.viewportChanged || u.selectionSet || u.focusChanged || u.transactions.some((t) => t.effects.length)) {
          if (this.cost < 6 || (!this.typed && !this.later)) this.schedule();
          else if (u.docChanged || !this.later) {
            clearTimeout(this.later);
            this.later = window.setTimeout(() => {
              this.later = 0;
              this.schedule();
            }, 160);
          }
        }
      }
      schedule = () => {
        if (this.gone) return;
        this.view.requestMeasure({ key: this, read: () => this.read(), write: (found) => void (found && queueMicrotask(() => this.put(found))) });
      };
      /** 0: one long sheet. */
      count(n: number) {
        if (n === this.pages && this.sheets.childElementCount) return;
        this.pages = n;
        this.sheets.classList.toggle('long', n === 0);
        const want = Math.max(1, n);
        while (this.sheets.childElementCount > want) this.sheets.lastElementChild!.remove();
        while (this.sheets.childElementCount < want) {
          const el = document.createElement('div');
          el.className = 'paper-sheet';
          el.dataset.page = String(this.sheets.childElementCount + 1);
          el.append(document.createElement('i'));
          this.sheets.append(el);
        }
        this.view.scrollDOM.style.setProperty('--pages', String(want));
        queueMicrotask(() => onPages(n));
      }
      read(): { gaps: Gap[]; pages: number } | null {
        const { view } = this;
        // An input method would lose its place.
        if (!this.on || view.composing || this.gone) return null;
        if (!this.sheets.childElementCount) this.count(1);
        const { contentDOM: content, scrollDOM } = view;
        const top = scrollDOM.scrollTop;
        const began = performance.now();
        view.dom.classList.add('measuring-pages');
        try {
          const all = [...this.sheets.children] as HTMLElement[];
          const sheet = all[0].getBoundingClientRect();
          const room = all[0].firstElementChild!.getBoundingClientRect();
          if (!room.height || !content.offsetWidth) return null;
          const step = sheet.height + parseFloat(getComputedStyle(this.sheets).rowGap || '0');
          const zero = content.getBoundingClientRect().top + parseFloat(getComputedStyle(content).paddingTop) + content.clientTop;
          const shape = { step, room: room.height, head: zero - room.top };
          const els: HTMLElement[] = [];
          const pieces: Piece[] = [];
          // Only the lines at the end of a page need their rows; that is known after a first look.
          for (const el of content.children as Iterable<HTMLElement>) {
            if (el.classList.contains('page-gap')) continue;
            const box = el.getBoundingClientRect();
            if (!box.height) continue;
            const line = el.classList.contains('cm-line');
            const blank = line && !el.textContent!.replace(/[\u200b\ufeff]/g, '').trim() && !el.querySelector('img, canvas, .cm-widget, [contenteditable="false"]:not(.page-gap)');
            const ends = Boolean(el.querySelector('.osmium-pagebreak-divider')) || el.classList.contains('osmium-pagebreak-divider');
            els.push(el);
            pieces.push({
              rows: line && !blank && !ends ? rowsOf(el, box, zero) : [{ top: box.top - zero, bottom: box.bottom - zero }],
              ...(blank ? { blank } : {}), ...(ends ? { ends } : {}),
              ...(line && el.querySelector('.cm-osm-heading, .cm-live-h1, .cm-live-h2, .cm-live-h3, .cm-live-h4, .cm-live-h5, .cm-live-h6') ? { heading: true } : {}),
            });
          }
          const { breaks, pages } = breakPages(pieces, shape);
          const gaps: Gap[] = [];
          for (const b of breaks) {
            const el = els[b.piece];
            const height = Math.round(b.gap * 4) / 4;
            if (b.row === 0) gaps.push({ pos: view.state.doc.lineAt(view.posAtDOM(el)).from, block: true, height });
            else {
              const at = letterBelow(el, pieces[b.piece].rows[b.row].top + zero);
              if (at) gaps.push({ pos: view.posAtDOM(at.node, at.at), block: false, height });
            }
          }
          return { gaps, pages };
        } catch {
          // The page is between two states; the next look finds it.
          return null;
        } finally {
          view.dom.classList.remove('measuring-pages');
          if (scrollDOM.scrollTop !== top) scrollDOM.scrollTop = top;
          this.cost = performance.now() - began;
        }
      }
      put({ gaps, pages }: { gaps: Gap[]; pages: number }) {
        const { view } = this;
        if (this.gone || !this.on) return;
        this.count(pages);
        const now: Gap[] = [];
        view.state.field(gapField).between(0, view.state.doc.length, (pos, _to, d) => void now.push({ ...(d.spec.widget as GapWidget).gap, pos }));
        const same = now.length === gaps.length && now.every((g, i) => g.pos === gaps[i].pos && g.block === gaps[i].block && Math.abs(g.height - gaps[i].height) < 0.6);
        const typed = this.typed;
        this.typed = false;
        if (same || gaps.some((g) => g.pos > view.state.doc.length)) return;
        // What is being typed can have moved to the next sheet.
        view.dispatch({ effects: [setGaps.of(gaps), ...(typed ? [EditorView.scrollIntoView(view.state.selection.main.head, { y: 'nearest', yMargin: 60 })] : [])] });
      }
      destroy() {
        this.gone = true;
        clearTimeout(this.later);
        document.fonts.removeEventListener('loadingdone', this.schedule);
        this.sheets.remove();
      }
    },
    { eventHandlers: { compositionend() { this.schedule(); } } }
  );
  return [gapField, plugin];
}
