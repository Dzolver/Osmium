/** Colors of a sheet on a dark page. */
type Rgb = [number, number, number];

const cache = new Map<string, Rgb>();
export function rgbOf(color: string): Rgb {
  let v = cache.get(color);
  if (!v) {
    const m = /^#([0-9a-f]{6})/i.exec(color);
    if (m) v = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) as Rgb;
    else {
      const f = color.match(/[\d.]+/g)?.map(Number) ?? [];
      v = [f[0] ?? 0, f[1] ?? 0, f[2] ?? 0];
    }
    if (cache.size > 5000) cache.clear();
    cache.set(color, v);
  }
  return v;
}
export const hexOfRgb = (c: number[]) => `#${c.map((n) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0')).join('')}`;

/** Light turns dark and dark turns light while the hue stays; white becomes the page's own color. */
export function forDark([r, g, b]: number[], page: number[]): Rgb {
  const s = (r + g + b) / 3;
  const turn = (v: number) => Math.min(255, Math.max(0, v - 2 * s + 255));
  return [turn(r), turn(g), turn(b)].map((v, i) => Math.round(page[i] + (v * (255 - page[i])) / 255)) as Rgb;
}

/** Ink on a page that isn't white; without color on E-ink. */
export function onPaper(c: number[], page: number[], gray: boolean): Rgb {
  const y = Math.round(0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]);
  return (gray ? [y, y, y] : c).map((v, i) => Math.round((v * page[i]) / 255)) as Rgb;
}

const mix = (a: number[], b: number[], t: number) => hexOfRgb(a.map((v, i) => v + (b[i] - v) * t));

/** Nebulore's colors as the editor wants them: a scale of grays and one of the accent. */
export function editorTheme(page: string, raised: string, ink: string, accent: string, dark: boolean): { primary: Record<string, string>; gray: Record<string, string> } {
  const [p, u, i, a] = [page, raised, ink, accent].map(rgbOf);
  const w = [255, 255, 255];
  const k = [0, 0, 0];
  const steps: Array<[string, number]> = [['50', 0.93], ['100', 0.86], ['200', 0.7], ['300', 0.5], ['400', 0.28], ['500', 0.12]];
  const primary = { ...Object.fromEntries(steps.map(([n, t]) => [n, mix(a, w, t)])), 600: hexOfRgb(a), 700: mix(a, k, 0.14), 800: mix(a, k, 0.28), 900: mix(a, k, 0.45) };
  const gray = dark
    ? { 0: '#ffffff', 50: '#f7f7f7', 100: '#ececec', 200: '#dcdcdc', 300: mix(i, p, 0.3), 400: mix(i, p, 0.45), 500: mix(p, i, 0.32), 600: mix(p, i, 0.2), 700: mix(u, i, 0.1), 800: hexOfRgb(u), 900: hexOfRgb(p), 1000: mix(p, k, 0.5) }
    : { 0: '#ffffff', 50: mix(p, i, 0.025), 100: mix(p, i, 0.06), 200: mix(p, i, 0.12), 300: mix(p, i, 0.28), 400: mix(p, i, 0.48), 500: mix(p, i, 0.64), 600: mix(p, i, 0.78), 700: mix(p, i, 0.86), 800: mix(p, i, 0.93), 900: hexOfRgb(i), 1000: '#000000' };
  return { primary, gray };
}

/** Work out CSS colors (variables, mixes) as plain #rrggbb. */
export function plainColors<K extends string>(el: HTMLElement, colors: Record<K, string>): Record<K, string> {
  const probe = document.createElement('span');
  el.append(probe);
  const out = {} as Record<K, string>;
  for (const k of Object.keys(colors) as K[]) {
    probe.style.color = '';
    probe.style.color = colors[k];
    const c = getComputedStyle(probe).color;
    const m = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/.exec(c);
    out[k] = hexOfRgb(m ? m.slice(1, 4).map((n) => Number(n) * 255) : rgbOf(c));
  }
  probe.remove();
  return out;
}
export const isDark = () => document.documentElement.dataset.mode !== 'light';
