/** Code blocks in the note editor: a box with line numbers, the language's name and a copy button. */
import { EditorSelection, StateField, type EditorState, type Text } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type KeyBinding } from '@codemirror/view';
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { codeFences, fenceAt, type Fence } from '../../shared/code/fences';
import { isUnrealCode, languageOf } from '../../shared/code/languageNames';
import { languageChoices, languageLabel } from './highlight';
import { copyButton } from './mountCode';

interface Blocks {
  fences: Fence[];
  /** C++ in this note is Unreal's, so every block of it is called that. */
  unreal: boolean;
}

function read(doc: Text): Blocks {
  const text = doc.toString();
  const fences = codeFences(text);
  return { fences, unreal: fences.some((f) => languageOf(f.info).kind === 'cpp' && isUnrealCode(text.slice(f.headTo, f.footFrom < 0 ? f.to : f.footFrom))) };
}

export const codeBlocks = StateField.define<Blocks>({
  create: (s) => read(s.doc),
  update: (v, tr) => (tr.docChanged ? read(tr.state.doc) : v),
});

export const fencesOf = (state: EditorState): readonly Fence[] => state.field(codeBlocks, false)?.fences ?? [];
/** In the code itself or on the lines around it. */
export const inCode = (state: EditorState, pos: number): boolean => fenceAt(fencesOf(state), pos) !== null;

export type PickLanguage = (at: { x: number; y: number }, from: number) => void;

class HeadWidget extends WidgetType {
  constructor(readonly label: string, readonly from: number, readonly pick: PickLanguage | null) {
    super();
  }
  eq(o: HeadWidget): boolean {
    return o.label === this.label && o.from === this.from && Boolean(o.pick) === Boolean(this.pick);
  }
  toDOM(): HTMLElement {
    const b = document.createElement(this.pick ? 'button' : 'span');
    b.className = 'code-lang';
    b.textContent = this.label || 'Code';
    if (b instanceof HTMLButtonElement) {
      b.type = 'button';
      b.title = 'Change the language';
      b.setAttribute('aria-haspopup', 'dialog');
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => {
        const box = b.getBoundingClientRect();
        this.pick?.({ x: box.left, y: box.bottom + 4 }, this.from);
      });
    }
    return b;
  }
  ignoreEvent(): boolean {
    return true;
  }
}

class CopyWidget extends WidgetType {
  constructor(readonly from: number) {
    super();
  }
  eq(o: CopyWidget): boolean {
    return o.from === this.from;
  }
  toDOM(view: EditorView): HTMLElement {
    const b = copyButton(() => {
      const f = fenceAt(fencesOf(view.state), view.posAtDOM(b));
      if (!f) return '';
      return codeOf(view.state.doc, f);
    });
    b.addEventListener('mousedown', (e) => e.preventDefault());
    return b;
  }
  ignoreEvent(): boolean {
    return true;
  }
}

export function codeOf(doc: Text, f: Fence): string {
  const to = f.footFrom < 0 ? f.to : f.footFrom - 1;
  return to > f.headTo ? doc.sliceString(f.headTo + 1, to) : '';
}

const headLine = Decoration.line({ class: 'cm-code-line cm-code-head', attributes: { spellcheck: 'false' } });
const footLine = Decoration.line({ class: 'cm-code-line cm-code-foot', attributes: { spellcheck: 'false' } });
const sourceLine = Decoration.line({ class: 'cm-code-source', attributes: { spellcheck: 'false' } });

