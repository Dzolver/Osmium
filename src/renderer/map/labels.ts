/** The names on a map: places, borders, and the signs beside them (0.30). */
import { spotOf } from '../../shared/map/locations';
import { borderArea, ringsOf } from '../../shared/map/borderFit';
import { clamp, polygonMiddle, type Pt } from '../../shared/map/mapMath';
import { type MapBorder, type MapDoc, type MapPin, type MapPlace } from '../../shared/map/mapTypes';
import type { MapView2D } from './paint';
import { drawTexts } from './drawText';
import { borderInk, groundOf, styleOf, STYLES, type StyleLook } from './styles';

export type Hit = { kind: 'place'; place: MapPlace } | { kind: 'badge'; place: MapPlace } | { kind: 'border'; border: MapBorder; at?: Pt } | { kind: 'pins'; pins: MapPin[] };
export type Box = [number, number, number, number];
export interface Label {
  b: Box;
  hit: Hit;
}
export interface NamesInput {
  doc: MapDoc;
  view: MapView2D;
  W: number;
  H: number;
  /** Scale at which the whole map is in view. */
  fit: number;
  picked: { id: string } | null;
  /** Mark where each place is. */
  spots: boolean;
  borders: boolean;
  /** Also names of borders without room, so that they can be moved. */
  everyBorder?: boolean;
  /** The largest piece of land in a border, where its name goes. */
  landOf?: (b: MapBorder) => number[][] | undefined;
  /** Set when drawing a picture file. */
  scale?: number;
}
const FELL = '"IM Fell English", Georgia, serif';

/** Draws the names that have room and returns where they are. */
export function drawNames(c: CanvasRenderingContext2D, o: NamesInput): Label[] {
  const { doc, view, W, H, scale, picked: pick } = o;
  const look = styleOf(doc.settings);
  const RED = look.red;
  drawTexts(c, doc.texts, view, W, H, look);
  const labels: Label[] = [];
  const halo = groundOf(doc.settings).halo;
  const toScreen = (x: number, y: number): Pt => [(x - view.x) * view.z, (y - view.y) * view.z];
  const chosen = (id: string) => pick?.id === id;
  const free = (b: Box) => !labels.some((l) => l.b[0] < b[0] + b[2] && l.b[0] + l.b[2] > b[0] && l.b[1] < b[1] + b[3] && l.b[1] + l.b[3] > b[1]);
  const borderNames = (put: boolean) => {
    for (const b of doc.borders) {
      // Names that someone put somewhere come first, and always.
      if (Boolean(b.at) !== put) continue;
      if (!o.borders && !chosen(b.id)) continue;
      const [mx, my] = b.at ?? polygonMiddle(o.landOf?.(b) ?? b.p);
      const [x, y] = toScreen(mx, my);
      const room = Math.sqrt(borderArea(b)) * view.z;
      const on = chosen(b.id);
      if (on) {
        c.strokeStyle = borderInk(look, b);
        c.globalAlpha = 0.85;
        c.lineWidth = 3;
        c.beginPath();
        for (const r of ringsOf(b)) {
          r.forEach((q, i) => (i ? c.lineTo(...toScreen(q[0], q[1])) : c.moveTo(...toScreen(q[0], q[1]))));
          c.closePath();
        }
        c.stroke();
        c.globalAlpha = 1;
      }
      if (room < 70 && !on) continue;
      const s = clamp(room / 13, 13, 34 * (scale ?? 1));
      c.font = `italic ${s}px ${FELL}`;
      c.letterSpacing = `${s * 0.16}px`;
      const w = c.measureText(b.name).width;
      let box: Box | null = null;
      for (const dy of [0, s * 1.7, -s * 1.7, s * 3.2, -s * 3.2]) {
        const t: Box = [x - w / 2 - 4, y + dy - s, w + 8, s * 1.4];
        if (on || put || free(t)) {
          box = t;
          break;
        }
      }
      if (!box && o.everyBorder) box = [x - w / 2 - 4, y - s, w + 8, s * 1.4];
      if (box) {
        labels.push({ b: box, hit: { kind: 'border', border: b, at: [mx, my + (box[1] + s - y) / view.z] } });
        c.strokeStyle = `rgba(${halo},.7)`;
        c.lineWidth = Math.max(3, s * 0.2);
        c.strokeText(b.name, x, box[1] + s);
        c.fillStyle = borderInk(look, b);
        c.fillText(b.name, x, box[1] + s);
      }
      c.letterSpacing = '0px';
    }
  };

  const big = clamp((view.z / o.fit) ** 0.22, 0.85, 1.35) * (scale ?? 1);

  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  c.lineJoin = 'round';
  if (o.spots && !scale)
    for (const p of doc.places) {
      const [x, y] = toScreen(...spotOf(p));
      c.fillStyle = RED;
      c.strokeStyle = '#f6ead2';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(x, y + (p.at ? 0 : 9), 5, 0, 7);
      c.fill();
      c.stroke();
    }
  const notes = new Map<string, number>();
  if (!scale) for (const n of doc.notes) if (n.place) notes.set(n.place, (notes.get(n.place) ?? 0) + 1);
  const order = [...doc.places].sort(
    (a, b) => Number(chosen(b.id)) - Number(chosen(a.id)) || Number(Boolean(b.map)) - Number(Boolean(a.map)) || b.r - a.r || Number(notes.has(b.id)) - Number(notes.has(a.id))
  );
  // Large places first, then the names of borders, then everything smaller.
  borderNames(true);
  let borders = false;
  for (const p of order) {
    if (!borders && p.r < 3 && !p.map && !chosen(p.id)) {
      borders = true;
      borderNames(false);
    }
    const [x, y] = toScreen(p.x, p.y);
    const s = [0, 15, 19, 27][p.r] * big;
    if (!scale && (x < -150 || y < -60 || x > W + 150 || y > H + 60)) continue;
    const on = chosen(p.id);
    c.font = `${s}px ${FELL}`;
    const count = notes.get(p.id) ?? 0;
    const badge = count ? 20 + (count > 9 ? 6 : 0) : 0;
    const w = c.measureText(p.name).width + (p.map ? s * 1.15 : 0);
    const box: Box = [x - w / 2 - 5, y - s, w + 10 + badge, s * 1.35];
    if (!on && !free(box)) continue;
    if (badge) labels.push({ b: [x + w / 2 + 2, y - s * 0.85, badge + 4, Math.max(20, s)], hit: { kind: 'badge', place: p } });
    labels.push({ b: box, hit: { kind: 'place', place: p } });
    const tx = x + (p.map ? s * 0.57 : 0);
    c.strokeStyle = `rgba(${halo},${look.haloA})`;
    c.lineWidth = Math.max(3, s * 0.24);
    c.strokeText(p.name, tx, y);
    c.fillStyle = p.map ? (look === STYLES.ink ? '#7d2a1f' : RED) : on ? RED : look.name;
    c.fillText(p.name, tx, y);
    if (p.map) sign(c, x - w / 2 + s * 0.45, y - s * 0.32, s * 0.86, look);
    if (badge) tag(c, x + w / 2 + 14, y - s * 0.32, count);
  }
  if (!borders) borderNames(false);
  return labels;
}

