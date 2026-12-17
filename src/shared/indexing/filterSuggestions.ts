import type { ParsedNote, VaultEntry } from '../types';

export interface FilterSuggestion {
  label: string;
  insertText: string;
  kind: 'folder' | 'tag' | 'property' | 'operator';
  detail?: string;
}

/**
 * Generates contextual filter recommendations as the user types in Graph Filter,
 * Graph Group rules, or Vault Search inputs.
 */
export function buildFilterSuggestions(
  rawQuery: string,
  entries: VaultEntry[],
  allTags: Array<{ tag: string; count: number }>,
  notes: Record<string, ParsedNote>,
  limit = 12
): FilterSuggestion[] {
  // Find the active token being typed at the end
  const trimmedRight = rawQuery;
  const lastSpace = Math.max(trimmedRight.lastIndexOf(' '), trimmedRight.lastIndexOf('\t'));
  const token = trimmedRight.slice(lastSpace + 1);
  const negPrefix = token.startsWith('-') ? '-' : '';
  const body = negPrefix ? token.slice(1) : token;
  const bodyLower = body.toLowerCase();

  const folders = entries
    .filter((e) => e.kind === 'folder')
    .map((e) => e.path)
    .sort((a, b) => a.localeCompare(b));

  const propPairs = new Set<string>();
  for (const note of Object.values(notes)) {
    for (const [k, v] of Object.entries(note.frontmatter)) {
      if (k === 'tags' || k === 'tag' || k === 'aliases' || k === 'alias') continue;
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        propPairs.add(`${k}=${String(v)}`);
      }
    }
  }

  const formatValue = (val: string) => (/\s/.test(val) ? `"${val}"` : val);

  const suggestions: FilterSuggestion[] = [];

  if (bodyLower.startsWith('folder:') || bodyLower.startsWith('path:')) {
    const op = bodyLower.startsWith('folder:') ? 'folder:' : 'path:';
    const partial = body.slice(op.length).replace(/^"/, '').toLowerCase();
    for (const f of folders) {
      if (!partial || f.toLowerCase().includes(partial)) {
        suggestions.push({
          label: `${negPrefix}${op}${f}`,
          insertText: `${negPrefix}${op}${formatValue(f)}`,
          kind: 'folder',
          detail: 'Folder',
        });
      }
    }
    return suggestions.slice(0, limit);
  }

  if (bodyLower.startsWith('tag:') || body.startsWith('#')) {
    const partial = (bodyLower.startsWith('tag:') ? body.slice(4) : body)
      .replace(/^#/, '')
      .toLowerCase();
    for (const t of allTags) {
      if (!partial || t.tag.toLowerCase().includes(partial)) {
        suggestions.push({
          label: `#${t.tag}`,
          insertText: `${negPrefix}tag:#${t.tag}`,
          kind: 'tag',
          detail: `${t.count} notes`,
        });
      }
    }
    return suggestions.slice(0, limit);
  }

  if (bodyLower.startsWith('prop:')) {
    const partial = body.slice(5).toLowerCase();
    for (const pair of Array.from(propPairs).sort()) {
      if (!partial || pair.toLowerCase().includes(partial)) {
        suggestions.push({
          label: `prop:${pair}`,
          insertText: `${negPrefix}prop:${formatValue(pair)}`,
          kind: 'property',
          detail: 'Property',
        });
      }
    }
    return suggestions.slice(0, limit);
  }

  // General typing: suggest matching folders, tags, properties, and operator hints
  if (!bodyLower) {
    suggestions.push(
      { label: 'folder:', insertText: 'folder:', kind: 'operator', detail: 'Filter by folder' },
      { label: 'path:', insertText: 'path:', kind: 'operator', detail: 'Filter by path' },
      { label: 'tag:#', insertText: 'tag:#', kind: 'operator', detail: 'Filter by tag' },
      { label: 'prop:', insertText: 'prop:', kind: 'operator', detail: 'Filter by property' }
    );
    for (const f of folders.slice(0, 4)) {
      suggestions.push({
        label: `folder:${f}`,
        insertText: `folder:${formatValue(f)}`,
        kind: 'folder',
        detail: 'Folder',
      });
    }
    for (const t of allTags.slice(0, 4)) {
      suggestions.push({
        label: `tag:#${t.tag}`,
        insertText: `tag:#${t.tag}`,
        kind: 'tag',
        detail: `${t.count} notes`,
      });
    }
    return suggestions.slice(0, limit);
  }

  for (const f of folders) {
    if (f.toLowerCase().includes(bodyLower)) {
      suggestions.push({
        label: `folder:${f}`,
        insertText: `${negPrefix}folder:${formatValue(f)}`,
        kind: 'folder',
        detail: 'Folder',
      });
    }
  }

  for (const t of allTags) {
    if (t.tag.toLowerCase().includes(bodyLower)) {
      suggestions.push({
        label: `tag:#${t.tag}`,
        insertText: `${negPrefix}tag:#${t.tag}`,
        kind: 'tag',
        detail: `${t.count} notes`,
      });
    }
  }

  for (const pair of Array.from(propPairs).sort()) {
    if (pair.toLowerCase().includes(bodyLower)) {
      suggestions.push({
        label: `prop:${pair}`,
        insertText: `${negPrefix}prop:${formatValue(pair)}`,
        kind: 'property',
        detail: 'Property',
      });
    }
  }

  return suggestions.slice(0, limit);
}

export function applyFilterSuggestion(rawQuery: string, insertText: string): string {
  const lastSpace = Math.max(rawQuery.lastIndexOf(' '), rawQuery.lastIndexOf('\t'));
  const prefix = lastSpace === -1 ? '' : rawQuery.slice(0, lastSpace + 1);
  return `${prefix}${insertText}`;
}
