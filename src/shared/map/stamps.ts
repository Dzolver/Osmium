/** The stamps that exist, in packs (0.30). The starter set ships with Nebulore; the others are downloads. */
import catalog from './stampCatalog.json';
import { rng } from './mapMath';
import type { MapStamp } from './mapTypes';

/** x, y, width, height in the pack's picture, and where the drawing starts from its foot. */
export type StampSprite = [number, number, number, number, number, number];
export interface StampPack {
  id: string;
  name: string;
  file: string;
  /** The release that brought it, when it isn't the first one. */
  release?: string;
  bytes: number;
  sha256: string;
  width: number;
  height: number;
  stamps: Record<string, StampSprite[]>;
}

export const STAMP_SIZE: number = catalog.size;
export const STAMP_PACKS = catalog.packs as unknown as readonly StampPack[];
export const STARTER_PACK = STAMP_PACKS[0];
/** Where pack files are: attached to the release that brought them. A pack that changes later gets a new file name. */
const FIRST_RELEASE = 'v0.30.0';
export const packAddress = (p: StampPack): string => `https://github.com/Dzolver/Osmium/releases/download/${p.release ?? FIRST_RELEASE}/${p.file}`;

const owner = new Map<string, StampPack>();
for (const p of STAMP_PACKS) for (const n of Object.keys(p.stamps)) owner.set(n, p);
export const packOf = (stamp: string): StampPack | undefined => owner.get(stamp);
export const findPack = (id: unknown): StampPack | undefined => STAMP_PACKS.find((p) => p.id === id);

/** What stands in for a stamp whose pack isn't here. */
const INSTEAD: Record<string, string> = {
  'mountains-terrain': 'Mountain', 'woods-wildlife': 'Oak', 'villages-towns': 'Town house', 'ruins-wrecks': 'Standing stones', 'harbor-trade': 'Barn',
  'desert-cities': 'Cottage', 'marble-columns': 'Church', 'frozen-north': 'Long house', 'eastern-courts': 'Inn', 'marsh-strange-woods': 'Dead tree', 'beasts-legends': 'Standing stones',
  'dark-lands': 'Stone tower', 'high-magic': 'Round tower', 'fortresses-war': 'Keep', 'steam-industry': 'Barn', 'modern-age': 'Town house', 'ancient-wonders': 'Standing stones',
  'southern-lands': 'Cottage', 'islands-high-seas': 'Sailing ship', 'farms-travellers': 'Barn', 'signs-symbols': 'Signpost',
};
const NEAR: Record<string, string> = { 'Jungle tree': 'Poplar', Acacia: 'Oak', Fir: 'Pine', 'Pine wood': 'Pine', 'Tall grass': 'Reeds', Willow: 'Oak', 'Merchant ship': 'Sailing ship', Longship: 'Sailing ship', 'Small castle': 'Keep', 'Harbor crane': 'Pier', Baobab: 'Oak', 'Banana trees': 'Poplar', 'Fruit trees': 'Oak', 'World tree': 'Oak', 'Blighted tree': 'Dead tree', 'Wheat field': 'Field', 'Rice terraces': 'Field', 'Fishing village': 'Pier', 'Fire island': 'Mountain', Galleon: 'Sailing ship', 'War camp': 'Tent', 'Hide tent': 'Tent' };
export const standIn = (stamp: string): string => NEAR[stamp] ?? INSTEAD[owner.get(stamp)?.id ?? ''] ?? 'Standing stones';

/** Someone's own picture as a stamp (0.36): its path in the vault. */
export const OWN_STAMP = 'file:';
export const isOwnStamp = (n: string): boolean => n.startsWith(OWN_STAMP);
/** Pictures in folders with this name are offered as stamps. */
export const OWN_STAMP_FOLDER = 'Stamps';

export const AFLOAT = /ship$|ship\b(?!yard)|steamer|galleon|boat|serpent|kraken|whale|wreck|sea stacks|^island$|whirlpool|reef|atoll|iceberg|spout|shark|turtle|dolphin|buoy|raft|canoe|merfolk|fire island/i;

