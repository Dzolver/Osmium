/**
 * Degree- and size-aware force parameters for the note graph.
 *
 * Why: with one fixed link strength, a hub note with dozens of links pulls every neighbour
 * into a tight clump that no slider can undo. Following the classic Fruchterman/d3 approach,
 * links into busy nodes pull more weakly, hubs get longer links and push harder, and the
 * overall repulsion grows with vault size so large graphs breathe instead of collapsing.
 */

export interface DegreeInfo {
  degree: number;
}

/** Link pull: weaker when either end is a busy hub (d3's default 1/min(deg) idea, softened). */
export function linkStrengthFor(source: DegreeInfo, target: DegreeInfo): number {
  const minDeg = Math.max(1, Math.min(source.degree, target.degree));
  return Math.min(0.7, 0.85 / Math.sqrt(minDeg));
}

/** Link length: hubs get more room so their neighbours fan out around them. */
export function linkDistanceFor(base: number, source: DegreeInfo, target: DegreeInfo): number {
  const maxDeg = Math.max(1, source.degree, target.degree);
  return base * (1 + 0.22 * Math.sqrt(maxDeg - 1));
}

/** Repulsion: scales with the slider, the node's own degree, and (gently) the graph size. */
export function chargeStrengthFor(repel: number, node: DegreeInfo, nodeCount: number): number {
  const sizeScale = Math.min(2.2, Math.max(1, Math.sqrt(nodeCount / 60)));
  const hubScale = 1 + Math.min(1.5, Math.sqrt(Math.max(0, node.degree - 1)) * 0.18);
  return -repel * sizeScale * hubScale;
}

/** Centering pull weakens for big graphs so they can spread out. */
export function centerStrengthFor(centerSetting: number, nodeCount: number): number {
  const shrink = Math.min(1, Math.max(0.35, Math.sqrt(60 / Math.max(1, nodeCount))));
  return centerSetting * 0.25 * shrink;
}

/** Visual radius used for drawing, picking and collisions. */
/** `sizeByLinks` scales how much a node grows with its link count (0 = uniform, 1 = default). */
export function nodeRadiusFor(nodeSize: number, node: DegreeInfo, sizeByLinks = 1): number {
  return nodeSize + Math.min(8 * sizeByLinks, node.degree * 0.55 * sizeByLinks);
}

export interface PickableNode extends DegreeInfo {
  x: number;
  y: number;
}

/**
 * Nearest-node picking: in dense clusters the old "first node whose circle contains the
 * pointer" logic often grabbed a node underneath. Pick the closest centre instead, within the
 * node radius plus a small screen-space tolerance (so tiny nodes stay grabbable when zoomed out).
 */
export function pickNearestNode<T extends PickableNode>(
  nodes: readonly T[],
  wx: number,
  wy: number,
  nodeSize: number,
  zoom: number,
  isVisible: (n: T) => boolean = () => true,
  tolerancePx = 6,
  sizeByLinks = 1
): T | null {
  let best: T | null = null;
  let bestScore = Infinity;
  const tol = tolerancePx / Math.max(0.05, zoom);
  for (const n of nodes) {
    if (!isVisible(n)) continue;
    const r = nodeRadiusFor(nodeSize, n, sizeByLinks) + tol;
    const dx = wx - n.x;
    const dy = wy - n.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > r * r) continue;
    // Normalise by radius so a small node right under the cursor beats a big neighbour's edge.
    const score = Math.sqrt(d2) / r;
    if (score < bestScore) {
      bestScore = score;
      best = n;
    }
  }
  return best;
}

/** Link width in world units that never drops below `minPx` on screen. */
export function linkWorldWidth(thickness: number, zoom: number, minPx = 1.15): number {
  const z = Math.max(0.05, zoom);
  return Math.max(thickness / Math.sqrt(z), minPx / z);
}

/**
 * Auto-pan speed (screen px per frame) when dragging a node near the panel edge, so nodes can
 * be dragged beyond the visible area instead of getting stuck at the border.
 */
export function edgePanVelocity(pos: number, size: number, margin = 48, maxSpeed = 14): number {
  if (size <= margin * 2) return 0;
  if (pos < margin) return Math.min(maxSpeed, ((margin - pos) / margin) * maxSpeed);
  if (pos > size - margin) return -Math.min(maxSpeed, ((pos - (size - margin)) / margin) * maxSpeed);
  return 0;
}
