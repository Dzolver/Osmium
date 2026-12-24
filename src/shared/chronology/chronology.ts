/**
 * Chronology (0.12): time written into notes.
 *
 * Everything here is pure and shared by the main process (Claude tools, sync) and the window
 * (editor cards, Chronology view). The data model lives in plain Markdown:
 *
 *   ---                                  @@ 1200 | Founded
 *   tags: [settlement]                   Fishers settle the bay. Allied with [[Iron Pact]].
 *   start: First Age                     population:: 800
 *   end: 1402                            allied:: [[Iron Pact]]
 *   ---
 *
 * - Calendar: months per year and days per month for the world (vault setting).
 * - Eras: notes tagged `era` with `start`/`end`; may nest with `parent:`. Same-level eras never overlap.
 * - Events: notes tagged `event` with `start`/`end`; may cross eras.
 * - Lifespan: `start`/`end` properties (a date or an era name), or `@@ start …` / `@@ end …` lines.
 * - Milestones: `@@ <date or era> | <title>` lines; the text below belongs to them.
 * - Metrics: `name:: value` inside a milestone, where `name` is declared by a note tagged `metric`.
 *   A metric value is a number or a link to a note, never free text.
 */

export interface ChronoCalendar {
  monthsPerYear: number;
  daysPerMonth: number;
}

export const DEFAULT_CALENDAR: ChronoCalendar = { monthsPerYear: 12, daysPerMonth: 30 };
export const CALENDAR_LIMITS = { monthsMin: 1, monthsMax: 100, daysMin: 1, daysMax: 1000 };
/** Years are whole numbers from 0; this keeps arithmetic exact. */
export const MAX_YEAR = 9_999_999;

export type ChronoPrecision = 'year' | 'month' | 'day';

export interface ChronoDate {
  year: number;
  month?: number;
  day?: number;
}

/** A span of time as day ordinals, both ends inclusive. */
export interface ChronoSpan {
  from: number;
  to: number;
}

export interface ChronoEra {
  path: string;
  name: string;
  /** Inclusive day ordinals. */
  from: number;
  to: number;
  startYear: number;
  endYear: number;
  /** Path of the parent era, when nested. */
  parent: string | null;
  depth: number;
  warnings: string[];
}

export interface ChronoEvent {
  path: string;
  name: string;
  from: number;
  to: number | null;
  warnings: string[];
}

export type ChronoMetricValue =
  { kind: 'number'; value: number } | { kind: 'link'; target: string };

export interface ChronoMilestone {
  /** 0-based line index in the note body (after frontmatter). */
  line: number;
  /** Last line (inclusive) of the milestone's text. */
  endLine: number;
  /** The date text as written (`1350-03`, `Third Age`). */
  rawDate: string;
  title: string;
  /** Start of the milestone's time (era milestones start at the era's start). */
  at: number | null;
  /** End of the milestone's own date (end of that year/month/day, or of the era). */
  atEnd: number | null;
  precision: ChronoPrecision | 'era';
  /** Declared metrics recorded here. */
  metrics: Record<string, ChronoMetricValue>;
  /** Typed relationships (`allied:: [[Iron Pact]]`) whose name is not a declared metric. */
  relations: Array<{ name: string; target: string }>;
  /** Plain links in this milestone's text: active only during its period. */
  links: string[];
  error: string | null;
  /** Set when this milestone is out of date order; a date that would fit between its neighbours. */
  outOfOrder: { suggestion: string } | null;
}

export interface ChronoNote {
  path: string;
  name: string;
  kind: 'note' | 'era' | 'event' | 'metric';
  tags: string[];
  /** Lifespan as day ordinals; `to` null = still exists (open top). */
  from: number | null;
  to: number | null;
  startLabel: string | null;
  endLabel: string | null;
  milestones: ChronoMilestone[];
  warnings: string[];
  location: string | null;
}

export interface ChronologyIndex {
  calendar: ChronoCalendar;
  eras: ChronoEra[];
  events: ChronoEvent[];
  /** Declared metric names (lower case) -> the metric note's path. */
  metrics: Map<string, string>;
  notes: Map<string, ChronoNote>;
  /** The last era's end: where open-ended lifespans stop. */
  timelineEnd: number | null;
  timelineStart: number | null;
}

/** What the index needs from each note (matches the vault's parsed notes). */
export interface ChronoSourceNote {
  path: string;
  title: string;
  tags: string[];
  frontmatter: Record<string, unknown>;
  body: string;
}

// -------------------------------------------------------------------------------------------------
// Calendar and dates
// -------------------------------------------------------------------------------------------------

export function normalizeCalendar(input: unknown): ChronoCalendar {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const int = (v: unknown, min: number, max: number, dflt: number) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= min && n <= max ? n : dflt;
  };
  return {
    monthsPerYear: int(
      o.monthsPerYear,
      CALENDAR_LIMITS.monthsMin,
      CALENDAR_LIMITS.monthsMax,
      DEFAULT_CALENDAR.monthsPerYear
    ),
    daysPerMonth: int(
      o.daysPerMonth,
      CALENDAR_LIMITS.daysMin,
      CALENDAR_LIMITS.daysMax,
      DEFAULT_CALENDAR.daysPerMonth
    ),
  };
}

export function daysPerYear(cal: ChronoCalendar): number {
  return cal.monthsPerYear * cal.daysPerMonth;
}

