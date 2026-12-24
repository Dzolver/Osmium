/**
 * In live preview the properties block (`---` … `---`) is hidden: the note details form shows it
 * (0.14). Source mode shows the text as it is.
 */
import { Annotation, EditorSelection, EditorState, StateField, type Extension, type Text, type Transaction } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { extractFrontmatter } from '../../../shared/parser/markdownParser';

/** Put on edits made by the details form, which may change the hidden block. */
export const formEdit = Annotation.define<boolean>();

/**
 * Where the visible text starts: just after the properties block, or 0 when there is none, it isn't
 * finished yet, or its YAML has a mistake (then it stays visible so it can be fixed).
 */
export function hiddenUntil(text: string): number {
  if (!text.startsWith('---')) return 0;
  const fm = extractFrontmatter(text);
  if (fm.error || fm.bodyStartOffset === 0) return 0;
  // The last newline must exist, so there is a line to put the cursor on.
  return text[fm.bodyStartOffset - 1] === '\n' ? fm.bodyStartOffset : 0;
}

const MAX_BLOCK = 40_000;
let last = { text: '', end: 0 };
function hiddenEnd(doc: Text): number {
  if (doc.lines < 3 || doc.line(1).text !== '---') return 0;
  const text = doc.sliceString(0, MAX_BLOCK);
  // Most edits are below the block: while its text is the same, so is the answer.
  if (last.end > 0 && text.startsWith(last.text)) return last.end;
  const end = hiddenUntil(text);
  if (end > 0) last = { text: text.slice(0, end), end };
  return end;
}

class NothingWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const el = document.createElement('div');
    el.className = 'cm-hidden-properties';
    return el;
  }
}
const hide = Decoration.replace({ block: true, widget: new NothingWidget() });

export function hiddenProperties(isLive: () => boolean, refreshes: (tr: Transaction) => boolean): Extension {
  const build = (state: EditorState): DecorationSet => {
    const end = isLive() ? hiddenEnd(state.doc) : 0;
    return end > 0 ? Decoration.set([hide.range(0, end - 1)]) : Decoration.none;
  };
  const field = StateField.define<DecorationSet>({
    create: build,
    update: (value, tr) => (tr.docChanged || refreshes(tr) ? build(tr.state) : value),
    provide: (f) => [EditorView.decorations.from(f), EditorView.atomicRanges.of((v) => v.state.field(f, false) ?? Decoration.none)],
  });

  /** Typing and deleting can't reach into the hidden block, and the cursor never sits in it. */
  const guard = EditorState.transactionFilter.of((tr) => {
    if (!isLive()) return tr;
    if (tr.docChanged && !tr.annotation(formEdit) && (tr.isUserEvent('input') || tr.isUserEvent('delete'))) {
      const end = hiddenEnd(tr.startState.doc);
      if (end > 0) {
        let touches = false;
        tr.changes.iterChangedRanges((from) => {
          if (from < end) touches = true;
        });
        if (touches) return [];
      }
    }
    const end = tr.docChanged || tr.selection || tr.effects.length ? hiddenEnd(tr.newDoc) : 0;
    const sel = tr.newSelection;
    if (end === 0 || !sel.ranges.some((r) => r.from < end)) return tr;
    const fixed = EditorSelection.create(
      sel.ranges.map((r) => EditorSelection.range(Math.max(end, r.anchor), Math.max(end, r.head))),
      sel.mainIndex
    );
    return [tr, { selection: fixed, sequential: true }];
  });

  return [field, guard];
}

/** The smallest single change that turns one text into the other (null when they are equal). */
export function textChange(from: string, to: string): { from: number; to: number; insert: string } | null {
  if (from === to) return null;
  const max = Math.min(from.length, to.length);
  let a = 0;
  while (a < max && from.charCodeAt(a) === to.charCodeAt(a)) a++;
  let b = 0;
  while (b < max - a && from.charCodeAt(from.length - 1 - b) === to.charCodeAt(to.length - 1 - b)) b++;
  return { from: a, to: from.length - b, insert: to.slice(a, to.length - b) };
}
