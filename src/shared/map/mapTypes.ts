/** What a map file (`.osmap`) holds (0.30). Positions are map pixels; the largest map is 7680 wide. */

import type { Pt } from './mapMath';

export type RoadKind = 'highway' | 'road' | 'street' | 'track' | 'trail' | 'sea' | 'wall';
export const ROAD_KINDS: readonly RoadKind[] = ['highway', 'road', 'track', 'trail', 'street', 'sea', 'wall'];
/** In the order of the paint channels; channel 7 says whether a cell has been painted. */
export const MAP_LANDS = ['meadow', 'forest', 'desert', 'rock', 'marsh', 'snow', 'earth', 'hills', 'swamp', 'jungle', 'savanna', 'farmland', 'ash', 'moor', 'tundra'] as const;
export type MapLand = (typeof MAP_LANDS)[number];

/** When something is on the map (0.34); see mapTime.ts. All missing: always. */
export interface Timed {
  /** The year it begins. */
  s?: number;
  /** The first year without it. */
  e?: number;
  /** What is different from a year on, in order. `null` takes a field away. */
  ch?: Array<{ y: number; [field: string]: unknown }>;
}
interface Item extends Timed {
  id: string;
  /** When this item last changed; the newer copy wins when two people edit at once. */
  mod?: number;
}
export interface MapStamp extends Item {
  n: string;
  x: number;
  y: number;
  /** Height on the map. */
  z: number;
  /** Which of its drawings. */
  v: number;
  /** Stays visible when the whole map is in view. */
  big?: boolean;
  /** Mirrored (0.36). */
  f?: boolean;
  /** One of STAMP_TINTS (0.36). */
  c?: number;
  /** Turned, in degrees (0.36). */
  a?: number;
}
export interface MapRoad extends Item {
  k: RoadKind;
  p: number[][];
  /** A wall without its own towers. */
  bare?: boolean;
}
/** A river. It stays as it is until the ground it runs through changes. */
export interface MapRiver extends Item {
  /** auto: found by the water itself. spring: runs downhill from a spring someone set. drawn: by hand. */
  k: 'auto' | 'spring' | 'drawn';
  /** x, y and half the width, from the source down. */
  p: number[][];
}
export interface MapPlace extends Item {
  name: string;
  /** Where the name is written. */
  x: number;
  y: number;
  /** The place itself; the name's position when missing. */
  at?: [number, number];
  /** Size of the name: 1 small, 2 medium, 3 large. */
  r: number;
  /** Vault path of the map behind this place. */
  map?: string;
}
export interface MapBorder extends Item {
  name: string;
  p: number[][];
  /** One of BORDER_COLORS. */
  c: number;
  /** The line runs along the coast too (0.39); otherwise it ends at the water. */
  coast?: boolean;
  /** Other pieces and holes (0.40): what lies in an odd number of the outlines is inside. */
  more?: number[][][];
  /** Any color, #rrggbb; `c` still gives the rhythm of the strokes. */
  col?: string;
  /** Only the line, without the wash inside. */
  plain?: boolean;
  /** Where its name was put. */
  at?: Pt;
}
export interface MapInk extends Item {
  /** Width of the pen. */
  w: number;
  p: number[][];
}
export interface MapPin extends Item {
  /** Vault path of the note. */
  file: string;
  x: number;
  y: number;
  /** The place it was put on, if any. */
  place?: string;
}
/** Free text (0.33). It scales with the map. */
export interface MapText extends Item {
  t: string;
  /** Its middle. */
  x: number;
  y: number;
  /** Height of the letters on the map. */
  z: number;
  /** Turned, in degrees. */
  a?: number;
  /** Arched: how many degrees of a circle it covers; below 0 the other way. */
  b?: number;
  /** Space between letters, in hundredths of the height. */
  g?: number;
  /** Font id or name. */
  f: string;
  /** #rrggbb */
  c: string;
  /** 0.05 to 1; solid when missing. */
  o?: number;
  /** Color of the outline. */
  h?: string;
  /** Bold, italic. */
  w?: boolean;
  i?: boolean;
}
/** 60 × 60 cells of ground, packed: land, paint and height. All missing: empty sea. */
export interface MapTile {
  l?: string;
  p?: string;
  e?: string;
  mod?: number;
  /** The same ground from later years on, in order (0.34). */
  t?: TileVersion[];
}
export interface TileVersion {
  y: number;
  l?: string;
  p?: string;
  e?: string;
}

export interface MapLists {
  stamps: MapStamp[];
  roads: MapRoad[];
  rivers: MapRiver[];
  places: MapPlace[];
  borders: MapBorder[];
  ink: MapInk[];
  notes: MapPin[];
  texts: MapText[];
}
export type MapListName = keyof MapLists;
export const MAP_LISTS: readonly MapListName[] = ['stamps', 'roads', 'rivers', 'places', 'borders', 'ink', 'notes', 'texts'];

