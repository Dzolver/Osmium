/** Lists as ordinary Markdown (0.36): for exports, and to keep one as it is now. Pure. */
import { codeFences } from '../code/fences';
import { isListInfo, parseList, type ListQuery } from './query';
import { columnName, noteFinder, runList, type ListEnv, type ListResult, type Piece } from './run';

export function listMarkdown(q: ListQuery, r: ListResult, find: (name: string) => string | undefined, heading = '**'): string {
  const base = (p: string) => p.slice(p.lastIndexOf('/') + 1).replace(/\.md$/i, '');
  const safe = (s: string) => s.replace(/[\r\n]+/g, ' ').replace(/\|/g, '\\|');
  const one = (p: Piece, table = false): string => {
    if (!p.note) return table ? safe(p.text) : p.text;
    const name = base(p.note);
    const to = find(name) === p.note ? name : p.note.replace(/\.md$/i, '');
    const label = p.text.replace(/[[\]|]/g, ' ');
    return label === to ? `[[${to}]]` : `[[${to}${table ? '\\|' : '|'}${label}]]`;
  };
  const text = (ps: Piece[], table = false) => ps.map((p) => one(p, table)).join('');
  if (q.as === 'count') return String(r.total);
  const out: string[] = [];
  if (q.title) out.push(`${heading}${q.title}${heading === '**' ? '**' : ''}`);
  for (const g of r.groups) {
    if (g.name) out.push(`${heading === '**' && q.title ? '*' : '**'}${one(g.name)}${heading === '**' && q.title ? '*' : '**'}`);
    const me = (i: (typeof g.items)[number], table = false) => one({ text: i.title, note: i.path }, table);
    if (q.as === 'names') out.push(g.items.map((i) => me(i)).join(', '));
    else if (q.as === 'table' || q.as === 'cards')
      out.push([`| Name |${r.columns.map((c) => ` ${safe(columnName(c))} |`).join('')}`, `| --- |${r.columns.map(() => ' --- |').join('')}`, ...g.items.map((i) => `| ${me(i, true)} |${i.cells.map((c) => ` ${text(c, true)} |`).join('')}`)].join('\n'));
    else out.push(g.items.map((i, n) => `${q.as === 'numbered' ? `${n + 1}.` : '-'} ${me(i)}${i.cells.some((c) => c.length) ? ` – ${i.cells.filter((c) => c.length).map((c) => text(c)).join(', ')}` : ''}`).join('\n'));
  }
  return out.filter(Boolean).join('\n\n');
}

/** A note with its lists filled in. */
export function expandLists(text: string, env: ListEnv): string {
  let out = '';
  let at = 0;
  for (const f of codeFences(text)) {
    if (!isListInfo(f.info) || f.footFrom < 0) continue;
    const { query } = parseList(text.slice(f.headTo + 1, f.footFrom));
    out += `${text.slice(at, f.from)}${listMarkdown(query, runList(query, env), noteFinder(env.notes))}\n`;
    at = f.to;
  }
  return at ? out + text.slice(at) : text;
}
