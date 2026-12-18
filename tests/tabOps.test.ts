import { describe, expect, it } from 'vitest';
import { closeTabsInColumn, moveTab } from '../src/renderer/tabOps';

const col = (id: string, ids: string[], active: string | null = ids[0] ?? null) => ({
  id,
  tabs: ids.map((t) => ({ id: t })),
  activeTabId: active,
});
const ids = (c: { tabs: Array<{ id: string }> }) => c.tabs.map((t) => t.id);

describe('tab close modes', () => {
  const c = col('c', ['a', 'b', 'c', 'd'], 'd');
  it('closes left, right, others and all', () => {
    expect(ids(closeTabsInColumn(c, 'b', 'left'))).toEqual(['b', 'c', 'd']);
    expect(closeTabsInColumn(c, 'b', 'left').activeTabId).toBe('d');
    const right = closeTabsInColumn(c, 'b', 'right');
    expect(ids(right)).toEqual(['a', 'b']);
    expect(right.activeTabId).toBe('b'); // the active tab was closed: the clicked one takes over
    expect(ids(closeTabsInColumn(c, 'c', 'others'))).toEqual(['c']);
    const none = closeTabsInColumn(c, 'c', 'all');
    expect(ids(none)).toEqual([]);
    expect(none.activeTabId).toBeNull();
    expect(closeTabsInColumn(c, 'zz', 'all')).toBe(c);
  });
});

describe('tab drag and drop', () => {
  it('reorders within a column', () => {
    const cs = [col('x', ['a', 'b', 'c', 'd'])];
    expect(ids(moveTab(cs, 'x', 'a', 'x', 3)[0])).toEqual(['b', 'c', 'a', 'd']);
    expect(ids(moveTab(cs, 'x', 'a', 'x', 4)[0])).toEqual(['b', 'c', 'd', 'a']);
    expect(ids(moveTab(cs, 'x', 'd', 'x', 0)[0])).toEqual(['d', 'a', 'b', 'c']);
    expect(ids(moveTab(cs, 'x', 'b', 'x', 1)[0])).toEqual(['a', 'b', 'c', 'd']);
    expect(ids(moveTab(cs, 'x', 'b', 'x', 2)[0])).toEqual(['a', 'b', 'c', 'd']);
    expect(moveTab(cs, 'x', 'c', 'x', 0)[0].activeTabId).toBe('c');
  });

  it('moves across columns without duplicating', () => {
    const cs = [col('x', ['a', 'b'], 'a'), col('y', ['c', 'a'], 'c')];
    const out = moveTab(cs, 'x', 'a', 'y', 0);
    expect(ids(out[0])).toEqual(['b']);
    expect(out[0].activeTabId).toBe('b');
    expect(ids(out[1])).toEqual(['a', 'c']);
    expect(out[1].activeTabId).toBe('a');
    expect(moveTab(cs, 'x', 'nope', 'y', 0)).toBe(cs);
  });
});
