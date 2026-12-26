/**
 * Milestone cards in the editor (0.12).
 *
 * `@@ 1350-03 | The Blight` lines become card headers in live view (date, title, era, warnings),
 * the text below gets a card border, cards can be dragged to reorder (dates never change), an
 * out-of-order card offers a suggested date, and "As of" folds every milestone after a date.
 * Source mode shows the raw text with the same card borders.
 */
import { inCode } from '../../code/editorCode';
import {
  RangeSetBuilder,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
} from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import {
  analyzeMilestones,
  moveMilestoneBlock,
  ordinalToDate,
  type ChronologyIndex,
  type ChronoMilestone,
} from '../../../shared/chronology/chronology';

export interface MilestoneContext {
  index: ChronologyIndex | null;
  /** Day ordinal: milestones after this are folded. */
  asOf: number | null;
  mode: 'live' | 'source';
  readOnly: boolean;
  /** Typing `@@` at the start of an empty line asks for the date picker. */
  onRequestMilestone?: (lineFrom: number) => void;
}

export const refreshMilestonesEffect = StateEffect.define<null>();

function eraOf(index: ChronologyIndex, at: number | null): string | null {
  if (at === null) return null;
  // Innermost era containing the date.
  let best: { name: string; depth: number } | null = null;
  for (const e of index.eras) {
    if (Number.isFinite(e.from) && at >= e.from && at <= e.to && (!best || e.depth > best.depth))
      best = e;
  }
  return best?.name ?? null;
}

class MilestoneHeaderWidget extends WidgetType {
  constructor(
    readonly m: ChronoMilestone,
    readonly era: string | null,
    readonly headerFrom: number,
    readonly ordinalIndex: number,
    readonly canEdit: boolean
  ) {
    super();
  }
  eq(other: MilestoneHeaderWidget): boolean {
    return (
      other.m.rawDate === this.m.rawDate &&
      other.m.title === this.m.title &&
      other.m.error === this.m.error &&
      other.m.outOfOrder?.suggestion === this.m.outOfOrder?.suggestion &&
      other.era === this.era &&
      other.headerFrom === this.headerFrom &&
      other.ordinalIndex === this.ordinalIndex &&
      other.canEdit === this.canEdit
    );
  }
  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement('span');
    el.className = 'osm-ms-head';
    el.setAttribute('data-ms-index', String(this.ordinalIndex));
    if (this.canEdit) {
      const grip = document.createElement('span');
      grip.className = 'osm-ms-grip';
      grip.textContent = '⋮⋮';
      grip.title = 'Drag to reorder (dates stay as written)';
      grip.addEventListener('mousedown', (e) => startDrag(view, this.ordinalIndex, e));
      el.appendChild(grip);
    }
    const date = document.createElement('span');
    date.className = 'osm-ms-date';
    date.textContent = this.m.rawDate;
    el.appendChild(date);
    if (this.m.title) {
      const t = document.createElement('span');
      t.className = 'osm-ms-title';
      t.textContent = this.m.title;
      el.appendChild(t);
    }
    if (this.era && this.era.toLowerCase() !== this.m.rawDate.toLowerCase()) {
      const e = document.createElement('span');
      e.className = 'osm-ms-era';
      e.textContent = this.era;
      el.appendChild(e);
    }
    if (this.m.error || this.m.outOfOrder) {
      const w = document.createElement('span');
      w.className = 'osm-ms-warn';
      w.setAttribute('role', 'note');
      if (this.m.error) {
        w.textContent = `⚠ ${this.m.error}`;
      } else if (this.m.outOfOrder) {
        w.append('⚠ Out of order');
        if (this.canEdit) {
          const b = document.createElement('button');
          b.textContent = `Use ${this.m.outOfOrder.suggestion}`;
          b.title = 'Change this date so the card fits between its neighbours';
          b.addEventListener('mousedown', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            replaceDate(view, this.headerFrom, this.m.rawDate, this.m.outOfOrder!.suggestion);
          });
          w.appendChild(b);
        }
      }
      el.appendChild(w);
    }
    // Clicking the card header puts the cursor on it so the raw text can be edited.
    el.addEventListener('mousedown', (e) => {
      if ((e.target as HTMLElement).closest('button, .osm-ms-grip')) return;
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.headerFrom + 3 } });
      view.focus();
    });
    return el;
  }
  ignoreEvent(): boolean {
    return true;
  }
}

class FoldedWidget extends WidgetType {
  constructor(
    readonly count: number,
    readonly label: string
  ) {
    super();
  }
  eq(o: FoldedWidget): boolean {
    return o.count === this.count && o.label === this.label;
  }
  toDOM(): HTMLElement {
    const el = document.createElement('div');
    el.className = 'osm-ms-folded';
    el.textContent = `${this.count} later milestone${this.count === 1 ? '' : 's'} hidden (as of ${this.label})`;
    return el;
  }
}

function replaceDate(view: EditorView, headerFrom: number, raw: string, next: string): void {
  const line = view.state.doc.lineAt(headerFrom);
  const idx = line.text.indexOf(raw, 2);
  if (idx < 0) return;
  view.dispatch({
    changes: { from: line.from + idx, to: line.from + idx + raw.length, insert: next },
    userEvent: 'input',
  });
}

/** Smallest change turning `a` into `b`, so undo and live collaboration see a tidy edit. */
function minimalChange(a: string, b: string): { from: number; to: number; insert: string } | null {
  if (a === b) return null;
  let s = 0;
  const max = Math.min(a.length, b.length);
  while (s < max && a.charCodeAt(s) === b.charCodeAt(s)) s++;
  let ea = a.length;
  let eb = b.length;
  while (ea > s && eb > s && a.charCodeAt(ea - 1) === b.charCodeAt(eb - 1)) {
    ea--;
    eb--;
  }
  return { from: s, to: ea, insert: b.slice(s, eb) };
}

