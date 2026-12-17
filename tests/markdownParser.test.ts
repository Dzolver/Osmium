import { describe, expect, it } from 'vitest';
import { parseMarkdownNote } from '../src/shared/parser/markdownParser';

describe('parseMarkdownNote', () => {
  it('parses YAML frontmatter, aliases, nested tags, headings, wikilinks, and embeds', () => {
    const md = `---
type: character
region: Northern Reach
aliases:
  - Lantern Warden
  - Lady Vance
tags:
  - character
  - world/faction/lantern
---
# Lyra Vance

Commander of [[Iron Lantern Guild]] stationed at [[Ashen Bastion|the Bastion]].
See [[Iron Lantern Guild#Command Structure]] and ![[Aethelgard-Crest.svg]].

## Equipment
Carries #gear/lantern and #lore/eclipse. Hex colors like #181A1F are ignored.

\`\`\`md
[[Fake Link Inside Code]]
#fake-tag-in-code
\`\`\`

Inline \`[[Ignored Inline]]\` and \`#ignored-inline\`.
`;

    const parsed = parseMarkdownNote('01 - Characters/Lyra Vance.md', md);

    expect(parsed.title).toBe('Lyra Vance');
    expect(parsed.frontmatterError).toBeNull();
    expect(parsed.frontmatter.type).toBe('character');
    expect(parsed.frontmatter.region).toBe('Northern Reach');
    expect(parsed.aliases).toEqual(['Lantern Warden', 'Lady Vance']);
    expect(parsed.tags).toEqual([
      'character',
      'world/faction/lantern',
      'gear/lantern',
      'lore/eclipse',
    ]);
    expect(parsed.tags).not.toContain('fake-tag-in-code');
    expect(parsed.tags).not.toContain('ignored-inline');
    expect(parsed.tags).not.toContain('181A1F');

    expect(parsed.headings).toHaveLength(2);
    expect(parsed.headings[0]).toMatchObject({ level: 1, text: 'Lyra Vance', slug: 'lyra-vance' });
    expect(parsed.headings[1]).toMatchObject({ level: 2, text: 'Equipment', slug: 'equipment' });

    expect(parsed.links.map((l) => l.target)).toEqual([
      'Iron Lantern Guild',
      'Ashen Bastion',
      'Iron Lantern Guild',
      'Aethelgard-Crest.svg',
    ]);
    expect(parsed.links[1].alias).toBe('the Bastion');
    expect(parsed.links[2].heading).toBe('Command Structure');
    expect(parsed.links[3].isEmbed).toBe(true);
  });

  it('handles malformed YAML frontmatter gracefully without losing body links', () => {
    const md = `---
type: character
broken: [unclosed bracket
  bad: : yaml
---
# Broken Note
Still links to [[Virelia Spire]] and has #lore.
`;

    const parsed = parseMarkdownNote('Broken.md', md);
    expect(parsed.frontmatterError).toBeTruthy();
    expect(parsed.frontmatter).toEqual({});
    expect(parsed.links).toHaveLength(1);
    expect(parsed.links[0].target).toBe('Virelia Spire');
    expect(parsed.tags).toContain('lore');
  });
});
