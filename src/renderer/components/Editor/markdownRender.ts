import { isMilestoneLine, MILESTONE_RE } from '../../../shared/chronology/chronology';
import DOMPurify from 'dompurify';
import { imagePresentation, parseImageOptions } from '../../../shared/imageLayout';
import { resolveFont } from '../../../shared/fonts';
import { Marked } from 'marked';
import { classifyAttachment, getPosixBasename, stripMdExtension } from '../../../shared/constants';
import { extractFrontmatter, inlineTagRegex, isTagLikeColor, maskCodeRegions, parseWikiLinkContent } from '../../../shared/parser/markdownParser';
import { lifespanTagTitle } from '../../tags/tagEvents';
import { sheetLines } from '../../../shared/sheet/links';
import { isSheetPath } from '../../../shared/sheet/model';
import type { ParsedNote, VaultEntry } from '../../../shared/types';

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * SECURITY: every HTML string produced from note content MUST pass through here before it
 * reaches innerHTML / dangerouslySetInnerHTML. Notes can come from untrusted sources
 * (SSS collaborators, downloaded vaults, MCP clients), and the renderer has access to the
 * privileged `window.osmium` bridge, so a single unsanitized `<img onerror>` would be a
 * full-vault (and potentially code-execution) compromise.
 */
const SAFE_URI = /^(?:(?:https?|mailto|osmium-vault):|#|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i;

export function sanitizeRenderedHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    ALLOWED_URI_REGEXP: SAFE_URI,
    ADD_ATTR: ['data-target', 'data-heading', 'data-osmium-col-placeholder', 'data-osmium-tag', 'data-sheet-path', 'data-sheet-target', 'data-code-info'],
    FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed', 'form', 'base', 'meta', 'link'],
    FORBID_ATTR: ['srcset', 'formaction', 'action', 'ping'],
  });
}

export function createTargetResolver(entries: VaultEntry[]) {
  const byPath = new Map<string, VaultEntry>();
  const byTitle = new Map<string, VaultEntry>();
  const byName = new Map<string, VaultEntry>();

  for (const e of entries) {
    if (e.kind === 'folder') continue;
    byPath.set(e.path.toLowerCase(), e);
    byName.set(e.name.toLowerCase(), e);
    if (e.kind === 'markdown') {
      byTitle.set(stripMdExtension(e.name).toLowerCase(), e);
    }
  }

  return (target: string): VaultEntry | null => {
    const clean = target.trim().toLowerCase();
    if (!clean) return null;
    return (
      byPath.get(clean) ??
      byPath.get(`${clean}.md`) ??
      byTitle.get(stripMdExtension(getPosixBasename(clean))) ??
      byName.get(getPosixBasename(clean)) ??
      null
    );
  };
}

