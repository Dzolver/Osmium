import { describe, expect, it } from 'vitest';
import {
  backspaceInList, checkboxShortcut, enterInList, indentItems, levels, orderedLabel, outdentItems, parseItem, renumber, toggleChecks, toggleList,
} from '../src/shared/lists';

const L = (s: string) => s.split('\n');
const J = (l: string[] | null | undefined) => l?.join('\n') ?? null;
const enter = (s: string, i: number, at?: number) => {
  const l = L(s);
  const r = enterInList(l, i, at ?? l[i].length);
  return r && [J(r.lines), r.line, r.at];
};

describe('numbered lists (0.15)', () => {
  it('continues the list and renumbers what follows', () => {
    expect(enter('1. a', 0)).toEqual(['1. a\n2. ', 1, 3]);
    expect(enter('1. a\n2. b', 0)).toEqual(['1. a\n2. \n3. b', 1, 3]);
    expect(enter('1. hello world', 0, 8)).toEqual(['1. hello\n2. world', 1, 3]);
    expect(enter('5) a', 0)).toEqual(['5) a\n6) ', 1, 3]);
    expect(enter('- a', 0)).toEqual(['- a\n- ', 1, 2]);
    expect(enter('plain', 0)).toBeNull();
  });

  it('leaves the list on an empty item, one level at a time', () => {
    expect(enter('1. a\n   1. b\n   2. ', 2)).toEqual(['1. a\n   1. b\n2. ', 2, 3]);
    expect(enter('1. a\n2. ', 1)).toEqual(['1. a\n', 1, 0]);
    expect(enter('- [ ] ', 0)).toEqual(['', 0, 0]);
  });

  it('nests with Tab, restarts at 1 and closes the gap it left', () => {
    expect(J(indentItems(L('1. a\n2. b\n3. c'), 1, 1))).toBe('1. a\n   1. b\n2. c');
    expect(J(indentItems(L('1. a\n   1. b\n2. c'), 2, 2))).toBe('1. a\n   1. b\n   2. c');
    expect(J(indentItems(L('1. a\n2. b\n   1. x\n3. c'), 1, 1))).toBe('1. a\n   1. b\n      1. x\n2. c');
    expect(J(indentItems(L('1. a\n2. b\n3. c'), 1, 2))).toBe('1. a\n   1. b\n   2. c');
    expect(J(indentItems(L('- a\n- b'), 1, 1))).toBe('- a\n  - b');
    expect(indentItems(L('1. a'), 0, 0)).toBeNull();
    expect(indentItems(L('1. a\n   1. b'), 1, 1)).toBeNull();
    expect(indentItems(L('text\n1. a'), 1, 1)).toBeNull();
  });

  it('un-nests with Shift+Tab and takes the numbering of the level it joins', () => {
    expect(J(outdentItems(L('1. a\n   1. b\n   2. c\n2. d'), 1, 1))).toBe('1. a\n2. b\n   1. c\n3. d');
    expect(J(outdentItems(L('1. a\n   - b\n2. c'), 1, 1))).toBe('1. a\n2. b\n3. c');
    expect(outdentItems(L('1. a'), 0, 0)).toBeNull();
  });

  it('Tab then Shift+Tab gives the same list back', () => {
    const src = L('1. a\n2. b\n   - x\n   - y\n3. c\n4. d');
    for (const i of [1, 4, 5]) {
      const there = indentItems(src, i, i)!;
      expect(J(outdentItems(there, i, i))).toBe(J(src));
    }
  });

  it('moves children along when a number gets wider', () => {
    const nine = Array.from({ length: 9 }, (_, i) => `${i + 1}. x`);
    const src = [...nine, '9. y', '   - child', '   more'];
    expect(renumber(src, 0, src.length - 1).slice(9)).toEqual(['10. y', '    - child', '    more']);
  });

  it('keeps a list that starts elsewhere, and separate lists apart', () => {
    expect(J(renumber(L('5. a\n9. b'), 0, 1))).toBe('5. a\n6. b');
    expect(enter('1. a\n\ntext\n\n1. z', 0)?.[0]).toBe('1. a\n2. \n\ntext\n\n1. z');
    expect(J(renumber(L('1. a\n\n3. b'), 0, 2))).toBe('1. a\n\n2. b');
  });

  it('labels levels like Word', () => {
    expect([1, 2, 27].map((n) => orderedLabel(n, 1))).toEqual(['a.', 'b.', 'aa.']);
    expect([1, 4, 9].map((n) => orderedLabel(n, 2))).toEqual(['i.', 'iv.', 'ix.']);
    expect(orderedLabel(3, 3, ')')).toBe('3)');
    const lv = levels(L('1. a\n   - b\n     1. c\ntext'), 0, 3);
    expect([...lv.values()]).toEqual([{ depth: 0, orderedDepth: 0 }, { depth: 1, orderedDepth: 1 }, { depth: 2, orderedDepth: 1 }]);
  });

  it('does not take rules, years in text or bold for items', () => {
    for (const s of ['---', '* * *', '**bold**', '1.5 metres', '-dash', 'a. b']) expect(parseItem(s)).toBeNull();
  });
});