/** Day ordinal of the first day covered by a date. */
export function dateStart(d: ChronoDate, cal: ChronoCalendar): number {
  return d.year * daysPerYear(cal) + ((d.month ?? 1) - 1) * cal.daysPerMonth + ((d.day ?? 1) - 1);
}

/** Day ordinal of the last day covered by a date (a year covers its whole year). */
export function dateEnd(d: ChronoDate, cal: ChronoCalendar): number {
  if (d.day !== undefined) return dateStart(d, cal);
  if (d.month !== undefined) return dateStart(d, cal) + cal.daysPerMonth - 1;
  return dateStart(d, cal) + daysPerYear(cal) - 1;
}

export function ordinalToDate(ordinal: number, cal: ChronoCalendar): Required<ChronoDate> {
  const dpy = daysPerYear(cal);
  const year = Math.floor(ordinal / dpy);
  const inYear = ordinal - year * dpy;
  const month = Math.floor(inYear / cal.daysPerMonth) + 1;
  const day = inYear - (month - 1) * cal.daysPerMonth + 1;
  return { year, month, day };
}

export function formatDate(d: ChronoDate): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  if (d.month === undefined) return String(d.year);
  if (d.day === undefined) return `${d.year}-${pad(d.month)}`;
  return `${d.year}-${pad(d.month)}-${pad(d.day)}`;
}

export function formatOrdinal(
  ordinal: number,
  cal: ChronoCalendar,
  precision: ChronoPrecision
): string {
  const d = ordinalToDate(ordinal, cal);
  if (precision === 'year') return formatDate({ year: d.year });
  if (precision === 'month') return formatDate({ year: d.year, month: d.month });
  return formatDate(d);
}

export const DATE_RE = /^(\d{1,7})(?:-(\d{1,4})(?:-(\d{1,4}))?)?$/;

/** Parse `1200`, `1200-03` or `1200-03-14`, checked against the calendar. */
export function parseDate(
  text: string,
  cal: ChronoCalendar
): { ok: true; date: ChronoDate; precision: ChronoPrecision } | { ok: false; error: string } {
  const m = DATE_RE.exec(text.trim());
  if (!m) return { ok: false, error: `"${text}" is not a date (use 1200, 1200-03 or 1200-03-14)` };
  const year = Number(m[1]);
  if (year > MAX_YEAR) return { ok: false, error: `Year ${year} is too large` };
  if (m[2] === undefined) return { ok: true, date: { year }, precision: 'year' };
  const month = Number(m[2]);
  if (month < 1 || month > cal.monthsPerYear) {
    return {
      ok: false,
      error: `Month ${month} doesn't exist (this world has ${cal.monthsPerYear} months)`,
    };
  }
  if (m[3] === undefined) return { ok: true, date: { year, month }, precision: 'month' };
  const day = Number(m[3]);
  if (day < 1 || day > cal.daysPerMonth) {
    return { ok: false, error: `Day ${day} doesn't exist (months have ${cal.daysPerMonth} days)` };
  }
  return { ok: true, date: { year, month, day }, precision: 'day' };
}

/** Frontmatter values arrive as numbers, strings or (for YYYY-MM-DD) Date objects. */
export function frontmatterDateText(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  }
  if (typeof v === 'string') {
    // Allow [[Era]] links as well as plain names.
    return (
      v
        .trim()
        .replace(/^\[\[(.+?)(?:\|.*)?\]\]$/, '$1')
        .trim() || null
    );
  }
  return null;
}

// -------------------------------------------------------------------------------------------------
// Milestone syntax
// -------------------------------------------------------------------------------------------------

