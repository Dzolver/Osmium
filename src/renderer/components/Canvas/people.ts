/** What a person on a moodboard shows: name, years and picture, from their note or from the card. */
import { classifyAttachment } from '../../../shared/constants';
import { isPerson, personText, yearsIn } from '../../../shared/canvas/family';
import type { CanvasNode, ParsedNote, VaultEntry } from '../../../shared/types';
import { worldTime } from '../../map/worldTime';
import { linkName } from '../Kanban/kanbanParts';

export interface PersonLook {
  name: string;
  /** Years, and what else is written on the card. */
  about: string;
  picture?: string;
  life?: [number, number];
}

/** Finds pictures by path or name, as notes write them. */
export function pictureFinder(entries: readonly VaultEntry[]): (target: string) => string | undefined {
  const by = new Map<string, string>();
  for (const e of entries) {
    if (e.kind !== 'attachment' || classifyAttachment(e.extension) !== 'image') continue;
    const name = e.path.slice(e.path.lastIndexOf('/') + 1).toLowerCase();
    if (!by.has(name)) by.set(name, e.path);
    by.set(e.path.toLowerCase(), e.path);
  }
  return (t) => by.get(t.toLowerCase()) ?? by.get(t.slice(t.lastIndexOf('/') + 1).toLowerCase());
}

export function personLook(n: CanvasNode, notes: Record<string, ParsedNote>, find: (target: string) => string | undefined): PersonLook {
  const note = n.type === 'file' && n.file ? notes[n.file] : undefined;
  if (n.type === 'file') {
    const life = n.file ? worldTime.life(n.file) : undefined;
    const years = !life ? '' : `${Number.isFinite(life[0]) ? life[0] : '?'} – ${Number.isFinite(life[1]) ? life[1] : ''}`.trim();
    const embed = note?.links.find((l) => l.isEmbed && find(l.target));
    return { name: note?.title || linkName(n.file ?? ''), about: years, life, picture: n.portrait ?? (embed && find(embed.target)) };
  }
  const { name, about } = personText(n);
  return { name, about, life: yearsIn(about), picture: n.portrait };
}

export const initials = (name: string): string =>
  name.split(/\s+/).filter(Boolean).map((w) => [...w][0]).filter((c) => /\p{L}|\p{N}/u.test(c)).slice(0, 2).join('').toUpperCase();

/** Years in which someone on this board is born or dies. */
export function yearsOfPeople(nodes: readonly CanvasNode[], notes: Record<string, ParsedNote>): number[] {
  const out = new Set<number>();
  for (const n of nodes) if (isPerson(n)) for (const y of personLook(n, notes, () => undefined).life ?? []) if (Number.isFinite(y)) out.add(y);
  return [...out].sort((a, b) => a - b);
}
