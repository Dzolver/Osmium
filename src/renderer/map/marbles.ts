/** Glass marbles: how they look and roll (0.30). */
export interface Marble {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  /** Height above the paper, and its speed. */
  up: number;
  vu: number;
  spin: number;
  c: number;
  a: number;
  /** How much of its paint has run out. */
  g: number;
}

const GLASS = [['#4b7f8f', '#173540'], ['#a9653f', '#4a2312'], ['#6f8650', '#28351a'], ['#c0964c', '#573c12'], ['#6b5470', '#2a1c2e'], ['#b7b3a6', '#5a564c']];
const made: HTMLCanvasElement[] = [];

export function marble(i: number): HTMLCanvasElement {
  if (made[i]) return made[i];
  const c = (made[i] = document.createElement('canvas'));
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const R = 60;
  const [a, b] = GLASS[i];
  const disc = (r: number) => {
    x.beginPath();
    x.arc(0, 0, r, 0, 7);
    x.fill();
  };
  const glow = (cx: number, cy: number, r0: number, ex: number, ey: number, r1: number, stops: Array<[number, string]>) => {
    const g = x.createRadialGradient(cx, cy, r0, ex, ey, r1);
    for (const [at, color] of stops) g.addColorStop(at, color);
    x.fillStyle = g;
  };
  x.translate(64, 64);
  glow(-14, -18, 4, 0, 0, R, [[0, a], [0.7, a], [1, b]]);
  disc(R);
  // The ribbon inside.
  x.save();
  x.beginPath();
  x.arc(0, 0, R * 0.93, 0, 7);
  x.clip();
  x.rotate(i * 1.1);
  x.lineCap = 'round';
  x.strokeStyle = 'rgba(244,234,212,.72)';
  x.lineWidth = 11;
  x.beginPath();
  x.moveTo(-14, -50);
  x.bezierCurveTo(26, -24, -28, 18, 10, 52);
  x.stroke();
  x.strokeStyle = 'rgba(244,234,212,.35)';
  x.lineWidth = 6;
  x.beginPath();
  x.moveTo(12, -50);
  x.bezierCurveTo(44, -20, -4, 20, 30, 46);
  x.stroke();
  x.restore();
  glow(10, 16, R * 0.4, 0, 0, R, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,.38)']]);
  disc(R);
  glow(-23, -26, 1, -23, -26, 17, [[0, 'rgba(255,255,255,.95)'], [0.4, 'rgba(255,255,255,.6)'], [1, 'rgba(255,255,255,0)']]);
  x.fillRect(-64, -64, 128, 128);
  glow(24, 30, 2, 24, 30, 22, [[0, 'rgba(255,250,230,.38)'], [1, 'rgba(255,250,230,0)']]);
  disc(R - 2);
  return c;
}

export function rollMarbles(m: Marble[], dt: number, w: number, h: number): void {
  const f = Math.exp(-2.3 * dt);
  for (const b of m) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.vx *= f;
    b.vy *= f;
    b.spin += (b.vx * dt) / b.r;
    b.up += b.vu * dt;
    b.vu -= 26 * dt;
    if (b.up < 0) {
      b.up = 0;
      b.vu = Math.abs(b.vu) > 1.2 ? -b.vu * 0.42 : 0;
    }
    const e = b.r * 3;
    if (b.x < e) {
      b.x = e;
      b.vx = Math.abs(b.vx) * 0.6;
    }
    if (b.x > w - e) {
      b.x = w - e;
      b.vx = -Math.abs(b.vx) * 0.6;
    }
    if (b.y < e) {
      b.y = e;
      b.vy = Math.abs(b.vy) * 0.6;
    }
    if (b.y > h - e) {
      b.y = h - e;
      b.vy = -Math.abs(b.vy) * 0.6;
    }
  }
  for (let i = 0; i < m.length; i++)
    for (let j = 0; j < i; j++) {
      const a = m[i];
      const b = m[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      const R = a.r + b.r;
      if (d >= R) continue;
      const nx = dx / d;
      const ny = dy / d;
      const A = a.r ** 2;
      const B = b.r ** 2;
      const p = R - d;
      a.x -= (nx * p * B) / (A + B);
      a.y -= (ny * p * B) / (A + B);
      b.x += (nx * p * A) / (A + B);
      b.y += (ny * p * A) / (A + B);
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel >= 0) continue;
      const q = (-1.7 * rel) / (1 / A + 1 / B);
      a.vx -= (q / A) * nx;
      a.vy -= (q / A) * ny;
      b.vx += (q / B) * nx;
      b.vy += (q / B) * ny;
    }
}
