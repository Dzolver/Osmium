/** Image attachments: types, naming and the compression policy (pure, unit-tested). */

export const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.avif'] as const;

/** Balanced compression: WebP, longest side up to 2560 px, quality 0.82. */
export const IMAGE_COMPRESSION = { maxDimension: 2560, quality: 0.82, mime: 'image/webp', ext: '.webp' } as const;

/** Largest image accepted into a vault (before compression). */
export const MAX_IMAGE_BYTES = 40 * 1024 * 1024;

export const DEFAULT_ATTACHMENTS_FOLDER = 'Attachments';

export function isImagePath(p: string): boolean {
  const lower = p.toLowerCase();
  return IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/**
 * Identify an image from its first bytes (never trust a file name or MIME type from outside).
 * Returns the canonical extension, or null when the bytes are not a supported image.
 */
export function sniffImageType(bytes: Uint8Array): string | null {
  const b = bytes;
  const at = (i: number, ...vals: number[]) => vals.every((v, k) => b[i + k] === v);
  if (b.length >= 8 && at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return '.png';
  if (b.length >= 3 && at(0, 0xff, 0xd8, 0xff)) return '.jpg';
  if (b.length >= 6 && (at(0, 0x47, 0x49, 0x46, 0x38, 0x37, 0x61) || at(0, 0x47, 0x49, 0x46, 0x38, 0x39, 0x61))) return '.gif';
  if (b.length >= 12 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return '.webp';
  if (b.length >= 2 && at(0, 0x42, 0x4d)) return '.bmp';
  if (b.length >= 12 && at(4, 0x66, 0x74, 0x79, 0x70) && (at(8, 0x61, 0x76, 0x69, 0x66) || at(8, 0x61, 0x76, 0x69, 0x73))) return '.avif';
  // SVG: text starting (after optional BOM/whitespace/XML prolog/comments) with <svg
  const head = new TextDecoder('utf-8', { fatal: false })
    .decode(b.subarray(0, Math.min(b.length, 1024)))
    .replace(/^\uFEFF/, '')
    .trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return '.svg';
  return null;
}

/** Same type family (jpg/jpeg are the same). */
export function sameImageType(a: string, b: string): boolean {
  const norm = (e: string) => (e.toLowerCase() === '.jpeg' ? '.jpg' : e.toLowerCase());
  return norm(a) === norm(b);
}

/** A readable, unique-ish file name for an image added to a note: "<note> 2026-12-18 014512.webp". */
export function attachmentFileName(noteTitle: string, ext: string, date = new Date()): string {
  const safeTitle =
    noteTitle
      .normalize('NFKC')
      .replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60) || 'Image';
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}${pad(
    date.getMinutes()
  )}${pad(date.getSeconds())}`;
  return `${safeTitle} ${stamp}${ext}`;
}

/** Markdown for embedding an image in a note. */
export function imageEmbed(vaultPath: string): string {
  return `![[${vaultPath}]]`;
}

/** Fit (w, h) inside a square of `max` keeping the aspect ratio (never upscales). */
export function fitWithin(w: number, h: number, max: number): { width: number; height: number } {
  if (w <= max && h <= max) return { width: w, height: h };
  const s = max / Math.max(w, h);
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

/** Folder for new attachments, from the vault setting (falls back to "Attachments"). */
export function attachmentsFolder(setting: unknown): string {
  if (typeof setting !== 'string') return DEFAULT_ATTACHMENTS_FOLDER;
  const clean = setting
    .replace(/\\/g, '/')
    .split('/')
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/')
    .slice(0, 120);
  return clean || DEFAULT_ATTACHMENTS_FOLDER;
}