/** `@@ <date or era> | <title>` (title optional). `@@ start …` / `@@ end …` set the lifespan. */
export const MILESTONE_RE = /^@@[ \t]+(.+?)[ \t]*(?:\|[ \t]*(.*?))?[ \t]*$/;
const LIFESPAN_RE = /^@@[ \t]+(start|end)[ \t]+(.+?)[ \t]*$/i;
const FIELD_RE = /^[ \t]*([A-Za-z][\w -]{0,40}?)[ \t]*::[ \t]*(.+?)[ \t]*$/;
const LINK_RE = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g;
const NUMBER_RE = /^-?\d+(?:\.\d+)?$/;
const FENCE_RE = /^[ \t]*(```|~~~)/;

export function isMilestoneLine(line: string): boolean {
  return MILESTONE_RE.test(line) && !LIFESPAN_RE.test(line);
}

export function metricKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

interface RawMilestone {
  line: number;
  endLine: number;
  rawDate: string;
  title: string;
  bodyLines: string[];
}

/** Split a note body into milestones, plus any `@@ start`/`@@ end` lines. Code blocks are skipped. */
/**
 * Lifespan tags: `#start/1350`, `#end/Second-Age`, `#start/1350-03-12`. In era names a dash or
 * underscore stands for a space (tags can't hold spaces); dates keep their dashes. Fenced and
 * inline code are skipped. First tag of each kind wins.
 */
export function lifespanTags(body: string): { start?: string; end?: string } {
  const out: { start?: string; end?: string } = {};
  const masked = body.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, (m) => ' '.repeat(m.length)).replace(/`[^`\n]*`/g, (m) => ' '.repeat(m.length));
  const re = /(?:^|[\s([{"'])#(start|end)\/([^\s#,;)\]}"']+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked)) !== null) {
    const kind = m[1].toLowerCase() as 'start' | 'end';
    if (out[kind]) continue;
    const raw = m[2].replace(/[.!?]+$/, '');
    out[kind] = DATE_RE.test(raw) ? raw : raw.replace(/[-_]+/g, ' ').trim();
  }
  return out;
}

export function scanMilestones(body: string): {
  milestones: RawMilestone[];
  lifespan: { start?: string; end?: string };
} {
  const lines = body.split('\n');
  const milestones: RawMilestone[] = [];
  const lifespan: { start?: string; end?: string } = {};
  let inFence = false;
  let current: RawMilestone | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (FENCE_RE.test(line)) inFence = !inFence;
    if (inFence) {
      if (current) current.bodyLines.push(line);
      continue;
    }
    const life = LIFESPAN_RE.exec(line);
    if (life) {
      lifespan[life[1].toLowerCase() as 'start' | 'end'] = life[2];
      continue;
    }
    const m = MILESTONE_RE.exec(line);
    if (m) {
      if (current) milestones.push(current);
      current = {
        line: i,
        endLine: i,
        rawDate: m[1].trim(),
        title: (m[2] ?? '').trim(),
        bodyLines: [],
      };
      continue;
    }
    // A heading ends the current milestone (cards don't swallow the rest of the note).
    if (current && /^#{1,6}\s/.test(line)) {
      milestones.push(current);
      current = null;
      continue;
    }
    if (current) {
      current.bodyLines.push(line);
      current.endLine = i;
    }
  }
  if (current) milestones.push(current);
  // Trailing blank lines don't belong to a card.
  for (const m of milestones) {
    while (m.bodyLines.length && !m.bodyLines.at(-1)!.trim()) {
      m.bodyLines.pop();
      m.endLine--;
    }
    if (m.endLine < m.line) m.endLine = m.line;
  }
  return { milestones, lifespan };
}

// -------------------------------------------------------------------------------------------------
// Index
// -------------------------------------------------------------------------------------------------

const hasTag = (tags: string[], tag: string) => tags.some((t) => t.toLowerCase() === tag);

function noteName(path: string, title: string): string {
  return title || path.replace(/^.*\//, '').replace(/\.md$/i, '');
}

/** Resolve a date or era name to a span (era: its whole range). */
export function resolveWhen(
  text: string,
  cal: ChronoCalendar,
  erasByName: Map<string, ChronoEra>
):
  | { ok: true; from: number; to: number; precision: ChronoPrecision | 'era' }
  | { ok: false; error: string } {
  const parsed = parseDate(text, cal);
  if (parsed.ok)
    return {
      ok: true,
      from: dateStart(parsed.date, cal),
      to: dateEnd(parsed.date, cal),
      precision: parsed.precision,
    };
  const era = erasByName.get(text.trim().toLowerCase());
  if (era) return { ok: true, from: era.from, to: era.to, precision: 'era' };
  if (DATE_RE.test(text.trim())) return parsed;
  return { ok: false, error: `"${text}" is neither a date nor an era name` };
}

/**
 * Reuse between builds (0.13.2). A note's entry depends only on the note and on the calendar, eras
 * and metric names; when those are unchanged, notes whose source object is unchanged keep their
 * previous entry. On a 100k-note vault that turns a ~1.5 s rebuild per save into a few ms.
 * Pass the same cache to each build; sources must keep their identity while unchanged.
 */
export interface ChronologyCache {
  context: string;
  notes: WeakMap<ChronoSourceNote, ChronoNote>;
}

export function createChronologyCache(): ChronologyCache {
  return { context: '', notes: new WeakMap() };
}

export function buildChronology(
  notesIn: Iterable<ChronoSourceNote>,
  calendarIn?: unknown,
  cache?: ChronologyCache
): ChronologyIndex {
  const cal = normalizeCalendar(calendarIn);
  const notes = Array.from(notesIn);

  // 1. Metric declarations
  const metrics = new Map<string, string>();
  for (const n of notes) {
    if (hasTag(n.tags, 'metric')) metrics.set(metricKey(noteName(n.path, n.title)), n.path);
  }

  // 2. Eras (years only resolve here; eras can't be dated by other eras)
  const eras: ChronoEra[] = [];
  for (const n of notes) {
    if (!hasTag(n.tags, 'era')) continue;
    const name = noteName(n.path, n.title);
    const warnings: string[] = [];
    const s = frontmatterDateText(n.frontmatter.start);
    const e = frontmatterDateText(n.frontmatter.end);
    const ps = s ? parseDate(s, cal) : null;
    const pe = e ? parseDate(e, cal) : null;
    if (!ps || !ps.ok) warnings.push(ps && !ps.ok ? ps.error : 'An era needs a start year');
    if (!pe || !pe.ok) warnings.push(pe && !pe.ok ? pe.error : 'An era needs an end year');
    if (!ps?.ok || !pe?.ok) {
      eras.push({
        path: n.path,
        name,
        from: NaN,
        to: NaN,
        startYear: NaN,
        endYear: NaN,
        parent: null,
        depth: 0,
        warnings,
      });
      continue;
    }
    const from = dateStart(ps.date, cal);
    const to = dateEnd(pe.date, cal);
    if (to < from) warnings.push('The era ends before it starts');
    eras.push({
      path: n.path,
      name,
      from,
      to,
      startYear: ps.date.year,
      endYear: pe.date.year,
      parent: frontmatterDateText(n.frontmatter.parent),
      depth: 0,
      warnings,
    });
  }
  const byName = new Map<string, ChronoEra>();
  for (const era of eras) byName.set(era.name.toLowerCase(), era);
  const byPath = new Map(eras.map((e) => [e.path, e]));
  // Resolve parents (name or link text -> path) and depth; break cycles.
  for (const era of eras) {
    if (!era.parent) continue;
    const p = byName.get(era.parent.toLowerCase());
    if (!p || p === era) {
      era.warnings.push(`Parent era "${era.parent}" not found`);
      era.parent = null;
    } else {
      era.parent = p.path;
    }
  }
  for (const era of eras) {
    let depth = 0;
    let cur: ChronoEra | undefined = era;
    const seen = new Set<string>();
    while (cur?.parent && !seen.has(cur.path)) {
      seen.add(cur.path);
      cur = byPath.get(cur.parent);
      depth++;
    }
    if (cur && seen.has(cur.path)) {
      era.warnings.push('Era parents form a loop');
      era.parent = null;
      depth = 0;
    }
    era.depth = depth;
  }
  const valid = eras.filter(
    (e) => Number.isFinite(e.from) && Number.isFinite(e.to) && e.to >= e.from
  );
  for (const era of valid) {
    if (era.parent) {
      const p = byPath.get(era.parent)!;
      if (Number.isFinite(p.from) && (era.from < p.from || era.to > p.to)) {
        era.warnings.push(`Lies outside its parent era "${p.name}"`);
      }
    }
    for (const other of valid) {
      if (other === era || other.parent !== era.parent) continue;
      if (era.from <= other.to && other.from <= era.to && era.path < other.path) {
        era.warnings.push(`Overlaps "${other.name}" (eras at the same level can't overlap)`);
        other.warnings.push(`Overlaps "${era.name}" (eras at the same level can't overlap)`);
      }
    }
  }
  eras.sort((a, b) => a.from - b.from || a.depth - b.depth || a.name.localeCompare(b.name));
  const topLevel = valid.filter((e) => e.depth === 0);
  const timelineStart = topLevel.length ? Math.min(...topLevel.map((e) => e.from)) : null;
  const timelineEnd = topLevel.length ? Math.max(...topLevel.map((e) => e.to)) : null;

  // 3. Every note: lifespan, milestones, metrics
  const out = new Map<string, ChronoNote>();
  const events: ChronoEvent[] = [];
  const context = cache
    ? JSON.stringify([
        cal,
        eras.map((e) => [e.path, e.name, e.from, e.to, e.startYear, e.endYear, e.parent, e.warnings]),
        Array.from(metrics.keys()).sort(),
      ])
    : '';
  if (cache && cache.context !== context) {
    cache.context = context;
    cache.notes = new WeakMap();
  }
  for (const n of notes) {
    const reused = cache?.notes.get(n);
    if (reused) {
      out.set(n.path, reused);
      if (reused.kind === 'event' && reused.from !== null) {
        events.push({ path: n.path, name: reused.name, from: reused.from, to: reused.to, warnings: reused.warnings });
      }
      continue;
    }
    const name = noteName(n.path, n.title);
    const kind: ChronoNote['kind'] = hasTag(n.tags, 'era')
      ? 'era'
      : hasTag(n.tags, 'event')
        ? 'event'
        : hasTag(n.tags, 'metric')
          ? 'metric'
          : 'note';
    const warnings: string[] = [];
    const { milestones: raw, lifespan } = scanMilestones(n.body);

    let from: number | null = null;
    let to: number | null = null;
    let startLabel: string | null = null;
    let endLabel: string | null = null;
    if (kind === 'era') {
      const era = byPath.get(n.path)!;
      warnings.push(...era.warnings);
      if (Number.isFinite(era.from)) {
        from = era.from;
        to = era.to;
        startLabel = String(era.startYear);
        endLabel = String(era.endYear);
      }
    } else {
      const propStart = frontmatterDateText(n.frontmatter.start);
      const propEnd = frontmatterDateText(n.frontmatter.end);
      if (propStart && lifespan.start && propStart !== lifespan.start) {
        warnings.push(
          `start: ${propStart} and @@ start ${lifespan.start} disagree; the property wins`
        );
      }
      if (propEnd && lifespan.end && propEnd !== lifespan.end) {
        warnings.push(`end: ${propEnd} and @@ end ${lifespan.end} disagree; the property wins`);
      }
      const tagLife = lifespanTags(n.body);
      startLabel = propStart ?? lifespan.start ?? tagLife.start ?? null;
      endLabel = propEnd ?? lifespan.end ?? tagLife.end ?? null;
      if (startLabel) {
        const r = resolveWhen(startLabel, cal, byName);
        if (r.ok) from = r.from;
        else warnings.push(`start: ${r.error}`);
      }
      if (endLabel) {
        const r = resolveWhen(endLabel, cal, byName);
        if (r.ok) to = r.to;
        else warnings.push(`end: ${r.error}`);
      }
      if (from !== null && to !== null && to < from)
        warnings.push('The end comes before the start');
    }

    const milestones = buildMilestones(raw, cal, byName, metrics);
    for (const m of milestones) {
      if (m.at === null) continue;
      if (from !== null && m.atEnd! < from)
        warnings.push(`Milestone "${m.title || m.rawDate}" is before the start`);
      if (to !== null && m.at > to)
        warnings.push(`Milestone "${m.title || m.rawDate}" is after the end`);
    }

    if (kind === 'event' && from !== null) events.push({ path: n.path, name, from, to, warnings });
    const loc = n.frontmatter.location;
    const entry: ChronoNote = {
      path: n.path,
      name,
      kind,
      tags: n.tags,
      from,
      to,
      startLabel,
      endLabel,
      milestones,
      warnings,
      location:
        typeof loc === 'string' && loc.trim()
          ? loc.trim().replace(/^\[\[(.+?)(?:\|.*)?\]\]$/, '$1')
          : null,
    };
    out.set(n.path, entry);
    cache?.notes.set(n, entry);
  }
  events.sort((a, b) => a.from - b.from);

  return { calendar: cal, eras, events, metrics, notes: out, timelineEnd, timelineStart };
}

