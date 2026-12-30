/**
 * Family trees on a moodboard (0.35): people are cards with `person`, relations are arrows with `kin`
 * (partners, or from a parent to a child). Here: adding relatives, arranging a family by generation,
 * and the lines between them. Pure.
 */
import type { CanvasDocument, CanvasEdge, CanvasNode, CanvasSide } from '../types';
import { roundedPath, type Pt } from './canvasRoute';

export const PERSON_W = 204;
export const PERSON_H = 84;
/** Between partners, between others in a row, and between generations. */
const COUPLE_GAP = 48;
const GAP = 36;
const ROW_GAP = 108;

export type Relative = 'parent' | 'partner' | 'child' | 'sibling';

export const isPerson = (n: CanvasNode | undefined): n is CanvasNode & { person: true } => Boolean(n?.person) && (n!.type === 'text' || n!.type === 'file');
/** The name and the line below it of someone without a note. */
export function personText(n: CanvasNode): { name: string; about: string } {
  const [name = '', ...rest] = (n.text ?? '').split('\n');
  return { name: name.trim(), about: rest.join(' ').trim() };
}
/** First and last year from "1152 – 1190", "born 1152", "† 1190" or "1152 –"; undefined without a year. */
export function yearsIn(about: string): [number, number] | undefined {
  const both = /(-?\d{1,6})\s*(?:–|—|-|to|until)\s*(-?\d{1,6})?/i.exec(about);
  if (both) return [Number(both[1]), both[2] === undefined ? Infinity : Number(both[2])];
  const end = /(?:†|✝|died|d\.|dead|until|–|—)\s*(-?\d{1,6})/i.exec(about);
  if (end) return [-Infinity, Number(end[1])];
  const start = /(-?\d{1,6})/.exec(about);
  return start ? [Number(start[1]), Infinity] : undefined;
}

export interface Kin {
  /** Parents of a child, partners of someone, children of a parent. Only people on the board. */
  parents: Map<string, string[]>;
  partners: Map<string, string[]>;
  children: Map<string, string[]>;
}
export function kinOf(doc: Pick<CanvasDocument, 'nodes' | 'edges'>): Kin {
  const people = new Set(doc.nodes.filter(isPerson).map((n) => n.id));
  const kin: Kin = { parents: new Map(), partners: new Map(), children: new Map() };
  const put = (m: Map<string, string[]>, a: string, b: string) => {
    const l = m.get(a);
    if (!l) m.set(a, [b]);
    else if (!l.includes(b)) l.push(b);
  };
  for (const e of doc.edges) {
    if (!e.kin || e.fromNode === e.toNode || !people.has(e.fromNode) || !people.has(e.toNode)) continue;
    if (e.kin === 'partner') {
      put(kin.partners, e.fromNode, e.toNode);
      put(kin.partners, e.toNode, e.fromNode);
    } else {
      put(kin.children, e.fromNode, e.toNode);
      put(kin.parents, e.toNode, e.fromNode);
    }
  }
  return kin;
}
const list = (m: Map<string, string[]>, id: string): string[] => m.get(id) ?? [];

/** Everyone connected with someone. */
export function familyOf(kin: Kin, id: string): Set<string> {
  const seen = new Set([id]);
  const todo = [id];
  while (todo.length) {
    const p = todo.pop()!;
    for (const q of [...list(kin.parents, p), ...list(kin.partners, p), ...list(kin.children, p)]) if (!seen.has(q)) seen.add(q), todo.push(q);
  }
  return seen;
}
/** Whether `old` is `young` or one of their ancestors. */
export function isAncestor(kin: Kin, old: string, young: string): boolean {
  const seen = new Set<string>();
  const todo = [young];
  while (todo.length) {
    const p = todo.pop()!;
    if (p === old) return true;
    if (seen.has(p)) continue;
    seen.add(p);
    todo.push(...list(kin.parents, p));
  }
  return false;
}

const SIDES: Record<'partner' | 'child', [CanvasSide, CanvasSide]> = { partner: ['right', 'left'], child: ['bottom', 'top'] };
export function kinEdge(id: string, kin: 'partner' | 'child', from: string, to: string): CanvasEdge {
  return { id, fromNode: from, fromSide: SIDES[kin][0], toNode: to, toSide: SIDES[kin][1], toEnd: 'none', kin };
}
export function newPerson(id: string, x: number, y: number, more: Partial<CanvasNode> = {}): CanvasNode {
  return { id, type: 'text', x, y, width: PERSON_W, height: PERSON_H, text: '', person: true, ...more };
}

export type Added = { doc: CanvasDocument; id: string } | { error: string };

