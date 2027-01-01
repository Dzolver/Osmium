import { describe, expect, it } from 'vitest';
import { cardsFromList, listLines } from '../src/shared/canvas/cardList';
import { cleanCanvasNode } from '../src/shared/canvas/canvasDoc';

let n = 0;
const id = () => `n${n++}`;
describe('cards from a list', () => {
  it('takes one card for each line and leaves out bullets and empty lines', () => {
    expect(listLines('- Lamp\r\n- Quay\n\n- [x] Salt\n')).toEqual(['Lamp', 'Quay', 'Salt']);
    expect(listLines('1. Lamp\n2) Quay')).toEqual(['Lamp', 'Quay']);
    // Only when all have one: a line may begin with a number of its own.
    expect(listLines('- Lamp\nQuay')).toEqual(['- Lamp', 'Quay']);
    expect(listLines('1. Lamp')).toEqual(['1. Lamp']);
    expect(listLines(' \n ')).toEqual([]);
  });
  it('gives all the same look and size, and room for the longest', () => {
    const cards = cardsFromList(['a', 'b', 'word '.repeat(60), 'd', 'e', 'f'], { shape: 'step', color: 'teal', style: { bold: true } }, 'grid', id);
    expect(new Set(cards.map((c) => `${c.width} ${c.height} ${c.color} ${c.shape} ${JSON.stringify(c.style)}`)).size).toBe(1);
    expect(cards[0].height).toBeGreaterThan(120);
    for (const a of cards) for (const b of cards) if (a !== b) expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
  });
  it('goes in a row or a column', () => {
    expect(new Set(cardsFromList(['a', 'b', 'c'], { shape: 'card' }, 'row', id).map((c) => c.y)).size).toBe(1);
    expect(new Set(cardsFromList(['a', 'b', 'c'], { shape: 'card' }, 'column', id).map((c) => c.x)).size).toBe(1);
  });
  it('a sheet on the board keeps the cells it shows', () => {
    expect(cleanCanvasNode({ id: 's', type: 'file', file: 'Sheets/Crew.xlsx', target: 'Crew!A1:D9' })).toMatchObject({ file: 'Sheets/Crew.xlsx', target: 'Crew!A1:D9' });
  });
});