/** What to draw for one line of a block. */
export function codeLineDecorations(state: EditorState, line: { from: number; to: number; number: number; length: number }, f: Fence, live: boolean, pick: PickLanguage | null): Array<{ from: number; to: number; deco: Decoration }> {
  if (!live) return [{ from: line.from, to: line.from, deco: sourceLine }];
  const sel = state.selection.main;
  const active = sel.from <= f.to && sel.to >= f.from;
  if (line.from === f.from) {
    const out = [{ from: line.from, to: line.from, deco: headLine }];
    if (!active) {
      const { unreal } = state.field(codeBlocks);
      out.push({ from: line.from, to: line.to, deco: Decoration.replace({ widget: new HeadWidget(languageLabel(f.info, unreal), f.from, state.readOnly ? null : pick) }) });
    }
    out.push({ from: line.to, to: line.to, deco: Decoration.widget({ widget: new CopyWidget(f.from), side: 1 }) });
    return out;
  }
  if (line.from === f.footFrom) {
    const out = [{ from: line.from, to: line.from, deco: footLine }];
    if (!active && line.length) out.push({ from: line.from, to: line.to, deco: Decoration.replace({}) });
    return out;
  }
  const first = state.doc.lineAt(f.from).number;
  const count = state.doc.lineAt(f.to).number - first;
  const last = f.footFrom < 0 && line.to >= f.to ? ' cm-code-last' : '';
  return [{ from: line.from, to: line.from, deco: Decoration.line({ class: `cm-code-line cm-code-row${last}`, attributes: { spellcheck: 'false', 'data-n': String(line.number - first), style: `--digits: ${Math.max(2, String(count).length)}` } }) }];
}

/** After ```: names of languages. Inside code: nothing, so that #include isn't taken for a tag. */
export function codeCompletions(context: CompletionContext): CompletionResult | null | 'pass' {
  const f = fenceAt(fencesOf(context.state), context.pos);
  if (!f) return 'pass';
  if (context.pos > f.headTo) return null;
  const line = context.state.doc.lineAt(context.pos);
  const m = /^[ \t]*(?:`{3,}|~{3,})([\w+#-]*)$/.exec(line.text.slice(0, context.pos - line.from));
  if (!m || (!m[1] && !context.explicit && f.footFrom >= 0)) return null;
  const options: Completion[] = languageChoices().map((c, i) => ({
    label: c.info, displayLabel: c.name, detail: c.info, boost: i < 24 ? 24 - i : -10,
    apply: (view: EditorView, _c: Completion, from: number, to: number) => {
      const end = view.state.doc.lineAt(to).to;
      view.dispatch({ changes: { from, to: end, insert: c.info }, selection: { anchor: from + c.info.length } });
    },
  }));
  return { from: context.pos - m[1].length, options, validFor: /^[\w+#-]*$/ };
}

/** Enter behind an opening ``` that has no end yet: add the end, so the rest of the note doesn't become code. */
export const closeFenceKey: KeyBinding = {
  key: 'Enter',
  run(view) {
    const { state } = view;
    const sel = state.selection.main;
    if (!sel.empty || state.readOnly) return false;
    const f = fenceAt(fencesOf(state), sel.head);
    if (!f || f.footFrom >= 0 || sel.head !== f.headTo) return false;
    const indent = /^[ \t]*/.exec(state.doc.lineAt(f.from).text)![0];
    view.dispatch({ changes: { from: sel.head, insert: `\n${indent}\n${indent}${f.marks}` }, selection: EditorSelection.cursor(sel.head + 1 + indent.length), scrollIntoView: true, userEvent: 'input' });
    return true;
  },
};

/** One step of indentation, the way the block does it already. */
function indentStep(code: string): string {
  const m = /^(\t| {2,8})\S/m.exec(code);
  return !m || m[1] === '\t' ? (m ? '\t' : '    ') : m[1];
}

/** Enter in code keeps the indentation, and goes one step in after an opening bracket (or a colon in Python). */
export const codeNewline: KeyBinding = {
  key: 'Enter',
  run(view) {
    const { state } = view;
    const sel = state.selection.main;
    const f = state.readOnly || state.selection.ranges.length > 1 ? null : fenceAt(fencesOf(state), sel.from);
    if (!f || sel.from <= f.headTo || sel.to > (f.footFrom < 0 ? f.to : f.footFrom - 1)) return false;
    const line = state.doc.lineAt(sel.from);
    const before = line.text.slice(0, sel.from - line.from);
    const indent = /^[ \t]*/.exec(before)![0];
    const python = languageLabel(f.info) === 'Python';
    const deeper = /[{([]\s*$/.test(before) || (python && /:\s*$/.test(before));
    const step = deeper ? indentStep(codeOf(state.doc, f)) : '';
    const closes = deeper && /^[ \t]*[})\]]/.test(state.sliceDoc(sel.to, state.doc.lineAt(sel.to).to));
    const insert = `\n${indent}${step}`;
    view.dispatch({ changes: { from: sel.from, to: sel.to, insert: closes ? `${insert}\n${indent}` : insert }, selection: EditorSelection.cursor(sel.from + insert.length), scrollIntoView: true, userEvent: 'input' });
    return true;
  },
};

/** Tab puts in a step at the cursor; with a selection the lines move, as everywhere. */
export const codeTab: KeyBinding = {
  key: 'Tab',
  run(view) {
    const { state } = view;
    const sel = state.selection.main;
    const f = state.readOnly || !sel.empty || state.selection.ranges.length > 1 ? null : fenceAt(fencesOf(state), sel.head);
    if (!f || sel.head <= f.headTo || (f.footFrom >= 0 && sel.head >= f.footFrom)) return false;
    view.dispatch(state.update(state.replaceSelection(indentStep(codeOf(state.doc, f))), { scrollIntoView: true, userEvent: 'input' }));
    return true;
  },
};

/** A closing brace typed on an empty line moves one step out. */
export const codeBrace = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== '}' || from !== to || view.state.readOnly) return false;
  const f = fenceAt(fencesOf(view.state), from);
  if (!f || from <= f.headTo) return false;
  const line = view.state.doc.lineAt(from);
  if (!line.text || line.text.trim() || from !== line.to || line.number < 2) return false;
  const step = indentStep(codeOf(view.state.doc, f));
  const above = view.state.doc.line(line.number - 1).text;
  // Already moved out by hand.
  if (!line.text.endsWith(step) || /^[ \t]*/.exec(above)![0].length > line.text.length) return false;
  view.dispatch({ changes: { from: line.to - step.length, to: line.to, insert: '}' }, selection: EditorSelection.cursor(line.to - step.length + 1), userEvent: 'input.type' });
  return true;
});

