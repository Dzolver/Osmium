import { parse as parseYaml } from 'yaml';
import { getPosixBasename, slugifyHeading, stripMdExtension } from '../constants';
import type { HeadingInfo, ParsedNote, WikiLinkRef } from '../types';

/**
 * Replaces fenced code blocks and inline code spans with spaces of equal length
 * so line numbers and character offsets remain 100% intact when scanning for tags/links.
 */
export function maskCodeRegions(text: string): string {
  const chars = text.split('');
  let i = 0;
  const len = text.length;

  // Mask fenced code blocks (``` or ~~~)
  const lines = text.split('\n');
  let offset = 0;
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (const line of lines) {
    const trimmed = line.trimStart();
    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed);
    if (!inFence && fenceMatch) {
      inFence = true;
      fenceChar = fenceMatch[1][0];
      fenceLen = fenceMatch[1].length;
      for (let k = offset; k < offset + line.length; k++) {
        if (chars[k] !== '\r') chars[k] = ' ';
      }
    } else if (inFence) {
      for (let k = offset; k < offset + line.length; k++) {
        if (chars[k] !== '\r') chars[k] = ' ';
      }
      if (
        fenceMatch &&
        fenceMatch[1][0] === fenceChar &&
        fenceMatch[1].length >= fenceLen &&
        trimmed.slice(fenceMatch[1].length).trim() === ''
      ) {
        inFence = false;
      }
    }
    offset += line.length + 1;
  }

  // Mask inline code spans (`...`)
  while (i < len) {
    if (chars[i] === '`') {
      let tickCount = 0;
      const start = i;
      while (i < len && chars[i] === '`') {
        tickCount++;
        i++;
      }
      const closer = '`'.repeat(tickCount);
      const closeIdx = text.indexOf(closer, i);
      if (closeIdx !== -1) {
        // Ensure it doesn't cross a blank line
        const span = text.slice(i, closeIdx);
        if (!/\n\s*\n/.test(span)) {
          const end = closeIdx + tickCount;
          for (let k = start; k < end; k++) {
            if (chars[k] !== '\n' && chars[k] !== '\r') {
              chars[k] = ' ';
            }
          }
          i = end;
          continue;
        }
      }
    } else {
      i++;
    }
  }

  return chars.join('');
}

export interface FrontmatterExtractResult {
  frontmatter: Record<string, unknown>;
  error: string | null;
  bodyStartOffset: number;
  bodyStartLine: number;
}

export function extractFrontmatter(raw: string): FrontmatterExtractResult {
  // Match leading ---\r?\n ... \r?\n---(?:\r?\n|$)
  if (!raw.startsWith('---')) {
    return { frontmatter: {}, error: null, bodyStartOffset: 0, bodyStartLine: 1 };
  }

  const firstNewline = raw.indexOf('\n');
  if (firstNewline === -1) {
    return { frontmatter: {}, error: null, bodyStartOffset: 0, bodyStartLine: 1 };
  }

  const firstLine = raw.slice(0, firstNewline).replace(/\r$/, '');
  if (firstLine !== '---') {
    return { frontmatter: {}, error: null, bodyStartOffset: 0, bodyStartLine: 1 };
  }

  const rest = raw.slice(firstNewline + 1);
  const closeMatch = /^---[ \t]*(\r?\n|$)/m.exec(rest);
  if (!closeMatch) {
    return { frontmatter: {}, error: null, bodyStartOffset: 0, bodyStartLine: 1 };
  }

  const yamlSource = rest.slice(0, closeMatch.index);
  const bodyStartOffset = firstNewline + 1 + closeMatch.index + closeMatch[0].length;
  const bodyStartLine = raw.slice(0, bodyStartOffset).split('\n').length;

  if (!yamlSource.trim()) {
    return { frontmatter: {}, error: null, bodyStartOffset, bodyStartLine };
  }

  try {
    const parsed = parseYaml(yamlSource);
    if (parsed === null || parsed === undefined) {
      return { frontmatter: {}, error: null, bodyStartOffset, bodyStartLine };
    }
    if (typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        frontmatter: {},
        error: 'YAML frontmatter must be a key-value mapping.',
        bodyStartOffset,
        bodyStartLine,
      };
    }
    return {
      frontmatter: parsed as Record<string, unknown>,
      error: null,
      bodyStartOffset,
      bodyStartLine,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid YAML frontmatter';
    return {
      frontmatter: {},
      error: message,
      bodyStartOffset,
      bodyStartLine,
    };
  }
}

