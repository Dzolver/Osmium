/** Small pictures of whole maps (0.31), for the gallery and the dialog for new maps. */
import { parseMap, worldOf } from '../../shared/map/mapDoc';
import { viewAt, type Year } from '../../shared/map/mapTime';
import type { MapDoc, MapSettings } from '../../shared/map/mapTypes';
import type { World } from '../../shared/map/world';
import { mapFontsReady } from './drawText';
import { Ink } from './ink';
import { drawNames } from './labels';
import { SharedPaint } from './paint';
import { stamps } from './stampStore';
import { worldTime } from './worldTime';

/** Stamps and letters, before anything is drawn. */
export const mapArtReady = (): Promise<unknown> =>
  Promise.all([stamps.start(), document.fonts.load('20px "IM Fell English"'), document.fonts.load('italic 20px "IM Fell English"')]);

/** Draws a whole map, or the part `area` (left, top, width, height), into a canvas of the given width. */
export function drawWholeMap(canvas: HTMLCanvasElement, world: World, doc: MapDoc, width: number, look: Partial<MapSettings> = {}, area: readonly number[] = [0, 0, doc.w, doc.h]): void {
  const [left, top, wide, high] = area;
  const z = width / wide;
  const w = Math.round(width);
  const h = Math.round(high * z);
  const settings = world.settings;
  world.settings = { ...settings, ...look };
  try {
    const sheet = document.createElement('canvas');
    new SharedPaint(sheet).draw(world, { x: left, y: top, z }, w, h, 1, Ink.lod(z));
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext('2d')!;
    c.drawImage(sheet, 0, 0);
    const ink = new Ink();
    ink.setMap(world);
    c.setTransform(z, 0, 0, z, -left * z, -top * z);
    ink.draw(c, left, top, left + wide, top + high, z, z);
    c.setTransform(1, 0, 0, 1, 0, 0);
    drawNames(c, { doc, view: { x: left, y: top, z }, W: w, H: h, fit: width / doc.w, paper: world.settings.paper, picked: null, spots: false, borders: true, scale: Math.max(0.62, Math.min(1.25, width / 1500)) });
  } finally {
    world.settings = settings;
  }
}

export interface MapPicture {
  url: string;
  w: number;
  h: number;
}
const made = new Map<string, Promise<MapPicture>>();
let last: Promise<unknown> = Promise.resolve();
const KEEP = 60;

/** A picture of a map in the vault. `stamp` changes with the file; pictures are drawn one after the other. */
export function mapPicture(path: string, stamp: string, width: number): Promise<MapPicture> {
  const key = `${path}|${stamp}|${width}`;
  const known = made.get(key);
  if (known) return known;
  const work = last.then(async (): Promise<MapPicture> => {
    // Give the window time for a frame between two maps.
    await new Promise((r) => setTimeout(r, 30));
    await mapArtReady();
    const all = parseMap(await window.osmium.readFile(path));
    const doc = all && viewAt(all, null);
    if (!doc) throw new Error('This file can’t be read as a map.');
    await mapFontsReady(doc);
    const canvas = document.createElement('canvas');
    drawWholeMap(canvas, worldOf(doc), doc, width);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', 0.9));
    if (!blob) throw new Error('The picture could not be made.');
    return { url: URL.createObjectURL(blob), w: canvas.width, h: canvas.height };
  });
  last = work.catch(() => undefined);
  made.set(key, work);
  work.catch(() => made.delete(key));
  if (made.size > KEEP) {
    const [old, p] = made.entries().next().value!;
    made.delete(old);
    void p.then((v) => URL.revokeObjectURL(v.url), () => undefined);
  }
  return work;
}

/** A picture for Claude: a map or a part of it as JPEG, in base64. */
export async function mapSnapshot(path: string, width: number, area?: readonly number[], year: Year = null): Promise<{ base64: string; width: number; height: number }> {
  await mapArtReady();
  const all = parseMap(await window.osmium.readFile(path));
  const doc = all && viewAt(all, year, worldTime.alive);
  if (!doc) throw new Error('This file can’t be read as a map.');
  await mapFontsReady(doc);
  const canvas = document.createElement('canvas');
  drawWholeMap(canvas, worldOf(doc), doc, width, {}, area);
  return { base64: canvas.toDataURL('image/jpeg', 0.86).split(',')[1], width: canvas.width, height: canvas.height };
}