/** A small folded map: there is another map behind this place. */
function sign(c: CanvasRenderingContext2D, x: number, y: number, s: number, look: StyleLook): void {
  const u = s / 2;
  c.save();
  c.translate(x, y);
  c.fillStyle = look.pale;
  c.strokeStyle = look === STYLES.ink ? '#7d2a1f' : look.red;
  c.lineWidth = Math.max(1.3, s * 0.08);
  c.lineJoin = 'round';
  c.beginPath();
  [[-1, -0.55], [-0.33, -0.85], [0.33, -0.55], [1, -0.85], [1, 0.55], [0.33, 0.85], [-0.33, 0.55], [-1, 0.85]].forEach(([a, b], i) => (i ? c.lineTo(a * u, b * u) : c.moveTo(a * u, b * u)));
  c.closePath();
  c.fill();
  c.stroke();
  c.beginPath();
  c.moveTo(-u * 0.33, -u * 0.85);
  c.lineTo(-u * 0.33, u * 0.55);
  c.moveTo(u * 0.33, -u * 0.55);
  c.lineTo(u * 0.33, u * 0.85);
  c.stroke();
  c.restore();
}
/** A sheet of paper for a note, with a number when there are several. */
export function tag(c: CanvasRenderingContext2D, x: number, y: number, count: number): void {
  c.save();
  c.translate(Math.round(x), Math.round(y));
  c.lineJoin = 'round';
  c.shadowColor = 'rgba(40,22,8,.35)';
  c.shadowBlur = 4;
  c.shadowOffsetY = 1.5;
  c.fillStyle = '#fbf4e2';
  c.beginPath();
  c.moveTo(-7, -9);
  c.lineTo(3, -9);
  c.lineTo(7, -5);
  c.lineTo(7, 9);
  c.lineTo(-7, 9);
  c.closePath();
  c.fill();
  c.shadowColor = 'transparent';
  c.strokeStyle = '#4a3020';
  c.lineWidth = 1.4;
  c.stroke();
  c.beginPath();
  if (count < 2) for (const q of [-3, 0.5, 4]) { c.moveTo(-4, q); c.lineTo(q === 4 ? 1.5 : 4, q); }
  c.stroke();
  if (count > 1) {
    c.fillStyle = '#4a3020';
    c.font = '600 11px Inter, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(count > 99 ? '99' : String(count), 0, 1.5);
  }
  c.restore();
}
