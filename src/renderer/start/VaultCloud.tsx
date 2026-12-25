import React, { useEffect, useRef } from 'react';
import type { CityTower } from '../../shared/vaultCity';
import { motionAllowed } from '../theme/motion';

interface Props {
  city: CityTower[];
  /** Where the city stands: beside the start screen's text, or in the middle. */
  place?: 'side' | 'center';
  /** A tower to light up, by note path. */
  lit?: string | null;
  onPick?: (path: string) => void;
  /** Changes when the theme does. */
  themeKey?: string;
}

const TOWER_POINTS = 13000;
const GROUND_POINTS = 4200;
const SETTLE = 2.1; // seconds until every point has landed

interface Cloud {
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  drop: Float32Array;
  late: Float32Array;
  tower: Int16Array;
  tinted: Uint8Array;
}

/** Points on the walls and roof of each tower, dense on its floors, over a round of ground. */
function scatter(city: CityTower[]): Cloud {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const area = city.map((t) => t.half * (t.y1 - t.y0) * 8 + t.half * t.half * 6);
  const total = area.reduce((a, b) => a + b, 0) || 1;
  const counts = city.map((_, i) => Math.min(1500, Math.max(26, Math.round((area[i] / total) * TOWER_POINTS))));
  const stems = city.map((t) => Math.min(60, Math.floor(t.y0 / 0.05)));
  const n = counts.reduce((a, b) => a + b, 0) + stems.reduce((a, b) => a + b, 0) + GROUND_POINTS;
  const c: Cloud = {
    x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), drop: new Float32Array(n), late: new Float32Array(n),
    tower: new Int16Array(n), tinted: new Uint8Array(n),
  };
  let k = 0;
  const put = (x: number, y: number, z: number, tower: number, drop: number, tinted: boolean) => {
    c.x[k] = x;
    c.y[k] = y;
    c.z[k] = z;
    c.tower[k] = tower;
    c.drop[k] = drop;
    c.late[k] = rnd();
    c.tinted[k++] = tinted ? 1 : 0;
  };
  for (let i = 0; i < GROUND_POINTS; i++) {
    const r = Math.sqrt(rnd()) * 7.2;
    const t = rnd() * Math.PI * 2;
    put(Math.cos(t) * r, 0.05 * Math.sin(r * 2.2 + t * 3), Math.sin(t) * r, -1, rnd() * 1.5, false);
  }
  city.forEach((t, i) => {
    for (let j = 0; j < counts[i]; j++) {
      const u = rnd() * 2 - 1;
      const side = Math.floor(rnd() * 4);
      const roof = rnd() < 0.16;
      let y = t.y0 + rnd() * (t.y1 - t.y0);
      if (rnd() < 0.5) y = Math.max(t.y0, Math.min(t.y1, Math.round(y * 9) / 9)); // floors
      const px = roof || side < 2 ? u : side === 2 ? 1 : -1;
      const pz = roof ? rnd() * 2 - 1 : side < 2 ? (side ? 1 : -1) : u;
      put(t.x + px * t.half, roof ? t.y1 : y, t.z + pz * t.half, i, rnd() * 5 + 1, rnd() < 0.5);
    }
    // A thread down to the ground, so towers that begin later don't float.
    for (let j = 0; j < stems[i]; j++) put(t.x, j * 0.05, t.z, i, rnd() * 5 + 1, true);
  });
  return c;
}

function mix(hex: string, toward: number, amount: number): string {
  const v = [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - amount) + toward * amount));
  return `rgb(${v.join(',')})`;
}

/**
 * The vault's city, drawn with points that fall into place and then rest (0.17). It draws only
 * while something moves: after that, no frame is drawn until the pointer or the vault changes.
 */
