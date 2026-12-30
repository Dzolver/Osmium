import { describe, expect, it } from 'vitest';
import { applyCanvasPatch, canvasPatch, commitCanvas, emptyCanvas, isSolid, mergeCanvas, parseCanvas, sameCanvas, serializeCanvas, tidyCanvas } from '../src/shared/canvas/canvasDoc';
import { addStroke, inkLines, inkNode, isNextTo, penStroke, strokesOf } from '../src/shared/canvas/canvasInk';
import { newElement } from '../src/shared/canvas/canvasElements';
import { resolveFont } from '../src/shared/fonts';
import { readNoteDetails } from '../src/shared/noteDetails';
import { cleanLook, handFont, isLookProperty, PAGE_INKS, PAGE_PAPERS, pageColors, QUILL_HANDS } from '../src/shared/paper';
import { quillLine, resample, roundBox, thinOut, type QPt } from '../src/shared/quill';

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

describe('paper and ink', () => {
  it('reads only what it knows', () => {
    expect(cleanLook({ paper: ' Old Paper ', ink: 'BLUE', quill: true })).toEqual({ paper: 'old', ink: 'blue', quill: 'book' });
    expect(cleanLook({ paper: 'A4', ink: 'url(x)', quill: 'none', font: 'Lora' })).toEqual({});
    expect(cleanLook(null)).toEqual({});
  });
  it('keeps its properties out of the details, but not what someone wrote for themselves', () => {
    const d = readNoteDetails('---\npaper: old\nquill: letter\nink: iron gall\n---\nText');
    expect(d.properties.map((p) => p.key)).toEqual(['ink']);
    expect(isLookProperty('paper', 'A4')).toBe(false);
  });
  it('text can be read on every paper, with every ink and color-blind safe theme', () => {
    for (const paper of PAGE_PAPERS)
      for (const ink of PAGE_INKS)
        for (const vision of [undefined, 'red-green', 'blue-yellow'] as const) {
          const c = pageColors({ paper: paper.id, ink: ink.id }, vision)!;
          for (const on of ['--bg-editor', '--bg-elevated', '--bg-surface', '--code-bg']) {
            const where = `${paper.id} ${ink.id} ${vision} ${on}`;
            expect(contrast(c['--text-primary'], c[on]), where).toBeGreaterThan(5.5);
            expect(contrast(c['--text-secondary'], c[on]), where).toBeGreaterThan(4.5);
            expect(contrast(c['--text-muted'], c[on]), where).toBeGreaterThan(3);
            for (const a of ['teal', 'blue', 'amber', 'sage', 'rose', 'plum']) expect(contrast(c[`--accent-${a}`], c[on]), `${where} ${a}`).toBeGreaterThan(vision ? 2.4 : 4.3);
          }
        }
  });
  it('has no colors without a paper, and a font for each hand', () => {
    expect(pageColors({ quill: 'book' })).toBeNull();
    for (const h of QUILL_HANDS) expect(resolveFont(handFont(h.id))?.category).toBe('handwriting');
  });
});

