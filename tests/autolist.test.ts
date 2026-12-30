import { describe, expect, it } from 'vitest';
import { conditionText, listText, parseCondition, parseList } from '../src/shared/autolist/query';
import { noteFinder, runList, type ListEnv } from '../src/shared/autolist/run';
import { expandLists, listMarkdown } from '../src/shared/autolist/toMarkdown';
import { buildChronology } from '../src/shared/chronology/chronology';
import { parseMarkdownNote } from '../src/shared/parser/markdownParser';
import type { ParsedNote } from '../src/shared/types';

const world: Record<string, string> = {
  'Groups/Lantern Guild.md': '---\ntags: [faction]\nmembers: "[[Odo]]"\n---\n# Lantern Guild\nRun by [[Ada]].',
  'Groups/Tide Court.md': '---\ntags: [faction]\n---\n# Tide Court',
  'People/Ada.md': '---\ntags: [character]\nstart: 1100\nfaction: Lantern Guild\nrole: Captain\nrank: 3\nchildren: "[[Bram]], [[Cleo]]"\nlives_in: "[[Quay Street]]"\n---\n# Ada\nOwes [[Tide Court]] money.',
  'People/Bram.md': '---\ntags: [character, group/Lantern-Guild]\nstart: 1125\nend: 1150-06\nrole: Smith\nrank: 12\n---\n# Bram',
  'People/Cleo.md': '---\ntags: [character]\nstart: 1130\nfaction: [[Lantern Guild]]\nchildren: Dov\n---\n# Cleo',
  'People/Dov.md': '---\ntags: [character/child]\nfaction: "[[Tide Court]], [[Lantern Guild]]"\nstatus: deceased\n---\n# Dov',
  'People/Odo.md': '---\ntags: [character]\nenemy: "[[Tide Court]]"\nlocation: Harbor\n---\n# Odo',
  'Places/Harbor.md': '---\ntags: [place]\n---\n# Harbor',
  'Places/Quay Street.md': '---\ntags: [place]\npart of: "[[Harbor]]"\n---\n# Quay Street',
  'Eras/Old Days.md': '---\ntags: [era]\nstart: 1000\nend: 1120\n---\n# Old Days',
};
const notes: Record<string, ParsedNote> = Object.fromEntries(Object.entries(world).map(([p, t]) => [p, parseMarkdownNote(p, t)]));
const chrono = buildChronology(Object.values(notes).map((n) => ({ ...n, body: n.contentWithoutFrontmatter })), undefined);
const env = (year: number | null = null, self?: string): ListEnv => ({ notes, chrono, year, self });
const names = (text: string, e = env()) => runList(parseList(text).query, e).groups.flatMap((g) => g.items.map((i) => i.title));

