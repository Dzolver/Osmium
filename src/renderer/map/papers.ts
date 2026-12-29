/** What a map can be drawn on (0.31): the colors and the surface of each paper. */
import type { MapPaper } from '../../shared/map/mapTypes';

export interface PaperLook {
  /** Color of the sheet, 0 to 1. */
  base: [number, number, number];
  /** How much it has yellowed and gone dark at the edges; 1 is old paper. */
  age: number;
  /** 0 plain, 1 woven, 2 fine lines, 3 fibers, 4 squares. */
  surface: number;
  /** Behind the letters, so that names can be read. */
  halo: string;
  /** The color a map fades to on the way to the next one. */
  veil: string;
}

export const PAPERS: Record<MapPaper, PaperLook> = {
  old: { base: [0.918, 0.848, 0.722], age: 1, surface: 0, halo: '232,215,180', veil: '#dccaa3' },
  parchment: { base: [0.89, 0.775, 0.57], age: 1.55, surface: 0, halo: '233,208,160', veil: '#d6b987' },
  white: { base: [0.965, 0.955, 0.93], age: 0.22, surface: 0, halo: '246,243,236', veil: '#eeebe2' },
  linen: { base: [0.905, 0.87, 0.79], age: 0.45, surface: 1, halo: '234,225,204', veil: '#ded4bd' },
  laid: { base: [0.935, 0.89, 0.8], age: 0.6, surface: 2, halo: '240,228,204', veil: '#e6dabf' },
  kraft: { base: [0.775, 0.655, 0.5], age: 0.5, surface: 3, halo: '213,187,148', veil: '#bfa27b' },
  chart: { base: [0.8, 0.85, 0.835], age: 0.4, surface: 2, halo: '214,225,220', veil: '#c4d1cc' },
  graph: { base: [0.95, 0.945, 0.915], age: 0.18, surface: 4, halo: '243,241,232', veil: '#e8e5da' },
};
export const paperOf = (id: MapPaper | undefined): PaperLook => PAPERS[id ?? 'old'];
