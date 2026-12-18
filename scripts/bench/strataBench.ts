/**
 * Strata stress benchmark (layout, city model, point cloud, LOD selection) on synthetic worlds.
 * Run: npm run bench:strata -- 20000x30,100000x30   (notes x eras, comma-separated)
 */
import { buildChronology, normalizeCalendar } from '../../src/shared/chronology/chronology';
import {
  buildPointCloud,
  buildStrataModel,
  selectNearSegments,
} from '../../src/shared/strata/strataModel';
import { layoutStrata } from '../../src/shared/strata/strataLayout';
import { synthWorld } from '../../tests/helpers/strataSynth';

const cal = normalizeCalendar({ monthsPerYear: 12, daysPerMonth: 30 });
const cases = (process.argv[2] ?? '2000x10,20000x30,100000x30,100000x100,200000x50')
  .split(',')
  .map((c) => c.split('x').map(Number));
const t = () => performance.now();
for (const [n, e] of cases) {
  const w = synthWorld(n, e, { milestones: 4, nested: e <= 30 ? 2 : 0 });
  let a = t();
  const idx = buildChronology(w.sources, cal);
  const tIndex = t() - a;
  a = t();
  const lay = layoutStrata({ nodes: w.notePaths, links: w.links });
  const tLayout = t() - a;
  a = t();
  const relay = layoutStrata({
    nodes: [...w.notePaths, 'x/new.md'],
    links: w.links,
    previous: lay.positions,
  });
  const tRelayout = t() - a;
  // Overlap: share of buildings whose nearest neighbour is closer than a footprint.
  const pts = Object.values(lay.positions);
  const g = new Map<string, number[]>();
  for (let i = 0; i < pts.length; i++) {
    const k = `${Math.floor(pts[i][0] / 6)},${Math.floor(pts[i][1] / 6)}`;
    (g.get(k) ?? g.set(k, []).get(k)!).push(i);
  }
  let overlapping = 0;
  for (let i = 0; i < pts.length; i++) {
    const cx = Math.floor(pts[i][0] / 6),
      cy = Math.floor(pts[i][1] / 6);
    let hit = false;
    for (let dx = -1; dx <= 1 && !hit; dx++)
      for (let dy = -1; dy <= 1 && !hit; dy++)
        for (const j of g.get(`${cx + dx},${cy + dy}`) ?? [])
          if (j !== i && Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) < 6) {
            hit = true;
            break;
          }
    if (hit) overlapping++;
  }
  const pos = new Map(Object.entries(lay.positions).map(([k, v]) => [k, { x: v[0], y: v[1] }]));
  a = t();
  const m = buildStrataModel(idx, pos, new Map(), { depth: e <= 30 ? 1 : 0 });
  const tModel = t() - a;
  a = t();
  const pc = buildPointCloud(m, 1_500_000);
  const tPc = t() - a;
  const cx = (m.bounds.minX + m.bounds.maxX) / 2;
  const cz = (m.bounds.minZ + m.bounds.maxZ) / 2;
  a = t();
  let near = 0;
  for (let i = 0; i < 20; i++)
    near = selectNearSegments(m, { x: cx + i * 37, z: cz }, 800, 80_000).count;
  const tNear = (t() - a) / 20;
  const mem = process.memoryUsage().heapUsed / 1e6;
  console.log(
    JSON.stringify({
      notes: n,
      eras: e,
      segments: m.segmentCount,
      chunks: m.chunks.size,
      extent: Math.round(m.bounds.maxX - m.bounds.minX),
      points: pc.count,
      nearSegs: near,
      ms: {
        index: Math.round(tIndex),
        layout: Math.round(tLayout),
        layoutTicks: lay.ticks,
        relayout: Math.round(tRelayout),
        relayoutTicks: relay.ticks,
        model: Math.round(tModel),
        pointCloud: Math.round(tPc),
        nearSelect: +tNear.toFixed(2),
      },
      heapMB: Math.round(mem),
      overlapPct: +((overlapping / pts.length) * 100).toFixed(1),
    })
  );
}