export type Settlement = 'village' | 'town' | 'city';
type Style = 'plain' | 'desert' | 'north';
const HOMES: Record<Style, string[]> = {
  plain: ['Cottage', 'Cottage', 'Timber house', 'Town house', 'Long house', 'Corner house'],
  desert: ['Mud house', 'Mud house', 'Roof terrace'],
  north: ['Snowed-in hut', 'Long house', 'Snowed-in hut'],
};
const MAIN: Record<Style, string[]> = { plain: ['Keep', 'Small castle'], desert: ['Stepped temple'], north: ['Great hall'] };
const HOLY: Record<Style, string[]> = { plain: ['Church', 'Chapel', 'Monastery'], desert: ['Domed hall'], north: ['Shrine'] };

/** A settlement as single stamps around a point, made of the packs that are here. */
export function settlement(
  kind: Settlement, x: number, y: number, z: number, land: string, has: (stamp: string) => boolean, seed: number, id: () => string
): MapStamp[] {
  const random = rng(seed);
  const wish: Style = land === 'desert' ? 'desert' : land === 'snow' ? 'north' : 'plain';
  const style: Style = HOMES[wish].some((n) => n !== 'Long house' && has(n)) ? wish : 'plain';
  const pick = (list: string[]) => {
    const own = list.filter(has);
    const from = own.length ? own : ['Cottage'];
    return from[Math.floor(random() * from.length)];
  };
  const [n, R] = { village: [6, 1.35], town: [13, 2.1], city: [26, 3.5] }[kind];
  const out: MapStamp[] = [];
  const got: number[][] = [];
  const add = (u: number, v: number, name: string, s: number) => {
    got.push([u, v, s > 1.1 ? 1.35 : 1]);
    out.push({ id: id(), n: name, x: x + u * z, y: y + v * z, z: z * s, v: Math.floor(random() * 6) });
  };
  if (kind === 'city') {
    add(0, -0.5, pick(MAIN[style]), 1.6);
    add(R * 0.6, 0.35, pick(HOLY[style]), 1.2);
    add(-R * 0.6, 0.45, style === 'plain' ? pick(['Town hall', 'Clock tower', 'Manor', 'Inn']) : pick(HOMES[style]), 1.2);
  } else if (kind === 'town') {
    add(0, -0.15, pick(HOLY[style]), 1.25);
    add(-R * 0.6, 0.35, style === 'plain' ? pick(['Inn', 'Smithy', 'Bakery', 'Watermill']) : pick(HOMES[style]), 1);
  } else if (random() < 0.7) add(-1.25, -0.3, style === 'desert' ? pick(['Palm']) : pick(['Windmill', 'Granary', 'Chapel', 'Dovecote']), 1.1);
  for (let t = 0; t < 900 && out.length < n; t++) {
    const a = random() * 6.283;
    const q = R * Math.sqrt(0.06 + 0.94 * random());
    const u = q * Math.cos(a);
    const v = q * 0.62 * Math.sin(a);
    if (got.every(([b, c, k]) => ((u - b) / (1.02 * k)) ** 2 + ((v - c) / (0.56 * k)) ** 2 > 1)) add(u, v, pick(HOMES[style]), 0.86 + random() * 0.18);
  }
  if (kind !== 'city' && style === 'plain')
    for (let i = 0; i < 2; i++) add((random() < 0.5 ? -1 : 1) * (R + 0.55 + random() * 0.4), 0.2 + random() * 0.5, pick(['Field', 'Pasture', 'Orchard', 'Garden']), 1.05);
  return out;
}

/** Names of the stamps a list uses whose pack isn't here, by pack. */
export function missingPacks(stamps: readonly { n: string }[], here: ReadonlySet<string>): StampPack[] {
  const out = new Set<StampPack>();
  for (const s of stamps) {
    const p = owner.get(s.n);
    if (p && !here.has(p.id)) out.add(p);
  }
  return [...out];
}
