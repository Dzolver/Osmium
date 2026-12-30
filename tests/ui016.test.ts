// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { DEFAULT_GRAPH_SETTINGS } from '../src/shared/constants';
import { noteGraphColor } from '../src/shared/graph/noteColor';
import { contrastRatio, resolveAppearance, resolveTheme, THEME_PRESETS } from '../src/shared/themes';
import type { GraphSettings, ParsedNote } from '../src/shared/types';
import { applyThemeToDocument } from '../src/renderer/theme/applyTheme';
import { motionAllowed } from '../src/renderer/theme/motion';
import { splitTip } from '../src/renderer/components/Common/Tooltips';
import { peekText } from '../src/renderer/components/Common/NotePeek';

describe('Nebulore Black and White', () => {
  it('is what people who never chose a theme get, and the old slate can still be chosen', () => {
    expect(resolveTheme(undefined).colors.bgPrimary).toBe('#000000');
    expect(THEME_PRESETS.find((p) => p.id === 'slate-classic')?.colors.bgPrimary).toBe('#181A1F');
  });
  it('keeps text readable on every surface', () => {
    for (const id of ['osmium-slate', 'osmium-white']) {
      const c = THEME_PRESETS.find((p) => p.id === id)!.colors;
      for (const bg of [c.bgPrimary, c.bgEditor, c.bgElevated, c.bgSurface]) {
        for (const text of [c.textPrimary, c.textSecondary, c.textMuted, c.accentTeal, c.accentAmber, c.accentRose, c.accentSage]) {
          expect(contrastRatio(text, bg), `${id} ${text} on ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});

describe('interface motion', () => {
  it('is on unless switched off, and always off in E-ink', () => {
    const { colors } = resolveTheme(undefined);
    applyThemeToDocument(colors, resolveAppearance(undefined));
    expect(motionAllowed()).toBe(true);
    expect(document.documentElement.dataset.mode).toBe('dark');
    applyThemeToDocument(colors, resolveAppearance({ motion: false }));
    expect(motionAllowed()).toBe(false);
    const eink = resolveTheme({ presetId: 'osmium-slate', customColors: {}, appearance: resolveAppearance({ style: 'eink' }) });
    applyThemeToDocument(eink.colors, eink.appearance);
    expect(motionAllowed()).toBe(false);
    expect(document.documentElement.dataset.mode).toBe('light');
  });
});

describe('tooltips', () => {
  it('shows a shortcut apart from its text', () => {
    expect(splitTip('Graph (Ctrl+G)')).toEqual({ text: 'Graph', keys: 'Ctrl+G' });
    expect(splitTip("Terminal in this vault's folder (Ctrl+`)")).toEqual({ text: "Terminal in this vault's folder", keys: 'Ctrl+`' });
    expect(splitTip('Font for this note (saved in its properties)').keys).toBeNull();
  });
});

describe('note previews', () => {
  it('leaves out the title, tags and milestones', () => {
    const note = { title: 'Tidewardens', excerpt: 'Tidewardens #group #order The order that keeps the coast and its lanterns lit. @@ 1015 | The first oath' };
    expect(peekText(note)).toBe('The order that keeps the coast and its lanterns lit.');
    expect(peekText({ title: 'A', excerpt: 'A' })).toBe('');
    expect(peekText({ title: 'A', excerpt: 'A @@ 1015 | The first oath' })).toBe('1015: The first oath');
  });
});

describe('dots in the file list', () => {
  const note = { path: 'Places/Saltmere.md', title: 'Saltmere', tags: ['town'], frontmatter: {} } as unknown as ParsedNote;
  const settings = (s: Partial<GraphSettings>) => ({ ...DEFAULT_GRAPH_SETTINGS, ...s }) as GraphSettings;
  it('uses the first enabled graph group that matches', () => {
    const groups = [
      { id: '1', query: 'tag:#town', color: '#111111', enabled: false },
      { id: '2', query: 'folder:Places', color: '#222222', enabled: true },
      { id: '3', query: 'tag:#town', color: '#333333', enabled: true },
    ];
    expect(noteGraphColor(note, settings({ colorBy: 'groups', groups }))).toBe('#222222');
    expect(noteGraphColor(note, settings({ colorBy: 'none', groups }))).toBeUndefined();
    expect(noteGraphColor(note, settings({ colorBy: 'folder', groups: [] }))).toMatch(/^#/);
  });
});
