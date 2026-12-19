/**
 * Tag suggestions for the editor (0.13.2): typing `#` lists the tags the vault already uses,
 * most used first, and `#start/` or `#end/` lists the timeline's eras (spaces written as dashes).
 * Pure so it can be tested without an editor.
 */
export interface TagSuggestion {
  label: string;
  detail?: string;
  boost?: number;
}

export interface TagCompletionResult {
  /** How many characters before the cursor the suggestion replaces (the text after `#`). */
  replace: number;
  options: TagSuggestion[];
  /** True when the options are eras for `#start/` or `#end/`. */
  lifespan?: boolean;
}

const TAG_BEFORE = /(^|[\s([{,;])#([\p{L}\p{N}_][\p{L}\p{N}_\-/]*)?$/u;

/** Era names as tag text: "Second Age" → "Second-Age". */
export const eraTagName = (name: string) => name.trim().replace(/\s+/g, '-');

/**
 * @param before the line's text up to the cursor
 * @param explicit true when the user asked for suggestions (Ctrl+Space)
 */
export function tagCompletions(
  before: string,
  allTags: ReadonlyArray<{ tag: string; count: number }>,
  eraNames: readonly string[] = [],
  explicit = false
): TagCompletionResult | null {
  const m = TAG_BEFORE.exec(before);
  if (!m) return null;
  const typed = m[2] ?? '';
  // A bare `#` at the start of a line is usually a heading on its way: wait for a letter.
  if (!typed && !explicit && m.index === 0 && m[1] === '') return null;
  // Inside inline code (an odd number of backticks before the cursor) there are no tags.
  if (((before.match(/`/g) ?? []).length & 1) === 1) return null;

  const lifespan = /^(start|end)\/(.*)$/i.exec(typed);
  if (lifespan) {
    const prefix = `${lifespan[1].toLowerCase()}/`;
    const options: TagSuggestion[] = eraNames.map((n, i) => ({
      label: prefix + eraTagName(n),
      detail: lifespan[1].toLowerCase() === 'start' ? 'starts in this era' : 'ends in this era',
      boost: -i / Math.max(1, eraNames.length),
    }));
    if (options.length) return { replace: typed.length, options, lifespan: true };
  }

  const max = allTags.reduce((a, t) => Math.max(a, t.count), 1);
  const options: TagSuggestion[] = allTags
    .filter((t) => t.tag && t.tag.toLowerCase() !== typed.toLowerCase())
    .map((t) => ({
      label: t.tag,
      detail: t.count === 1 ? '1 note' : `${t.count} notes`,
      // Most-used tags first among equally good matches.
      boost: Math.min(0.99, t.count / max) * 2 - 1,
    }));
  if (eraNames.length) {
    const has = (l: string) => options.some((o) => o.label === l);
    if (!has('start/')) options.push({ label: 'start/', detail: 'when this begins (a date or an era)', boost: -0.5 });
    if (!has('end/')) options.push({ label: 'end/', detail: 'when this ends (a date or an era)', boost: -0.5 });
  }
  if (!options.length) return null;
  return { replace: typed.length, options };
}

/**
 * Tag suggestions in the properties block: `tags: [a, b` / `tags: a, b` on one line, or a
 * `- item` line under `tags:`. `linesAbove` are the property lines above the cursor's line,
 * nearest last, and are only used for the list form.
 */
export function propertyTagCompletions(
  before: string,
  linesAbove: readonly string[],
  allTags: ReadonlyArray<{ tag: string; count: number }>
): TagCompletionResult | null {
  let typed: string | null = null;
  const inline = /^\s*tags?\s*:\s*\[?(?:[^,\]]*,\s*)*#?([^,\]\s]*)$/i.exec(before);
  if (inline) typed = inline[1];
  else {
    const item = /^\s+-\s+#?([^\s]*)$/.exec(before);
    if (item) {
      for (let i = linesAbove.length - 1; i >= 0; i--) {
        const l = linesAbove[i];
        if (/^\s+-\s/.test(l)) continue;
        if (/^\s*tags?\s*:\s*$/i.test(l)) typed = item[1];
        break;
      }
    }
  }
  if (typed === null) return null;
  const max = allTags.reduce((a, t) => Math.max(a, t.count), 1);
  const options = allTags
    .filter((t) => t.tag && t.tag !== typed)
    .map((t) => ({ label: t.tag, detail: t.count === 1 ? '1 note' : `${t.count} notes`, boost: Math.min(0.99, t.count / max) * 2 - 1 }));
  return options.length ? { replace: typed.length, options } : null;
}
