/** Free text on a map (0.33): names of seas, lands and landmarks that can be turned, scaled and arched. Pure. */
import type { MapText } from './mapTypes';

export const MAX_TEXT = 200;
export const MAX_LINES = 5;
/** Distance between lines, in heights of the text. */
export const LINE = 1.15;
/** Letters that are joined to each other lose their shape on an arch. */
const JOINED = /[\u0590-\u08ff\u0900-\u0dff\ufb1d-\ufdff\ufe70-\ufeff]/;
export const canArch = (t: Pick<MapText, 't'>): boolean => !JOINED.test(t.t);

export const cleanText = (v: unknown): string =>
  typeof v === 'string'
    ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u2028\u2029]+/g, ' ').split('\n').slice(0, MAX_LINES).join('\n').slice(0, MAX_TEXT)
    : '';

export const TEXT_DEFAULT: Omit<MapText, 'id' | 't' | 'x' | 'y' | 'z'> = { f: 'im-fell-english', c: '#33221a' };
/** Starting points for common labels. Size is on screen at the zoom they are written in. */
export const TEXT_STYLES: ReadonlyArray<{ name: string; z: number; look: Partial<MapText> }> = [
  { name: 'Kingdom', z: 64, look: { f: 'cinzel', c: '#4a2a1c', g: 30, o: 0.85, h: '#f3e6c8' } },
  { name: 'Sea', z: 56, look: { f: 'im-fell-english', i: true, c: '#3d5f73', g: 24, b: 50, o: 0.9 } },
  { name: 'Region', z: 40, look: { f: 'cormorant-garamond', i: true, c: '#5c4a2c', g: 14, h: '#f3e6c8' } },
  { name: 'Mountains', z: 32, look: { f: 'im-fell-english', c: '#4b4038', g: 18, b: 30, h: '#f3e6c8' } },
  { name: 'Landmark', z: 22, look: { f: 'im-fell-english', c: '#7d2a1f', h: '#f3e6c8' } },
];

export interface Glyph {
  /** Which part of `lines[line]`. */
  text: string;
  x: number;
  y: number;
  /** Radians. */
  turn: number;
}
export interface TextShape {
  /** Around the middle of the text, not turned yet, in map pixels. */
  glyphs: Glyph[];
  /** Left, top, right, bottom of all of it. */
  box: [number, number, number, number];
}
/** The letters of one line and where each one's middle is, for a text of height 1. */
export interface LineMetrics {
  parts: Array<{ text: string; at: number; w: number }>;
  w: number;
}

/**
 * Where the letters go. `b` is how many degrees of a circle the text covers: above 0 the middle is
 * highest, below 0 lowest. Straight lines stay whole, so letters keep their joins and kerning.
 */
export function shapeText(t: MapText, lines: LineMetrics[]): TextShape {
  const z = t.z;
  const wide = Math.max(0.01, ...lines.map((l) => l.w)) * z;
  const mid = (lines.length - 1) / 2;
  const bend = canArch(t) ? ((t.b ?? 0) * Math.PI) / 180 : 0;
  const glyphs: Glyph[] = [];
  if (Math.abs(bend) < 0.01) {
    lines.forEach((l, i) => l.parts.length && glyphs.push({ text: l.parts.map((p) => p.text).join(''), x: 0, y: (i - mid) * LINE * z, turn: 0 }));
    const h = ((lines.length - 1) * LINE + 1) * z;
    return { glyphs, box: [-wide / 2, -h / 2, wide / 2, h / 2] };
  }
  const R = wide / bend;
  const box: TextShape['box'] = [Infinity, Infinity, -Infinity, -Infinity];
  lines.forEach((l, i) => {
    const d = (i - mid) * LINE * z;
    for (const p of l.parts) {
      const a = (p.at * z) / R;
      const [sin, cos] = [Math.sin(a), Math.cos(a)];
      const x = (R - d) * sin;
      const y = R - (R - d) * cos;
      glyphs.push({ text: p.text, x, y, turn: a });
      const w = (p.w * z) / 2;
      for (const [u, v] of [[-w, -z / 2], [w, -z / 2], [w, z / 2], [-w, z / 2]]) {
        box[0] = Math.min(box[0], x + u * cos - v * sin);
        box[1] = Math.min(box[1], y + u * sin + v * cos);
        box[2] = Math.max(box[2], x + u * cos - v * sin);
        box[3] = Math.max(box[3], y + u * sin + v * cos);
      }
    }
  });
  if (!glyphs.length) return { glyphs, box: [-wide / 2, -z / 2, wide / 2, z / 2] };
  // The middle of the text stays where it was put, however much it is arched.
  const my = (box[1] + box[3]) / 2;
  for (const g of glyphs) g.y -= my;
  return { glyphs, box: [box[0], box[1] - my, box[2], box[3] - my] };
}

/** A point of the map as seen by the text: its middle is 0, 0 and it isn't turned. */
export function toText(t: Pick<MapText, 'x' | 'y' | 'a'>, x: number, y: number): [number, number] {
  const a = (-(t.a ?? 0) * Math.PI) / 180;
  const [dx, dy] = [x - t.x, y - t.y];
  return [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)];
}
export function fromText(t: Pick<MapText, 'x' | 'y' | 'a'>, u: number, v: number): [number, number] {
  const a = ((t.a ?? 0) * Math.PI) / 180;
  return [t.x + u * Math.cos(a) - v * Math.sin(a), t.y + u * Math.sin(a) + v * Math.cos(a)];
}
/** Degrees from -180 to 180. */
export const evenAngle = (a: number): number => {
  const v = (((a + 180) % 360) + 360) % 360;
  return Math.round((v - 180) * 10) / 10 || 0;
};
