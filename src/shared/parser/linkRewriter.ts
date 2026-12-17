import { getPosixBasename, normalizeVaultPath, stripMdExtension } from '../constants';
import { maskCodeRegions, parseWikiLinkContent } from './markdownParser';

export interface LinkRewriteTarget {
  oldPath: string;
  newPath: string;
  isMarkdown: boolean;
}

/**
 * Rewrites Obsidian-style [[wikilinks]] and ![[embeds]] in Markdown text when
 * a target note or attachment is renamed or moved.
 */
export function rewriteWikiLinksInContent(
  content: string,
  rename: LinkRewriteTarget
): { updated: string; changed: boolean } {
  const oldNorm = normalizeVaultPath(rename.oldPath);
  const newNorm = normalizeVaultPath(rename.newPath);

  const oldBase = getPosixBasename(oldNorm);
  const newBase = getPosixBasename(newNorm);
  const oldNoExt = rename.isMarkdown ? stripMdExtension(oldNorm) : oldNorm;
  const newNoExt = rename.isMarkdown ? stripMdExtension(newNorm) : newNorm;
  const oldTitle = rename.isMarkdown ? stripMdExtension(oldBase) : oldBase;
  const newTitle = rename.isMarkdown ? stripMdExtension(newBase) : newBase;

  const masked = maskCodeRegions(content);
  const regex = /(!)?\[\[([^\[\]\r\n]+?)\]\]/g;

  let result = '';
  let lastIndex = 0;
  let changed = false;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(masked)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    const prefix = match[1] ? '![[' : '[[';
    const rawInner = content.slice(start + prefix.length, end - 2);
    const parsed = parseWikiLinkContent(rawInner);

    const targetNorm = normalizeVaultPath(parsed.target);
    const targetNoExt = rename.isMarkdown ? stripMdExtension(targetNorm) : targetNorm;

    let nextTarget: string | null = null;
    if (targetNoExt.toLowerCase() === oldNoExt.toLowerCase()) {
      // Link used full/relative vault path
      nextTarget = newNoExt;
    } else if (targetNoExt.toLowerCase() === oldTitle.toLowerCase()) {
      // Link used shortest title
      nextTarget = newTitle;
    }

    if (nextTarget !== null && nextTarget !== parsed.target) {
      result += content.slice(lastIndex, start);
      const headingPart = parsed.heading ? `#${parsed.heading}` : '';
      const aliasPart = parsed.alias ? `|${parsed.alias}` : '';
      result += `${prefix}${nextTarget}${headingPart}${aliasPart}]]`;
      lastIndex = end;
      changed = true;
    }
  }

  if (!changed) {
    return { updated: content, changed: false };
  }

  result += content.slice(lastIndex);
  return { updated: result, changed: true };
}
