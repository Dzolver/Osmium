import { describe, expect, it } from 'vitest';
import {
  buildChronology,
  calendarConflicts,
  chronologySummary,
  dateEnd,
  dateStart,
  eraState,
  erasAtDepth,
  findGaps,
  formatOrdinal,
  frontmatterDateText,
  metricAt,
  milestoneInsertLine,
  normalizeCalendar,
  parseChronoQuery,
  parseDate,
  runChronoQuery,
  scanMilestones,
  type ChronoSourceNote,
} from '../src/shared/chronology/chronology';

const cal = normalizeCalendar({ monthsPerYear: 12, daysPerMonth: 30 });
const note = (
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
  note('Eras/First Age.md', ['era'], { start: 0, end: 999 }),
  note('Eras/Second Age.md', ['era'], { start: 1000, end: 1999 }),
  note('Eras/Third Age.md', ['era'], { start: 2000, end: 2999 }),
  note('Eras/Dawn.md', ['era'], { start: 1000, end: 1199, parent: 'Second Age' }),
  note('Eras/Long Night.md', ['era'], { start: 1200, end: 1999, parent: '[[Second Age]]' }),
  note('Events/The Blight.md', ['event'], { start: 1350, end: 1360 }),
  note('Metrics/Population.md', ['metric'], { unit: 'people' }),
  note('Metrics/Ruler.md', ['metric'], {}),
  note(
    'Places/Valmora.md',
    ['settlement'],
    { start: 'First Age', end: 2402, location: '[[Ashen Coast]]' },
    [
      'A port city.',
      '',
      '@@ 800 | Founded',
      'Fishers settle the bay. Allied with [[Iron Pact]].',
      'population:: 800',
      'allied:: [[Iron Pact]]',
      '',
      '@@ 1350-03 | The Blight',
      'Half the harbour empties.',
      'population:: 4000',
      'ruler:: [[Queen Asha]]',
      '',
      '@@ Third Age | Abandoned',
    ].join('\n')
  ),
  note('Places/Crop A.md', ['crop'], { start: 500 }, '@@ 600 | Planted'),
  note('Places/Crop B.md', ['crop'], { start: 1100 }, '@@ 1500 | Blight-proof strain'),
  note('Loose.md', [], {}, 'No dates here.'),
];

describe('dates and calendar', () => {
  it('parses year, month and day against the calendar', () => {
    expect(parseDate('1200', cal)).toMatchObject({ ok: true, precision: 'year' });
    expect(parseDate('1200-03', cal)).toMatchObject({ ok: true, date: { year: 1200, month: 3 } });
    expect(parseDate('1200-03-14', cal)).toMatchObject({ ok: true, precision: 'day' });
    expect(parseDate('0', cal)).toMatchObject({ ok: true, date: { year: 0 } });
    expect(parseDate('1200-13', cal)).toMatchObject({ ok: false });
    expect(parseDate('1200-02-31', cal)).toMatchObject({ ok: false });
    expect(parseDate('-5', cal)).toMatchObject({ ok: false });
    expect(parseDate('1200 BC', cal)).toMatchObject({ ok: false });
  });
  it('maps dates to day ordinals and back', () => {
    const d = { year: 1350, month: 3, day: 14 };
    expect(formatOrdinal(dateStart(d, cal), cal, 'day')).toBe('1350-03-14');
    expect(dateEnd({ year: 1350 }, cal) - dateStart({ year: 1350 }, cal)).toBe(359);
    const odd = normalizeCalendar({ monthsPerYear: 13, daysPerMonth: 28 });
    expect(formatOrdinal(dateStart({ year: 7, month: 13, day: 28 }, odd), odd, 'day')).toBe(
      '7-13-28'
    );
  });
  it('clamps silly calendars to the default and reads YAML dates', () => {
    expect(normalizeCalendar({ monthsPerYear: 0, daysPerMonth: 'x' })).toEqual({
      monthsPerYear: 12,
      daysPerMonth: 30,
    });
    expect(frontmatterDateText(new Date(Date.UTC(1200, 2, 14)))).toBe('1200-03-14');
    expect(frontmatterDateText(1200)).toBe('1200');
    expect(frontmatterDateText('[[Second Age]]')).toBe('Second Age');
  });
});

