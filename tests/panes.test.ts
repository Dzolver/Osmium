import { describe, expect, it } from 'vitest';
import { mayRestart } from '../src/main/restartRule';
import { addPane, dropEmpty, dropSide, layoutPanes, maySplit, moveEdge, removePane, splitTab, type TabPane } from '../src/renderer/panes';

type T = TabPane<{ id: string }>;
const pane = (id: string, ...tabs: string[]): T => ({ id, tabs: tabs.map((t) => ({ id: t })), activeTabId: tabs[0] ?? null });
const box = (panes: T[], id: string) => {
  const b = layoutPanes(panes).boxes.find((x) => x.id === id)!;
  return [b.x, b.y, b.w, b.h].map((n) => Math.round(n * 1000) / 1000);
};

describe('split view', () => {
  it('puts a tab beside or below, in half of the room', () => {
    let p = splitTab([pane('a', '1', '2', '3')], 'a', '2', 'a', 'right', 'b');
    expect(p.map((x) => x.tabs.map((t) => t.id))).toEqual([['1', '3'], ['2']]);
    p = splitTab(p, 'a', '3', 'b', 'down', 'c');
    expect(box(p, 'a')).toEqual([0, 0, 0.5, 1]);
    expect(box(p, 'b')).toEqual([0.5, 0, 0.5, 0.5]);
    expect(box(p, 'c')).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(layoutPanes(p).edges.map((e) => e.across).sort()).toEqual([false, true]);
  });
  it('shows the only tab twice, and moves it when it is dropped beside another pane', () => {
    const p = splitTab([pane('a', '1')], 'a', '1', 'a', 'down', 'b');
    expect(p.map((x) => x.tabs.length)).toEqual([1, 1]);
    const moved = splitTab([pane('a', '1'), pane('b', '2')], 'a', '1', 'b', 'up', 'c');
    expect(moved.map((x) => x.id)).toEqual(['c', 'b']);
    expect(box(moved, 'c')).toEqual([0, 0, 1, 0.5]);
  });
  it('goes above and to the left', () => {
    let p = addPane([pane('a', '1')], 'a', 'up', pane('b', '2'));
    expect(p.map((x) => [x.id, x.under])).toEqual([['b', undefined], ['a', true]]);
    p = addPane(p, 'a', 'left', pane('c', '3'));
    expect(p.map((x) => x.id)).toEqual(['c', 'b', 'a']);
    expect(box(p, 'a')).toEqual([0.5, 0.5, 0.5, 0.5]);
  });
  it('gives the room of a closed pane to its neighbors', () => {
    let p = addPane(addPane([pane('a', '1')], 'a', 'down', pane('b', '2')), 'a', 'right', pane('c', '3'));
    p = removePane(p, 'a');
    expect(p.map((x) => [x.id, x.under])).toEqual([['b', undefined], ['c', undefined]]);
    expect(box(p, 'b')).toEqual([0, 0, 0.5, 1]);
    expect(dropEmpty([pane('a'), pane('b', '1')]).map((x) => x.id)).toEqual(['b']);
    expect(dropEmpty([pane('a')])).toHaveLength(1);
    expect(dropEmpty([pane('a'), pane('b')])).toHaveLength(1);
  });
  it('moves an edge and leaves the others where they are', () => {
    const p = addPane(addPane([pane('a', '1')], 'a', 'right', pane('b', '2')), 'b', 'right', pane('c', '3'));
    const edge = layoutPanes(p).edges.find((e) => e.a === 'a')!;
    const q = moveEdge(p, edge, 0.3);
    expect(box(q, 'a')).toEqual([0, 0, 0.3, 1]);
    expect(box(q, 'c')).toEqual([0.75, 0, 0.25, 1]);
    expect(box(moveEdge(p, edge, 0), 'a')[2]).toBeCloseTo(0.15);
  });
  it('has limits and knows the edge under the pointer', () => {
    let p = [pane('a', '1')];
    for (const id of ['b', 'c', 'd', 'e']) p = addPane(p, 'a', 'right', pane(id, id));
    expect(p).toHaveLength(3);
    expect(maySplit(p, 'a', 'right')).toBe(false);
    expect(maySplit(p, 'a', 'down')).toBe(true);
    expect(dropSide(10, 200, 400, 400)).toBe('left');
    expect(dropSide(200, 390, 400, 400)).toBe('down');
    expect(dropSide(200, 200, 400, 400)).toBe('middle');
  });
});

describe('a window that stopped', () => {
  it('starts again by itself, but not for ever', () => {
    expect(mayRestart([], 1000)).toBe(true);
    expect(mayRestart([1000, 2000, 3000], 4000)).toBe(false);
    expect(mayRestart([1000, 2000, 3000], 90_000)).toBe(true);
  });
});