/** Like String.replace, but [[nodiscard]], #include and the like stay as they are in code. */
function replaceOutsideCode(text: string, re: RegExp, by: string | ((...groups: string[]) => string)): string {
  if (!/[`~]{3}|`/.test(text)) return typeof by === 'string' ? text.replace(re, by) : text.replace(re, (...m) => by(...(m as string[])));
  const masked = maskCodeRegions(text);
  return text.replace(re, (...m) => {
    const full = m[0] as string;
    const at = m.findIndex((x) => typeof x === 'number');
    const from = m[at] as number;
    const first = from + full.search(/\S/);
    if (masked[first] !== text[first]) return full;
    return typeof by === 'string' ? by : by(...(m.slice(0, at) as string[]));
  });
}

const noteMarkdown = new Marked({
  renderer: {
    // Colors and line numbers are added in the page (code/mountCode.ts).
    code({ text, lang, escaped }) {
      return `<pre data-code-info="${escapeHtml(lang ?? '')}"><code>${escaped ? text : escapeHtml(text)}</code></pre>\n`;
    },
  },
});

/** A sheet link alone on its line: a place for the sheet (see mountSheetPanels), with the plain link inside. */
function placeSheets(body: string, resolveEntry: (target: string) => VaultEntry | null): string {
  let out = '';
  let at = 0;
  for (const l of sheetLines(body)) {
    const entry = resolveEntry(l.file);
    if (!entry || !isSheetPath(entry.path)) continue;
    const link = `<a class="wikilink" data-target="${escapeHtml(entry.path)}">${escapeHtml(l.alias ?? entry.name)}</a>`;
    out += `${body.slice(at, l.from)}\n\n<div class="sheet-slot" data-sheet-path="${escapeHtml(entry.path)}" data-sheet-target="${escapeHtml(l.target)}">${link}</div>\n\n`;
    at = l.to;
  }
  return out + body.slice(at);
}

function renderInlineMarkdownFragment(
  body: string,
  resolveEntry: (target: string) => VaultEntry | null,
  notes: Record<string, ParsedNote>
): string {
  let processed = replaceOutsideCode(placeSheets(body, resolveEntry), /!\[\[([^\[\]\r\n]+?)\]\]/g, (_m, inner: string) => {
    const parsed = parseWikiLinkContent(inner);
    const resolved = resolveEntry(parsed.target);

    if (resolved && resolved.kind === 'attachment') {
      const cat = classifyAttachment(resolved.extension);
      const url = window.osmium.getAssetUrl(resolved.path);
      if (cat === 'image') {
        const opts = parseImageOptions(parsed.alias);
        const pres = imagePresentation(opts);
        const alt = escapeHtml(opts.alt ?? resolved.name);
        return `<span class="${pres.className}"${pres.style ? ` style="${pres.style}"` : ''}><img class="embed-image" src="${escapeHtml(url)}" alt="${alt}" /></span>`;
      }
      if (cat === 'audio') {
        return `<audio controls src="${escapeHtml(url)}"></audio>`;
      }
    }

    const note = resolved ? notes[resolved.path] : undefined;
    const snippet = note?.excerpt
      ? escapeHtml(note.excerpt)
      : `Embedded note: ${escapeHtml(parsed.target)}`;
    return `<div class="embed-card"><div style="font-weight:600;margin-bottom:4px;"><a class="wikilink ${
      resolved ? '' : 'unresolved'
    }" data-target="${escapeHtml(parsed.target)}" data-heading="${escapeHtml(
      parsed.heading ?? ''
    )}">${escapeHtml(note ? note.title : parsed.target)}</a></div><div style="color:var(--text-secondary);font-size:13px;">${snippet}</div></div>`;
  });

  processed = replaceOutsideCode(processed, /\[\[([^\[\]\r\n]+?)\]\]/g, (_m, inner: string) => {
    const parsed = parseWikiLinkContent(inner);
    const resolved = resolveEntry(parsed.target);
    const display =
      parsed.alias ||
      (parsed.heading ? `${parsed.target} › ${parsed.heading}` : parsed.target);
    return `<a class="wikilink ${resolved ? '' : 'unresolved'}" data-target="${escapeHtml(
      parsed.target
    )}" data-heading="${escapeHtml(parsed.heading ?? '')}">${escapeHtml(display)}</a>`;
  });

  processed = replaceOutsideCode(processed, inlineTagRegex(), (full, prefix: string, rawTag: string) => {
    const tag = rawTag.replace(/\/+$/, '');
    if (isTagLikeColor(tag)) return full;
    const life = lifespanTagTitle(tag);
    return `${prefix}<span class="tag-pill${life ? ' tag-life' : ''}" data-osmium-tag="${escapeHtml(tag)}" title="${escapeHtml(
      life ?? `#${tag}`
    )}">#${escapeHtml(tag)}</span>${rawTag.slice(tag.length)}`;
  });

  return noteMarkdown.parse(processed, { gfm: true, breaks: true }) as string;
}

export function renderColumnsHtml(
  columnCount: number,
  innerBlock: string,
  resolveEntry: (target: string) => VaultEntry | null,
  notes: Record<string, ParsedNote>
): string {
  return sanitizeRenderedHtml(applyFontSpans(renderColumnsHtmlUnsafe(columnCount, innerBlock, resolveEntry, notes)));
}

