import { useMemo } from 'react';
import {
  buildChronology,
  type ChronologyIndex,
  type ChronoSourceNote,
} from '../../../shared/chronology/chronology';
import type { ParsedNote, VaultChronologySettings } from '../../../shared/types';

export function chronoSources(notes: Record<string, ParsedNote>): ChronoSourceNote[] {
  return Object.values(notes).map((n) => ({
    path: n.path,
    title: n.title,
    tags: n.tags,
    frontmatter: n.frontmatter,
    body: n.contentWithoutFrontmatter,
  }));
}

/** The vault's chronology, rebuilt when notes or the calendar change. */
export function useChronology(
  notes: Record<string, ParsedNote> | undefined,
  chronology: VaultChronologySettings | undefined
): ChronologyIndex {
  return useMemo(
    () => buildChronology(chronoSources(notes ?? {}), chronology?.calendar),
    [notes, chronology?.calendar?.monthsPerYear, chronology?.calendar?.daysPerMonth]
  );
}
