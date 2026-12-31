/**
 * What each map style looks like (0.36): colors for the ground shader, for everything drawn with the pen, for
 * names, and how stamps are dyed to match. `ink` is the look maps have had since 0.30.
 */
import type { MapSettings, MapStyle } from '../../shared/map/mapTypes';
import { paperOf, type PaperLook } from './papers';

type Rgb = [number, number, number];
const hex = (s: string): Rgb => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255) as Rgb;

/** How stamps change to fit; missing: as they were drawn. */
export interface StampLook {
  ink: string;
  /** Strength of their colors; 1 is as drawn, 0 gray. */
  sat: number;
  /** Lightness of their colors. */
  light: number;
  /** Colors lean toward this. */
  toward?: string;
  lean?: number;
  /** Takes the yellow of old paper out of them, 0 to 1. */
  bleach?: number;
  /** 0 as washed, 1 solid. */
  solid: number;
  /** A soft shadow beside them. */
  shadow: number;
  /** Up to which brightness a pixel is the pen; 92 when missing. */
  pen?: number;
  /** Colors for leaves and for rock, which the pen-and-wash drawings leave ochre. */
  green?: string;
  rock?: string;
}
export interface StyleLook {
  /** 0 washes of watercolor, 1 painted ground, 2 flat, 3 glowing lines. */
  mode: number;
  /** Instead of the paper someone chose. */
  paper?: PaperLook;
  ink: string;
  /** Second colors of rivers, roads, walls and bridges. */
  river: string;
  road: string;
  street: string;
  wall: string;
  bridge: string;
  /** Names: ordinary, chosen or leading to a map, and paper behind them. */
  name: string;
  red: string;
  haloA: number;
  /** The light side of compasses and signs. */
  pale: string;
  borders: readonly string[];
  stamps?: StampLook;
  /** Ground without paint, and the 15 paints in the order of MAP_LANDS: two shades each. */
  base: [Rgb, Rgb];
  lands: ReadonlyArray<[Rgb, Rgb]>;
  /** Shallow and deep water, foam or the glow of lines. */
  shallow: Rgb;
  deep: Rgb;
  foam: Rgb;
  /** Strength of watercolor, of hatching, of the coast's line. */
  wash: number;
  hatch: number;
  coast: number;
}

const INKS = ['#8f2f24', '#2f5a78', '#4f6b2c', '#a87414', '#5d3a68', '#2c211b'];
/** The washes of the first look; others with `mode: 0` start from them. */
const WASHES: Array<[Rgb, Rgb]> = (
  [
    [0.643, 0.675, 0.455], [0.557, 0.612, 0.424], [0.87, 0.6, 0.38], [0.7, 0.627, 0.541], [0.47, 0.56, 0.47], [0.945, 0.92, 0.865], [0.7, 0.55, 0.385], [0.72, 0.62, 0.43],
    [0.37, 0.45, 0.33], [0.34, 0.48, 0.29], [0.85, 0.7, 0.36], [0.8, 0.735, 0.44], [0.36, 0.335, 0.325], [0.6, 0.46, 0.5], [0.66, 0.7, 0.62],
  ] as Rgb[]
).map((c) => [c, c]);
const pairs = (...list: Array<[string, string]>): Array<[Rgb, Rgb]> => list.map(([a, b]) => [hex(a), hex(b)]);
const one = (c: string): Array<[Rgb, Rgb]> => WASHES.map(() => [hex(c), hex(c)]);

const INK_LOOK: StyleLook = {
  mode: 0, ink: '#30201a', river: '', road: '#eedfbb', street: '#e3d2ac', wall: '#cfc2a6', bridge: '#d5c8ab', name: '#33221a', red: '#a2382b', haloA: 0.82, pale: '#f3e6c8', borders: INKS,
  base: [[0.84, 0.776, 0.573], [0.84, 0.776, 0.573]], lands: WASHES, shallow: [0.478, 0.612, 0.635], deep: [0.478, 0.612, 0.635], foam: [0.19, 0.125, 0.086], wash: 1, hatch: 0, coast: 1,
};

