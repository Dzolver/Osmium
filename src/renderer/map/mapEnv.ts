/** The notes and files of the vault, for maps shown outside their own tab (0.31). */
import type { ParsedNote, VaultEntry } from '../../shared/types';

let now: { notes: Record<string, ParsedNote>; entries: readonly VaultEntry[] } = { notes: {}, entries: [] };
const listeners = new Set<() => void>();
export const mapEnv = {
  get: () => now,
  set(notes: Record<string, ParsedNote>, entries: readonly VaultEntry[]): void {
    if (now.notes === notes && now.entries === entries) return;
    now = { notes, entries };
    for (const fn of [...listeners]) fn();
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
