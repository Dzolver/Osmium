/** Compasses and scales, drawn with the map's own ink (0.31). */
import { PAPERS } from './papers';
import { STYLES, type StyleLook } from './styles';
import { kmText, scaleOf, type Notation } from '../../shared/map/notations';

type Ctx = CanvasRenderingContext2D;
/** Set for each drawing, from the style of the map. */
let INK = '#30201a';
let PALE = '#f2e6ca';
let RED = '#8f2f24';
let HALO = 'rgba(240,226,196,.8)';
const FELL = '"IM Fell English", Georgia, serif';

function label(c: Ctx, text: string, x: number, y: number, size: number, align: CanvasTextAlign = 'center'): void {
  c.font = `${size}px ${FELL}`;
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  c.strokeStyle = HALO;
  c.lineWidth = size * 0.22;
  c.strokeText(text, x, y);
  c.fillStyle = INK;
  c.fillText(text, x, y);
}
/** One point of a star: a dark half and a pale half. */
function point(c: Ctx, angle: number, long: number, wide: number, dark: string): void {
  c.save();
  c.rotate(angle);
  for (const side of [-1, 1]) {
    c.beginPath();
    c.moveTo(0, -long);
    c.lineTo(side * wide, -wide);
    c.lineTo(0, 0);
    c.closePath();
    c.fillStyle = side < 0 ? PALE : dark;
    c.fill();
    c.stroke();
  }
  c.restore();
}
const ring = (c: Ctx, r: number) => {
  c.beginPath();
  c.arc(0, 0, r, 0, Math.PI * 2);
  c.stroke();
};

/** Draws a notation with its foot at x, y; `z` is its size and `km` the kilometres per unit of the context. */
export function drawNotation(c: Ctx, name: Notation, x: number, y: number, z: number, km: number, look: StyleLook = STYLES.ink): void {
  const own = look !== STYLES.ink;
  INK = own ? look.name : '#30201a';
  PALE = own ? look.pale : '#f2e6ca';
  RED = own ? look.red : '#8f2f24';
  HALO = own ? `rgba(${(look.paper ?? PAPERS.old).halo},.8)` : 'rgba(240,226,196,.8)';
  c.save();
  c.translate(x, y);
  c.strokeStyle = INK;
  c.lineJoin = c.lineCap = 'round';
  if (name === 'Compass rose' || name === 'Wind rose') {
    const r = z * 0.5;
    c.translate(0, -r * 1.1);
    c.lineWidth = z * 0.014;
    if (name === 'Compass rose') {
      ring(c, r * 0.62);
      ring(c, r * 0.68);
      for (let i = 0; i < 4; i++) point(c, Math.PI / 4 + (i * Math.PI) / 2, r * 0.62, r * 0.11, INK);
      for (let i = 0; i < 4; i++) point(c, (i * Math.PI) / 2, r * 0.98, r * 0.15, i ? INK : RED);
      c.beginPath();
      for (let i = 0; i < 32; i++) {
        const a = (i * Math.PI) / 16;
        c.moveTo(Math.sin(a) * r * 0.68, -Math.cos(a) * r * 0.68);
        c.lineTo(Math.sin(a) * r * (i % 4 ? 0.72 : 0.76), -Math.cos(a) * r * (i % 4 ? 0.72 : 0.76));
      }
      c.stroke();
      label(c, 'N', 0, -r * 1.2, z * 0.2);
      label(c, 'S', 0, r * 1.17, z * 0.13);
      label(c, 'E', r * 1.17, 0, z * 0.13);
      label(c, 'W', -r * 1.2, 0, z * 0.13);
    } else {
      ring(c, r * 0.94);
      ring(c, r * 0.86);
      for (let i = 0; i < 8; i++) point(c, Math.PI / 8 + (i * Math.PI) / 4, r * 0.6, r * 0.07, INK);
      for (let i = 0; i < 4; i++) point(c, Math.PI / 4 + (i * Math.PI) / 2, r * 0.8, r * 0.12, INK);
      for (let i = 0; i < 4; i++) point(c, (i * Math.PI) / 2, r * 0.94, r * 0.16, i ? INK : RED);
      c.fillStyle = PALE;
      c.beginPath();
      c.arc(0, 0, r * 0.1, 0, 7);
      c.fill();
      c.stroke();
      label(c, 'N', 0, -r * 1.14, z * 0.18);
    }
  } else if (name === 'North arrow') {
    c.lineWidth = z * 0.022;
    c.translate(0, -z * 0.04);
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(0, -z * 0.4);
    c.stroke();
    c.translate(0, -z * 0.35);
    for (const side of [-1, 1]) {
      c.beginPath();
      c.moveTo(0, -z * 0.55);
      c.lineTo(side * z * 0.2, z * 0.07);
      c.lineTo(0, -z * 0.05);
      c.closePath();
      c.fillStyle = side < 0 ? PALE : INK;
      c.fill();
      c.stroke();
    }
    label(c, 'N', 0, -z * 0.72, z * 0.27);
  } else {
    const s = scaleOf(z, km || 1);
    const down = name === 'Scale down';
    const wide = z * 0.16;
    const each = s.length / s.parts;
    c.lineWidth = z * 0.026;
    if (down) c.translate(-wide / 2, -s.length);
    else c.translate(-s.length / 2, -z * 0.55);
    for (let i = 0; i < s.parts; i++) {
      c.beginPath();
      if (down) c.rect(0, i * each, wide, each);
      else c.rect(i * each, 0, each, wide);
      c.fillStyle = i % 2 ? PALE : INK;
      c.fill();
      c.stroke();
    }
    c.beginPath();
    for (const i of [0, s.parts]) {
      if (down) {
        c.moveTo(-wide * 0.5, i * each);
        c.lineTo(wide * 1.5, i * each);
      } else {
        c.moveTo(i * each, -wide * 0.5);
        c.lineTo(i * each, wide * 1.5);
      }
    }
    c.stroke();
    const size = z * 0.5;
    // The middle gets a number only where the ends leave room for it.
    const marks = s.parts % 2 === 0 && s.length > size * 9 ? [0, s.parts / 2, s.parts] : [0, s.parts];
    for (const i of marks) {
      const value = (s.km * i) / s.parts;
      const text = i === s.parts ? kmText(s.km) : i ? kmText(value).replace(/ k?m$/, s.km >= 1 && value < 1 ? ' m' : '') : '0';
      if (down) label(c, text, wide * 1.5 + size * 0.45, i * each, size, 'left');
      else label(c, text, i * each, -wide * 0.5 - size * 0.62, size);
    }
  }
  c.restore();
}
