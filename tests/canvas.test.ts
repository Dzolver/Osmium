import { describe, expect, it } from 'vitest';
import {
  applyCanvasPatch, canvasPatch, commitCanvas, emptyCanvas, framesInOrder, mergeCanvas, parseCanvas, sameCanvas, serializeCanvas, tidyCanvas,
} from '../src/shared/canvas/canvasDoc';
import { drawEdge, EdgeRouter, routeElbow, type Pt } from '../src/shared/canvas/canvasRoute';
import { buildTemplate, CANVAS_ELEMENTS, CANVAS_TEMPLATES, findElements, newElement } from '../src/shared/canvas/canvasElements';
import { decodePresence, encodePresence } from '../src/renderer/components/Canvas/boardPeers';
import { makePdf, wrapText } from '../src/renderer/components/Canvas/exportBoard';
import { noteMapData } from '../src/renderer/components/Canvas/noteMapData';
import { isPutOff, LATER_MS } from '../src/renderer/components/Common/UpdateToast';
import { chooseUpdateMethod } from '../src/shared/releaseCheck';
import type { CanvasDocument, CanvasNode, VaultSnapshot } from '../src/shared/types';

const card = (id: string, x = 0, y = 0, text = id): CanvasNode => ({ id, type: 'text', x, y, width: 200, height: 100, text });
const link = (id: string, fromNode: string, toNode: string) => ({ id, fromNode, toNode, fromSide: 'right' as const, toSide: 'left' as const, toEnd: 'arrow' as const });
const base = (): CanvasDocument => ({ nodes: [card('a'), card('b', 400), card('c', 800)], edges: [link('ab', 'a', 'b')], gone: {} });
const move = (d: CanvasDocument, id: string, x: number, now: number) =>
  commitCanvas(d, { ...d, nodes: d.nodes.map((n) => (n.id === id ? { ...n, x } : n)) }, now);
const drop = (d: CanvasDocument, id: string, now: number) => commitCanvas(d, { ...d, nodes: d.nodes.filter((n) => n.id !== id) }, now);
const shape = (d: CanvasDocument) => [...d.nodes.map((n) => `${n.id}@${n.x}`), ...d.edges.map((e) => e.id)].sort().join(' ');

