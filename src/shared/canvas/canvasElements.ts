/** What can be put on a moodboard: names, keys and starting sizes. Used by the board and by Claude's tools. */
import type { CanvasDocument, CanvasEdge, CanvasNode, CanvasShape } from '../types';

export type CanvasElementId = CanvasShape | 'group' | 'file' | 'map' | 'image';

export interface CanvasElement {
  id: CanvasElementId;
  name: string;
  /** Adds the element at the pointer, alone or while the right button is held. */
  key: string;
  width: number;
  height: number;
  color?: string;
  /** More words to find it by. */
  words: string;
}

export const CANVAS_ELEMENTS: readonly CanvasElement[] = [
  { id: 'card', name: 'Card', key: 'C', width: 240, height: 120, words: 'text box idea' },
  { id: 'step', name: 'Step', key: 'R', width: 192, height: 72, words: 'rectangle box process action flowchart' },
  { id: 'decision', name: 'Decision', key: 'D', width: 216, height: 120, words: 'diamond question choice yes no flowchart' },
  { id: 'pill', name: 'Start or end', key: 'E', width: 192, height: 60, words: 'pill terminal finish flowchart' },
  { id: 'ellipse', name: 'Ellipse', key: 'O', width: 168, height: 96, words: 'circle oval round' },
  { id: 'sticky', name: 'Sticky note', key: 'S', width: 168, height: 144, color: 'amber', words: 'post-it paper idea' },
  { id: 'plain', name: 'Text', key: 'T', width: 264, height: 48, words: 'heading title label words' },
  { id: 'group', name: 'Frame', key: 'F', width: 480, height: 336, words: 'section group slide page present' },
  { id: 'file', name: 'Note', key: 'N', width: 264, height: 144, color: 'teal', words: 'link vault file markdown existing' },
  { id: 'map', name: 'Note map', key: 'M', width: 360, height: 288, words: 'graph links local node connections' },
  { id: 'image', name: 'Image', key: 'I', width: 288, height: 216, words: 'picture photo drawing' },
];

export const canvasElement = (id: CanvasElementId): CanvasElement => CANVAS_ELEMENTS.find((e) => e.id === id)!;

/** Elements for a search, best match first. */
export function findElements(query: string): CanvasElement[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...CANVAS_ELEMENTS];
  const score = (e: CanvasElement) => {
    const name = e.name.toLowerCase();
    if (name.startsWith(q)) return 0;
    if (name.includes(q)) return 1;
    return e.words.split(' ').some((w) => w.startsWith(q)) ? 2 : 9;
  };
  return CANVAS_ELEMENTS.filter((e) => score(e) < 9).sort((a, b) => score(a) - score(b));
}

/** A new item of this kind with its top left corner at x, y. */
export function newElement(kind: CanvasElementId, id: string, x: number, y: number, more: Partial<CanvasNode> = {}): CanvasNode {
  const e = canvasElement(kind);
  const box = { id, x, y, width: e.width, height: e.height, ...(e.color ? { color: e.color } : {}) };
  if (kind === 'group') return { ...box, type: 'group', label: '', ...more };
  if (kind === 'file' || kind === 'image' || kind === 'map') return { ...box, type: kind, ...more };
  return { ...box, type: 'text', text: '', ...(kind === 'card' ? {} : { shape: kind }), ...more };
}

// ---- Templates ----

export interface CanvasTemplate {
  id: string;
  name: string;
  about: string;
}

export const CANVAS_TEMPLATES: readonly CanvasTemplate[] = [
  { id: 'flowchart', name: 'Flowchart', about: 'Steps with a decision' },
  { id: 'mindmap', name: 'Mind map', about: 'One idea with branches' },
  { id: 'storyboard', name: 'Storyboard', about: 'Six frames in order' },
  { id: 'relations', name: 'Relationship map', about: 'Who is connected, and how' },
  { id: 'compare', name: 'For and against', about: 'Weigh a choice' },
];

