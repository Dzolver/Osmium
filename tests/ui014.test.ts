// @vitest-environment jsdom
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { deleteCharBackward, selectAll } from '@codemirror/commands';
import { describe, expect, it } from 'vitest';
import { formEdit, hiddenProperties, hiddenUntil, textChange } from '../src/renderer/components/Editor/hiddenProperties';
import { dockAt, parseTerminalLayout } from '../src/renderer/components/Terminal/terminalDock';
import { checkNoteTitle, NOTE_TEMPLATES, templateContent } from '../src/shared/noteTemplates';
import { parseMarkdownNote } from '../src/shared/parser/markdownParser';
import { clampUiScale, DEFAULT_UI_SCALE, stepUiScale } from '../src/shared/uiScale';

describe('interface size', () => {
  it('steps, clamps and survives bad saved values', () => {
    expect(stepUiScale(1.15, 1)).toBe(1.3);
    expect(stepUiScale(1.15, -1)).toBe(1);
    expect(stepUiScale(1.2, -1)).toBe(1.15);
    expect(stepUiScale(2, 1)).toBe(2);
    expect(stepUiScale(0.8, -1)).toBe(0.8);
    expect(clampUiScale(99)).toBe(2);
    expect(clampUiScale('x')).toBe(DEFAULT_UI_SCALE);
    expect(clampUiScale(NaN)).toBe(DEFAULT_UI_SCALE);
  });
});

describe('terminal position', () => {
  it('starts on the right and remembers valid layouts only', () => {
    expect(parseTerminalLayout(null).dock).toBe('right');
    expect(parseTerminalLayout('{"dock":"bottom","side":9,"bottom":0.5}')).toEqual({ dock: 'bottom', side: 0.8, bottom: 0.5 });
    expect(parseTerminalLayout('{"dock":"top"').dock).toBe('right');
  });
  it('docks where it is dropped', () => {
    expect([dockAt(0.9, 0.3), dockAt(0.1, 0.3), dockAt(0.5, 0.9), dockAt(0.98, 0.95)]).toEqual(['right', 'left', 'bottom', 'right']);
  });
});

describe('note templates', () => {
  it('has the five templates and a blank one', () => {
    expect(NOTE_TEMPLATES.map((t) => t.name)).toEqual([
      'Blank note', 'Profile', 'Design Document', 'Literature Event', 'Coding Specification', 'Light Novel Chapter',
    ]);
  });
  it.each(NOTE_TEMPLATES.map((t) => [t.name, t] as const))('%s is a valid, tagged note', (_n, t) => {
    const text = templateContent(t.id, 'My $& Note');
    const note = parseMarkdownNote('My Note.md', text);
    expect(note.frontmatterError ?? null).toBeNull();
    expect(note.tags).toEqual(t.tag ? [t.tag] : []);
    expect(text).toContain('# My $& Note\n');
    expect(note.links).toHaveLength(0);
  });
  it('checks names', () => {
    expect(checkNoteTitle('  ')).toEqual({ ok: true, title: 'Untitled' });
    expect(checkNoteTitle('Aria.md')).toEqual({ ok: true, title: 'Aria' });
    for (const bad of ['a/b', '..', 'CON', 'x?', '[[a]]', 'end.']) expect(checkNoteTitle(bad).ok).toBe(false);
  });
});

describe('hidden properties in live preview', () => {
  const doc = '---\ntags: [a]\n---\n# T\n';
  const end = hiddenUntil(doc);
  const make = (text: string, live = true) =>
    new EditorView({ state: EditorState.create({ doc: text, extensions: [hiddenProperties(() => live, () => false)] }) });

  it('finds the block, but leaves unfinished or broken ones visible', () => {
    expect(doc.slice(end)).toBe('# T\n');
    expect(hiddenUntil('# T')).toBe(0);
    expect(hiddenUntil('---\ntags: [a]\n')).toBe(0);
    expect(hiddenUntil('---\ntags: [a\n---\nx')).toBe(0);
    expect(hiddenUntil('---\ntags: [a]\n---')).toBe(0);
  });

  it('keeps the cursor, typing and deleting out of it', () => {
    const v = make(doc);
    v.dispatch({ selection: { anchor: 2 } });
    expect(v.state.selection.main.head).toBe(end);
    deleteCharBackward(v);
    expect(v.state.doc.toString()).toBe(doc);
    v.dispatch({ changes: { from: end, insert: 'x' }, userEvent: 'input.type' });
    expect(v.state.doc.toString()).toBe(doc.replace('# T', 'x# T'));
    selectAll(v);
    v.dispatch(v.state.replaceSelection(''), { userEvent: 'delete.selection' });
    expect(v.state.doc.toString()).toBe(doc.slice(0, end));
    v.dispatch({ changes: { from: 4, to: 13, insert: 'tags: [b]' }, annotations: formEdit.of(true), userEvent: 'input.form' });
    expect(v.state.doc.toString()).toBe('---\ntags: [b]\n---\n');
    v.destroy();
  });

  it('does nothing in source mode', () => {
    const v = make(doc, false);
    v.dispatch({ selection: { anchor: 2 } });
    expect(v.state.selection.main.head).toBe(2);
    v.destroy();
  });

  it('changes only what differs', () => {
    expect(textChange('abc', 'abc')).toBeNull();
    expect(textChange('hello world', 'hello big world')).toEqual({ from: 6, to: 6, insert: 'big ' });
    expect(textChange('aaa', 'aa')).toEqual({ from: 2, to: 3, insert: '' });
  });
});
