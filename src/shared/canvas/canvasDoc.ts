/** The moodboard file (`.canvas`): reading it safely, merging copies, undo and layout. Pure. */
import type { CanvasDocument, CanvasEdge, CanvasInk, CanvasNode, CanvasShape, CanvasSide, CanvasTextStyle } from '../types';

export const CANVAS_GRID = 12;
export const CANVAS_FONT_SIZES = [11, 12, 13, 14, 16, 18, 20, 24, 30, 36, 48, 64, 96];
const MAX_ITEMS = 20_000;
const MAX_GONE = 400;
const SIDES: readonly string[] = ['top', 'right', 'bottom', 'left'];
const SHAPES: readonly string[] = ['card', 'step', 'decision', 'pill', 'ellipse', 'sticky', 'plain'];
/** Shapes whose text starts in the middle. */
const CENTERED: readonly string[] = ['step', 'decision', 'pill', 'ellipse'];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback: number, min = -1e7, max = 1e7) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);

function cleanStyle(raw: unknown): CanvasTextStyle | undefined {
  if (!isObj(raw)) return undefined;
  const s: CanvasTextStyle = {};
  const font = str(raw.font, 60);
  if (font) s.font = font;
  if (typeof raw.size === 'number') s.size = num(raw.size, 14, 8, 160);
  for (const k of ['bold', 'italic', 'strike'] as const) if (raw[k] === true) s[k] = true;
  if (['left', 'center', 'right', 'justify'].includes(raw.align as string)) s.align = raw.align as CanvasTextStyle['align'];
  if (['top', 'middle', 'bottom'].includes(raw.valign as string)) s.valign = raw.valign as CanvasTextStyle['valign'];
  return Object.keys(s).length ? s : undefined;
}

const MAX_STROKES = 4000;
const MAX_INK = 200_000;
function cleanInk(raw: unknown): CanvasInk | undefined {
  if (!isObj(raw) || !Array.isArray(raw.s)) return undefined;
  let left = MAX_INK;
  const s: CanvasInk['s'] = [];
  for (const k of raw.s.slice(0, MAX_STROKES)) {
    if (!isObj(k) || !Array.isArray(k.p) || left <= 0) continue;
    const p = k.p.slice(0, left).map((v) => num(v, 0));
    if (p.length % 2) p.pop();
    if (!p.length) continue;
    left -= p.length;
    s.push({ w: num(k.w, 3, 0.5, 80), p });
  }
  return s.length ? { w: num(raw.w, 100, 1, 20_000), h: num(raw.h, 100, 1, 20_000), s } : undefined;
}

/** Something arrows go around and cards line up with: not a frame and not a drawing. */
export const isSolid = (n: CanvasNode) => n.type !== 'group' && !n.ink;

/** Keep fields this version doesn't know, drop those that don't make sense. */
function tidyObject<T extends object>(o: T): T {
  const rec = o as Obj;
  for (const k of Object.keys(rec)) if (rec[k] === undefined) delete rec[k];
  return o;
}

export function cleanCanvasNode(raw: unknown): CanvasNode | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || !raw.id || raw.id.length > 200) return null;
  const type = raw.type;
  if (type !== 'text' && type !== 'file' && type !== 'image' && type !== 'group' && type !== 'map') return null;
  return tidyObject({
    ...raw,
    id: raw.id,
    type,
    x: num(raw.x, 0),
    y: num(raw.y, 0),
    width: num(raw.width, 240, 24, 20_000),
    height: num(raw.height, 120, 24, 20_000),
    color: str(raw.color, 40),
    text: str(raw.text, 100_000),
    file: str(raw.file, 1000),
    label: str(raw.label, 500),
    target: str(raw.target, 200),
    shape: SHAPES.includes(raw.shape as string) ? (raw.shape as CanvasShape) : undefined,
    style: cleanStyle(raw.style),
    files: Array.isArray(raw.files) ? raw.files.filter((f): f is string => typeof f === 'string' && f.length < 1000).slice(0, 50) : undefined,
    person: raw.person === true && (type === 'text' || type === 'file') ? true : undefined,
    portrait: str(raw.portrait, 1000),
    ink: type === 'text' ? cleanInk(raw.ink) : undefined,
    mod: typeof raw.mod === 'number' ? num(raw.mod, 0, 0, Number.MAX_SAFE_INTEGER) : undefined,
  }) as CanvasNode;
}

