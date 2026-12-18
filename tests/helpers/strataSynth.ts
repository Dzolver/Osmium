/**
 * Synthetic worlds for Strata tests and stress runs: N notes, E eras (each era = one stack level),
 * milestones scattered through time, and a link graph with local clusters.
 */
import type { ChronoSourceNote } from '../../src/shared/chronology/chronology';
import { seededRandom } from '../../src/shared/strata/strataLayout';

export interface SynthWorld {
  sources: ChronoSourceNote[];
  notePaths: string[];
  links: Array<[string, string]>;
}

export function synthWorld(
  noteCount: number,
  eraCount: number,
  opts: { milestones?: number; seed?: number; nested?: number } = {}
): SynthWorld {
  const rand = seededRandom(opts.seed ?? 7);
  const yearsPerEra = 100;
  const sources: ChronoSourceNote[] = [];
  for (let e = 0; e < eraCount; e++) {
    sources.push({
      path: `Eras/Era ${e}.md`,
      title: `Era ${e}`,
      tags: ['era'],
      frontmatter: { start: e * yearsPerEra, end: e * yearsPerEra + yearsPerEra - 1 },
      body: '',
    });
    for (let s = 0; s < (opts.nested ?? 0); s++) {
      const span = Math.floor(yearsPerEra / (opts.nested ?? 1));
      sources.push({
        path: `Eras/Era ${e}.${s}.md`,
        title: `Era ${e}.${s}`,
        tags: ['era'],
        frontmatter: {
          start: e * yearsPerEra + s * span,
          end: e * yearsPerEra + (s + 1) * span - 1,
          parent: `Era ${e}`,
        },
        body: '',
      });
    }
  }
  const totalYears = eraCount * yearsPerEra;
  const notePaths: string[] = [];
  const perNote = opts.milestones ?? 3;
  for (let i = 0; i < noteCount; i++) {
    const path = `Notes/n${Math.floor(i / 1000)}/Note ${i}.md`;
    notePaths.push(path);
    const start = Math.floor(rand() * totalYears * 0.7);
    const ended = rand() < 0.4;
    const end = ended
      ? Math.min(totalYears - 1, start + 1 + Math.floor(rand() * totalYears * 0.5))
      : null;
    const lines: string[] = [];
    const last = end ?? totalYears - 1;
    for (let m = 0; m < perNote; m++) {
      const at = start + Math.floor(rand() * Math.max(1, last - start));
      lines.push(`@@ ${at} | Milestone ${m}`, `Something happened.`, '');
    }
    sources.push({
      path,
      title: `Note ${i}`,
      tags: [],
      frontmatter: end === null ? { start } : { start, end },
      body: lines.join('\n'),
    });
  }
  // Links: mostly to near indices (clusters), a few long-range.
  const links: Array<[string, string]> = [];
  for (let i = 1; i < noteCount; i++) {
    const near = Math.max(0, i - 1 - Math.floor(rand() * 20));
    links.push([notePaths[i], notePaths[near]]);
    if (rand() < 0.15) links.push([notePaths[i], notePaths[Math.floor(rand() * noteCount)]]);
  }
  return { sources, notePaths, links };
}
