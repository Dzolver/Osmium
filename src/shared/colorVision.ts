/**
 * Color-blind safe stand-ins for Nebulore's own palette (0.14).
 *
 * Graph groups, node colors and swatches are saved in the vault as hex values, so changing the
 * theme alone wouldn't change them. While a color-blind safe theme is on, colors from Nebulore's
 * built-in palette are *shown* as a safe color; the saved value never changes, and a color someone
 * picked themselves is left alone.
 */
import { GRAPH_MUTED_SWATCHES } from './constants';
import type { ThemePreset } from './types';

type Vision = NonNullable<ThemePreset['colorVision']>;

/** In the order of GRAPH_MUTED_SWATCHES. Checked in tests/colorVision.test.ts. */
export const SAFE_SWATCHES: Record<Vision, Record<'dark' | 'light', readonly string[]>> = {
  'red-green': {
    dark: ['#7DE7FF', '#3471FB', '#EA8500', '#FFFF0A', '#B05026', '#9858A6', '#FFFFC2', '#4AAC8E'],
    light: ['#0F8DEE', '#000986', '#976536', '#B38800', '#5A0000', '#B27FB2', '#030027', '#065457'],
  },
  'blue-yellow': {
    dark: ['#72E6FF', '#7F66CD', '#EA8300', '#C6F550', '#E62C00', '#9B5A83', '#FFC3D5', '#038F50'],
    light: ['#2A8DEB', '#420B76', '#AD7118', '#8B9706', '#8F0000', '#E53B9A', '#43000E', '#005325'],
  },
};

let active: ReadonlyMap<string, string> | null = null;
let kind: Vision | null = null;

/** Called whenever the theme is applied. */
export function setColorVision(vision: ThemePreset['colorVision'] | null, mode: 'dark' | 'light'): void {
  kind = vision ?? null;
  active = vision
    ? new Map(GRAPH_MUTED_SWATCHES.map((hex, i) => [hex.toLowerCase(), SAFE_SWATCHES[vision][mode][i]]))
    : null;
}

/** Card and arrow colors are saved by name; each has its counterpart among the graph's swatches. */
const CARD_SWATCH: Record<string, number> = { teal: 0, blue: 1, amber: 2, sage: 3, rose: 4, plum: 5 };

/** The safe color for a card color, or null while no color-blind safe theme is on. */
export function safeCardColor(name: string): string | null {
  const i = CARD_SWATCH[name];
  return (i !== undefined && active?.get(GRAPH_MUTED_SWATCHES[i].toLowerCase())) || null;
}

/** The same for a light and for a dark page, whatever the theme is: a sheet of paper can be either. */
export function safeCardPair(name: string): { light: string; dark: string } | null {
  const i = CARD_SWATCH[name];
  return i === undefined || !kind ? null : { light: SAFE_SWATCHES[kind].light[i], dark: SAFE_SWATCHES[kind].dark[i] };
}
export const activeVision = (): Vision | undefined => kind ?? undefined;

/** The color to draw for a saved color. */
export function shownColor(hex: string): string {
  return active?.get(hex.toLowerCase()) ?? hex;
}