function buildMilestones(
  raw: RawMilestone[],
  cal: ChronoCalendar,
  byName: Map<string, ChronoEra>,
  metrics: Map<string, string>
): ChronoMilestone[] {
  const milestones: ChronoMilestone[] = raw.map((rm) => {
    const r = resolveWhen(rm.rawDate, cal, byName);
    const metricsOut: Record<string, ChronoMetricValue> = {};
    const relations: Array<{ name: string; target: string }> = [];
    const links: string[] = [];
    let error: string | null = r.ok ? null : r.error;
    for (const bl of rm.bodyLines) {
      const f = FIELD_RE.exec(bl);
      if (f) {
        const key = metricKey(f[1]);
        const value = f[2];
        const link = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]$/.exec(value);
        if (metrics.has(key)) {
          if (NUMBER_RE.test(value)) metricsOut[key] = { kind: 'number', value: Number(value) };
          else if (link) metricsOut[key] = { kind: 'link', target: link[1].trim() };
          else error = error ?? `${f[1]}:: must be a number or a [[link]] (it's a metric)`;
        } else if (link) {
          relations.push({ name: key, target: link[1].trim() });
        }
      }
      for (const lm of bl.matchAll(LINK_RE)) links.push(lm[1].trim());
    }
    return {
      line: rm.line,
      endLine: rm.endLine,
      rawDate: rm.rawDate,
      title: rm.title,
      at: r.ok ? r.from : null,
      atEnd: r.ok ? r.to : null,
      precision: r.ok ? r.precision : 'year',
      metrics: metricsOut,
      relations,
      links: Array.from(new Set(links)),
      error,
      outOfOrder: null,
    };
  });
  markOutOfOrder(milestones, cal);
  return milestones;
}

