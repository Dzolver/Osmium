/**
 * Lists that build themselves (0.36). A code block marked `list` says which notes belong in it, in
 * lines anyone can read; every place that shows the note fills it in. Here: reading and writing
 * those lines. Pure.
 *
 *   ```list
 *   from: #character
 *   where: member of [[Iron Lantern Guild]]
 *   where: alive
 *   sort: name
 *   show: role, age
 *   as: table
 *   ```
 */
export const LIST_VIEWS = [
  { id: 'list', name: 'Bullets' },
  { id: 'numbered', name: 'Numbers' },
  { id: 'table', name: 'Table' },
  { id: 'cards', name: 'Cards' },
  { id: 'names', name: 'In a line' },
  { id: 'count', name: 'Only how many' },
] as const;
export type ListView = (typeof LIST_VIEWS)[number]['id'];

export const KIN_WORDS = ['child', 'parent', 'partner', 'sibling', 'descendant', 'ancestor'] as const;
export type KinWord = (typeof KIN_WORDS)[number];
export type PropOp = 'is' | 'is not' | 'contains' | 'does not contain' | '>' | '<' | '>=' | '<=' | 'before' | 'after' | 'is set' | 'is empty';

export type Test =
  | { t: 'member'; of: string }
  | { t: 'in'; place: string }
  | { t: 'alive'; when?: string }
  | { t: 'linksTo'; note: string }
  | { t: 'linkedFrom'; note: string }
  | { t: 'tag'; tag: string }
  | { t: 'name'; text: string }
  | { t: 'kin'; as: KinWord; of: string }
  | { t: 'prop'; key: string; op: PropOp; value: string };
export type Condition = Test & { not?: boolean };
export type Source = { t: 'tag'; tag: string } | { t: 'folder'; folder: string };

export interface ListQuery {
  title?: string;
  /** Any of these; all notes when empty. */
  from: Source[];
  match: 'all' | 'any';
  where: Condition[];
  sort: Array<{ key: string; desc: boolean }>;
  group?: string;
  show: string[];
  as: ListView;
  limit?: number;
}
export interface Problem {
  line: number;
  text: string;
}

export const EMPTY_LIST: ListQuery = { from: [], match: 'all', where: [], sort: [], show: [], as: 'list' };
export const LIST_LANGUAGE = 'list';
export const isListInfo = (info: string): boolean => info.trim().toLowerCase() === LIST_LANGUAGE;