describe('milestones', () => {
  it('splits notes into milestone cards and skips code blocks', () => {
    const { milestones, lifespan } = scanMilestones(
      [
        'intro',
        '@@ start 1200',
        '@@ 1200 | A',
        'body',
        '',
        '```',
        '@@ 9999 | not a card',
        '```',
        '@@ 1300',
        '## Heading',
        'after',
      ].join('\n')
    );
    expect(lifespan.start).toBe('1200');
    expect(milestones.map((m) => [m.rawDate, m.title, m.line, m.endLine])).toEqual([
      ['1200', 'A', 2, 7],
      ['1300', '', 8, 8],
    ]);
  });
  it('reads metrics only when declared, as numbers or links; free text is flagged', () => {
    const idx = buildChronology(world(), cal);
    const v = idx.notes.get('Places/Valmora.md')!;
    expect(v.milestones[0].metrics.population).toEqual({ kind: 'number', value: 800 });
    expect(v.milestones[0].relations).toEqual([{ name: 'allied', target: 'Iron Pact' }]);
    expect(v.milestones[1].metrics.ruler).toEqual({ kind: 'link', target: 'Queen Asha' });
    const bad = buildChronology(
      [...world(), note('X.md', [], { start: 1 }, '@@ 2\nruler:: Queen Asha')],
      cal
    );
    expect(bad.notes.get('X.md')!.milestones[0].error).toMatch(/number or a \[\[link\]\]/);
  });
  it('warns about out-of-order milestones and suggests a date between neighbours, never rewriting', () => {
    const idx = buildChronology(
      [note('N.md', [], { start: 0 }, '@@ 1000\n\n@@ 900-05 | late\n\n@@ 1400')],
      cal
    );
    const ms = idx.notes.get('N.md')!.milestones;
    expect(ms[1].outOfOrder).toEqual({ suggestion: '1200-01' });
    expect(ms[1].rawDate).toBe('900-05');
    expect(ms[0].outOfOrder).toBeNull();
  });
  it('finds where a new milestone belongs', () => {
    const body = 'intro\n@@ 1000 | a\nx\n@@ 1400 | b\n';
    const idx = buildChronology(world(), cal);
    const byName = new Map(idx.eras.map((e) => [e.name.toLowerCase(), e]));
    expect(milestoneInsertLine(body, dateStart({ year: 1200 }, cal), cal, byName)).toBe(3);
    expect(milestoneInsertLine(body, dateStart({ year: 1500 }, cal), cal, byName)).toBe(4);
  });
});

describe('eras, lifespans and gaps', () => {
  it('nests eras, resolves era names in lifespans and flags overlaps', () => {
    const idx = buildChronology(world(), cal);
    expect(erasAtDepth(idx, 0).map((e) => e.name)).toEqual([
      'First Age',
      'Second Age',
      'Third Age',
    ]);
    expect(erasAtDepth(idx, 1).map((e) => e.name)).toEqual(['Dawn', 'Long Night']);
    const v = idx.notes.get('Places/Valmora.md')!;
    expect(v.from).toBe(dateStart({ year: 0 }, cal));
    expect(v.location).toBe('Ashen Coast');
    const bad = buildChronology(
      [
        ...world(),
        note('Eras/Clash.md', ['era'], { start: 1500, end: 2100 }),
        note('Eras/Stray.md', ['era'], { start: 50, end: 60, parent: 'Second Age' }),
      ],
      cal
    );
    expect(bad.eras.find((e) => e.name === 'Clash')!.warnings.join()).toMatch(
      /Overlaps "Second Age"/
    );
    expect(bad.eras.find((e) => e.name === 'Stray')!.warnings.join()).toMatch(/outside its parent/);
  });
  it('marks eras filled, hollow or absent; open lifespans run to the end of the timeline', () => {
    const idx = buildChronology(world(), cal);
    const [first, second, third] = erasAtDepth(idx, 0);
    const a = idx.notes.get('Places/Crop A.md')!;
    expect([eraState(a, first, idx), eraState(a, second, idx), eraState(a, third, idx)]).toEqual([
      'filled',
      'hollow',
      'hollow',
    ]);
    const b = idx.notes.get('Places/Crop B.md')!;
    expect([eraState(b, first, idx), eraState(b, second, idx)]).toEqual(['absent', 'filled']);
  });
  it('finds gaps: crops alive in the Second Age with no milestone there', () => {
    const idx = buildChronology(world(), cal);
    const [gap] = findGaps(idx, { era: 'Second Age', tag: 'crop' });
    expect(gap.notes.map((n) => n.name)).toEqual(['Crop A']);
    expect(findGaps(idx, { era: 'Dawn' })[0].notes.map((n) => n.name)).toEqual([
      'Crop A',
      'Crop B',
      'Valmora',
    ]);
  });
  it('reports metrics as the latest recorded value, never interpolated', () => {
    const idx = buildChronology(world(), cal);
    const v = idx.notes.get('Places/Valmora.md')!;
    expect(metricAt(v, 'population', dateStart({ year: 1349 }, cal))).toMatchObject({
      value: { value: 800 },
      rawDate: '800',
    });
    expect(metricAt(v, 'Population', dateStart({ year: 1999 }, cal))).toMatchObject({
      value: { value: 4000 },
    });
    expect(metricAt(v, 'population', dateStart({ year: 10 }, cal))).toBeNull();
  });
  it('lists calendar conflicts without changing anything', () => {
    const notes = [note('A.md', [], { start: '1200-12-30' }, '@@ 1300-11 | x')];
    const c = calendarConflicts(notes, { monthsPerYear: 10, daysPerMonth: 28 });
    expect(c.map((x) => x.where)).toEqual(['start:', 'line 1']);
  });
});

