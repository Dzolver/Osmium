import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const app = readFileSync('src/renderer/App.tsx', 'utf-8');

describe('title bar', () => {
  // Windows treats everything inside a drag region as the window's own title bar, at any size and
  // position: a menu (or its full-window click-catcher) in there leaves the app unclickable.
  it('holds no menus or popovers', () => {
    const from = app.indexOf('<div className="titlebar">');
    const to = app.indexOf('<div className="workspace-body"', from);
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    expect(app.slice(from, to)).not.toMatch(/context-menu|menu-backdrop|Popover/);
  });

  it('lets clicks through to every menu', () => {
    const css = readFileSync('src/renderer/styles/theme.css', 'utf-8');
    const rule = /([^{}]*)\{\s*-webkit-app-region: no-drag;/.exec(css)?.[1] ?? '';
    for (const cls of ['.context-menu', '.tab-menu-backdrop', '.osm-popover']) expect(rule).toContain(cls);
  });
});