/**
 * Add a relative of someone. A new parent joins the one there is, for brothers and sisters too; a new
 * child belongs to a couple when there is one partner; a new partner takes on children without a second
 * parent. `more` can carry a name, a note or a color.
 */
export function addRelative(doc: CanvasDocument, id: string, as: Relative, newId: () => string, more: Partial<CanvasNode> = {}, withPartner?: string): Added {
  const kin = kinOf(doc);
  const me = doc.nodes.find((n) => n.id === id);
  if (!isPerson(me)) return { error: 'Choose a person first.' };
  const parents = list(kin.parents, id);
  const partners = list(kin.partners, id);
  const nodes = [...doc.nodes];
  const edges = [...doc.edges];
  const link = (k: 'partner' | 'child', a: string, b: string) => edges.push(kinEdge(newId(), k, a, b));
  const make = (about: Partial<CanvasNode>, dx: number, dy: number) => {
    const n = newPerson(newId(), me.x + dx * (me.width + COUPLE_GAP), me.y + dy * (me.height + ROW_GAP), about);
    nodes.push(n);
    return n.id;
  };
  /** Children of exactly these parents. */
  const childrenOf = (of: string[]) => list(kin.children, of[0]).filter((c) => list(kin.parents, c).length === of.length && of.every((p) => list(kin.parents, c).includes(p)));
  let made: string;
  if (as === 'parent') {
    if (parents.length > 1) return { error: 'This person already has two parents. Drag from someone’s lower dot to add another, for example by adoption.' };
    made = make(more, parents.length ? 0.5 : 0, -1);
    if (parents.length) {
      if (!list(kin.partners, parents[0]).length) link('partner', parents[0], made);
      for (const c of childrenOf(parents)) link('child', made, c);
    } else link('child', made, id);
  } else if (as === 'partner') {
    made = make(more, partners.length + 1, 0);
    link('partner', id, made);
    if (!partners.length) for (const c of childrenOf([id])) link('child', made, c);
  } else {
    let of = as === 'child' ? [id, ...(withPartner ? [withPartner] : partners.length === 1 ? partners : [])] : parents;
    if (!of.length) {
      of = [make({}, 0, -1)];
      link('child', of[0], id);
    }
    made = make(more, as === 'sibling' ? 1 : childrenOf(of).length, as === 'sibling' ? 0 : 1);
    for (const p of of) link('child', p, made);
  }
  return { doc: { ...doc, nodes, edges }, id: made };
}

/** Connect two people who are on the board. From a lower dot: a child; an upper dot: a parent; a side: a partner. */
export function connectPeople(doc: CanvasDocument, a: string, side: CanvasSide, b: string, newId: () => string): Added {
  const kin = kinOf(doc);
  if (side === 'left' || side === 'right') {
    if (list(kin.partners, a).includes(b)) return { error: 'They are partners already.' };
    const id = newId();
    return { doc: { ...doc, edges: [...doc.edges, kinEdge(id, 'partner', side === 'right' ? a : b, side === 'right' ? b : a)] }, id };
  }
  const [parent, child] = side === 'bottom' ? [a, b] : [b, a];
  if (list(kin.parents, child).includes(parent)) return { error: 'They are parent and child already.' };
  if (isAncestor(kin, child, parent)) return { error: 'That would make someone their own ancestor.' };
  // The first parent of a couple brings the other along.
  const partners = list(kin.partners, parent);
  const both = !list(kin.parents, child).length && partners.length === 1 && !isAncestor(kin, child, partners[0]) ? [parent, partners[0]] : [parent];
  const added = both.map((p) => kinEdge(newId(), 'child', p, child));
  return { doc: { ...doc, edges: [...doc.edges, ...added] }, id: added[0].id };
}

// ---- Arranging ----

interface Block {
  /** Partners, from left to right. */
  ids: string[];
  row: number;
  x: number;
  width: number;
  /** Middle of each person, from the left of the block. */
  mid: number[];
  order: number;
}

/** Positions with at least `gap` between neighbours that are as close as possible to those wanted. */
export function spread(want: readonly number[], sizes: readonly number[], gap: number, weights: readonly number[]): number[] {
  // Without the sizes this is a rising sequence nearest to `want`: pool neighbours that are out of order.
  let off = 0;
  const offs = sizes.map((s) => {
    const o = off;
    off += s + gap;
    return o;
  });
  const pools: Array<{ sum: number; w: number; n: number }> = [];
  want.forEach((v, i) => {
    let p = { sum: (v - offs[i]) * weights[i], w: weights[i], n: 1 };
    while (pools.length && pools[pools.length - 1].sum / pools[pools.length - 1].w > p.sum / p.w) {
      const q = pools.pop()!;
      p = { sum: p.sum + q.sum, w: p.w + q.w, n: p.n + q.n };
    }
    pools.push(p);
  });
  return pools.flatMap((p) => Array<number>(p.n).fill(p.sum / p.w)).map((v, i) => v + offs[i]);
}

