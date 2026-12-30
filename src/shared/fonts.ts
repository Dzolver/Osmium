/**
 * Fonts bundled with Nebulore (all SIL Open Font License, shipped inside the app so they work
 * offline). A note can pick one via its `font` property; Settings → General sets the default.
 */
export type FontCategory = 'sans' | 'serif' | 'display' | 'handwriting' | 'mono' | 'accessibility';

export interface FontOption {
  id: string;
  label: string;
  family: string;
  category: FontCategory;
  /** Full CSS font-family stack. */
  stack: string;
}

const SANS = "'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif";
const SERIF = "Georgia, 'Times New Roman', serif";
const MONO = "'Cascadia Code', Consolas, monospace";

function f(id: string, family: string, category: FontCategory, fallback: string, label = family): FontOption {
  return { id, label, family, category, stack: `'${family}', ${fallback}` };
}

export const FONT_CATALOG: FontOption[] = [
  f('inter', 'Inter', 'sans', SANS, 'Inter (Nebulore default)'),
  f('ibm-plex-sans', 'IBM Plex Sans', 'sans', SANS),
  f('nunito', 'Nunito', 'sans', SANS),
  f('lexend', 'Lexend', 'sans', SANS),
  f('literata', 'Literata', 'serif', SERIF),
  f('source-serif-4', 'Source Serif 4', 'serif', SERIF),
  f('merriweather', 'Merriweather', 'serif', SERIF),
  f('lora', 'Lora', 'serif', SERIF),
  f('eb-garamond', 'EB Garamond', 'serif', SERIF),
  f('crimson-pro', 'Crimson Pro', 'serif', SERIF),
  f('cinzel', 'Cinzel', 'display', SERIF),
  f('cormorant-garamond', 'Cormorant Garamond', 'display', SERIF),
  f('playfair-display', 'Playfair Display', 'display', SERIF),
  f('im-fell-english', 'IM Fell English', 'display', SERIF),
  f('uncial-antiqua', 'Uncial Antiqua', 'display', SERIF),
  f('almendra', 'Almendra', 'handwriting', SERIF),
  f('la-belle-aurore', 'La Belle Aurore', 'handwriting', "'Segoe Print', cursive"),
  f('caveat', 'Caveat', 'handwriting', "'Segoe Print', cursive"),
  f('jetbrains-mono', 'JetBrains Mono', 'mono', MONO),
  f('ibm-plex-mono', 'IBM Plex Mono', 'mono', MONO),
  f('fira-code', 'Fira Code', 'mono', MONO),
  f('share-tech-mono', 'Share Tech Mono', 'mono', MONO),
  f('atkinson-hyperlegible', 'Atkinson Hyperlegible', 'accessibility', SANS),
  f('opendyslexic', 'OpenDyslexic', 'accessibility', SANS),
];

export const FONT_CATEGORY_LABELS: Record<FontCategory, string> = {
  sans: 'Sans serif',
  serif: 'Serif (books)',
  display: 'Display & fantasy',
  handwriting: 'Handwriting',
  mono: 'Monospace',
  accessibility: 'Easy reading',
};

export const DEFAULT_EDITOR_FONT_ID = 'inter';

/** Frontmatter property a note uses to choose its font. */
export const NOTE_FONT_PROPERTY = 'font';

/**
 * Resolve a font from an id or family name (case-insensitive). Unknown names are allowed only
 * if they look like a plain font name (so a note can use an installed system font) — never raw
 * CSS, since the value comes from note content that may not be trusted.
 */
export function resolveFont(value: unknown): FontOption | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if (!v) return null;
  const lower = v.toLowerCase();
  const known = FONT_CATALOG.find((o) => o.id === lower || o.family.toLowerCase() === lower);
  if (known) return known;
  if (!/^[A-Za-z0-9][A-Za-z0-9 \-]{0,48}$/.test(v)) return null;
  return { id: `system:${v}`, label: v, family: v, category: 'sans', stack: `'${v}', ${SANS}` };
}