describe('checkboxes (0.15)', () => {
  it('are made by typing brackets and a space', () => {
    expect(checkboxShortcut('[]')).toBe('- [ ] ');
    expect(checkboxShortcut('-[]')).toBe('- [ ] ');
    expect(checkboxShortcut('  - [ ]')).toBe('  - [ ] ');
    expect(checkboxShortcut('* [x]')).toBe('* [x] ');
    expect(checkboxShortcut('2. []')).toBe('2. [ ] ');
    for (const s of ['see []', '[[', '[a]', '[[]', '- x []']) expect(checkboxShortcut(s)).toBeNull();
  });

  it('continue unchecked, and Backspace takes them apart step by step', () => {
    expect(enter('- [x] done', 0)).toEqual(['- [x] done\n- [ ] ', 1, 6]);
    expect(J(backspaceInList(L('- [ ] a'), 0, 6)?.lines)).toBe('- a');
    expect(J(backspaceInList(L('- a'), 0, 2)?.lines)).toBe('a');
    expect(J(backspaceInList(L('1. a\n   1. b'), 1, 6)?.lines)).toBe('1. a\n2. b');
    expect(backspaceInList(L('- a'), 0, 3)).toBeNull();
  });

  it('toggle over a selection', () => {
    expect(J(toggleChecks(L('- [ ] a\n- [x] b'), 0, 1))).toBe('- [x] a\n- [x] b');
    expect(J(toggleChecks(L('- [x] a\n- [x] b'), 0, 1))).toBe('- [ ] a\n- [ ] b');
    expect(J(toggleChecks(L('buy milk\n- eggs\n1. tea'), 0, 2))).toBe('- [ ] buy milk\n- [ ] eggs\n1. [ ] tea');
  });

  it('toolbar buttons convert between kinds and back to text', () => {
    expect(J(toggleList(L('a\n\nb'), 0, 2, 'ordered'))).toBe('1. a\n\n2. b');
    expect(J(toggleList(L('1. a\n2. b'), 0, 1, 'ordered'))).toBe('a\nb');
    expect(J(toggleList(L('1. a\n2. b'), 0, 1, 'bullet'))).toBe('- a\n- b');
    expect(J(toggleList(L('- [x] a'), 0, 0, 'bullet'))).toBe('- a');
    expect(J(toggleList([''], 0, 0, 'task'))).toBe('- [ ] ');
  });

  it('random edits never lose text', () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    let lines = L('1. aa\n2. bb\n3. cc\n- dd\n- [ ] ee\n5. ff\nplain gg\n1. hh');
    const words = (l: string[]) => l.join(' ').match(/[a-z]{2,}/g)!.sort().join(' ');
    const want = words(lines);
    for (let k = 0; k < 3000; k++) {
      const a = rnd(lines.length);
      const b = Math.min(lines.length - 1, a + rnd(3));
      const kinds = ['bullet', 'ordered', 'task'] as const;
      const op = [
        () => indentItems(lines, a, b), () => outdentItems(lines, a, b), () => toggleChecks(lines, a, b), () => toggleList(lines, a, b, kinds[rnd(3)]),
        () => (lines.length < 20 ? enterInList(lines, a, lines[a].length)?.lines : null),
        () => backspaceInList(lines, a, parseItem(lines[a])?.textAt ?? 0)?.lines,
      ][rnd(6)]();
      if (op) lines = op;
      expect(words(lines)).toBe(want);
    }
  });
});