describe('moodboard file', () => {
  it('reads boards from older versions and other apps, and refuses what is not a board', () => {
    const old = parseCanvas('{"nodes":[{"id":"1","type":"text","x":1,"y":2,"width":264,"height":144,"text":"Hi"}],"edges":[],"viewport":{"x":5,"y":6,"zoom":1}}')!;
    expect(old.nodes[0].text).toBe('Hi');
    expect(serializeCanvas(old)).not.toContain('viewport');
    expect(parseCanvas('')).toEqual(emptyCanvas());
    expect(parseCanvas('{"nodes": [')).toBeNull();
    expect(parseCanvas('[]')).toBeNull();
    // Unknown fields stay for the app that wrote them.
    expect(serializeCanvas(parseCanvas('{"nodes":[{"id":"1","type":"file","x":0,"y":0,"width":100,"height":100,"file":"A.md","styleAttributes":{"a":1}}],"metadata":{"v":1}}')!)).toMatch(/styleAttributes[\s\S]*metadata/);
  });

  it('drops values that make no sense', () => {
    const d = parseCanvas(
      JSON.stringify({
        nodes: [
          { id: 'a', type: 'text', x: 'left', y: null, width: -5, height: 1e99, style: { size: 9999, align: 'up', bold: 'yes', font: { a: 1 } }, shape: 'star' },
          { id: 'a', type: 'text', x: 0, y: 0, width: 10, height: 10 },
          { id: 'z', type: 'script' },
          { type: 'text' },
          null,
        ],
        edges: [{ id: 'e', fromNode: 'a', toNode: 'a', fromSide: 'middle', path: 'javascript:1' }, { id: 'x' }],
      })
    )!;
    expect(d.nodes).toHaveLength(1);
    expect(d.nodes[0]).toMatchObject({ x: 0, y: 0, width: 24, height: 20000, style: { size: 160 } });
    expect(d.nodes[0].shape).toBeUndefined();
    expect(d.edges).toHaveLength(1);
    expect(d.edges[0]).toMatchObject({ fromSide: 'right' });
    expect(d.edges[0].path).toBeUndefined();
  });

  it('two people changing different things both keep their changes, in either order', () => {
    const start = commitCanvas(emptyCanvas(), base(), 1000);
    const mine = move(start, 'a', 50, 2000);
    const theirs = drop(move(start, 'b', 500, 2001), 'c', 2002);
    const one = mergeCanvas(mine, theirs);
    const two = mergeCanvas(theirs, mine);
    expect(shape(one)).toBe('a@50 ab b@500');
    expect(shape(two)).toBe(shape(one));
    expect(sameCanvas(one, two)).toBe(true);
  });

  it('the later change to one item wins, and a late copy does not bring deleted items back', () => {
    const start = commitCanvas(emptyCanvas(), base(), 1000);
    const early = move(start, 'a', 10, 2000);
    const late = move(start, 'a', 20, 3000);
    expect(shape(mergeCanvas(early, late))).toContain('a@20');
    expect(shape(mergeCanvas(late, early))).toContain('a@20');
    const gone = drop(start, 'b', 4000);
    expect(shape(mergeCanvas(gone, late))).toBe('a@20 c@800');
    expect(gone.edges).toHaveLength(0);
    // Moved after it was deleted elsewhere: it stays.
    expect(shape(mergeCanvas(gone, move(start, 'b', 9, 5000)))).toContain('b@9');
  });

  it('an item a slower computer has not seen yet is not taken for deleted', () => {
    const start = commitCanvas(emptyCanvas(), base(), 1000);
    const added = commitCanvas(start, { ...start, nodes: [...start.nodes, card('new')] }, 2000);
    expect(shape(mergeCanvas(added, move(start, 'a', 7, 2100)))).toBe('a@7 ab b@400 c@800 new@0');
  });

  it('takes over changes and deletions by a program that keeps no records', () => {
    const start = commitCanvas(emptyCanvas(), base(), 1000);
    const foreign = parseCanvas(JSON.stringify({ nodes: [{ ...start.nodes[0], x: 77 }, start.nodes[1]], edges: start.edges }))!;
    const mine = move(start, 'b', 444, 2000);
    expect(shape(mergeCanvas(mine, foreign, start))).toBe('a@77 ab b@444');
  });

  it('undo reverses only its own items', () => {
    const start = commitCanvas(emptyCanvas(), base(), 1000);
    const moved = move(start, 'a', 50, 2000);
    const patch = canvasPatch(start, moved);
    const later = move(moved, 'b', 999, 3000);
    const undone = applyCanvasPatch(later, patch);
    expect(shape(undone.doc)).toBe('a@0 ab b@999 c@800');
    expect(shape(applyCanvasPatch(undone.doc, undone.back).doc)).toBe('a@50 ab b@999 c@800');
    // A deleted card comes back with its arrow, also for the others.
    const cut = drop(start, 'b', 2000);
    const back = applyCanvasPatch(cut, canvasPatch(start, cut)).doc;
    expect(shape(back)).toBe('a@0 ab b@400 c@800');
    expect(shape(mergeCanvas(cut, back))).toBe(shape(back));
  });
});

