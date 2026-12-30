/** What lists are filled in from (0.36): the notes, the chronology and the year of the world in view. */
import type { ListEnv } from '../../shared/autolist/run';
import type { ChronologyIndex } from '../../shared/chronology/chronology';
import type { ParsedNote } from '../../shared/types';
import { pictureFinder } from '../components/Canvas/people';
import { mapEnv } from '../map/mapEnv';
import { worldTime } from '../map/worldTime';

let chrono: ChronologyIndex | null = null;
let pictures: { of: unknown; find: (t: string) => string | undefined } | null = null;
const listeners = new Set<() => void>();
let timer = 0;
/** Several things change at once when a note is saved; the lists follow a moment later, and never while someone types. */
const tell = (ms = 180) => {
  clearTimeout(timer);
  timer = window.setTimeout(() => { for (const fn of [...listeners]) fn(); }, ms);
};
let year = worldTime.year;
mapEnv.subscribe(() => tell());
worldTime.subscribe(() => {
  if (worldTime.year === year) return;
  year = worldTime.year;
  // Someone moves the time scale: at once.
  tell(worldTime.playing ? 0 : 40);
});

const pictureOf = (n: ParsedNote): string | undefined => {
  const { entries } = mapEnv.get();
  if (pictures?.of !== entries) pictures = { of: entries, find: pictureFinder(entries) };
  const { find } = pictures;
  for (const [k, v] of Object.entries(n.frontmatter ?? {}))
    if (/^(?:picture|portrait|image|photo|cover)$/i.test(k) && typeof v === 'string') {
      const p = find(v.replace(/^!?\[\[|(?:\|[^\]]*)?\]\]$/g, '').trim());
      if (p) return p;
    }
  const embed = n.links.find((l) => l.isEmbed && find(l.target));
  return embed && find(embed.target);
};

export const listEnv = {
  learn(index: ChronologyIndex): void {
    if (index === chrono) return;
    chrono = index;
    tell();
  },
  get: (self?: string): ListEnv => ({ notes: mapEnv.get().notes, chrono, year: worldTime.year, self, picture: pictureOf }),
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
