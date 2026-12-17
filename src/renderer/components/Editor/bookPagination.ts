import { extractFrontmatter } from '../../../shared/parser/markdownParser';

export const PAGE_BREAK_REGEX = /^[ \t]*(?:---pagebreak---|<!--\s*pagebreak\s*-->|\\pagebreak)[ \t]*$/gim;

/**
 * Splits a Markdown note into individual pages for Dual Page Book Reading Mode.
 * Honors explicit page break directives first, then gently paginates long sections
 * by block/paragraph boundaries so pages fit comfortably side-by-side.
 */
export function paginateMarkdownNote(
  rawContent: string,
  maxWordsPerPage = 230
): string[] {
  const fm = extractFrontmatter(rawContent);
  const body = rawContent.slice(fm.bodyStartOffset).trim();
  if (!body) return [''];

  const explicitSections = body.split(
    /^[ \t]*(?:---pagebreak---|<!--\s*pagebreak\s*-->|\\pagebreak)[ \t]*$/gim
  );

  const pages: string[] = [];

  for (const section of explicitSections) {
    const trimmedSection = section.trim();
    if (!trimmedSection) {
      pages.push('');
      continue;
    }

    // Split into logical blocks while keeping :::columns or fenced code blocks together
    const blocks: string[] = [];
    const lines = trimmedSection.split(/\r?\n/);
    let currentBlock: string[] = [];
    let inFence = false;
    let inColumns = false;

    const flushBlock = () => {
      if (currentBlock.length > 0) {
        const joined = currentBlock.join('\n').trim();
        if (joined) blocks.push(joined);
        currentBlock = [];
      }
    };

    for (const line of lines) {
      const trimmed = line.trim();
      if (/^(`{3,}|~{3,})/.test(trimmed)) {
        inFence = !inFence;
        currentBlock.push(line);
        continue;
      }
      if (!inFence && /^:::columns\b/.test(trimmed)) {
        inColumns = true;
        currentBlock.push(line);
        continue;
      }
      if (!inFence && inColumns && trimmed === ':::') {
        currentBlock.push(line);
        inColumns = false;
        flushBlock();
        continue;
      }

      if (!inFence && !inColumns && trimmed === '') {
        flushBlock();
      } else {
        currentBlock.push(line);
      }
    }
    flushBlock();

    let pageBlocks: string[] = [];
    let pageWords = 0;

    for (const blk of blocks) {
      const words = blk.split(/\s+/).filter(Boolean).length;
      if (pageBlocks.length > 0 && pageWords + words > maxWordsPerPage) {
        pages.push(pageBlocks.join('\n\n'));
        pageBlocks = [blk];
        pageWords = words;
      } else {
        pageBlocks.push(blk);
        pageWords += words;
      }
    }

    if (pageBlocks.length > 0) {
      pages.push(pageBlocks.join('\n\n'));
    }
  }

  return pages.length > 0 ? pages : [''];
}
