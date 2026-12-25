/** Off with "Interface motion" in Settings, in E-ink, and when the system asks for reduced motion. */
export function motionAllowed(): boolean {
  return document.documentElement.dataset.motion !== 'off' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}
