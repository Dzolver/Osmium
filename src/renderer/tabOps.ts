/** Tab bar operations (pure, so they're easy to test). */

export interface TabColumnLike<T extends { id: string }> {
  id: string;
  tabs: T[];
  activeTabId: string | null;
}

export type CloseMode = 'all' | 'left' | 'right' | 'others';

/** Close tabs relative to `tabId`. The active tab stays active if it survives, else `tabId` does. */
export function closeTabsInColumn<T extends { id: string }, C extends TabColumnLike<T>>(col: C, tabId: string, mode: CloseMode): C {
  const idx = col.tabs.findIndex((t) => t.id === tabId);
  if (idx < 0) return col;
  let tabs: T[];
  if (mode === 'all') tabs = [];
  else if (mode === 'left') tabs = col.tabs.slice(idx);
  else if (mode === 'right') tabs = col.tabs.slice(0, idx + 1);
  else tabs = [col.tabs[idx]];
  const activeTabId = tabs.some((t) => t.id === col.activeTabId) ? col.activeTabId : tabs.length ? tabId : null;
  return { ...col, tabs, activeTabId };
}

/**
 * Move a tab to `toIndex` in `toColId` (same or another column). The moved tab becomes active in
 * its new column; the column it left falls back to a neighbour.
 */
export function moveTab<T extends { id: string }, C extends TabColumnLike<T>>(
  columns: C[],
  fromColId: string,
  tabId: string,
  toColId: string,
  toIndex: number
): C[] {
  const from = columns.find((c) => c.id === fromColId);
  const tab = from?.tabs.find((t) => t.id === tabId);
  if (!from || !tab || !columns.some((c) => c.id === toColId)) return columns;
  const fromIdx = from.tabs.indexOf(tab);
  return columns.map((c) => {
    if (c.id === fromColId && c.id === toColId) {
      const rest = c.tabs.filter((t) => t.id !== tabId);
      // Indexes count positions before the move; dropping after itself shifts by one.
      const at = Math.max(0, Math.min(rest.length, toIndex > fromIdx ? toIndex - 1 : toIndex));
      return { ...c, tabs: [...rest.slice(0, at), tab, ...rest.slice(at)], activeTabId: tabId };
    }
    if (c.id === fromColId) {
      const rest = c.tabs.filter((t) => t.id !== tabId);
      const active = c.activeTabId === tabId ? (rest[Math.min(fromIdx, rest.length - 1)]?.id ?? null) : c.activeTabId;
      return { ...c, tabs: rest, activeTabId: active };
    }
    if (c.id === toColId) {
      // A tab already open in the target column is moved rather than duplicated.
      const rest = c.tabs.filter((t) => t.id !== tabId);
      const at = Math.max(0, Math.min(rest.length, toIndex));
      return { ...c, tabs: [...rest.slice(0, at), tab, ...rest.slice(at)], activeTabId: tabId };
    }
    return c;
  });
}
