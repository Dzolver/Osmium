import { describe, expect, it } from 'vitest';
import {
  buildChronology,
  normalizeCalendar,
  type ChronoSourceNote,
} from '../src/shared/chronology/chronology';
import {
  buildPointCloud,
  buildStrataModel,
  buildingAt,
  hexToRgb,
  SEG_CAPPED,
  SEG_FILLED,
  SEG_OPEN_TOP,
  SEG_STRAGGLER,
  SEGMENT_STRIDE,
  selectNearSegments,
  STRATA_HEIGHT,
} from '../src/shared/strata/strataModel';
import { layoutSignature, layoutStrata } from '../src/shared/strata/strataLayout';
import { synthWorld } from './helpers/strataSynth';

const cal = normalizeCalendar({ monthsPerYear: 12, daysPerMonth: 30 });
const src = (
  path: string,
  tags: string[],
  frontmatter: Record<string, unknown>,
  body = ''
): ChronoSourceNote => ({
  path,
  title: path.replace(/^.*\//, '').replace(/\.md$/, ''),
  tags,
  frontmatter,
  body,
});

const world = () => [
  src('Eras/A.md', ['era'], { start: 0, end: 99 }),
  src('Eras/B.md', ['era'], { start: 100, end: 399 }),
  src('City.md', [], { start: 10 }, '@@ 50 | Founded\n\n@@ 350 | Rebuilt'),
  src('Fort.md', [], { start: 150, end: 200 }, '@@ 160 | Built'),
  src('Hollow.md', [], { start: 20 }, '@@ 30 | Started'),
  src('Loose.md', [], {}, 'nothing'),
];

function segs(model: ReturnType<typeof buildStrataModel>, path: string) {
  const b = model.buildings.find((x) => x.path === path)!;
  const out = [];
  for (let i = b.firstSegment; i < b.firstSegment + b.segmentCount; i++) {
    const o = i * SEGMENT_STRIDE;
    out.push({ y0: model.segments[o + 2], h: model.segments[o + 3], flags: model.segments[o + 7] });
  }
  return out;
}
import {
  insertMilestoneText,
  replaceMilestoneLine,
  safeNoteName,
  setFrontmatterField,
} from '../src/shared/strata/noteEdits';
import {
  coreExtent,
  sanitizeStrataShapes,
  SEG_LID_BOTTOM,
  SEG_LID_TOP,
  strataHeightFor,
} from '../src/shared/strata/strataModel';

describe('strata model', () => {
  const idx = buildChronology(world(), cal);
  const pos = new Map(
    ['City.md', 'Fort.md', 'Hollow.md', 'Loose.md'].map((p, i) => [p, { x: i * 20, y: 0 }])
  );
  const colors = new Map([['City.md', '#ff0000']]);

  it('scales era heights by length and maps time both ways', () => {
    const m = buildStrataModel(idx, pos, colors);
    const a = m.eraPlanes.find((e) => e.name === 'A')!;
    const b = m.eraPlanes.find((e) => e.name === 'B')!;
    expect(a.y0).toBe(0);
    expect(b.y1).toBeCloseTo(STRATA_HEIGHT, 3);
    expect((b.y1 - b.y0) / (a.y1 - a.y0)).toBeCloseTo(3, 2);
    const y = m.ordinalToY(idx.notes.get('Fort.md')!.from!);
    expect(Math.abs(m.yToOrdinal(y) - idx.notes.get('Fort.md')!.from!)).toBeLessThan(400);
  });

  it('splits buildings into filled and hollow era segments with open or capped tops', () => {
    const m = buildStrataModel(idx, pos, colors);
    const city = segs(m, 'City.md');
    expect(city).toHaveLength(2);
    expect(city.every((s) => s.flags & SEG_FILLED)).toBe(true);
    expect(city[1].flags & SEG_OPEN_TOP).toBeTruthy();
    const hollow = segs(m, 'Hollow.md');
    expect(hollow[0].flags & SEG_FILLED).toBeTruthy();
    expect(hollow[1].flags & SEG_FILLED).toBeFalsy();
    const fort = segs(m, 'Fort.md');
    expect(fort).toHaveLength(1);
    expect(fort[0].flags & SEG_CAPPED).toBeTruthy();
    // Suspended: starts mid-era, so it floats.
    expect(fort[0].y0).toBeGreaterThan(m.eraPlanes.find((e) => e.name === 'B')!.y0);
    expect(m.buildings.find((b) => b.path === 'City.md')!.color).toEqual(hexToRgb('#ff0000'));
  });

  it('shows stragglers only when asked, and limits hollow sections by era', () => {
    expect(buildStrataModel(idx, pos, colors).buildings.some((b) => b.path === 'Loose.md')).toBe(
      false
    );
    const withS = buildStrataModel(idx, pos, colors, { showStragglers: true });
    expect(segs(withS, 'Loose.md')[0].flags & SEG_STRAGGLER).toBeTruthy();
    const limited = buildStrataModel(idx, pos, colors, { hollowUpToEra: 0 });
    expect(segs(limited, 'Hollow.md')).toHaveLength(1);
  });

  it('picks nearby chunks within the budget and finds buildings by position', () => {
    const m = buildStrataModel(idx, pos, colors, { chunkSize: 15 });
    const near = selectNearSegments(m, { x: 0, z: 0 }, 1000, 2);
    expect(near.count).toBeLessThanOrEqual(2);
    expect(
      Array.from(near.indices.slice(0, near.count)).every((i) => m.segmentBuilding[i] === 0)
    ).toBe(true);
    expect(buildingAt(m, 21, 1)?.path).toBe('Fort.md');
    expect(buildingAt(m, 500, 500)).toBeNull();
  });

  it('builds a point cloud that respects its budget', () => {
    const m = buildStrataModel(idx, pos, colors);
    const pc = buildPointCloud(m, 10, 5);
    expect(pc.count).toBeLessThanOrEqual(10);
    expect(pc.count).toBeGreaterThan(0);
  });
});

describe('strata layout', () => {
  it('is deterministic, keeps pinned notes and keeps known notes close to where they were', () => {
    const w = synthWorld(300, 4);
    const a = layoutStrata({ nodes: w.notePaths, links: w.links });
    const b = layoutStrata({ nodes: w.notePaths, links: w.links });
    expect(a.positions).toEqual(b.positions);
    const pinned = w.notePaths[5];
    const more = [...w.notePaths, 'New/Linked.md', 'New/Alone.md'];
    const c = layoutStrata({
      nodes: more,
      links: [...w.links, ['New/Linked.md', w.notePaths[10]]],
      previous: a.positions,
      pinned: [pinned],
    });
    expect(c.positions[pinned]).toEqual(a.positions[pinned]);
    let drift = 0;
    for (const p of w.notePaths)
      drift += Math.hypot(
        c.positions[p][0] - a.positions[p][0],
        c.positions[p][1] - a.positions[p][1]
      );
    expect(drift / w.notePaths.length).toBeLessThan(20);
    const d = (p: string, q: string) =>
      Math.hypot(c.positions[p][0] - c.positions[q][0], c.positions[p][1] - c.positions[q][1]);
    // A linked new note lands near its neighbour; a loner lands on the outskirts.
    expect(d('New/Linked.md', w.notePaths[10])).toBeLessThan(80);
    let maxR = 0;
    for (const p of w.notePaths) maxR = Math.max(maxR, Math.hypot(...a.positions[p]));
    expect(Math.hypot(...c.positions['New/Alone.md'])).toBeGreaterThan(maxR * 0.8);
  });

  it('signature changes only when notes or links change', () => {
    const s1 = layoutSignature(['a', 'b'], [['a', 'b']]);
    expect(layoutSignature(['b', 'a'], [['b', 'a']])).toBe(s1);
    expect(layoutSignature(['a', 'b', 'c'], [['a', 'b']])).not.toBe(s1);
  });
});

describe('strata at scale', () => {
  it('builds a 20k-note, 30-era city quickly with bounded chunks and point cloud', () => {
    const w = synthWorld(20_000, 30, { milestones: 4 });
    const idx = buildChronology(w.sources, cal);
    const pos = new Map(
      w.notePaths.map((p, i) => [p, { x: (i % 150) * 12, y: Math.floor(i / 150) * 12 }])
    );
    const t0 = performance.now();
    const m = buildStrataModel(idx, pos, new Map());
    const ms = performance.now() - t0;
    expect(m.buildings).toHaveLength(20_000);
    expect(m.segmentCount).toBeGreaterThan(20_000 * 5);
    expect(ms).toBeLessThan(8000);
    const near = selectNearSegments(m, { x: 900, z: 800 }, 600, 60_000);
    expect(near.count).toBeLessThanOrEqual(60_000);
    const pc = buildPointCloud(m, 400_000);
    expect(pc.count).toBeLessThanOrEqual(400_000);
  }, 60_000);
});

import {
  sanitizeStrataLayout,
  sanitizeStrataPositions,
  splitStrataLayout,
  StrataLayoutAssembler,
  STRATA_LAYOUT_MAX_PARTS,
} from '../src/shared/strata/strataLayoutFile';

describe('strata note edits', () => {
  it('sets or adds frontmatter fields without touching the body', () => {
    expect(setFrontmatterField('---\nstart: 10\n---\n# A\nend: no', 'end', '700')).toBe(
      '---\nstart: 10\nend: 700\n---\n# A\nend: no'
    );
    expect(setFrontmatterField('---\nstart: 10\nend: 5\n---\nx', 'end', 'Second Age')).toBe(
      '---\nstart: 10\nend: Second Age\n---\nx'
    );
    expect(setFrontmatterField('# A', 'end', '700')).toBe('---\nend: 700\n---\n# A');
    // Values that could break YAML are quoted.
    expect(setFrontmatterField('# A', 'end', 'x: y # z')).toBe('---\nend: "x: y # z"\n---\n# A');
    expect(setFrontmatterField('---\r\nstart: 1\r\n---\r\nb', 'end', '2')).toBe(
      '---\r\nstart: 1\r\nend: 2\r\n---\r\nb'
    );
  });

  it('inserts milestone blocks with blank lines around them', () => {
    expect(insertMilestoneText('# A\nbody', 10, '@@ 5 | X', true)).toBe('# A\nbody\n\n@@ 5 | X\n');
    expect(insertMilestoneText('# A\n\n@@ 9 | Y\n', 5, '@@ 5 | X', false)).toBe(
      '# A\n\n@@ 5 | X\n\n@@ 9 | Y\n'
    );
  });

  it('makes safe note names', () => {
    expect(safeNoteName(' ../a/b:c*? ')).toBe('a b c');
    expect(safeNoteName('Tower.')).toBe('Tower');
    expect(safeNoteName('.hidden')).toBe('hidden');
    expect(safeNoteName('..')).toBe('');
    expect(safeNoteName('a\u0000b')).toBe('a b');
  });
});

describe('strata layout file and wire', () => {
  it('keeps only valid entries', () => {
    const raw = {
      'A.md': [1, 2],
      '../escape.md': [1, 2],
      '/abs.md': [1, 2],
      '.osmium/x.md': [1, 2],
      'B.md': [Infinity, 2],
      'C.md': [1e9, 2],
      'D.txt': [1, 2],
      'E.md': ['1', 2],
      'F.md': [1, 2, 3],
    };
    expect(Object.keys(sanitizeStrataPositions(raw)!)).toEqual(['A.md']);
    expect(sanitizeStrataLayout({ version: 2, signature: 'x', positions: {} })).toBeNull();
    expect(
      sanitizeStrataLayout({ version: 1, signature: 'x'.repeat(201), positions: {} })
    ).toBeNull();
    expect(sanitizeStrataLayout({ version: 1, signature: 's', positions: raw })?.positions).toEqual(
      { 'A.md': [1, 2] }
    );
  });

  it('splits and reassembles layouts, starting over on a new signature', () => {
    const positions: Record<string, [number, number]> = {};
    for (let i = 0; i < 45; i++) positions[`N${i}.md`] = [i, -i];
    const parts = splitStrataLayout({ version: 1, signature: 'sig', positions }, 20);
    expect(parts).toHaveLength(3);
    const asm = new StrataLayoutAssembler();
    expect(asm.add({ signature: 'sig', part: 0, parts: 3, positions: parts[0] })).toBeNull();
    // A different layout interrupts: the old parts are dropped.
    expect(asm.add({ signature: 'other', part: 0, parts: 3, positions: parts[0] })).toBeNull();
    expect(asm.add({ signature: 'other', part: 1, parts: 3, positions: parts[1] })).toBeNull();
    const done = asm.add({ signature: 'other', part: 2, parts: 3, positions: parts[2] });
    expect(Object.keys(done!.positions)).toHaveLength(45);
    // Bad framing is ignored.
    expect(asm.add({ signature: 'x', part: 3, parts: 3, positions: {} })).toBeNull();
    expect(
      asm.add({ signature: 'x', part: 0, parts: STRATA_LAYOUT_MAX_PARTS + 1, positions: {} })
    ).toBeNull();
    expect(asm.add({ signature: 5, part: 0, parts: 1, positions: {} })).toBeNull();
  });

  it('sanitizes building shapes', () => {
    expect(sanitizeStrataShapes({ g1: 'hexagon', g2: 'pentagon', '': 'circle', g3: 4 })).toEqual({
      g1: 'hexagon',
    });
    expect(sanitizeStrataShapes('nope')).toBeUndefined();
  });
});

describe('strata rendering data', () => {
  it('puts lids only where a filled run starts or stops', () => {
    const idx = buildChronology(
      [
        src('Eras/A.md', ['era'], { start: 0, end: 99 }),
        src('Eras/B.md', ['era'], { start: 100, end: 199 }),
        src('Eras/C.md', ['era'], { start: 200, end: 299 }),
        src('X.md', [], { start: 0, end: 299 }, '@@ 10 | a\n\n@@ 150 | b'),
      ],
      cal
    );
    const m = buildStrataModel(idx, new Map([['X.md', { x: 0, y: 0 }]]), new Map());
    const f = segs(m, 'X.md').map((x) => x.flags);
    // A, B filled (one run), C hollow and capped.
    expect(f[0] & SEG_LID_BOTTOM).toBeTruthy();
    expect(f[0] & SEG_LID_TOP).toBeFalsy();
    expect(f[1] & SEG_LID_BOTTOM).toBeFalsy();
    expect(f[1] & SEG_LID_TOP).toBeTruthy();
    expect(f[2] & (SEG_LID_TOP | SEG_LID_BOTTOM)).toBeFalsy();
  });

  it('scales height to the city and ignores far outskirts', () => {
    const pts = Array.from({ length: 1000 }, (_, i) => ({
      x: (i % 40) * 10,
      y: Math.floor(i / 40) * 10,
    }));
    const h = strataHeightFor(pts);
    expect(strataHeightFor([...pts, { x: 50_000, y: 50_000 }])).toBe(h);
    expect(coreExtent([0, 1, 2], [0, 1, 2])).toEqual({ minX: 0, maxX: 2, minZ: 0, maxZ: 2 });
  });

  it('orders the point cloud so any prefix is an even sample', () => {
    const w = synthWorld(4000, 6, { milestones: 1 });
    const idx = buildChronology(w.sources, cal);
    const pos = new Map(
      w.notePaths.map((p, i) => [p, { x: (i % 64) * 10, y: Math.floor(i / 64) * 10 }])
    );
    const m = buildStrataModel(idx, pos, new Map());
    const pc = buildPointCloud(m, 100_000);
    const tenth = Math.floor(pc.count / 10);
    let sx = 0;
    let sz = 0;
    for (let i = 0; i < tenth; i++) {
      sx += pc.positions[i * 3];
      sz += pc.positions[i * 3 + 2];
    }
    // The first 10% of the points is spread over the whole city (centre about 315, 310).
    expect(Math.abs(sx / tenth - 315)).toBeLessThan(40);
    expect(Math.abs(sz / tenth - 310)).toBeLessThan(40);
  });
});

describe('editing milestones from the city', () => {
  it('replaces the matching @@ line only', () => {
    const t = '---\nstart: 1\n---\n@@ 1350 | Founded\nbody\n\n@@ 1350 | Other\n@@ 1400\n';
    expect(replaceMilestoneLine(t, '1350', 'Other', '@@ 1350-03-12 | Other')).toBe(
      '---\nstart: 1\n---\n@@ 1350 | Founded\nbody\n\n@@ 1350-03-12 | Other\n@@ 1400\n'
    );
    expect(replaceMilestoneLine(t, '1400', '', '@@ 1401')).toContain('\n@@ 1401\n');
    expect(replaceMilestoneLine(t, '1999', '', '@@ 1')).toBeNull();
  });
});
