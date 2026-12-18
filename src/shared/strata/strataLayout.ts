/**
 * Strata layout (0.13): where each building stands. Closely linked notes stand close together
 * (force layout over the note graph), and the result is a stable snapshot:
 *
 * - Known notes keep their place; a relayout only nudges them (they're pulled back to where they were).
 * - New notes start next to the notes they link to, or on the outskirts if they link to nothing,
 *   and move in once they're linked.
 * - Pinned notes never move.
 * - The random source is seeded, so the same input gives the same city on every machine.
 */
import { BUILDING_SIZE } from './strataModel';

export interface StrataLayoutInput {
  nodes: string[];
  links: Array<[string, string]>;
  previous?: Record<string, [number, number]>;
  pinned?: string[];
}

export interface StrataLayoutOptions {
  /** Override the tick count (default scales down with size). */
  ticks?: number;
  seed?: number;
  linkDistance?: number;
  /** Called every few ticks with progress 0..1 (for a progress bar in the worker). */
  onProgress?: (p: number) => void;
}

export interface StrataLayoutResult {
  positions: Record<string, [number, number]>;
  ticks: number;
  placedNew: number;
  ms: number;
}

/** Small seeded PRNG (mulberry32). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash of what the layout depends on: if it's unchanged the saved snapshot is reused as is. */
export function layoutSignature(nodes: string[], links: Array<[string, string]>): string {
  let h = 2166136261 >>> 0;
  const mix = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
  };
  for (const n of [...nodes].sort()) mix(`n:${n}|`);
  for (const [a, b] of links
    .map(([a, b]) => (a < b ? [a, b] : [b, a]))
    .sort((x, y) => (x[0] + x[1] < y[0] + y[1] ? -1 : 1))) {
    mix(`l:${a}>${b}|`);
  }
  return `${nodes.length}-${links.length}-${h.toString(36)}`;
}

export function defaultTicks(total: number, newCount: number): number {
  const fresh = newCount / Math.max(1, total) > 0.5;
  if (!fresh) return total > 50_000 ? 15 : total > 10_000 ? 25 : 50;
  return total > 100_000 ? 60 : total > 20_000 ? 90 : total > 2_000 ? 150 : 250;
}

