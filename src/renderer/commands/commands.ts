/** Command palette (Ctrl+P): commands, shortcut display and matching. Pure, so it's testable. */

export interface Command {
  id: string;
  title: string;
  /** Group shown on the left, e.g. "Note", "View". */
  section: string;
  /** Shortcut in portable form: "Mod+Shift+Y" (Mod = Ctrl, or ⌘ on a Mac). */
  shortcut?: string;
  /** Extra words that should find it. */
  keywords?: string;
  run: () => void;
}

export function isMac(platform = typeof navigator !== 'undefined' ? navigator.platform : ''): boolean {
  return /mac|iphone|ipad/i.test(platform);
}

/** "Mod+Shift+Y" -> ["Ctrl", "Shift", "Y"] or ["⌘", "⇧", "Y"]. */
export function shortcutKeys(shortcut: string, mac = isMac()): string[] {
  const names: Record<string, [string, string]> = {
    mod: ['Ctrl', '⌘'],
    ctrl: ['Ctrl', '⌃'],
    shift: ['Shift', '⇧'],
    alt: ['Alt', '⌥'],
    enter: ['Enter', '↩'],
    escape: ['Esc', 'Esc'],
    backquote: ['`', '`'],
    plus: ['+', '+'],
  };
  return shortcut.split('+').map((k) => {
    const n = names[k.toLowerCase()];
    return n ? n[mac ? 1 : 0] : k.length === 1 ? k.toUpperCase() : k;
  });
}

/**
 * Score a command against what was typed: every typed character must appear in order; matches at
 * word starts and in a row score higher. 0 means no match.
 */
export function scoreCommand(cmd: Pick<Command, 'title' | 'section' | 'keywords'>, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const hay = `${cmd.title} ${cmd.section} ${cmd.keywords ?? ''}`.toLowerCase();
  const title = cmd.title.toLowerCase();
  if (title.startsWith(q)) return 1000 - title.length;
  if (title.includes(q)) return 800 - title.indexOf(q);
  // Every word typed starts a word somewhere ("new no" -> "New note").
  const words = q.split(/\s+/);
  if (words.every((w) => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(hay))) return 600;
  let score = 0;
  let at = 0;
  let run = 0;
  for (const ch of q.replace(/\s+/g, '')) {
    const i = hay.indexOf(ch, at);
    if (i < 0) return 0;
    const wordStart = i === 0 || /[^a-z0-9]/.test(hay[i - 1]);
    run = i === at ? run + 1 : 0;
    score += 1 + (wordStart ? 6 : 0) + run * 2;
    at = i + 1;
  }
  return Math.min(500, score);
}

const RECENT_KEY = 'osmium.commands.recent';

export function recentCommandIds(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function rememberCommand(id: string): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recentCommandIds().filter((x) => x !== id)].slice(0, 8)));
  } catch {
    /* storage unavailable */
  }
}

/** Commands to list: recent first when nothing is typed, else best matches first. */
export function rankCommands(commands: Command[], query: string, recent: string[] = []): Command[] {
  if (!query.trim()) {
    const rank = new Map(recent.map((id, i) => [id, i]));
    return [...commands].sort((a, b) => (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99));
  }
  return commands
    .map((c) => ({ c, s: scoreCommand(c, query) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.c.title.localeCompare(b.c.title))
    .map((x) => x.c);
}
