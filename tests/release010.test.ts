import { describe, expect, it } from 'vitest';
import {
  chooseUpdateMethod,
  compareVersions,
  extractHighlights,
  isTrustedReleaseUrl,
  parseGitHubRelease,
  type InstallContext,
} from '../src/shared/releaseCheck';
import {
  applyGraphView,
  captureGraphView,
  graphDataKey,
  resolveGraphSettings,
} from '../src/shared/graph/graphSettings';
import { DEFAULT_GRAPH_SETTINGS } from '../src/shared/constants';
import { contrastRatio, einkColors, resolveTheme } from '../src/shared/themes';
import { nodeRadiusFor } from '../src/shared/graph/layoutForces';

const ctx = (over: Partial<InstallContext> = {}): InstallContext => ({
  platform: 'win32',
  isAppImage: false,
  isPortable: false,
  installerSecure: true,
  installerVersion: '0.9.0',
  ...over,
});

describe('update check (GitHub releases)', () => {
  const body = [
    '## ⬇️ Which file should I download?',
    '- not a highlight',
    "## ✨ What's new",
    '- **A Graph That Moves With You** — Nodes follow your cursor. [more](https://x.y)',
    '- **Gallery** — <b>Images</b> everywhere',
    '## 🚀 Opening Osmium for the first time',
    '- also not a highlight',
  ].join('\n');

  it('parses the latest release and its highlights', () => {
    const r = parseGitHubRelease({
      tag_name: 'v0.10.0',
      name: 'Osmium 0.10.0',
      html_url: 'https://github.com/Dzolver/Osmium/releases/tag/v0.10.0',
      assets: [{ name: 'latest.yml' }, { name: 'Osmium-Setup-0.10.0.exe' }],
      body,
    });
    expect(r?.version).toBe('0.10.0');
    expect(r?.assets).toContain('latest.yml');
    expect(r?.highlights).toEqual([
      'A Graph That Moves With You — Nodes follow your cursor. more',
      'Gallery — Images everywhere',
    ]);
  });

  it('ignores drafts, prereleases and odd tags', () => {
    expect(parseGitHubRelease({ tag_name: 'v1.0.0', draft: true })).toBeNull();
    expect(parseGitHubRelease({ tag_name: 'v1.0.0', prerelease: true })).toBeNull();
    expect(parseGitHubRelease({ tag_name: 'nightly' })).toBeNull();
    expect(parseGitHubRelease(null)).toBeNull();
  });

  it('compares versions numerically', () => {
    expect(compareVersions('0.10.0', '0.9.0')).toBe(1);
    expect(compareVersions('v0.9.0', '0.9.0')).toBe(0);
    expect(compareVersions('0.8.1', '0.9.0')).toBe(-1);
  });

  it('chooses patch, installer or manual per install', () => {
    const withPatch = { assets: ['live-patch.json', 'latest.yml', 'latest-linux.yml'] };
    const noPatch = { assets: ['latest.yml', 'latest-linux.yml'] };
    expect(chooseUpdateMethod(withPatch, ctx())).toBe('patch');
    // Patch needs a newer installer (e.g. new native module) -> full installer.
    expect(chooseUpdateMethod(withPatch, ctx({ installerVersion: '0.8.1' }), '0.9.0')).toBe('installer');
    expect(chooseUpdateMethod(withPatch, ctx({ installerSecure: false }))).toBe('installer');
    expect(chooseUpdateMethod(noPatch, ctx())).toBe('installer');
    expect(chooseUpdateMethod(noPatch, ctx({ isPortable: true }))).toBe('manual');
    expect(chooseUpdateMethod(noPatch, ctx({ platform: 'linux' }))).toBe('manual'); // .deb
    expect(chooseUpdateMethod(noPatch, ctx({ platform: 'linux', isAppImage: true }))).toBe('installer');
    expect(chooseUpdateMethod(noPatch, ctx({ platform: 'darwin' }))).toBe('manual'); // no Mac build yet
  });

  it('only opens release pages of the repository', () => {
    expect(isTrustedReleaseUrl('https://github.com/Dzolver/Osmium/releases/tag/v0.10.0', 'Dzolver', 'Osmium')).toBe(true);
    expect(isTrustedReleaseUrl('https://github.com/evil/Osmium/releases', 'Dzolver', 'Osmium')).toBe(false);
    expect(isTrustedReleaseUrl('http://github.com/Dzolver/Osmium/releases', 'Dzolver', 'Osmium')).toBe(false);
    expect(isTrustedReleaseUrl('javascript:alert(1)', 'Dzolver', 'Osmium')).toBe(false);
  });

  it('strips markup from highlights and caps their number', () => {
    const many = "## What's new\n" + Array.from({ length: 12 }, (_, i) => `- item ${i}`).join('\n');
    expect(extractHighlights(many)).toHaveLength(8);
    expect(extractHighlights("## What's new\n- <img src=x onerror=alert(1)>ok")).toEqual(['ok']);
  });
});

