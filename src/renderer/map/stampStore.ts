/** The stamp pictures that are here: the starter set and the packs someone downloaded (0.30). */
import { packOf, STAMP_PACKS, STAMP_SIZE, STARTER_PACK, standIn, type StampPack } from '../../shared/map/stamps';
import type { MapPackState } from '../../shared/types';
import { isNotation } from '../../shared/map/notations';
import { drawNotation } from './drawNotation';
import starterUrl from './assets/starter.webp';

type Picture = CanvasImageSource & { width: number; height: number };

class StampStore {
  /** Each pack's picture and smaller copies of it, so that far-away stamps stay clean. */
  private packs = new Map<string, Picture[]>();
  private listeners = new Set<() => void>();
  private starting: Promise<void> | null = null;
  states: MapPackState[] = STAMP_PACKS.map((p) => ({ id: p.id, installed: p === STARTER_PACK, busy: false }));

  start(): Promise<void> {
    return (this.starting ??= (async () => {
      const img = new Image();
      img.src = starterUrl;
      await img.decode();
      this.add(STARTER_PACK, img);
      window.osmium.onMapPacks((s) => void this.take(s));
      await this.take(await window.osmium.getMapPacks());
    })().catch((err) => {
      this.starting = null;
      throw err;
    }));
  }
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private async take(states: MapPackState[]): Promise<void> {
    this.states = states;
    for (const s of states) {
      if (s.installed && !this.packs.has(s.id)) {
        const bytes = await window.osmium.readMapPack(s.id).catch(() => null);
        const pack = STAMP_PACKS.find((p) => p.id === s.id);
        if (!bytes || !pack) continue;
        const img = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/webp' })).catch(() => null);
        if (img && img.width === pack.width && img.height === pack.height) this.add(pack, img);
      } else if (!s.installed && s.id !== STARTER_PACK.id) this.packs.delete(s.id);
    }
    for (const fn of [...this.listeners]) fn();
  }

  private add(pack: StampPack, img: Picture): void {
    const mips = [img];
    for (let i = 1; i < 5; i++) {
      const p = mips[i - 1];
      const c = document.createElement('canvas');
      c.width = Math.ceil(p.width / 2);
      c.height = Math.ceil(p.height / 2);
      const x = c.getContext('2d')!;
      x.imageSmoothingQuality = 'high';
      x.drawImage(p, 0, 0, c.width, c.height);
      mips.push(c);
    }
    this.packs.set(pack.id, mips);
  }

  get here(): ReadonlySet<string> {
    return new Set(this.packs.keys());
  }
  has(name: string): boolean {
    const p = packOf(name);
    return p !== undefined && this.packs.has(p.id);
  }

  /** Draws a stamp with its foot at x, y. `scale`: device pixels per unit of the context; `km`: kilometres per unit. */
  draw(ctx: CanvasRenderingContext2D, name: string, v: number, x: number, y: number, z: number, scale: number, km = 0): void {
    if (isNotation(name)) return drawNotation(ctx, name, x, y, z, km);
    const own = this.has(name);
    const use = own ? name : standIn(name);
    const pack = packOf(use);
    const mips = pack && this.packs.get(pack.id);
    if (!pack || !mips) return;
    const sprites = pack.stamps[use];
    const r = sprites[v % sprites.length];
    const k = z / STAMP_SIZE;
    const m = Math.max(0, Math.min(4, Math.floor(Math.log2(1 / (k * scale)) + 0.35)));
    const q = 1 / 2 ** m;
    const was = ctx.globalAlpha;
    // Something else stands in for a stamp whose pack isn't here: shown pale.
    if (!own) ctx.globalAlpha = was * 0.5;
    ctx.drawImage(mips[m], r[0] * q, r[1] * q, r[2] * q, r[3] * q, x + r[4] * k, y + r[5] * k, r[2] * k, r[3] * k);
    ctx.globalAlpha = was;
  }

  /** A picture of one stamp for a button. */
  thumb(canvas: HTMLCanvasElement, name: string): void {
    const pack = packOf(name);
    const mips = pack && this.packs.get(pack.id);
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (isNotation(name)) {
      const { width: w, height: h } = canvas;
      // The scales are shown short, so that their numbers can be read.
      if (name === 'Scale across') drawNotation(ctx, name, w * 0.47, h * 0.68, w * 0.4, 1 / (w * 0.4));
      else if (name === 'Scale down') drawNotation(ctx, name, w * 0.3, h * 0.88, w * 0.4, 1 / (w * 0.4));
      else drawNotation(ctx, name, w / 2, h * (name === 'North arrow' ? 0.94 : 0.86), w * (name === 'North arrow' ? 0.8 : 0.66), 1);
      return;
    }
    if (!pack || !mips) return;
    const [x, y, w, h] = pack.stamps[name][0];
    const k = Math.min((canvas.width * 0.88) / w, (canvas.height * 0.88) / h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(mips[0], x, y, w, h, (canvas.width - w * k) / 2, (canvas.height - h * k) / 2, w * k, h * k);
  }
}

export const stamps = new StampStore();