/**
 * Milestones of one note's text as the editor sees it (line numbers are of `text` itself, so the
 * whole file including frontmatter can be passed).
 */
export function analyzeMilestones(
  text: string,
  cal: ChronoCalendar,
  eras: ChronoEra[],
  metrics: Map<string, string> = new Map()
): ChronoMilestone[] {
  const byName = new Map(eras.map((e) => [e.name.toLowerCase(), e]));
  return buildMilestones(scanMilestones(text).milestones, cal, byName, metrics);
}

/**
 * Move milestone `from` (with its text) so it sits before milestone `to` (or after the last one
 * when `to` equals the count). Dates are never changed. Returns the new text.
 */
export function moveMilestoneBlock(text: string, from: number, to: number): string {
  const { milestones } = scanMilestones(text);
  if (
    from < 0 ||
    from >= milestones.length ||
    to < 0 ||
    to > milestones.length ||
    to === from ||
    to === from + 1
  )
    return text;
  const lines = text.split('\n');
  const src = milestones[from];
  // A block runs to the line before the next milestone (blank lines included) or its own end.
  const blockEnd = from + 1 < milestones.length ? milestones[from + 1].line - 1 : src.endLine;
  const block = lines.slice(src.line, blockEnd + 1);
  while (block.length > 1 && !block.at(-1)!.trim()) block.pop();
  const insertAt = to < milestones.length ? milestones[to].line : milestones.at(-1)!.endLine + 1;
  const removed = blockEnd - src.line + 1;
  const out = lines.slice();
  out.splice(src.line, removed);
  const target = insertAt > src.line ? insertAt - removed : insertAt;
  const chunk = [...block, ''];
  if (to === milestones.length && target > 0 && out[target - 1]?.trim()) chunk.unshift('');
  out.splice(target, 0, ...chunk);
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

/**
 * Milestones are kept in the order written; reordering never rewrites dates. A milestone dated
 * before the one above it gets a warning and a suggested date between its neighbours.
 */
export function markOutOfOrder(ms: ChronoMilestone[], cal: ChronoCalendar): void {
  let prev: number | null = null;
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    m.outOfOrder = null;
    if (m.at === null) continue;
    if (prev !== null && m.at < prev) {
      const next = ms.slice(i + 1).find((x) => x.at !== null && x.at >= prev!)?.at ?? null;
      const target = next !== null ? prev + Math.floor((next - prev) / 2) : prev;
      // Keep the writer's precision where it fits; otherwise get finer until the date really
      // comes after the previous card (year 1350 starts before 1350-03).
      const order: ChronoPrecision[] = ['year', 'month', 'day'];
      const startAt = m.precision === 'era' ? 0 : order.indexOf(m.precision);
      let suggestion = formatOrdinal(target, cal, 'day');
      for (const p of order.slice(startAt)) {
        const text = formatOrdinal(target, cal, p);
        const parsed = parseDate(text, cal);
        if (parsed.ok && dateStart(parsed.date, cal) >= prev) {
          suggestion = text;
          break;
        }
      }
      m.outOfOrder = { suggestion };
    } else {
      prev = m.at;
    }
  }
}

