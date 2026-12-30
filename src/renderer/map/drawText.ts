/** Draws free text on maps (0.33) and tells how much room it takes. */
import { resolveFont } from '../../shared/fonts';
import { shapeText, toText, type LineMetrics, type TextShape } from '../../shared/map/mapText';
import type { MapDoc, MapText } from '../../shared/map/mapTypes';
import type { MapView2D } from './paint';
import { ownStamps } from './ownStamps';
import { STYLES, textColors, type StyleLook } from './styles';

const fontOf = (t: MapText, size: number) => `${t.i ? 'italic ' : ''}${t.w ? '700 ' : ''}${size}px ${resolveFont(t.f)?.stack ?? 'Georgia, serif'}`;
/** Letters are measured at this size. */
const UNIT = 100;
const measure = document.createElement('canvas').getContext('2d')!;
const known = new Map<string, LineMetrics[]>();
let words: Intl.Segmenter | null = null;
// Measured with a stand-in while a font was still on its way.
document.fonts?.addEventListener?.('loadingdone', () => known.clear());

function metrics(t: MapText): LineMetrics[] {
  const key = `${t.f}|${t.i ? 1 : 0}${t.w ? 1 : 0}|${t.g ?? 0}|${t.t}`;
  let m = known.get(key);
  if (m) return m;
  words ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  measure.font = fontOf(t, UNIT);
  measure.letterSpacing = `${t.g ?? 0}px`;
  const gap = (t.g ?? 0) / UNIT;
  m = t.t.split('\n').map((line) => {
    // The last letter has no space after it.
    const w = Math.max(0, measure.measureText(line).width / UNIT - (line ? gap : 0));
    let before = '';
    const parts = [...words!.segment(line)].map(({ segment }) => {
      before += segment;
      const end = measure.measureText(before).width / UNIT - gap;
      const own = Math.max(0, measure.measureText(segment).width / UNIT - gap);
      return { text: segment, at: end - own / 2 - w / 2, w: own };
    });
    return { parts, w };
  });
  if (known.size > 2000) known.clear();
  known.set(key, m);
  return m;
}
export const textShape = (t: MapText): TextShape => shapeText(t, metrics(t));

/** Loads the fonts the texts of a map use, before a picture is made of it. */
/** Also the pictures of the vault that are used as stamps. */
export async function mapFontsReady(doc: Pick<MapDoc, 'texts' | 'stamps'>): Promise<void> {
  await ownStamps.load(doc.stamps.map((s) => s.n));
  const all = new Map<string, string>();
  for (const t of doc.texts) {
    const f = fontOf(t, 40);
    all.set(f, (all.get(f) ?? '') + t.t);
  }
  await Promise.all([...all].map(([f, text]) => document.fonts.load(f, text.slice(0, 2000)).catch(() => [])));
}

export function drawTexts(c: CanvasRenderingContext2D, texts: readonly MapText[], view: MapView2D, W: number, H: number, look: StyleLook = STYLES.ink): void {
  for (const t of texts) {
    const size = t.z * view.z;
    if (size < 3) continue;
    const x = (t.x - view.x) * view.z;
    const y = (t.y - view.y) * view.z;
    const shape = textShape(t);
    const reach = Math.hypot(Math.max(-shape.box[0], shape.box[2]), Math.max(-shape.box[1], shape.box[3])) * view.z + size;
    if (x + reach < 0 || y + reach < 0 || x - reach > W || y - reach > H) continue;
    c.save();
    c.translate(x, y);
    c.rotate(((t.a ?? 0) * Math.PI) / 180);
    c.font = fontOf(t, size);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    const spacing = ((t.g ?? 0) / UNIT) * size;
    const straight = shape.glyphs.every((g) => !g.turn);
    c.letterSpacing = straight ? `${spacing}px` : '0px';
    c.globalAlpha = t.o ?? 1;
    const each = (put: (text: string) => void) => {
      for (const g of shape.glyphs) {
        c.save();
        // The space after the last letter would push the line to the left.
        c.translate(g.x * view.z + (straight ? spacing / 2 : 0), g.y * view.z);
        c.rotate(g.turn);
        put(g.text);
        c.restore();
      }
    };
    const [color, halo] = textColors(look, t.c, t.h);
    if (halo) {
      c.strokeStyle = halo;
      c.lineWidth = Math.max(1.5, size * 0.14);
      each((s) => c.strokeText(s, 0, 0));
    }
    c.fillStyle = color;
    each((s) => c.fillText(s, 0, 0));
    c.restore();
  }
}

/** The topmost text at a point of the map; `slack` is in map pixels. */
export function textAt(texts: readonly MapText[], x: number, y: number, slack: number): MapText | null {
  for (let i = texts.length - 1; i >= 0; i--) {
    const t = texts[i];
    const { box, glyphs } = textShape(t);
    const [u, v] = toText(t, x, y);
    if (u < box[0] - slack || u > box[2] + slack || v < box[1] - slack || v > box[3] + slack) continue;
    // Inside the hollow of an arch is not on the text.
    if (glyphs.length < 3 || glyphs.every((g) => !g.turn) || glyphs.some((g) => Math.hypot(g.x - u, g.y - v) < t.z * 0.75 + ((t.g ?? 0) / UNIT) * t.z + slack)) return t;
  }
  return null;
}

export type Handle = 'scale' | 'turn' | 'arch';
/** Where the handles of the chosen text are, seen from its middle, in map pixels. */
export function handlesOf(t: MapText, z: number): Array<{ kind: Handle; u: number; v: number }> {
  const [l, top, r, b] = textShape(t).box;
  const pad = 9 / z;
  return [
    { kind: 'scale', u: l - pad, v: top - pad }, { kind: 'scale', u: r + pad, v: top - pad }, { kind: 'scale', u: r + pad, v: b + pad }, { kind: 'scale', u: l - pad, v: b + pad },
    { kind: 'turn', u: 0, v: top - pad - 30 / z },
    { kind: 'arch', u: 0, v: b + pad },
  ];
}
export function drawHandles(c: CanvasRenderingContext2D, t: MapText, view: MapView2D): void {
  const [l, top, r, b] = textShape(t).box.map((v) => v * view.z);
  c.save();
  c.translate((t.x - view.x) * view.z, (t.y - view.y) * view.z);
  c.rotate(((t.a ?? 0) * Math.PI) / 180);
  const frame = () => {
    c.beginPath();
    c.rect(l - 9, top - 9, r - l + 18, b - top + 18);
    c.moveTo(0, top - 9);
    c.lineTo(0, top - 39);
    c.stroke();
  };
  c.strokeStyle = 'rgba(255,248,230,.85)';
  c.lineWidth = 3.5;
  frame();
  c.strokeStyle = '#2b1c10';
  c.lineWidth = 1.4;
  frame();
  c.fillStyle = '#fbf4e2';
  c.lineWidth = 1.8;
  for (const h of handlesOf(t, view.z)) {
    c.save();
    c.translate(h.u * view.z, h.v * view.z);
    c.beginPath();
    if (h.kind === 'scale') c.rect(-5.5, -5.5, 11, 11);
    else if (h.kind === 'turn') c.arc(0, 0, 7, 0, 7);
    else {
      c.moveTo(0, -8);
      c.lineTo(8, 0);
      c.lineTo(0, 8);
      c.lineTo(-8, 0);
      c.closePath();
    }
    c.fill();
    c.stroke();
    c.restore();
  }
  c.restore();
}