export function cleanCanvasEdge(raw: unknown): CanvasEdge | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || !raw.id || typeof raw.fromNode !== 'string' || typeof raw.toNode !== 'string') return null;
  return tidyObject({
    ...raw,
    id: raw.id,
    fromNode: raw.fromNode,
    toNode: raw.toNode,
    fromSide: (SIDES.includes(raw.fromSide as string) ? raw.fromSide : 'right') as CanvasSide,
    toSide: (SIDES.includes(raw.toSide as string) ? raw.toSide : 'left') as CanvasSide,
    fromEnd: raw.fromEnd === 'arrow' ? 'arrow' : undefined,
    toEnd: raw.toEnd === 'none' ? 'none' : 'arrow',
    color: str(raw.color, 40),
    label: str(raw.label, 500),
    path: raw.path === 'straight' || raw.path === 'curve' ? raw.path : undefined,
    dash: raw.dash === true || undefined,
    thick: raw.thick === true || undefined,
    kin: raw.kin === 'partner' || raw.kin === 'child' ? raw.kin : undefined,
    mod: typeof raw.mod === 'number' ? num(raw.mod, 0, 0, Number.MAX_SAFE_INTEGER) : undefined,
  }) as CanvasEdge;
}

function unique<T extends { id: string }>(items: (T | null)[]): T[] {
  const seen = new Set<string>();
  return items.filter((i): i is T => i !== null && !seen.has(i.id) && Boolean(seen.add(i.id)));
}

/** Read a board. Returns null when the text isn't a board at all, so a damaged file isn't replaced. */
export function parseCanvas(raw: string): CanvasDocument | null {
  let data: unknown;
  try {
    data = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return null;
  }
  if (!isObj(data)) return null;
  const doc: CanvasDocument = {
    ...data,
    nodes: unique((Array.isArray(data.nodes) ? data.nodes : []).slice(0, MAX_ITEMS).map(cleanCanvasNode)),
    edges: unique((Array.isArray(data.edges) ? data.edges : []).slice(0, MAX_ITEMS).map(cleanCanvasEdge)),
  };
  const gone: Record<string, number> = {};
  if (isObj(data.gone)) for (const [id, t] of Object.entries(data.gone)) if (typeof t === 'number' && Number.isFinite(t)) gone[id] = t;
  doc.gone = gone;
  if (data.freeFamilies !== true) delete doc.freeFamilies;
  delete doc.look;
  if (isObj(data.look)) {
    const { paper, ink, quill, mod } = data.look;
    doc.look = tidyObject({
      paper: str(paper, 40), ink: str(ink, 40), quill: quill === true ? true : str(quill, 40),
      mod: typeof mod === 'number' ? num(mod, 0, 0, Number.MAX_SAFE_INTEGER) : undefined,
    });
  }
  const v = data.viewport;
  if (isObj(v)) doc.viewport = { x: num(v.x, 80), y: num(v.y, 80), zoom: num(v.zoom, 1, 0.1, 4) };
  else delete doc.viewport;
  return doc;
}

export const emptyCanvas = (): CanvasDocument => ({ nodes: [], edges: [], gone: {} });

export function serializeCanvas(doc: CanvasDocument): string {
  const { viewport: _view, gone, ...rest } = doc;
  const kept = Object.entries(gone ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_GONE);
  return JSON.stringify(kept.length ? { ...rest, gone: Object.fromEntries(kept) } : rest, null, 2);
}

