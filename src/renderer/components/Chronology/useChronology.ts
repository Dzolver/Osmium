import { useMemo } from 'react';
import {
  buildChronology,
  createChronologyCache,
  type ChronologyIndex,
  type ChronoSourceNote,
} from '../../../shared/chronology/chronology';
import type { ParsedNote, VaultChronologySettings } from '../../../shared/types';

/** One source object per note, kept while the note is unchanged (so the chronology can reuse it). */
const sourceOf = new WeakMap<ParsedNote, ChronoSourceNote>();

export function chronoSources(notes: Record<string, ParsedNote>): ChronoSourceNote[] {
  return Object.values(notes).map((n) => {
    let src = sourceOf.get(n);
    if (!src) {
      src = { path: n.path, title: n.title, tags: n.tags, frontmatter: n.frontmatter, body: n.contentWithoutFrontmatter };
      sourceOf.set(n, src);
    }
    return src;
  });
}

const cache = createChronologyCache();

/** The vault's chronology, rebuilt when notes or the calendar change. */
export function useChronology(
  notes: Record<string, ParsedNote> | undefined,
  chronology: VaultChronologySettings | undefined
): ChronologyIndex {
  return useMemo(
    () => buildChronology(chronoSources(notes ?? {}), chronology?.calendar, cache),
    [notes, chronology?.calendar?.monthsPerYear, chronology?.calendar?.daysPerMonth]
  );
}
