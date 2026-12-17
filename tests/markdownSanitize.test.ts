// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  renderColumnsHtml,
  renderMarkdownToHtml,
  sanitizeRenderedHtml,
} from '../src/renderer/components/Editor/markdownRender';
import type { VaultEntry } from '../src/shared/types';

(globalThis as any).window.osmium = {
  getAssetUrl: (p: string) => `osmium-vault://vault/${encodeURIComponent(p)}`,
};

const entries: VaultEntry[] = [];

function render(md: string): string {
  return renderMarkdownToHtml(md, entries, {});
}

describe('markdown HTML sanitization (stored XSS protection)', () => {
  it('strips inline event handlers from raw HTML in notes', () => {
    const html = render('Hello <img src=x onerror="window.osmium.saveAppConfig({updateFeedUrl:\'https://evil\'})">');
    expect(html).not.toMatch(/onerror/i);
    expect(html).not.toMatch(/saveAppConfig/);
  });

  it('removes <script>, <iframe>, <style> and <form> blocks', () => {
    const html = render(
      '<script>alert(1)</script><iframe src="https://evil"></iframe><style>*{}</style><form action="x"><input></form>'
    );
    expect(html).not.toMatch(/<script|<iframe|<style|<form/i);
  });

  it('neutralises javascript: and data: links', () => {
    const html = render('[click](javascript:alert(1)) <a href="data:text/html,<script>1</script>">x</a>');
    expect(html).not.toMatch(/javascript:/i);
    expect(html).not.toMatch(/href="data:/i);
  });

  it('keeps wikilinks, tags, embeds and osmium-vault asset URLs working', () => {
    const html = render('See [[Aria Stormwind|Aria]] #faction and [site](https://example.com)');
    expect(html).toContain('class="wikilink unresolved"');
    expect(html).toContain('data-target="Aria Stormwind"');
    expect(html).toContain('tag-pill');
    expect(html).toContain('href="https://example.com"');
    const colored = render('A <span style="color: #E06C75">red</span> word');
    expect(colored).toContain('<span style="color: #E06C75">red</span>');
    const asset = sanitizeRenderedHtml('<img src="osmium-vault://vault/map.png">');
    expect(asset).toContain('src="osmium-vault://vault/map.png"');
  });

  it('sanitizes :::columns blocks and does not let $-patterns corrupt substitution', () => {
    const md = ':::columns 2\nleft $& $1 <svg onload=alert(1)></svg>\n|||\nright\n:::\n';
    const html = render(md);
    expect(html).toContain('osmium-columns-grid');
    expect(html).not.toMatch(/onload/i);
    expect(html).toContain('$&amp; $1');
    const live = renderColumnsHtml(2, 'a <img src=x onerror=alert(1)>\n|||\nb', () => null, {});
    expect(live).not.toMatch(/onerror/i);
  });
});
