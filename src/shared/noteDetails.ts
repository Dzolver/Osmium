/**
 * The note details form (0.14): reads and writes a note's properties block, so tags, places,
 * groups and dates are filled in as fields instead of typed as Markdown.
 *
 * What the form writes is ordinary frontmatter that any Markdown app can read:
 *   Tags / Location / Group → `tags:` (`location/…` and `group/…` for the last two)
 *   Starts / Ends           → `start:` and `end:`
 */
import { parse as parseYaml } from 'yaml';
import { DATE_RE, lifespanTags } from './chronology/chronology';
import { extractFrontmatter, inlineTagRegex, isTagLikeColor, maskCodeRegions } from './parser/markdownParser';
import { setFrontmatter } from './parser/frontmatterEdit';
import { isLookProperty } from './paper';

export type TagField = 'tag' | 'location' | 'group';
const PREFIX: Record<TagField, string> = { tag: '', location: 'location/', group: 'group/' };

export interface NoteProperty {
  key: string;
  text: string;
  /** False for nested values, which can only be edited in source mode. */
  editable: boolean;
}

export interface NoteDetails {
  tag: string[];
  location: string[];
  group: string[];
  /** The `location:` property (Chronology reads it), shown in the Location field too. */
  place: string;
  start: string;
  end: string;
  properties: NoteProperty[];
  /** Tags written as `#tag` in the note's text. */
  textTags: string[];
  /** Lifespan written in the text as `#start/…` or `#end/…`. */
  textStart: string | null;
  textEnd: string | null;
  /** How many `#tags` stand on lines of their own, which "Move into the form" can tidy up. */
  movable: number;
  error: string | null;
}

const HANDLED = new Set(['tags', 'tag', 'start', 'end', 'font']);

const scalarText = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