describe('quill', () => {
  const line: QPt[] = [[0, 0], [100, 0], [100, 80]];
  it('draws the same line every time, near where it was asked to', () => {
    const a = quillLine(line, 4, 3);
    expect(quillLine(line, 4, 3)).toEqual(a);
    const xs = [...a.d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(xs.length).toBeGreaterThan(40);
    expect(xs.every(([x, y]) => x > -4 && x < 104 && y > -4 && y < 84)).toBe(true);
    expect(a.d).not.toMatch(/NaN|Infinity/);
  });
  it('handles dots, short and closed lines', () => {
    for (const p of [[[5, 5]], [[5, 5], [5, 5]], [[0, 0], [1.2, 0]], roundBox(0, 0, 90, 40, 8)] as QPt[][]) expect(quillLine(p, 3, 1, { closed: true }).d).toMatch(/^M/);
  });
  it('keeps the shape while dropping points', () => {
    const wave: QPt[] = Array.from({ length: 400 }, (_, i) => [i, Math.sin(i / 20) * 30]);
    const thin = thinOut(wave, 0.35);
    expect(thin.length).toBeLessThan(120);
    expect([thin[0], thin.at(-1)]).toEqual([wave[0], wave.at(-1)]);
    expect(resample(line, 10).length).toBe(19);
  });
});

describe('drawings on a board', () => {
  const s = penStroke([[100, 100], [140, 130], [180, 100]], 3.4);
  const n = inkNode('a', [s], 'teal');
  it('keeps strokes as one item, also through the file', () => {
    expect(n).toMatchObject({ type: 'text', text: '', color: 'teal' });
    expect(n.x).toBeLessThan(100);
    expect(inkNode('dot', [penStroke([[5, 5]], 2)]).width).toBe(24);
    const doc = parseCanvas(serializeCanvas({ ...emptyCanvas(), nodes: [n] }))!;
    expect(doc.nodes[0]).toEqual(n);
    expect(strokesOf(doc.nodes[0].ink!)[0].pts[0]).toEqual([100 - n.x, 100 - n.y]);
    expect(inkLines(n.ink!)).toHaveLength(1);
  });
  it('adds a stroke without moving the others, unless it was resized', () => {
    const more = addStroke(n, penStroke([[60, 60], [70, 90]], 3.4))!;
    expect(more.id).toBe('a');
    expect(strokesOf(more.ink!)[0].pts.map(([x, y]) => [Math.round(x + more.x), Math.round(y + more.y)])).toEqual([[100, 100], [140, 130], [180, 100]]);
    expect(addStroke({ ...n, width: n.width * 2 }, s)).toBeNull();
    expect(isNextTo(n, penStroke([[900, 900]], 2))).toBe(false);
  });
  it('drops what is not a drawing, and limits its size', () => {
    const read = (ink: unknown) => parseCanvas(JSON.stringify({ nodes: [{ id: 'x', type: 'text', x: 0, y: 0, width: 50, height: 50, ink }] }))!.nodes[0].ink;
    expect(read('x')).toBeUndefined();
    expect(read({ w: 1, h: 1, s: [{ p: ['a'] }, 4] })).toBeUndefined();
    expect(read({ w: 50, h: 50, s: [{ w: 1e9, p: [1, 2, 3] }] })).toEqual({ w: 50, h: 50, s: [{ w: 80, p: [1, 2] }] });
    expect(read({ w: 50, h: 50, s: Array.from({ length: 6000 }, () => ({ w: 2, p: [1, 1] })) })!.s).toHaveLength(4000);
  });
  it('is no obstacle, and Tidy leaves it alone', () => {
    expect(isSolid(n)).toBe(false);
    const doc = { ...emptyCanvas(), nodes: [n, newElement('card', 'b', 0, 0), newElement('card', 'c', 500, 300)] };
    expect(tidyCanvas(doc, new Set(['a', 'b', 'c']), 'right').nodes[0]).toBe(n);
  });
});

describe('the look of a board', () => {
  const board = { ...emptyCanvas(), nodes: [newElement('card', 'b', 0, 0)] };
  it('travels with the board; the newest choice wins on both sides', () => {
    const a = commitCanvas(board, { ...board, look: { paper: 'old' } }, 1000);
    const b = commitCanvas(board, { ...board, look: { paper: 'kraft', quill: 'book' } }, 2000);
    expect(mergeCanvas(a, b).look).toEqual(b.look);
    expect(mergeCanvas(b, a).look).toEqual(b.look);
    expect(sameCanvas(a, b)).toBe(false);
    expect(sameCanvas(mergeCanvas(a, b), mergeCanvas(b, a))).toBe(true);
    // A program that doesn't know it leaves it out; it is not lost.
    expect(mergeCanvas(b, board, b).look).toEqual(b.look);
    // Going back to the theme is a choice too.
    const off = commitCanvas(b, { ...b, look: {} }, 3000);
    expect(cleanLook(mergeCanvas(b, off).look)).toEqual({});
  });
  it('stays when something else is undone', () => {
    const a = commitCanvas(board, { ...board, look: { paper: 'old' } });
    const moved = commitCanvas(a, { ...a, nodes: a.nodes.map((x) => ({ ...x, x: 50 })) });
    expect(applyCanvasPatch(moved, canvasPatch(a, moved)).doc.look?.paper).toBe('old');
  });
  it('drops damaged values and leaves boards without one as they were', () => {
    expect(parseCanvas('{"nodes":[],"edges":[],"look":7}')!.look).toBeUndefined();
    expect(parseCanvas('{"nodes":[],"edges":[],"look":{"paper":{"a":1},"quill":true}}')!.look).toEqual({ quill: true });
    expect(serializeCanvas(parseCanvas(serializeCanvas(board))!)).not.toContain('look');
  });
});
