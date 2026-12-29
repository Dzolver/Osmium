/** Which notes an export has, and in which order (0.32). Pure. */
import { stripMdExtension } from '../../shared/constants';
import type { VaultEntry } from '../../shared/types';

export interface ExportItem {
  /** Path of the note, or of the folder for a part. */
  path: string;
  title: string;
  level: number;
  part?: boolean;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const parentOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

/** Notes in `scope` (a note, a folder, or '' for the whole vault) as the file list shows them: "Chapter 2" before "Chapter 10". */
export function exportItems(entries: VaultEntry[], scope: string, parts: boolean): ExportItem[] {
  const one = entries.find((e) => e.path === scope && e.kind === 'markdown');
  if (one) return [{ path: one.path, title: stripMdExtension(one.name), level: 1 }];
  const under = new Map<string, VaultEntry[]>();
  for (const e of entries) {
    if (e.kind !== 'markdown' && e.kind !== 'folder') continue;
    const p = parentOf(e.path);
    (under.get(p) ?? under.set(p, []).get(p)!).push(e);
  }
  const walk = (dir: string, level: number): ExportItem[] => {
    const here = (under.get(dir) ?? []).sort((a, b) => collator.compare(a.name, b.name));
    const notes: ExportItem[] = here.filter((e) => e.kind === 'markdown').map((e) => ({ path: e.path, title: stripMdExtension(e.name), level }));
    for (const f of here.filter((e) => e.kind === 'folder')) {
      const inside = walk(f.path, parts ? level + 1 : level);
      if (!inside.length) continue;
      if (parts) notes.push({ path: f.path, title: f.name, level, part: true });
      notes.push(...inside);
    }
    return notes;
  };
  return walk(scope, 1);
}
