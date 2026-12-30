/** Fills in a list (0.36): which notes belong in it, in which order, and what is shown of each. Pure. */
import { kinWord, namesIn, type Relative } from '../canvas/family';
import {
  daysPerYear, formatOrdinal, frontmatterDateText, metricAt, metricKey, relationsDuring, resolveWhen, type ChronologyIndex, type ChronoNote,
} from '../chronology/chronology';
import { tagFieldOf, tagLabel } from '../noteDetails';
import type { ParsedNote } from '../types';
import { nameIn, splitValues, type Condition, type ListQuery, type Problem, type PropOp } from './query';

export interface ListEnv {
  notes: Readonly<Record<string, ParsedNote>>;
  chrono?: ChronologyIndex | null;
  /** The year of the world someone is looking at; null: as things are in the end. */
  year: number | null;
  /** The note the list stands in: `[[this]]`. It is never in its own list. */
  self?: string;
  /** The picture of a note, for cards. */
  picture?: (note: ParsedNote) => string | undefined;
}
/** A bit of text; with `note` it leads there. */
export interface Piece {
  text: string;
  note?: string;
}
export interface ListItem {
  path: string;
  title: string;
  /** One for each column. */
  cells: Piece[][];
  picture?: string;
}
export interface ListGroup {
  /** Empty when the list has no groups. */
  name: Piece | null;
  items: ListItem[];
}
export interface ListResult {
  columns: string[];
  groups: ListGroup[];
  /** Notes that fit, also those the limit cut off. */
  total: number;
  problems: Problem[];
}

const GROUP_KEYS = /^(?:member ?of|(?:faction|group|guild|order|house|clan|organi[sz]ation|affiliation|allegiance|company|crew|team|party|family|school|army|tribe|cult|gang|council|union)s?)$/;
const MEMBER_KEYS = /^(?:members?|leaders?|people|captain|commander|founders?|officers?|ranks?)$/;
const PLACE_KEYS = /^(?:in|place|location|home|residence|lives in|region|area|city|town|village|country|kingdom|province|district|seat|base|headquarters|part of)$/;
const GONE = /^(?:dead|deceased|died|killed|slain|fallen|executed|destroyed|gone|extinct|lost|disbanded|dissolved|ruined|former|late|abandoned)\b/i;

export const plainKey = (k: string): string => k.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
const low = (s: string) => s.toLowerCase();
const base = (p: string) => p.slice(p.lastIndexOf('/') + 1).replace(/\.md$/i, '');
const plainTag = (s: string) => low(s).replace(/[-_\s]+/g, ' ');

/** Names of all notes, once for each state of the vault. */
const finders = new WeakMap<object, Map<string, string>>();
export function noteFinder(notes: Readonly<Record<string, ParsedNote>>): (name: string) => string | undefined {
  let by = finders.get(notes);
  if (!by) {
    by = new Map();
    const all = Object.values(notes);
    for (const n of all) for (const a of n.aliases) by.set(low(a), n.path);
    for (const n of all) by.set(low(n.title), n.path);
    for (const n of all) by.set(low(base(n.path)), n.path);
    for (const n of all) by.set(low(n.path).replace(/\.md$/, ''), n.path);
    finders.set(notes, by);
  }
  const found = by;
  return (name) => found.get(low(name.trim()).replace(/\.md$/, '')) ?? found.get(low(base(name.trim())));
}
/** Details of a note under plain names: `lives_in` and `Lives in` are the same. */
const plain = new WeakMap<object, Map<string, unknown>>();
function details(n: ParsedNote): Map<string, unknown> {
  let m = plain.get(n);
  if (!m) plain.set(n, (m = new Map(Object.entries(n.frontmatter ?? {}).map(([k, v]) => [plainKey(k), v]))));
  return m;
}