export interface MapSettings {
  /** Size of roads and drawings: 1 for a world, 2 for a town. */
  sym: number;
  /** Kilometres per map pixel. */
  km: number;
  /** Trees and mountains grow in the paint. */
  grow: boolean;
  /** Rivers form by themselves on new land. */
  water: boolean;
  /** Even coasts, for towns. */
  smooth: boolean;
  /** The whole look; ink and wash when missing (0.36). */
  style?: MapStyle;
  /** What the map is drawn on; old paper when missing. Some styles have a ground of their own. */
  paper?: MapPaper;
  /** 0 to 100: extra shadow along the coasts; none when missing. */
  coast?: number;
  /** Vault path of the note that describes this map. */
  about?: string;
  /** Shown in the gallery. */
  gallery?: boolean;
  mod?: number;
}

/** Looks for a whole map (0.36). `paper`: it is drawn on the paper someone chose. */
export const MAP_STYLES = [
  { id: 'ink', name: 'Ink and wash', about: 'Watercolor and a drying pen', paper: true },
  { id: 'painted', name: 'Painted world', about: 'Lush ground, deep blue seas, full color', paper: false },
  { id: 'storybook', name: 'Storybook', about: 'Bright, flat colors and bold outlines', paper: false },
  { id: 'dark', name: 'Dark realm', about: 'Ash, bone and blood', paper: false },
  { id: 'arcane', name: 'Arcane', about: 'Glowing lines on midnight blue', paper: false },
  { id: 'ancient', name: 'Ancient', about: 'One brown ink, faded by time', paper: true },
  { id: 'engraving', name: 'Engraving', about: 'Black lines and hatching, no color', paper: true },
  { id: 'atlas', name: 'Atlas', about: 'Clean colors by height, as in a modern atlas', paper: false },
] as const;
export type MapStyle = (typeof MAP_STYLES)[number]['id'];

export const MAP_PAPERS = [
  { id: 'old', name: 'Old paper' },
  { id: 'parchment', name: 'Parchment' },
  { id: 'white', name: 'White paper' },
  { id: 'linen', name: 'Linen' },
  { id: 'laid', name: 'Laid paper' },
  { id: 'kraft', name: 'Kraft' },
  { id: 'chart', name: 'Sea chart' },
  { id: 'graph', name: 'Graph paper' },
] as const;
export type MapPaper = (typeof MAP_PAPERS)[number]['id'];

export interface MapDoc extends MapLists {
  /** Stays the same when the file is renamed. */
  id: string;
  w: number;
  h: number;
  seed: number;
  settings: MapSettings;
  ground: Record<string, MapTile>;
  /** Ids of deleted items and when, so a copy that arrives late doesn't bring them back. */
  gone: Record<string, number>;
}

/** Stamps can be dyed (0.36): the hue of their color, and how strong and light it is. */
export const STAMP_TINTS = [
  { id: 1, name: 'Red', hex: '#b0503a' },
  { id: 2, name: 'Gold', hex: '#cf9a3c' },
  { id: 3, name: 'Green', hex: '#6f9450' },
  { id: 4, name: 'Teal', hex: '#4b9490' },
  { id: 5, name: 'Blue', hex: '#4a78a8' },
  { id: 6, name: 'Purple', hex: '#85629c' },
  { id: 7, name: 'Pink', hex: '#d58a9c' },
  { id: 8, name: 'White', hex: '#ece8de' },
  { id: 9, name: 'Black', hex: '#4a4644' },
] as const;

/** Muted inks that differ in brightness as well as in hue; every border also has its own dash. */
export const BORDER_COLORS = [
  { name: 'Red', ink: '#8f2f24' },
  { name: 'Blue', ink: '#2f5a78' },
  { name: 'Green', ink: '#4f6b2c' },
  { name: 'Gold', ink: '#a87414' },
  { name: 'Purple', ink: '#5d3a68' },
  { name: 'Black', ink: '#2c211b' },
] as const;

/** More colors for borders (0.40), besides any other one. They stay the same in every style. */
export const MORE_BORDER_COLORS = [
  { name: 'Crimson', ink: '#b3203a' },
  { name: 'Orange', ink: '#c8651b' },
  { name: 'Sand', ink: '#c09a4e' },
  { name: 'Olive', ink: '#7b7a2e' },
  { name: 'Moss', ink: '#2f5d3a' },
  { name: 'Teal', ink: '#1f7a78' },
  { name: 'Sky', ink: '#4d8fb8' },
  { name: 'Navy', ink: '#20386b' },
  { name: 'Violet', ink: '#7a4fa3' },
  { name: 'Rose', ink: '#b85c86' },
  { name: 'Slate', ink: '#5b6670' },
  { name: 'White', ink: '#f4ecd8' },
] as const;
/** Which strokes a free color gets, so that two of them differ in more than color. */
export const strokesOf = (col: string): number => [...col].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7) % BORDER_COLORS.length;

export const MAP_SIZES = {
  '8k': { w: 7680, h: 4320 },
  '4k': { w: 3840, h: 2160 },
} as const;
export type MapSize = keyof typeof MAP_SIZES;

export const isMapPath = (p: string): boolean => p.toLowerCase().endsWith('.osmap');