describe('arrows', () => {
  const segments = (p: Pt[]) => p.slice(1).map((b, i) => [p[i], b] as const);
  const straight = (p: Pt[]) => segments(p).every(([a, b]) => a.x === b.x || a.y === b.y);
  const hits = (p: Pt[], o: { x: number; y: number; width: number; height: number }) =>
    segments(p).some(([a, b]) => Math.max(a.x, b.x) > o.x && Math.min(a.x, b.x) < o.x + o.width && Math.max(a.y, b.y) > o.y && Math.min(a.y, b.y) < o.y + o.height);

  it('right, then up into the card: one bend, as in the drawing', () => {
    const p = routeElbow({ x: 660, y: 675 }, 'right', { x: 960, y: 410 }, 'bottom', [
      { x: 75, y: 515, width: 585, height: 320 },
      { x: 665, y: 82, width: 590, height: 322 },
    ]);
    expect(p).toEqual([{ x: 660, y: 675 }, { x: 960, y: 675 }, { x: 960, y: 410 }]);
  });

  it('goes around cards in the way, in right angles', () => {
    const wall = { x: 300, y: -200, width: 80, height: 500 };
    const a = { x: 0, y: 0, width: 200, height: 100 };
    const b = { x: 500, y: 0, width: 200, height: 100 };
    const p = routeElbow({ x: 200, y: 50 }, 'right', { x: 495, y: 50 }, 'left', [a, b, wall]);
    expect(straight(p)).toBe(true);
    expect([a, b, wall].some((o) => hits(p, o))).toBe(false);
  });

  it('always finds a path, also backwards, close together and to itself', () => {
    const sides = ['left', 'right', 'top', 'bottom'] as const;
    for (const s of sides)
      for (const t of sides)
        for (const [x, y] of [[400, 0], [-400, 0], [0, 400], [30, -300], [205, 10], [0, 0]]) {
          const nodes = new Map([card('a'), card('b', x, y)].map((n) => [n.id, n]));
          const p = new EdgeRouter().route({ id: 'e', fromNode: 'a', toNode: 'b', fromSide: s, toSide: t }, nodes, [...nodes.values()])!;
          expect(p.length).toBeGreaterThan(1);
          expect(straight(p)).toBe(true);
          expect(p.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y))).toBe(true);
        }
  });

  it('works out only the arrows affected by a move, and stays quick on a large board', () => {
    const nodes = Array.from({ length: 1500 }, (_, i) => card(`n${i}`, (i % 40) * 300, Math.floor(i / 40) * 200));
    const edges = nodes.slice(1).map((n, i) => link(`e${i}`, nodes[i].id, n.id));
    const router = new EdgeRouter();
    const map = new Map(nodes.map((n) => [n.id, n]));
    const first = edges.map((e) => router.route(e, map, nodes));
    const moved = { ...nodes[700], x: nodes[700].x + 12 };
    const next = nodes.map((n) => (n.id === moved.id ? moved : n));
    const t = performance.now();
    const second = edges.map((e) => router.route(e, new Map(map).set(moved.id, moved) && map.set(moved.id, moved), next));
    const ms = performance.now() - t;
    expect(second.filter((p, i) => p !== first[i]).length).toBeLessThan(12);
    expect(ms).toBeLessThan(600);
  });

  it('draws a head that points at the card', () => {
    const d = drawEdge({ toEnd: 'arrow', fromSide: 'right', toSide: 'left' }, [{ x: 0, y: 0 }, { x: 100, y: 0 }]);
    expect(d.heads).toHaveLength(1);
    expect(d.heads[0][0]).toEqual({ x: 100, y: 0 });
    expect(d.heads[0][1].x).toBeLessThan(90);
    expect(d.label).toEqual({ x: 50, y: 0 });
    expect(drawEdge({ toEnd: 'none', path: 'curve', fromSide: 'right', toSide: 'left' }, [{ x: 0, y: 0 }, { x: 100, y: 0 }]).heads).toHaveLength(0);
  });
});

