const SOON = 60_000;
const MOST = 3;

/** Whether to start the page again by itself, given when it stopped before. */
export function mayRestart(times: readonly number[], now: number): boolean {
  return times.filter((t) => now - t < SOON).length < MOST;
}