/** Which row each group of partners is in, with short lines between parents and children. */
function rowsOf(groups: number, links: ReadonlyArray<readonly [number, number]>): number[] {
  const row = Array<number>(groups).fill(0);
  for (let i = 0; i < groups; i++) {
    let moved = false;
    for (const [p, c] of links) if (row[c] < row[p] + 1) (row[c] = row[p] + 1), (moved = true);
    if (!moved) break;
  }
  // In-laws whose own line is shorter move down beside the others.
  for (let round = 0; round < groups * 2; round++) {
    let better = false;
    for (const [p, c] of links) {
      if (row[c] - row[p] <= 1) continue;
      const part = new Set([p]);
      const todo = [p];
      while (todo.length) {
        const g = todo.pop()!;
        for (const [a, b] of links) {
          if (row[b] - row[a] !== 1 || (a !== g && b !== g)) continue;
          const o = a === g ? b : a;
          if (!part.has(o)) part.add(o), todo.push(o);
        }
      }
      if (part.has(c)) continue;
      let gain = 0;
      let slack = Infinity;
      for (const [a, b] of links) {
        if (part.has(a) && !part.has(b)) (gain += 1), (slack = Math.min(slack, row[b] - row[a] - 1));
        else if (!part.has(a) && part.has(b)) gain -= 1;
      }
      if (gain > 0 && slack > 0 && slack < Infinity) {
        for (const g of part) row[g] += slack;
        better = true;
      }
    }
    if (!better) break;
  }
  const top = Math.min(...row);
  return row.map((r) => r - top);
}

/**
 * Arrange the family of someone by generation: partners side by side, children below their parents.
 * Brothers and sisters keep the order they have from left to right, so dragging one changes it.
 * The person given stays where they are.
 */