/** Items of a template with its top left corner at 0, 0. */
export function buildTemplate(id: string, newId: () => string): Pick<CanvasDocument, 'nodes' | 'edges'> {
  const nodes: CanvasNode[] = [];
  const edges: CanvasEdge[] = [];
  const add = (kind: CanvasElementId, x: number, y: number, more: Partial<CanvasNode> = {}) => {
    const n = newElement(kind, newId(), x, y, more);
    nodes.push(n);
    return n;
  };
  const link = (a: CanvasNode, fromSide: CanvasEdge['fromSide'], b: CanvasNode, toSide: CanvasEdge['toSide'], more: Partial<CanvasEdge> = {}) =>
    edges.push({ id: newId(), fromNode: a.id, fromSide, toNode: b.id, toSide, toEnd: 'arrow', ...more });

  if (id === 'flowchart') {
    const start = add('pill', 0, 30, { text: 'Start', color: 'sage' });
    const step = add('step', 288, 24, { text: 'First step' });
    const ask = add('decision', 576, 0, { text: 'Ready?', color: 'amber' });
    const yes = add('step', 912, 24, { text: 'Next step' });
    const fix = add('step', 588, 216, { text: 'Fix it' });
    const end = add('pill', 1200, 30, { text: 'End', color: 'rose' });
    link(start, 'right', step, 'left');
    link(step, 'right', ask, 'left');
    link(ask, 'right', yes, 'left', { label: 'Yes' });
    link(ask, 'bottom', fix, 'top', { label: 'No' });
    link(fix, 'left', step, 'bottom');
    link(yes, 'right', end, 'left');
  } else if (id === 'mindmap') {
    const mid = add('ellipse', 372, 180, { text: 'Main idea', width: 216, height: 120, color: 'blue', style: { bold: true, size: 18 } });
    const spots: Array<[number, number, 'left' | 'right', string]> = [
      [0, 0, 'left', 'plum'],
      [0, 204, 'left', 'teal'],
      [0, 408, 'left', 'sage'],
      [768, 0, 'right', 'amber'],
      [768, 204, 'right', 'rose'],
      [768, 408, 'right', 'teal'],
    ];
    spots.forEach(([x, y, side, color], i) => {
      const n = add('step', x, y, { text: `Branch ${i + 1}`, color });
      link(mid, side, n, side === 'left' ? 'right' : 'left', { toEnd: 'none', color, path: 'curve' });
    });
  } else if (id === 'storyboard') {
    for (let i = 0; i < 6; i++) {
      const x = (i % 3) * 408;
      const y = Math.floor(i / 3) * 360;
      add('group', x, y, { label: `Scene ${i + 1}`, width: 360, height: 300 });
      add('card', x + 24, y + 204, { text: '', width: 312, height: 72 });
    }
  } else if (id === 'relations') {
    const a = add('card', 0, 0, { text: 'Person A', color: 'blue' });
    const b = add('card', 480, 0, { text: 'Person B', color: 'rose' });
    const c = add('card', 240, 288, { text: 'Group', color: 'amber' });
    link(a, 'right', b, 'left', { label: 'rivals', fromEnd: 'arrow', color: 'rose' });
    link(a, 'bottom', c, 'left', { label: 'leads' });
    link(b, 'bottom', c, 'right', { label: 'owes money', dash: true });
  } else if (id === 'compare') {
    const top = add('decision', 264, 0, { text: 'What are we deciding?', width: 264, height: 144, color: 'amber' });
    const yes = add('group', 0, 240, { label: 'For', width: 360, height: 336, color: 'sage' });
    const no = add('group', 432, 240, { label: 'Against', width: 360, height: 336, color: 'rose' });
    for (const [f, color] of [[yes, 'sage'], [no, 'rose']] as const)
      for (let i = 0; i < 3; i++) add('card', f.x + 24, f.y + 24 + i * 96, { width: 312, height: 84, color });
    link(top, 'left', yes, 'top');
    link(top, 'right', no, 'top');
  }
  return { nodes, edges };
}
