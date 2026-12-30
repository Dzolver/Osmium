/** Pictures of the vault as stamps (0.36). They come into maps when they are loaded; until then nothing is drawn. */
import { classifyAttachment } from '../../shared/constants';
import { OWN_STAMP, OWN_STAMP_FOLDER } from '../../shared/map/stamps';
import type { VaultEntry } from '../../shared/types';
import { mapEnv } from './mapEnv';
import { shade } from './stampStore';
import type { StyleLook } from './styles';

const MAX_SIDE = 1024;
const inFolder = new RegExp(`(^|/)${OWN_STAMP_FOLDER}/`, 'i');
export const isStampPicture = (e: VaultEntry): boolean => e.kind === 'attachment' && inFolder.test(e.path) && classifyAttachment(e.extension) === 'image';

class OwnStamps {
  private pictures = new Map<string, HTMLCanvasElement | null>();
  private loading = new Map<string, Promise<void>>();
  private listeners = new Set<() => void>();

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  /** Files came, went or changed: pictures that aren't the ones in the vault any more are read again. */
  private seen = new Map<string, string>();
  private stateOf(name: string): string {
    const path = this.find(name.slice(OWN_STAMP.length));
    return `${path}|${mapEnv.get().entries.find((e) => e.path === path)?.modifiedAt ?? ''}`;
  }
  refresh(): void {
    let old = false;
    for (const name of [...this.loading.keys()]) {
      if (this.seen.get(name) === this.stateOf(name)) continue;
      this.pictures.delete(name);
      this.loading.delete(name);
      old = true;
    }
    if (old) for (const fn of [...this.listeners]) fn();
  }
  /** The file, also when it was moved to another folder. */
  private find(path: string): string {
    const all = mapEnv.get().entries;
    if (all.some((e) => e.path === path)) return path;
    const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
    return all.find((e) => e.name.toLowerCase() === name)?.path ?? path;
  }
  load(names: Iterable<string>): Promise<unknown> {
    return Promise.all([...new Set(names)].filter((n) => n.startsWith(OWN_STAMP)).map((n) => this.get(n)));
  }
  private get(name: string): Promise<void> {
    const known = this.loading.get(name);
    if (known) return known;
    this.seen.set(name, this.stateOf(name));
    const work = (async () => {
      let out: HTMLCanvasElement | null = null;
      try {
        const file = this.find(name.slice(OWN_STAMP.length));
        const res = await fetch(window.osmium.getAssetUrl(file));
        if (!res.ok) throw new Error('missing');
        const raw = await res.blob();
        // Read as data first: a picture straight from its address would keep the map from being saved as one.
        const url = URL.createObjectURL(/\.svg$/i.test(file) ? new Blob([raw], { type: 'image/svg+xml' }) : raw);
        try {
          const img = new Image();
          img.src = url;
          await img.decode();
          const w = img.naturalWidth || 300;
          const h = img.naturalHeight || 300;
          // Not larger than needed, and drawn once, so that maps with many of them stay quick.
          const k = Math.min(1, MAX_SIDE / Math.max(w, h));
          out = document.createElement('canvas');
          out.width = Math.max(1, Math.round(w * k));
          out.height = Math.max(1, Math.round(h * k));
          const x = out.getContext('2d')!;
          x.imageSmoothingQuality = 'high';
          x.drawImage(img, 0, 0, out.width, out.height);
        } finally {
          URL.revokeObjectURL(url);
        }
      } catch {
        // Not here (yet): the place is marked.
      }
      this.pictures.set(name, out);
      for (const fn of [...this.listeners]) fn();
    })();
    this.loading.set(name, work);
    return work;
  }

  draw(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, z: number, look: StyleLook, how: { f?: boolean; a?: number }): void {
    const p = this.pictures.get(name);
    if (p === undefined) return void this.get(name);
    ctx.save();
    ctx.translate(x, y);
    if (!p) {
      ctx.strokeStyle = look.ink;
      ctx.lineWidth = z * 0.03;
      ctx.setLineDash([z * 0.1, z * 0.08]);
      ctx.strokeRect(-z * 0.4, -z * 0.8, z * 0.8, z * 0.8);
      ctx.restore();
      return;
    }
    const w = (z * p.width) / p.height;
    if (look.stamps?.shadow) shade(ctx, 0, 0, w / 2, look.stamps.shadow * 0.8);
    if (how.a) {
      ctx.translate(0, -z / 2);
      ctx.rotate((how.a * Math.PI) / 180);
      ctx.translate(0, z / 2);
    }
    if (how.f) ctx.scale(-1, 1);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(p, -w / 2, -z, w, z);
    ctx.restore();
  }
  /** Width over height; a square until it is loaded. */
  shape(name: string): number {
    const p = this.pictures.get(name);
    return p ? p.width / p.height : 1;
  }
  thumb(canvas: HTMLCanvasElement, name: string): void {
    const c = canvas.getContext('2d')!;
    const p = this.pictures.get(name);
    c.clearRect(0, 0, canvas.width, canvas.height);
    if (p === undefined) void this.get(name).then(() => this.pictures.get(name) && this.thumb(canvas, name));
    if (!p) return;
    const k = Math.min((canvas.width * 0.88) / p.width, (canvas.height * 0.88) / p.height);
    c.imageSmoothingQuality = 'high';
    c.drawImage(p, (canvas.width - p.width * k) / 2, (canvas.height - p.height * k) / 2, p.width * k, p.height * k);
  }
}
export const ownStamps = new OwnStamps();
let entries = mapEnv.get().entries;
mapEnv.subscribe(() => {
  if (mapEnv.get().entries === entries) return;
  entries = mapEnv.get().entries;
  ownStamps.refresh();
});
