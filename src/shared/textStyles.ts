/**
 * Text styles and page margins for notes (0.15). Like the paragraph styles in a word processor: each
 * kind of text has its own font, size, weight and slant. Saved in the app settings, not in notes.
 * Values reach the page as CSS variables only after passing through `clean…` below.
 */
import { DEFAULT_EDITOR_FONT_ID, resolveFont } from './fonts';

export type TextStyleId = 'body' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'quote' | 'code';

export interface TextStyle {
  /** Font id or installed font name; empty means "same as Normal text". */
  font?: string;
  /** Size in px at 100% note zoom. */
  size?: number;
  weight?: number;
  italic?: boolean;
  /** Line spacing (Normal text only). */
  spacing?: number;
}
export type TextStyles = Partial<Record<TextStyleId, TextStyle>>;

export const TEXT_STYLES: ReadonlyArray<{ id: TextStyleId; name: string; level?: number; defaults: Required<Omit<TextStyle, 'spacing'>> & { spacing?: number } }> = [
  { id: 'body', name: 'Normal text', level: 0, defaults: { font: DEFAULT_EDITOR_FONT_ID, size: 16, weight: 400, italic: false, spacing: 1.6 } },
  { id: 'h1', name: 'Heading 1', level: 1, defaults: { font: '', size: 27, weight: 700, italic: false } },
  { id: 'h2', name: 'Heading 2', level: 2, defaults: { font: '', size: 22, weight: 600, italic: false } },
  { id: 'h3', name: 'Heading 3', level: 3, defaults: { font: '', size: 19, weight: 600, italic: false } },
  { id: 'h4', name: 'Heading 4', level: 4, defaults: { font: '', size: 17, weight: 600, italic: false } },
  { id: 'h5', name: 'Heading 5', level: 5, defaults: { font: '', size: 16, weight: 600, italic: false } },
  { id: 'h6', name: 'Heading 6', level: 6, defaults: { font: '', size: 15, weight: 600, italic: false } },
  { id: 'quote', name: 'Quote', defaults: { font: '', size: 16, weight: 400, italic: true } },
  { id: 'code', name: 'Code', defaults: { font: 'jetbrains-mono', size: 14, weight: 400, italic: false } },
];

export const TEXT_WEIGHTS: ReadonlyArray<[number, string]> = [[300, 'Light'], [400, 'Regular'], [500, 'Medium'], [600, 'Semibold'], [700, 'Bold']];
export const TEXT_SIZE_MIN = 8;
export const TEXT_SIZE_MAX = 72;

const within = (v: unknown, min: number, max: number, step = 1): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(max, Math.max(min, v)) / step) * step : undefined;

export function cleanTextStyles(raw: unknown): TextStyles {
  const out: TextStyles = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const { id } of TEXT_STYLES) {
    const s = (raw as Record<string, unknown>)[id] as Record<string, unknown> | undefined;
    if (!s || typeof s !== 'object') continue;
    const style: TextStyle = {};
    const font = resolveFont(s.font);
    if (font) style.font = font.id.startsWith('system:') ? font.family : font.id;
    const size = within(s.size, TEXT_SIZE_MIN, TEXT_SIZE_MAX, 0.5);
    if (size !== undefined) style.size = size;
    if (TEXT_WEIGHTS.some(([w]) => w === s.weight)) style.weight = s.weight as number;
    if (typeof s.italic === 'boolean') style.italic = s.italic;
    const spacing = id === 'body' ? within(s.spacing, 1, 3, 0.05) : undefined;
    if (spacing !== undefined) style.spacing = Math.round(spacing * 100) / 100;
    if (Object.keys(style).length) out[id] = style;
  }
  return out;
}

export function textStyle(styles: TextStyles, id: TextStyleId) {
  return { ...TEXT_STYLES.find((s) => s.id === id)!.defaults, ...styles[id] };
}

/** Sizes are relative to Normal text, so note zoom scales everything together. */
export function textStyleVars(styles: TextStyles): Record<string, string> {
  const body = textStyle(styles, 'body');
  const vars: Record<string, string> = {
    '--editor-font': resolveFont(body.font)!.stack,
    '--ts-body-size': `${body.size}px`,
    '--ts-body-weight': String(body.weight),
    '--ts-body-style': body.italic ? 'italic' : 'normal',
    '--ts-body-spacing': String(body.spacing ?? 1.6),
  };
  for (const { id } of TEXT_STYLES) {
    if (id === 'body') continue;
    const s = textStyle(styles, id);
    const font = resolveFont(s.font);
    vars[`--ts-${id}-font`] = font ? font.stack : 'inherit';
    vars[`--ts-${id}-size`] = `${Math.round((s.size / body.size) * 1000) / 1000}em`;
    vars[`--ts-${id}-weight`] = String(s.weight);
    vars[`--ts-${id}-style`] = s.italic ? 'italic' : 'normal';
  }
  return vars;
}

/** Room around the text of a note, in px. `width` is the longest line; 0 means the full pane. */
export interface NoteMargins {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
}
/** Close to Obsidian: 32px around, lines of up to 700px, and room to scroll past the end. */
export const DEFAULT_NOTE_MARGINS: NoteMargins = { left: 32, right: 32, top: 32, bottom: 240, width: 700 };
export const NOTE_MARGIN_LIMITS: Record<keyof NoteMargins, [number, number, number]> = {
  left: [0, 200, 4], right: [0, 200, 4], top: [0, 200, 4], bottom: [0, 800, 20], width: [400, 1400, 20],
};

export function cleanNoteMargins(raw: unknown): NoteMargins {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_NOTE_MARGINS };
  for (const key of Object.keys(out) as Array<keyof NoteMargins>) {
    const [min, max, step] = NOTE_MARGIN_LIMITS[key];
    out[key] = key === 'width' && r.width === 0 ? 0 : within(r[key], min, max, step) ?? out[key];
  }
  return out;
}

export function noteMarginVars(m: NoteMargins): Record<string, string> {
  return {
    '--note-left': `${m.left}px`,
    '--note-right': `${m.right}px`,
    '--note-top': `${m.top}px`,
    '--note-bottom': `${m.bottom}px`,
    '--note-width': m.width > 0 ? `${m.width}px` : '100%',
  };
}