describe('queries and summary', () => {
  it('parses the query language', () => {
    const q = parseChronoQuery(
      'tag:settlement era:"Second Age" hollow population:>3000 allied:[[Iron Pact]] Valmora @ 1300..1400'
    );
    expect(q).toMatchObject({
      tags: ['settlement'],
      era: 'Second Age',
      hollow: true,
      span: '1300..1400',
      text: ['Valmora'],
      metricFilters: [{ name: 'population', op: '>', value: 3000 }],
      relationFilters: [{ name: 'allied', target: 'Iron Pact' }],
    });
  });
  it('answers composite queries', () => {
    const idx = buildChronology(world(), cal);
    const names = (q: string) => runChronoQuery(idx, q).results.map((r) => r.name);
    expect(names('allied:[[Iron Pact]] @ 800..1300')).toEqual(['Valmora']);
    expect(names('allied:[[Iron Pact]] @ 1360..1400')).toEqual([]);
    expect(names('population:>3000 @ 1300..1400')).toEqual(['Valmora']);
    expect(names('population:>3000 @ 1000..1200')).toEqual([]);
    expect(names('tag:crop hollow era:"Second Age"')).toEqual(['Crop A']);
    expect(names('event:"The Blight"').sort()).toEqual(['Crop A', 'Crop B', 'Valmora']);
    expect(runChronoQuery(idx, 'era:Nope').error).toMatch(/No era/);
    expect(runChronoQuery(idx, 'Valmora @ 1350').results[0].milestones.map((m) => m.title)).toEqual(
      ['The Blight']
    );
  });
  it('summarises the world in one short line per note', () => {
    const idx = buildChronology(world(), cal);
    const { text, total } = chronologySummary(idx);
    expect(total).toBe(3);
    expect(text).toContain('calendar 12x30');
    expect(text).toContain('  Dawn 1000-1199');
    expect(text).toMatch(/Crop A 500-… \| 1● 2○ 3○ \| 1ms/);
    expect(text).toMatch(/Valmora 0-2402 \| 1● 2● 3● \| 3ms/);
    expect(text).not.toContain('Loose');
    expect(text.length).toBeLessThan(900);
  });
});