export function layoutFamily(doc: CanvasDocument, id: string): CanvasDocument {
  const kin = kinOf(doc);
  const ids = familyOf(kin, id);
  if (ids.size < 2) return doc;
  const people = new Map(doc.nodes.filter((n) => ids.has(n.id)).map((n) => [n.id, n]));
  const center = (p: string) => people.get(p)!.x + people.get(p)!.width / 2;

  // Partners, and parents of the same child, share a row.
  const lead = new Map([...ids].map((p) => [p, p]));
  const find = (p: string): string => {
    let r = p;
    while (lead.get(r) !== r) r = lead.get(r)!;
    lead.set(p, r);
    return r;
  };
  const beside = new Map<string, string[]>();
  const rowmates = new Map([...ids].map((p) => [p, [p]]));
  /** Whether someone in the row of `b` comes after someone in the row of `a`. */
  const below = (a: string, b: string) => {
    const goal = find(b);
    const met = new Set<string>();
    const todo = [find(a)];
    while (todo.length) {
      for (const p of rowmates.get(todo.pop()!)!)
        for (const c of list(kin.children, p)) {
          const g = find(c);
          if (g === goal) return true;
          if (!met.has(g)) met.add(g), todo.push(g);
        }
    }
    return false;
  };
  const pair = (a: string, b: string) => {
    const [ra, rb] = [find(a), find(b)];
    // Partners from different generations, such as an uncle and a niece, stay in their own rows.
    if (ra !== rb && (below(a, b) || below(b, a))) return;
    beside.set(a, [...(beside.get(a) ?? []), b]);
    beside.set(b, [...(beside.get(b) ?? []), a]);
    if (ra !== rb) lead.set(ra, rb), rowmates.set(rb, [...rowmates.get(rb)!, ...rowmates.get(ra)!]);
  };
  for (const p of ids) for (const q of list(kin.partners, p)) if (p < q) pair(p, q);
  for (const p of ids) {
    const both = list(kin.parents, p);
    for (let i = 1; i < both.length; i++) if (find(both[0]) !== find(both[i])) pair(both[0], both[i]);
  }
  const groupOf = new Map<string, number>();
  const groups: string[][] = [];
  for (const p of ids) {
    const r = find(p);
    if (!groupOf.has(r)) groupOf.set(r, groups.push([]) - 1);
    const g = groupOf.get(r)!;
    groupOf.set(p, g);
    groups[g].push(p);
  }
  const links: Array<[number, number]> = [];
  const seen = new Set<string>();
  for (const [c, ps] of kin.parents)
    for (const p of ps) {
      if (!ids.has(c)) continue;
      const l: [number, number] = [groupOf.get(p)!, groupOf.get(c)!];
      if (l[0] !== l[1] && !seen.has(l.join())) seen.add(l.join()), links.push(l);
    }
  const row = rowsOf(groups.length, links);

  // Partners in a line: whoever has most of them in the middle, theirs on both sides.
  const inLine = (g: string[]): string[] => {
    const next = (p: string) => (beside.get(p) ?? []).filter((q) => g.includes(q));
    const start = [...g].sort((a, b) => next(b).length - next(a).length || center(a) - center(b))[0];
    const out = [start];
    const done = new Set(out);
    const grow = (p: string, right: boolean | null) => {
      const others = next(p).filter((q) => !done.has(q)).sort((a, b) => center(a) - center(b));
      others.forEach((q, i) => {
        if (done.has(q)) return;
        done.add(q);
        const toRight = right ?? (others.length === 1 ? center(q) >= center(p) : i % 2 === 1);
        if (toRight) out.push(q);
        else out.unshift(q);
        grow(q, toRight);
      });
    };
    grow(start, null);
    return out;
  };
  const blocks: Block[] = groups.map((g, i) => {
    const line = inLine(g);
    let x = 0;
    const mid = line.map((p, k) => {
      const w = people.get(p)!.width;
      const m = x + w / 2;
      x += w + (k < line.length - 1 ? COUPLE_GAP : 0);
      return m;
    });
    return { ids: line, row: row[i], x: 0, width: x, mid, order: line.reduce((t, p) => t + center(p), 0) / line.length };
  });
  const blockOf = new Map(blocks.flatMap((b) => b.ids.map((p) => [p, b] as const)));
  const rows: Block[][] = [];
  for (const b of blocks) (rows[b.row] ??= []).push(b);
  const layers = rows.filter(Boolean);
  const xOf = (p: string) => {
    const b = blockOf.get(p)!;
    return b.x + b.mid[b.ids.indexOf(p)];
  };
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const pack = (layer: Block[]) => {
    let x = 0;
    for (const b of layer) (b.x = x), (x += b.width + GAP);
  };

  // An order with few crossings: families in one piece, then each row by the middle of its relatives.
  const tops = [...blocks].sort((a, b) => a.row - b.row || a.order - b.order);
  const start: Block[][] = layers.map(() => []);
  const placed = new Set<Block>();
  const kids = (b: Block) => [...new Set(b.ids.flatMap((p) => list(kin.children, p)).sort((m, n) => center(m) - center(n)).map((c) => blockOf.get(c)!))].filter((c) => c !== b);
  const walk = (first: Block) => {
    const todo = [first];
    while (todo.length) {
      const b = todo.pop()!;
      if (placed.has(b)) continue;
      placed.add(b);
      start[layers.findIndex((l) => l.includes(b))].push(b);
      todo.push(...kids(b).reverse());
    }
  };
  tops.forEach(walk);
  const segments = () => {
    const out: Array<[number, number, number]> = [];
    for (const [c, ps] of kin.parents) if (blockOf.has(c)) out.push([blockOf.get(c)!.row, mean(ps.map(xOf)), xOf(c)]);
    return out;
  };
  const crossings = () => {
    const s = segments();
    let n = 0;
    for (let i = 0; i < s.length; i++) for (let k = i + 1; k < s.length; k++) if (s[i][0] === s[k][0] && (s[i][1] - s[k][1]) * (s[i][2] - s[k][2]) < -1) n++;
    return n;
  };
  const turn = (b: Block) => {
    b.ids.reverse();
    b.mid = b.mid.map((m) => b.width - m).reverse();
  };
  /** Partners swap places when their own parents are the other way round. */
  const face = (b: Block) => {
    if (b.ids.length < 2) return;
    const pull = b.ids.map((p, i) => [i, list(kin.parents, p)] as const).filter(([, ps]) => ps.length);
    if (!pull.length) return;
    const lean = pull.reduce((t, [i, ps]) => t + (b.mid[i] - b.width / 2) * (mean(ps.map(xOf)) - (b.x + b.width / 2)), 0);
    if (pull.length > 1 && lean < -1) turn(b);
  };
  let current = start;
  current.forEach(pack);
  let best = { n: Infinity, layers: current.map((l) => [...l]), ids: new Map<Block, string[]>() };
  const keep = () => {
    const n = crossings();
    if (n < best.n) best = { n, layers: current.map((l) => [...l]), ids: new Map(blocks.map((b) => [b, [...b.ids]])) };
  };
  keep();
  const pairs = links.length;
  for (let i = 0; i < (pairs > 1500 ? 2 : 8) && best.n > 0; i++) {
    const down = i % 2 === 0;
    const at = down ? current.keys() : [...current.keys()].reverse();
    for (const k of at) {
      const layer = current[k];
      const spot = new Map(layer.map((b, j) => [b, j]));
      const pull = (b: Block) => {
        const near = b.ids.flatMap((p) => (down ? (list(kin.parents, p).length ? [mean(list(kin.parents, p).map(xOf))] : []) : list(kin.children, p).map(xOf)));
        return near.length ? mean(near) : b.x + b.width / 2;
      };
      const value = new Map(layer.map((b) => [b, pull(b)]));
      layer.sort((a, b) => value.get(a)! - value.get(b)! || spot.get(a)! - spot.get(b)!);
      pack(layer);
      if (down) layer.forEach(face);
    }
    keep();
  }
  current = best.layers;
  for (const [b, line] of best.ids) if (line[0] !== b.ids[0]) turn(b);
  current.forEach(pack);

  // Parents above the middle of their children, and the other way round, until it settles.
  const sibs = new Map<string, string[]>();
  for (const [c, ps] of kin.parents) if (blockOf.has(c)) sibs.set([...ps].sort().join('|'), [...(sibs.get([...ps].sort().join('|')) ?? []), c]);
  const unions = [...sibs].map(([key, children]) => ({ parents: key.split('|'), children }));
  const settle = (layer: Block[], down: boolean) => {
    const want = new Map<Block, number[]>();
    for (const u of unions) {
      const above = mean(u.parents.map(xOf));
      const xs = u.children.map(xOf);
      const below = (Math.min(...xs) + Math.max(...xs)) / 2;
      const d = above - below;
      for (const b of new Set((down ? u.children : u.parents).map((p) => blockOf.get(p)!))) if (b.row === layer[0].row) want.set(b, [...(want.get(b) ?? []), down ? d : -d]);
    }
    const to = spread(layer.map((b) => b.x + (want.has(b) ? mean(want.get(b)!) : 0)), layer.map((b) => b.width), GAP, layer.map((b) => (want.has(b) ? 1 : 0.05)));
    layer.forEach((b, i) => (b.x = to[i]));
  };
  for (let i = 0; i < 40; i++) {
    for (let k = current.length - 2; k >= 0; k--) settle(current[k], false);
    for (let k = 1; k < current.length; k++) settle(current[k], true);
  }

  // Rows, as high as the highest card in them.
  const spots = new Map<string, Pt>();
  let y = 0;
  for (const layer of current) {
    const tall = Math.max(...layer.flatMap((b) => b.ids.map((p) => people.get(p)!.height)));
    for (const b of layer) b.ids.forEach((p, i) => spots.set(p, { x: b.x + b.mid[i] - people.get(p)!.width / 2, y: y + (tall - people.get(p)!.height) / 2 }));
    y += tall + ROW_GAP;
  }
  const dx = people.get(id)!.x - spots.get(id)!.x;
  const dy = people.get(id)!.y - spots.get(id)!.y;
  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      const s = spots.get(n.id);
      const x = s && Math.round(s.x + dx);
      const ny = s && Math.round(s.y + dy);
      return s && (x !== n.x || ny !== n.y) ? { ...n, x: x!, y: ny! } : n;
    }),
  };
}

