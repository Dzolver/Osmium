import { describe, expect, it } from 'vitest';
import {
  applyFindReplace,
  findHeadingSections,
  findTables,
  formatText,
  insertText,
  replaceSection,
  setFrontmatter,
} from '../src/main/mcp/mcpTools';
import { assertClaudeWritablePath } from '../src/main/mcp/mcpRuntime';

const doc = '---\nrole: captain\n---\n# Aria\n\nIntro\n\n## Allies\n\n- Bren\n\n## Secrets\n\nNone.\n';

describe('MCP text operations', () => {
  it('appends to the end of a section without disturbing spacing', () => {
    expect(insertText(doc, { position: 'end_of_section', heading: 'Allies' }, '- Kestrel')).toBe(
      '---\nrole: captain\n---\n# Aria\n\nIntro\n\n## Allies\n\n- Bren\n- Kestrel\n\n## Secrets\n\nNone.\n'
    );
    expect(insertText(doc, { position: 'end_of_section', heading: 'Secrets' }, 'More.')).toBe(
      doc.replace('None.\n', 'None.\nMore.\n')
    );
  });

  it('replaces a section body and keeps the heading and blank lines', () => {
    expect(replaceSection(doc, 'Allies', '- Nobody')).toBe(
      '---\nrole: captain\n---\n# Aria\n\nIntro\n\n## Allies\n\n- Nobody\n\n## Secrets\n\nNone.\n'
    );
  });

  it('inserts after frontmatter for position=start', () => {
    expect(insertText(doc, { position: 'start' }, 'TOP')).toContain('---\nTOP\n# Aria');
  });

  it('ignores headings inside fenced code blocks', () => {
    const md = '# Real\n\n```md\n# Not a heading\n```\n\n## Also real\n';
    expect(findHeadingSections(md).map((h) => h.text)).toEqual(['Real', 'Also real']);
  });

  it('sets and removes frontmatter, creating it when missing', () => {
    const out = setFrontmatter(doc, { status: 'alive' }, ['role']);
    expect(out.startsWith('---\nstatus: alive\n---\n# Aria')).toBe(true);
    expect(setFrontmatter('# Plain\n', { type: 'place' })).toBe('---\ntype: place\n---\n\n# Plain\n');
  });

  it('find/replace requires unique exact matches', () => {
    expect(() => applyFindReplace('a a', [{ find: 'a', replace: 'b' }])).toThrow(/matches 2/);
    expect(applyFindReplace('a a', [{ find: 'a', replace: 'b', all: true }])).toBe('b b');
    expect(applyFindReplace('cost $5', [{ find: '$5', replace: '$& $1' }])).toBe('cost $& $1');
    expect(() => applyFindReplace('x', [{ find: 'y', replace: 'z' }])).toThrow(/not found/);
  });

  it('formats text including Nebulore colored text', () => {
    expect(formatText('Hello world', 'world', 'bold', {})).toBe('Hello **world**');
    expect(formatText('Hello world', 'world', 'color', { color: '#E06C75' })).toBe(
      'Hello <span style="color: #E06C75">world</span>'
    );
    expect(() => formatText('Hello', 'Hello', 'color', { color: 'red;background:url(x)' })).toThrow();
  });

  it('locates markdown tables', () => {
    const md = 'Intro\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\nOutro\n';
    const t = findTables(md);
    expect(t).toHaveLength(1);
    expect(t[0].table.headers).toEqual(['A', 'B']);
    expect(md.slice(t[0].start, t[0].end)).toBe('| A | B |\n| --- | --- |\n| 1 | 2 |');
  });

  it('blocks protected and escaping paths', () => {
    expect(assertClaudeWritablePath('World/Aria.md')).toBe('World/Aria.md');
    expect(() => assertClaudeWritablePath('.osmium/config.json')).toThrow();
    expect(() => assertClaudeWritablePath('a/../../b.md')).toThrow();
    expect(() => assertClaudeWritablePath('notes/.git/config')).toThrow();
  });
});