function renderColumnsHtmlUnsafe(
  columnCount: number,
  innerBlock: string,
  resolveEntry: (target: string) => VaultEntry | null,
  notes: Record<string, ParsedNote>
): string {
  const clampedCount = Math.max(1, Math.min(3, columnCount));
  const rawCols = innerBlock.split(/^\|\|\|[ \t]*$/m).slice(0, clampedCount);
  while (rawCols.length < clampedCount) rawCols.push('');

  const cellsHtml = rawCols
    .map(
      (colText) =>
        `<div class="osmium-column-cell">${renderInlineMarkdownFragment(
          colText.trim(),
          resolveEntry,
          notes
        )}</div>`
    )
    .join('');

  return `<div class="osmium-columns-grid" style="grid-template-columns: repeat(${clampedCount}, minmax(0, 1fr));">${cellsHtml}</div>`;
}

export function renderMarkdownToHtml(
  content: string,
  entries: VaultEntry[],
  notes: Record<string, ParsedNote>
): string {
  const resolveEntry = createTargetResolver(entries);
  const fm = extractFrontmatter(content);
  let body = content.slice(fm.bodyStartOffset);

  // Replace page breaks with visual page-break dividers
  const pageBreakToken = '<div class="osmium-pagebreak-divider"><span>Page Break</span></div>';
  body = replaceOutsideCode(
    body,
    /^[ \t]*(?:---pagebreak---|<!--\s*pagebreak\s*-->|\\pagebreak)[ \t]*$/gim,
    `\n\n${pageBreakToken}\n\n`
  );

  // Milestone lines (`@@ 1350-03 | The Blight`) become card headers (0.12)
  body = renderMilestoneHeaders(body);

  // Split out :::columns [2|3] ... ::: blocks safely before marked runs
  const columnPlaceholders: string[] = [];
  const withPlaceholders = replaceOutsideCode(
    body,
    /^:::columns(?:\s+(\d+))?[ \t]*\r?\n([\s\S]*?)^:::[ \t]*$/gm,
    (_full, countStr: string | undefined, inner: string) => {
      const count = countStr ? Number(countStr) : 2;
      const html = renderColumnsHtmlUnsafe(count, inner, resolveEntry, notes);
      const token = `\n\n<div data-osmium-col-placeholder="${columnPlaceholders.length}"></div>\n\n`;
      columnPlaceholders.push(html);
      return token;
    }
  );

  let html = renderInlineMarkdownFragment(withPlaceholders, resolveEntry, notes);
  columnPlaceholders.forEach((colHtml, idx) => {
    html = html.replace(`<div data-osmium-col-placeholder="${idx}"></div>`, () => colHtml);
  });

  return sanitizeRenderedHtml(applyFontSpans(html));
}

/**
 * Turn `@@ date | title` lines into card headers for the reading view. Code blocks are left alone;
 * `@@ start …` / `@@ end …` lines become a small lifespan note.
 */
export function renderMilestoneHeaders(body: string): string {
  let inFence = false;
  return body
    .split('\n')
    .map((line) => {
      if (/^[ \t]*(```|~~~)/.test(line)) inFence = !inFence;
      if (inFence || !line.startsWith('@@')) return line;
      const life = /^@@[ \t]+(start|end)[ \t]+(.+?)[ \t]*$/i.exec(line);
      if (life) {
        return `\n<div class="osm-ms-life">${life[1].toLowerCase() === 'start' ? 'Starts' : 'Ends'} ${escapeHtml(life[2])}</div>\n`;
      }
      if (!isMilestoneLine(line)) return line;
      const m = MILESTONE_RE.exec(line)!;
      const title = (m[2] ?? '').trim();
      return `\n<div class="osm-ms-card-head"><span class="osm-ms-date">${escapeHtml(m[1].trim())}</span>${
        title ? `<span class="osm-ms-title">${escapeHtml(title)}</span>` : ''
      }</div>\n`;
    })
    .join('\n');
}

/** `<span data-font="x">` → add the resolved font stack (only catalog fonts or plain font names). */
function applyFontSpans(html: string): string {
  return html.replace(/<span data-font="([^"<>]{1,60})">/g, (full, value: string) => {
    const font = resolveFont(value);
    return font ? `<span data-font="${escapeHtml(value)}" style="font-family: ${escapeHtml(font.stack)}">` : full;
  });
}
