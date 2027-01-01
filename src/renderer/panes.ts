/**
 * Where the panes of a split view are (0.41). They are one list, as before: a pane starts a new column unless it is
 * `under` the one before it. Sizes are shares of the column or of the whole. Pure, so it's easy to test.
 */
export type Side = 'left' | 'right' | 'up' | 'down';

export interface PaneLike {
  id: string;
  under?: boolean;
  /** Share of the width; that of a column is kept by its first pane. */
  w?: number;
  /** Share of the height of its column. */
  h?: number;
}
export interface TabPane<T extends { id: string }> extends PaneLike {
  tabs: T[];
  activeTabId: string | null;
}

export const MOST_ACROSS = 3;
export const MOST_DOWN = 3;
export const MOST_PANES = 6;
const LEAST = 0.15;

export function paneGroups<P extends PaneLike>(panes: readonly P[]): P[][] {
  const out: P[][] = [];
  for (const p of panes) if (p.under && out.length) out[out.length - 1].push(p);
  else out.push([p]);
  return out;
}
/** The first pane of each column starts it, whatever was there before. */
function join<P extends PaneLike>(groups: P[][]): P[] {
  return groups.flatMap((g) => {
    const w = g.find((p) => !p.under)?.w ?? g[0]?.w;
    return g.map((p, i) => (i === 0 ? { ...p, under: undefined, w } : { ...p, under: true, w: undefined }));
  });
}

export interface PaneBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface PaneEdge {
  /** The two panes it lies between; for columns, the first of each. */
  a: string;
  b: string;
  across: boolean;
  x: number;
  y: number;
  /** Its length. */
  size: number;
  /** Where the two begin and how much they have together. */
  from: number;
  span: number;
}

/** Places from 0 to 1, and the edges that can be dragged. */
export function layoutPanes(panes: readonly PaneLike[]): { boxes: PaneBox[]; edges: PaneEdge[] } {
  const groups = paneGroups(panes);
  const share = (v: number | undefined) => (v && Number.isFinite(v) && v > 0 ? v : 1);
  const all = groups.reduce((t, g) => t + share(g[0].w), 0);
  const boxes: PaneBox[] = [];
  const edges: PaneEdge[] = [];
  let x = 0;
  groups.forEach((g, i) => {
    const w = share(g[0].w) / all;
    const high = g.reduce((t, p) => t + share(p.h), 0);
    let y = 0;
    g.forEach((p, k) => {
      const h = share(p.h) / high;
      boxes.push({ id: p.id, x, y, w, h });
      if (k + 1 < g.length) edges.push({ a: p.id, b: g[k + 1].id, across: false, x, y: y + h, size: w, from: y, span: h + share(g[k + 1].h) / high });
      y += h;
    });
    if (i + 1 < groups.length) edges.push({ a: g[0].id, b: groups[i + 1][0].id, across: true, x: x + w, y: 0, size: 1, from: x, span: w + share(groups[i + 1][0].w) / all });
    x += w;
  });
  return { boxes, edges };
}

/** Put an edge at a place from 0 to 1. */
export function moveEdge<P extends PaneLike>(panes: P[], edge: PaneEdge, to: number): P[] {
  const least = Math.min(LEAST, edge.span / 2);
  const first = Math.min(edge.span - least, Math.max(least, to - edge.from));
  const { boxes } = layoutPanes(panes);
  const key = edge.across ? 'w' : 'h';
  // Every share is written down, so the others keep their sizes.
  return panes.map((p) => {
    if (edge.across && p.under) return p;
    const box = boxes.find((b) => b.id === p.id)!;
    return { ...p, [key]: p.id === edge.a ? first : p.id === edge.b ? edge.span - first : box[key] };
  });
}

export function maySplit(panes: readonly PaneLike[], id: string, side: Side): boolean {
  const groups = paneGroups(panes);
  const own = groups.find((g) => g.some((p) => p.id === id));
  if (!own || panes.length >= MOST_PANES) return false;
  return side === 'left' || side === 'right' ? groups.length < MOST_ACROSS : own.length < MOST_DOWN;
}

/** A new pane beside another, which gives it half of its room. */
export function addPane<P extends PaneLike>(panes: P[], id: string, side: Side, added: P): P[] {
  if (!maySplit(panes, id, side)) return panes;
  const { boxes } = layoutPanes(panes);
  const at = (p: P) => boxes.find((b) => b.id === p.id)!;
  const sized = panes.map((p) => ({ ...p, w: p.under ? undefined : at(p).w, h: at(p).h }));
  const groups: P[][] = paneGroups<P>(sized);
  const g = groups.findIndex((x) => x.some((p) => p.id === id));
  if (side === 'left' || side === 'right') {
    const half = groups[g][0].w! / 2;
    groups[g] = groups[g].map((p, i) => (i ? p : { ...p, w: half }));
    groups.splice(side === 'left' ? g : g + 1, 0, [{ ...added, under: undefined, w: half, h: 1 }]);
  } else {
    const k = groups[g].findIndex((p) => p.id === id);
    const half = groups[g][k].h! / 2;
    const col: P[] = groups[g].map((p, i) => (i === k ? { ...p, h: half } : p));
    col.splice(side === 'up' ? k : k + 1, 0, { ...added, under: true, h: half });
    (groups as P[][])[g] = col;
  }
  return join(groups);
}

export function removePane<P extends PaneLike>(panes: P[], id: string): P[] {
  if (panes.length < 2 || !panes.some((p) => p.id === id)) return panes;
  const groups = paneGroups(panes)
    .map((g) => {
      const w = g[0].w;
      return g.filter((p) => p.id !== id).map((p, i) => (i ? p : { ...p, under: undefined, w }));
    })
    .filter((g) => g.length);
  return join(groups);
}

/** A pane whose last tab is gone closes, as long as another one is left. */
export function dropEmpty<T extends { id: string }, P extends TabPane<T>>(panes: P[]): P[] {
  let out = panes;
  for (const p of panes) if (!p.tabs.length && out.length > 1) out = removePane(out, p.id);
  return out;
}

/** Open a tab in a new pane. It leaves the pane it was in, unless it was the only one there and the pane itself is split. */
export function splitTab<T extends { id: string }, P extends TabPane<T>>(panes: P[], from: string, tabId: string, beside: string, side: Side, newId: string): P[] {
  const source = panes.find((p) => p.id === from);
  const tab = source?.tabs.find((t) => t.id === tabId);
  if (!source || !tab || !maySplit(panes, beside, side)) return panes;
  const alone = source.tabs.length === 1;
  const next = addPane(panes, beside, side, { id: newId, tabs: [tab], activeTabId: tab.id } as unknown as P);
  if (alone && from === beside) return next;
  return dropEmpty(
    next.map((p) => {
      if (p.id !== from) return p;
      const i = p.tabs.findIndex((t) => t.id === tabId);
      const tabs = p.tabs.filter((t) => t.id !== tabId);
      return { ...p, tabs, activeTabId: p.activeTabId === tabId ? tabs[Math.min(i, tabs.length - 1)]?.id ?? null : p.activeTabId };
    })
  );
}

/** Which part of a pane a dragged tab is over: an edge splits it, the middle moves the tab there. */
export function dropSide(x: number, y: number, w: number, h: number): Side | 'middle' {
  const near: Array<[Side, number]> = [['left', x / w], ['right', 1 - x / w], ['up', y / h], ['down', 1 - y / h]];
  const [side, d] = near.reduce((a, b) => (b[1] < a[1] ? b : a));
  return d < 0.28 ? side : 'middle';
}
