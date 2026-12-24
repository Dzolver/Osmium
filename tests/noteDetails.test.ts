import { describe, expect, it } from 'vitest';
import {
  cleanPropertyKey, moveTextTags, readNoteDetails, removeProperty, setFieldTags, setLifespan, setProperty, tagLabel, toTags,
} from '../src/shared/noteDetails';
import { setFrontmatter } from '../src/shared/parser/frontmatterEdit';
import { parseMarkdownNote } from '../src/shared/parser/markdownParser';

const note = '---\ntags: [people, location/Old-Harbor, group/tidewardens]\nstart: 1350-03\nrole: captain # her job\n---\n# Aria\n\nMet #inn keepers.\n';

describe('note details form (0.14)', () => {
  it('sorts tags into fields', () => {
    const d = readNoteDetails(note);
    expect(d.tag).toEqual(['people']);
    expect(d.location.map(tagLabel)).toEqual(['Old Harbor']);
    expect(d.group.map(tagLabel)).toEqual(['tidewardens']);
    expect(d.start).toBe('1350-03');
    expect(d.textTags).toEqual(['inn']);
    expect(d.properties).toEqual([{ key: 'role', text: 'captain', editable: true }]);
    expect(d.movable).toBe(0);
  });

  it('shows the location property in the Location field, not twice', () => {
    const d = readNoteDetails('---\nlocation: "[[Lantern Coast|the coast]]"\n---\n');
    expect(d.place).toBe('Lantern Coast');
    expect(d.properties).toEqual([]);
  });

  it('turns typed text into tags', () => {
    expect(toTags('location', 'Old Harbor, #inn')).toEqual(['location/Old-Harbor', 'location/inn']);
    expect(toTags('location', 'location/Old Harbor')).toEqual(['location/Old-Harbor']);
    expect(toTags('tag', '항구, 日本, it"s: fine')).toEqual(['항구', '日本', 'its-fine']);
    expect(toTags('group', ' , #, --')).toEqual([]);
  });

  it('changes one field and leaves everything else alone', () => {
    const out = setFieldTags(note, 'location', ['location/Old-Harbor', 'location/Reach']);
    expect(out).toBe(note.replace('group/tidewardens]', 'group/tidewardens, location/Reach]'));
    expect(setFieldTags(note, 'tag', [])).toBe(note.replace('people, ', ''));
    expect(setFieldTags('# A\n', 'tag', ['x'])).toBe('---\ntags: [x]\n---\n\n# A\n');
    expect(setFieldTags('---\ntags: [x]\n---\n\n# A\n', 'tag', [])).toBe('# A\n');
    expect(setFieldTags('# A\n', 'tag', [])).toBe('# A\n');
    expect(setFieldTags('---\ntag: a b\n---\nx', 'tag', ['a', 'c'])).toBe('---\ntags: [a, c]\n---\nx');
  });

  it('sets dates and properties with their types', () => {
    expect(setLifespan(note, 'start', '1400')).toContain('start: 1400\n');
    expect(setLifespan('x', 'end', 'Second Age')).toBe('---\nend: Second Age\n---\n\nx');
    expect(setLifespan(note, 'start', '')).not.toContain('start:');
    expect(setLifespan('x', 'end', '')).toBe('x');
    expect(setProperty('---\nn: 1\nl:\n  - a\n---\n', 'l', 'a, 2')).toBe('---\nn: 1\nl:\n  - a\n  - 2\n---\n');
    expect(setProperty('x', 'code', '007')).toContain('code: "007"');
    expect(removeProperty(note, 'role')).not.toContain('role');
    expect(cleanPropertyKey(' my key: ')).toBe('my key');
    expect(cleanPropertyKey('a: b')).toBeNull();
    expect(cleanPropertyKey('__proto__')).toBeNull();
  });

  it('moves tag lines out of the text, but not tags in sentences, headings or code', () => {
    const src = '# Ilse\n#people #location/harbor\n#start/1320 #end/Second-Age\n\nA #warden here.\n\n```\n#code\n```\n#abcdef\n';
    const out = moveTextTags(src);
    expect(out).toBe('---\nstart: 1320\nend: Second Age\ntags: [people, location/harbor]\n---\n\n# Ilse\n\nA #warden here.\n\n```\n#code\n```\n#abcdef\n');
    expect(readNoteDetails(src).movable).toBe(4);
    expect(moveTextTags(out)).toBe(out);
    const all = (s: string) => parseMarkdownNote('a.md', s).tags.filter((t) => !/^(start|end)\//.test(t)).sort();
    expect(all(out)).toEqual(all(src));
    // A date that disagrees with the property is not thrown away.
    const clash = '---\nstart: 5\n---\n#start/9\n';
    expect(moveTextTags(clash)).toBe(clash);
  });

  it('keeps comments, order, quoting and line endings of the other properties', () => {
    const src = '---\r\n# about her\r\nzeta: "01"\r\nstart: 900\r\nlist:\r\n  - a\r\n---\r\nBody\r\n';
    expect(setFrontmatter(src, { tags: ['x'] })).toBe(
      '---\r\n# about her\r\nzeta: "01"\r\nstart: 900\r\nlist:\r\n  - a\r\ntags: [x]\r\n---\r\nBody\r\n'
    );
  });
});
