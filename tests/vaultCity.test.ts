import { describe, expect, it } from 'vitest';
import { buildCity, CITY_HEIGHT, CITY_RADIUS, DEFAULT_CITY, MAX_TOWERS, packCity, unpackCity } from '../src/shared/vaultCity';
import type { ChronologyIndex } from '../src/shared/chronology/chronology';
import type { ParsedNote, VaultEntry } from '../src/shared/types';
import { dayName, latestNotes } from '../src/renderer/start/StartScreen';

const note = (path: string, wordCount = 50) => ({ path, title: path.split('/').pop()!.replace('.md', ''), wordCount }) as unknown as ParsedNote;
const vault = (...list: ParsedNote[]) => Object.fromEntries(list.map((n) => [n.path, n]));
const make = (notes: Record<string, ParsedNote>, chronology: ChronologyIndex | null = null, links: Record<string, unknown[]> = {}) =>
  buildCity({ notes, links, chronology, color: () => undefined });

describe('the vault as a city', () => {
  it('stays inside its circle without buildings on top of each other', () => {
    const notes = vault(...Array.from({ length: 90 }, (_, i) => note(`F${i % 7}/n${i}.md`)));
    const city = make(notes);
    expect(city).toHaveLength(90);
    for (const t of city) expect(Math.hypot(t.x, t.z)).toBeLessThanOrEqual(CITY_RADIUS * 1.5);
    for (let i = 0; i < city.length; i++)
      for (let j = 0; j < i; j++) {
        const [a, b] = [city[i], city[j]];
        expect(Math.abs(a.x - b.x) > a.half + b.half || Math.abs(a.z - b.z) > a.half + b.half, `${a.path} ${b.path}`).toBe(true);
      }
    expect(make(notes)).toEqual(city);
  });

  it('raises dated notes from their start to their end, and leaves eras out', () => {
    const notes = vault(note('Old.md'), note('Open.md'), note('Plain.md'), note('First Age.md'));
    const span = (from: number | null, to: number | null, kind = 'note') => ({ from, to, kind });
    const chronology = {
      notes: new Map([['Old.md', span(0, 250)], ['Open.md', span(500, null)], ['First Age.md', span(0, 1000, 'era')]]),
      timelineStart: 0,
      timelineEnd: 1000,
    } as unknown as ChronologyIndex;
    const city = make(notes, chronology);
    const at = (name: string) => city.find((t) => t.name === name)!;
    expect(at('First Age')).toBeUndefined();
    expect([at('Old').y0, at('Old').y1]).toEqual([0, CITY_HEIGHT / 4]);
    expect([at('Open').y0, at('Open').y1]).toEqual([CITY_HEIGHT / 2, CITY_HEIGHT]);
    expect(at('Plain').y0).toBe(0);
  });

  it('keeps the best linked notes of a very large vault, quickly', () => {
    const notes = vault(...Array.from({ length: 100_000 }, (_, i) => note(`F${i % 400}/n${i}.md`)));
    const t = performance.now();
    const city = make(notes, null, { 'F5/n77605.md': [1, 2, 3] });
    expect(performance.now() - t).toBeLessThan(2500);
    expect(city).toHaveLength(MAX_TOWERS);
    expect(city[0].half).toBeGreaterThan(0);
    expect(city.some((t) => t.path === 'F5/n77605.md')).toBe(true);
  });

  it('keeps only the shape for the next start, and distrusts what it reads back', () => {
    const city = buildCity({ notes: vault(note('People/Secret Name.md')), links: {}, chronology: null, color: () => '#5E9EA0' });
    const text = packCity(city);
    expect(text).not.toMatch(/Secret|People/);
    expect(unpackCity(text)).toHaveLength(1);
    expect(unpackCity(text)[0].color).toBe('#5E9EA0');
    for (const bad of [null, '', '{', '{}', '[1]', '[["a",0,0,0,0]]', '[[1,2,3]]', '[[1e9,0,0,0,0]]']) expect(unpackCity(bad)).toEqual([]);
    expect(unpackCity('[[0,0,0,1,1,"red;x"]]')[0].color).toBeUndefined();
    expect(DEFAULT_CITY).toHaveLength(9);
  });
});

describe('recent notes', () => {
  it('lists the last changed notes, newest first', () => {
    const e = (path: string, modifiedAt: number, kind = 'markdown') => ({ path, modifiedAt, kind }) as unknown as VaultEntry;
    const list = latestNotes([e('a', 5), e('b', 9), e('img', 99, 'attachment'), e('c', 1), e('d', 7), e('f', 8)], 3);
    expect(list.map((x) => x.path)).toEqual(['b', 'f', 'd']);
    expect(latestNotes([], 3)).toEqual([]);
  });
  it('names days the way people do', () => {
    const now = new Date(2026, 11, 25, 9).getTime();
    expect(dayName(new Date(2026, 11, 25, 0, 5).getTime(), now)).toBe('Today');
    expect(dayName(new Date(2026, 11, 24, 23, 55).getTime(), now)).toBe('Yesterday');
    expect(dayName(new Date(2026, 11, 21).getTime(), now)).toMatch(/Mon/);
    expect(dayName(new Date(2024, 1, 3).getTime(), now)).toMatch(/2024/);
  });
});
