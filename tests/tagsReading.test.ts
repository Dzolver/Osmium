// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderMarkdownToHtml } from '../src/renderer/components/Editor/markdownRender';

describe('tag chips in the reading view', () => {
  it('are clickable chips that survive the sanitizer', () => {
    const html = renderMarkdownToHtml('Hi #hero and #end/Second-Age', [], {});
    expect(html).toContain('data-osmium-tag="hero"');
    expect(html).toContain('class="tag-pill tag-life" data-osmium-tag="end/Second-Age" title="Ends: Second Age"');
  });
});

describe('tag chips stay safe', () => {
  it('cannot smuggle markup through a tag name', () => {
    const html = renderMarkdownToHtml('#a"onmouseover=alert(1) #b<img/src=x/onerror=alert(1)>', [], {});
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelector('img')).toBeNull();
    const attrs = [...doc.querySelectorAll('*')].flatMap((el) => [...el.attributes].map((a) => a.name));
    expect(attrs.filter((a) => a.startsWith('on'))).toEqual([]);
    expect([...doc.querySelectorAll('[data-osmium-tag]')].map((e) => e.getAttribute('data-osmium-tag'))).toEqual(['a', 'b']);
  });
});