/** A time later than anything in the board, so an edit made now is the newest even if clocks differ. */
export function nextStamp(doc: CanvasDocument, now = Date.now()): number {
  let max = 0;
  for (const i of doc.nodes) max = Math.max(max, i.mod ?? 0);
  for (const i of doc.edges) max = Math.max(max, i.mod ?? 0);
  for (const t of Object.values(doc.gone ?? {})) max = Math.max(max, t);
  max = Math.max(max, doc.look?.mod ?? 0);
  return Math.max(now, max + 1);
}

function stampList<T extends { id: string; mod?: number }>(before: T[], after: T[], at: number, gone: Record<string, number>): T[] {
  const old = new Map(before.map((i) => [i.id, i]));
  const out = after.map((i) => {
    const same = old.get(i.id) === i;
    old.delete(i.id);
    if (same) return i;
    delete gone[i.id];
    return { ...i, mod: at };
  });
  for (const id of old.keys()) gone[id] = at;
  return out;
}

/** Mark what changed between two states (compared by reference), and remove arrows without an end. */
export function commitCanvas(before: CanvasDocument, after: CanvasDocument, now = Date.now()): CanvasDocument {
  const at = nextStamp(before, now);
  const gone = { ...(before.gone ?? {}) };
  const nodes = after.nodes === before.nodes ? after.nodes : stampList(before.nodes, after.nodes, at, gone);
  const ids = new Set(nodes.map((n) => n.id));
  const edges = after.edges.every((e) => ids.has(e.fromNode) && ids.has(e.toNode))
    ? after.edges
    : after.edges.filter((e) => ids.has(e.fromNode) && ids.has(e.toNode));
  return {
    ...after, nodes, edges: edges === before.edges ? edges : stampList(before.edges, edges, at, gone), gone,
    ...(after.look && after.look !== before.look ? { look: { ...after.look, mod: at } } : {}),
  };
}

function mergeList<T extends { id: string; mod?: number }>(mine: T[], theirs: T[], gone: Record<string, number>): T[] {
  const other = new Map(theirs.map((i) => [i.id, i]));
  const pick = (a: T, b: T | undefined) => {
    if (!b) return a;
    const d = (a.mod ?? 0) - (b.mod ?? 0);
    if (d) return d > 0 ? a : b;
    const sa = JSON.stringify(a);
    const sb = JSON.stringify(b);
    // Same time, different content: everyone must choose the same one. Keep `mine` if equal.
    return sa >= sb ? a : b;
  };
  const out: T[] = [];
  for (const m of mine) {
    out.push(pick(m, other.get(m.id)));
    other.delete(m.id);
  }
  out.push(...other.values());
  return out.filter((i) => !(gone[i.id] >= (i.mod ?? 0)));
}

/**
 * Join two copies of a board: per item the newer one, and what either side deleted stays deleted.
 * The order doesn't matter, so collaborators end up with the same board.
 *
 * `known` is for a file another program may have written without our records: what was on disk
 * before. Items missing since then were deleted there, and items that differ were changed there.
 */
