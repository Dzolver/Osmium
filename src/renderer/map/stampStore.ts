/** The stamp pictures that are here: the starter set and the packs someone downloaded (0.30). */
import { AFLOAT, packOf, STAMP_PACKS, STAMP_SIZE, STARTER_PACK, standIn, type StampPack, type StampSprite } from '../../shared/map/stamps';
import type { MapPackState } from '../../shared/types';
import { isNotation } from '../../shared/map/notations';
import { drawNotation } from './drawNotation';
import starterUrl from './assets/starter.webp';
import { STAMP_TINTS } from '../../shared/map/mapTypes';
import { dyeStyle, dyeTint } from './stampDye';
import { STYLES, type StyleLook } from './styles';
import { ownStamps } from './ownStamps';
import { isOwnStamp } from '../../shared/map/stamps';

type Picture = CanvasImageSource & { width: number; height: number };

const hexOf = (tint: number) => STAMP_TINTS.find((t) => t.id === tint)?.hex ?? STAMP_TINTS[0].hex;
/** Drawn in ochre: what is green or gray in styles that are painted in full color. */
const GREEN = /^(oak|poplar|pine|bush|fir|forest|pine wood|birch|acacia|cypress|jungle tree|mangrove|great old tree|orchard|tall grass|bramble|willow|palm|bamboo|reeds|cactus|hill|rolling hills|garden|pasture|vineyard)$/i;
const ROCK = /^(mountain|high peak|twin peaks|long ridge|snow mountain|volcano|table mountain|rock needles|cliff|boulders|rock arch|sea stacks|cave|standing stones|quarry pit|crater|mine entrance)$/i;
/** Has no shadow on the ground: it flies, floats or is only a sign. */
const FLYING = /bridge|pier|field|ravens|birds|airship|airliner|helicopter|zeppelin|biplane|floating|phoenix|circle|ring|terraces|pool|pond|labyrinth/i;

