/**
 * Image layout in notes. Options live in the embed's alias, Obsidian-style:
 *   ![[Attachments/map.webp|right 320]]   floated right, 320 px wide, text wraps beside it
 *   ![[map.webp|left]]  ![[map.webp|center 60%]]  ![[map.webp|full]]  ![[map.webp|inline 120]]
 * A plain number (Obsidian's `|300`) is a width. Unknown words are ignored (kept as alt text).
 */

export type ImageLayout = 'default' | 'full' | 'left' | 'right' | 'center' | 'inline';

export interface ImageOptions {
  layout: ImageLayout;
  /** Width in px (16–2400) … */
  widthPx?: number;
  /** … or in percent of the note width (5–100). */
  widthPct?: number;
  /** Words that weren't options (used as alt text). */
  alt?: string;
}

const LAYOUTS: ImageLayout[] = ['full', 'left', 'right', 'center', 'inline'];

export function parseImageOptions(alias: string | undefined): ImageOptions {
  const out: ImageOptions = { layout: 'default' };
  if (!alias) return out;
  const rest: string[] = [];
  for (const raw of alias.split(/[\s|,]+/).filter(Boolean)) {
    const tok = raw.toLowerCase();
    if ((LAYOUTS as string[]).includes(tok)) out.layout = tok as ImageLayout;
    else if (/^\d{1,4}(px)?$/.test(tok)) out.widthPx = Math.min(2400, Math.max(16, parseInt(tok, 10)));
    else if (/^\d{1,3}%$/.test(tok)) out.widthPct = Math.min(100, Math.max(5, parseInt(tok, 10)));
    else if (/^\d{1,4}x\d{1,4}$/.test(tok)) out.widthPx = Math.min(2400, Math.max(16, parseInt(tok, 10)));
    else rest.push(raw);
  }
  if (rest.length) out.alt = rest.join(' ').slice(0, 200);
  return out;
}

/** The alias text for options (empty string = no alias). Alt text goes first, like Obsidian. */
export function formatImageOptions(o: ImageOptions): string {
  const parts: string[] = [];
  if (o.alt) parts.push(o.alt.replace(/[|\]\n]/g, ' ').trim());
  if (o.layout !== 'default') parts.push(o.layout);
  if (o.widthPct) parts.push(`${o.widthPct}%`);
  else if (o.widthPx) parts.push(String(o.widthPx));
  return parts.filter(Boolean).join(' ');
}

/** Rewrite one `![[target|alias]]` embed's options. */
export function rewriteImageEmbed(embed: string, next: ImageOptions): string {
  const m = /^!\[\[([^|\]]+)(?:\|[^\]]*)?\]\]$/.exec(embed);
  if (!m) return embed;
  const alias = formatImageOptions(next);
  return `![[${m[1]}${alias ? `|${alias}` : ''}]]`;
}

/** Named sizes in the right-click menu. */
export const IMAGE_SIZE_PRESETS: Array<{ id: string; label: string; widthPx?: number; widthPct?: number }> = [
  { id: 's', label: 'Small', widthPx: 200 },
  { id: 'm', label: 'Medium', widthPx: 360 },
  { id: 'l', label: 'Large', widthPx: 560 },
  { id: 'half', label: 'Half width', widthPct: 50 },
  { id: 'orig', label: 'Original size' },
];

/** CSS class + inline style (only safe, numeric values) for rendering. */
export function imagePresentation(o: ImageOptions): { className: string; style: string } {
  const cls = `osm-img osm-img-${o.layout}`;
  let width = '';
  if (o.layout === 'full') width = '100%';
  else if (o.widthPct) width = `${o.widthPct}%`;
  else if (o.widthPx) width = `${o.widthPx}px`;
  else if (o.layout === 'left' || o.layout === 'right') width = '320px'; // floats need a width to leave room for text
  else if (o.layout === 'inline') width = '120px';
  return { className: cls, style: width ? `width:${width}` : '' };
}
