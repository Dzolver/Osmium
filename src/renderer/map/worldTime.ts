/**
 * The year of the world (0.34): one for all maps, Strata and Chronology, so that they show the same
 * moment wherever you look. `null` is "always": maps as they are in the end. Kept for the vault that
 * is open and not saved: Nebulore starts without a year.
 */
import { daysPerYear, type ChronologyIndex } from '../../shared/chronology/chronology';
import type { Year } from '../../shared/map/mapTime';

export interface EraSpan {
  name: string;
  /** Years, both inclusive. */
  from: number;
  to: number;
  depth: number;
}
let year: Year = null;
let shown = false;
let playing = false;
let eras: EraSpan[] = [];
let lives = new Map<string, [number, number]>();
let livesKey = '';
let range: [number, number] | null = null;
let version = 0;
let learned = 0;
const listeners = new Set<() => void>();
const tell = () => {
  version++;
  for (const fn of [...listeners]) fn();
};

export const worldTime = {
  get year(): Year {
    return year;
  },
  /** The time scale is in view. */
  get shown(): boolean {
    return shown || year !== null;
  },
  get playing(): boolean {
    return playing;
  },
  get eras(): readonly EraSpan[] {
    return eras;
  },
  /** First and last year of the chronology. */
  get range(): [number, number] | null {
    return range;
  },
  version: (): number => version,
  /** Changes when the dates of notes do. */
  get lives(): number {
    return learned;
  },
  set(y: Year): void {
    const next = y === null ? null : Math.max(0, Math.round(y));
    if (next === year) return;
    year = next;
    if (year === null) playing = false;
    tell();
  },
  show(on: boolean): void {
    shown = on;
    if (!on) (year = null), (playing = false);
    tell();
  },
  play(on: boolean): void {
    if (playing === on) return;
    playing = on;
    tell();
  },
  /** Whether a note exists in a year, as far as its dates say. */
  alive: (file: string, y: number): boolean => {
    const l = lives.get(file.toLowerCase());
    return !l || (y >= l[0] && y <= l[1]);
  },
  life: (file: string): [number, number] | undefined => lives.get(file.toLowerCase()),
  /** Eras and dates of the vault. `vault` changes with the vault, and with it the year goes. */
  learn(index: ChronologyIndex): void {
    const days = daysPerYear(index.calendar);
    const y = (o: number) => Math.floor(o / days);
    const next = new Map<string, [number, number]>();
    for (const n of index.notes.values()) if (n.from !== null || n.to !== null) next.set(n.path.toLowerCase(), [n.from === null ? -Infinity : y(n.from), n.to === null ? Infinity : y(n.to)]);
    const nextEras = index.eras.filter((e) => Number.isFinite(e.startYear) && Number.isFinite(e.endYear)).map((e) => ({ name: e.name, from: e.startYear, to: e.endYear, depth: e.depth }));
    const nextRange: [number, number] | null = index.timelineStart === null || index.timelineEnd === null ? null : [y(index.timelineStart), y(index.timelineEnd)];
    const key = JSON.stringify([[...next], nextEras, nextRange]);
    if (key === livesKey) return;
    livesKey = key;
    lives = next;
    learned++;
    eras = nextEras;
    range = nextRange;
    tell();
  },
  /** Another vault: no year. */
  forget(): void {
    livesKey = '';
    learned++;
    lives = new Map();
    eras = [];
    range = null;
    year = null;
    shown = playing = false;
    tell();
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
export const eraAt = (y: number): EraSpan | undefined => eras.filter((e) => e.from <= y && e.to >= y).sort((a, b) => b.depth - a.depth)[0];
