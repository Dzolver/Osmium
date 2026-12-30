/**
 * Old paper and a quill for one note or one moodboard (0.37). Pure: names, colors and reading what a file says.
 * A note keeps its look in the properties `paper`, `ink` and `quill`; a board in the field `look`.
 */
import { THEME_PRESETS } from './themes';
import type { ThemePreset } from './types';

export const PAGE_PAPERS = [
  { id: 'old', name: 'Old paper', base: '#ead8b8', age: 1, surface: 'plain' },
  { id: 'parchment', name: 'Parchment', base: '#e3c591', age: 1.5, surface: 'plain' },
  { id: 'linen', name: 'Linen', base: '#e7decb', age: 0.45, surface: 'woven' },
  { id: 'laid', name: 'Laid', base: '#eee3cc', age: 0.6, surface: 'lines' },
  { id: 'kraft', name: 'Kraft', base: '#cfb189', age: 0.5, surface: 'fibers' },
  { id: 'white', name: 'White', base: '#f6f3ec', age: 0.22, surface: 'plain' },
  { id: 'night', name: 'Dark', base: '#231e1a', age: 0.8, surface: 'plain' },
] as const;
export type PagePaper = (typeof PAGE_PAPERS)[number]['id'];

/** `light` on dark paper. */
export const PAGE_INKS = [
  { id: 'black', name: 'Black', dark: '#1f1a16', light: '#f1e8d8' },
  { id: 'brown', name: 'Brown', dark: '#44270f', light: '#e2c08f' },
  { id: 'blue', name: 'Blue', dark: '#17305a', light: '#a9c8ee' },
  { id: 'red', name: 'Red', dark: '#621616', light: '#f2aca0' },
  { id: 'green', name: 'Green', dark: '#193d24', light: '#b2d6a6' },
] as const;
export type PageInk = (typeof PAGE_INKS)[number]['id'];

/** How a quill writes: the even hand of a scribe, or someone's own handwriting. */
export const QUILL_HANDS = [
  { id: 'book', name: 'Book hand', font: 'almendra' },
  { id: 'letter', name: 'Letter hand', font: 'la-belle-aurore' },
] as const;
export type QuillHand = (typeof QUILL_HANDS)[number]['id'];

export interface PageLook {
  paper?: PagePaper;
  ink?: PageInk;
  quill?: QuillHand;
}

const known = <T extends string>(list: readonly { id: T; name: string }[], v: unknown): T | undefined => {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase();
  return list.find((o) => o.id === s || o.name.toLowerCase() === s)?.id;
};

/** Only what this version knows; everything else is left out. */
export function cleanLook(raw: unknown): PageLook {
  if (typeof raw !== 'object' || raw === null) return {};
  const o = raw as Record<string, unknown>;
  const look: PageLook = {};
  const paper = known(PAGE_PAPERS, o.paper);
  const ink = known(PAGE_INKS, o.ink);
  const quill = o.quill === true ? 'book' : known(QUILL_HANDS, o.quill);
  if (paper) look.paper = paper;
  if (ink) look.ink = ink;
  if (quill) look.quill = quill;
  return look;
}

export const LOOK_KEYS = ['paper', 'ink', 'quill'] as const;
/** Whether a property of a note is part of its look, rather than a detail someone wrote (`paper: A4`). */
export const isLookProperty = (key: string, value: unknown) =>
  (LOOK_KEYS as readonly string[]).includes(key) && Object.keys(cleanLook({ [key]: value })).length > 0;

export const paperInfo = (id: PagePaper) => PAGE_PAPERS.find((p) => p.id === id)!;
export const isDarkPaper = (id: PagePaper | undefined) => id === 'night';
export const handFont = (h: QuillHand) => QUILL_HANDS.find((q) => q.id === h)!.font;

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
export const mixHex = (a: string, b: string, t: number): string => {
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => Math.round(v * t + y[i] * (1 - t)).toString(16).padStart(2, '0')).join('')}`;
};

const DEEP = { teal: '#0a4a47', blue: '#1b3f70', amber: '#663b04', sage: '#264a22', rose: '#7d1b2b', plum: '#4d2a72' };
const BRIGHT = { teal: '#7fc4bf', blue: '#9dbfe6', amber: '#e5b26b', sage: '#9ccb9f', rose: '#f09aa2', plum: '#c0b2f3' };

/**
 * The theme's colors as they are on this paper, by the names the styles use. Null without a paper, unless the ink is
 * colored: then only the text changes. With a color-blind safe theme the accents come from its light or dark twin.
 */
export function pageColors(look: PageLook, vision?: ThemePreset['colorVision']): Record<string, string> | null {
  if (!look.paper) return null;
  const p = paperInfo(look.paper);
  const dark = isDarkPaper(look.paper);
  const pick = PAGE_INKS.find((i) => i.id === (look.ink ?? (dark ? 'black' : 'brown')))!;
  const ink = dark ? pick.light : pick.dark;
  const over = dark ? '#ffffff' : '#fffdf6';
  const safe = vision && THEME_PRESETS.find((t) => t.colorVision === vision && t.mode === (dark ? 'dark' : 'light'))?.colors;
  const a = safe
    ? { teal: safe.accentTeal, blue: safe.accentBlue, amber: safe.accentAmber, sage: safe.accentSage, rose: safe.accentRose, plum: safe.accentPlum }
    : dark ? BRIGHT : DEEP;
  const lift = (t: number) => mixHex(over, p.base, t);
  const soft = (t: number) => mixHex(ink, p.base, t);
  return {
    '--bg-primary': mixHex('#000000', p.base, 0.07),
    '--bg-editor': p.base,
    '--bg-elevated': lift(dark ? 0.05 : 0.38),
    '--bg-surface': lift(dark ? 0.07 : 0.24),
    '--bg-hover': soft(0.09),
    '--bg-active': soft(0.16),
    '--text-primary': ink,
    '--text-note': ink,
    '--text-secondary': soft(0.86),
    '--text-muted': soft(0.76),
    '--border-subtle': soft(0.2),
    '--border-strong': soft(0.4),
    '--accent-teal': a.teal,
    '--accent-blue': a.blue,
    '--accent-amber': a.amber,
    '--accent-sage': a.sage,
    '--accent-rose': a.rose,
    '--accent-plum': a.plum,
    '--cursor-color': ink,
    '--fill-1': soft(0.08),
    '--fill-2': soft(0.17),
    '--hairline': soft(0.16),
    '--code-bg': lift(dark ? 0.04 : 0.6),
  };
}
