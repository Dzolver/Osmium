import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { splitNotices } from '../src/shared/notices';
import { currentTheme, resolveTheme, THEME_PRESETS } from '../src/shared/themes';

const root = path.resolve(__dirname, '..');
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf-8');

describe('licenses of the software Nebulore is made of', () => {
  const notices = splitNotices(read('THIRD-PARTY-NOTICES.txt'));
  const labels = notices.flatMap((n) => n.names);
  const listed = new Set(labels.map((l) => l.replace(/ \S+ \(.*$/, '')));
  const pkg = JSON.parse(read('package.json'));

  it('lists every package the source uses (run "npm run licenses" after a change)', () => {
    const files = (fs.readdirSync(path.join(root, 'src'), { recursive: true }) as string[]).filter((f) => /\.(tsx?|css)$/.test(f));
    const known = new Set(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }));
    const used = new Set(Object.keys(pkg.dependencies));
    for (const f of files)
      for (const [, m] of read(path.join('src', f)).matchAll(/(?:from|import|require|@import)\s*\(?\s*['"]([^'".][^'"]*)['"]/g)) {
        const name = m.split('/').slice(0, m[0] === '@' ? 2 : 1).join('/');
        if (known.has(name)) used.add(name);
      }
    expect([...used].filter((n) => !listed.has(n))).toEqual([]);
    expect(listed.size).toBeGreaterThan(250);
  });
  it('gives each a real text, and none that asks for the source of Nebulore', () => {
    expect(notices.filter((n) => n.text.length < 60).map((n) => n.names[0])).toEqual([]);
    expect(labels.filter((l) => /\b[AL]?GPL/i.test(l))).toEqual([]);
  });
  it('is part of every installer', () => {
    expect(pkg.build.extraResources.map((r: { to: string }) => r.to)).toEqual(expect.arrayContaining(['THIRD-PARTY-NOTICES.txt', 'LICENSE.txt']));
    expect(pkg.scripts.build).toContain('npm run licenses');
  });
});

describe('the theme Midnight', () => {
  it('stays chosen for people who had it by its old name', () => {
    const old = { presetId: 'obsidian-midnight', customColors: { accentTeal: '#112233' } };
    expect(currentTheme(old)).toEqual({ presetId: 'midnight', customColors: old.customColors });
    expect(resolveTheme(old).preset.name).toBe('Midnight (Dark)');
    const other = { presetId: 'osmium-white', customColors: {} };
    expect(currentTheme(other)).toBe(other);
    expect(THEME_PRESETS.some((p) => /obsidian/i.test(p.id + p.name))).toBe(false);
  });
});