const TAG_FIRST = 'A-Za-z_\\u00C0-\\u024F\\u0400-\\u04FF\\u3040-\\u30FF\\u4E00-\\u9FFF\\uAC00-\\uD7AF';
const TAG_REST = '\\w\\u00C0-\\u024F\\u0400-\\u04FF\\u3040-\\u30FF\\u4E00-\\u9FFF\\uAC00-\\uD7AF\\-/';

/**
 * Inline `#tag`: group 1 is what comes before the `#`, group 2 the tag. A tag starts with a letter
 * (Latin, Cyrillic, kana, CJK or Hangul) or `_`, then letters, digits, `_`, `-` and `/` (nested
 * tags like `#start/1350`). One pattern for the index, the editor and the reading view.
 */
export function inlineTagRegex(): RegExp {
  return new RegExp(`(^|[\\s([{"'])#([${TAG_FIRST}][${TAG_REST}]*)`, 'g');
}

/** Tags made only of hex digits are colours (#ff00aa), not tags. */
export function isTagLikeColor(tag: string): boolean {
  return /^[0-9a-fA-F]{6}$/.test(tag) || /^[0-9a-fA-F]{8}$/.test(tag);
}

function normalizeTag(tag: string): string {
  return tag.trim().replace(/^#+/, '').replace(/\/+$/, '');
}

function extractFrontmatterTags(frontmatter: Record<string, unknown>): string[] {
  const rawTags = frontmatter.tags ?? frontmatter.tag;
  const result: string[] = [];
  if (typeof rawTags === 'string') {
    for (const part of rawTags.split(/[\s,]+/)) {
      const cleaned = normalizeTag(part);
      if (cleaned) result.push(cleaned);
    }
  } else if (Array.isArray(rawTags)) {
    for (const item of rawTags) {
      if (typeof item === 'string' || typeof item === 'number') {
        const cleaned = normalizeTag(String(item));
        if (cleaned) result.push(cleaned);
      }
    }
  }
  return Array.from(new Set(result));
}

function extractAliases(frontmatter: Record<string, unknown>): string[] {
  const raw = frontmatter.aliases ?? frontmatter.alias;
  const result: string[] = [];
  if (typeof raw === 'string') {
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (trimmed) result.push(trimmed);
    }
  } else if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && item.trim()) {
        result.push(item.trim());
      }
    }
  }
  return Array.from(new Set(result));
}

function lineNumberAt(text: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text[i] === '\n') line++;
  }
  return line;
}

function isLikelyHexColor(tagBody: string): boolean {
  return /^[0-9a-fA-F]{6}$/.test(tagBody) || /^[0-9a-fA-F]{8}$/.test(tagBody);
}

export function parseWikiLinkContent(inner: string): {
  target: string;
  heading?: string;
  alias?: string;
} {
  const pipeIdx = inner.indexOf('|');
  const beforeAlias = pipeIdx === -1 ? inner : inner.slice(0, pipeIdx);
  const alias = pipeIdx === -1 ? undefined : inner.slice(pipeIdx + 1).trim();

  const hashIdx = beforeAlias.indexOf('#');
  const target = (hashIdx === -1 ? beforeAlias : beforeAlias.slice(0, hashIdx)).trim();
  const heading = hashIdx === -1 ? undefined : beforeAlias.slice(hashIdx + 1).trim();

  return {
    target,
    heading: heading || undefined,
    alias: alias || undefined,
  };
}

