import { CHANGELOG_ENTRIES, type ReleaseNoteEntry } from '../../shared/changelog';

const order = (v: string) => v.split('.').map(Number);
export const newerThan = (a: string, b: string): boolean => {
  const [x, y] = [order(a), order(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};
/** The release that runs now, and before it those that were skipped and have pictures. */
export function releasesToShow(current: string, seen: string | undefined, all: readonly ReleaseNoteEntry[] = CHANGELOG_ENTRIES): ReleaseNoteEntry[] {
  const now = all.find((e) => e.version === current) ?? all[0];
  const skipped = seen ? all.filter((e) => e !== now && newerThan(e.version, seen) && newerThan(now.version, e.version) && e.highlights.some((h) => h.shots)) : [];
  return [now, ...skipped];
}
