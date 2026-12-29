import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { CHANGELOG_ENTRIES } from '../src/shared/changelog';
import { extractHighlights } from '../src/shared/releaseCheck';
import { TOUR_STEPS, WORLD_STEPS } from '../src/renderer/tour/tourSteps';
import { newerThan, releasesToShow } from '../src/renderer/whatsnew/releases';

const root = path.resolve(__dirname, '..');
const folders = ['src/renderer/whatsnew/shots', 'src/renderer/tour/shots'].map((d) => path.join(root, d));
const exists = (name: string) => folders.some((d) => fs.existsSync(path.join(d, `${name}.webp`)));

describe('the window that shows what is new (0.34)', () => {
  it('has a picture for every point since 0.34, and short texts', () => {
    for (const e of CHANGELOG_ENTRIES.filter((e) => !newerThan('0.34.0', e.version))) {
      expect(e.highlights.length).toBeLessThanOrEqual(8);
      for (const h of e.highlights) {
        expect(h.shots?.length, h.category).toBeGreaterThan(0);
        for (const s of h.shots!) expect(exists(s), s).toBe(true);
        expect(`${h.category} — ${h.description}`.length, h.category).toBeLessThanOrEqual(280);
      }
    }
  });
  it('shows releases that were skipped, newest first, if they have pictures', () => {
    const r = (version: string, shots?: string[]) => ({ version, title: '', date: '', highlights: [{ category: version, description: '', shots }] });
    const all = [r('0.36.0', ['a']), r('0.35.0', ['a']), r('0.34.0', ['a']), r('0.33.1')];
    const shown = (now: string, seen?: string) => releasesToShow(now, seen, all).map((e) => e.version);
    expect(shown('0.36.0', '0.33.0')).toEqual(['0.36.0', '0.35.0', '0.34.0']);
    expect(shown('0.36.0', '0.35.0')).toEqual(['0.36.0']);
    expect(shown('0.36.0')).toEqual(['0.36.0']);
    expect(shown('0.35.0', '0.34.0')).toEqual(['0.35.0']);
    expect(newerThan('0.10.0', '0.9.9')).toBe(true);
  });
  it('writes release notes that the update message can read', () => {
    const { version, highlights } = CHANGELOG_ENTRIES[0];
    const notes = execFileSync('node', [path.join(root, 'scripts/release-notes.mjs'), version], { encoding: 'utf-8' });
    expect(extractHighlights(notes)).toEqual(highlights.map((h) => `${h.category} — ${h.description}`));
    expect(notes).not.toContain('undefined');
  });
  it('has every picture of the tours', () => {
    for (const s of [...TOUR_STEPS, ...WORLD_STEPS]) for (const u of [s.shot, ...(s.more ?? [])]) expect(fs.existsSync(path.join(folders[1], path.basename(new URL(u).pathname))), u).toBe(true);
  });
});