/** A soft shadow on the ground, away from the light. */
export function shade(ctx: CanvasRenderingContext2D, x: number, y: number, half: number, strength: number): void {
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, `rgba(12,8,6,${strength.toFixed(3)})`);
  g.addColorStop(0.55, `rgba(12,8,6,${(strength * 0.55).toFixed(3)})`);
  g.addColorStop(1, 'rgba(12,8,6,0)');
  ctx.save();
  ctx.translate(x + half * 0.28, y - half * 0.04);
  ctx.scale(half * 1.2, half * 0.34);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, 7);
  ctx.fill();
  ctx.restore();
}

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

  /** Sheets in the colors of other styles, made when a map needs them. */
  private dyed = new Map<string, Picture[]>();
  private sheet(id: string, look: StyleLook): Picture[] | undefined {
    const plain = this.packs.get(id);
    if (!plain || !look.stamps) return plain;
    const key = `${look.stamps.ink}|${look.stamps.light}|${id}`;
    const known = this.dyed.get(key);
    if (known) {
      this.dyed.delete(key);
      this.dyed.set(key, known);
      return known;
    }
    const c = document.createElement('canvas');
    c.width = plain[0].width;
    c.height = plain[0].height;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(plain[0], 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height);
    dyeStyle(d.data, look.stamps);
    x.putImageData(d, 0, 0);
    const made = this.smaller(c);
    this.dyed.set(key, made);
    // Two styles at once are plenty: the map in view and one beside it.
    if (this.dyed.size > 2 * STAMP_PACKS.length + 4) this.dyed.delete(this.dyed.keys().next().value!);
    return made;
  }
  /** Single stamps in a color someone picked. */
  private tinted = new Map<string, HTMLCanvasElement>();
  private tint(use: string, i: number, r: StampSprite, m: number, mip: Picture, look: StyleLook, tint: string): HTMLCanvasElement {
    const key = `${use}|${i}|${m}|${tint}|${look.stamps?.ink ?? ''}${look.stamps?.light ?? ''}`;
    let c = this.tinted.get(key);
    if (c) return c;
    const q = 1 / 2 ** m;
    c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(r[2] * q));
    c.height = Math.max(1, Math.ceil(r[3] * q));
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(mip, r[0] * q, r[1] * q, r[2] * q, r[3] * q, 0, 0, r[2] * q, r[3] * q);
    const d = x.getImageData(0, 0, c.width, c.height);
    dyeTint(d.data, tint, look.stamps?.ink);
    x.putImageData(d, 0, 0);
    this.tinted.set(key, c);
    if (this.tinted.size > 1500) this.tinted.delete(this.tinted.keys().next().value!);
    return c;
  }

  private add(pack: StampPack, img: Picture): void {
    this.packs.set(pack.id, this.smaller(img));
  }
  private smaller(img: Picture): Picture[] {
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
    return mips;
  }

  get here(): ReadonlySet<string> {
    return new Set(this.packs.keys());
  }
  has(name: string): boolean {
    if (isOwnStamp(name)) return true;
    const p = packOf(name);
    return p !== undefined && this.packs.has(p.id);
  }

  /**
   * Draws a stamp with its foot at x, y. `scale`: device pixels per unit of the context; `km`: kilometres per unit;
   * `how`: mirrored, dyed and turned.
   */
  draw(ctx: CanvasRenderingContext2D, name: string, v: number, x: number, y: number, z: number, scale: number, km = 0, look: StyleLook = STYLES.ink, how: { f?: boolean; c?: number; a?: number } = {}): void {
    if (isNotation(name)) return drawNotation(ctx, name, x, y, z, km, look);
    if (isOwnStamp(name)) return ownStamps.draw(ctx, name, x, y, z, look, how);
    const own = this.has(name);
    const use = own ? name : standIn(name);
    const pack = packOf(use);
    const mips = pack && this.sheet(pack.id, look);
    if (!pack || !mips) return;
    const sprites = pack.stamps[use];
    const i = v % sprites.length;
    const r = sprites[i];
    const k = z / STAMP_SIZE;
    const m = Math.max(0, Math.min(4, Math.floor(Math.log2(1 / (k * scale)) + 0.35)));
    const q = 1 / 2 ** m;
    const was = ctx.globalAlpha;
    // Something else stands in for a stamp whose pack isn't here: shown pale.
    if (!own) ctx.globalAlpha = was * 0.5;
    if (look.stamps?.shadow && pack.id !== 'signs-symbols' && !AFLOAT.test(use) && !FLYING.test(use)) shade(ctx, x, y, (r[2] * k) / 2, look.stamps.shadow * was);
    if (how.f || how.a) {
      ctx.save();
      ctx.translate(x, y);
      // Turned about its middle, so that it stays where it is.
      if (how.a) {
        const mid = (r[5] + r[3] / 2) * k;
        ctx.translate(0, mid);
        ctx.rotate((how.a * Math.PI) / 180);
        ctx.translate(0, -mid);
      }
      if (how.f) ctx.scale(-1, 1);
      ctx.translate(-x, -y);
    }
    const dye = how.c ? hexOf(how.c) : look.stamps?.green && GREEN.test(use) ? look.stamps.green : look.stamps?.rock && ROCK.test(use) ? look.stamps.rock : '';
    if (dye) {
      const t = this.tint(use, i, r, m, mips[m], look, dye);
      ctx.drawImage(t, 0, 0, r[2] * q, r[3] * q, x + r[4] * k, y + r[5] * k, r[2] * k, r[3] * k);
    } else ctx.drawImage(mips[m], r[0] * q, r[1] * q, r[2] * q, r[3] * q, x + r[4] * k, y + r[5] * k, r[2] * k, r[3] * k);
    if (how.f || how.a) ctx.restore();
    ctx.globalAlpha = was;
  }

  /** Left, top, width and height of a stamp, seen from its foot. */
  frame(name: string, v: number, z: number): [number, number, number, number] {
    if (isOwnStamp(name)) {
      const w = z * ownStamps.shape(name);
      return [-w / 2, -z, w, z];
    }
    const use = this.has(name) ? name : standIn(name);
    const list = packOf(use)?.stamps[use];
    const r = list?.[v % list.length];
    const k = z / STAMP_SIZE;
    return r ? [r[4] * k, r[5] * k, r[2] * k, r[3] * k] : [-z / 2, -z, z, z];
  }
  /** A picture of one stamp for a button. */
  thumb(canvas: HTMLCanvasElement, name: string, tint = 0): void {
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
    if (isOwnStamp(name)) return ownStamps.thumb(canvas, name);
    if (!pack || !mips) return;
    const [x, y, w, h] = pack.stamps[name][0];
    const k = Math.min((canvas.width * 0.88) / w, (canvas.height * 0.88) / h);
    ctx.imageSmoothingQuality = 'high';
    const from = tint ? this.tint(name, 0, pack.stamps[name][0], 0, mips[0], STYLES.ink, hexOf(tint)) : mips[0];
    ctx.drawImage(from, tint ? 0 : x, tint ? 0 : y, w, h, (canvas.width - w * k) / 2, (canvas.height - h * k) / 2, w * k, h * k);
  }
}

export const stamps = new StampStore();
