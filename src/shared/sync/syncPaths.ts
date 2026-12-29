/**
 * Path rules for Sync Sessions (SSS).
 *
 * Every path that crosses the wire, in either direction, goes through these checks before it is
 * read, written, renamed or deleted. They are deliberately stricter than the vault's own
 * path guard: the vault guard only stops paths escaping the vault folder, these also keep hidden
 * folders (.osmium, .git, .trash …) and excluded notes out of a shared session.
 */
import { isPathExcluded } from './syncProtocol';

export const SYNC_MAX_PATH_LENGTH = 1024;

/** Normalise separators without resolving anything. Returns null for anything unusable. */
export function cleanSyncPath(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  if (input.length === 0 || input.length > SYNC_MAX_PATH_LENGTH) return null;
  // Control characters (including NUL) never belong in a vault path.
  if (/[\u0000-\u001f\u007f]/.test(input)) return null;
  const slashed = input.replace(/\\/g, '/');
  if (slashed.startsWith('/')) return null; // absolute POSIX or UNC (//server)
  if (/^[a-zA-Z]:/.test(slashed)) return null; // Windows drive letter
  const trimmed = slashed.replace(/\/+$/, '');
  if (!trimmed) return null;
  const segments = trimmed.split('/');
  for (const seg of segments) {
    if (seg === '' || seg === '.' || seg === '..') return null;
    // Windows silently strips trailing dots/spaces, which can alias another name.
    if (/[. ]$/.test(seg)) return null;
  }
  return segments.join('/');
}

/** True for any path inside a hidden folder or naming a hidden file (".osmium", ".git", …). */
export function isReservedSyncPath(cleanPath: string): boolean {
  return cleanPath.split('/').some((seg) => seg.startsWith('.'));
}

/**
 * The single gate for SSS: a path may be shared only when it is well-formed, outside hidden
 * folders and not excluded by the Vault Master's sync preferences. Returns the clean path.
 */
export function shareableSyncPath(
  input: unknown,
  excludePatterns: string[] | undefined
): string | null {
  const clean = cleanSyncPath(input);
  if (!clean) return null;
  if (isReservedSyncPath(clean)) return null;
  if (isPathExcluded(clean, excludePatterns)) return null;
  return clean;
}

/** Same as shareableSyncPath but allows the vault root (""), used for "move to root" targets. */
export function shareableSyncFolder(
  input: unknown,
  excludePatterns: string[] | undefined
): string | null {
  if (input === '' || input === '/') return '';
  return shareableSyncPath(input, excludePatterns);
}

/** True when `child` is `parent` itself or lives inside it. */
export function isSameOrInside(child: string, parent: string): boolean {
  return child === parent || child.startsWith(`${parent}/`);
}

/** Replace the `from` prefix of `p` with `to` (p must be same-or-inside `from`). */
export function replacePathPrefix(p: string, from: string, to: string): string {
  if (p === from) return to;
  return `${to}${p.slice(from.length)}`;
}

/** Files whose contents travel as live text (Yjs) rather than as binary blobs. */
export function isLiveTextPath(p: string): boolean {
  const lower = p.toLowerCase();
  return lower.endsWith('.md') || lower.endsWith('.canvas') || lower.endsWith('.osmap');
}

/** Text files a collaborator may edit live once they exist in the real vault. */
export function isEditableTextPath(p: string): boolean {
  return isLiveTextPath(p) || p.toLowerCase().endsWith('.kanban');
}
