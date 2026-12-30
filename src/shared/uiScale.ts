/** Size of the whole interface (0.14). Separate from the note text size (`editorZoom`). */
export const UI_SCALE_MIN = 0.8;
export const UI_SCALE_MAX = 2;
/** A little larger than Nebulore used to be; 100% is the old size. */
export const DEFAULT_UI_SCALE = 1.15;
const STEPS = [0.8, 0.9, 1, 1.15, 1.3, 1.45, 1.6, 1.8, 2];

export function clampUiScale(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return DEFAULT_UI_SCALE;
  return Math.round(Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, v)) * 100) / 100;
}

/** The next size up or down; from a value between two steps, the nearest step in that direction. */
export function stepUiScale(current: number, direction: 1 | -1): number {
  const c = clampUiScale(current);
  if (direction > 0) return STEPS.find((s) => s > c + 0.001) ?? UI_SCALE_MAX;
  return [...STEPS].reverse().find((s) => s < c - 0.001) ?? UI_SCALE_MIN;
}
