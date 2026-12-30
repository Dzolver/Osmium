import { describe, expect, it } from 'vitest';
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationNodeDatum,
} from 'd3-force';
import {
  centerStrengthFor,
  chargeStrengthFor,
  edgePanVelocity,
  linkDistanceFor,
  linkStrengthFor,
  linkWorldWidth,
  nodeRadiusFor,
  pickNearestNode,
} from '../src/shared/graph/layoutForces';

interface N extends SimulationNodeDatum {
  id: string;
  degree: number;
  x: number;
  y: number;
}

/** A dense, hub-heavy world: 3 hubs, each linked to ~25 notes that also interlink. */
function buildGraph() {
  const nodes: N[] = [];
  const links: Array<{ source: string; target: string }> = [];
  for (let h = 0; h < 3; h++) nodes.push({ id: `hub${h}`, degree: 0, x: 0, y: 0 });
  for (let i = 0; i < 75; i++) {
    nodes.push({ id: `n${i}`, degree: 0, x: 0, y: 0 });
    links.push({ source: `hub${i % 3}`, target: `n${i}` });
    if (i % 2 === 0) links.push({ source: `hub${(i + 1) % 3}`, target: `n${i}` });
    if (i > 0) links.push({ source: `n${i}`, target: `n${i - 1}` });
    if (i > 5) links.push({ source: `n${i}`, target: `n${i - 5}` });
  }
  const deg = new Map<string, number>();
  for (const l of links) {
    deg.set(l.source, (deg.get(l.source) ?? 0) + 1);
    deg.set(l.target, (deg.get(l.target) ?? 0) + 1);
  }
  nodes.forEach((n, i) => {
    n.degree = deg.get(n.id) ?? 0;
    const a = i * 2.399963;
    n.x = Math.cos(a) * Math.sqrt(i) * 10;
    n.y = Math.sin(a) * Math.sqrt(i) * 10;
  });
  return { nodes, links };
}

/** Median distance from each node to its nearest neighbour: low = clumped. */
function medianNearest(nodes: N[]): number {
  const d = nodes.map((a) =>
    Math.min(...nodes.filter((b) => b !== a).map((b) => Math.hypot(a.x - b.x, a.y - b.y)))
  );
  d.sort((x, y) => x - y);
  return d[Math.floor(d.length / 2)];
}

const SETTINGS = { repelStrength: 180, linkDistance: 70, centerStrength: 0.5, nodeSize: 6 };

function run(useNew: boolean) {
  const { nodes, links } = buildGraph();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const sim = forceSimulation<N>(nodes).stop();
  const link = forceLink<N, { source: string | N; target: string | N }>(links).id((d) => d.id);
  if (useNew) {
    link
      .distance((l) => linkDistanceFor(SETTINGS.linkDistance, l.source as N, l.target as N))
      .strength((l) => linkStrengthFor(l.source as N, l.target as N));
    sim
      .force('charge', forceManyBody<N>().strength((d) => chargeStrengthFor(SETTINGS.repelStrength, d, nodes.length)).theta(0.85))
      .force('x', forceX<N>(0).strength(centerStrengthFor(SETTINGS.centerStrength, nodes.length)))
      .force('y', forceY<N>(0).strength(centerStrengthFor(SETTINGS.centerStrength, nodes.length)))
      .force('collide', forceCollide<N>().radius((d) => nodeRadiusFor(SETTINGS.nodeSize, d) + 6).strength(0.85).iterations(2));
  } else {
    // Nebulore <= 0.8.1
    link.distance(SETTINGS.linkDistance).strength(0.48);
    sim
      .force('charge', forceManyBody<N>().strength(-SETTINGS.repelStrength))
      .force('x', forceX<N>(0).strength(SETTINGS.centerStrength * 0.25))
      .force('y', forceY<N>(0).strength(SETTINGS.centerStrength * 0.25))
      .force('collide', forceCollide<N>().radius((d) => SETTINGS.nodeSize + Math.min(8, d.degree * 0.7) + 4));
  }
  sim.force('link', link).force('center', forceCenter(0, 0).strength(0.045));
  for (let i = 0; i < 400; i++) sim.tick();
  void byId;
  return medianNearest(nodes);
}

describe('graph layout forces', () => {
  it('spreads a dense hub-heavy graph out noticeably more than the old fixed forces', () => {
    const before = run(false);
    const after = run(true);
    console.log(`median nearest-neighbour spacing: old ${before.toFixed(1)} -> new ${after.toFixed(1)}`);
    expect(after).toBeGreaterThan(before * 1.25);
  });

  it('weakens links into hubs and lengthens them', () => {
    expect(linkStrengthFor({ degree: 1 }, { degree: 1 })).toBeGreaterThan(linkStrengthFor({ degree: 30 }, { degree: 25 }));
    expect(linkDistanceFor(60, { degree: 1 }, { degree: 30 })).toBeGreaterThan(linkDistanceFor(60, { degree: 1 }, { degree: 1 }));
    expect(linkDistanceFor(60, { degree: 1 }, { degree: 1 })).toBe(60);
  });

  it('picks the nearest node in a crowded spot, not the first overlapping one', () => {
    const nodes = [
      { id: 'big', x: 0, y: 0, degree: 20 },
      { id: 'small', x: 9, y: 0, degree: 1 },
    ];
    expect(pickNearestNode(nodes, 8, 0, 6, 1)?.id).toBe('small');
    expect(pickNearestNode(nodes, -2, 0, 6, 1)?.id).toBe('big');
    expect(pickNearestNode(nodes, 200, 200, 6, 1)).toBeNull();
  });

  it('keeps links at least ~1px wide on screen at any zoom', () => {
    for (const zoom of [0.15, 0.5, 1, 3]) {
      expect(linkWorldWidth(0.5, zoom) * zoom).toBeGreaterThanOrEqual(1.15 - 1e-9);
    }
  });

  it('auto-pans only near the panel edges', () => {
    expect(edgePanVelocity(10, 800)).toBeGreaterThan(0);
    expect(edgePanVelocity(790, 800)).toBeLessThan(0);
    expect(edgePanVelocity(400, 800)).toBe(0);
  });
});
