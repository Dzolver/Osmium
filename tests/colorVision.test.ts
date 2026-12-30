import { afterEach, describe, expect, it } from 'vitest';
import { safeCardColor, SAFE_SWATCHES, setColorVision, shownColor } from '../src/shared/colorVision';
import { GRAPH_MUTED_SWATCHES } from '../src/shared/constants';
import { contrastRatio, isColorSafeTheme, THEME_PRESETS } from '../src/shared/themes';

// How a color looks with each kind of color blindness (Machado, Oliveira & Fernandes 2009, full severity).
const SEEN: Record<string, number[][]> = {
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
const FOR = { 'red-green': ['normal', 'protanopia', 'deuteranopia'], 'blue-yellow': ['normal', 'tritanopia'] };

function lab(hex: string, seen: number[][]): number[] {
  const lin = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const [r, g, b] = seen.map((row) => Math.min(1, Math.max(0, row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2])));
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
function closest(colors: readonly string[], vision: keyof typeof FOR): number {
  let min = Infinity;
  for (const seen of FOR[vision])
    for (let i = 0; i < colors.length; i++)
      for (let j = 0; j < i; j++) {
        const [a, b] = [lab(colors[i], SEEN[seen]), lab(colors[j], SEEN[seen])];
        min = Math.min(min, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
      }
  return min;
}

describe('color-blind safe themes (0.14)', () => {
  const safe = THEME_PRESETS.filter((p) => p.colorVision);
  afterEach(() => setColorVision(null, 'dark'));

  it('come in dark and light for both kinds of color blindness', () => {
    expect(safe.map((p) => `${p.colorVision} ${p.mode}`).sort()).toEqual(['blue-yellow dark', 'blue-yellow light', 'red-green dark', 'red-green light']);
  });

  it.each(safe.map((p) => [p.name, p] as const))('%s: accents stay apart and text is readable', (_name, p) => {
    const c = p.colors;
    const accents = [c.accentTeal, c.accentBlue, c.accentAmber, c.accentSage, c.accentRose, c.accentPlum];
    expect(closest(accents, p.colorVision!)).toBeGreaterThan(25);
    for (const bg of [c.bgPrimary, c.bgEditor, c.bgElevated, c.bgSurface, c.bgHover]) {
      for (const fg of [...accents, c.textPrimary, c.textSecondary, c.textMuted]) expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('the graph swatches stay apart and visible', () => {
    for (const p of safe) {
      const set = SAFE_SWATCHES[p.colorVision!][p.mode];
      expect(set).toHaveLength(GRAPH_MUTED_SWATCHES.length);
      expect(closest(set, p.colorVision!)).toBeGreaterThan(25);
      for (const color of set) expect(contrastRatio(color, p.colors.bgEditor)).toBeGreaterThanOrEqual(3);
    }
  });

  it("swaps Nebulore's own palette only while a safe theme is on", () => {
    expect(shownColor('#5E9EA0')).toBe('#5E9EA0');
    setColorVision('red-green', 'dark');
    expect(shownColor('#5e9ea0')).toBe('#7DE7FF');
    expect(shownColor('#123456')).toBe('#123456');
  });

  it('knows which themes a session host may not replace', () => {
    expect(isColorSafeTheme({ presetId: 'colorblind-red-green-dark', customColors: {} })).toBe(true);
    expect(isColorSafeTheme({ presetId: 'osmium-slate', customColors: {} })).toBe(false);
    expect(isColorSafeTheme(undefined)).toBe(false);
  });

  it('cards and arrows take safe colors too, a different one for each name', () => {
    expect(safeCardColor('rose')).toBeNull();
    setColorVision('red-green', 'light');
    const names = ['teal', 'blue', 'amber', 'sage', 'rose', 'plum'];
    expect(new Set(names.map(safeCardColor)).size).toBe(6);
    expect(names.every((n) => SAFE_SWATCHES['red-green'].light.includes(safeCardColor(n)!))).toBe(true);
    expect(safeCardColor('default')).toBeNull();
  });
});
