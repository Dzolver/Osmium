/**
 * The heavy half of Strata (layout + city model), run in a Web Worker so the UI never freezes, even
 * at hundreds of thousands of notes. Also callable directly (fallback when workers aren't available).
 */
import type {
  ChronoMilestone,
  ChronoNote,
  ChronologyIndex,
} from '../../../shared/chronology/chronology';
import { layoutSignature, layoutStrata } from '../../../shared/strata/strataLayout';
import {
  buildPointCloud,
  strataHeightFor,
  degreeNorms,
  buildStrataModel,
  toModelData,
  type StrataModelData,
  type StrataShape,
} from '../../../shared/strata/strataModel';
import type { StrataLayoutFile } from '../../../shared/strata/strataLayoutFile';

export interface StrataComputeRequest {
  id: number;
  index: ChronologyIndex;
  /** Notes that stand in the city (dated notes, plus undated ones when stragglers are shown). */
  nodes: string[];
  links: Array<[string, string]>;
  previous: StrataLayoutFile | null;
  /** Use `previous` as is, even if notes or links changed (guests use the host's layout). */
  frozen: boolean;
  /** Extra fixed positions (graph pins, buildings placed by hand). */
  pinned: Record<string, [number, number]>;
  colors: Map<string, string | undefined>;
  shapes: Map<string, StrataShape>;
  depth: number;
  showStragglers: boolean;
  hollowUpToEra: number | null;
  /** Era paths to show (empty: all). */
  eraFilter: string[];
  pointBudget: number;
}

export interface StrataComputeResult {
  id: number;
  model: StrataModelData;
  points: { positions: Float32Array; colors: Float32Array; flags: Float32Array; count: number };
  /** A new layout to save (null when the saved one still fits). */
  layout: StrataLayoutFile | null;
  timings: { layout: number; model: number; points: number };
}

export type StrataComputeProgress = { id: number; progress: number; stage: 'layout' | 'model' };

/**
 * Only what the city needs from the chronology index. Copying the full index (every milestone's
 * metrics, relations and links) into the worker blocks the page for seconds on huge vaults.
 */
export function slimIndexForStrata(index: ChronologyIndex): ChronologyIndex {
  const notes = new Map<string, ChronoNote>();
  for (const [k, n] of index.notes) {
    if (n.kind !== 'note') continue;
    notes.set(k, {
      path: n.path,
      name: n.name,
      kind: n.kind,
      from: n.from,
      to: n.to,
      milestones: n.milestones
        .filter((m) => m.at !== null)
        .map((m) => ({ at: m.at, atEnd: m.atEnd }) as ChronoMilestone),
    } as ChronoNote);
  }
  return { ...index, notes, events: [], metrics: new Map() };
}

export function computeStrata(
  req: StrataComputeRequest,
  onProgress?: (p: StrataComputeProgress) => void
): StrataComputeResult {
  const t0 = performance.now();
  const signature = layoutSignature(req.nodes, req.links);
  let positions = req.previous?.positions ?? {};
  let layout: StrataLayoutFile | null = null;
  const missing = req.nodes.some((n) => !positions[n]);
  const pinnedKeys = Object.keys(req.pinned);
  if (!req.frozen && (!req.previous || req.previous.signature !== signature || missing)) {
    const previous: Record<string, [number, number]> = { ...positions, ...req.pinned };
    const res = layoutStrata(
      { nodes: req.nodes, links: req.links, previous, pinned: pinnedKeys },
      { onProgress: (p) => onProgress?.({ id: req.id, progress: p, stage: 'layout' }) }
    );
    positions = res.positions;
    layout = { version: 1, signature, positions };
  } else if (req.frozen && missing) {
    // A guest seeing notes the host's layout doesn't have yet: place them for now, don't save.
    const res = layoutStrata(
      { nodes: req.nodes, links: req.links, previous: positions, pinned: Object.keys(positions) },
      { ticks: 0 }
    );
    positions = res.positions;
  }
  const t1 = performance.now();
  // Link weight per note (unique neighbours), on the same scale the layout used for spacing.
  const at = new Map(req.nodes.map((p, i) => [p, i]));
  const deg = new Uint32Array(req.nodes.length);
  const seen = new Set<string>();
  for (const [a, b] of req.links) {
    const i = at.get(a);
    const j = at.get(b);
    if (i === undefined || j === undefined || i === j) continue;
    const key = i < j ? `${i}:${j}` : `${j}:${i}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deg[i]++;
    deg[j]++;
  }
  const norms = degreeNorms(deg);
  const linkNorms = new Map(req.nodes.map((p, i) => [p, norms[i]]));
  onProgress?.({ id: req.id, progress: 0, stage: 'model' });
  const posMap = new Map<string, { x: number; y: number }>();
  for (const n of req.nodes) {
    const p = positions[n];
    if (p) posMap.set(n, { x: p[0], y: p[1] });
  }
  const model = buildStrataModel(req.index, posMap, req.colors, {
    depth: req.depth,
    showStragglers: req.showStragglers,
    hollowUpToEra: req.hollowUpToEra,
    shapes: req.shapes,
    height: strataHeightFor(posMap.values()),
    linkNorms,
    eraFilter: req.eraFilter,
  });
  const t2 = performance.now();
  const points = buildPointCloud(model, req.pointBudget);
  const t3 = performance.now();
  return {
    id: req.id,
    model: toModelData(model),
    points,
    layout,
    timings: { layout: t1 - t0, model: t2 - t1, points: t3 - t2 },
  };
}

/** Buffers to hand over without copying. */
export function transferables(r: StrataComputeResult): Transferable[] {
  const list: ArrayBuffer[] = [
    r.model.segments.buffer as ArrayBuffer,
    r.model.segmentBuilding.buffer as ArrayBuffer,
    r.model.buildingShape.buffer as ArrayBuffer,
    r.model.buildingLinks.buffer as ArrayBuffer,
    r.points.positions.buffer as ArrayBuffer,
    r.points.colors.buffer as ArrayBuffer,
    r.points.flags.buffer as ArrayBuffer,
  ];
  for (const c of r.model.chunks.values()) list.push(c.buffer as ArrayBuffer);
  return Array.from(new Set(list));
}
