/** Find notes that have no real text — usually created by accident. Pure; used by the UI and Claude. */
import type { ParsedNote, ResolvedLink } from './types';

export type EmptyKind = 'empty' | 'title-only';

export interface EmptyNote {
  path: string;
  title: string;
  /** empty = nothing but whitespace/properties; title-only = just heading(s), e.g. "# Untitled". */
  kind: EmptyKind;
  /** Other notes linking here: deleting would leave those links unresolved. */
  backlinks: number;
  hasProperties: boolean;
  modifiedAt: number;
}

/** Classify a note body (without frontmatter). Returns null when it has real text. */
export function classifyEmptyBody(body: string): EmptyKind | null {
  const cleaned = body
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^\s*(?:---pagebreak---|\\pagebreak)\s*$/gim, '')
    .trim();
  if (!cleaned) return 'empty';
  const lines = cleaned.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.every((l) => /^#{1,6}\s+\S/.test(l) || /^(-{3,}|\*{3,}|_{3,})$/.test(l))) return 'title-only';
  return null;
}

export function findEmptyNotes(
  notes: Record<string, ParsedNote>,
  backlinksByTarget: Record<string, ResolvedLink[]>
): EmptyNote[] {
  const out: EmptyNote[] = [];
  for (const note of Object.values(notes)) {
    const kind = classifyEmptyBody(note.contentWithoutFrontmatter ?? '');
    if (!kind) continue;
    const sources = new Set((backlinksByTarget[note.path] ?? []).map((l) => l.sourcePath).filter((p) => p !== note.path));
    out.push({
      path: note.path,
      title: note.title,
      kind,
      backlinks: sources.size,
      hasProperties: Object.keys(note.frontmatter ?? {}).length > 0,
      modifiedAt: note.modifiedAt,
    });
  }
  return out.sort((a, b) => (a.kind === b.kind ? b.modifiedAt - a.modifiedAt : a.kind === 'empty' ? -1 : 1));
}