export const VaultCloud: React.FC<Props> = ({ city, place = 'side', lit = null, onPick, themeKey }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef({ city, cloud: null as Cloud | null, lit, over: -1, born: 0, wake: () => {} });
  const pick = useRef(onPick);
  pick.current = onPick;

  // The same shape again (the kept copy, then the vault itself) must not start over.
  const shape = city.map((t) => `${t.x.toFixed(2)},${t.z.toFixed(2)},${t.y1.toFixed(2)}`).join(';');
  useEffect(() => {
    const s = live.current;
    s.city = city;
    s.cloud = scatter(city);
    if (!s.born) s.born = performance.now();
    s.wake();
  }, [shape]);
  useEffect(() => {
    live.current.city = city;
    live.current.lit = lit;
    live.current.wake();
  }, [city, lit, themeKey]);

  useEffect(() => {
    const el = ref.current!;
    const host = el.parentElement!;
    const c = el.getContext('2d');
    if (!c) return;
    const s = live.current;
    let W = 0;
    let H = 0;
    let frame = 0;
    let angle = 0.55;
    let aim = 0;
    let boxes: Array<{ x: number; y0: number; y1: number; r: number; d: number }> = [];

    const size = () => {
      const scale = Math.min(2, window.devicePixelRatio || 1);
      W = el.clientWidth;
      H = el.clientHeight;
      el.width = Math.max(1, W * scale);
      el.height = Math.max(1, H * scale);
      c.setTransform(scale, 0, 0, scale, 0, 0);
    };

    const draw = (now: number) => {
      frame = 0;
      if (!s.cloud || !W || !H) return;
      const css = getComputedStyle(document.documentElement);
      const ink = css.getPropertyValue('--text-primary').trim() || '#f5f5f7';
      const light = document.documentElement.dataset.mode === 'light';
      const eink = document.documentElement.dataset.appearance === 'eink';
      const moving = motionAllowed();
      const age = moving ? (now - s.born) / 1000 : 99;
      const goal = 0.55 + (moving ? aim : 0);
      angle = moving ? angle + (goal - angle) * 0.08 : goal;

      const side = place === 'side' && W > 860;
      const sin = Math.sin(angle);
      const cos = Math.cos(angle);
      const TS = Math.sin(0.36);
      const TC = Math.cos(0.36);
      const zoom = side ? Math.min(W * 0.72, H * 1.2) : Math.min(W * 1.02, H * 1.35);
      const cx = side ? W * 0.655 : W * 0.5;
      const cy = H * (place === 'side' ? 0.7 : 0.58);
      const clear = side ? 390 : -1e4; // keep the text's column free of points
      const floor = H - (place === 'side' ? 62 : 118);
      const project = (x: number, y: number, z: number) => {
        const X = x * cos - z * sin;
        const Z = x * sin + z * cos;
        const d = 11 + Z * TC - y * TS * 0.4;
        const m = zoom / d;
        return { x: cx + X * m, y: cy - (y * TC + Z * TS) * m, d, m };
      };

      c.clearRect(0, 0, W, H);
      const { x, y, z, drop, late, tower, tinted } = s.cloud;
      const hot = s.lit ? s.city.findIndex((t) => t.path === s.lit) : s.over;
      const tint = s.city.map((t) => (eink || !t.color ? ink : light ? mix(t.color, 0, 0.3) : mix(t.color, 255, 0.22)));
      let style = '';
      for (let i = 0; i < x.length; i++) {
        const e = Math.min(1, Math.max(0, (age - late[i] * 0.75) / 1.3));
        if (e <= 0) continue;
        const q = 1 - (1 - e) ** 4;
        const yy = y[i] + drop[i] * (1 - q);
        const X = x[i] * cos - z[i] * sin;
        const Z = x[i] * sin + z[i] * cos;
        const d = 11 + Z * TC - yy * TS * 0.4;
        const m = zoom / d;
        const sx = cx + X * m;
        if (sx < 0 || sx > W) continue;
        const sy = cy - (yy * TC + Z * TS) * m;
        const t = tower[i];
        const mine = t >= 0 && t === hot;
        const col = t >= 0 && (mine || tinted[i]) ? tint[t] ?? ink : ink;
        if (col !== style) c.fillStyle = style = col;
        const far = Math.max(0.12, Math.min(1, (17 - d) / 9));
        // Fade out toward the text: the column beside it, or the lines below it.
        const near = Math.max(0, Math.min(1, (sx - clear) / 160)) * Math.max(0, Math.min(1, (floor - sy) / 60));
        if (near <= 0) continue;
        c.globalAlpha = q * far * near * (mine ? 1 : (t < 0 ? 0.45 : 0.9) * (hot >= 0 ? 0.42 : 1));
        const r = (mine ? 2.3 : t < 0 ? 1.15 : 1.6) * (0.6 + 6 / d);
        c.fillRect(sx, sy, r, r);
      }

      boxes = s.city.map((t) => {
        const top = project(t.x, t.y1, t.z);
        const foot = project(t.x, t.y0, t.z);
        return { x: top.x, y0: top.y - 8, y1: foot.y + 8, r: Math.max(9, t.half * 1.3 * top.m), d: top.d };
      });
      const named = hot >= 0 ? s.city[hot] : undefined;
      if (named?.name) {
        const b = boxes[hot];
        c.globalAlpha = 1;
        c.fillStyle = ink;
        c.font = `600 14px ${css.getPropertyValue('--font-sans') || 'sans-serif'}`;
        c.textAlign = 'center';
        const half = c.measureText(named.name).width / 2;
        c.fillText(named.name, Math.max(half + 12, Math.min(W - half - 12, b.x)), Math.max(20, b.y0 - 8));
      }
      if (age < SETTLE + 0.1 || Math.abs(goal - angle) > 0.0008) wake();
    };
    const wake = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    s.wake = wake;

    const at = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      // The interface can be scaled; the canvas works in its own pixels.
      return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
    };
    const find = (p: { x: number; y: number }) => {
      let best = -1;
      boxes.forEach((b, i) => {
        if (!s.city[i]?.path || Math.abs(p.x - b.x) > b.r || p.y < b.y0 || p.y > b.y1) return;
        if (best < 0 || b.d < boxes[best].d) best = i;
      });
      return best;
    };
    const move = (e: PointerEvent) => {
      const p = at(e);
      aim = (p.x / (W || 1) - 0.5) * 0.45;
      s.over = pick.current && e.target === el ? find(p) : -1;
      el.style.cursor = s.over >= 0 ? 'pointer' : '';
      wake();
    };
    const leave = () => {
      s.over = -1;
      wake();
    };
    const click = (e: MouseEvent) => {
      const i = find(at(e as PointerEvent));
      const path = s.city[i]?.path;
      if (path) pick.current?.(path);
    };
    host.addEventListener('pointermove', move);
    host.addEventListener('pointerleave', leave);
    el.addEventListener('click', click);
    size();
    wake();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => (size(), wake()));
    ro?.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      s.wake = () => {};
      host.removeEventListener('pointermove', move);
      host.removeEventListener('pointerleave', leave);
      el.removeEventListener('click', click);
      ro?.disconnect();
    };
  }, [place]);

  return <canvas ref={ref} className="vault-cloud" aria-hidden="true" />;
};
