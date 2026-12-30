/** The surface of a sheet of paper, as a picture that repeats without a seam. Made once for each paper, then kept. */
import { useEffect, useState } from 'react';
import { isDarkPaper, paperInfo, type PagePaper } from '../../shared/paper';

export const TILE = 768;
const S = TILE;

const rand = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

/** Smooth noise that repeats after the tile. */
function field(cells: number, seed: number): Float32Array {
  const r = rand(seed);
  const g = Float32Array.from({ length: cells * cells }, r);
  const out = new Float32Array(S * S);
  const k = cells / S;
  const ease = (f: number) => f * f * (3 - 2 * f);
  for (let y = 0; y < S; y++) {
    const v = y * k;
    const j = Math.floor(v);
    const fy = ease(v - j);
    const a = (j % cells) * cells;
    const b = ((j + 1) % cells) * cells;
    for (let x = 0; x < S; x++) {
      const u = x * k;
      const i = Math.floor(u);
      const fx = ease(u - i);
      const i2 = (i + 1) % cells;
      out[y * S + x] = (g[a + i] * (1 - fx) + g[a + i2] * fx) * (1 - fy) + (g[b + i] * (1 - fx) + g[b + i2] * fx) * fy;
    }
  }
  return out;
}

export function drawTile(id: PagePaper): HTMLCanvasElement {
  const { base, age, surface } = paperInfo(id);
  const night = isDarkPaper(id);
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(S, S);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(base.slice(i, i + 2), 16));
  const seed = id.length * 97 + id.charCodeAt(0);
  const wide = field(3, seed);
  const mid = field(9, seed + 1);
  const small = field(40, seed + 2);
  const tooth = field(190, seed + 3);
  const n = rand(seed + 4);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      // Stains: soft clouds where the sheet has yellowed.
      const cloud = (wide[i] - 0.5) * 0.6 + (mid[i] - 0.5) * 0.45 + (small[i] - 0.5) * 0.22;
      let v = cloud * 0.085 * age + (tooth[i] - 0.5) * 0.03 + (n() - 0.5) * 0.022;
      if (surface === 'woven') v += (((x >> 1) + (y >> 1)) % 2 ? 0.011 : -0.011) + (x % 4 < 2 ? 0.006 : -0.006) + (tooth[(i * 7) % (S * S)] - 0.5) * 0.02;
      if (surface === 'lines') v += (y % 6 === 0 ? -0.02 : y % 6 === 1 ? 0.012 : 0) + (x % 96 === 0 ? -0.022 : x % 96 === 1 ? 0.01 : 0);
      const o = i * 4;
      const warm = cloud * age * (night ? 0.02 : 0.045);
      const l = night ? 1 + v * 1.7 : 1 + v;
      img.data[o] = r * (l + warm * 0.2);
      img.data[o + 1] = g * l;
      img.data[o + 2] = b * (l + warm);
      img.data[o + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  // Fibers and specks. Drawn again on the other side where they cross the edge.
  const line = (x: number, y: number, a: number, len: number, bend: number) => {
    for (const dx of [-S, 0, S])
      for (const dy of [-S, 0, S]) {
        ctx.beginPath();
        ctx.moveTo(x + dx, y + dy);
        ctx.quadraticCurveTo(x + dx + Math.cos(a) * len * 0.5 + bend, y + dy + Math.sin(a) * len * 0.5 - bend, x + dx + Math.cos(a) * len, y + dy + Math.sin(a) * len);
        ctx.stroke();
      }
  };
  const many = surface === 'fibers' ? 900 : 150;
  ctx.lineWidth = 0.7;
  for (let i = 0; i < many; i++) {
    ctx.strokeStyle = n() < 0.55 ? `rgba(${night ? '255,235,205' : '70,42,14'},${0.03 + n() * 0.05})` : `rgba(255,250,235,${night ? 0.015 : 0.05 + n() * 0.09})`;
    line(n() * S, n() * S, n() * 6.3, 5 + n() * (surface === 'fibers' ? 26 : 14), (n() - 0.5) * 8);
  }
  for (let i = 0; i < 26 * age; i++) {
    ctx.fillStyle = `rgba(${night ? '255,225,180' : '96,56,18'},${0.04 + n() * 0.09})`;
    ctx.beginPath();
    ctx.arc(4 + n() * (S - 8), 4 + n() * (S - 8), 0.5 + n() * 1.3, 0, 7);
    ctx.fill();
  }
  return c;
}

const made = new Map<PagePaper, Promise<string>>();
export function paperTile(id: PagePaper): Promise<string> {
  let t = made.get(id);
  if (!t) {
    t = new Promise<string>((resolve) => drawTile(id).toBlob((b) => resolve(b ? URL.createObjectURL(b) : ''), 'image/webp', 0.92));
    made.set(id, t);
  }
  return t;
}
const ready = new Map<PagePaper, string>();

/** The address of the picture, or null until it is there. */
export function usePaperTile(id: PagePaper | undefined): string | null {
  const [, again] = useState(0);
  useEffect(() => {
    if (!id || ready.has(id)) return;
    let on = true;
    void paperTile(id).then((url) => {
      ready.set(id, url);
      if (on) again((n) => n + 1);
    });
    return () => {
      on = false;
    };
  }, [id]);
  return id ? ready.get(id) ?? null : null;
}
