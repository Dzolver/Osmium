import { describe, expect, it } from 'vitest';
import { cleanNoteMargins, cleanTextStyles, DEFAULT_NOTE_MARGINS, noteMarginVars, textStyleVars } from '../src/shared/textStyles';

describe('text styles (0.15)', () => {
  it('gives each kind of text its own font and size', () => {
    const v = textStyleVars(cleanTextStyles({ body: { font: 'literata', size: 20 }, h1: { font: 'cinzel', size: 40, weight: 700 }, code: { font: 'fira-code' } }));
    expect(v['--editor-font']).toContain("'Literata'");
    expect(v['--ts-h1-font']).toContain("'Cinzel'");
    expect(v['--ts-h1-size']).toBe('2em');
    expect(v['--ts-h2-font']).toBe('inherit');
    expect(v['--ts-code-font']).toContain("'Fira Code'");
  });

  it('drops anything that is not a plain, sensible value', () => {
    expect(cleanTextStyles(null)).toEqual({});
    expect(cleanTextStyles({ h1: { font: "x'; } body { display:none", size: 'big', weight: 123, italic: 1, spacing: 2 }, nope: { size: 3 } })).toEqual({});
    expect(cleanTextStyles({ h1: { size: 999 }, body: { spacing: 0.1 } })).toEqual({ h1: { size: 72 }, body: { spacing: 1 } });
    expect(cleanTextStyles({ h2: { font: 'Georgia' } })).toEqual({ h2: { font: 'Georgia' } });
  });
});

describe('note margins (0.15)', () => {
  it('clamps, fills in defaults and allows full width', () => {
    expect(cleanNoteMargins(undefined)).toEqual(DEFAULT_NOTE_MARGINS);
    expect(cleanNoteMargins({ left: -5, right: 9999, top: 'x', width: 0 })).toEqual({ ...DEFAULT_NOTE_MARGINS, left: 0, right: 200, width: 0 });
    expect(noteMarginVars(cleanNoteMargins({ width: 0 }))['--note-width']).toBe('100%');
  });
});
