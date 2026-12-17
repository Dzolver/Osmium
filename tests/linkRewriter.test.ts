import { describe, expect, it } from 'vitest';
import { rewriteWikiLinksInContent } from '../src/shared/parser/linkRewriter';

describe('rewriteWikiLinksInContent', () => {
  it('rewrites wikilinks, aliases, heading links, folder paths, and embeds while skipping code', () => {
    const source = `# Chronicle
Met [[Lyra Vance]] and [[Lyra Vance|Warden]] at [[01 - Characters/Lyra Vance#Equipment]].
Also embedded ![[01 - Characters/Lyra Vance]] and ![[Assets/Old Crest.svg]].

\`\`\`markdown
Do not rewrite [[Lyra Vance]] inside code blocks.
\`\`\`
`;

    const r1 = rewriteWikiLinksInContent(source, {
      oldPath: '01 - Characters/Lyra Vance.md',
      newPath: '01 - Characters/Commander Lyra.md',
      isMarkdown: true,
    });

    expect(r1.changed).toBe(true);
    expect(r1.updated).toContain('[[Commander Lyra]]');
    expect(r1.updated).toContain('[[Commander Lyra|Warden]]');
    expect(r1.updated).toContain('[[01 - Characters/Commander Lyra#Equipment]]');
    expect(r1.updated).toContain('![[01 - Characters/Commander Lyra]]');
    expect(r1.updated).toContain('Do not rewrite [[Lyra Vance]] inside code blocks.');

    const r2 = rewriteWikiLinksInContent(r1.updated, {
      oldPath: 'Assets/Old Crest.svg',
      newPath: 'Assets/New Crest.svg',
      isMarkdown: false,
    });

    expect(r2.changed).toBe(true);
    expect(r2.updated).toContain('![[Assets/New Crest.svg]]');
  });
});