export function parseMarkdownNote(
  notePath: string,
  rawContent: string,
  stats?: { modifiedAt?: number; createdAt?: number }
): ParsedNote {
  const title = stripMdExtension(getPosixBasename(notePath));
  const fmResult = extractFrontmatter(rawContent);
  const body = rawContent.slice(fmResult.bodyStartOffset);
  const maskedBody = maskCodeRegions(body);

  const frontmatterTags = extractFrontmatterTags(fmResult.frontmatter);
  const aliases = extractAliases(fmResult.frontmatter);

  // Extract headings
  const headings: HeadingInfo[] = [];
  const bodyLines = maskedBody.split('\n');
  const rawBodyLines = body.split('\n');
  for (let idx = 0; idx < bodyLines.length; idx++) {
    const maskedLine = bodyLines[idx];
    const m = /^(#{1,6})\s+(.+?)\s*#*$/.exec(maskedLine);
    if (m) {
      const rawLine = rawBodyLines[idx];
      const rawMatch = /^(#{1,6})\s+(.+?)\s*#*$/.exec(rawLine);
      const text = (rawMatch ? rawMatch[2] : m[2]).trim();
      headings.push({
        level: m[1].length,
        text,
        slug: slugifyHeading(text),
        line: fmResult.bodyStartLine + idx,
      });
    }
  }

  // Extract [[wikilinks]] and ![[embeds]]
  const links: WikiLinkRef[] = [];
  const linkRegex = /(!)?\[\[([^\[\]\r\n]+?)\]\]/g;
  let linkMatch: RegExpExecArray | null;
  while ((linkMatch = linkRegex.exec(maskedBody)) !== null) {
    const raw = body.slice(linkMatch.index, linkMatch.index + linkMatch[0].length);
    const inner = body.slice(
      linkMatch.index + (linkMatch[1] ? 3 : 2),
      linkMatch.index + linkMatch[0].length - 2
    );
    const parsed = parseWikiLinkContent(inner);
    if (!parsed.target && !parsed.heading) continue;

    const absOffset = fmResult.bodyStartOffset + linkMatch.index;
    links.push({
      raw,
      target: parsed.target || title,
      heading: parsed.heading,
      alias: parsed.alias,
      isEmbed: Boolean(linkMatch[1]),
      line: lineNumberAt(rawContent, absOffset),
      startOffset: absOffset,
      endOffset: absOffset + linkMatch[0].length,
    });
  }

  // Extract inline #tags
  const inlineTagSet = new Set<string>();
  const tagRegex = inlineTagRegex();
  let tagMatch: RegExpExecArray | null;
  while ((tagMatch = tagRegex.exec(maskedBody)) !== null) {
    const cleaned = normalizeTag(tagMatch[2]);
    if (cleaned && !isLikelyHexColor(cleaned)) {
      inlineTagSet.add(cleaned);
    }
  }

  const inlineTags = Array.from(inlineTagSet);
  const allTagSet = new Set<string>([...frontmatterTags, ...inlineTags]);

  // Compute excerpt and word/char counts
  const plainBody = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[\[[^\]]*\]\]/g, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const excerpt = plainBody.length > 180 ? `${plainBody.slice(0, 177).trimEnd()}...` : plainBody;
  const words = plainBody ? plainBody.split(/\s+/).filter(Boolean).length : 0;

  return {
    path: notePath,
    title,
    aliases,
    frontmatter: fmResult.frontmatter,
    frontmatterError: fmResult.error,
    tags: Array.from(allTagSet),
    inlineTags,
    frontmatterTags,
    headings,
    links,
    excerpt,
    wordCount: words,
    charCount: body.length,
    contentWithoutFrontmatter: body,
    modifiedAt: stats?.modifiedAt ?? Date.now(),
    createdAt: stats?.createdAt ?? Date.now(),
  };
}
