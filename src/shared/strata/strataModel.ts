/**
 * Strata (0.13): the vault as a city. Pure data model, shared by the 3D view, tests and the stress
 * harness. No three.js here.
 *
 * - Every dated note is a building at its saved graph position.
 * - Height is time: era heights are proportional to their length in years; the first era is at
 *   the bottom. A building spans its lifespan, floating if it starts mid-era; an open lifespan rises
 *   to the top of the last era with an open (fading) top, an end gives it a cap.
 * - A building is split into one segment per era it lives through: filled when the note has a
 *   milestone in that era, hollow when it doesn't (the gap-finding signal).
 * - For scale, segments are packed into typed arrays and bucketed into a spatial grid of chunks, so
 *   the renderer can draw only nearby chunks as geometry and the rest as point clouds.
 */
import {
  effectiveEnd,
  erasAtDepth,
  isDated,
  type ChronologyIndex,
  type ChronoNote,
} from '../chronology/chronology';

export type StrataShape = 'square' | 'rectangle' | 'circle' | 'rhombus' | 'triangle' | 'hexagon';
export const STRATA_SHAPES: StrataShape[] = [
  'square',
  'rectangle',
  'circle',
  'rhombus',
  'triangle',
  'hexagon',
];

/** World height of the whole timeline (all top-level eras). */
export const STRATA_HEIGHT = 400;
/** Footprint size of a building. */
export const BUILDING_SIZE = 6;
/** Most links make a building this much wider (times the Size by links setting, 0..1). */
export const SIZE_GAIN = 1.4;

/**
 * 0..1 per note: how well linked it is, on a square-root scale against the 98th percentile (so
 * one giant hub doesn't make everyone else tiny). Layout and model use the same numbers.
 */
export function degreeNorms(degrees: ArrayLike<number>): Float32Array {
  const n = degrees.length;
  const out = new Float32Array(n);
  if (!n) return out;
  const sorted = Float64Array.from(degrees as ArrayLike<number>).sort();
  const ref = Math.max(1, sorted[Math.floor((n - 1) * 0.98)]);
  const root = Math.sqrt(ref);
  for (let i = 0; i < n; i++) out[i] = Math.min(1, Math.sqrt(degrees[i]) / root);
  return out;
}

/** Height of a straggler (undated note) slab. */
export const STRAGGLER_HEIGHT = 1.2;

/** Segment state flags (packed into a float attribute). */
export const SEG_FILLED = 1;
export const SEG_OPEN_TOP = 2;
export const SEG_STRAGGLER = 4;
export const SEG_CAPPED = 8;
/** Draw a lid on top / underneath (only where the filled run starts or stops, never between floors). */
export const SEG_LID_TOP = 16;
export const SEG_LID_BOTTOM = 32;

export interface StrataBuilding {
  path: string;
  name: string;
  x: number;
  z: number;
  color: [number, number, number];
  /** Index range into the segment arrays. */
  firstSegment: number;
  segmentCount: number;
  y0: number;
  y1: number;
  dated: boolean;
}

export interface StrataEraPlane {
  name: string;
  path: string;
  y0: number;
  y1: number;
  depth: number;
  startYear: number;
  endYear: number;
}

