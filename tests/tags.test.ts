import { describe, expect, it } from 'vitest';
import { buildChronology, lifespanTags, normalizeCalendar } from '../src/shared/chronology/chronology';
import { inlineTagRegex, parseMarkdownNote } from '../src/shared/parser/markdownParser';
import { lifespanTagTitle } from '../src/renderer/tags/tagEvents';

const tagsIn = (t: string) => [...t.matchAll(inlineTagRegex())].map((m) => m[2]);

describe('# tags', () => {
  it('finds tags in many scripts, nested tags, and skips colours and numbers', () => {
    expect(tagsIn('#npc #world/faction #한국어 #日本 (#x) a#no #123 #start/1350')).toEqual([
      'npc',
      'world/faction',
      '한국어',
      '日本',
      'x',
      'start/1350',
    ]);
  });

  it('indexes the same tags the editor shows', () => {
    const n = parseMarkdownNote('A.md', '# A\n\n#hero #start/1350 #지역/발모라 `#code` #ff00aa\n');
    expect(n.tags).toEqual(expect.arrayContaining(['hero', 'start/1350', '지역/발모라']));
    expect(n.tags).not.toContain('code');
    expect(n.tags).not.toContain('ff00aa');
  });

  it('describes lifespan tags', () => {
    expect(lifespanTagTitle('start/1350')).toBe('Starts: 1350');
    expect(lifespanTagTitle('end/Second-Age')).toBe('Ends: Second Age');
    expect(lifespanTagTitle('end/1350-03-12')).toBe('Ends: 1350-03-12');
    expect(lifespanTagTitle('hero')).toBeNull();
  });
});

describe('#start / #end lifespans', () => {
  it('reads tags, keeps date dashes, turns era dashes into spaces, skips code', () => {
    expect(lifespanTags('Born #start/1350-03-12, died #end/Second-Age.')).toEqual({ start: '1350-03-12', end: 'Second Age' });
    expect(lifespanTags('`#start/1` ```\n#end/2\n``` #start/7')).toEqual({ start: '7' });
    expect(lifespanTags('#START/5 #start/6')).toEqual({ start: '5' });
  });

  it('sets the lifespan, with the property and @@ start taking precedence', () => {
    const cal = normalizeCalendar({ monthsPerYear: 12, daysPerMonth: 30 });
    const src = (path: string, fm: Record<string, unknown>, body: string, tags: string[] = []) => ({
      path,
      title: path.replace(/\.md$/, ''),
      tags,
      frontmatter: fm,
      body,
    });
    const idx = buildChronology(
      [
        src('Second Age.md', { start: 100, end: 199 }, '', ['era']),
        src('A.md', {}, 'From #start/120 to #end/Second-Age'),
        src('B.md', { start: 150 }, '#start/120'),
        src('C.md', {}, '@@ start 130\n\n#start/120'),
      ],
      cal
    );
    const a = idx.notes.get('A.md')!;
    expect(a.startLabel).toBe('120');
    expect(a.endLabel).toBe('Second Age');
    expect(a.to).toBe(idx.eras[0].to);
    expect(idx.notes.get('B.md')!.startLabel).toBe('150');
    expect(idx.notes.get('C.md')!.startLabel).toBe('130');
  });
});