// -------------------------------------------------------------------------------------------------
// Queries over the index
// -------------------------------------------------------------------------------------------------

/** Where a note's building ends: its end, or the end of the timeline when it's still open. */
export function effectiveEnd(n: ChronoNote, idx: ChronologyIndex): number | null {
  if (n.to !== null) return n.to;
  return idx.timelineEnd ?? (n.from !== null ? n.from : null);
}

export function isDated(n: ChronoNote): boolean {
  return n.kind === 'note' && (n.from !== null || n.to !== null);
}

export function erasAtDepth(idx: ChronologyIndex, depth: number): ChronoEra[] {
  return idx.eras.filter((e) => e.depth === depth && Number.isFinite(e.from) && e.to >= e.from);
}

export type EraState = 'filled' | 'hollow' | 'absent';

/** Filled = a milestone in that era; hollow = alive then but nothing written; absent = not alive. */
export function eraState(
  n: ChronoNote,
  era: { from: number; to: number },
  idx: ChronologyIndex
): EraState {
  const start = n.from ?? era.from;
  const end = effectiveEnd(n, idx);
  if (n.from === null && n.to === null) return 'absent';
  if (end === null || start > era.to || end < era.from) return 'absent';
  const filled = n.milestones.some(
    (m) => m.at !== null && m.at <= era.to && (m.atEnd ?? m.at) >= era.from
  );
  return filled ? 'filled' : 'hollow';
}

/** Latest recorded value of a metric at a moment (no interpolation). */
export function metricAt(
  n: ChronoNote,
  metric: string,
  at: number
): { value: ChronoMetricValue; recordedAt: number; rawDate: string } | null {
  const key = metricKey(metric);
  let best: { value: ChronoMetricValue; recordedAt: number; rawDate: string } | null = null;
  for (const m of n.milestones) {
    if (m.at === null || m.at > at || !(key in m.metrics)) continue;
    if (!best || m.at >= best.recordedAt)
      best = { value: m.metrics[key], recordedAt: m.at, rawDate: m.rawDate };
  }
  return best;
}

/** Relationships active within a span: a milestone's relation holds until the next milestone or the end. */
export function relationsDuring(
  n: ChronoNote,
  span: ChronoSpan,
  idx: ChronologyIndex
): Array<{ name: string; target: string; from: number; to: number }> {
  const dated = n.milestones.filter((m) => m.at !== null).sort((a, b) => a.at! - b.at!);
  const end = effectiveEnd(n, idx) ?? Number.MAX_SAFE_INTEGER;
  const out: Array<{ name: string; target: string; from: number; to: number }> = [];
  dated.forEach((m, i) => {
    const until = i + 1 < dated.length ? dated[i + 1].at! - 1 : end;
    if (m.at! > span.to || until < span.from) return;
    for (const r of m.relations) out.push({ ...r, from: m.at!, to: until });
    for (const target of m.links) out.push({ name: 'link', target, from: m.at!, to: until });
  });
  return out;
}

export interface GapResult {
  era: string;
  notes: Array<{ path: string; name: string }>;
}