function frontmatterTags(fm: Record<string, unknown>): string[] {
  const raw = fm.tags ?? fm.tag;
  const list = typeof raw === 'string' ? raw.split(/[\s,]+/) : Array.isArray(raw) ? raw.map(scalarText) : [];
  return dedupe(list.map((t) => t.trim().replace(/^#+/, '').replace(/\/+$/, '')).filter(Boolean));
}

function dedupe(tags: string[]): string[] {
  const seen = new Set<string>();
  return tags.filter((t) => {
    const k = t.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function tagFieldOf(tag: string): TagField {
  if (/^location\/./i.test(tag)) return 'location';
  if (/^group\/./i.test(tag)) return 'group';
  return 'tag';
}

/** The part of a tag shown in its field: "location/Old-Harbor" → "Old Harbor". */
export function tagLabel(tag: string): string {
  const field = tagFieldOf(tag);
  const rest = tag.slice(PREFIX[field].length);
  return field === 'tag' ? rest : rest.replace(/-/g, ' ');
}

/** What someone typed, as tags: "Old Harbor, inn" in Location → location/Old-Harbor, location/inn. */
export function toTags(field: TagField, typed: string): string[] {
  const out: string[] = [];
  for (const part of typed.split(',')) {
    const clean = part
      .trim()
      .replace(/^#+/, '')
      .replace(/\s+/g, '-')
      .replace(/[^\p{L}\p{N}\p{M}_\-/]/gu, '')
      .replace(/\/{2,}/g, '/')
      .replace(/^[-/]+|[-/]+$/g, '');
    if (!clean) continue;
    out.push(field !== 'tag' && tagFieldOf(clean) === field ? clean : PREFIX[field] + clean);
  }
  return dedupe(out);
}

export function readNoteDetails(content: string): NoteDetails {
  const { frontmatter: fm, error, bodyStartOffset } = extractFrontmatter(content);
  const body = content.slice(bodyStartOffset);
  const tags = frontmatterTags(fm);
  const have = new Set(tags.map((t) => t.toLowerCase()));
  const life = body.includes('#') ? lifespanTags(body) : {};
  const place = typeof fm.location === 'string' ? fm.location.trim().replace(/^\[\[(.+?)(?:\|.*)?\]\]$/, '$1') : '';
  const properties = Object.entries(fm)
    .filter(([k, v]) => !HANDLED.has(k.toLowerCase()) && !isLookProperty(k, v) && !(k === 'location' && place))
    .map(([key, v]): NoteProperty => {
      if (Array.isArray(v) && v.every((x) => x === null || typeof x !== 'object'))
        return { key, text: v.map(scalarText).join(', '), editable: !v.some((x) => scalarText(x).includes(',')) };
      if (v !== null && typeof v === 'object') return { key, text: JSON.stringify(v), editable: false };
      const text = scalarText(v);
      return { key, text, editable: !text.includes('\n') };
    });
  return {
    tag: tags.filter((t) => tagFieldOf(t) === 'tag'),
    location: tags.filter((t) => tagFieldOf(t) === 'location'),
    group: tags.filter((t) => tagFieldOf(t) === 'group'),
    place,
    start: scalarText(fm.start),
    end: scalarText(fm.end),
    properties,
    textTags: bodyTags(body).filter((t) => !have.has(t.toLowerCase()) && !/^(start|end)\/./i.test(t)),
    textStart: life.start ?? null,
    textEnd: life.end ?? null,
    movable: error ? 0 : collect(body, takenKeys(fm)).tags.length,
    error,
  };
}

const takenKeys = (fm: Record<string, unknown>) => ['start', 'end'].filter((k) => scalarText(fm[k]));

function bodyTags(body: string): string[] {
  if (!body.includes('#')) return [];
  const out: string[] = [];
  const re = inlineTagRegex();
  const masked = maskCodeRegions(body);
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked)) !== null) {
    const t = m[2].replace(/\/+$/, '');
    if (t && !isTagLikeColor(t)) out.push(t);
  }
  return dedupe(out);
}

/** Replace the tags of one field, keeping the others. */
export function setFieldTags(content: string, field: TagField, next: string[]): string {
  const { frontmatter } = extractFrontmatter(content);
  const all = frontmatterTags(frontmatter);
  // Keep the list's order: kept tags stay where they are, new ones go at the end.
  const want = new Set(next.map((t) => t.toLowerCase()));
  const kept = all.filter((t) => tagFieldOf(t) !== field || want.has(t.toLowerCase()));
  return writeTags(content, dedupe([...kept, ...next]));
}

function writeTags(content: string, tags: string[]): string {
  const { frontmatter } = extractFrontmatter(content);
  const other = 'tag' in frontmatter ? ['tag'] : [];
  if (tags.length) return setFrontmatter(content, { tags }, other);
  return 'tags' in frontmatter || other.length ? setFrontmatter(content, {}, ['tags', ...other]) : content;
}

/** `start` or `end`; an empty value removes it. Whole years are saved as numbers. */
export function setLifespan(content: string, key: 'start' | 'end', value: string): string {
  const v = value.trim();
  if (!v) return key in extractFrontmatter(content).frontmatter ? setFrontmatter(content, {}, [key]) : content;
  return setFrontmatter(content, { [key]: /^(0|[1-9]\d{0,6})$/.test(v) ? Number(v) : v });
}

/** Save a property from its text; lists stay lists, and numbers and yes/no values keep their type. */
export function setProperty(content: string, key: string, text: string): string {
  const old = extractFrontmatter(content).frontmatter[key];
  const value = Array.isArray(old)
    ? text.split(',').map((x) => scalar(x.trim())).filter((x) => x !== '')
    : scalar(text.trim());
  return setFrontmatter(content, { [key]: value });
}

export function removeProperty(content: string, key: string): string {
  return setFrontmatter(content, {}, [key]);
}

/** Property names: letters, digits, spaces, `-` and `_`. Null when it can't be used. */
export function cleanPropertyKey(key: string): string | null {
  const k = key.trim().replace(/:+$/, '').trim();
  return /^[\p{L}_][\p{L}\p{N}_\- ]{0,59}$/u.test(k) && !/^(__proto__|constructor|prototype)$/.test(k) ? k : null;
}

function scalar(text: string): string | number | boolean {
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(text)) {
    const n = parseYaml(text) as unknown;
    if (typeof n === 'number' && String(n) === text) return n;
  }
  return text;
}

/** Lines made only of #tags (not headings, not code), and the body without them. */
function collect(body: string, taken: readonly string[] = []): { tags: string[]; body: string } {
  if (!body.includes('#')) return { tags: [], body };
  const lines = body.split('\n');
  const masked = maskCodeRegions(body).split('\n');
  const tags: string[] = [];
  const keep: string[] = [];
  lines.forEach((line, i) => {
    const words = masked[i].trim().split(/[\s,]+/).filter(Boolean);
    const found = words.map((w) => {
      const m = inlineTagRegex().exec(w);
      return m && m[1] === '' && m[2].length === w.length - 1 && !isTagLikeColor(m[2]) ? m[2].replace(/\/+$/, '') : null;
    });
    // A #start or #end that disagrees with the property stays in the text, so nothing is lost.
    const clash = found.some((t) => t && taken.includes(t.split('/')[0].toLowerCase()) && /\/./.test(t));
    if (words.length && found.every(Boolean) && !clash) {
      tags.push(...(found as string[]));
      // Don't leave two blank lines where the tags were.
      if (keep.length && keep[keep.length - 1].trim() === '' && (lines[i + 1] ?? '').trim() === '') keep.pop();
    } else keep.push(line);
  });
  return { tags: dedupe(tags), body: keep.join('\n') };
}

/** Move tags that stand on their own lines into the properties. Tags inside sentences stay. */
export function moveTextTags(content: string): string {
  const { frontmatter, bodyStartOffset, error } = extractFrontmatter(content);
  if (error) return content;
  const got = collect(content.slice(bodyStartOffset), takenKeys(frontmatter));
  if (!got.tags.length) return content;
  let next = content.slice(0, bodyStartOffset) + got.body;
  const plain: string[] = [];
  for (const t of got.tags) {
    const m = /^(start|end)\/(.+)$/i.exec(t);
    if (!m) {
      plain.push(t);
      continue;
    }
    const key = m[1].toLowerCase() as 'start' | 'end';
    if (scalarText(extractFrontmatter(next).frontmatter[key])) continue; // first one wins, as in the index
    next = setLifespan(next, key, DATE_RE.test(m[2]) ? m[2] : m[2].replace(/[-_]+/g, ' ').trim());
  }
  return plain.length ? writeTags(next, dedupe([...frontmatterTags(frontmatter), ...plain])) : next;
}
