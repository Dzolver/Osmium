import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHANGELOG_ENTRIES } from '../src/shared/changelog';
import { buildMcpbManifest } from '../src/main/mcp/mcpBundle';
import { resolveAppearance } from '../src/shared/themes';
import { buildSyncShareUrl, parseSyncShareUrl } from '../src/shared/sync/syncProtocol';

const root = path.resolve(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf-8');
const pkg = JSON.parse(read('package.json'));

describe('the name Nebulore', () => {
  it('keeps what existing installs depend on', () => {
    // Settings live in a folder named after `name`; a top-level productName would move it.
    expect(pkg.name).toBe('osmium');
    expect(pkg.productName).toBeUndefined();
    // The installer replaces the older version, and pinned shortcuts and Claude Code keep finding the program.
    expect(pkg.build.appId).toBe('com.osmium.desktop');
    expect(pkg.build.win.executableName).toBe('Osmium');
    expect(pkg.build.linux.executableName).toBe('osmium');
    expect(pkg.build.linux.desktop.entry.StartupWMClass).toBe('Osmium');
    expect(pkg.build.protocols[0].schemes).toEqual(['osmium']);
    expect(pkg.build.publish[0]).toMatchObject({ owner: 'Dzolver', repo: 'Osmium' });
    const manifest = buildMcpbManifest('1.0.0', true);
    expect([manifest.name, manifest.display_name]).toEqual(['osmium', 'Nebulore']);
    const invite = { minAppVersion: '0.1.0', vaultId: 'v', vaultName: 'V', wsUrl: 'ws://127.0.0.1:1', sessionToken: 't', secretKeyBase64: 'k' };
    const link = buildSyncShareUrl(invite as Parameters<typeof buildSyncShareUrl>[0]);
    expect(link.startsWith('osmium://sync')).toBe(true);
    expect(parseSyncShareUrl(link)?.vaultId).toBe('v');
  });

  it('is what people see', () => {
    expect(pkg.build.productName).toBe('Nebulore');
    expect(pkg.build.nsis.shortcutName).toBe('Nebulore');
    expect(read('index.html')).toContain('<title>Nebulore</title>');
    const old: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const p = `${dir}/${e.name}`;
        if (e.isDirectory()) walk(p);
        // Older update notes keep the name the app had.
        else if (/\.(tsx?|css)$/.test(p) && p !== 'src/shared/changelog.ts')
          read(p).split('\n').forEach((line, i) => {
            if (/(?<![A-Za-z/])Osmium(?![A-Za-z])/.test(line) && !line.includes('GITHUB_REPO_NAME')) old.push(`${p}:${i + 1}`);
          });
      }
    };
    walk('src');
    expect(old).toEqual([]);
    expect(CHANGELOG_ENTRIES.some((e) => e.title.includes('Nebulore'))).toBe(true);
  });

  it('shows the logo in black and white unless color is chosen', () => {
    expect(resolveAppearance(undefined).colorLogo).toBe(false);
    expect(resolveAppearance({ colorLogo: true }).colorLogo).toBe(true);
    for (const files of [pkg.build.files, pkg.build.win.files, pkg.build.linux.files, pkg.build.mac.files])
      for (const icon of ['icon.png', 'icon-color.png', 'icon-mac.png', 'icon-mac-color.png']) expect(files).toContain(`build/${icon}`);
  });

  it('has an icon for every size Windows asks for', () => {
    const ico = fs.readFileSync(path.join(root, 'build/icon.ico'));
    const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico.readUInt8(6 + 16 * i) || 256);
    expect(sizes).toEqual([16, 20, 24, 32, 40, 48, 64, 128, 256]);
    // The drawing in the app and the icon are the same.
    const paths = (s: string) => new Set(s.match(/M[\d.]+ [\d.]+[LCQ][^'"`]+Z/g));
    const app = paths(read('src/renderer/brand/Brand.tsx'));
    expect([...paths(read('scripts/generate-icon.mjs'))].filter((d) => !app.has(d))).toEqual([]);
  });
});
