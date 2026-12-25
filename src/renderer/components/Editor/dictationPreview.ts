/** The words being recognized, shown greyed at the cursor until they are final (0.15). Never saved. */
import { StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, WidgetType } from '@codemirror/view';

export const setPreview = StateEffect.define<string | null>();

class PreviewWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  eq(o: PreviewWidget) {
    return o.text === this.text;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'cm-dictation-preview';
    el.setAttribute('aria-hidden', 'true');
    el.textContent = ` ${this.text}`;
    return el;
  }
}

const field = StateField.define<string | null>({
  create: () => null,
  update: (v, tr) => tr.effects.reduce<string | null>((a, e) => (e.is(setPreview) ? e.value : a), v),
});

export const dictationPreview = [
  // The recorder floats over the bottom of the note: keep the line being written above it.
  EditorView.scrollMargins.of((view) => (view.dom.closest('.note-body')?.querySelector('.dictation-bar') ? { bottom: 92 } : null)),
  field,
  EditorView.decorations.compute([field, 'selection', 'doc'], (state) => {
    const text = state.field(field);
    return text ? Decoration.set([Decoration.widget({ widget: new PreviewWidget(text), side: 1 }).range(state.selection.main.head)]) : Decoration.none;
  }),
];
