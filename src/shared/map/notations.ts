/** Map notations (0.31): compasses and scales. Drawn by the app itself, so the kilometres always fit the map. */

import type { MapStamp } from './mapTypes';

export const NOTATIONS = ['Compass rose', 'Wind rose', 'North arrow', 'Scale across', 'Scale down'] as const;
export type Notation = (typeof NOTATIONS)[number];
export const isNotation = (stamp: string): stamp is Notation => (NOTATIONS as readonly string[]).includes(stamp);

/** Length of a scale compared to the height of a stamp of the same size. */
const LONG = 6;

/**
 * A scale about as long as asked, with a round number of kilometres: 1, 2 or 5 and zeros.
 * `z` is the size of the stamp in map pixels, `km` the kilometres per map pixel.
 */
export function scaleOf(z: number, km: number): { km: number; length: number; parts: number } {
  const want = Math.max(1e-9, z * LONG * km);
  const ten = 10 ** Math.floor(Math.log10(want));
  const n = want / ten;
  const m = n >= 5 ? 5 : n >= 2 ? 2 : 1;
  const long = m * ten;
  return { km: long, length: long / km, parts: m === 1 ? 4 : m === 2 ? 4 : 5 };
}

/** "250 km", "0.5 km" as "500 m". */
export function kmText(km: number): string {
  if (km < 1) return `${Number((km * 1000).toPrecision(3))} m`;
  return `${Number(km.toPrecision(4)).toLocaleString('en-US')} km`;
}

/** How far a notation reaches from its foot: left and right, up, down. In map pixels. */
export function notationReach(stamp: Notation, z: number, km: number): [number, number, number] {
  if (stamp === 'Scale across') return [scaleOf(z, km).length / 2 + z, z * 1.2, z * 0.4];
  if (stamp === 'Scale down') return [z * 4.2, scaleOf(z, km).length + z, z * 0.6];
  return [z * 0.85, z * 1.5, z * 0.4];
}

/** A compass and both scales in the corners of a new map. */
export function cornerNotations(w: number, h: number, id: () => string): MapStamp[] {
  const at = (n: Notation, x: number, y: number, z: number): MapStamp => ({ id: id(), n, x: Math.round(x), y: Math.round(y), z: Math.round(z), v: 0, big: true });
  return [at('Compass rose', w * 0.93, h * 0.95, h * 0.15), at('Scale across', w * 0.15, h * 0.97, h * 0.06), at('Scale down', w * 0.035, h * 0.87, h * 0.06)];
}