describe('lists that build themselves', () => {
  it('finds every living member of a guild', () => {
    // By tag, by detail, by a link in a detail and by the guild's own list; not enemies, not the dead.
    expect(names('from: #character\nwhere: member of [[Lantern Guild]]\nwhere: alive')).toEqual(['Ada', 'Cleo', 'Odo']);
    expect(names('where: member of [[Lantern Guild]]')).toEqual(['Ada', 'Bram', 'Cleo', 'Dov', 'Odo']);
    expect(names('where: member of [[Tide Court]]')).toEqual(['Dov']);
  });
  it('follows the year of the world', () => {
    const q = 'where: member of [[this]]\nwhere: alive';
    const self = 'Groups/Lantern Guild.md';
    expect(names(q, env(1127, self))).toEqual(['Ada', 'Bram', 'Odo']);
    expect(names(q, env(1150, self))).toEqual(['Ada', 'Bram', 'Cleo', 'Odo']);
    expect(names(q, env(1151, self))).toEqual(['Ada', 'Cleo', 'Odo']);
    // A year in the list itself counts more.
    expect(names('from: #character\nwhere: alive in 1127', env(1500))).toEqual(['Ada', 'Bram', 'Odo']);
    expect(names('from: #character\nwhere: alive in Old Days')).toEqual(['Ada', 'Odo']);
    expect(names('from: #character\nwhere: not alive')).toEqual(['Bram', 'Dov']);
  });
  it('knows places inside places, relatives and links', () => {
    expect(names('from: #character\nwhere: in [[Harbor]]')).toEqual(['Ada', 'Odo']);
    expect(names('where: child of [[Ada]]')).toEqual(['Bram', 'Cleo']);
    expect(names('where: sibling of [[Cleo]]')).toEqual(['Bram']);
    expect(names('where: descendant of [[Ada]]')).toEqual(['Bram', 'Cleo', 'Dov']);
    expect(names('where: ancestor of [[Dov]]')).toEqual(['Ada', 'Cleo']);
    expect(names('from: #character\nwhere: links to [[Tide Court]]')).toEqual(['Ada', 'Dov', 'Odo'].filter((n) => notes[`People/${n}.md`].links.some((l) => l.target === 'Tide Court')));
    expect(names('where: linked from [[Lantern Guild]]')).toContain('Ada');
  });
  it('compares details, numbers and dates', () => {
    expect(names('where: role is captain, smith')).toEqual(['Ada', 'Bram']);
    expect(names('where: rank > 5')).toEqual(['Bram']);
    expect(names('from: #character\nwhere: role is empty')).toEqual(['Cleo', 'Dov', 'Odo']);
    expect(names('from: #character\nwhere: start before 1126')).toEqual(['Ada', 'Bram']);
    expect(names('from: #character\nwhere: start after Old Days')).toEqual(['Bram', 'Cleo']);
    expect(names('match: any\nwhere: role is Smith\nwhere: name contains od')).toEqual(['Bram', 'Odo']);
    expect(names('from: folder People\nwhere: tag #character/child')).toEqual(['Dov']);
  });
  it('sorts, groups, limits and counts', () => {
    expect(names('from: #character\nsort: rank desc')).toEqual(['Bram', 'Ada', 'Cleo', 'Dov', 'Odo']);
    expect(names('from: #character\nsort: start')).toEqual(['Ada', 'Bram', 'Cleo', 'Dov', 'Odo']);
    const r = runList(parseList('from: #character\ngroup by: faction\nshow: age').query, env(1140));
    expect(r.groups.map((g) => [g.name?.text, g.items.map((i) => i.title)])).toEqual([['Lantern Guild', ['Ada', 'Cleo', 'Dov']], ['Tide Court', ['Dov']], ['Not said', ['Bram', 'Odo']]]);
    expect(r.groups[0].items.map((i) => i.cells[0].map((p) => p.text).join(''))).toEqual(['40', '10', '']);
    const cut = runList(parseList('from: #character\nlimit: 2').query, env());
    expect([cut.groups[0].items.length, cut.total]).toEqual([2, 5]);
  });
  it('says what it cannot read instead of guessing', () => {
    const { query, problems } = parseList('from: #character\nwhere: fnord\nfoo\nas: circle\nlimit: x');
    expect(problems.map((p) => p.line)).toEqual([2, 3, 4, 5]);
    expect(query.from).toEqual([{ t: 'tag', tag: 'character' }]);
    expect(runList(parseList('where: alive in Nowhen').query, env()).problems[0].text).toContain('Nowhen');
    expect(runList(parseList('where: member of [[this]]').query, env()).problems[0].text).toContain('[[this]]');
  });
  it('writes what it reads', () => {
    for (const c of ['alive', 'not alive in 1150', 'member of [[A, B]]', 'not in [[X]]', 'links to [[X]]', 'linked from [[X]]', 'tag #a/b', 'name contains x', 'child of [[X]]', 'role is Smith, Baker', 'role is set', 'rank >= 3', 'role is not Smith'])
      expect(conditionText(parseCondition(c)!)).toBe(c);
    const text = 'title: Members\nfrom: #character, folder People\nmatch: any\nwhere: alive\nwhere: rank > 2\ngroup by: faction\nsort: rank desc, name\nshow: role, age\nas: table\nlimit: 10';
    expect(listText(parseList(text).query)).toBe(text);
    expect(parseCondition('dead')).toEqual({ t: 'alive', not: true });
    expect(parseCondition('living')).toEqual({ t: 'alive' });
    expect(parseCondition('is not')).toBeNull();
  });
  it('becomes ordinary Markdown for exports', () => {
    const run = (t: string) => { const { query } = parseList(t); return listMarkdown(query, runList(query, env()), noteFinder(notes)); };
    expect(run('where: child of [[Ada]]\nshow: role')).toBe('- [[Bram]] – Smith\n- [[Cleo]]');
    expect(run('where: child of [[Ada]]\nshow: role, faction\nas: table')).toBe('| Name | Role | Faction |\n| --- | --- | --- |\n| [[Bram]] | Smith |  |\n| [[Cleo]] |  | [[Lantern Guild]] |');
    expect(run('from: #character\nas: count')).toBe('5');
    expect(expandLists('A\n\n```list\nwhere: child of [[Ada]]\nas: names\n```\n\n```js\nx\n```\n', env())).toBe('A\n\n[[Bram]], [[Cleo]]\n\n\n```js\nx\n```\n');
  });
  it('stays quick in a very large vault', () => {
    const big: Record<string, ParsedNote> = {};
    for (let i = 0; i < 20_000; i++) big[`P/${i}.md`] = { ...notes[i % 2 ? 'People/Ada.md' : 'People/Dov.md'], path: `P/${i}.md`, title: `Person ${i}`, frontmatter: { faction: `Guild ${i % 50}`, rank: i } };
    const e: ListEnv = { notes: big, chrono: null, year: null };
    const { query } = parseList('from: #character\nwhere: member of Guild 7\nwhere: alive\nsort: rank desc\nshow: rank');
    runList(query, e);
    const t = performance.now();
    expect(runList(query, e).total).toBe(400);
    expect(performance.now() - t).toBeLessThan(400);
  });
});
