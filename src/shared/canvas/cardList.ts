/** Cards from a list (0.41): one for each line, all with the same look and size. Used by the board and by Claude's tools. */
import type { CanvasNode, CanvasShape, CanvasTextStyle } from '../types';
import { canvasElement, newElement } from './canvasElements';

export const MOST_CARDS = 500;
const MARK = /^(?:[-*+•‣◦–—]\s+(?:\[[ xX]\]\s+)?|\(?\d{1,4}[.)]\s+|\(?[a-zA-Z][.)]\s+)/;

/** The lines that become cards. Bullets and numbers go when every line has one. */
export function listLines(text: string): string[] {
  const lines = text.split(/\r\n?|\n/).map((l) => l.trim()).filter(Boolean);
  const marked = lines.length > 1 && lines.every((l) => MARK.test(l) && l.replace(MARK, '').trim());
  return (marked ? lines.map((l) => l.replace(MARK, '').trim()) : lines).slice(0, MOST_CARDS).map((l) => l.slice(0, 2000));
}

export type CardArrange = 'grid' | 'row' | 'column';

export interface CardLook {
  shape: CanvasShape;
  color?: string;
  style?: CanvasTextStyle;
  width?: number;
  /** Not lower than this. */
  height?: number;
}

/** About how tall a text gets, where nothing can measure it. */
export function roughHeight(text: string, look: CardLook, width: number): number {
  const size = look.style?.size ?? (look.shape === 'plain' ? 24 : 14);
  const room = Math.max(40, look.shape === 'decision' ? width * 0.56 : look.shape === 'ellipse' ? width * 0.74 : width - 28);
  const lines = text.split('\n').reduce((t, l) => t + Math.max(1, Math.ceil(([...l].reduce((w, c) => w + (c > '\u2e7f' ? 1 : 0.53), 0) * size) / room)), 0);
  return lines * size * 1.45 + 24;
}

/** Cards with the top left corner of the first at 0, 0. */
export function cardsFromList(lines: readonly string[], look: CardLook, arrange: CardArrange, newId: () => string, measure = roughHeight): CanvasNode[] {
  if (!lines.length) return [];
  const e = canvasElement(look.shape);
  const width = look.width ?? e.width;
  // A single line needs less room than an empty card starts with.
  const least = look.height ?? (look.shape === 'card' ? 60 : e.height);
  const need = Math.max(...lines.map((l) => measure(l, look, width))) + (look.shape === 'decision' ? 44 : 0);
  const height = Math.max(least, Math.ceil(need / 12) * 12);
  const gap = 24;
  // A grid that is a little wider than tall.
  const across = arrange === 'row' ? lines.length : arrange === 'column' ? 1 : Math.max(1, Math.min(lines.length, Math.round(Math.sqrt((lines.length * 1.5 * (height + gap)) / (width + gap)))));
  return lines.map((text, i) =>
    newElement(look.shape, newId(), (i % across) * (width + gap), Math.floor(i / across) * (height + gap), {
      text, width, height,
      ...(look.color && look.color !== 'default' ? { color: look.color } : look.shape === 'sticky' && !look.color ? {} : { color: undefined }),
      ...(look.style && Object.keys(look.style).length ? { style: look.style } : {}),
    })
  );
}