/** Arrange every family that has one of these people. */
export function layoutFamilies(doc: CanvasDocument, ids: Iterable<string>): CanvasDocument {
  const kin = kinOf(doc);
  const people = new Set(doc.nodes.filter(isPerson).map((n) => n.id));
  const done = new Set<string>();
  let out = doc;
  for (const id of ids) {
    if (done.has(id) || !people.has(id)) continue;
    familyOf(kin, id).forEach((p) => done.add(p));
    out = layoutFamily(out, id);
  }
  return out;
}

// ---- Lines ----

export interface KinLine {
  /** The first of `edges`, all of which are drawn by this line: a child's to both parents. */
  id: string;
  edges: CanvasEdge[];
  points: Pt[];
  path: string;
  /** Where partners' children begin. */
  dot?: Pt;
  label?: string;
  labelAt: Pt;
}

/** Lines between people: partners side by side, and from the middle of a couple down to each child. */
export function kinLines(doc: Pick<CanvasDocument, 'nodes' | 'edges'>): KinLine[] {
  const own = doc.edges.filter((e) => e.kin);
  if (!own.length) return [];
  const people = new Map(doc.nodes.filter(isPerson).map((n) => [n.id, n]));
  const all = [...people.values()];
  const out: KinLine[] = [];
  const line = (edges: CanvasEdge[], points: Pt[], labelAt: Pt, dot?: Pt) => {
    const kept = points.filter((p, i) => !i || p.x !== points[i - 1].x || p.y !== points[i - 1].y);
    if (kept.length < 2) return;
    out.push({ id: edges[0].id, edges, points: kept, path: roundedPath(kept, 9), dot, label: edges.find((e) => e.label)?.label, labelAt });
  };
  /** Where the children of a couple start, by both ids. */
  const middles = new Map<string, Pt>();
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const lanes = new Map<string, number>();
  const couple = (e: CanvasEdge | null, aId: string, bId: string) => {
    let a = people.get(aId)!;
    let b = people.get(bId)!;
    if (a.x + a.width / 2 > b.x + b.width / 2) [a, b] = [b, a];
    const ya = a.y + a.height / 2;
    const yb = b.y + b.height / 2;
    const l = a.x + a.width;
    const r = b.x;
    const y = (ya + yb) / 2;
    const free = r - l > 8 && !all.some((o) => o !== a && o !== b && o.x < r && o.x + o.width > l && o.y < Math.max(ya, yb) + 4 && o.y + o.height > Math.min(ya, yb) - 4);
    let mid: Pt;
    let points: Pt[];
    if (free) {
      const m = (l + r) / 2;
      mid = { x: m, y };
      points = Math.abs(ya - yb) < 1 ? [{ x: l, y: ya }, { x: r, y: yb }] : [{ x: l, y: ya }, { x: m, y: ya }, { x: m, y: yb }, { x: r, y: yb }];
    } else {
      // Someone stands between them: below the cards, each couple a little lower than the last.
      const base = Math.max(a.y + a.height, b.y + b.height);
      const n = lanes.get(`${base}`) ?? 0;
      lanes.set(`${base}`, n + 1);
      const low = base + 16 + (n % 4) * 9;
      const ax = a.x + a.width * (0.62 + (n % 3) * 0.1);
      const bx = b.x + b.width * (0.38 - (n % 3) * 0.1);
      mid = { x: (ax + bx) / 2, y: low };
      points = [{ x: ax, y: a.y + a.height }, { x: ax, y: low }, { x: bx, y: low }, { x: bx, y: b.y + b.height }];
    }
    middles.set(key(aId, bId), mid);
    // Below the cards, where it covers no name.
    if (e) line([e], points, { x: mid.x, y: free ? Math.max(a.y + a.height, b.y + b.height) + 16 : mid.y + 14 }, undefined);
  };
  const parentEdges = new Map<string, CanvasEdge[]>();
  for (const e of own) {
    if (!people.has(e.fromNode) || !people.has(e.toNode) || e.fromNode === e.toNode) continue;
    if (e.kin === 'child') parentEdges.set(e.toNode, [...(parentEdges.get(e.toNode) ?? []), e]);
    else if (!middles.has(key(e.fromNode, e.toNode))) couple(e, e.fromNode, e.toNode);
  }

  // Children of the same parents hang from one beam.
  const beams = new Map<string, { from: Pt; kids: Array<{ edges: CanvasEdge[]; to: Pt }>; couple: boolean }>();
  for (const [child, edges] of parentEdges) {
    const c = people.get(child)!;
    const to = { x: c.x + c.width / 2, y: c.y };
    const sets: CanvasEdge[][] = [];
    const rest = [...edges];
    // Parents who are partners share a line. Two who are not are joined too.
    for (let i = 0; i < rest.length; i++)
      for (let k = i + 1; k < rest.length; k++)
        if (middles.has(key(rest[i].fromNode, rest[k].fromNode)) || rest.length === 2) {
          if (!middles.has(key(rest[i].fromNode, rest[k].fromNode))) {
            const a = people.get(rest[i].fromNode)!;
            const b = people.get(rest[k].fromNode)!;
            const low = Math.max(a.y + a.height, b.y + b.height) + 16;
            middles.set(key(a.id, b.id), { x: (a.x + a.width / 2 + b.x + b.width / 2) / 2, y: low });
          }
          sets.push([rest[i], rest[k]]);
          rest.splice(k, 1);
          rest.splice(i, 1);
          i = -1;
          break;
        }
    for (const e of rest) sets.push([e]);
    for (const s of sets) {
      const k = s.length > 1 ? key(s[0].fromNode, s[1].fromNode) : s[0].fromNode;
      const p = people.get(s[0].fromNode)!;
      const from = s.length > 1 ? middles.get(k)! : { x: p.x + p.width / 2, y: p.y + p.height };
      if (!beams.has(k)) beams.set(k, { from, kids: [], couple: s.length > 1 });
      beams.get(k)!.kids.push({ edges: s, to });
    }
  }
  // Beams that would lie on top of each other take different heights.
  const used: Array<{ l: number; r: number; y: number }> = [];
  const order = [...beams.entries()].sort((a, b) => a[1].from.x - b[1].from.x);
  for (const [k, b] of order) {
    const xs = [b.from.x, ...b.kids.map((c) => c.to.x)];
    const l = Math.min(...xs) - 6;
    const r = Math.max(...xs) + 6;
    const top = Math.min(...b.kids.map((c) => c.to.y));
    const [first, second] = k.split('|').map((p) => people.get(p));
    const bottom = Math.max(first!.y + first!.height, second ? second.y + second.height : -Infinity, b.from.y);
    const straight = r - l < 14;
    let y = top > bottom + 24 ? Math.round((bottom + 16 + top) / 2) : bottom + 24;
    if (!straight) {
      for (let n = 1; n < 7 && used.some((u) => u.l < r && u.r > l && Math.abs(u.y - y) < 8); n++) y = Math.round((bottom + 16 + top) / 2) + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 11;
      used.push({ l, r, y });
    }
    b.kids.forEach((c, i) => {
      const f = b.from;
      const above = c.to.y > y + 4;
      const points = above ? (Math.abs(f.x - c.to.x) < 1 ? [f, c.to] : [f, { x: f.x, y }, { x: c.to.x, y }, c.to]) : [f, { x: f.x, y }, { x: c.to.x + PERSON_W / 2 + 18, y }, { x: c.to.x + PERSON_W / 2 + 18, y: c.to.y - 18 }, { x: c.to.x, y: c.to.y - 18 }, c.to];
      // Two parents who are not partners: small lines from each to where they meet.
      if (i === 0 && c.edges.length > 1 && !own.some((e) => e.kin === 'partner' && key(e.fromNode, e.toNode) === k)) {
        const [a, d] = c.edges.map((e) => people.get(e.fromNode)!);
        points.unshift({ x: a.x + a.width / 2, y: a.y + a.height }, { x: a.x + a.width / 2, y: f.y });
        line([c.edges[1]], [{ x: d.x + d.width / 2, y: d.y + d.height }, { x: d.x + d.width / 2, y: f.y }, f], f);
        line(c.edges, points, { x: c.to.x, y: c.to.y - 18 }, f);
        return;
      }
      line(c.edges, points, { x: c.to.x, y: (Math.max(y, f.y) + c.to.y) / 2 }, b.couple && i === 0 ? f : undefined);
    });
  }
  return out;
}

