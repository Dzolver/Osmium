import { describe, expect, it } from 'vitest';
import { propertyTagCompletions, tagCompletions } from '../src/renderer/components/Editor/tagCompletion';

const tags = [
  { tag: 'people', count: 3 },
  { tag: 'location/harbor', count: 12 },
  { tag: 'era', count: 2 },
];

describe('tag suggestions (0.13.2)', () => {
  it('suggests existing tags right after #, most used first', () => {
    const r = tagCompletions('Met at the #', tags);
    expect(r?.replace).toBe(0);
    const sorted = [...r!.options].sort((a, b) => (b.boost ?? 0) - (a.boost ?? 0));
    expect(sorted[0].label).toBe('location/harbor');
    expect(tagCompletions('Met at the #loc', tags)?.replace).toBe(3);
  });

  it('leaves headings, code and words with # alone', () => {
    expect(tagCompletions('#', tags)).toBeNull();
    expect(tagCompletions('#', tags, [], true)).not.toBeNull();
    expect(tagCompletions('#pe', tags)).not.toBeNull();
    expect(tagCompletions('`a #', tags)).toBeNull();
    expect(tagCompletions('C#', tags)).toBeNull();
    expect(tagCompletions('see url.com/#', tags)).toBeNull();
  });

  it('offers eras after start/ and end/', () => {
    const r = tagCompletions('Born #start/', tags, ['First Age', 'Second Age']);
    expect(r?.options.map((o) => o.label)).toEqual(['start/First-Age', 'start/Second-Age']);
    expect(r?.replace).toBe('start/'.length);
    const plain = tagCompletions('x #', tags, ['First Age']);
    expect(plain?.options.some((o) => o.label === 'end/')).toBe(true);
  });

  it('suggests tags in the properties block', () => {
    expect(propertyTagCompletions('tags: [people, lo', [], tags)?.replace).toBe(2);
    expect(propertyTagCompletions('tags: ', [], tags)?.replace).toBe(0);
    expect(propertyTagCompletions('  - pe', ['title: X', 'tags:', '  - era'], tags)?.replace).toBe(2);
    expect(propertyTagCompletions('  - pe', ['aliases:'], tags)).toBeNull();
    expect(propertyTagCompletions('title: Ha', [], tags)).toBeNull();
  });
});