function startDrag(view: EditorView, fromIndex: number, down: MouseEvent): void {
  down.preventDefault();
  down.stopPropagation();
  const heads = () =>
    Array.from(view.contentDOM.querySelectorAll<HTMLElement>('.osm-ms-head[data-ms-index]'));
  const source = heads().find((h) => Number(h.dataset.msIndex) === fromIndex);
  source?.closest('.cm-line')?.classList.add('osm-ms-dragging');
  let target: number | null = null;
  let marked: HTMLElement | null = null;
  const onMove = (e: MouseEvent) => {
    const list = heads();
    let best: { idx: number; el: HTMLElement } | null = null;
    for (const h of list) {
      const r = h.getBoundingClientRect();
      if (e.clientY >= r.top - 2) best = { idx: Number(h.dataset.msIndex), el: h };
    }
    marked?.classList.remove('osm-ms-drop');
    marked = null;
    if (!best) {
      target = 0;
      marked = (list[0]?.closest('.cm-line') as HTMLElement) ?? null;
    } else {
      // Below a header's midline means "after it": drop before the next card.
      const r = best.el.getBoundingClientRect();
      target = e.clientY > r.top + r.height / 2 ? best.idx + 1 : best.idx;
      const next = list.find((h) => Number(h.dataset.msIndex) === target);
      marked = (next?.closest('.cm-line') as HTMLElement) ?? null;
    }
    marked?.classList.add('osm-ms-drop');
  };
  const onUp = () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
    marked?.classList.remove('osm-ms-drop');
    source?.closest('.cm-line')?.classList.remove('osm-ms-dragging');
    if (target === null) return;
    const before = view.state.doc.toString();
    const after = moveMilestoneBlock(before, fromIndex, target);
    const change = minimalChange(before, after);
    if (change) view.dispatch({ changes: change, userEvent: 'move' });
  };
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
}

function build(state: EditorState, ctx: MilestoneContext): DecorationSet {
  const index = ctx.index;
  if (!index) return Decoration.none;
  const text = state.doc.toString();
  if (!text.includes('@@')) return Decoration.none;
  const ms = analyzeMilestones(text, index.calendar, index.eras, index.metrics);
  if (!ms.length) return Decoration.none;
  const doc = state.doc;
  const sel = state.selection.main;
  const builder = new RangeSetBuilder<Decoration>();
  const live = ctx.mode === 'live';
  const asOf = ctx.asOf;
  const label = asOf === null ? '' : String(ordinalToDate(asOf, index.calendar).year);

  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    const head = doc.line(m.line + 1);
    const end = doc.line(Math.min(m.endLine + 1, doc.lines));
    if (asOf !== null && m.at !== null && m.at > asOf) {
      // Fold this and every following later milestone into one line.
      let j = i;
      while (j + 1 < ms.length && ms[j + 1].at !== null && ms[j + 1].at! > asOf) j++;
      const last = doc.line(Math.min(ms[j].endLine + 1, doc.lines));
      builder.add(
        head.from,
        last.to,
        Decoration.replace({ widget: new FoldedWidget(j - i + 1, label), block: true })
      );
      i = j;
      continue;
    }
    const onHead = sel.from <= head.to && sel.to >= head.from;
    builder.add(head.from, head.from, Decoration.line({ class: 'osm-ms-head-line' }));
    if (live && !onHead) {
      builder.add(
        head.from,
        head.to,
        Decoration.replace({
          widget: new MilestoneHeaderWidget(m, eraOf(index, m.at), head.from, i, !ctx.readOnly),
        })
      );
    }
    for (let ln = head.number + 1; ln <= end.number; ln++) {
      const l = doc.line(ln);
      builder.add(l.from, l.from, Decoration.line({ class: 'osm-ms-body' }));
    }
  }
  return builder.finish();
}

/** The milestone-card extension; `ctxRef` is read on every rebuild. */
export function milestoneCards(ctxRef: { current: MilestoneContext }): Extension {
  const field = StateField.define<DecorationSet>({
    create: (state) => build(state, ctxRef.current),
    update(value, tr) {
      if (tr.docChanged || tr.selection || tr.effects.some((e) => e.is(refreshMilestonesEffect))) {
        return build(tr.state, ctxRef.current);
      }
      return value;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
  const trigger = EditorView.inputHandler.of((view, from, to, text) => {
    // "@@" typed at the start of an empty line opens the date picker.
    if (text !== '@' || ctxRef.current.readOnly || inCode(view.state, from) || !ctxRef.current.onRequestMilestone) return false;
    const line = view.state.doc.lineAt(from);
    if (line.text === '@' && from === line.from + 1 && to === from) {
      const lineFrom = line.from;
      setTimeout(() => ctxRef.current.onRequestMilestone?.(lineFrom), 0);
    }
    return false;
  });
  return [field, trigger];
}

/**
 * Where a milestone dated `at` belongs in the note text: the start of the first later milestone,
 * or after the last one (or the end of the note).
 */
export function milestoneInsertPos(
  text: string,
  index: ChronologyIndex,
  at: number
): { pos: number; needsGapBefore: boolean } {
  const ms = analyzeMilestones(text, index.calendar, index.eras, index.metrics);
  const lines = text.split('\n');
  const lineStart = (ln: number) => lines.slice(0, ln).reduce((s, l) => s + l.length + 1, 0);
  const later = ms.find((m) => m.at !== null && m.at > at);
  if (later) return { pos: lineStart(later.line), needsGapBefore: false };
  return { pos: text.length, needsGapBefore: true };
}
