/** How this person looks at maps (0.31): kept on this computer, not in the map. */
const KEY = 'osmium.map.borders';
const listeners = new Set<() => void>();
let borders = true;
try {
  borders = localStorage.getItem(KEY) !== 'off';
} catch {
  /* storage unavailable */
}

export const mapPrefs = {
  get borders(): boolean {
    return borders;
  },
  setBorders(on: boolean): void {
    borders = on;
    try {
      localStorage.setItem(KEY, on ? 'on' : 'off');
    } catch {
      /* storage unavailable */
    }
    for (const fn of [...listeners]) fn();
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