export interface StrataModel {
  buildings: StrataBuilding[];
  /** Per segment, 8 floats: x, z, y0, height, r, g, b, flags. */
  segments: Float32Array;
  /** Per segment: index of its building. */
  segmentBuilding: Uint32Array;
  segmentCount: number;
  eraPlanes: StrataEraPlane[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** The city proper (2nd–98th percentile), for framing the camera. */
  core: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Time <-> height. */
  ordinalToY: (ordinal: number) => number;
  yToOrdinal: (y: number) => number;
  /** Spatial grid for LOD: cell size and, per cell key, the segment indices inside it. */
  chunkSize: number;
  chunks: Map<string, Uint32Array>;
  hasTimeline: boolean;
  /** World height of the timeline. */
  height: number;
  /** Top-level era spans (day ordinals) the time scale is built from. */
  spans: Array<{ from: number; to: number }>;
  /** Shape index (into STRATA_SHAPES) per building. */
  buildingShape: Uint8Array;
  /** 0..1 per building: how well linked (drives size with the Size by links setting). */
  buildingLinks: Float32Array;
}

export const SEGMENT_STRIDE = 8;

export interface StrataModelOptions {
  /** Era level to split buildings by (0 = top-level eras). */
  depth?: number;
  showStragglers?: boolean;
  /** Only show hollow sections up to (and including) this era index at the chosen level. */
  hollowUpToEra?: number | null;
  /** Grid size for LOD chunks (world units). */
  chunkSize?: number;
  /** Shape per note path (default square). */
  shapes?: Map<string, StrataShape>;
  /** World height of the timeline (default: scaled to the city's footprint, see strataHeightFor). */
  height?: number;
  /** 0..1 link weight per note path (see degreeNorms). */
  linkNorms?: Map<string, number>;
  /** Only notes alive during at least one of these eras (paths); undated notes are hidden then. */
  eraFilter?: string[];
}

/** A city about as tall as it is wide reads like a tower; keep it lower than its footprint. */
export function strataHeightFor(positions: Iterable<{ x: number; y: number }>): number {
  const xs: number[] = [];
  const zs: number[] = [];
  for (const p of positions) {
    xs.push(p.x);
    zs.push(p.y);
  }
  if (!xs.length) return STRATA_HEIGHT;
  const core = coreExtent(xs, zs);
  const span = Math.max(core.maxX - core.minX, core.maxZ - core.minZ);
  return Math.round(Math.min(900, Math.max(160, span * 0.45)));
}

/** The 2nd–98th percentile box: the city proper, ignoring a few far-flung outskirts. */
export function coreExtent(xs: number[], zs: number[]): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const q = (arr: ArrayLike<number>, f: number) => arr[Math.min(arr.length - 1, Math.max(0, Math.floor(f * (arr.length - 1))))];
  const sx = Float64Array.from(xs).sort();
  const sz = Float64Array.from(zs).sort();
  const lo = xs.length > 50 ? 0.02 : 0;
  const hi = xs.length > 50 ? 0.98 : 1;
  return { minX: q(sx, lo), maxX: q(sx, hi), minZ: q(sz, lo), maxZ: q(sz, hi) };
}

/**
 * Time <-> height, piecewise over the top-level eras: each era's height is proportional to its
 * length in years, and gaps between eras take no room.
 */
export function timeScale(spans: Array<{ from: number; to: number }>, height = STRATA_HEIGHT): {
  ordinalToY: (o: number) => number;
  yToOrdinal: (y: number) => number;
} {
  const totalLen = spans.reduce((s, e) => s + (e.to - e.from + 1), 0) || 1;
  const ordinalToY = (o: number): number => {
    if (!spans.length) return 0;
    let y = 0;
    for (const s of spans) {
      const len = s.to - s.from + 1;
      const h = (len / totalLen) * height;
      if (o < s.from) return y;
      if (o <= s.to) return y + ((o - s.from) / len) * h;
      y += h;
    }
    return height;
  };
  const yToOrdinal = (yIn: number): number => {
    if (!spans.length) return 0;
    const yy = Math.max(0, Math.min(height, yIn));
    let y = 0;
    for (const s of spans) {
      const len = s.to - s.from + 1;
      const h = (len / totalLen) * height;
      if (yy <= y + h) return Math.round(s.from + ((yy - y) / h) * len);
      y += h;
    }
    return spans[spans.length - 1].to;
  };
  return { ordinalToY, yToOrdinal };
}

/** What the worker sends back: the model without its functions. */
export type StrataModelData = Omit<StrataModel, 'ordinalToY' | 'yToOrdinal'>;