// ---- From notes ----

export interface KinNote {
  path: string;
  title: string;
  aliases?: string[];
  frontmatter: Record<string, unknown>;
}
const KEYS: Record<string, Relative> = Object.create(null);
for (const [as, keys] of Object.entries({
  parent: ['parent', 'parents', 'father', 'mother'],
  partner: ['partner', 'partners', 'spouse', 'spouses', 'husband', 'wife', 'wives', 'married', 'married to'],
  child: ['child', 'children', 'son', 'sons', 'daughter', 'daughters'],
  sibling: ['sibling', 'siblings', 'brother', 'brothers', 'sister', 'sisters'],
}) as Array<[Relative, string[]]>)
  for (const k of keys) KEYS[k] = as;

/** `father`, `Parents`, `married to`: how someone named under this key is related. */
export const kinWord = (key: string): Relative | undefined => KEYS[key.toLowerCase().replace(/[_-]/g, ' ').trim()];

/** Whether the details of a note name a relative. */
export const namesRelatives = (frontmatter: Record<string, unknown> | undefined): boolean =>
  Object.entries(frontmatter ?? {}).some(([k, v]) => KEYS[k.toLowerCase().replace(/[_-]/g, ' ').trim()] && namesIn(v).length > 0);

/** Names in a detail such as `parents: [[Ada]], [[Bram|her father]]` or a list. */
export function namesIn(v: unknown): string[] {
  if (Array.isArray(v)) return v.flatMap(namesIn);
  if (typeof v !== 'string') return [];
  const links = [...v.matchAll(/\[\[([^\]|#]+)[^\]]*\]\]/g)].map((m) => m[1].trim());
  return (links.length ? links : v.split(/[,;]/).map((s) => s.trim())).filter((s) => s && s.length <= 120);
}

/**
 * The family of a note, from `parents`, `partner`, `children` and `siblings` in the details of notes,
 * whichever side wrote it. People already on the board are used again. Names without a note become
 * people without one.
 */
export function familyFromNotes(doc: CanvasDocument, start: string, notes: readonly KinNote[], newId: () => string, at: Pt = { x: 0, y: 0 }, max = 300): Added {
  const byName = new Map<string, string>();
  const base = (p: string) => p.slice(p.lastIndexOf('/') + 1).replace(/\.md$/i, '');
  for (const n of notes) for (const a of n.aliases ?? []) byName.set(a.toLowerCase(), n.path);
  for (const n of notes) byName.set(n.title.toLowerCase(), n.path);
  for (const n of notes) byName.set(base(n.path).toLowerCase(), n.path), byName.set(n.path.toLowerCase().replace(/\.md$/, ''), n.path);
  const who = (name: string) => byName.get(name.toLowerCase().replace(/\.md$/, '')) ?? byName.get(base(name).toLowerCase()) ?? `name:${name}`;
  const says = new Map<string, Array<[Relative, string]>>();
  const put = (a: string, as: Relative, b: string) => a !== b && says.set(a, [...(says.get(a) ?? []), [as, b]]);
  const back: Record<Relative, Relative> = { parent: 'child', child: 'parent', partner: 'partner', sibling: 'sibling' };
  for (const n of notes)
    for (const [k, v] of Object.entries(n.frontmatter)) {
      const as = KEYS[k.toLowerCase().replace(/[_-]/g, ' ').trim()];
      if (as) for (const name of namesIn(v)) put(n.path, as, who(name)), put(who(name), back[as], n.path);
    }
  if (!says.get(start)?.length) return { error: 'This note names no relatives. Add parents, partner or children to its details, for example parents: [[Ada]], [[Bram]].' };

  const family = new Set([start]);
  const todo = [start];
  while (todo.length && family.size < max) for (const [, b] of says.get(todo.shift()!) ?? []) if (!family.has(b) && family.size < max) family.add(b), todo.push(b);
  const nodes = [...doc.nodes];
  const edges = [...doc.edges];
  const ids = new Map<string, string>();
  const title = new Map(notes.map((n) => [n.path, n.title]));
  let step = 0;
  for (const p of family) {
    const name = p.startsWith('name:') ? p.slice(5) : title.get(p) ?? base(p);
    const old = nodes.find((n) => isPerson(n) && (n.type === 'file' ? n.file === p : personText(n).name.toLowerCase() === name.toLowerCase()));
    if (old) {
      ids.set(p, old.id);
      continue;
    }
    const n = newPerson(newId(), at.x + step++ * (PERSON_W + GAP), at.y, p.startsWith('name:') ? { text: name } : { type: 'file', file: p, text: undefined });
    nodes.push(n);
    ids.set(p, n.id);
  }
  const has = (k: 'partner' | 'child', a: string, b: string) => edges.some((e) => e.kin === k && ((e.fromNode === a && e.toNode === b) || (k === 'partner' && e.fromNode === b && e.toNode === a)));
  const join = (k: 'partner' | 'child', a: string, b: string) => {
    if (a === b || has(k, a, b) || (k === 'child' && isAncestor(kinOf({ nodes, edges }), b, a))) return;
    edges.push(kinEdge(newId(), k, a, b));
  };
  const each = (as: Relative, run: (a: string, b: string) => void) => {
    for (const p of family) for (const [r, b] of says.get(p) ?? []) if (r === as && ids.has(b)) run(ids.get(p)!, ids.get(b)!);
  };
  each('partner', (a, b) => join('partner', a, b));
  each('parent', (a, b) => join('child', b, a));
  each('child', (a, b) => join('child', a, b));
  // Brothers and sisters have the same parents; someone unnamed when nobody says who.
  each('sibling', (a, b) => {
    const kin = kinOf({ nodes, edges });
    const pa = list(kin.parents, a);
    const pb = list(kin.parents, b);
    if (pa.some((p) => pb.includes(p))) return;
    if (pa.length && !pb.length) for (const p of pa) join('child', p, b);
    else if (pb.length && !pa.length) for (const p of pb) join('child', p, a);
    else if (!pa.length) {
      const n = newPerson(newId(), at.x, at.y - PERSON_H - ROW_GAP);
      nodes.push(n);
      join('child', n.id, a);
      join('child', n.id, b);
    }
  });
  const id = ids.get(start)!;
  return { doc: layoutFamily({ ...doc, nodes, edges }, id), id };
}
