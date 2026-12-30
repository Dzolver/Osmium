/** Where the terminal sits (0.14): beside the main view (right, the default, or left) or below it. */
export type TerminalDock = 'right' | 'bottom' | 'left';

export interface TerminalLayout {
  dock: TerminalDock;
  /** Share of the main area: width when beside the view, height when below. */
  side: number;
  bottom: number;
}

export const DEFAULT_TERMINAL_LAYOUT: TerminalLayout = { dock: 'right', side: 0.4, bottom: 0.35 };
const KEY = 'osmium.terminal.layout';
const share = (v: unknown, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(0.8, Math.max(0.15, v)) : fallback;

export function parseTerminalLayout(raw: string | null): TerminalLayout {
  try {
    const v = JSON.parse(raw ?? 'null') as Partial<TerminalLayout> | null;
    const d = DEFAULT_TERMINAL_LAYOUT;
    return {
      dock: v?.dock === 'bottom' || v?.dock === 'left' || v?.dock === 'right' ? v.dock : d.dock,
      side: share(v?.side, d.side),
      bottom: share(v?.bottom, d.bottom),
    };
  } catch {
    return DEFAULT_TERMINAL_LAYOUT;
  }
}

export function loadTerminalLayout(): TerminalLayout {
  try {
    return parseTerminalLayout(localStorage.getItem(KEY));
  } catch {
    return DEFAULT_TERMINAL_LAYOUT;
  }
}

export function saveTerminalLayout(layout: TerminalLayout): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(layout));
  } catch {
    // Storage unavailable: the layout lasts until Nebulore closes.
  }
}

/** The dock for a drop at this point of the main area (0..1 on both axes). */
export function dockAt(x: number, y: number): TerminalDock {
  // The bottom third docks below, except hard against the sides.
  if (y > 0.66 && x > 0.12 && x < 0.88) return 'bottom';
  return x < 0.5 ? 'left' : 'right';
}