export function mergeCanvas(mine: CanvasDocument, theirs: CanvasDocument, known?: CanvasDocument | null): CanvasDocument {
  const gone: Record<string, number> = { ...(mine.gone ?? {}) };
  for (const [id, t] of Object.entries(theirs.gone ?? {})) gone[id] = Math.max(gone[id] ?? 0, t);
  let other = theirs;
  if (known) {
    const at = nextStamp(mine);
    const was = new Map<string, CanvasNode | CanvasEdge>([...known.nodes, ...known.edges].map((i) => [i.id, i]));
    const has = new Set([...theirs.nodes, ...theirs.edges].map((i) => i.id));
    const here = new Map<string, CanvasNode | CanvasEdge>([...mine.nodes, ...mine.edges].map((i) => [i.id, i]));
    for (const [id, i] of was) {
      const now = here.get(id);
      // Deleted there, unless it was changed here in the meantime.
      if (!has.has(id) && !(id in (theirs.gone ?? {})) && now && plain(now) === plain(i)) gone[id] = Math.max(at, gone[id] ?? 0);
    }
    const stamp = <T extends CanvasNode | CanvasEdge>(i: T): T => {
      const old = was.get(i.id);
      return old && (i.mod ?? 0) <= (old.mod ?? 0) && plain(old) !== plain(i) ? { ...i, mod: at } : i;
    };
    other = { ...theirs, nodes: theirs.nodes.map(stamp), edges: theirs.edges.map(stamp) };
  }
  const nodes = mergeList(mine.nodes, other.nodes, gone);
  const ids = new Set(nodes.map((n) => n.id));
  const edges = mergeList(mine.edges, other.edges, gone).filter((e) => ids.has(e.fromNode) && ids.has(e.toNode));
  const look = !mine.look ? theirs.look : !theirs.look ? mine.look : newerLook(mine.look, theirs.look);
  return { ...theirs, ...mine, nodes, edges, gone, ...(look ? { look } : {}) };
}
type Look = NonNullable<CanvasDocument['look']>;
function newerLook(a: Look, b: Look): Look {
  const d = (a.mod ?? 0) - (b.mod ?? 0);
  return d ? (d > 0 ? a : b) : plain(a) >= plain(b) ? a : b;
}
/** Content without its time, whatever order the fields are in. */
function plain(i: object): string {
  return JSON.stringify(Object.entries(i).filter(([k, v]) => k !== 'mod' && v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** Same items, ignoring their order and when they changed. */
export function sameCanvas(a: CanvasDocument, b: CanvasDocument): boolean {
  if (a.nodes.length !== b.nodes.length || a.edges.length !== b.edges.length) return false;
  if (a.look !== b.look && (a.look?.mod !== b.look?.mod || plain(a.look ?? {}) !== plain(b.look ?? {}))) return false;
  const all = new Map<string, unknown>([...b.nodes, ...b.edges].map((i) => [i.id, i]));
  return [...a.nodes, ...a.edges].every((i) => {
    const o = all.get(i.id) as { mod?: number } | undefined;
    return o === i || (o !== undefined && o.mod === i.mod && plain(o) === plain(i));
  });
}

/** What an edit replaced, by item, so undoing it leaves everyone else's later changes alone. */
export interface CanvasPatch {
  nodes: Map<string, CanvasNode | null>;
  edges: Map<string, CanvasEdge | null>;
}

function patchList<T extends { id: string }>(before: T[], after: T[]): Map<string, T | null> {
  const out = new Map<string, T | null>();
  const old = new Map(before.map((i) => [i.id, i]));
  for (const i of after) {
    const o = old.get(i.id);
    if (o !== i) out.set(i.id, o ?? null);
    old.delete(i.id);
  }
  for (const [id, i] of old) out.set(id, i);
  return out;
}

export function canvasPatch(before: CanvasDocument, after: CanvasDocument): CanvasPatch {
  return { nodes: patchList(before.nodes, after.nodes), edges: patchList(before.edges, after.edges) };
}

export const patchIsEmpty = (p: CanvasPatch) => p.nodes.size === 0 && p.edges.size === 0;

function applyList<T extends { id: string }>(list: T[], patch: Map<string, T | null>): T[] {
  if (!patch.size) return list;
  const left = new Map(patch);
  const out: T[] = [];
  for (const i of list) {
    if (!left.has(i.id)) out.push(i);
    else {
      const was = left.get(i.id);
      left.delete(i.id);
      if (was) out.push({ ...was });
    }
  }
  for (const was of left.values()) if (was) out.push({ ...was });
  return out;
}

/** Undo (or redo) an edit. Returns the new board and the patch that reverses this step. */
export function applyCanvasPatch(doc: CanvasDocument, patch: CanvasPatch): { doc: CanvasDocument; back: CanvasPatch } {
  const next = commitCanvas(doc, { ...doc, nodes: applyList(doc.nodes, patch.nodes), edges: applyList(doc.edges, patch.edges) });
  return { doc: next, back: canvasPatch(doc, next) };
}

// ---- Geometry and layout ----

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function boundsOf(items: readonly Box[]): Box | null {
  if (!items.length) return null;
  let x = Infinity;
  let y = Infinity;
  let r = -Infinity;
  let b = -Infinity;
  for (const i of items) {
    x = Math.min(x, i.x);
    y = Math.min(y, i.y);
    r = Math.max(r, i.x + i.width);
    b = Math.max(b, i.y + i.height);
  }
  return { x, y, width: r - x, height: b - y };
}

export const isInside = (n: Box, frame: Box) =>
  n.x >= frame.x && n.y >= frame.y && n.x + n.width <= frame.x + frame.width && n.y + n.height <= frame.y + frame.height;

export const snapTo = (v: number, grid = CANVAS_GRID) => Math.round(v / grid) * grid;

/** Frames in reading order: top to bottom by row, then left to right. */
export function framesInOrder(nodes: readonly CanvasNode[]): CanvasNode[] {
  const rest = nodes.filter((n) => n.type === 'group').sort((a, b) => a.y - b.y || a.x - b.x);
  const out: CanvasNode[] = [];
  while (rest.length) {
    const first = rest[0];
    const row = rest.filter((f) => f.y < first.y + first.height / 2).sort((a, b) => a.x - b.x);
    out.push(...row);
    for (const f of row) rest.splice(rest.indexOf(f), 1);
  }
  return out;
}

/** Text settings with the defaults for the kind of card filled in. */
export function textStyleOf(node: CanvasNode): Required<Omit<CanvasTextStyle, 'font'>> & { font?: string } {
  const shape = node.shape ?? 'card';
  const mid = CENTERED.includes(shape);
  return {
    size: shape === 'plain' ? 24 : 14,
    bold: false,
    italic: false,
    strike: false,
    align: mid ? 'center' : 'left',
    valign: mid ? 'middle' : 'top',
    ...node.style,
  };
}

/**
 * Arrange cards as a flow: following the arrows left to right (or top to bottom), or in a grid
 * when nothing connects them. Returns the changed board; the group's top left corner stays put.
 */
export function tidyCanvas(doc: CanvasDocument, ids: ReadonlySet<string>, direction: 'right' | 'down' = 'right'): CanvasDocument {
  const items = doc.nodes.filter((n) => ids.has(n.id) && isSolid(n));
  if (items.length < 2) return doc;
  const own = new Set(items.map((n) => n.id));
  const links = doc.edges.filter((e) => own.has(e.fromNode) && own.has(e.toNode) && e.fromNode !== e.toNode);
  const at = boundsOf(items)!;
  const place = new Map<string, { x: number; y: number }>();
  const right = direction === 'right';

  // Steps from the start, ignoring arrows that lead back (loops).
  const level = new Map<string, number>();
  const out = new Map<string, string[]>();
  for (const e of links) out.set(e.fromNode, [...(out.get(e.fromNode) ?? []), e.toNode]);
  const state = new Map<string, 1 | 2>();
  const order: string[] = [];
  const back = new Set<string>();
  const entry = (n: CanvasNode) => (links.some((e) => e.toNode === n.id) ? 1 : 0);
  const starts = [...items].sort((a, b) => entry(a) - entry(b) || a.x + a.y - b.x - b.y);
  for (const s of starts) {
    if (state.has(s.id)) continue;
    const stack: Array<{ id: string; i: number }> = [{ id: s.id, i: 0 }];
    state.set(s.id, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const next = out.get(top.id)?.[top.i++];
      if (next === undefined) {
        state.set(top.id, 2);
        order.push(top.id);
        stack.pop();
      } else if (!state.has(next)) {
        state.set(next, 1);
        stack.push({ id: next, i: 0 });
      } else if (state.get(next) === 1) back.add(`${top.id}>${next}`);
    }
  }
  order.reverse();
  for (const id of order) {
    level.set(id, level.get(id) ?? 0);
    for (const t of out.get(id) ?? []) if (!back.has(`${id}>${t}`)) level.set(t, Math.max(level.get(t) ?? 0, level.get(id)! + 1));
  }

  const linked = new Set(links.flatMap((e) => [e.fromNode, e.toNode]));
  const flow = items.filter((n) => linked.has(n.id));
  const loose = items.filter((n) => !linked.has(n.id));
  let end = 0;
  if (flow.length) {
    const rows: CanvasNode[][] = [];
    for (const n of flow) (rows[level.get(n.id) ?? 0] ??= []).push(n);
    const cross = (n: CanvasNode) => (right ? n.height : n.width);
    const along = (n: CanvasNode) => (right ? n.width : n.height);
    const span = (row: CanvasNode[]) => row.reduce((t, n) => t + cross(n) + 48, -48);
    const levels = rows.filter(Boolean);
    const widest = Math.max(...levels.map(span));
    const rank = new Map<string, number>();
    let pos = 0;
    levels.forEach((row, i) => {
      // Keep each card near the ones that lead to it, so arrows cross less.
      const pull = (n: CanvasNode) => {
        const from = links.filter((e) => e.toNode === n.id && rank.has(e.fromNode)).map((e) => rank.get(e.fromNode)!);
        return from.length ? from.reduce((a, b) => a + b, 0) / from.length : i ? Infinity : 0;
      };
      row.sort((a, b) => pull(a) - pull(b) || (right ? a.y - b.y : a.x - b.x));
      const depth = Math.max(...row.map(along));
      let c = (widest - span(row)) / 2;
      for (const n of row) {
        const p = pos + (depth - along(n)) / 2;
        place.set(n.id, right ? { x: at.x + p, y: at.y + c } : { x: at.x + c, y: at.y + p });
        rank.set(n.id, c + cross(n) / 2);
        c += cross(n) + 48;
      }
      pos += depth + 120;
    });
    end = widest + 72;
  }
  if (loose.length) {
    const cols = Math.ceil(Math.sqrt(loose.length));
    const w = Math.max(...loose.map((n) => n.width)) + 36;
    const h = Math.max(...loose.map((n) => n.height)) + 36;
    [...loose]
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .forEach((n, i) => {
        const x = (i % cols) * w;
        const y = Math.floor(i / cols) * h;
        place.set(n.id, right || !flow.length ? { x: at.x + x, y: at.y + end + y } : { x: at.x + end + x, y: at.y + y });
      });
  }
  const [a, b]: [CanvasSide, CanvasSide] = right ? ['right', 'left'] : ['bottom', 'top'];
  const linkIds = new Set(links.map((e) => e.id));
  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      const p = place.get(n.id);
      return p && (p.x !== n.x || p.y !== n.y) ? { ...n, x: Math.round(p.x), y: Math.round(p.y) } : n;
    }),
    edges: doc.edges.map((e) => {
      if (!linkIds.has(e.id)) return e;
      const ahead = (level.get(e.toNode) ?? 0) > (level.get(e.fromNode) ?? 0);
      const from = ahead ? a : right ? 'bottom' : 'right';
      const to = ahead ? b : from;
      return e.fromSide === from && e.toSide === to ? e : { ...e, fromSide: from, toSide: to };
    }),
  };
}

/** Copy items (and the arrows between them) with new ids, moved by an offset. */
export function copyItems(nodes: CanvasNode[], edges: CanvasEdge[], dx: number, dy: number, newId: () => string): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  const ids = new Map(nodes.map((n) => [n.id, newId()]));
  return {
    nodes: nodes.map((n) => ({ ...n, id: ids.get(n.id)!, x: n.x + dx, y: n.y + dy })),
    edges: edges
      .filter((e) => ids.has(e.fromNode) && ids.has(e.toNode))
      .map((e) => ({ ...e, id: newId(), fromNode: ids.get(e.fromNode)!, toNode: ids.get(e.toNode)! })),
  };
}
