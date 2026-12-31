/** Small pictures of whole maps (0.31), for the gallery and the dialog for new maps. */
import { parseMap, worldOf } from '../../shared/map/mapDoc';
import { viewAt, type Year } from '../../shared/map/mapTime';
import type { MapDoc, MapSettings } from '../../shared/map/mapTypes';
import type { World } from '../../shared/map/world';
import { mapFontsReady } from './drawText';
import { Ink } from './ink';
import { drawNames } from './labels';
import { Paint, SharedPaint } from './paint';
import { ownStamps } from './ownStamps';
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
    drawNames(c, { doc, view: { x: left, y: top, z }, W: w, H: h, fit: width / doc.w, picked: null, spots: false, borders: true, landOf: ink.landOf, scale: Math.max(0.62, Math.min(1.25, width / 1500)) });
  } finally {
    world.settings = settings;
  }
}

/** For printing: up to twice the size of the map, so that small stamps stay readable. */
export const pictureWidth = (doc: Pick<MapDoc, 'w'>): number => Math.min(doc.w * 2, 11520);

/**
 * The whole map as someone would print it (0.39): every stamp at its own size, as when zoomed in,
 * without the tags of notes. Drawn piece by piece. `edge`: for a document, with the edge of the paper and larger names. `onShare` returns false to stop.
 */
export async function drawFinished(world: World, doc: MapDoc, width: number, o: { borders?: boolean; edge?: boolean; onShare?: (done: number) => boolean } = {}): Promise<HTMLCanvasElement> {
  const { borders = true, edge = false, onShare = () => true } = o;
  await ownStamps.load(doc.stamps.map((s) => s.n));
  const z = width / doc.w;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(doc.h * z);
  const c = canvas.getContext('2d');
  if (!c) throw new Error('There is not enough memory for this picture.');
  const SIDE = 1024;
  const ground = document.createElement('canvas');
  const paint = new Paint(ground);
  const sheet = document.createElement('canvas');
  sheet.width = sheet.height = SIDE;
  const x = sheet.getContext('2d')!;
  const ink = new Ink();
  ink.borders = borders;
  ink.setMap(world);
  try {
    paint.all(world);
    const all = Math.ceil(canvas.width / SIDE) * Math.ceil(canvas.height / SIDE);
    let n = 0;
    for (let b = 0; b < canvas.height; b += SIDE)
      for (let a = 0; a < canvas.width; a += SIDE) {
        // `z` of the view is in map pixels, as on a screen that shows the map at this size.
        paint.draw(world, { x: a / z, y: b / z, z }, SIDE, SIDE, 1, 1, edge);
        c.drawImage(ground, a, b);
        x.setTransform(1, 0, 0, 1, 0, 0);
        x.clearRect(0, 0, SIDE, SIDE);
        x.setTransform(z, 0, 0, z, -a, -b);
        ink.draw(x, a / z, b / z, (a + SIDE) / z, (b + SIDE) / z, z, z, true);
        c.drawImage(sheet, a, b);
        if (!onShare(++n / all)) throw new Error('The map was closed.');
        await new Promise((r) => setTimeout(r));
      }
  } finally {
    paint.dispose();
  }
  // On a sheet of paper the names have to be larger than in a picture to zoom into.
  const scale = Math.max(1, width / (edge ? 1760 : 3072));
  drawNames(c, { doc: { ...doc, notes: [] }, view: { x: 0, y: 0, z }, W: canvas.width, H: canvas.height, fit: z, picked: null, spots: false, borders, landOf: ink.landOf, scale });
  return canvas;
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