describe('editor helpers', () => {
  it('analyses one note as the editor sees it (frontmatter included)', async () => {
    const { analyzeMilestones } = await import('../src/shared/chronology/chronology');
    const idx = buildChronology(world(), cal);
    const ms = analyzeMilestones('---\nstart: 1\n---\n@@ 1500 | b\nx\n@@ Dawn | a', cal, idx.eras);
    expect(ms.map((m) => [m.line, m.rawDate])).toEqual([
      [3, '1500'],
      [5, 'Dawn'],
    ]);
    expect(ms[1].outOfOrder).toEqual({ suggestion: '1500' });
  });
  it('moves a milestone card with its text, never touching dates', async () => {
    const { moveMilestoneBlock } = await import('../src/shared/chronology/chronology');
    const text = 'intro\n\n@@ 1 | A\na1\na2\n\n@@ 2 | B\nb1\n\n@@ 3 | C\nc1\n\n## After\nrest';
    expect(moveMilestoneBlock(text, 2, 0)).toBe(
      'intro\n\n@@ 3 | C\nc1\n\n@@ 1 | A\na1\na2\n\n@@ 2 | B\nb1\n\n## After\nrest'
    );
    expect(moveMilestoneBlock(text, 0, 3)).toBe(
      'intro\n\n@@ 2 | B\nb1\n\n@@ 3 | C\nc1\n\n@@ 1 | A\na1\na2\n\n## After\nrest'
    );
    expect(moveMilestoneBlock(text, 1, 1)).toBe(text);
  });
});

describe('reading view', () => {
  it('renders milestone lines as card headers, escaped, and leaves code alone', async () => {
    const { renderMilestoneHeaders } =
      await import('../src/renderer/components/Editor/markdownRender');
    const out = renderMilestoneHeaders(
      '@@ 1350-03 | The <img src=x onerror=alert(1)>\ntext\n```\n@@ 1 | code\n```\n@@ start 1200'
    );
    expect(out).toContain(
      '<div class="osm-ms-card-head"><span class="osm-ms-date">1350-03</span><span class="osm-ms-title">The &lt;img'
    );
    expect(out).not.toContain('<img');
    expect(out).toContain('@@ 1 | code');
    expect(out).toContain('<div class="osm-ms-life">Starts 1200</div>');
  });
});

describe('out-of-order suggestions', () => {
  it('suggests a date that really comes after the previous card, at the finest needed precision', () => {
    const idx = buildChronology(
      [note('N.md', [], { start: 0 }, '@@ 1350-03 | a\n\n@@ 1100 | b')],
      cal
    );
    const s = idx.notes.get('N.md')!.milestones[1].outOfOrder!.suggestion;
    expect(s).toBe('1350-03');
  });
});

describe('chronology cache (0.13.2)', () => {
  it('reuses unchanged notes and matches an uncached build after edits and era changes', async () => {
    const { createChronologyCache } = await import('../src/shared/chronology/chronology');
    const mk = (path: string, fm: Record<string, unknown>, body = '', tags: string[] = []) => ({
      path,
      title: path.replace(/\.md$/, ''),
      tags,
      frontmatter: fm,
      body,
    });
    const cache = createChronologyCache();
    let sources = [
      mk('Dawn.md', { start: 0, end: 99 }, '', ['era']),
      mk('Dusk.md', { start: 100, end: 199 }, '', ['era']),
      mk('A.md', { start: 10 }, '@@ 50 | x\n\n@@ 20 | early'),
      mk('B.md', {}, '#start/Dusk'),
      mk('E.md', { start: 30 }, '', ['event']),
    ];
    const strip = (i: ReturnType<typeof buildChronology>) => JSON.stringify({ ...i, notes: [...i.notes.entries()], metrics: [...i.metrics.entries()] });
    const first = buildChronology(sources, undefined, cache);
    expect(strip(first)).toBe(strip(buildChronology(sources)));
    // Edit one note: the others are reused as they were.
    sources = sources.map((s) => (s.path === 'A.md' ? mk('A.md', { start: 10 }, '@@ 60 | y') : s));
    const second = buildChronology(sources, undefined, cache);
    expect(second.notes.get('B.md')).toBe(first.notes.get('B.md'));
    expect(second.notes.get('A.md')).not.toBe(first.notes.get('A.md'));
    expect(strip(second)).toBe(strip(buildChronology(sources)));
    expect(second.events.map((e) => e.path)).toEqual(['E.md']);
    // Change an era: everything is worked out again.
    sources = sources.map((s) => (s.path === 'Dusk.md' ? mk('Dusk.md', { start: 120, end: 199 }, '', ['era']) : s));
    const third = buildChronology(sources, undefined, cache);
    expect(third.notes.get('B.md')!.from).not.toBe(first.notes.get('B.md')!.from);
    expect(strip(third)).toBe(strip(buildChronology(sources)));
  });
});
