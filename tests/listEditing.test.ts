// @vitest-environment jsdom
import { history, undo } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { listEditing, toggleListKind } from '../src/renderer/components/Editor/listEditing';

// jsdom has no layout, which CodeMirror measures when it scrolls to the caret.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

function editor(text: string, live = true) {
  const at = text.indexOf('|');
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc: text.replace('|', ''),
      selection: { anchor: Math.max(0, at) },
      extensions: [listEditing(() => live, () => false), history(), markdown({ base: markdownLanguage })],
    }),
  });
  const show = () => {
    const h = view.state.selection.main.head;
    const d = view.state.doc.toString();
    return `${d.slice(0, h)}|${d.slice(h)}`;
  };
  return {
    view, show,
    key: (key: string, mods: KeyboardEventInit = {}) => { runScopeHandlers(view, new KeyboardEvent('keydown', { key, ...mods }), 'editor'); return show(); },
    type: (t: string) => {
      for (const ch of t) {
        const { from, to } = view.state.selection.main;
        if (!view.state.facet(EditorView.inputHandler).some((h) => h(view, from, to, ch, () => view.state.update({}))))
          view.dispatch({ changes: { from, to, insert: ch }, selection: { anchor: from + 1 }, userEvent: 'input.type' });
      }
      return show();
    },
  };
}

describe('list keys in the editor (0.15)', () => {
  it('writes a nested list the way Word does', () => {
    const e = editor('|');
    e.type('1. Intro'); e.key('Enter'); e.type('Body'); e.key('Enter');
    expect(e.key('Tab')).toBe('1. Intro\n2. Body\n   1. |');
    e.type('First'); e.key('Enter'); e.type('Second'); e.key('Enter');
    expect(e.key('Enter')).toBe('1. Intro\n2. Body\n   1. First\n   2. Second\n3. |');
    e.type('End');
    expect(e.key('Tab', { shiftKey: true })).toBe('1. Intro\n2. Body\n   1. First\n   2. Second\n3. End|');
    expect([...e.view.dom.querySelectorAll('.cm-list-label')].map((n) => n.textContent)).toEqual(['1.', '2.', 'a.', 'b.', '3.']);
  });

  it('makes, checks and continues checkboxes', () => {
    const e = editor('|');
    expect(e.type('[] milk')).toBe('- [ ] milk|');
    expect(e.key('Enter', { ctrlKey: true })).toBe('- [x] milk|');
    expect(e.key('Enter')).toBe('- [x] milk\n- [ ] |');
    (e.view.dom.querySelector('.cm-list-box') as HTMLInputElement).click();
    expect(e.view.state.doc.line(1).text).toBe('- [ ] milk');
    expect(e.key('Backspace')).toBe('- [ ] milk\n- |');
    expect(e.key('Backspace')).toBe('- [ ] milk\n|');
  });

  it('changes the kind of an empty item by typing another marker', () => {
    const e = editor('- [ ] a|');
    e.key('Enter');
    expect(e.type('- b')).toBe('- [ ] a\n- b|');
    e.key('Enter');
    expect(e.type('1. c')).toBe('- [ ] a\n- b\n1. c|');
    e.key('Enter');
    expect(e.type('[] d')).toBe('- [ ] a\n- b\n1. c\n2. [ ] d|');
  });

  it('renumbers after a delete, in one undo step', () => {
    const e = editor('1. a\n2. b\n3. c');
    e.view.dispatch({ changes: { from: 5, to: 10 }, userEvent: 'delete.selection' });
    expect(e.view.state.doc.toString()).toBe('1. a\n2. c');
    undo(e.view);
    expect(e.view.state.doc.toString()).toBe('1. a\n2. b\n3. c');
  });

  it('leaves code and ordinary text alone', () => {
    const e = editor('```\n1. a|\n```');
    expect(e.key('Enter')).toBe('```\n1. a|\n```'); // no other keymap here, so nothing happens
    expect(e.type(' [] ')).toContain('[] ');
    expect(editor('some text|').key('Tab')).toBe('some text|');
  });

  it('keeps the caret behind the marker in live preview only', () => {
    const go = (live: boolean) => { const e = editor('x\n1. abc|', live); e.view.dispatch({ selection: { anchor: 2 }, userEvent: 'select.pointer' }); return e; };
    expect(go(true).show()).toBe('x\n1. |abc');
    expect(go(true).key('ArrowLeft')).toBe('x|\n1. abc');
    expect(go(false).show()).toBe('x\n|1. abc');
  });

  it('converts a selection with the toolbar buttons', () => {
    const e = editor('a\nb');
    e.view.dispatch({ selection: { anchor: 0, head: 3 } });
    toggleListKind(e.view, 'ordered');
    expect(e.view.state.doc.toString()).toBe('1. a\n2. b');
  });

  it('does nothing when the note is read-only', () => {
    const view = new EditorView({ state: EditorState.create({ doc: '- [ ] a', extensions: [listEditing(() => true, () => false), EditorState.readOnly.of(true)] }) });
    (view.dom.querySelector('.cm-list-box') as HTMLInputElement).click();
    expect(view.state.doc.toString()).toBe('- [ ] a');
  });
});
