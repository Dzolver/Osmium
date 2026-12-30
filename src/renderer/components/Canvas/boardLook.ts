import type { CSSProperties } from 'react';
import { CANVAS_CARD_COLORS } from '../../../shared/constants';
import { safeCardPair } from '../../../shared/colorVision';
import { resolveFont } from '../../../shared/fonts';
import { textStyleOf } from '../../../shared/canvas/canvasDoc';
import type { CanvasNode } from '../../../shared/types';

export const BOARD_COLORS = Object.keys(CANVAS_CARD_COLORS);

/** Other canvas apps save colors as "1" to "6" or as a hex value. */
const NUMBERED: Record<string, string> = { 1: 'rose', 2: 'amber', 3: 'amber', 4: 'sage', 5: 'teal', 6: 'plum' };

/** The saved colors are deep shades that suit a light page; on dark ones lines need brighter ones. */
const BRIGHT: Record<string, string> = { teal: '#5fb8b2', blue: '#7fa8d6', amber: '#e0a458', sage: '#7fbf8e', rose: '#ec7f8b', plum: '#a99bf0' };

function shades(color: string | undefined): { light: string; dark: string } | null {
  if (!color || color === 'default') return null;
  if (/^#[0-9a-f]{6}$/i.test(color)) return { light: color, dark: color };
  const key = NUMBERED[color] ?? color;
  const hex = Object.hasOwn(CANVAS_CARD_COLORS, key) ? CANVAS_CARD_COLORS[key].border : undefined;
  if (!hex) return null;
  // A color-blind safe theme has its own set.
  const safe = safeCardPair(key);
  return safe ? safe : { light: hex, dark: BRIGHT[key] ?? hex };
}

export const paperHex = (color: string | undefined): string | null => shades(color)?.dark ?? null;

/** `page` when the board has a paper of its own. */
export function boardHex(color: string | undefined, page?: 'light' | 'dark'): string | null {
  return shades(color)?.[page ?? (document.documentElement.dataset.mode === 'light' ? 'light' : 'dark')] ?? null;
}

/** `--card` for the styles; reset without a color, so nothing is taken over from around it. */
export function boardTint(color: string | undefined): CSSProperties {
  const s = shades(color);
  // `--paper` is for sticky notes, which are bright paper on light pages too.
  return { '--card': s ? `light-dark(${s.light}, ${s.dark})` : 'initial', '--paper': s ? s.dark : 'initial' } as CSSProperties;
}

export function textCss(node: CanvasNode): CSSProperties {
  const s = textStyleOf(node);
  const font = resolveFont(s.font);
  return {
    fontFamily: font?.stack,
    fontSize: s.size,
    fontWeight: s.bold ? 700 : node.shape === 'plain' ? 600 : 400,
    fontStyle: s.italic ? 'italic' : undefined,
    textDecoration: s.strike ? 'line-through' : undefined,
    textAlign: s.align,
    margin: s.valign === 'top' ? '0 0 auto' : s.valign === 'bottom' ? 'auto 0 0' : 'auto 0',
  };
}

export const newId = () => crypto.randomUUID().slice(0, 13);
