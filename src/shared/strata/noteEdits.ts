/**
 * Small text edits Strata makes to notes (set a lifespan end, add a milestone). Pure functions so
 * they're easy to test; callers read and write the file.
 */

/** Set (or add) a top-level `key: value` line in the note's frontmatter, creating it if needed. */
export function setFrontmatterField(text: string, key: string, value: string): string {
  const safeValue = /^[\w .:\-[\]/]*$/.test(value) ? value : JSON.stringify(value);
  const line = `${key}: ${safeValue}`;
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() === '---') {
    let close = -1;
    for (let i = 1; i < lines.length; i++) {
      if (lines[i].trim() === '---') {
        close = i;
        break;
      }
    }
    if (close > 0) {
      const re = new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:`);
      for (let i = 1; i < close; i++) {
        if (re.test(lines[i])) {
          lines[i] = line;
          return lines.join(nl);
        }
      }
      lines.splice(close, 0, line);
      return lines.join(nl);
    }
  }
  return ['---', line, '---', text].join(nl);
}

/** Insert a milestone block (`@@ date | title` line) at `pos`, with blank lines around it. */
export function insertMilestoneText(
  text: string,
  pos: number,
  line: string,
  needsGapBefore: boolean
): string {
  const before = text.slice(0, pos);
  const after = text.slice(pos);
  let lead = '';
  if (needsGapBefore) {
    if (!before.length) lead = '';
    else if (before.endsWith('\n\n')) lead = '';
    else if (before.endsWith('\n')) lead = '\n';
    else lead = '\n\n';
  }
  const tail = after.length ? '\n\n' : '\n';
  return `${before}${lead}${line}${tail}${after}`;
}

/** A safe file name for a new note. */
export function safeNoteName(name: string): string {
  return name
    .replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[. ]+/, '') // a leading dot would make a hidden file the vault ignores
    .replace(/[. ]+$/, '')
    .slice(0, 120);
}

/**
 * Replace an existing milestone line (`@@ <date> | <title>`) with `newLine`. Matches the first
 * milestone line with that date and title; returns null if it's gone (edited elsewhere meanwhile).
 */
export function replaceMilestoneLine(text: string, rawDate: string, title: string, newLine: string): string | null {
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const norm = (v: string) => v.trim().replace(/\s+/g, ' ');
  const idx = lines.findIndex((l) => {
    const m = /^\s*@@\s*([^|]*?)\s*(?:\|\s*(.*?))?\s*$/.exec(l);
    return Boolean(m) && norm(m![1]) === norm(rawDate) && norm(m![2] ?? '') === norm(title);
  });
  if (idx < 0) return null;
  lines[idx] = newLine;
  return lines.join(nl);
}