/** "[[Iron Pact|the Pact]]" or "Iron Pact" → "Iron Pact". */
export function nameIn(text: string): string {
  const m = /\[\[([^\]|#]+)[^\]]*\]\]/.exec(text);
  return (m ? m[1] : text.replace(/^["“]|["”]$/g, '')).trim();
}
/** Commas between values, but not those inside [[links]] or quotes. */
export function splitValues(text: string): string[] {
  return (text.match(/(?:\[\[[^\]]*\]\]|"[^"]*"|[^,])+/g) ?? []).map((s) => s.trim()).filter(Boolean);
}

const OPS: Array<[RegExp, PropOp]> = [
  [/\s+is not set$/i, 'is empty'], [/\s+is empty$/i, 'is empty'], [/\s+is set$/i, 'is set'],
  [/\s+does not contain\s+/i, 'does not contain'], [/\s+contains\s+/i, 'contains'], [/\s+is not\s+/i, 'is not'], [/\s*!=\s*/, 'is not'],
  [/\s+before\s+/i, 'before'], [/\s+after\s+/i, 'after'], [/\s*>=\s*/, '>='], [/\s*<=\s*/, '<='], [/\s*>\s*/, '>'], [/\s*<\s*/, '<'], [/\s+is\s+/i, 'is'], [/\s*=\s*/, 'is'],
];

export function parseCondition(raw: string): Condition | null {
  let text = raw.trim();
  let not = false;
  const no = /^(?:not|no)\s+/i.exec(text);
  if (no) {
    not = true;
    text = text.slice(no[0].length);
  }
  const done = (c: Test): Condition => (not ? { ...c, not } : c);
  let m: RegExpExecArray | null;
  if ((m = /^(?:is\s+)?(alive|living|exists?)(?:\s+(?:in|at|during)\s+(.+))?$/i.exec(text))) return done({ t: 'alive', ...(m[2] ? { when: nameIn(m[2]) } : {}) });
  if (/^(?:is\s+)?(dead|gone)$/i.test(text)) return { t: 'alive', ...(not ? {} : { not: true }) };
  if ((m = /^(?:is\s+(?:a\s+)?)?members?\s+of\s+(.+)$/i.exec(text))) return done({ t: 'member', of: nameIn(m[1]) });
  if ((m = new RegExp(`^(?:is\\s+(?:a\\s+)?)?(${KIN_WORDS.join('|')}|children|spouse)\\s+of\\s+(.+)$`, 'i').exec(text))) {
    const w = m[1].toLowerCase();
    return done({ t: 'kin', as: (w === 'children' ? 'child' : w === 'spouse' ? 'partner' : w) as KinWord, of: nameIn(m[2]) });
  }
  if ((m = /^(?:is\s+|lives\s+)?in\s+(.+)$/i.exec(text))) return done({ t: 'in', place: nameIn(m[1]) });
  if ((m = /^links?\s+to\s+(.+)$/i.exec(text))) return done({ t: 'linksTo', note: nameIn(m[1]) });
  if ((m = /^linked\s+(?:from|by)\s+(.+)$/i.exec(text))) return done({ t: 'linkedFrom', note: nameIn(m[1]) });
  if ((m = /^(?:tag\s+(?:is\s+)?|has tag\s+)?#([^\s#]+)$/i.exec(text)) || (m = /^tag\s+(?:is\s+)?([^\s#]+)$/i.exec(text))) return done({ t: 'tag', tag: m[1] });
  if ((m = /^tag\s+is\s+not\s+#?(\S+)$/i.exec(text))) return { t: 'tag', tag: m[1], not: !not };
  if ((m = /^name\s+contains\s+(.+)$/i.exec(text))) return done({ t: 'name', text: nameIn(m[1]) });
  for (const [re, op] of OPS) {
    const at = re.exec(text);
    if (!at || at.index === 0) continue;
    const key = text.slice(0, at.index).trim();
    const value = text.slice(at.index + at[0].length).trim();
    if (!key || (!value && op !== 'is set' && op !== 'is empty')) return null;
    return done({ t: 'prop', key, op, value });
  }
  return null;
}

const link = (name: string) => `[[${name}]]`;
export function conditionText(c: Condition): string {
  const not = c.not ? 'not ' : '';
  switch (c.t) {
    case 'alive': return `${not}alive${c.when ? ` in ${c.when}` : ''}`;
    case 'member': return `${not}member of ${link(c.of)}`;
    case 'in': return `${not}in ${link(c.place)}`;
    case 'linksTo': return `${not}links to ${link(c.note)}`;
    case 'linkedFrom': return `${not}linked from ${link(c.note)}`;
    case 'tag': return `${not}tag #${c.tag}`;
    case 'name': return `${not}name contains ${c.text}`;
    case 'kin': return `${not}${c.as} of ${link(c.of)}`;
    case 'prop': return `${not}${c.key} ${c.op}${c.op === 'is set' || c.op === 'is empty' ? '' : ` ${c.value}`}`;
  }
}

/** Read the lines of a list block. What can't be read is reported and left out. */
export function parseList(text: string): { query: ListQuery; problems: Problem[] } {
  const q: ListQuery = { ...EMPTY_LIST, from: [], where: [], sort: [], show: [] };
  const problems: Problem[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('//')) return;
    const bad = (why: string) => problems.push({ line: i + 1, text: why });
    const m = /^(title|from|match|where|and|sort(?: by)?|group(?: by)?|show|as|limit)\s*:\s*(.*)$/i.exec(line);
    if (!m) return void bad(`“${line}” isn’t a line of a list. Start it with from, where, sort, show, group, as or limit.`);
    const key = m[1].toLowerCase().replace(/ by$/, '');
    const value = m[2].trim();
    if (!value) return;
    if (key === 'title') q.title = value;
    else if (key === 'from')
      for (const part of splitValues(value)) {
        const folder = /^folder\s+(.+)$/i.exec(part);
        if (folder) q.from.push({ t: 'folder', folder: nameIn(folder[1]).replace(/^\/+|\/+$/g, '') });
        else if (/^all(?: notes)?$/i.test(part)) continue;
        else if (/^#?[^\s#]+$/.test(part)) q.from.push({ t: 'tag', tag: part.replace(/^#/, '').replace(/\/+$/, '') });
        else bad(`“${part}” is neither a #tag nor a folder.`);
      }
    else if (key === 'match') q.match = /^any/i.test(value) ? 'any' : 'all';
    else if (key === 'where' || key === 'and') {
      const c = parseCondition(value);
      if (c) q.where.push(c);
      else bad(`“${value}” isn’t a condition Nebulore knows.`);
    } else if (key === 'sort')
      for (const part of splitValues(value)) {
        const desc = /\s+(?:desc(?:ending)?|down|newest first|largest first)$/i.exec(part);
        q.sort.push({ key: part.replace(/\s+(?:asc(?:ending)?|desc(?:ending)?|up|down|newest first|largest first)$/i, ''), desc: desc !== null });
      }
    else if (key === 'group') q.group = value;
    else if (key === 'show') q.show.push(...splitValues(value));
    else if (key === 'as') {
      const v = LIST_VIEWS.find((x) => x.id === value.toLowerCase() || x.name.toLowerCase() === value.toLowerCase());
      if (v) q.as = v.id;
      else bad(`A list can be shown as ${LIST_VIEWS.map((x) => x.id).join(', ')}, not as “${value}”.`);
    } else if (key === 'limit') {
      const n = Number(value);
      if (Number.isInteger(n) && n > 0) q.limit = Math.min(n, 5000);
      else bad('The limit has to be a whole number.');
    }
  });
  return { query: q, problems };
}

/** The lines of a list block, without the marks around them. */
export function listText(q: ListQuery): string {
  const out: string[] = [];
  if (q.title) out.push(`title: ${q.title.replace(/\s+/g, ' ')}`);
  if (q.from.length) out.push(`from: ${q.from.map((f) => (f.t === 'tag' ? `#${f.tag}` : `folder ${f.folder.includes(',') ? `"${f.folder}"` : f.folder}`)).join(', ')}`);
  if (q.match === 'any' && q.where.length > 1) out.push('match: any');
  for (const c of q.where) out.push(`where: ${conditionText(c)}`);
  if (q.group) out.push(`group by: ${q.group}`);
  if (q.sort.length) out.push(`sort: ${q.sort.map((s) => `${s.key}${s.desc ? ' desc' : ''}`).join(', ')}`);
  if (q.show.length) out.push(`show: ${q.show.join(', ')}`);
  if (q.as !== 'list') out.push(`as: ${q.as}`);
  if (q.limit) out.push(`limit: ${q.limit}`);
  return out.join('\n');
}
export const listBlock = (q: ListQuery): string => `\`\`\`${LIST_LANGUAGE}\n${listText(q)}\n\`\`\``;