/** A new block around the selected lines, or an empty one. */
export function insertCodeBlock(view: EditorView, info: string): void {
  const { state } = view;
  if (state.readOnly) return;
  const sel = state.selection.main;
  const inside = fenceAt(fencesOf(state), sel.head);
  if (inside) return setLanguage(view, inside.from, info);
  const first = state.doc.lineAt(sel.from);
  const last = state.doc.lineAt(sel.to);
  const wrap = !sel.empty;
  const code = wrap ? state.doc.sliceString(first.from, last.to) : '';
  const from = wrap || !first.text.trim() ? first.from : first.to;
  const to = wrap || !first.text.trim() ? last.to : first.to;
  // Longer marks when the code has some of its own.
  const marks = '`'.repeat(Math.max(3, ...[...code.matchAll(/^[ \t]*(`{3,})/gm)].map((m) => m[1].length + 1)));
  const lead = from === first.to && first.text.trim() ? '\n\n' : first.number > 1 && state.doc.line(first.number - 1).text.trim() ? '\n' : '';
  const tail = last.number < state.doc.lines ? (state.doc.line(last.number + 1).text.trim() ? '\n' : '') : '\n';
  const head = `${lead}${marks}${info}\n`;
  view.dispatch({ changes: { from, to, insert: `${head}${code}\n${marks}${tail}` }, selection: EditorSelection.cursor(from + head.length + code.length), scrollIntoView: true, userEvent: 'input' });
  view.focus();
}

export function setLanguage(view: EditorView, from: number, info: string): void {
  const f = fencesOf(view.state).find((x) => x.from === from);
  if (!f || view.state.readOnly) return;
  const line = view.state.doc.lineAt(f.from);
  const at = line.from + /^[ \t]*/.exec(line.text)![0].length + f.marks.length;
  view.dispatch({ changes: { from: at, to: line.to, insert: info }, userEvent: 'input' });
}