export function toModelData(m: StrataModel): StrataModelData {
  const { ordinalToY: _a, yToOrdinal: _b, ...data } = m;
  return data;
}

export function hydrateModel(d: StrataModelData): StrataModel {
  return { ...d, ...timeScale(d.spans, d.height) };
}

/** Keep only known shapes under short group ids (vault config and the Sync host are inputs). */
export function sanitizeStrataShapes(raw: unknown): Record<string, StrataShape> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, StrataShape> = {};
  let n = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (n >= 200) break;
    if (typeof k !== 'string' || !k || k.length > 100) continue;
    if (typeof v !== 'string' || !(STRATA_SHAPES as string[]).includes(v)) continue;
    out[k] = v as StrataShape;
    n++;
  }
  return Object.keys(out).length ? out : undefined;
}

export function hexToRgb(
  hex: string | undefined,
  fallback: [number, number, number] = [0.43, 0.65, 0.62]
): [number, number, number] {
  if (!hex) return fallback;
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex.trim());
  if (!m) return fallback;
  let h = m[1];
  if (h.length === 3)
    h = h
      .split('')
      .map((c) => c + c)
      .join('');
  const n = parseInt(h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

/**
 * Build the city. `positions` are layout positions (graph space); `colors` are node-graph group
 * colours. Notes without a position are skipped (the layout places them first).
 */
export function buildStrataModel(
  index: ChronologyIndex,
  positions: Map<string, { x: number; y: number }>,
  colors: Map<string, string | undefined>,
  opts: StrataModelOptions = {}
): StrataModel {
  const depth = opts.depth ?? 0;
  const top = erasAtDepth(index, 0);
  const eras = erasAtDepth(index, depth);
  const hasTimeline = top.length > 0 && index.timelineStart !== null && index.timelineEnd !== null;

  const spans = top.map((e) => ({ from: e.from, to: e.to }));
  const height = opts.height ?? STRATA_HEIGHT;
  const { ordinalToY, yToOrdinal } = timeScale(spans, height);

  const eraPlanes: StrataEraPlane[] = index.eras
    .filter((e) => Number.isFinite(e.from))
    .map((e) => ({
      name: e.name,
      path: e.path,
      y0: ordinalToY(e.from),
      y1: ordinalToY(e.to + 1),
      depth: e.depth,
      startYear: e.startYear,
      endYear: e.endYear,
    }));

  const buildings: StrataBuilding[] = [];
  // Growable typed buffers (a million-segment city would otherwise sit in JS arrays twice over).
  let seg = new Float32Array(1 << 16);
  let segB = new Uint32Array(1 << 13);
  let segN = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const hollowLimit = opts.hollowUpToEra ?? null;

  const pushSeg = (
    b: number,
    x: number,
    z: number,
    y0: number,
    h: number,
    c: [number, number, number],
    flags: number
  ) => {
    if (segN >= segB.length) {
      const nb = new Uint32Array(segB.length * 2);
      nb.set(segB);
      segB = nb;
      const ns = new Float32Array(seg.length * 2);
      ns.set(seg);
      seg = ns;
    }
    const o = segN * SEGMENT_STRIDE;
    seg[o] = x;
    seg[o + 1] = z;
    seg[o + 2] = y0;
    seg[o + 3] = Math.max(h, 0.05);
    seg[o + 4] = c[0];
    seg[o + 5] = c[1];
    seg[o + 6] = c[2];
    seg[o + 7] = flags;
    segB[segN++] = b;
  };
  // Era bounds at the chosen level, sorted, and their heights computed once.
  const eraList = eras
    .map((e, i) => ({ e, i, y0: ordinalToY(e.from), y1: ordinalToY(e.to + 1) }))
    .sort((a, b) => a.e.from - b.e.from);

  const filterSpans = (opts.eraFilter ?? [])
    .map((p) => index.eras.find((e) => e.path === p))
    .filter((e): e is NonNullable<typeof e> => Boolean(e) && Number.isFinite(e!.from))
    .map((e) => [e.from, e.to] as const);
  const filtering = (opts.eraFilter?.length ?? 0) > 0;

  for (const n of index.notes.values()) {
    if (n.kind !== 'note') continue;
    const p = positions.get(n.path);
    if (!p) continue;
    const dated = isDated(n);
    if (!dated && (!opts.showStragglers || filtering)) continue;
    if (filtering && dated && hasTimeline) {
      const f0 = n.from ?? index.timelineStart!;
      const f1 = effectiveEnd(n, index) ?? index.timelineEnd!;
      if (!filterSpans.some(([a, b]) => f0 <= b && f1 >= a)) continue;
    }
    const color = hexToRgb(colors.get(n.path));
    const bIndex = buildings.length;
    const first = segN;
    let y0 = 0;
    let y1 = STRAGGLER_HEIGHT;
    if (!dated || !hasTimeline) {
      pushSeg(bIndex, p.x, p.y, 0, STRAGGLER_HEIGHT, color, SEG_STRAGGLER | SEG_LID_TOP | SEG_LID_BOTTOM);
    } else {
      const from = n.from ?? index.timelineStart!;
      const end = effectiveEnd(n, index) ?? index.timelineEnd!;
      y0 = ordinalToY(from);
      y1 = ordinalToY(end + 1);
      // Same result as eraState() per era, but one sweep: eras overlapping the lifespan, filled when
      // a milestone (or milestone range) touches the era.
      const ms = n.milestones
        .filter((m) => m.at !== null)
        .map((m) => [m.at!, m.atEnd ?? m.at!] as const);
      const parts: Array<{
        e: (typeof eras)[number];
        i: number;
        state: 'filled' | 'hollow';
        y0: number;
        y1: number;
      }> = [];
      for (const er of eraList) {
        if (er.e.from > end || er.e.to < from) continue;
        let filled = false;
        for (const [a, b] of ms)
          if (a <= er.e.to && b >= er.e.from) {
            filled = true;
            break;
          }
        parts.push({ e: er.e, i: er.i, state: filled ? 'filled' : 'hollow', y0: er.y0, y1: er.y1 });
      }
      if (!parts.length) {
        // Lives outside every era at this level (e.g. between nested eras): one plain segment.
        pushSeg(
          bIndex,
          p.x,
          p.y,
          y0,
          y1 - y0,
          color,
          (n.to === null ? SEG_OPEN_TOP : SEG_CAPPED) | segmentFilledFlag(n, from, end)
        );
      } else {
        // "Only show gaps up to the selected era": later hollow parts aren't drawn.
        const shown = parts.filter((part) => !(part.state === 'hollow' && hollowLimit !== null && part.i > hollowLimit));
        shown.forEach((part, k) => {
          const s0 = Math.max(y0, part.y0);
          const s1 = Math.min(y1, part.y1);
          if (s1 <= s0) return;
          const filled = part.state === 'filled';
          let flags = filled ? SEG_FILLED : 0;
          const last = k === shown.length - 1;
          if (last) flags |= n.to === null ? SEG_OPEN_TOP : SEG_CAPPED;
          const above = shown[k + 1];
          const below = shown[k - 1];
          if (filled && (last ? n.to !== null : above.state !== 'filled' || above.y0 > part.y1)) flags |= SEG_LID_TOP;
          if (filled && (!below || below.state !== 'filled' || below.y1 < part.y0)) flags |= SEG_LID_BOTTOM;
          pushSeg(bIndex, p.x, p.y, s0, s1 - s0, color, flags);
        });
      }
    }
    const count = segN - first;
    if (!count) continue;
    buildings.push({
      path: n.path,
      name: n.name,
      x: p.x,
      z: p.y,
      color,
      firstSegment: first,
      segmentCount: count,
      y0,
      y1,
      dated,
    });
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.y);
    maxZ = Math.max(maxZ, p.y);
  }

  const segments = seg.slice(0, segN * SEGMENT_STRIDE);
  const segmentBuilding = segB.slice(0, segN);
  const chunkSize = opts.chunkSize ?? 120;
  // Bucket segments into chunks with a counting sort (no per-segment arrays).
  const cellOf = new Array<string>(segN);
  const counts = new Map<string, number>();
  for (let i = 0; i < segN; i++) {
    const key = chunkKey(
      Math.floor(segments[i * SEGMENT_STRIDE] / chunkSize),
      Math.floor(segments[i * SEGMENT_STRIDE + 1] / chunkSize)
    );
    cellOf[i] = key;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const chunks = new Map<string, Uint32Array>();
  const fillAt = new Map<string, number>();
  for (const [k, c] of counts) {
    chunks.set(k, new Uint32Array(c));
    fillAt.set(k, 0);
  }
  for (let i = 0; i < segN; i++) {
    const k = cellOf[i];
    const at = fillAt.get(k)!;
    chunks.get(k)![at] = i;
    fillAt.set(k, at + 1);
  }

  if (!buildings.length) {
    minX = minZ = -50;
    maxX = maxZ = 50;
  }
  return {
    buildings,
    segments,
    segmentBuilding,
    segmentCount: segmentBuilding.length,
    eraPlanes,
    bounds: { minX, maxX, minZ, maxZ },
    core: buildings.length ? coreExtent(buildings.map((b) => b.x), buildings.map((b) => b.z)) : { minX, maxX, minZ, maxZ },
    ordinalToY,
    yToOrdinal,
    chunkSize,
    chunks,
    hasTimeline,
    height,
    spans,
    buildingLinks: Float32Array.from(buildings.map((b) => opts.linkNorms?.get(b.path) ?? 0)),
    buildingShape: Uint8Array.from(
      buildings.map((b) => Math.max(0, STRATA_SHAPES.indexOf(opts.shapes?.get(b.path) ?? 'square')))
    ),
  };
}

function segmentFilledFlag(n: ChronoNote, from: number, to: number): number {
  return n.milestones.some((m) => m.at !== null && m.at <= to && (m.atEnd ?? m.at) >= from)
    ? SEG_FILLED
    : 0;
}

/**
 * Pick which segments to draw as geometry: whole chunks nearest the camera target first, until the
 * instance budget is used. Everything else is left to the point cloud.
 */
export function selectNearSegments(
  model: StrataModel,
  focus: { x: number; z: number },
  radius: number,
  budget: number
): { indices: Uint32Array; count: number; radiusUsed: number; chunkKeys: string[] } {
  const cs = model.chunkSize;
  const cx0 = Math.floor(focus.x / cs);
  const cz0 = Math.floor(focus.z / cs);
  const r = Math.ceil(radius / cs);
  const candidates: Array<{ d: number; seg: Uint32Array; key: string }> = [];
  for (let dx = -r; dx <= r; dx++) {
    for (let dz = -r; dz <= r; dz++) {
      const key = chunkKey(cx0 + dx, cz0 + dz);
      const segs = model.chunks.get(key);
      if (!segs) continue;
      // Distance from focus to the chunk's nearest point.
      const nx = Math.max((cx0 + dx) * cs, Math.min(focus.x, (cx0 + dx + 1) * cs));
      const nz = Math.max((cz0 + dz) * cs, Math.min(focus.z, (cz0 + dz + 1) * cs));
      const d = Math.hypot(nx - focus.x, nz - focus.z);
      if (d <= radius) candidates.push({ d, seg: segs, key });
    }
  }
  candidates.sort((a, b) => a.d - b.d);
  const out = new Uint32Array(
    Math.min(
      budget,
      candidates.reduce((s, c) => s + c.seg.length, 0)
    )
  );
  let n = 0;
  let radiusUsed = 0;
  const chunkKeys: string[] = [];
  for (const c of candidates) {
    if (n + c.seg.length > budget) break;
    out.set(c.seg, n);
    n += c.seg.length;
    radiusUsed = c.d;
    chunkKeys.push(c.key);
  }
  return {
    indices: out,
    count: n,
    radiusUsed: n ? Math.max(radiusUsed + cs * 0.5, 1) : 0,
    chunkKeys,
  };
}

/**
 * Points for the far-away point cloud: each segment becomes a short column of points (more for
 * taller segments), capped by a global budget so huge vaults stay drawable.
 * Returns xyz, rgb and flags per point.
 */
export function buildPointCloud(
  model: StrataModel,
  budget = 1_500_000,
  spacing = 10
): {
  positions: Float32Array;
  colors: Float32Array;
  flags: Float32Array;
  count: number;
} {
  const n = model.segmentCount;
  let wanted = 0;
  for (let i = 0; i < n; i++)
    wanted += 1 + Math.floor(model.segments[i * SEGMENT_STRIDE + 3] / spacing);
  const scale = wanted > budget ? budget / wanted : 1;
  const positions = new Float32Array(Math.min(wanted, budget) * 3 + 3);
  const colors = new Float32Array(positions.length);
  const flags = new Float32Array(positions.length / 3);
  let p = 0;
  let carry = 0;
  // Visit segments in a scattered order (a stride coprime with n), so any prefix of the points is
  // an even sample of the whole city: lower Detail just draws fewer of them.
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  let stride = 7919;
  while (n > 1 && gcd(stride, n) !== 1) stride += 2;
  for (let k0 = 0; k0 < n && p < flags.length - 1; k0++) {
    const i = n > 1 ? (k0 * stride) % n : k0;
    const o = i * SEGMENT_STRIDE;
    const h = model.segments[o + 3];
    carry += (1 + Math.floor(h / spacing)) * scale;
    const k = Math.floor(carry);
    carry -= k;
    for (let j = 0; j < k && p < flags.length - 1; j++) {
      positions[p * 3] = model.segments[o];
      positions[p * 3 + 1] = model.segments[o + 2] + ((j + 0.5) / k) * h;
      positions[p * 3 + 2] = model.segments[o + 1];
      colors[p * 3] = model.segments[o + 4];
      colors[p * 3 + 1] = model.segments[o + 5];
      colors[p * 3 + 2] = model.segments[o + 6];
      flags[p] = model.segments[o + 7];
      p++;
    }
  }
  return { positions, colors, flags, count: p };
}

/** Find the building whose column contains the point (for clicks on the ground plane projection). */
export function buildingAt(
  model: StrataModel,
  x: number,
  z: number,
  maxDist = BUILDING_SIZE
): StrataBuilding | null {
  let best: StrataBuilding | null = null;
  let bestD = maxDist;
  const cs = model.chunkSize;
  const seen = new Set<number>();
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const segs = model.chunks.get(chunkKey(Math.floor(x / cs) + dx, Math.floor(z / cs) + dz));
      if (!segs) continue;
      for (const s of segs) {
        const b = model.segmentBuilding[s];
        if (seen.has(b)) continue;
        seen.add(b);
        const bd = model.buildings[b];
        const d = Math.hypot(bd.x - x, bd.z - z);
        if (d < bestD) {
          bestD = d;
          best = bd;
        }
      }
    }
  }
  return best;
}

/** The milestone a building has at a height (for hover cards and double-click). */
export function milestoneAtHeight(model: StrataModel, note: ChronoNote, y: number) {
  const ordinal = model.yToOrdinal(y);
  let best: ChronoNote['milestones'][number] | null = null;
  for (const m of note.milestones) {
    if (m.at === null) continue;
    if (m.at <= ordinal && (!best || m.at >= best.at!)) best = m;
  }
  return best ?? note.milestones.find((m) => m.at !== null) ?? null;
}
