/**
 * Lists and checkboxes in the editor (0.15): Enter, Tab, Shift+Tab, Backspace and Ctrl+Enter, the
 * `[] ` shortcut, automatic numbering, and live-preview markers with a clickable checkbox.
 * The rules themselves are in shared/lists.ts.
 */
import type { SyntaxNode } from '@lezer/common';
import { syntaxTree } from '@codemirror/language';
import { EditorState, Prec, RangeSetBuilder, type ChangeSpec, type Extension, type Text, type Transaction } from '@codemirror/state';
import { Decoration, EditorView, keymap, ViewPlugin, WidgetType, type Command, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import {
  backspaceInList, changeKind, checkboxShortcut, enterInList, indentItems, levels, listBlock, orderedLabel, outdentItems, parseItem, renumber,
  setChecked, toggleChecks, toggleList, type EnterResult, type LevelInfo, type ListKind,
} from '../../../shared/lists';

const REACH = 1500;

/** Code blocks and the properties block are left alone. */
function inCode(state: EditorState, pos: number): boolean {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1); n; n = n.parent) {
    if (/^(FencedCode|CodeText|HTMLBlock)$/.test(n.name)) return true;
  }
  return false;
}

/** Lines around `at` (enough for any normal list), and the number of the first one. */
function windowOf(doc: Text, from: number, to = from): { lines: string[]; base: number } {
  const base = Math.max(1, from - REACH);
  const lines: string[] = [];
  for (let n = base; n <= Math.min(doc.lines, to + REACH); n++) lines.push(doc.line(n).text);
  return { lines, base };
}

/** Changes that turn `before` into `after` (same number of lines), touching only what differs. */
function lineChanges(doc: Text, base: number, before: readonly string[], after: readonly string[]): ChangeSpec[] {
  const out: ChangeSpec[] = [];
  before.forEach((old, i) => {
    const now = after[i];
    if (old === now) return;
    let a = 0;
    while (a < old.length && a < now.length && old[a] === now[a]) a++;
    let b = 0;
    while (b < old.length - a && b < now.length - a && old[old.length - 1 - b] === now[now.length - 1 - b]) b++;
    const at = doc.line(base + i).from;
    out.push({ from: at + a, to: at + old.length - b, insert: now.slice(a, now.length - b) });
  });
  return out;
}

function overLines(op: (lines: readonly string[], a: number, b: number) => string[] | null, consume = true): Command {
  return (view) => {
    const { state } = view;
    if (state.readOnly) return false;
    const sel = state.selection.main;
    const first = state.doc.lineAt(sel.from);
    const last = state.doc.lineAt(sel.to);
    if (consume && (!parseItem(first.text) || inCode(state, first.to))) return false;
    const w = windowOf(state.doc, first.number, last.number);
    const next = op(w.lines, first.number - w.base, last.number - w.base);
    if (!next) return consume;
    const changes = state.changes(lineChanges(state.doc, w.base, w.lines, next));
    if (changes.empty) return true;
    // Keep the caret after a marker that was just inserted in front of it.
    view.dispatch({ changes, selection: sel.empty ? { anchor: changes.mapPos(sel.head, 1) } : undefined, userEvent: 'input.list', scrollIntoView: true });
    return true;
  };
}

function atCaret(op: (lines: readonly string[], i: number, at: number) => EnterResult | null): Command {
  return (view) => {
    const { state } = view;
    const sel = state.selection.main;
    if (state.readOnly || !sel.empty || state.selection.ranges.length > 1) return false;
    const line = state.doc.lineAt(sel.head);
    if (!parseItem(line.text) || inCode(state, line.to)) return false;
    const w = windowOf(state.doc, line.number);
    const i = line.number - w.base;
    const r = op(w.lines, i, sel.head - line.from);
    if (!r) return false;
    // A split adds one line; everything else keeps the number of lines.
    const split = r.lines.length > w.lines.length;
    const changes: ChangeSpec[] = split
      ? [{ from: line.from, to: line.to, insert: `${r.lines[i]}\n${r.lines[i + 1]}` },
         ...lineChanges(state.doc, line.number + 1, w.lines.slice(i + 1), r.lines.slice(i + 2)),
         ...lineChanges(state.doc, w.base, w.lines.slice(0, i), r.lines.slice(0, i))]
      : lineChanges(state.doc, w.base, w.lines, r.lines);
    const set = state.changes(changes);
    const caretLine = set.apply(state.doc).line(w.base + r.line);
    view.dispatch({ changes: set, selection: { anchor: caretLine.from + r.at }, userEvent: 'input.list', scrollIntoView: true });
    return true;
  };
}

const splitItem = atCaret(enterInList);
const enter: Command = (view) => {
  const sel = view.state.selection.main;
  if (!sel.empty && !view.state.readOnly && parseItem(view.state.doc.lineAt(sel.from).text)) {
    view.dispatch(view.state.replaceSelection(''), { userEvent: 'delete.selection' });
  }
  return splitItem(view);
};

