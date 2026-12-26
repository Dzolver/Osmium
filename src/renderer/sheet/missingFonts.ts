/** Fonts a file asks for that this computer doesn't have: shown in a plain sans serif, not in the browser's Times. */
const looked = new Set<string>();
const STAND_IN = ['Arial', 'Helvetica Neue', 'Helvetica', 'Liberation Sans', 'Segoe UI', 'DejaVu Sans'].map((f) => `local("${f}")`).join(', ');

export function coverMissingFonts(names: Iterable<string | undefined>): void {
  const ctx = document.createElement('canvas').getContext('2d')!;
  const width = (font: string) => {
    ctx.font = `40px ${font}`;
    return ctx.measureText('mmmWWWlliQ@8').width;
  };
  for (const name of names) {
    if (!name || looked.has(name) || !/^[\p{L}\p{N} _-]+$/u.test(name)) continue;
    looked.add(name);
    if (width(`"${name}", monospace`) !== width('monospace') || width(`"${name}", serif`) !== width('serif')) continue;
    const face = new FontFace(name, STAND_IN);
    face.load().then(() => document.fonts.add(face), () => undefined);
  }
}
