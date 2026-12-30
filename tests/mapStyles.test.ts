import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseMap, serializeMap } from '../src/shared/map/mapDoc';
import { MAP_LANDS, MAP_STYLES, STAMP_TINTS, BORDER_COLORS, type MapStamp } from '../src/shared/map/mapTypes';
import { AFLOAT, isOwnStamp, packAddress, STAMP_PACKS, standIn, STARTER_PACK } from '../src/shared/map/stamps';
import { newMap } from '../src/shared/map/newMap';
import { dyeStyle, dyeTint } from '../src/renderer/map/stampDye';
import { STYLES, textColors } from '../src/renderer/map/styles';

const again = (d: Parameters<typeof serializeMap>[0]) => parseMap(serializeMap(d))!;
const lum = (h: string) => [1, 3, 5].reduce((a, i, k) => a + (parseInt(h.slice(i, i + 2), 16) / 255) * [0.3, 0.59, 0.11][k], 0);

describe('map styles (0.36)', () => {
  it('has a complete look for every style', () => {
    for (const s of MAP_STYLES) {
      const l = STYLES[s.id];
      expect(l.lands.length, s.id).toBe(MAP_LANDS.length);
      expect(l.borders.length).toBe(BORDER_COLORS.length);
      // Styles that say "no paper to choose" bring their own ground, and the others don't.
      expect(Boolean(l.paper)).toBe(!s.paper);
      for (const c of [...l.lands.flat(), ...l.base, l.shallow, l.deep, l.foam]) for (const v of c) expect(v >= 0 && v <= 1).toBe(true);
    }
  });
  it('keeps names readable on their halo', () => {
    for (const s of MAP_STYLES) {
      const l = STYLES[s.id];
      if (!l.paper) continue;
      const [r, g, b] = l.paper.halo.split(',').map(Number);
      const back = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
      for (const c of [l.name, l.red]) expect(Math.abs(back - lum(c)), `${s.id} ${c}`).toBeGreaterThan(0.3);
    }
    // Dark letters become light on a dark ground; chosen light ones and everything on paper stay.
    expect(textColors(STYLES.dark, '#33221a', '#f3e6c8')).toEqual([STYLES.dark.name, 'rgba(18,14,13,.85)']);
    expect(textColors(STYLES.dark, '#ffffff', undefined)).toEqual(['#ffffff', undefined]);
    expect(textColors(STYLES.painted, '#33221a', '#f3e6c8')).toEqual(['#33221a', '#f3e6c8']);
  });
  it('saves the style, and nothing for the first one', () => {
    const d = newMap('town', { size: '4k', start: 'land', seed: 3 });
    expect(again({ ...d, settings: { ...d.settings, style: 'dark' } }).settings.style).toBe('dark');
    expect('style' in again({ ...d, settings: { ...d.settings, style: 'ink' } }).settings).toBe(false);
    expect(parseMap(serializeMap(d).replace('"settings":{', '"settings":{"style":"nonsense",'))!.settings.style).toBeUndefined();
  });
  it('saves how stamps are turned, dyed and mirrored, with years or without', () => {
    const d = newMap('town', { size: '4k', start: 'land', seed: 3 });
    const base = { x: 100, y: 100, z: 40, v: 2 };
    const stamps: MapStamp[] = [
      { id: 'a0000001', n: 'Keep', ...base }, { id: 'a0000002', n: 'Keep', ...base, f: true, c: 3, a: -45 }, { id: 'a0000003', n: 'Oak', ...base, c: 1, s: 100, e: 200 },
      { id: 'a0000004', n: 'file:Art/Stamps/A long name for a picture that goes on and on and on, well past sixty letters.png', ...base, big: true },
    ];
    expect(again({ ...d, stamps }).stamps).toEqual(stamps);
    const odd = serializeMap({ ...d, stamps: [stamps[1]] }).replace('"c":3', '"c":99').replace('-45', '725');
    expect(parseMap(odd)!.stamps[0]).toEqual({ id: 'a0000002', n: 'Keep', ...base, f: true, a: 5 });
  });
  it('dyes washes and leaves the pen', () => {
    const px = () => new Uint8ClampedArray([48, 32, 26, 255, 204, 172, 112, 150, 0, 0, 0, 0]);
    const tinted = px();
    dyeTint(tinted, '#4a78a8');
    expect([...tinted.slice(0, 3)]).toEqual([48, 32, 26]);
    expect(tinted[6]).toBeGreaterThan(tinted[4]);
    const dark = px();
    dyeStyle(dark, STYLES.engraving.stamps!);
    expect(Math.max(dark[4], dark[5], dark[6]) - Math.min(dark[4], dark[5], dark[6])).toBeLessThan(3);
    expect(dark[7]).toBeGreaterThan(150);
    expect([...dark.slice(8)]).toEqual([0, 0, 0, 0]);
    expect(new Set(STAMP_TINTS.map((t) => t.id)).size).toBe(STAMP_TINTS.length);
  });
});

describe('stamp packs', () => {
  it('names every file as it is, with a preview and one place to come from', () => {
    const root = path.resolve(__dirname, '..');
    const names = STAMP_PACKS.flatMap((p) => Object.keys(p.stamps));
    expect(new Set(names).size).toBe(names.length);
    expect(names.length).toBeGreaterThan(340);
    for (const p of STAMP_PACKS) {
      if (p === STARTER_PACK) continue;
      const data = fs.readFileSync(path.join(root, 'stamp-packs', p.file));
      expect(crypto.createHash('sha256').update(data).digest('hex'), p.id).toBe(p.sha256);
      expect(fs.existsSync(path.join(root, `src/renderer/map/assets/preview-${p.id}.webp`)), p.id).toBe(true);
      expect(packAddress(p)).toMatch(/^https:\/\/github\.com\/Dzolver\/Osmium\/releases\/download\/v0\.(?:30|36)\.0\/osmium-stamps-[a-z-]+\.webp$/);
      for (const [n, list] of Object.entries(p.stamps)) {
        expect(STARTER_PACK.stamps[standIn(n)], n).toBeDefined();
        for (const [x, y, w, h] of list) expect(x >= 0 && y >= 0 && x + w <= p.width && y + h <= p.height, n).toBe(true);
      }
    }
  });
  it('knows what floats', () => {
    for (const n of ['Galleon', 'Pirate ship', 'Atoll', 'Raft', 'Container ship', 'Sea serpent']) expect(AFLOAT.test(n), n).toBe(true);
    for (const n of ['Container port', 'Fishing village', 'Harbor crane', 'Oak', 'Highway bridge', 'Drawbridge gate']) expect(AFLOAT.test(n), n).toBe(false);
    expect(isOwnStamp('file:Stamps/x.png')).toBe(true);
  });
});