/** Notes alive in an era (or several) with no milestone there. */
export function findGaps(
  idx: ChronologyIndex,
  opts: { era?: string; tag?: string; depth?: number; limit?: number } = {}
): GapResult[] {
  const eras = opts.era
    ? idx.eras.filter((e) => e.name.toLowerCase() === opts.era!.toLowerCase())
    : erasAtDepth(idx, opts.depth ?? 0);
  const limit = opts.limit ?? 200;
  return eras.map((era) => {
    const notes: Array<{ path: string; name: string }> = [];
    for (const n of idx.notes.values()) {
      if (!isDated(n)) continue;
      if (opts.tag && !hasTag(n.tags, opts.tag.toLowerCase().replace(/^#/, ''))) continue;
      if (eraState(n, era, idx) === 'hollow') notes.push({ path: n.path, name: n.name });
    }
    notes.sort((a, b) => a.name.localeCompare(b.name));
    return { era: era.name, notes: notes.slice(0, limit) };
  });
}

// -------------------------------------------------------------------------------------------------
// Query language (search box, Claude): tokens joined by AND
//   name words                 Valmora
//   @ 1350 | @ 1300..1400 | @ Second Age      time
//   tag:settlement  era:"Second Age"  event:"The Blight"  hollow
//   population:>3000  population:<=10  allied:[[Iron Pact]]
// -------------------------------------------------------------------------------------------------

export interface ChronoQuery {
  text: string[];
  tags: string[];
  era: string | null;
  event: string | null;
  hollow: boolean;
  span: string | null;
  metricFilters: Array<{ name: string; op: '>' | '>=' | '<' | '<=' | '='; value: number }>;
  relationFilters: Array<{ name: string; target: string }>;
}

export function parseChronoQuery(input: string): ChronoQuery {
  const q: ChronoQuery = {
    text: [],
    tags: [],
    era: null,
    event: null,
    hollow: false,
    span: null,
    metricFilters: [],
    relationFilters: [],
  };
  let rest = input;
  const at = /@\s*(.+?)\s*$/.exec(rest);
  if (at) {
    q.span = at[1].replace(/^"|"$/g, '');
    rest = rest.slice(0, at.index);
  }
  // key:value (key may be "quoted words"), "quoted text", or a bare word
  const tokenRe =
    /(?:"([^"]+)"|([A-Za-z][\w-]*)):("([^"]*)"|\[\[([^\]]+)\]\]|([<>]=?|=)?(-?\d+(?:\.\d+)?)(?=\s|$)|\S+)|"([^"]*)"|(\S+)/g;
  for (const m of rest.matchAll(tokenRe)) {
    const rawKey = m[1] ?? m[2];
    if (rawKey) {
      const key = rawKey.trim().toLowerCase();
      const value = m[3];
      const quoted = m[4];
      const link = m[5];
      if (key === 'tag') q.tags.push((quoted ?? value).replace(/^#/, '').toLowerCase());
      else if (key === 'era') q.era = quoted ?? value;
      else if (key === 'event') q.event = quoted ?? value;
      else if (link) q.relationFilters.push({ name: metricKey(key), target: link.trim() });
      else if (m[7] !== undefined) {
        q.metricFilters.push({
          name: metricKey(key),
          op: (m[6] as ChronoQuery['metricFilters'][0]['op']) ?? '=',
          value: Number(m[7]),
        });
      } else q.text.push(m[0]);
    } else if (m[8] !== undefined) q.text.push(m[8]);
    else if (m[9]) {
      if (m[9].toLowerCase() === 'hollow') q.hollow = true;
      else q.text.push(m[9]);
    }
  }
  return q;
}

export interface ChronoQueryResult {
  path: string;
  name: string;
  /** Milestones inside the queried time, if any. */
  milestones: Array<{ rawDate: string; title: string; line: number }>;
}

export function runChronoQuery(
  idx: ChronologyIndex,
  input: string
): { results: ChronoQueryResult[]; error: string | null } {
  const q = parseChronoQuery(input);
  const erasByName = new Map(idx.eras.map((e) => [e.name.toLowerCase(), e]));
  let span: ChronoSpan | null = null;
  if (q.span) {
    const range = /^(.+?)\s*\.\.\s*(.+)$/.exec(q.span);
    if (range) {
      const a = resolveWhen(range[1], idx.calendar, erasByName);
      const b = resolveWhen(range[2], idx.calendar, erasByName);
      if (!a.ok) return { results: [], error: a.error };
      if (!b.ok) return { results: [], error: b.error };
      span = { from: a.from, to: b.to };
    } else {
      const r = resolveWhen(q.span, idx.calendar, erasByName);
      if (!r.ok) return { results: [], error: r.error };
      span = { from: r.from, to: r.to };
    }
  }
  let eraSpan: ChronoEra | null = null;
  if (q.era) {
    eraSpan = erasByName.get(q.era.toLowerCase()) ?? null;
    if (!eraSpan) return { results: [], error: `No era named "${q.era}"` };
  }
  let eventSpan: ChronoSpan | null = null;
  if (q.event) {
    const ev = idx.events.find((e) => e.name.toLowerCase() === q.event!.toLowerCase());
    if (!ev) return { results: [], error: `No event named "${q.event}"` };
    eventSpan = { from: ev.from, to: ev.to ?? idx.timelineEnd ?? ev.from };
  }
  const window: ChronoSpan | null =
    eventSpan ?? (eraSpan ? { from: eraSpan.from, to: eraSpan.to } : span);
  const results: ChronoQueryResult[] = [];
  for (const n of idx.notes.values()) {
    // Results are world notes; eras, events and metric definitions describe the timeline itself.
    if (n.kind !== 'note') continue;
    if (q.text.length && !q.text.every((t) => n.name.toLowerCase().includes(t.toLowerCase())))
      continue;
    if (q.tags.length && !q.tags.every((t) => hasTag(n.tags, t))) continue;
    const end = effectiveEnd(n, idx);
    if (window) {
      if (n.from === null && n.to === null) continue;
      const start = n.from ?? window.from;
      if (end === null || start > window.to || end < window.from) continue;
    }
    if (q.hollow) {
      if (!window) return { results: [], error: 'hollow needs an era, event or @ time' };
      if (eraState(n, window, idx) !== 'hollow') continue;
    }
    const at = window ? window.to : Number.MAX_SAFE_INTEGER;
    if (
      !q.metricFilters.every((f) => {
        const v = metricAt(n, f.name, at);
        if (!v || v.value.kind !== 'number') return false;
        if (window && v.recordedAt < window.from && !eraSpan && !eventSpan && !span) return false;
        const x = v.value.value;
        return f.op === '>'
          ? x > f.value
          : f.op === '>='
            ? x >= f.value
            : f.op === '<'
              ? x < f.value
              : f.op === '<='
                ? x <= f.value
                : x === f.value;
      })
    ) {
      continue;
    }
    if (q.relationFilters.length) {
      const rels = relationsDuring(n, window ?? { from: 0, to: Number.MAX_SAFE_INTEGER }, idx);
      const metricLinks = (name: string, target: string) => {
        const v = metricAt(n, name, at);
        return v?.value.kind === 'link' && v.value.target.toLowerCase() === target.toLowerCase();
      };
      if (
        !q.relationFilters.every(
          (f) =>
            rels.some(
              (r) => r.name === f.name && r.target.toLowerCase() === f.target.toLowerCase()
            ) || metricLinks(f.name, f.target)
        )
      ) {
        continue;
      }
    }
    const milestones = n.milestones
      .filter(
        (m) => m.at !== null && (!window || (m.at <= window.to && (m.atEnd ?? m.at) >= window.from))
      )
      .map((m) => ({ rawDate: m.rawDate, title: m.title, line: m.line }));
    results.push({ path: n.path, name: n.name, milestones });
  }
  results.sort((a, b) => a.name.localeCompare(b.name));
  return { results, error: null };
}

// -------------------------------------------------------------------------------------------------
// Compact summary (for Claude: one short line per note)
// -------------------------------------------------------------------------------------------------

export function chronologySummary(
  idx: ChronologyIndex,
  opts: { tag?: string; era?: string; offset?: number; limit?: number } = {}
): { text: string; total: number; shown: number } {
  const cal = idx.calendar;
  const year = (o: number) => ordinalToDate(o, cal).year;
  const top = erasAtDepth(idx, 0);
  const lines: string[] = [];
  lines.push(`calendar ${cal.monthsPerYear}x${cal.daysPerMonth}`);
  const eraLine = (e: ChronoEra) =>
    `${'  '.repeat(e.depth)}${e.name} ${e.startYear}-${e.endYear}${e.warnings.length ? ' !' + e.warnings.join('; ') : ''}`;
  lines.push(`eras (${idx.eras.length}):`);
  for (const e of idx.eras) lines.push(`  ${eraLine(e)}`);
  if (idx.events.length) {
    lines.push(`events (${idx.events.length}):`);
    for (const ev of idx.events)
      lines.push(`  ${ev.name} ${year(ev.from)}-${ev.to === null ? '…' : year(ev.to)}`);
  }
  if (idx.metrics.size) lines.push(`metrics: ${Array.from(idx.metrics.keys()).join(', ')}`);
  let notes = Array.from(idx.notes.values()).filter(isDated);
  if (opts.tag)
    notes = notes.filter((n) => hasTag(n.tags, opts.tag!.toLowerCase().replace(/^#/, '')));
  if (opts.era) {
    const era = idx.eras.find((e) => e.name.toLowerCase() === opts.era!.toLowerCase());
    if (era) notes = notes.filter((n) => eraState(n, era, idx) !== 'absent');
  }
  notes.sort((a, b) => (a.from ?? 0) - (b.from ?? 0) || a.name.localeCompare(b.name));
  const offset = opts.offset ?? 0;
  const limit = opts.limit ?? 300;
  const page = notes.slice(offset, offset + limit);
  lines.push(
    `notes ${offset + 1}-${offset + page.length} of ${notes.length} (era marks: ● filled ○ hollow, by top-level era order):`
  );
  for (const n of page) {
    const span = `${n.from === null ? '?' : year(n.from)}-${n.to === null ? '…' : year(n.to)}`;
    const marks = top
      .map((e, i) => {
        const s = eraState(n, e, idx);
        return s === 'absent' ? '' : `${i + 1}${s === 'filled' ? '●' : '○'}`;
      })
      .filter(Boolean)
      .join(' ');
    const warn = n.warnings.length + n.milestones.filter((m) => m.error || m.outOfOrder).length;
    lines.push(
      `${n.name} ${span} | ${marks || '-'} | ${n.milestones.length}ms${warn ? ` | ${warn}!` : ''}`
    );
  }
  if (offset + page.length < notes.length)
    lines.push(`… ${notes.length - offset - page.length} more (use offset)`);
  return { text: lines.join('\n'), total: notes.length, shown: page.length };
}

// -------------------------------------------------------------------------------------------------
// Calendar changes: what would stop fitting
// -------------------------------------------------------------------------------------------------

export interface CalendarConflict {
  path: string;
  where: string;
  value: string;
  problem: string;
}

/** Every date in the vault that wouldn't be valid under `next`. Nothing is rewritten. */
export function calendarConflicts(
  notes: Iterable<ChronoSourceNote>,
  next: ChronoCalendar
): CalendarConflict[] {
  const out: CalendarConflict[] = [];
  const check = (path: string, where: string, value: string | null) => {
    if (!value || !DATE_RE.test(value.trim())) return;
    const r = parseDate(value, next);
    if (!r.ok) out.push({ path, where, value, problem: r.error });
  };
  for (const n of notes) {
    check(n.path, 'start:', frontmatterDateText(n.frontmatter.start));
    check(n.path, 'end:', frontmatterDateText(n.frontmatter.end));
    const { milestones, lifespan } = scanMilestones(n.body);
    check(n.path, '@@ start', lifespan.start ?? null);
    check(n.path, '@@ end', lifespan.end ?? null);
    const tagLife = lifespanTags(n.body);
    check(n.path, '#start', tagLife.start ?? null);
    check(n.path, '#end', tagLife.end ?? null);
    for (const m of milestones) check(n.path, `line ${m.line + 1}`, m.rawDate);
  }
  return out;
}

/** Where a new milestone with this date belongs in a note body (line index to insert before). */
export function milestoneInsertLine(
  body: string,
  at: number,
  cal: ChronoCalendar,
  erasByName: Map<string, ChronoEra>
): number {
  const { milestones } = scanMilestones(body);
  for (const m of milestones) {
    const r = resolveWhen(m.rawDate, cal, erasByName);
    if (r.ok && r.from > at) return m.line;
  }
  const lines = body.split('\n');
  let end = lines.length;
  while (end > 0 && !lines[end - 1].trim()) end--;
  return end;
}
