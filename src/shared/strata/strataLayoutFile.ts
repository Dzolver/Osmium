/**
 * The saved Strata layout (`.osmium/strata-layout.json`) and its wire form. Read from disk and from
 * the Sync host, so everything is validated: vault-relative note paths only, finite coordinates in a
 * sane range, and a hard cap on size.
 */
import { cleanSyncPath, isReservedSyncPath } from '../sync/syncPaths';

export interface StrataLayoutFile {
  version: 1;
  /** layoutSignature() of the notes and links it was computed for. */
  signature: string;
  positions: Record<string, [number, number]>;
}

export const STRATA_LAYOUT_MAX_NOTES = 500_000;
export const STRATA_COORD_LIMIT = 1_000_000;
/** Entries per `strata-layout` sync message (keeps each well under the message cap). */
export const STRATA_LAYOUT_PART_SIZE = 20_000;
export const STRATA_LAYOUT_MAX_PARTS = Math.ceil(STRATA_LAYOUT_MAX_NOTES / STRATA_LAYOUT_PART_SIZE);

/** Keep only valid entries. Returns null if the input isn't a layout at all. */
export function sanitizeStrataPositions(
  raw: unknown,
  limit = STRATA_LAYOUT_MAX_NOTES
): Record<string, [number, number]> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: Record<string, [number, number]> = Object.create(null);
  let count = 0;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= limit) break;
    if (!Array.isArray(value) || value.length !== 2) continue;
    const [x, y] = value;
    if (typeof x !== 'number' || typeof y !== 'number') continue;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (Math.abs(x) > STRATA_COORD_LIMIT || Math.abs(y) > STRATA_COORD_LIMIT) continue;
    const path = cleanSyncPath(key);
    if (!path || path !== key || isReservedSyncPath(path) || !path.toLowerCase().endsWith('.md'))
      continue;
    out[path] = [x, y];
    count++;
  }
  return out;
}

export function sanitizeStrataLayout(raw: unknown): StrataLayoutFile | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.version !== 1 || typeof r.signature !== 'string' || r.signature.length > 200) return null;
  const positions = sanitizeStrataPositions(r.positions);
  if (!positions) return null;
  return { version: 1, signature: r.signature, positions };
}

/** Split a layout into parts for the wire. */
export function splitStrataLayout(
  layout: StrataLayoutFile,
  partSize = STRATA_LAYOUT_PART_SIZE
): Array<Record<string, [number, number]>> {
  const entries = Object.entries(layout.positions);
  const parts: Array<Record<string, [number, number]>> = [];
  for (let i = 0; i < entries.length; i += partSize)
    parts.push(Object.fromEntries(entries.slice(i, i + partSize)));
  return parts.length ? parts : [{}];
}

/** Collects `strata-layout` parts on the guest; starts over when a new signature arrives. */
export class StrataLayoutAssembler {
  private signature = '';
  private parts = 0;
  private got = new Map<number, Record<string, [number, number]>>();

  /** Returns the whole layout once every part has arrived, else null. */
  add(msg: {
    signature: unknown;
    part: unknown;
    parts: unknown;
    positions: unknown;
  }): StrataLayoutFile | null {
    const { signature, part, parts } = msg;
    if (typeof signature !== 'string' || signature.length > 200) return null;
    if (
      !Number.isInteger(parts) ||
      (parts as number) < 1 ||
      (parts as number) > STRATA_LAYOUT_MAX_PARTS
    )
      return null;
    if (!Number.isInteger(part) || (part as number) < 0 || (part as number) >= (parts as number))
      return null;
    if (signature !== this.signature || parts !== this.parts) {
      this.signature = signature;
      this.parts = parts as number;
      this.got.clear();
    }
    const positions = sanitizeStrataPositions(msg.positions, STRATA_LAYOUT_PART_SIZE);
    if (!positions) return null;
    this.got.set(part as number, positions);
    if (this.got.size < this.parts) return null;
    const all: Record<string, [number, number]> = Object.create(null);
    for (let i = 0; i < this.parts; i++) Object.assign(all, this.got.get(i));
    this.got.clear();
    return { version: 1, signature: this.signature, positions: all };
  }
}