export function layoutStrata(
  input: StrataLayoutInput,
  opts: StrataLayoutOptions = {}
): StrataLayoutResult {
  const t0 = Date.now();
  const rand = seededRandom(opts.seed ?? 0x0571a7a);
  const prev = input.previous ?? {};
  const ids = Array.from(new Set(input.nodes)).sort();
  const n = ids.length;
  const indexOf = new Map(ids.map((id, i) => [id, i]));
  const X = new Float64Array(n);
  const Y = new Float64Array(n);
  const HX = new Float64Array(n);
  const HY = new Float64Array(n);
  const known = new Uint8Array(n);
  const fixed = new Uint8Array(n);
  const placed = new Uint8Array(n);
  const pinned = new Set(input.pinned ?? []);
  for (let i = 0; i < n; i++) {
    const p = prev[ids[i]];
    if (p && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
      X[i] = HX[i] = p[0];
      Y[i] = HY[i] = p[1];
      known[i] = placed[i] = 1;
      if (pinned.has(ids[i])) fixed[i] = 1;
    }
  }
  // Links as flat arrays + adjacency (CSR).
  const la: number[] = [];
  const lb: number[] = [];
  const seenLink = new Set<string>();
  for (const [a, b] of input.links) {
    const i = indexOf.get(a);
    const j = indexOf.get(b);
    if (i === undefined || j === undefined || i === j) continue;
    const key = i < j ? `${i}:${j}` : `${j}:${i}`;
    if (seenLink.has(key)) continue;
    seenLink.add(key);
    la.push(i);
    lb.push(j);
  }
  const deg = new Uint32Array(n);
  for (let k = 0; k < la.length; k++) {
    deg[la[k]]++;
    deg[lb[k]]++;
  }
  const off = new Uint32Array(n + 1);
  for (let i = 0; i < n; i++) off[i + 1] = off[i] + deg[i];
  const adj = new Uint32Array(off[n]);
  const fill = off.slice(0, n);
  for (let k = 0; k < la.length; k++) {
    adj[fill[la[k]]++] = lb[k];
    adj[fill[lb[k]]++] = la[k];
  }

  const spacing = BUILDING_SIZE * 3;
  const linkDistance = opts.linkDistance ?? BUILDING_SIZE * 4;
  let radius = 0;
  let knownCount = 0;
  for (let i = 0; i < n; i++)
    if (known[i]) {
      knownCount++;
      radius = Math.max(radius, Math.hypot(X[i], Y[i]));
    }

  // New notes, step 1: beside already placed neighbours (repeat so chains follow inward).
  let placedNew = 0;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < n; i++) {
      if (placed[i]) continue;
      let sx = 0;
      let sy = 0;
      let c = 0;
      for (let k = off[i]; k < off[i + 1]; k++) {
        const j = adj[k];
        if (placed[j] && (known[j] || pass > 0)) {
          sx += X[j];
          sy += Y[j];
          c++;
        }
      }
      if (c && knownCount) {
        X[i] = sx / c + (rand() - 0.5) * spacing;
        Y[i] = sy / c + (rand() - 0.5) * spacing;
        placed[i] = 1;
        placedNew++;
      }
    }
  }
  // Step 2: the rest walk a golden-angle spiral outside the city, in breadth-first order through
  // their links, so connected notes start out close together.
  const base = knownCount ? radius + spacing * 2 : 0;
  let k = 0;
  const queue = new Uint32Array(n);
  for (let s = 0; s < n; s++) {
    if (placed[s]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    placed[s] = 1;
    while (head < tail) {
      const i = queue[head++];
      const r = base + spacing * 0.6 * Math.sqrt(k + 1) * (knownCount ? 1.5 : 1);
      const a = k * 2.399963229728653;
      X[i] = Math.cos(a) * r;
      Y[i] = Math.sin(a) * r;
      k++;
      placedNew++;
      for (let q = off[i]; q < off[i + 1]; q++) {
        const j = adj[q];
        if (!placed[j]) {
          placed[j] = 1;
          queue[tail++] = j;
        }
      }
    }
  }

  const fresh = placedNew / Math.max(1, n) > 0.5;
  const ticks = opts.ticks ?? defaultTicks(n, placedNew);
  // Force simulation on typed arrays: springs along links, short-range repulsion through a uniform
  // grid (linear time), a pull home for known notes, and a little gravity so the city stays compact.
  const VX = new Float64Array(n);
  const VY = new Float64Array(n);
  const cell = linkDistance * 1.05;
  const repulse = linkDistance * linkDistance * 0.5;
  /** Closest two building centres may get (footprint plus a street). */
  const minGap = BUILDING_SIZE * 1.35;
  const homeK = 0.3;
  const gravity = fresh ? 0.02 : 0.004;
  // Gravity only reels in notes beyond the radius the city needs at its size. Pulling everything
  // to the centre would build up pressure and crush the middle of large vaults.
  const targetR = Math.sqrt((n * (minGap * 1.6) ** 2) / Math.PI);
  let alpha = fresh ? 1 : 0.35;
  const decay = Math.pow(0.01, 1 / Math.max(1, ticks));
  const nextInCell = new Int32Array(n);
  let gridHead = new Int32Array(0);
  for (let tick = 0; tick < ticks && n > 1; tick++) {
    // Uniform grid over the current bounds (flat arrays; very sparse outskirts are clamped in).
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      if (X[i] < minX) minX = X[i];
      if (X[i] > maxX) maxX = X[i];
      if (Y[i] < minY) minY = Y[i];
      if (Y[i] > maxY) maxY = Y[i];
    }
    const gw = Math.min(4096, Math.max(1, Math.ceil((maxX - minX) / cell) + 1));
    const gh = Math.min(4096, Math.max(1, Math.ceil((maxY - minY) / cell) + 1));
    if (gridHead.length < gw * gh) gridHead = new Int32Array(gw * gh);
    gridHead.fill(-1, 0, gw * gh);
    const cxOf = (x: number) => Math.min(gw - 1, Math.floor((x - minX) / cell));
    const cyOf = (y: number) => Math.min(gh - 1, Math.floor((y - minY) / cell));
    for (let i = 0; i < n; i++) {
      const c = cyOf(Y[i]) * gw + cxOf(X[i]);
      nextInCell[i] = gridHead[c];
      gridHead[c] = i;
    }
    // Repulsion (pairs within one cell distance).
    const cell2 = cell * cell;
    for (let i = 0; i < n; i++) {
      const cx = cxOf(X[i]);
      const cy = cyOf(Y[i]);
      const x0 = Math.max(0, cx - 1);
      const x1 = Math.min(gw - 1, cx + 1);
      const y0 = Math.max(0, cy - 1);
      const y1 = Math.min(gh - 1, cy + 1);
      for (let gy = y0; gy <= y1; gy++) {
        for (let gx = x0; gx <= x1; gx++) {
          let j = gridHead[gy * gw + gx];
          while (j !== -1) {
            if (j > i) {
              let ex = X[i] - X[j];
              let ey = Y[i] - Y[j];
              let d2 = ex * ex + ey * ey;
              if (d2 < cell2) {
                if (d2 < 1e-6) {
                  ex = (rand() - 0.5) * 0.1;
                  ey = (rand() - 0.5) * 0.1;
                  d2 = ex * ex + ey * ey;
                }
                const f = Math.min((repulse / d2) * alpha * 0.1, 4);
                const fx = f * ex;
                const fy = f * ey;
                VX[i] += fx;
                VY[i] += fy;
                VX[j] -= fx;
                VY[j] -= fy;
                if (d2 < minGap * minGap) {
                  // Hard collision: push the pair apart directly so buildings never stand inside each other.
                  const d = Math.sqrt(d2);
                  const push = ((minGap - d) / d) * 0.5;
                  const px = ex * push;
                  const py = ey * push;
                  if (!fixed[i]) {
                    X[i] += px;
                    Y[i] += py;
                  }
                  if (!fixed[j]) {
                    X[j] -= px;
                    Y[j] -= py;
                  }
                }
              }
            }
            j = nextInCell[j];
          }
        }
      }
    }
    // Springs.
    for (let q = 0; q < la.length; q++) {
      const i = la[q];
      const j = lb[q];
      const ex = X[j] - X[i];
      const ey = Y[j] - Y[i];
      const d = Math.sqrt(ex * ex + ey * ey) || 1e-3;
      // Capped so a long link reels its ends in over many ticks instead of flinging them across.
      const stretch = Math.max(-linkDistance, Math.min(linkDistance * 2, d - linkDistance));
      const f = (stretch / d) * alpha * 0.25;
      const wi = 1 / Math.max(1, Math.min(deg[i], deg[j]));
      VX[i] += ex * f * wi;
      VY[i] += ey * f * wi;
      VX[j] -= ex * f * wi;
      VY[j] -= ey * f * wi;
    }
    // Home pull + gravity, integrate.
    for (let i = 0; i < n; i++) {
      if (fixed[i]) {
        VX[i] = VY[i] = 0;
        continue;
      }
      if (known[i]) {
        VX[i] += (HX[i] - X[i]) * homeK * alpha;
        VY[i] += (HY[i] - Y[i]) * homeK * alpha;
      } else {
        const r = Math.hypot(X[i], Y[i]);
        if (r > targetR) {
          const g = ((r - targetR) / r) * gravity * alpha;
          VX[i] -= X[i] * g;
          VY[i] -= Y[i] * g;
        }
      }
      VX[i] *= 0.6;
      VY[i] *= 0.6;
      X[i] += VX[i];
      Y[i] += VY[i];
    }
    alpha *= decay;
    if (opts.onProgress && tick % 5 === 0) opts.onProgress(tick / ticks);
  }
  // Legalize: each note claims its spot, or the nearest free one, so no two buildings ever stand
  // closer than minGap. Pinned first, then known notes, then the busiest notes; deterministic.
  if (n > 1) {
    const order = Array.from({ length: n }, (_, i) => i).sort(
      (a, b) => fixed[b] - fixed[a] || known[b] - known[a] || deg[b] - deg[a] || a - b
    );
    const taken = new Map<number, number[]>();
    const keyOf = (cx: number, cy: number) => cx * 2_000_003 + cy;
    const free = (x: number, y: number): boolean => {
      const cx = Math.floor(x / minGap);
      const cy = Math.floor(y / minGap);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const bucket = taken.get(keyOf(cx + dx, cy + dy));
          if (!bucket) continue;
          for (const j of bucket) {
            const ex = X[j] - x;
            const ey = Y[j] - y;
            if (ex * ex + ey * ey < minGap * minGap) return false;
          }
        }
      }
      return true;
    };
    const claim = (i: number) => {
      const k = keyOf(Math.floor(X[i] / minGap), Math.floor(Y[i] / minGap));
      const bucket = taken.get(k);
      if (bucket) bucket.push(i);
      else taken.set(k, [i]);
    };
    for (const i of order) {
      if (!fixed[i] && !free(X[i], Y[i])) {
        // Rings of candidate spots around the wanted one, nearest first.
        let done = false;
        for (let ring = 1; ring < 400 && !done; ring++) {
          const r = ring * minGap * 0.55;
          const steps = Math.max(6, Math.round((2 * Math.PI * r) / (minGap * 0.55)));
          const turn = (i % 7) / 7;
          for (let st = 0; st < steps; st++) {
            const ang = ((st + turn) / steps) * Math.PI * 2;
            const x = X[i] + Math.cos(ang) * r;
            const y = Y[i] + Math.sin(ang) * r;
            if (free(x, y)) {
              X[i] = x;
              Y[i] = y;
              done = true;
              break;
            }
          }
        }
      }
      claim(i);
    }
  }
  const positions: Record<string, [number, number]> = {};
  for (let i = 0; i < n; i++)
    positions[ids[i]] = [Math.round(X[i] * 100) / 100, Math.round(Y[i] * 100) / 100];
  opts.onProgress?.(1);
  return { positions, ticks, placedNew, ms: Date.now() - t0 };
}
