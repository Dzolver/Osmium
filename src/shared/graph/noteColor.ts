import { GRAPH_MUTED_SWATCHES } from '../constants';
import { matchesQuery } from '../indexing/queryFilter';
import type { GraphSettings, ParsedNote } from '../types';
import { folderColor } from './graphSettings';

/**
 * The color a note has in the graph, or undefined when no group or folder gives it one. Used for
 * the dots in the file list. Groups that search inside the text need the note's content, which the
 * window doesn't keep, so notes that only match such a group stay without a color here.
 */
export function noteGraphColor(note: ParsedNote, settings: GraphSettings): string | undefined {
  if (settings.colorBy === 'none') return undefined;
  if (settings.colorBy === 'folder') return folderColor(note.path, GRAPH_MUTED_SWATCHES) ?? undefined;
  const target = { path: note.path, title: note.title, tags: note.tags, frontmatter: note.frontmatter };
  return settings.groups.find((g) => g.enabled && g.query.trim() && matchesQuery(target, g.query))?.color;
}