/** Shift+Enter: a new line inside the same item. */
const softBreak: Command = (view) => {
  const { state } = view;
  const sel = state.selection.main;
  const item = parseItem(state.doc.lineAt(sel.head).text);
  if (state.readOnly || !item || inCode(state, sel.head)) return false;
  const insert = `\n${' '.repeat(item.childCol)}`;
  view.dispatch({ changes: { from: sel.from, to: sel.to, insert }, selection: { anchor: sel.from + insert.length }, userEvent: 'input', scrollIntoView: true });
  return true;
};

const tab: Command = overLines(indentItems);
const shiftTab: Command = overLines(outdentItems);

export const toggleListKind = (view: EditorView, kind: ListKind) => overLines((l, a, b) => toggleList(l, a, b, kind), false)(view);
export const toggleCheckbox: Command = overLines(toggleChecks, false);

const shortcut = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== ' ' || from !== to || view.state.readOnly) return false;
  const line = view.state.doc.lineAt(from);
  const before = line.text.slice(0, from - line.from);
  const made = checkboxShortcut(before) ?? (from === line.to ? changeKind(before) : null);
  if (!made || inCode(view.state, from)) return false;
  view.dispatch({ changes: { from: line.from, to: from, insert: made }, selection: { anchor: line.from + made.length }, userEvent: 'input.type' });
  return true;
});

/** Deleting, moving or pasting items keeps the numbers in order, as part of the same undo step. */
const autoNumber = EditorState.transactionFilter.of((tr: Transaction) => {
  if (!tr.docChanged || !(tr.isUserEvent('delete') || tr.isUserEvent('move') || tr.isUserEvent('input.paste') || tr.isUserEvent('input.drop'))) return tr;
  if (tr.startState.readOnly) return tr;
  let at = -1;
  let lines = false;
  tr.changes.iterChanges((fromA, toA, fromB, _toB, inserted) => {
    if (at < 0) at = fromB;
    if (inserted.lines > 1 || tr.startState.doc.lineAt(fromA).number !== tr.startState.doc.lineAt(toA).number) lines = true;
  });
  if (!lines || inCode(tr.startState, Math.min(at, tr.startState.doc.length))) return tr;
  const doc = tr.newDoc;
  const n = doc.lineAt(Math.min(at, doc.length)).number;
  const w = windowOf(doc, n);
  // The change may sit just above or below the list it affects.
  const near = [n, n + 1, n - 1].map((x) => x - w.base).find((i) => i >= 0 && i < w.lines.length && parseItem(w.lines[i]));
  if (near === undefined) return tr;
  const block = listBlock(w.lines, near);
  if (!block) return tr;
  const changes = lineChanges(doc, w.base, w.lines, renumber(w.lines, block.from, block.to));
  return changes.length ? [tr, { changes, sequential: true }] : tr;
});

class MarkWidget extends WidgetType {
  constructor(readonly label: string, readonly depth: number, readonly box: 'none' | 'open' | 'done', readonly canCheck: boolean) {
    super();
  }
  eq(o: MarkWidget) {
    return o.label === this.label && o.depth === this.depth && o.box === this.box && o.canCheck === this.canCheck;
  }
  toDOM(view: EditorView) {
    const el = document.createElement('span');
    el.className = 'cm-list-mark';
    el.style.setProperty('--list-depth', String(this.depth));
    if (this.label) {
      const text = document.createElement('span');
      text.className = 'cm-list-label';
      text.textContent = this.label;
      el.append(text);
    }
    if (this.box !== 'none') {
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.className = 'cm-list-box';
      box.checked = this.box === 'done';
      box.disabled = !this.canCheck;
      box.tabIndex = -1;
      box.setAttribute('aria-label', this.box === 'done' ? 'Done. Click to uncheck' : 'To do. Click to check');
      box.addEventListener('mousedown', (e) => e.preventDefault());
      box.addEventListener('click', (e) => {
        e.preventDefault();
        if (view.state.readOnly) return;
        const line = view.state.doc.lineAt(view.posAtDOM(el));
        const it = parseItem(line.text);
        if (!it?.box) return;
        const at = line.from + it.textAt - it.box.length;
        const now = setChecked(line.text, !it.checked);
        view.dispatch({ changes: { from: at, to: at + 3, insert: now.slice(at - line.from, at - line.from + 3) }, userEvent: 'input.check' });
      });
      el.append(box);
    }
    return el;
  }
  ignoreEvent(e: Event) {
    return e.type === 'mousedown' || e.type === 'click' ? (e.target as HTMLElement).tagName === 'INPUT' : false;
  }
}