/** Relations between people, from the details of every note and whichever side wrote them. */
const kins = new WeakMap<object, Map<string, Map<Relative, Set<string>>>>();
function kinship(env: ListEnv, find: (n: string) => string | undefined): Map<string, Map<Relative, Set<string>>> {
  let all = kins.get(env.notes);
  if (all) return all;
  all = new Map();
  const put = (a: string, as: Relative, b: string) => {
    if (a === b) return;
    let m = all!.get(a);
    if (!m) all!.set(a, (m = new Map()));
    let s = m.get(as);
    if (!s) m.set(as, (s = new Set()));
    s.add(b);
  };
  const back: Record<Relative, Relative> = { parent: 'child', child: 'parent', partner: 'partner', sibling: 'sibling' };
  for (const n of Object.values(env.notes))
    for (const [k, v] of Object.entries(n.frontmatter ?? {})) {
      const as = kinWord(k);
      if (as) for (const name of namesIn(v)) {
        const other = find(name) ?? `name:${low(name)}`;
        put(n.path, as, other);
        put(other, back[as], n.path);
      }
    }
  // Children of the same parents are brothers and sisters, also when nobody wrote it down.
  for (const m of [...all.values()]) {
    const children = [...(m.get('child') ?? [])];
    for (const a of children) for (const b of children) put(a, 'sibling', b);
  }
  kins.set(env.notes, all);
  return all;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
type Sortable = number | string | null;
const compare = (a: Sortable, b: Sortable): number => (typeof a === 'number' && typeof b === 'number' ? a - b : collator.compare(String(a), String(b)));

export function runList(q: ListQuery, env: ListEnv): ListResult {
  const problems: Problem[] = [];
  const say = (text: string) => {
    if (!problems.some((p) => p.text === text)) problems.push({ line: 0, text });
  };
  const find = noteFinder(env.notes);
  const { chrono } = env;
  const cal = chrono?.calendar ?? { monthsPerYear: 12, daysPerMonth: 30 };
  const days = daysPerYear(cal);
  const eras = new Map((chrono?.eras ?? []).map((e) => [low(e.name), e]));
  const when = (text: string) => {
    const r = resolveWhen(nameIn(text), cal, eras);
    return r.ok ? r : null;
  };
  const target = (name: string): { path?: string; name: string } => {
    const path = /^this$/i.test(name.trim()) ? env.self : find(name);
    return { path, name: path ? env.notes[path]?.title ?? base(path) : name };
  };
  const chronoOf = (n: ParsedNote): ChronoNote | undefined => chrono?.notes.get(n.path);
  const yearOf = (o: number) => Math.floor(o / days);
  const text = (v: unknown): string => (v instanceof Date ? frontmatterDateText(v)! : v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  // `faction: [[Iron Pact]]` without quotes is a list in a list for YAML.
  const values = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap((x) => (Array.isArray(x) ? [`[[${x.map(text).join(', ')}]]`] : values(x))) : typeof v === 'string' ? splitValues(v) : [text(v)]).filter(Boolean);

  const pieces = (s: string): Piece[] => {
    const out: Piece[] = [];
    let at = 0;
    for (const m of s.matchAll(/\[\[([^\]|#]+)(#[^\]|]*)?(?:\|([^\]]*))?\]\]/g)) {
      if (m.index > at) out.push({ text: s.slice(at, m.index) });
      const path = find(m[1]);
      out.push({ text: m[3]?.trim() || base(m[1].trim()), ...(path ? { note: path } : {}) });
      at = m.index + m[0].length;
    }
    if (at < s.length) out.push({ text: s.slice(at) });
    return out;
  };
  const joined = (list: Piece[][]): Piece[] => list.flatMap((p, i) => (i ? [{ text: ', ' }, ...p] : p));
  const life = (n: ParsedNote): [number | null, number | null] => {
    const c = chronoOf(n);
    return c ? [c.from, c.to] : [null, null];
  };
  const status = (n: ParsedNote): string => text(details(n).get('status') ?? details(n).get('state'));
  const isGone = (n: ParsedNote): boolean => GONE.test(status(n).trim());

  const aliveIn = (n: ParsedNote, from: number, to: number): boolean => {
    const [a, b] = life(n);
    // Without any date, a note that says "dead" is; everything else has always been there.
    if (a === null && b === null) return !isGone(n);
    return (a === null || a <= to) && (b === null || b >= from);
  };
  const alive = (n: ParsedNote, c: { when?: string }): boolean => {
    if (c.when) {
      const w = when(c.when);
      if (!w) return say(`“${c.when}” is neither a date nor an era.`), false;
      return aliveIn(n, w.from, w.to);
    }
    if (env.year !== null) return aliveIn(n, env.year * days, (env.year + 1) * days - 1);
    return life(n)[1] === null && !isGone(n);
  };

  /** Relationships of milestones that hold at the moment looked at. */
  const relations = (n: ParsedNote): Array<{ name: string; target: string }> => {
    const c = chronoOf(n);
    if (!c || !chrono || !c.milestones.some((m) => m.relations.length)) return [];
    const span = env.year === null ? { from: Number.MAX_SAFE_INTEGER / 2, to: Number.MAX_SAFE_INTEGER / 2 } : { from: env.year * days, to: (env.year + 1) * days - 1 };
    if (env.year !== null) return relationsDuring(c, span, chrono);
    const last = [...c.milestones].filter((m) => m.at !== null).sort((x, y) => x.at! - y.at!).at(-1);
    return last?.relations ?? [];
  };
  const names = (v: unknown, t: { path?: string; name: string }): boolean => namesIn(v).some((s) => (t.path ? find(s) === t.path : false) || low(s) === low(t.name));
  const inTags = (n: ParsedNote, field: 'group' | 'location', t: { name: string }): boolean =>
    n.tags.some((tag) => tagFieldOf(tag) === field && tag.split('/').slice(1).some((part) => plainTag(part) === plainTag(t.name)));

  const members = new Map<string, boolean>();
  const memberOf = (n: ParsedNote, t: { path?: string; name: string }): boolean => {
    const key = `${n.path}|${t.path ?? t.name}`;
    const known = members.get(key);
    if (known !== undefined) return known;
    let yes = inTags(n, 'group', t);
    if (!yes) for (const [k, v] of details(n)) if (GROUP_KEYS.test(k) && names(v, t)) { yes = true; break; }
    if (!yes) yes = relations(n).some((r) => GROUP_KEYS.test(plainKey(r.name)) && names(r.target, t));
    const group = t.path ? env.notes[t.path] : undefined;
    if (!yes && group) for (const [k, v] of details(group)) if (MEMBER_KEYS.test(k) && names(v, { path: n.path, name: n.title })) { yes = true; break; }
    members.set(key, yes);
    return yes;
  };
  const places = new Map<string, boolean>();
  const inPlace = (n: ParsedNote, t: { path?: string; name: string }, depth = 0): boolean => {
    if (n.path === t.path) return false;
    const key = `${n.path}|${t.path ?? t.name}`;
    const known = places.get(key);
    if (known !== undefined) return known;
    places.set(key, false);
    let yes = inTags(n, 'location', t);
    if (!yes)
      for (const [k, v] of details(n)) {
        if (!PLACE_KEYS.test(k)) continue;
        // A house in a town in the kingdom is in the kingdom.
        yes = names(v, t) || (depth < 12 && namesIn(v).some((s) => { const p = find(s); return p !== undefined && env.notes[p] !== undefined && inPlace(env.notes[p], t, depth + 1); }));
        if (yes) break;
      }
    places.set(key, yes);
    return yes;
  };
  const linksTo = (n: ParsedNote, t: { path?: string; name: string }): boolean => n.links.some((l) => !l.isEmbed && (t.path ? find(l.target) === t.path : low(l.target) === low(t.name)));

  const relatives = (of: { path?: string; name: string }, as: string): Set<string> => {
    const all = kinship(env, find);
    const start = of.path ?? `name:${low(of.name)}`;
    const step = (p: string, r: Relative) => all.get(p)?.get(r) ?? new Set<string>();
    if (as !== 'descendant' && as !== 'ancestor') return step(start, as as Relative);
    const out = new Set<string>();
    const todo = [start];
    while (todo.length) for (const p of step(todo.pop()!, as === 'descendant' ? 'child' : 'parent')) if (!out.has(p) && p !== start) out.add(p), todo.push(p);
    return out;
  };

  // ---- What a note says about something ----

  const ageOf = (n: ParsedNote): number | null => {
    const [a, b] = life(n);
    if (a === null) return null;
    const now = env.year === null ? b ?? chrono?.timelineEnd ?? null : Math.min(b ?? Infinity, (env.year + 1) * days - 1);
    return now === null || now < a ? null : Math.floor((now - a) / days);
  };
  /** The value to sort by, and the text to show. */
  const about = (n: ParsedNote, key: string): { sort: Sortable; show: Piece[]; list: string[] } => {
    const k = plainKey(key);
    const plainText = (s: string, sort: Sortable = s || null) => ({ sort, show: s ? [{ text: s }] : [], list: s ? [s] : [] });
    const [a, b] = life(n);
    const date = (o: number | null, end = false) => plainText(o === null ? '' : dateOf(o, end), o);
    const day = (ms: number) => plainText(new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }), ms);
    const given = details(n).get(k);
    switch (k) {
      case 'name': case 'title': case 'note': return { sort: n.title, show: [{ text: n.title, note: n.path }], list: [n.title] };
      case 'start': case 'born': case 'from': if (given === undefined || k === 'start') return date(a); break;
      case 'end': case 'died': case 'until': if (given === undefined || k === 'end') return date(b, true); break;
      case 'life': case 'years': return plainText(a === null && b === null ? '' : `${a === null ? '?' : yearOf(a)} – ${b === null ? '' : yearOf(b)}`.trim(), a ?? b);
      case 'age': if (given === undefined) { const v = ageOf(n); return plainText(v === null ? '' : String(v), v); } break;
      case 'tags': case 'tag': return plainText(n.tags.filter((t) => tagFieldOf(t) === 'tag').map((t) => `#${t}`).join(' '));
      case 'group': case 'groups': if (given === undefined) { const g = n.tags.filter((t) => tagFieldOf(t) === 'group').map(tagLabel); return { sort: g[0] ?? null, show: joined(g.map(named)), list: g }; } break;
      case 'location': case 'place': if (given === undefined) { const g = n.tags.filter((t) => tagFieldOf(t) === 'location').map((t) => tagLabel(t)); return { sort: g[0] ?? null, show: joined(g.map(named)), list: g }; } break;
      case 'folder': return plainText(n.path.includes('/') ? n.path.slice(0, n.path.lastIndexOf('/')) : '');
      case 'words': return plainText(String(n.wordCount), n.wordCount);
      case 'links': return plainText(String(n.links.length), n.links.length);
      case 'excerpt': case 'text': return plainText(n.excerpt);
      case 'changed': case 'modified': return day(n.modifiedAt);
      case 'created': return day(n.createdAt);
    }
    if (given !== undefined && given !== null && given !== '') {
      const list = values(given);
      const one = list.length === 1 ? list[0] : '';
      const num = one && /^-?\d+(?:[.,]\d+)?$/.test(one) ? Number(one.replace(',', '.')) : null;
      return { sort: num ?? list.map((s) => pieces(s).map((p) => p.text).join('')).join(', '), show: joined(list.map(pieces)), list: list.map((s) => pieces(s).map((p) => p.text).join('')) };
    }
    // Numbers and words that change over the years, from milestones.
    const c = chronoOf(n);
    const m = c && chrono?.metrics.has(metricKey(key)) ? metricAt(c, key, env.year === null ? Number.MAX_SAFE_INTEGER : (env.year + 1) * days - 1) : null;
    if (m) {
      const v = m.value;
      if (v.kind === 'number') return plainText(v.value.toLocaleString(), v.value);
      return { sort: base(v.target), show: pieces(`[[${v.target}]]`), list: [v.target] };
    }
    const rel = relations(n).filter((r) => plainKey(r.name) === k);
    return rel.length ? { sort: rel[0].target, show: joined(rel.map((r) => pieces(`[[${r.target}]]`))), list: rel.map((r) => r.target) } : { sort: null, show: [], list: [] };
  };
  const named = (name: string): Piece[] => {
    const p = find(name);
    return [{ text: p ? env.notes[p]?.title ?? name : name, ...(p ? { note: p } : {}) }];
  };
  /** A year when the date is a whole one, otherwise as exact as it was written. */
  const dateOf = (o: number, end: boolean): string => {
    const rest = end ? o + 1 : o;
    if (rest % days === 0) return String(yearOf(o));
    return rest % cal.daysPerMonth === 0 ? formatOrdinal(o, cal, 'month') : formatOrdinal(o, cal, 'day');
  };

  const DATED = /^(?:start|end|born|died|from|until)$/;
  const property = (n: ParsedNote, key: string, op: PropOp, value: string): boolean => {
    const has = about(n, key);
    if (op === 'is set') return has.list.length > 0;
    if (op === 'is empty') return has.list.length === 0;
    const wanted = splitValues(value).map((v) => (/^\[\[this\]\]$/i.test(v) ? target('this').name : nameIn(v)));
    const same = (a: string, b: string) => {
      if (low(a) === low(b)) return true;
      const p = find(a);
      return p !== undefined && p === find(b);
    };
    const contains = (h: string, w: string) => low(h).includes(low(w));
    if (op === 'is') return wanted.some((w) => has.list.some((h) => same(h, w)) || (typeof has.sort === 'number' && Number(w) === has.sort));
    if (op === 'is not') return !wanted.some((w) => has.list.some((h) => same(h, w)));
    if (op === 'contains') return wanted.some((w) => has.list.some((h) => contains(h, w)));
    if (op === 'does not contain') return !wanted.some((w) => has.list.some((h) => contains(h, w)));
    if (op === 'before' || op === 'after' || DATED.test(plainKey(key))) {
      const to = when(wanted[0] ?? '');
      if (!to) return say(`“${value}” is neither a date nor an era.`), false;
      const own = DATED.test(plainKey(key)) && typeof has.sort === 'number' ? { from: has.sort, to: has.sort } : when(has.list[0] ?? '');
      if (!own) return false;
      if (op === 'before' || op === '<') return own.from < to.from;
      if (op === 'after' || op === '>') return own.to > to.to;
      return op === '<=' ? own.from <= to.to : own.to >= to.from;
    }
    const a = typeof has.sort === 'number' ? has.sort : parseFloat(String(has.sort ?? '').replace(/,/g, ''));
    const b = parseFloat((wanted[0] ?? '').replace(/,/g, ''));
    if (Number.isNaN(b)) return say(`“${value}” isn’t a number.`), false;
    return Number.isNaN(a) ? false : op === '>' ? a > b : op === '<' ? a < b : op === '>=' ? a >= b : a <= b;
  };

  // Things named in conditions are looked up once.
  const tests = q.where.map((c): ((n: ParsedNote) => boolean) => {
    const test = ((c: Condition): ((n: ParsedNote) => boolean) => {
      const known = (name: string, must = true) => {
        const t = target(name);
        if (/^this$/i.test(name.trim()) && !t.path) say('[[this]] needs a note around the list.');
        else if (must && !t.path) say(`There is no note “${name}”.`);
        return t;
      };
      switch (c.t) {
        case 'alive': return (n) => alive(n, c);
        case 'member': { const t = known(c.of, false); return (n) => memberOf(n, t); }
        case 'in': { const t = known(c.place, false); return (n) => inPlace(n, t); }
        case 'linksTo': { const t = known(c.note, false); return (n) => linksTo(n, t); }
        case 'linkedFrom': {
          const t = known(c.note);
          const from = t.path ? env.notes[t.path] : undefined;
          const all = new Set((from?.links ?? []).filter((l) => !l.isEmbed).map((l) => find(l.target)));
          return (n) => all.has(n.path);
        }
        case 'tag': { const t = low(c.tag); return (n) => n.tags.some((x) => low(x) === t || low(x).startsWith(`${t}/`)); }
        case 'name': { const t = low(c.text); return (n) => low(n.title).includes(t) || n.aliases.some((a) => low(a).includes(t)); }
        case 'kin': { const all = relatives(known(c.of, false), c.as); return (n) => all.has(n.path); }
        case 'prop': return (n) => property(n, c.key, c.op, c.value);
      }
    })(c);
    return c.not ? (n) => !test(n) : test;
  });

  const tags = q.from.flatMap((f) => (f.t === 'tag' ? [low(f.tag)] : []));
  const folders = q.from.flatMap((f) => (f.t === 'folder' ? [`${low(f.folder)}/`] : []));
  const found: ParsedNote[] = [];
  for (const n of Object.values(env.notes)) {
    if (n.path === env.self) continue;
    if (q.from.length && !folders.some((f) => low(n.path).startsWith(f)) && !(tags.length && n.tags.some((x) => tags.some((t) => low(x) === t || low(x).startsWith(`${t}/`))))) continue;
    if (tests.length && !(q.match === 'any' ? tests.some((t) => t(n)) : tests.every((t) => t(n)))) continue;
    found.push(n);
  }

  const order = q.sort.length ? q.sort : [{ key: 'name', desc: false }];
  const keyed = found.map((n) => ({ n, k: order.map((s) => about(n, s.key).sort) }));
  keyed.sort((x, y) => {
    for (let i = 0; i < order.length; i++) {
      const [a, b] = [x.k[i], y.k[i]];
      // Notes that say nothing come last, whichever way it goes.
      if (a === null || b === null) {
        if (a !== b) return a === null ? 1 : -1;
        continue;
      }
      const d = compare(a, b);
      if (d) return order[i].desc ? -d : d;
    }
    return collator.compare(x.n.title, y.n.title);
  });
  const shown = q.limit ? keyed.slice(0, q.limit) : keyed;

  const item = (n: ParsedNote): ListItem => {
    const picture = q.as === 'cards' ? env.picture?.(n) : undefined;
    return { path: n.path, title: n.title, cells: q.show.map((s) => about(n, s).show), ...(picture ? { picture } : {}) };
  };
  const groups: ListGroup[] = [];
  if (!q.group) groups.push({ name: null, items: shown.map((x) => item(x.n)) });
  else {
    const by = new Map<string, { sort: Sortable; group: ListGroup }>();
    for (const { n } of shown) {
      const v = about(n, q.group);
      // Someone in two groups stands under both.
      const parts = v.list.length > 1 ? v.list.map((s) => ({ sort: s as Sortable, name: named(s)[0] })) : [{ sort: v.sort, name: v.show.length === 1 ? v.show[0] : { text: v.show.map((p) => p.text).join('') } }];
      for (const p of parts) {
        const key = low(p.name.text);
        let g = by.get(key);
        if (!g) by.set(key, (g = { sort: p.sort, group: { name: p.name.text ? p.name : { text: 'Not said' }, items: [] } }));
        g.group.items.push(item(n));
      }
    }
    groups.push(...[...by.entries()].sort(([a, x], [b, y]) => (a === '' ? 1 : b === '' ? -1 : compare(x.sort, y.sort))).map(([, g]) => g.group));
  }
  return { columns: q.show, groups, total: found.length, problems };
}

export const columnName = (key: string): string => key.charAt(0).toUpperCase() + key.slice(1).replace(/[_-]+/g, ' ');