describe('graph settings (0.10)', () => {
  it('fills defaults and clamps bad values from older or edited configs', () => {
    const r = resolveGraphSettings({
      ...DEFAULT_GRAPH_SETTINGS,
      linkOpacity: 9,
      nodeShape: 'star' as never,
      pinned: { a: [1, 2], b: ['x', 2] as never },
    });
    expect(r.linkOpacity).toBe(1);
    expect(r.nodeShape).toBe('circle');
    expect(r.nodeStyle).toBe('auto');
    expect(r.pinned).toEqual({ a: [1, 2] });
  });

  it('only refetches graph data when filters or groups change', () => {
    const base = DEFAULT_GRAPH_SETTINGS;
    expect(graphDataKey({ ...base, linkOpacity: 0.2, nodeShape: 'square' })).toBe(graphDataKey(base));
    expect(graphDataKey({ ...base, searchQuery: 'tag:x' })).not.toBe(graphDataKey(base));
    expect(graphDataKey({ ...base, groups: [] })).not.toBe(graphDataKey(base));
  });

  it('saved views restore look and filters but keep pins', () => {
    const a = { ...DEFAULT_GRAPH_SETTINGS, linkOpacity: 0.3, searchQuery: 'folder:World', pinned: { n: [0, 0] as [number, number] } };
    const view = captureGraphView(a, '  World map  ');
    expect(view.name).toBe('World map');
    expect('pinned' in view.settings).toBe(false);
    const b = applyGraphView({ ...DEFAULT_GRAPH_SETTINGS, pinned: { m: [5, 5] } }, view);
    expect(b.linkOpacity).toBe(0.3);
    expect(b.searchQuery).toBe('folder:World');
    expect(b.pinned).toEqual({ m: [5, 5] });
  });

  it('size-by-links 0 makes every node the same size', () => {
    expect(nodeRadiusFor(6, { degree: 30 }, 0)).toBe(6);
    expect(nodeRadiusFor(6, { degree: 30 }, 1)).toBeGreaterThan(nodeRadiusFor(6, { degree: 2 }, 1));
  });
});