function build(view: EditorView): { all: DecorationSet; marks: DecorationSet } {
  const all = new RangeSetBuilder<Decoration>();
  const marks = new RangeSetBuilder<Decoration>();
  const { doc } = view.state;
  let done = 0;
  for (const range of view.visibleRanges) {
    const first = Math.max(done + 1, doc.lineAt(range.from).number);
    const last = doc.lineAt(range.to).number;
    if (last < first) continue;
    done = last;
    // Start at the top of the list, so nesting is right when it begins off screen.
    const start = Math.max(1, first - 400);
    const lines: string[] = [];
    for (let n = start; n <= last; n++) lines.push(doc.line(n).text);
    let info: Map<number, LevelInfo> | null = null;
    for (let n = first; n <= last; n++) {
      const text = lines[n - start];
      const item = parseItem(text);
      if (!item || (!item.gap && !item.text)) continue; // a lone "-" may become something else
      const line = doc.line(n);
      if (inCode(view.state, Math.min(line.to, line.from + item.indent.length + 1))) continue;
      info ??= levels(lines, 0, lines.length - 1);
      const lv = info.get(n - start) ?? { depth: 0, orderedDepth: 0 };
      const label = item.ordered ? orderedLabel(item.number, lv.orderedDepth, item.marker.slice(-1)) : item.box ? '' : ['•', '◦', '▪'][lv.depth % 3];
      const wide = item.ordered && item.box !== '';
      all.add(line.from, line.from, Decoration.line({
        class: `cm-list-line${wide ? ' cm-list-wide' : ''}${item.checked ? ' cm-list-done' : ''}`,
        attributes: { style: `--list-depth:${lv.depth}` },
      }));
      const mark = Decoration.replace({ widget: new MarkWidget(label, lv.depth, item.box ? (item.checked ? 'done' : 'open') : 'none', !view.state.readOnly) });
      all.add(line.from, line.from + item.textAt, mark);
      marks.add(line.from, line.from + item.textAt, mark);
    }
  }
  return { all: all.finish(), marks: marks.finish() };
}

export function listEditing(isLive: () => boolean, refreshes: (u: ViewUpdate) => boolean): Extension {
  const empty = { all: Decoration.none, marks: Decoration.none };
  const plugin = ViewPlugin.fromClass(
    class {
      deco: { all: DecorationSet; marks: DecorationSet };
      constructor(view: EditorView) {
        this.deco = isLive() ? build(view) : empty;
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.viewportChanged || refreshes(u) || syntaxTree(u.startState) !== syntaxTree(u.state) || u.startState.readOnly !== u.state.readOnly)
          this.deco = isLive() ? build(u.view) : empty;
      }
    },
    {
      decorations: (v) => v.deco.all,
      provide: (p) => EditorView.atomicRanges.of((view) => view.plugin(p)?.deco.marks ?? Decoration.none),
    }
  );

  /** In live preview the caret can't sit in front of a marker, where typing would break the item. */
  const caret = EditorState.transactionFilter.of((tr) => {
    if (!isLive() || tr.docChanged || !tr.selection || !tr.isUserEvent('select')) return tr;
    const sel = tr.newSelection.main;
    if (!sel.empty || tr.newSelection.ranges.length > 1) return tr;
    const line = tr.newDoc.lineAt(sel.head);
    const item = parseItem(line.text);
    if (!item || (!item.gap && !item.text) || sel.head >= line.from + item.textAt || inCode(tr.startState, line.to)) return tr;
    const text = line.from + item.textAt;
    return [tr, { selection: { anchor: text }, sequential: true }];
  });
  /** Left arrow from the start of an item's text goes to the line above. */
  const left: Command = (view) => {
    const sel = view.state.selection.main;
    const line = view.state.doc.lineAt(sel.head);
    const item = isLive() && sel.empty ? parseItem(line.text) : null;
    if (!item || sel.head !== line.from + item.textAt || line.number === 1 || inCode(view.state, line.to)) return false;
    view.dispatch({ selection: { anchor: line.from - 1 }, scrollIntoView: true, userEvent: 'select' });
    return true;
  };

  return [
    plugin,
    caret,
    autoNumber,
    shortcut,
    Prec.high(
      keymap.of([
        { key: 'Enter', run: enter },
        { key: 'Shift-Enter', run: softBreak },
        { key: 'Backspace', run: atCaret(backspaceInList) },
        { key: 'Tab', run: tab, shift: shiftTab },
        { key: 'ArrowLeft', run: left },
        { key: 'Mod-Enter', run: toggleCheckbox },
        { key: 'Mod-Shift-7', run: (v) => toggleListKind(v, 'ordered') },
        { key: 'Mod-Shift-8', run: (v) => toggleListKind(v, 'bullet') },
        { key: 'Mod-Shift-9', run: (v) => toggleListKind(v, 'task') },
      ])
    ),
  ];
}