export const STYLES: Record<MapStyle, StyleLook> = {
  ink: INK_LOOK,
  painted: {
    mode: 1,
    paper: { base: [0.93, 0.9, 0.82], age: 0, surface: 0, halo: '250,244,226', veil: '#2f6f86' },
    ink: '#2a1d14', river: '#3f93b0', road: '#d9b784', street: '#cdbb98', wall: '#b9b2a4', bridge: '#a9794a', name: '#2b1a10', red: '#a3241c', haloA: 0.9, pale: '#fff6df',
    borders: ['#b3261c', '#1f5fa6', '#2f7a2e', '#c98a0c', '#7a3a96', '#241c18'],
    stamps: { ink: '#2a1b12', sat: 1.55, light: 1.03, bleach: 0.8, solid: 1, shadow: 0.34, green: '#5f8f35', rock: '#a39a90' },
    base: [hex('#8ba653'), hex('#a5b764')],
    // meadow forest desert rock marsh snow earth hills swamp jungle savanna farmland ash moor tundra
    lands: pairs(
      ['#7fa646', '#9dbb58'], ['#4e7a37', '#66913f'], ['#dcb671', '#edcf93'], ['#8d8274', '#aca08e'], ['#6f8f5a', '#87a06a'], ['#e6eef4', '#ffffff'], ['#96714a', '#b08a5e'], ['#90994e', '#aeb064'],
      ['#4c5f3c', '#63744a'], ['#2f6b2c', '#478a37'], ['#c2a94e', '#d9c26c'], ['#bfa548', '#93a64b'], ['#4d4742', '#6a625c'], ['#8a6f7c', '#a78a8f'], ['#9aa58a', '#b7bfa6']
    ),
    shallow: hex('#4fb3c0'), deep: hex('#17506f'), foam: hex('#eaf7f4'), wash: 1, hatch: 0, coast: 0.55,
  },
  storybook: {
    mode: 2,
    paper: { base: [0.99, 0.96, 0.87], age: 0, surface: 0, halo: '255,250,232', veil: '#7ed0dc' },
    ink: '#3b2a4a', river: '#58bfe0', road: '#ffe3a3', street: '#f6dba6', wall: '#e8dccb', bridge: '#d99a5b', name: '#3b2a4a', red: '#d2344e', haloA: 0.95, pale: '#fffaf0',
    borders: ['#e0394f', '#2c78d8', '#2f9a4a', '#ea9a10', '#8f49c9', '#3b2a4a'],
    stamps: { ink: '#3b2a4a', sat: 1.8, light: 1.1, bleach: 0.8, solid: 1, shadow: 0.16, green: '#5cc25a', rock: '#b9a6cf' },
    base: [hex('#a9d66b'), hex('#b8df7c')],
    lands: pairs(
      ['#a4d860', '#b4e272'], ['#66bd5c', '#78c968'], ['#ffd67e', '#ffdf98'], ['#b9b0c4', '#c8c0d2'], ['#86c9a0', '#96d3ac'], ['#f4faff', '#ffffff'], ['#d9a06c', '#e3b080'], ['#c3d76a', '#cfe07e'],
      ['#6d9a78', '#7ba886'], ['#36a35c', '#48b06a'], ['#f3cf5b', '#f8d972'], ['#f0d35e', '#cfdc64'], ['#7d7488', '#8d8498'], ['#c795c8', '#d2a4d2'], ['#bcd9cf', '#cae3da']
    ),
    shallow: hex('#8fe3e6'), deep: hex('#4cb9dc'), foam: hex('#ffffff'), wash: 1, hatch: 0, coast: 1.7,
  },
  dark: {
    mode: 1,
    paper: { base: [0.2, 0.18, 0.17], age: 0, surface: 0, halo: '18,14,13', veil: '#1b1716' },
    ink: '#0d0a09', river: '#2c3f48', road: '#7a6a55', street: '#6d6153', wall: '#5b544c', bridge: '#54432f', name: '#dccfb6', red: '#e0594a', haloA: 0.86, pale: '#3a312a',
    borders: ['#c2392d', '#5b87ab', '#7d9150', '#c79a3f', '#9a6fae', '#b8ab98'],
    stamps: { ink: '#0f0b0a', sat: 0.5, light: 0.74, bleach: 0.5, toward: '#8a7a68', lean: 0.22, solid: 1, shadow: 0.55, green: '#4f5a42', rock: '#77706a' },
    base: [hex('#5b5547'), hex('#6a6252')],
    lands: pairs(
      ['#5d5e45', '#6b6a4f'], ['#3f4735', '#4e543f'], ['#81694c', '#917959'], ['#544d48', '#6d645c'], ['#475044', '#586052'], ['#a5a5a4', '#c2c1bb'], ['#5e4b3b', '#6f5946'], ['#625b47', '#726a53'],
      ['#353c33', '#454b3f'], ['#324027', '#435234'], ['#716443', '#817350'], ['#6d6141', '#5c593e'], ['#2b2727', '#403b38'], ['#5a4850', '#6c585e'], ['#69695d', '#7a796b']
    ),
    shallow: hex('#2f3d43'), deep: hex('#0e1418'), foam: hex('#8c958f'), wash: 1, hatch: 0, coast: 1.1,
  },
  arcane: {
    mode: 3,
    paper: { base: [0.045, 0.07, 0.15], age: 0, surface: 0, halo: '9,14,32', veil: '#0b1226' },
    ink: '#8fe6ff', river: '#2b7fb8', road: '#13223f', street: '#13223f', wall: '#1a2c50', bridge: '#17294a', name: '#e4f7ff', red: '#ffcf6b', haloA: 0.8, pale: '#101c3a',
    borders: ['#ff6f7d', '#6fb4ff', '#7fe39a', '#ffc861', '#c58bff', '#d6e2f5'],
    stamps: { ink: '#a8f0ff', sat: 0.9, light: 0.5, toward: '#24508c', lean: 0.72, solid: 1, shadow: 0, pen: 150, green: '#2f9a8c' },
    base: [hex('#12203f'), hex('#152648')],
    lands: pairs(
      ['#15324a', '#183a52'], ['#12383f', '#15454a'], ['#3a3350', '#443b5a'], ['#2a2c5a', '#333670'], ['#173a4e', '#1a4458'], ['#4a5f8e', '#5a72a4'], ['#2f2a4a', '#383256'], ['#1e2e58', '#243766'],
      ['#143038', '#173840'], ['#0f3f3c', '#124c47'], ['#33304f', '#3c385a'], ['#24365a', '#2b3f66'], ['#221c36', '#2a2242'], ['#3a2a58', '#453268'], ['#26436a', '#2d4d78']
    ),
    shallow: hex('#0f2a52'), deep: hex('#070c1c'), foam: hex('#4fd3ff'), wash: 1, hatch: 0, coast: 1,
  },
  ancient: {
    ...INK_LOOK, ink: '#5a3a20', river: '#a98a5e', road: '#e2cd9e', street: '#d8c190', wall: '#cbb286', bridge: '#c4aa7c', name: '#4c2e17', red: '#8a3518', pale: '#ecdcb6',
    borders: ['#7c3f1e', '#6b4a2a', '#5c4a22', '#8a5e24', '#5e3b2a', '#40281a'],
    stamps: { ink: '#5a3a20', sat: 0.12, light: 0.98, toward: '#c09a62', lean: 0.75, solid: 0, shadow: 0 },
    base: [hex('#cdb27c'), hex('#cdb27c')],
    lands: (['#bfa067', '#a98a55', '#d2ae74', '#a8885a', '#b0935f', '#efe0bd', '#ab8450', '#b8965c', '#8f7244', '#8e7140', '#cba765', '#c6a565', '#7c6240', '#9c7a52', '#c4ab7c'] as const).map((c) => [hex(c), hex(c)]),
    shallow: hex('#b4935f'), deep: hex('#b4935f'), foam: hex('#5a3a20'), wash: 0.9, hatch: 0,
  },
  engraving: {
    ...INK_LOOK, ink: '#1d1a17', river: '#ded8ca', road: '#f4efe2', street: '#ece6d6', wall: '#ece6d8', bridge: '#ece6d8', name: '#1a1714', red: '#1a1714', pale: '#fbf8ef',
    borders: ['#2a2521', '#3b3530', '#1f1b18', '#4a433c', '#2f2a26', '#15120f'],
    stamps: { ink: '#1d1a17', sat: 0, light: 1.32, solid: 0.9, shadow: 0, pen: 100 },
    base: [hex('#ffffff'), hex('#ffffff')], lands: one('#ffffff'), shallow: hex('#ffffff'), deep: hex('#ffffff'), foam: hex('#1d1a17'), wash: 0, hatch: 1, coast: 1.25,
  },
  atlas: {
    mode: 2,
    paper: { base: [0.98, 0.975, 0.955], age: 0, surface: 0, halo: '255,255,250', veil: '#cfe5ef' },
    ink: '#4b5a63', river: '#7dbbdc', road: '#ffffff', street: '#ffffff', wall: '#d9d5cc', bridge: '#e6e2d8', name: '#26323a', red: '#c0392b', haloA: 0.92, pale: '#ffffff',
    borders: ['#c0392b', '#2471a3', '#3c8a45', '#d08a12', '#7d4aa0', '#3a444b'],
    stamps: { ink: '#4b5a63', sat: 0.85, light: 1.06, bleach: 0.8, solid: 0.8, shadow: 0, green: '#86ad72', rock: '#b5aca0' },
    base: [hex('#dfe8c6'), hex('#dfe8c6')],
    lands: pairs(
      ['#d3e3b4', '#d3e3b4'], ['#b4d2a0', '#b4d2a0'], ['#f3e3ba', '#f3e3ba'], ['#d8ccb8', '#d8ccb8'], ['#c8dfcf', '#c8dfcf'], ['#ffffff', '#ffffff'], ['#e6d4b8', '#e6d4b8'], ['#e6e2b8', '#e6e2b8'],
      ['#b3cdb8', '#b3cdb8'], ['#9cc58c', '#9cc58c'], ['#ece2a8', '#ece2a8'], ['#e9e6ac', '#e9e6ac'], ['#c6c0ba', '#c6c0ba'], ['#ddcedb', '#ddcedb'], ['#dde6de', '#dde6de']
    ),
    shallow: hex('#cde8f3'), deep: hex('#9fcbe2'), foam: hex('#ffffff'), wash: 1, hatch: 0, coast: 0.75,
  },
};

/** The ink of a border: its own color, or the one of this style. */
export const borderInk = (look: Pick<StyleLook, 'borders'>, b: { c: number; col?: string }): string => b.col ?? look.borders[b.c] ?? look.borders[0];
export const styleOf = (s: Pick<MapSettings, 'style'>): StyleLook => STYLES[s.style ?? 'ink'] ?? INK_LOOK;
/** The ground a map is drawn on, whether the style brings its own or someone chose a paper. */
export const groundOf = (s: Pick<MapSettings, 'style' | 'paper'>): PaperLook => styleOf(s).paper ?? paperOf(s.paper);
/** Free text keeps its own color, except dark letters on a dark ground, which nobody could read. */
export function textColors(look: StyleLook, color: string, halo: string | undefined): [string, string | undefined] {
  const ground = look.paper;
  if (!ground || ground.base[1] > 0.4 || !/^#[0-9a-f]{6}$/i.test(color)) return [color, halo];
  const [r, g, b] = hex(color);
  return 0.3 * r + 0.59 * g + 0.11 * b > 0.42 ? [color, halo] : [r > 0.35 && r > 1.6 * g ? look.red : look.name, halo && `rgba(${ground.halo},.85)`];
}