describe('E-ink palette', () => {
  it('keeps text readable at every paper brightness', () => {
    for (const b of [0.45, 0.55, 0.7, 0.85, 1]) {
      const c = einkColors(b);
      expect(contrastRatio(c.textPrimary, c.bgEditor)).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(c.textMuted, c.bgSurface)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('defaults to dim paper and follows the brightness setting', () => {
    const dim = resolveTheme({ appearance: { style: 'eink' } } as never).colors.bgEditor;
    const bright = resolveTheme({ appearance: { style: 'eink', einkBrightness: 1 } } as never).colors.bgEditor;
    expect(contrastRatio(bright, '#000000')).toBeGreaterThan(contrastRatio(dim, '#000000'));
  });
});

import { attachmentFileName, attachmentsFolder, fitWithin, sniffImageType } from '../src/shared/images';
import { findFreeSpot, placeAtConnectorEnd } from '../src/shared/canvasLayout';
import { masonry, placeNewItems, relaxStep, type CollageItem } from '../src/shared/galleryLayout';

describe('images', () => {
  it('identifies images by content, not by name', () => {
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('.png');
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('.jpg');
    expect(sniffImageType(new TextEncoder().encode('RIFF....WEBPVP8 '))).toBe('.webp');
    expect(sniffImageType(new TextEncoder().encode('<?xml version="1.0"?>\n<svg xmlns="x"></svg>'))).toBe('.svg');
    expect(sniffImageType(new TextEncoder().encode('MZ\x90\x00 this is an exe'))).toBeNull();
    expect(sniffImageType(new TextEncoder().encode('<html><svg></svg></html>'))).toBeNull();
  });

  it('names attachments safely and keeps them in the attachments folder', () => {
    const name = attachmentFileName('Firefly: Village/Square?', '.webp', new Date(2026, 11, 18, 1, 2, 3));
    expect(name).toBe('Firefly Village Square 2026-12-18 010203.webp');
    expect(attachmentsFolder('../../etc')).toBe('etc');
    expect(attachmentsFolder('')).toBe('Attachments');
    expect(attachmentsFolder('Media\\Images')).toBe('Media/Images');
  });

  it('resizes to the balanced limit without upscaling', () => {
    expect(fitWithin(5000, 2500, 2560)).toEqual({ width: 2560, height: 1280 });
    expect(fitWithin(800, 600, 2560)).toEqual({ width: 800, height: 600 });
  });
});

describe('canvas placement', () => {
  it('never stacks a new card on an existing one', () => {
    const existing = [{ x: 0, y: 0, width: 264, height: 144 }];
    const spot = findFreeSpot(existing, 132, 72, 264, 144);
    const overlaps = spot.x < 264 + 24 && spot.x + 264 + 24 > 0 && spot.y < 144 + 24 && spot.y + 144 + 24 > 0;
    expect(overlaps).toBe(false);
  });

  it('puts a card created from a connector so it faces the connector', () => {
    expect(placeAtConnectorEnd({ x: 0, y: 0 }, { x: 300, y: 10 }, 200, 100)).toEqual({ x: 300, y: -40, side: 'left' });
    expect(placeAtConnectorEnd({ x: 0, y: 0 }, { x: -300, y: 0 }, 200, 100).side).toBe('right');
    expect(placeAtConnectorEnd({ x: 0, y: 0 }, { x: 0, y: 300 }, 200, 100).side).toBe('top');
  });
});

describe('gallery collage', () => {
  const overlapsAny = (items: CollageItem[]) =>
    items.some((a, i) => items.some((b, j) => j > i && a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y));

  it('lays out many images without overlaps', () => {
    const items = Array.from({ length: 120 }, (_, i) => ({ id: `img${i}.webp`, w: 170 + (i % 100), h: 120 + ((i * 37) % 160) }));
    expect(overlapsAny(masonry(items))).toBe(false);
  });

  it('relaxation pushes neighbours away from a dragged image, which stays put', () => {
    const items: CollageItem[] = [
      { id: 'a', x: 0, y: 0, w: 200, h: 150 },
      { id: 'b', x: 60, y: 40, w: 200, h: 150 },
      { id: 'c', x: 120, y: 80, w: 200, h: 150 },
    ];
    for (let i = 0; i < 200; i++) relaxStep(items, 'a', 0.2);
    expect(items[0]).toMatchObject({ x: 0, y: 0 });
    expect(overlapsAny(items)).toBe(false);
  });

  it('places a few new images among existing ones', () => {
    const placed = masonry([{ id: 'x', w: 200, h: 150 }]);
    const added = placeNewItems(placed, [{ id: 'y', w: 200, h: 150 }]);
    expect(overlapsAny([...placed, ...added])).toBe(false);
  });
});