describe('arranging and templates', () => {
  const clash = (d: CanvasDocument) =>
    d.nodes.some((a, i) => d.nodes.slice(i + 1).some((b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y));

  it('tidies a flow left to right, with loops and loose cards', () => {
    const d: CanvasDocument = {
      nodes: ['a', 'b', 'c', 'd', 'loose'].map((i, n) => card(i, n * 11, n * 7)),
      edges: [link('1', 'a', 'b'), link('2', 'b', 'c'), link('3', 'b', 'd'), link('4', 'd', 'a')],
    };
    const t = tidyCanvas(d, new Set(d.nodes.map((n) => n.id)));
    const x = Object.fromEntries(t.nodes.map((n) => [n.id, n.x]));
    expect(x.a).toBeLessThan(x.b);
    expect(x.b).toBeLessThan(x.c);
    expect(x.c).toBe(x.d);
    expect(clash(t)).toBe(false);
    const down = tidyCanvas(d, new Set(['a', 'b', 'c']), 'down');
    expect(down.nodes[0].y).toBeLessThan(down.nodes[1].y);
    expect(down.edges[0]).toMatchObject({ fromSide: 'bottom', toSide: 'top' });
    expect(down.nodes[4]).toBe(d.nodes[4]);
  });

  it('orders frames as they are read', () => {
    const f = (id: string, x: number, y: number) => newElement('group', id, x, y);
    expect(framesInOrder([f('4', 600, 410), f('2', 600, 20), f('1', 0, 40), f('3', 0, 400)]).map((n) => n.id)).toEqual(['1', '2', '3', '4']);
  });

  it('every template makes a valid board', () => {
    let i = 0;
    // The one from notes first asks whose family it is.
    for (const t of CANVAS_TEMPLATES.filter((t) => t.id !== 'family-notes' && t.id !== 'list')) {
      const b = buildTemplate(t.id, () => `id${i++}`);
      expect(b.nodes.length).toBeGreaterThan(2);
      const back = parseCanvas(JSON.stringify(b))!;
      expect(back.nodes).toHaveLength(b.nodes.length);
      expect(commitCanvas(emptyCanvas(), back).edges).toHaveLength(b.edges.length);
    }
  });

  it('elements have their own key and can be found by other words', () => {
    expect(new Set(CANVAS_ELEMENTS.map((e) => e.key)).size).toBe(CANVAS_ELEMENTS.length);
    expect(findElements('diamond')[0].id).toBe('decision');
    expect(findElements('st').map((e) => e.id).slice(0, 3)).toEqual(['step', 'pill', 'sticky']);
    expect(findElements('zzz')).toEqual([]);
  });
});

describe('around the board', () => {
  it('a note map puts shared notes first and draws links between neighbors', () => {
    const l = (sourcePath: string) => ({ sourcePath });
    const links = { 'A.md': [l('X.md'), l('Y.md')], 'B.md': [l('X.md')], 'Y.md': [l('X.md')], 'img.png': [l('A.md')] } as unknown as VaultSnapshot['backlinksByTarget'];
    const m = noteMapData(['A.md', 'B.md', 'Missing.md'], links, (p) => p !== 'Missing.md');
    expect(m.notes.map((n) => n.path)).toEqual(['A.md', 'B.md', 'X.md', 'Y.md']);
    expect(m.links).toHaveLength(4);
    expect(m.notes.every((n) => Math.abs(n.x) <= 1 && Math.abs(n.y) <= 1)).toBe(true);
  });

  it('presence from others is checked', () => {
    const p = { id: 'x', name: 'Ada', color: '#aabbcc', x: 1, y: 2, selected: ['a'] };
    expect(decodePresence(encodePresence(p))).toEqual(p);
    const bad = encodePresence({ ...p, name: 'n'.repeat(900), color: 'url(http://x)', x: Infinity } as never);
    expect(decodePresence(bad)).toMatchObject({ color: '#8e8e93', x: null });
    expect(decodePresence(bad)!.name).toHaveLength(40);
    expect(decodePresence('not base64!')).toBeNull();
    expect(decodePresence(btoa('{"board":2,"id":"x"}'))).toBeNull();
  });

  it('wraps text and makes a PDF with correct offsets', () => {
    const w = (s: string) => s.length;
    expect(wrapText('one two three\nx', 7, w).map((r) => r.text)).toEqual(['one two', 'three', 'x']);
    expect(wrapText('abcdefgh', 3, w).map((r) => r.text)).toEqual(['abc', 'def', 'gh']);
    const pdf = makePdf([1, 2].map(() => ({ jpeg: new Uint8Array([255, 216, 255]), pixelWidth: 1, pixelHeight: 1, width: 400, height: 300 })));
    const s = Buffer.from(pdf).toString('latin1');
    const xref = Number(/startxref\n(\d+)/.exec(s)![1]);
    expect(s.slice(xref, xref + 4)).toBe('xref');
    const rows = s.slice(xref).split('\n').slice(3, 11);
    rows.forEach((r, i) => expect(s.slice(Number(r.slice(0, 10)))).toMatch(new RegExp(`^${i + 1} 0 obj`)));
  });

  it('"Later" is quiet for a day, for that version only', () => {
    expect(isPutOff({ version: '1.0.0', at: 1000 }, '1.0.0', 2000)).toBe(true);
    expect(isPutOff({ version: '1.0.0', at: 1000 }, '1.0.1', 2000)).toBe(false);
    expect(isPutOff({ version: '1.0.0', at: 1000 }, '1.0.0', 1000 + LATER_MS)).toBe(false);
    expect(isPutOff(null, '1.0.0')).toBe(false);
  });

  it('a Mac without an Apple signature is sent to the download', () => {
    const ctx = { platform: 'darwin', isAppImage: false, isPortable: false, installerSecure: true, installerVersion: '0.18.0' };
    expect(chooseUpdateMethod({ assets: ['latest-mac.yml'] }, ctx)).toBe('manual');
    expect(chooseUpdateMethod({ assets: ['latest-mac.yml'] }, { ...ctx, macSigned: true })).toBe('installer');
  });
});
