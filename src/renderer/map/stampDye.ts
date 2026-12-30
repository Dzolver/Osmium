/** Dyes stamps to fit a map style, or in a color someone picked (0.36). Works on plain pixels, so it can be tested. */
import type { StampLook } from './styles';

const rgb = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const PAPER = [228, 210, 177];
const lum = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b;

/**
 * Stamps are drawn with a dark pen over washes of color, in one picture. Dark pixels are the pen and get the ink
 * of the style; the others keep their hue, stronger or paler, and lean toward the style's own color.
 */
export function dyeStyle(d: Uint8ClampedArray, look: StampLook): void {
  const ink = rgb(look.ink);
  const to = look.toward ? rgb(look.toward) : null;
  const at = look.pen ?? 92;
  const lean = to ? look.lean ?? 0 : 0;
  // The washes were mixed with old paper; painted stamps get their own white back.
  const bleach = PAPER.map((p) => 1 + (228 / p - 1) * (look.bleach ?? 0));
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (!a) continue;
    if (look.bleach) for (let k = 0; k < 3; k++) d[i + k] = d[i + k] * bleach[k];
    const l = lum(d[i], d[i + 1], d[i + 2]);
    const pen = Math.min(1, Math.max(0, (at - l) / (at * 0.46)));
    for (let k = 0; k < 3; k++) {
      let v = (l + (d[i + k] - l) * look.sat) * look.light;
      if (to) v += ((to[k] * (0.35 + (0.95 * l) / 200)) - v) * lean;
      d[i + k] = v + (ink[k] - v) * pen;
    }
    if (look.solid) {
      // Washes let the paper through; painted stamps don't. Their soft edge stays.
      const full = 255 * Math.min(1, a / 110);
      d[i + 3] = a + (Math.max(a, full) - a) * look.solid;
    }
  }
}

/** Another color for the washes; the pen stays. Stone and plaster take less of it than roofs and leaves. */
export function dyeTint(d: Uint8ClampedArray, hex: string, ink = '#30201a'): void {
  const dark = lum(...(rgb(ink) as [number, number, number])) < 120;
  const t = rgb(hex);
  const tl = lum(t[0], t[1], t[2]);
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
    const l = lum(r, g, b);
    // On dark styles the pen is the light part.
    const pen = Math.min(1, Math.max(0, dark ? (92 - l) / 42 : (l - 128) / 50));
    const strong = Math.min(1, (Math.max(r, g, b) - Math.min(r, g, b)) / 60);
    const k = (1 - pen) * (0.18 + 0.82 * strong);
    for (let c = 0; c < 3; c++) d[i + c] += (Math.min(255, (t[c] / tl) * (l * 0.55 + tl * 0.45)) - d[i + c]) * k;
  }
}
