/**
 * Draws the app icons from the Starlit logo into build/. The results are committed, so an ordinary
 * build doesn't need this; run `npm run icons` after changing the logo (needs `rsvg-convert`).
 * Small sizes use a simpler drawing with a bigger star. Keep the paths the same as src/renderer/brand/Brand.tsx.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../build');

const facet = (d, fill, w) => `<path d="${d}" fill="${fill}" stroke="${fill}" stroke-width="${w}" stroke-linejoin="round"/>`;
const LARGE = [
  facet('M39.2 31.8L80.2 159.5L179.4 143.4L160.8 168.2L61.6 184.3L20.6 56.6Z', '#07143a', 1.5),
  '<path fill="#fff" d="M82.1 162.7L172.9 147.9L161 163.8L70.2 178.6Z"/>',
  facet('M39.2 31.8L138.4 15.7L179.4 143.4L80.2 159.5Z', '#1b3f8a', 3),
  facet('M39.2 31.8L138.4 15.7L106.8 79.9Z', '#2856ae', 1),
  facet('M138.4 15.7L179.4 143.4L106.8 79.9Z', '#3f74d1', 1),
  facet('M179.4 143.4L80.2 159.5L106.8 79.9Z', '#122c66', 1),
  facet('M39.2 31.8L80.2 159.5L61.6 184.3L20.6 56.6Z', '#0b1c47', 1.5),
  '<path fill="#fff" d="M93.2 37.3C105.47 61.17 123.37 73.67 146.9 74.8C126.37 83.07 117.83 99.83 121.3 125.1C109.1 101.23 95.39 90.38 71.79 89.31C92.39 81.04 96.73 62.63 93.2 37.3Z"/>',
].join('');
const SMALL = [
  facet('M34.3 26.3L78.6 164.3L185.8 146.9L165.7 173.7L58.5 191.1L14.2 53.1Z', '#07143a', 3),
  '<path fill="#fff" d="M80.7 167.7L178.8 151.8L165.9 168.9L67.8 184.9Z"/>',
  facet('M34.3 26.3L141.5 8.9L185.8 146.9L78.6 164.3Z', '#1b3f8a', 3),
  facet('M34.3 26.3L141.5 8.9L107.4 78.3Z', '#2856ae', 1),
  facet('M141.5 8.9L185.8 146.9L107.4 78.3Z', '#3f74d1', 1),
  facet('M185.8 146.9L78.6 164.3L107.4 78.3Z', '#122c66', 1),
  facet('M34.3 26.3L78.6 164.3L58.5 191.1L14.2 53.1Z', '#0b1c47', 3),
  '<path fill="#fff" d="M90.3 25.1Q115 66.2 157.2 71.7Q122.5 89.7 125.3 134.3Q100.7 93.2 58.5 87.7Q93.1 69.7 90.3 25.1Z"/>',
].join('');

/** The black and white logo: white, with the lines and the star cut out. */
const mono = (outline, cuts, star) =>
  `<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="200"><rect width="200" height="200" fill="#fff"/><g fill="none" stroke="#000">${cuts
    .map(([w, d]) => `<path stroke-width="${w}" d="${d}"/>`)
    .join('')}</g><path d="${star}"/></mask><path mask="url(#m)" fill="#fff" stroke="#fff" stroke-width="3" stroke-linejoin="round" d="${outline}"/>`;
const starOf = (drawing) => drawing.match(/fill="#fff" d="([^"]+)"\/>$/)[1];
const MONO_LARGE = mono(
  'M39.2 31.8L138.4 15.7L179.4 143.4L160.8 168.2L61.6 184.3L20.6 56.6Z',
  [
    [5, 'M37.4 26.2L80.2 159.5L185.3 142.4M80.2 159.5L58.6 188.3'],
    [2.4, 'M82.1 162.7L172.9 147.9L161 163.8L70.2 178.6Z'],
    [2.8, 'M39.2 31.8L106.8 79.9L139.2 13.8M80.2 159.5L106.8 79.9L179.4 143.4'],
  ],
  starOf(LARGE)
);
const MONO_SMALL = mono(
  'M34.3 26.3L141.5 8.9L185.8 146.9L165.7 173.7L58.5 191.1L14.2 53.1Z',
  [
    [10, 'M31.2 16.8L78.6 164.3L195.7 145.3'],
    [6, 'M34.3 26.3L107.4 78.3L142.5 6.9M78.6 164.3L107.4 78.3L185.8 146.9'],
  ],
  starOf(SMALL)
);

/** The logo on its dark tile. `inset` is the empty border around the tile (Mac icons have one). */
function tile(size, { inset = 0, color = false } = {}) {
  const small = size <= 32;
  const side = 200 - inset * 2;
  const scale = (side * (small ? 0.88 : 0.84)) / 200;
  const at = (200 - 200 * scale) / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 200 200"><rect x="${inset}" y="${inset}" width="${side}" height="${side}" rx="${side * 0.22}" fill="${color ? '#071128' : '#000'}"/><g transform="translate(${at} ${at}) scale(${scale})">${color ? (small ? SMALL : LARGE) : small ? MONO_SMALL : MONO_LARGE}</g></svg>`;
  return execFileSync('rsvg-convert', ['-w', String(size), '-h', String(size)], { input: svg });
}

/** Windows picks the best size for each place, so the small ones stay sharp. */
function ico(sizes) {
  const images = sizes.map((s) => tile(s));
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let offset = head.length;
  sizes.forEach((s, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(s % 256, e);
    head.writeUInt8(s % 256, e + 1);
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(images[i].length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += images[i].length;
  });
  return Buffer.concat([head, ...images]);
}

await fs.writeFile(path.join(out, 'icon.png'), tile(256));
await fs.writeFile(path.join(out, 'icon-512.png'), tile(512));
await fs.writeFile(path.join(out, 'icon-mac.png'), tile(1024, { inset: 19.5 }));
// Shown instead while the app runs, when the color logo is chosen in Settings.
await fs.writeFile(path.join(out, 'icon-color.png'), tile(256, { color: true }));
await fs.writeFile(path.join(out, 'icon-mac-color.png'), tile(512, { inset: 19.5, color: true }));
await fs.writeFile(path.join(out, 'icon.ico'), ico([16, 20, 24, 32, 40, 48, 64, 128, 256]));
console.log('Icons written to build/');
