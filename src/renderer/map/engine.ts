/**
 * The map on screen (0.30): what is drawn, the tools under the pointer, and the journey from one map
 * to the next. React shows the panels around it (MapView.tsx) and reads the state from here.
 */
import { drawFinished, pictureWidth } from './mapPicture';
import { borderArea, borderBox, fitBorder, insideBorder, Lines, reshapeBorder, type Shape } from '../../shared/map/borderFit';
import { bordersAt, locationTag, mapName, pinNames, spotOf } from '../../shared/map/locations';
import { newMapId } from '../../shared/map/mapDoc';
import { chaikin, clamp, polygonArea, polygonMiddle, relax, resample, simplify, step, type Pt } from '../../shared/map/mapMath';
import { type MapBorder, type MapInk, type MapLand, type MapPin, type MapPlace, type MapRiver, type MapRoad, type MapSettings, type MapDoc, type MapListName, type MapStamp, type MapText, type RoadKind } from '../../shared/map/mapTypes';
import { isNotation, notationReach } from '../../shared/map/notations';
import { AFLOAT, packOf, settlement, STARTER_PACK, type Settlement } from '../../shared/map/stamps';
import type { BrushShape, Terrain, Way, World } from '../../shared/map/world';
import { motionAllowed } from '../theme/motion';
import { changeYears } from '../../shared/map/mapTime';
import { evenAngle, TEXT_DEFAULT, toText, canArch } from '../../shared/map/mapText';
import { drawHandles, handlesOf, textAt, type Handle } from './drawText';
import { Ink, pen } from './ink';
import { marble, rollMarbles, type Marble } from './marbles';
import { acquireMap, releaseMap, type MapChange, type MapFile, type MapFileHooks } from './mapFile';
import { drawNames, tag, type Hit, type Label } from './labels';
import { mapPrefs } from './mapPrefs';
import { Paint, SharedPaint, type MapView2D, type Painter } from './paint';
import { borderInk, groundOf, styleOf } from './styles';
import { ownStamps } from './ownStamps';
import { stamps } from './stampStore';
import { shiftOf, type Shift } from './yearShift';
import { worldTime } from './worldTime';

export type Tool = 'look' | 'marbles' | 'land' | 'terrain' | 'water' | 'paint' | 'roads' | 'stamps' | 'quill' | 'borders' | 'places' | 'text' | 'notes';
export const TOOLS: ReadonlyArray<{ id: Tool; name: string; key: string }> = [
  { id: 'look', name: 'Look', key: 'V' }, { id: 'marbles', name: 'Marbles', key: 'M' }, { id: 'land', name: 'Land', key: 'L' },
  { id: 'terrain', name: 'Terrain', key: 'T' }, { id: 'water', name: 'Water', key: 'W' }, { id: 'paint', name: 'Paint', key: 'P' },
  { id: 'roads', name: 'Roads', key: 'R' }, { id: 'stamps', name: 'Stamps', key: 'S' }, { id: 'quill', name: 'Quill', key: 'Q' }, { id: 'borders', name: 'Borders', key: 'B' },
  { id: 'places', name: 'Places', key: 'O' }, { id: 'text', name: 'Text', key: 'X' }, { id: 'notes', name: 'Notes', key: 'N' },
];
export const NOTE_DRAG = 'text/osmium-path';

const TIPS: Record<Tool, string> = {
  look: 'Drag to move, scroll to zoom. Click a place with a map sign to travel into it.',
  marbles: 'Hold, drag and let go to throw. Zoom in first to make smaller islands.',
  land: 'Brush to raise land out of the sea, or sink it.',
  terrain: 'Brush over land to change its height. Rivers there find a new way down.',
  water: 'Brush a lake into the land. Rivers run into it and out at its lowest shore.',
  paint: 'Trees, mountains and dunes grow where you paint.',
  roads: 'Click where the road starts, then where it ends.',
  stamps: 'Click to place a stamp.',
  quill: 'Draw anything by hand.',
  borders: 'Draw around a kingdom, a forest or any other area.',
  places: 'Click the map to name a place. You can link another map to it.',
  text: 'Click the map to write. Drag text to move it; its handles scale, turn and arch it.',
  notes: 'Pick a note, then click the map. You can also drag notes onto the map.',
};

export interface MapOptions {
  count: number;
  size: number;
  spread: number;
  brush: number;
  raise: boolean;
  /** The edge of the brush, for each tool. */
  landShape: BrushShape;
  terrainShape: BrushShape;
  paintShape: BrushShape;
  terrain: Terrain;
  force: number;
  /** Height of a plateau, 0 to 100. */
  level: number;
  water: 'lake' | 'swamp' | 'spring' | 'draw' | 'remove';
  paint: MapLand | 'bare';
  road: RoadKind;
  roadMode: 'find' | 'draw' | 'remove';
  /** A stamp's name, or @village, @town, @city. */
  stamp: string;
  stampMode: 'one' | 'scatter' | 'road' | 'change' | 'remove';
  stampSize: number;
  /** Mirrored, one of STAMP_TINTS or 0, and turned (0.36). */
  stampFlip: boolean;
  stampTint: number;
  stampTurn: number;
  gap: number;
  pen: number;
  border: number;
  /** New borders reach to the coast and run along it; they end at borders that are there already (0.39). */
  borderCoast: boolean;
  borderClear: boolean;
  /** A free color for new borders, in place of `border`; and the wash inside (0.40). */
  borderCol: string | null;
  borderShade: boolean;
  /** What drawing does while a border is chosen. */
  borderDraw: 'new' | 'add' | 'cut';
  /** The note to put on the map with the next click. */
  note: string | null;
  /** How new text looks; the last one written. */
  text: Partial<MapText>;
  /** Its height on the screen. */
  textSize: number;
}
const options: MapOptions = {
  count: 24, size: 50, spread: 55, brush: 70, raise: true, landShape: 'rough', terrainShape: 'rough', paintShape: 'smooth', terrain: 'hills', force: 50, level: 50, water: 'lake', paint: 'forest', road: 'road', roadMode: 'find', stamp: 'Cottage', stampMode: 'one', stampSize: 38, stampFlip: false, stampTint: 0, stampTurn: 0, gap: 45, pen: 4, border: 0, borderCoast: true, borderClear: true, borderCol: null, borderShade: true, borderDraw: 'new', note: null, text: { ...TEXT_DEFAULT, h: '#f3e6c8' }, textSize: 44,
};

export type Picked = { kind: 'place' | 'border' | 'pin' | 'text' | 'stamp'; id: string } | null;
/** A small card at a point of the map. */
export type Card =
  | { kind: 'place'; id: string; at: Pt }
  | { kind: 'notes'; pins: string[]; at: Pt }
  /** Nothing is named here yet: ask for a name. */
  | { kind: 'name'; pin: string; at: Pt }
  | { kind: 'border'; id: string; at: Pt }
  | null;
export interface Stop {
  path: string;
  view: MapView2D;
  close: MapView2D;
}
type Box = [number, number, number, number];
interface Gesture {
  kind: 'pan' | 'pinch' | Tool;
  x: number;
  y: number;
  lx: number;
  ly: number;
  t: Array<[number, number, number]>;
  moved: boolean;
  /** For two fingers. */
  d: number;
  drag?: { list: 'places' | 'notes' | 'borders' | 'texts' | 'stamps'; id: string };
  /** Where the name of a border would be, also outside of it. */
  name?: Pt;
  /** The border whose shape is being changed. */
  shape?: { id: string; how: 'add' | 'cut' };
  /** A handle of the chosen text, and the text as it was. */
  handle?: { kind: Handle; was: MapText; at: Pt };
}

export interface EngineHooks extends MapFileHooks {
  readOnly: boolean;
  /** Names from the outermost map to this one, for showing tags. */
  prefix: (path: string) => string[];
  exists: (path: string) => boolean;
  onPointer: (x: number | null, y: number | null) => void;
  onTravel: (trail: readonly Stop[], path: string) => void;
  /** A small view inside a note or dialog: it shares the graphics context with the others. */
  small?: boolean;
  /** False: the wheel scrolls what is around the map instead. */
  wheel?: (e: WheelEvent) => boolean;
  onDoubleClick?: () => void;
}

const RED = '#a2382b';
const LINEAR = (t: number) => t;
const INOUT = (t: number) => t * t * (3 - 2 * t);
const sleep = () => new Promise<void>((r) => setTimeout(r));

function canvas(host: HTMLElement, name: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.className = `map-${name}`;
  host.append(c);
  return c;
}

export class MapEngine {
  file!: MapFile;
  readonly view: MapView2D = { x: 0, y: 0, z: 0.2 };
  readonly o = options;
  tool: Tool = 'look';
  trail: Stop[] = [];
  busy = false;
  picked: Picked = null;
  card: Card = null;
  routes: { list: Way[]; on: number; to: Pt } | null = null;
  tip = '';
  ready = false;
  /** Works on the drawing itself; for the tests. */
  readonly stat = { frames: [] as number[] };

  private readonly paper: HTMLCanvasElement;
  private readonly inkCanvas: HTMLCanvasElement;
  /** The year before, while it fades. */
  private readonly ghost: HTMLCanvasElement;
  private readonly top: HTMLCanvasElement;
  private readonly veil: HTMLDivElement;
  private readonly paint: Painter;
  /** The way to something that was looked up; taking the map in hand ends it. */
  private flight: object | null = null;
  private readonly ink = new Ink();
  private W = 0;
  private H = 0;
  private dpr = 1;
  private from: Pt | null = null;
  private live: number[][] | null = null;
  private pointer: { x: number; y: number } | null = null;
  private gesture: Gesture | null = null;
  private stroke: { at: Pt | null; box: Box; wait: boolean; set: Set<number>; list: MapStamp[] } | null = null;
  private space = false;
  private throwing: { m: Marble[]; t: number; phase: 'roll' | 'spread'; n: number; fresh: boolean } | null = null;
  private last: { at: Pt; v: Pt; step: object | null; file: MapFile } | null = null;
  private nextVariant = 0;
  private labels: Label[] = [];
  private pinSpots: Array<{ x: number; y: number; pins: MapPin[] }> = [];
  private touches = new Map<number, { x: number; y: number }>();
  private dirty = { gl: true, ink: true, top: true };
  /** On the way to another year. */
  private shift: (Shift & { t: number; view: MapView2D; was: MapDoc }) | null = null;
  private leaving: MapDoc | null = null;
  private asked = 0;
  private runs = new Set<(now: number) => boolean>();
  private listeners = new Set<() => void>();
  private viewListeners = new Set<() => void>();
  private version = 0;
  private tipTimer = 0;
  private off: Array<() => void> = [];
  private stopListening: () => void = () => undefined;
  private dead = false;

  /** Throws when this computer can't draw maps. */
  constructor(private readonly stage: HTMLDivElement, public hooks: EngineHooks) {
    this.paper = canvas(stage, 'paper');
    this.inkCanvas = canvas(stage, 'ink');
    this.ghost = canvas(stage, 'ghost');
    this.top = canvas(stage, 'pointer');
    this.top.tabIndex = 0;
    this.top.setAttribute('role', 'application');
    this.top.setAttribute('aria-label', 'Map. Drag to move, scroll to zoom.');
    this.veil = document.createElement('div');
    this.veil.className = 'map-veil';
    stage.append(this.veil);
    this.paint = hooks.small ? new SharedPaint(this.paper) : new Paint(this.paper);
    const on = <K extends keyof HTMLElementEventMap>(el: HTMLElement, type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      el.addEventListener(type, fn, opts);
      this.off.push(() => el.removeEventListener(type, fn, opts));
    };
    on(this.top, 'pointerdown', (e) => this.down(e));
    on(this.top, 'pointermove', (e) => this.move(e));
    on(this.top, 'pointerup', (e) => this.up(e));
    on(this.top, 'pointercancel', (e) => {
      this.touches.delete(e.pointerId);
      this.drop();
    });
    on(this.top, 'pointerleave', () => {
      this.pointer = null;
      this.hooks.onPointer(null, null);
      this.redrawTop();
    });
    on(this.top, 'contextmenu', (e) => e.preventDefault());
    on(this.top, 'dblclick', () => this.hooks.onDoubleClick?.());
    on(this.top, 'wheel', (e) => {
      if (this.hooks.wheel && !this.hooks.wheel(e)) return;
      e.preventDefault();
      if (this.busy) return;
      this.flight = null;
      const p = this.pos(e);
      this.zoom(Math.exp(-clamp(e.deltaY * (e.deltaMode ? 30 : 1), -160, 160) * (e.ctrlKey ? 0.009 : 0.0022)), p.x, p.y);
    }, { passive: false });
    // Alt over a border: draw to change its shape. Heard everywhere, because the panel may have the focus.
    const alt = (e: KeyboardEvent) => {
      if (e.key !== 'Alt') return;
      if (e.type === 'keyup') {
        if (this.altOn) this.focusOn(null);
      } else if (this.tool === 'borders' && this.pointer && !this.busy && !this.hooks.readOnly) {
        e.preventDefault();
        if (!e.repeat) this.focusOn(this.borderUnder(this.pointer.x, this.pointer.y));
      }
    };
    const left = () => this.altOn && this.focusOn(null);
    window.addEventListener('keydown', alt);
    window.addEventListener('keyup', alt);
    window.addEventListener('blur', left);
    this.off.push(() => {
      window.removeEventListener('keydown', alt);
      window.removeEventListener('keyup', alt);
      window.removeEventListener('blur', left);
    });
    on(this.top, 'keydown', (e) => this.key(e));
    on(this.top, 'keyup', (e) => {
      if (e.key === ' ') this.space = false;
    });
    on(this.top, 'dragover', (e) => {
      if (this.hooks.readOnly || !e.dataTransfer?.types.includes(NOTE_DRAG)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      this.pointer = this.pos(e);
      this.redrawTop();
    });
    on(this.top, 'drop', (e) => {
      const path = e.dataTransfer?.getData(NOTE_DRAG);
      if (!path || this.hooks.readOnly) return;
      e.preventDefault();
      e.stopPropagation();
      const p = this.pos(e);
      this.placeNote(path, p.x, p.y);
    });
    // The graphics card was reset (sleep, a driver update): start the drawing over. The canvas goes away with the view.
    this.paper.addEventListener('webglcontextlost', (e) => {
      if (!this.dead) e.preventDefault();
    });
    this.paper.addEventListener('webglcontextrestored', () => {
      if (this.dead) return;
      this.paint.start();
      if (this.file) this.paint.all(this.world);
      this.moved();
    });
    const size = new ResizeObserver(() => this.resize());
    size.observe(stage);
    this.off.push(() => size.disconnect());
    this.off.push(mapPrefs.subscribe(() => {
      this.syncBorders();
      this.emit();
    }));
    this.off.push(worldTime.subscribe(() => {
      const bar = worldTime.shown ? 52 : 0;
      if (bar !== this.bar) {
        const whole = this.file && this.isWhole();
        this.bar = bar;
        if (whole) this.whole();
      }
      this.emit();
    }));
    this.off.push(stamps.subscribe(() => {
      if (!this.file) return;
      this.ink.dirty();
      this.dirty.ink = true;
      this.ask();
      this.emit();
    }));
    this.off.push(ownStamps.subscribe(() => {
      if (!this.file) return;
      this.ink.dirty();
      this.dirty.ink = this.dirty.top = true;
      this.ask();
    }));
    this.resize();
  }

  get world(): World {
    return this.file.world;
  }
  get doc() {
    return this.file.doc;
  }

  dispose(): void {
    this.dead = true;
    this.endText();
    if (this.stroke || this.throwing) this.file.end();
    cancelAnimationFrame(this.asked);
    clearTimeout(this.tipTimer);
    this.stopListening();
    for (const f of this.off) f();
    for (const s of this.trail) releaseMap(s.path);
    if (this.file) releaseMap(this.file.path);
    this.paint.dispose();
    this.stage.replaceChildren();
  }

  // ---- For React ----

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getVersion = (): number => this.version;
  /** Called on every move of the view, for things that sit on the map. */
  onView(fn: () => void): () => void {
    this.viewListeners.add(fn);
    return () => this.viewListeners.delete(fn);
  }
  emit(): void {
    this.version++;
    for (const fn of [...this.listeners]) fn();
  }
  setOption<K extends keyof MapOptions>(k: K, v: MapOptions[K]): void {
    this.o[k] = v;
    if (k === 'road' || k === 'roadMode') {
      this.from = this.routes = null;
      if (k === 'road' && v === 'wall' && this.o.roadMode === 'find') this.o.roadMode = 'draw';
      if (k === 'roadMode' && v === 'find' && this.o.road === 'wall') this.o.road = 'road';
    }
    if (k === 'stamp' && (this.o.stampMode === 'remove' || this.o.stampMode === 'change' || String(v).startsWith('@') || isNotation(String(v)))) this.o.stampMode = 'one';
    if (k === 'stampMode' && v !== 'one' && v !== 'change' && isNotation(this.o.stamp)) this.o.stamp = 'Cottage';
    if (k === 'stampMode' && this.picked?.kind === 'stamp') this.picked = null;
    if (k === 'stampMode' && v === 'change') this.say('Click a stamp to change it. Drag it to move it.');
    this.redrawTop();
    this.emit();
  }
  say(text: string, ms = 5200): void {
    clearTimeout(this.tipTimer);
    this.tip = text;
    if (text) this.tipTimer = window.setTimeout(() => { this.tip = ''; this.emit(); }, ms);
    this.emit();
  }
  focus(): void {
    this.top.focus({ preventScroll: true });
  }

  // ---- View ----

  /** Height of the time scale, when it is there. */
  private bar = worldTime.shown ? 52 : 0;
  /** On a wide screen the map makes room for the tool settings. */
  private side(): number {
    return (this.tool !== 'look' || this.setup) && this.W > 760 ? 322 : 0;
  }
  fit(m: { w: number; h: number } = this.world): number {
    return Math.max(0.01, Math.min((this.W - this.side()) / m.w, (this.H - (this.hooks.small ? 0 : 76 + this.bar)) / m.h) * 0.985);
  }
  private centre(m: { w: number; h: number }, z: number, at?: Pt): MapView2D {
    const [x, y] = at ?? [m.w / 2, m.h / 2];
    return { z, x: x - (this.W - (at ? 0 : this.side())) / 2 / z, y: y - (this.H - (at || this.hooks.small ? 0 : 66 + this.bar)) / 2 / z };
  }
  toMap = (x: number, y: number): Pt => [this.view.x + x / this.view.z, this.view.y + y / this.view.z];
  toScreen = (x: number, y: number): Pt => [(x - this.view.x) * this.view.z, (y - this.view.y) * this.view.z];
  private hold(): void {
    const v = this.view;
    v.z = clamp(v.z, this.fit() * 0.7, 3);
    const mx = (this.W * 0.45) / v.z;
    const my = (this.H * 0.45) / v.z;
    v.x = clamp(v.x, -mx, this.world.w - this.W / v.z + mx);
    v.y = clamp(v.y, -my, this.world.h - this.H / v.z + my);
  }
  moved(): void {
    this.dirty.gl = this.dirty.ink = this.dirty.top = true;
    this.ask();
  }
  private redrawTop(): void {
    this.dirty.top = true;
    this.ask();
  }
  zoom(k: number, x = this.W / 2, y = this.H / 2): void {
    const v = this.view;
    const p = this.toMap(x, y);
    v.z = clamp(v.z * k, this.fit() * 0.7, 3);
    v.x = p[0] - x / v.z;
    v.y = p[1] - y / v.z;
    this.hold();
    this.closeCard();
    this.moved();
  }
  whole(): void {
    Object.assign(this.view, this.centre(this.world, this.fit()));
    this.closeCard();
    this.moved();
  }
  /** The whole map is in view, as `whole()` puts it. */
  isWhole(): boolean {
    const c = this.centre(this.world, this.fit());
    const v = this.view;
    return Math.abs(v.z / c.z - 1) < 0.01 && Math.abs(v.x - c.x) * v.z < 4 && Math.abs(v.y - c.y) * v.z < 4;
  }
  /** Bring a part of the map into view, `room` map pixels wide and high. */
  private async fly(at: Pt, z: number): Promise<boolean> {
    const mine = (this.flight = {});
    const b = this.centre(this.world, clamp(z, this.fit() * 0.7, 3), at);
    const a = { ...this.view };
    const far = Math.hypot(b.x + this.W / 2 / b.z - a.x - this.W / 2 / a.z, b.y + this.H / 2 / b.z - a.y - this.H / 2 / a.z) * Math.min(a.z, b.z);
    if (motionAllowed() && (far > 3 || Math.abs(Math.log(b.z / a.z)) > 0.02))
      await this.animate(clamp(420 + far * 0.5, 420, 1100), (t) => { if (this.flight === mine) this.glide(a, b, t); }, INOUT);
    if (this.flight !== mine || this.dead) return false;
    this.flight = null;
    Object.assign(this.view, b);
    this.hold();
    this.moved();
    return true;
  }
  /** Go to a place, border or note on this map and show what is there. */
  async reveal(p: NonNullable<Picked>): Promise<void> {
    const it = this.find(p);
    if (!it || this.busy) return;
    if (this.tool !== 'look') this.pick('look');
    this.setup = false;
    this.closeCard();
    this.say('');
    this.picked = p;
    let at: Pt;
    let z = clamp(this.fit() * 4, 0.4, 0.85);
    if (p.kind === 'border') {
      const [x0, y0, x1, y1] = borderBox(it as MapBorder);
      at = [(x0 + x1) / 2, (y0 + y1) / 2];
      z = Math.min(this.W / (x1 - x0), this.H / (y1 - y0)) * 0.72;
    } else if (p.kind === 'place') at = [...spotOf(it as MapPlace)];
    else at = [(it as MapPin).x, (it as MapPin).y];
    this.redrawTop();
    if (!(await this.fly(at, z)) || !this.find(p)) return;
    this.openCard(p.kind === 'border' ? { kind: 'border', id: p.id, at: polygonMiddle((it as MapBorder).p) } : p.kind === 'place' ? { kind: 'place', id: p.id, at } : { kind: 'notes', pins: [p.id], at });
  }
  /** Go to something on another map, by way of the place that leads there if there is one. */
  async goTo(path: string, what: { kind: 'note' | 'place' | 'border'; name: string }): Promise<void> {
    if (this.busy) return;
    const low = path.toLowerCase();
    if (low !== this.file.path.toLowerCase()) {
      if (this.tool !== 'look') this.pick('look');
      const door = this.doc.places.find((p) => p.map?.toLowerCase() === low);
      await this.travel(door ?? { id: '', name: '', x: this.view.x + this.W / 2 / this.view.z, y: this.view.y + this.H / 2 / this.view.z, r: 1, map: path });
    }
    if (this.dead || this.file.path.toLowerCase() !== low) return;
    const name = what.name.toLowerCase();
    if (name.startsWith('@')) return void this.startAt(name);
    const at = (kind: 'pin' | 'place' | 'border', id: string | undefined) => (id === undefined ? null : { kind, id });
    const place = at('place', this.doc.places.find((p) => p.name.toLowerCase() === name)?.id);
    const border = at('border', this.doc.borders.find((b) => b.name.toLowerCase() === name)?.id);
    const found = what.kind === 'note' ? at('pin', this.doc.notes.find((n) => n.file.toLowerCase() === name)?.id) : what.kind === 'place' ? place ?? border : border ?? place;
    if (found) await this.reveal(found);
  }
  /** Start at what the link in a note names: a place or border, or `@x,y,width` in map pixels. */
  startAt(target: string): boolean {
    const m = /^@(-?[\d.]+),(-?[\d.]+),([\d.]+)$/.exec(target.trim());
    if (m) {
      Object.assign(this.view, this.centre(this.world, clamp(this.W / Math.max(1, Number(m[3])), this.fit() * 0.7, 3), [Number(m[1]), Number(m[2])]));
    } else {
      const low = target.trim().toLowerCase();
      const place = this.doc.places.find((p) => p.name.toLowerCase() === low);
      const border = place ? undefined : this.doc.borders.find((b) => b.name.toLowerCase() === low);
      if (!low || (!place && !border)) return false;
      const xs = border?.p.map((q) => q[0]) ?? [];
      const wide = border ? xs.reduce((a, b) => Math.max(a, b)) - xs.reduce((a, b) => Math.min(a, b)) : 0;
      Object.assign(this.view, this.centre(this.world, border ? clamp((this.W / wide) * 0.75, this.fit(), 3) : clamp(this.fit() * 3.2, 0.3, 0.85), place ? [...spotOf(place)] : polygonMiddle(border!.p)));
    }
    this.hold();
    this.moved();
    return true;
  }
  /** The part in view, as `startAt` reads it. */
  get where(): string {
    const { view: v, W, H } = this;
    return `@${Math.round(v.x + W / 2 / v.z)},${Math.round(v.y + H / 2 / v.z)},${Math.round(W / v.z)}`;
  }
  showPoint(x: number, y: number): void {
    Object.assign(this.view, this.centre(this.world, clamp(this.fit() * 4, 0.4, 0.85), [x, y]));
    this.hold();
    this.moved();
  }
  private resize(): void {
    const was = this.file && this.W > 0 && this.isWhole();
    this.W = this.stage.clientWidth;
    this.H = this.stage.clientHeight;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!this.W || !this.H) return;
    for (const c of [this.inkCanvas, this.top]) {
      c.width = Math.round(this.W * this.dpr);
      c.height = Math.round(this.H * this.dpr);
    }
    if (!this.file) return;
    if (was) Object.assign(this.view, this.centre(this.world, this.fit()));
    this.hold();
    this.moved();
  }

  /** Borders are drawn unless this person switched them off; the border tool always shows them. */
  get bordersOn(): boolean {
    return mapPrefs.borders || this.tool === 'borders';
  }
  private syncBorders(): void {
    if (this.ink.borders === this.bordersOn) return;
    this.ink.borders = this.bordersOn;
    if (this.card?.kind === 'border' && !this.bordersOn) this.card = null;
    if (!this.file) return;
    this.ink.dirty();
    this.moved();
  }
  /** Show other settings for a moment, while a slider moves. `null` goes back to the map's own. */
  preview(change: Partial<MapSettings> | null): void {
    this.world.settings = change ? { ...this.doc.settings, ...change } : this.doc.settings;
    this.dirty.gl = this.dirty.top = true;
    if (change && 'style' in change) this.ink.dirty();
    this.ask();
  }

  /** The settings of the map are open beside it. */
  setup = false;
  openSetup(on: boolean): void {
    if (this.busy || on === this.setup) return;
    if (on && this.tool !== 'look') this.pick('look');
    const whole = this.isWhole();
    this.setup = on;
    if (on) this.say('');
    if (whole) this.whole();
    this.emit();
  }

  // ---- Frames ----

  private ask(): void {
    if (!this.asked && !this.dead) this.asked = requestAnimationFrame((t) => this.frame(t));
  }
  private animate(ms: number, fn: (eased: number, raw: number) => void, ease = LINEAR): Promise<void> {
    return new Promise((ok) => {
      const t0 = performance.now();
      this.runs.add((now) => {
        const t = clamp((now - t0) / ms);
        fn(ease(t), t);
        if (t >= 1) ok();
        return t < 1;
      });
      this.ask();
    });
  }
  private frame(now: number): void {
    this.asked = 0;
    if (!this.file || !this.W || this.dead) return;
    const start = performance.now();
    for (const r of [...this.runs]) if (!r(now)) this.runs.delete(r);
    const d = this.dirty;
    const looked = d.gl;
    if (d.gl) {
      d.gl = false;
      const q = Math.min(this.dpr, 1.5);
      this.paint.draw(this.world, this.view, Math.round(this.W * q), Math.round(this.H * q), q, Ink.lod(this.view.z));
    }
    if (d.ink) d.ink = this.ink.show(this.inkCanvas.getContext('2d')!, this.view, this.inkCanvas.width, this.inkCanvas.height, this.dpr, 9);
    if (d.top || this.runs.size) {
      d.top = false;
      this.overlay();
    }
    if (looked) for (const fn of [...this.viewListeners]) fn();
    this.stat.frames.push(performance.now() - start);
    if (this.stat.frames.length > 240) this.stat.frames.shift();
    if (this.runs.size || d.ink || d.gl || d.top) this.ask();
  }

  // ---- Names, notes, marbles and pointers ----

  private overlay(): void {
    const c = this.top.getContext('2d')!;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.W, this.H);
    if (this.shift) this.between(c, this.shift);
    else {
      this.names(c);
      this.pins(c);
    }
    if (this.tool === 'text') {
      const t = this.chosenText;
      if (t) drawHandles(c, t, this.view);
    }
    if (this.chosenStamp) this.markStamp(c, this.chosenStamp);
    if (this.tool === 'roads') this.drawRoute(c);
    if (this.live) {
      const p = this.live.map((q) => this.toScreen(q[0], q[1]));
      c.lineCap = c.lineJoin = 'round';
      const look = styleOf(this.world.settings);
      const shape = this.gesture?.shape;
      const of = shape && this.doc.borders.find((b) => b.id === shape.id);
      c.strokeStyle = this.tool !== 'borders' ? look.ink : shape?.how === 'cut' ? RED : borderInk(look, of ?? { c: this.o.border, col: this.o.borderCol ?? undefined });
      if (this.tool === 'quill') pen(c, p.map((q, i) => [q[0], q[1], 0, i]), this.o.pen, 0.28, 60, 1);
      else {
        c.lineWidth = 3;
        c.setLineDash([7, 6]);
        c.beginPath();
        p.forEach((q, i) => (i ? c.lineTo(...q) : c.moveTo(...q)));
        c.stroke();
        c.setLineDash([]);
        if (this.tool === 'borders' && p.length > 2) {
          c.globalAlpha = shape ? 0.24 : 0.13;
          c.fillStyle = c.strokeStyle;
          c.fill();
          c.globalAlpha = 0.5;
          c.lineWidth = 1.5;
          c.setLineDash([3, 6]);
          c.beginPath();
          c.moveTo(...p[p.length - 1]);
          c.lineTo(...p[0]);
          c.stroke();
          c.setLineDash([]);
          c.globalAlpha = 1;
        }
      }
    }
    if (this.gesture?.shape && this.pointer) sign(c, this.pointer.x + 18, this.pointer.y - 18, this.gesture.shape.how === 'add');
    if (this.throwing) this.glass(c, this.throwing.m);
    if (this.pointer && !this.busy) this.cursor(c, this.pointer.x, this.pointer.y);
  }

  // ---- From one year to the next ----

  /** Keep what is on the screen now, so that it can fade while the other year is drawn below. */
  private shiftedAt = 0;
  private keepPicture(): void {
    this.leaving = null;
    // While someone drags the time scale, the years follow at once; only single steps fade.
    const now0 = performance.now();
    const quick = now0 - this.shiftedAt < 260;
    this.shiftedAt = now0;
    if (quick && !worldTime.playing) return;
    if (!motionAllowed() || !this.ready || this.busy || !this.W || !this.stage.isConnected || document.hidden) return;
    const g = this.ghost;
    const now = this.shift ? document.createElement('canvas') : g;
    now.width = this.inkCanvas.width;
    now.height = this.inkCanvas.height;
    const c = now.getContext('2d')!;
    const q = Math.min(this.dpr, 1.5);
    this.paint.draw(this.world, this.view, Math.round(this.W * q), Math.round(this.H * q), q, Ink.lod(this.view.z));
    c.drawImage(this.paper, 0, 0, now.width, now.height);
    c.drawImage(this.inkCanvas, 0, 0);
    if (this.shift) {
      c.globalAlpha = Number(g.style.opacity) || 0;
      c.drawImage(g, 0, 0);
      c.globalAlpha = 1;
    }
    c.drawImage(this.top, 0, 0);
    if (now !== g) {
      g.width = now.width;
      g.height = now.height;
      g.getContext('2d')!.drawImage(now, 0, 0);
    }
    g.style.opacity = '1';
    this.leaving = this.doc;
  }
  private startShift(): void {
    const was = this.leaving;
    this.leaving = null;
    if (!was) return this.endShift();
    const mine = (this.shift = { ...shiftOf(was, this.doc), t: 0, view: { ...this.view }, was });
    void this.animate(mine.borders.length || mine.moving ? 900 : 600, (t) => {
      if (this.shift !== mine) return;
      const { x, y, z } = mine.view;
      if (t >= 1 || x !== this.view.x || y !== this.view.y || z !== this.view.z) return this.endShift();
      mine.t = t;
      this.ghost.style.opacity = String(1 - step(t, 0, 0.75));
    }, INOUT);
  }
  private endShift(): void {
    this.shift = null;
    this.ghost.style.opacity = '0';
    this.dirty.top = true;
  }
  private between(c: CanvasRenderingContext2D, s: NonNullable<MapEngine['shift']>): void {
    this.names(c, undefined, s.still);
    this.pins(c, s.still);
    if (s.fresh) {
      const w = document.createElement('canvas');
      w.width = this.top.width;
      w.height = this.top.height;
      const x = w.getContext('2d')!;
      x.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.names(x, undefined, s.fresh);
      this.pins(x, s.fresh);
      c.globalAlpha = step(s.t, 0.2, 1);
      c.drawImage(w, 0, 0, this.W, this.H);
      c.globalAlpha = 1;
    }
    if (s.moving) {
      const d = s.moving(s.t);
      this.names(c, undefined, d);
      this.pins(c, d);
    }
    if (this.bordersOn)
      for (const b of s.borders) {
        c.beginPath();
        b.at(s.t).forEach((q, i) => (i ? c.lineTo(...this.toScreen(...q)) : c.moveTo(...this.toScreen(...q))));
        c.closePath();
        c.lineJoin = 'round';
        c.strokeStyle = c.fillStyle = borderInk(styleOf(this.world.settings), b);
        const strong = 1 - step(s.t, 0.7, 1);
        c.globalAlpha = 0.14 * strong;
        c.fill();
        c.globalAlpha = 0.9 * strong;
        c.lineWidth = 3;
        c.stroke();
        c.globalAlpha = 1;
      }
  }

  /** Names of borders and places. `scale` is set when drawing the picture file. */
  private names(c: CanvasRenderingContext2D, scale?: number, doc: MapDoc = this.doc): void {
    this.labels = drawNames(c, {
      doc, view: this.view, W: this.W, H: this.H, fit: this.fit(), picked: scale ? null : this.altOn ? { id: this.altOn } : this.picked, spots: this.tool === 'places', borders: this.bordersOn, everyBorder: this.tool === 'borders', landOf: this.ink.landOf, scale,
    });
  }
  /** Notes that aren't on a named place; ones close together share a tag. */
  private pins(c: CanvasRenderingContext2D, doc: MapDoc = this.doc): void {
    this.pinSpots = [];
    const known = new Set(this.doc.places.map((p) => p.id));
    if (this.shift) for (const p of this.shift.was.places) known.add(p.id);
    const cells = new Map<string, { x: number; y: number; pins: MapPin[] }>();
    const size = this.view.z > 0.9 ? 18 : 34;
    for (const n of doc.notes) {
      if (n.place && known.has(n.place)) continue;
      const [x, y] = this.toScreen(n.x, n.y);
      if (x < -30 || y < -30 || x > this.W + 30 || y > this.H + 30) continue;
      const key = `${Math.round(x / size)}:${Math.round(y / size)}`;
      const cell = cells.get(key);
      if (cell) cell.pins.push(n);
      else cells.set(key, { x, y, pins: [n] });
    }
    for (const s of cells.values()) {
      this.pinSpots.push(s);
      const on = this.picked?.kind === 'pin' && s.pins.some((p) => p.id === this.picked!.id);
      if (on) {
        c.fillStyle = 'rgba(162,56,43,.25)';
        c.beginPath();
        c.arc(s.x, s.y, 17, 0, 7);
        c.fill();
      }
      tag(c, s.x, s.y, s.pins.length);
    }
  }

  private glass(c: CanvasRenderingContext2D, list: Marble[]): void {
    const k = this.view.z;
    for (const b of list) {
      if (b.a <= 0) continue;
      const [x, y] = this.toScreen(b.x, b.y);
      const r = b.r * k;
      const up = b.up * r;
      c.globalAlpha = 0.3 * b.a;
      c.fillStyle = '#2a1608';
      c.beginPath();
      c.ellipse(x + r * 0.35 + up * 0.5, y + r * 0.42 + up * 0.6, r * 1.02, r * 0.8, 0.5, 0, 7);
      c.fill();
    }
    for (const b of list) {
      if (b.a <= 0) continue;
      const [x, y] = this.toScreen(b.x, b.y);
      const r = b.r * k * (1 + b.up * 0.12) * 1.066;
      c.globalAlpha = b.a;
      c.save();
      c.translate(x, y - b.up * b.r * k);
      c.rotate(b.spin);
      c.drawImage(marble(b.c), -r, -r, r * 2, r * 2);
      c.restore();
    }
    c.globalAlpha = 1;
  }

  private cursor(c: CanvasRenderingContext2D, x: number, y: number): void {
    const { o, tool } = this;
    if (tool === 'land' || tool === 'paint' || tool === 'terrain' || (tool === 'water' && (o.water === 'lake' || o.water === 'swamp')) || (tool === 'stamps' && (o.stampMode === 'scatter' || o.stampMode === 'remove'))) {
      c.lineWidth = 4;
      c.strokeStyle = 'rgba(255,248,230,.8)';
      c.beginPath();
      c.arc(x, y, o.brush, 0, 7);
      c.stroke();
      c.lineWidth = 1.8;
      c.strokeStyle = '#2b1c10';
      c.stroke();
    } else if (tool === 'stamps' && o.stampMode === 'change') {
      return;
    } else if (tool === 'stamps' && !o.stamp.startsWith('@')) {
      if (this.gesture) return;
      c.globalAlpha = 0.75;
      stamps.draw(c, o.stamp, this.nextVariant, x, y, o.stampSize, this.dpr, this.doc.settings.km / this.view.z, styleOf(this.world.settings), this.stampHow);
      c.globalAlpha = 1;
    } else if (tool === 'marbles' && !this.throwing) {
      const n = Math.min(9, o.count);
      const w = this.W / this.view.z;
      for (let i = 0; i < n; i++) {
        const a = i * 2.4;
        const d = 6 + 5.2 * Math.sqrt(i) * (o.size / 60 + 0.5);
        const r = clamp(w * (0.008 + (0.012 * ((i * 7) % 5)) / 5) * (o.size / 50) * this.view.z, 5, 34);
        c.drawImage(marble(i % 6), x + Math.cos(a) * d * 2 - r, y + Math.sin(a) * d * 2 - r, r * 2, r * 2);
      }
    } else if (tool === 'notes' && o.note) tag(c, x, y, 1);
  }

  // ---- Opening maps, and the journey between them ----

  async open(path: string, view?: MapView2D | null): Promise<void> {
    const file = await acquireMap(path, this.hooks);
    if (this.dead) return releaseMap(path);
    this.show(file, view ?? undefined);
    this.ready = true;
    this.pick('look');
  }
  private show(file: MapFile, view?: MapView2D): void {
    this.stopListening();
    this.file = file;
    this.syncBorders();
    this.stopListening = file.listen((c) => this.heard(c));
    this.paint.all(file.world);
    this.ink.setMap(file.world);
    Object.assign(this.view, view ?? this.centre(file.world, this.fit(file.world)));
    if (view) this.hold();
    this.picked = this.card = this.routes = this.from = null;
    this.moved();
    this.emit();
  }
  /** The map changed: here, in another view, or on someone else's computer. */
  private heard(c: MapChange): void {
    if (c.time === 'leaving') return this.keepPicture();
    if (this.textTimer && c.time) this.textTimer = (clearTimeout(this.textTimer), 0);
    if (c.by !== this) {
      if (c.ground) this.paint.all(this.world);
      if (c.ink) this.ink.changed(c.areas);
    }
    if (this.picked && !this.find(this.picked)) this.picked = null;
    if (c.time) {
      this.card = null;
      this.startShift();
    } else if (this.shift) this.endShift();
    if (c.time && !c.ground) {
      // The ground is the same: only what lies on it is drawn again.
      this.dirty.ink ||= c.ink;
      this.redrawTop();
    } else this.moved();
    this.emit();
  }
  find(p: Picked): MapPlace | MapBorder | MapPin | MapText | MapStamp | undefined {
    if (!p) return undefined;
    if (p.kind === 'stamp') return this.doc.stamps.find((s) => s.id === p.id);
    if (p.kind === 'text') return this.doc.texts.find((t) => t.id === p.id);
    const list: ReadonlyArray<MapPlace | MapBorder | MapPin> = p.kind === 'place' ? this.doc.places : p.kind === 'border' ? this.doc.borders : this.doc.notes;
    return list.find((i) => i.id === p.id);
  }

  /** Zoom while one point of the map stays on its way to the middle of the screen. */
  private glide(a: MapView2D, b: MapView2D, t: number): void {
    const { W, H } = this;
    const z = Math.exp(Math.log(a.z) + (Math.log(b.z) - Math.log(a.z)) * t);
    const A = [a.x + W / 2 / a.z, a.y + H / 2 / a.z];
    const B = [b.x + W / 2 / b.z, b.y + H / 2 / b.z];
    const k = Math.abs(a.z - b.z) < 1e-9 ? t : clamp((1 / a.z - 1 / z) / (1 / a.z - 1 / b.z));
    const x = A[0] + (B[0] - A[0]) * k;
    const y = A[1] + (B[1] - A[1]) * k;
    Object.assign(this.view, { z, x: x - W / 2 / z, y: y - H / 2 / z });
    this.dirty.gl = this.dirty.ink = true;
  }
  private cover(v: number): void {
    this.veil.style.background = document.documentElement.dataset.appearance === 'eink' ? '' : groundOf(this.world.settings).veil;
    this.veil.style.opacity = String(v);
  }
  /** Draw the first picture of a map behind the veil, so it never appears half finished. */
  private async firstPicture(): Promise<void> {
    const start = performance.now();
    while (!this.dead && performance.now() - start < 900) {
      if (!this.ink.show(this.inkCanvas.getContext('2d')!, this.view, this.inkCanvas.width, this.inkCanvas.height, this.dpr, 24)) break;
      await sleep();
    }
  }

  /** Into the map behind a place: zoom to the point, fade out, and the next map fades in. */
  async travel(place: MapPlace): Promise<void> {
    if (!place.map || this.busy) return;
    if (this.trail.some((s) => s.path.toLowerCase() === place.map!.toLowerCase())) {
      // It leads back to a map we came through.
      return this.back(this.trail.findIndex((s) => s.path.toLowerCase() === place.map!.toLowerCase()));
    }
    if (!this.hooks.exists(place.map) || place.map.toLowerCase() === this.file.path.toLowerCase()) {
      this.say(`The map “${mapName(place.map)}” isn’t in this vault any more. Link another one under Places.`);
      return;
    }
    this.busy = true;
    this.closeCard();
    this.say('');
    const loading = acquireMap(place.map, this.hooks);
    loading.catch(() => undefined);
    const a = { ...this.view };
    const b = this.centre(this.world, clamp(this.view.z * 5, 1.5, 3), spotOf(place));
    const motion = motionAllowed();
    if (motion) await this.animate(1050, (t, r) => { this.glide(a, b, t); this.cover(step(r, 0.58, 1)); }, INOUT);
    this.cover(motion ? 1 : 0);
    let next: MapFile;
    try {
      next = await loading;
    } catch (err) {
      this.cover(0);
      Object.assign(this.view, a);
      this.busy = false;
      this.moved();
      this.say(err instanceof Error ? err.message : 'That map can’t be opened.');
      return;
    }
    if (this.dead) return releaseMap(place.map);
    this.trail = [...this.trail, { path: this.file.path, view: a, close: b }];
    const world = next.world;
    this.show(next, motion ? this.centre(world, this.fit(world) * 1.35) : undefined);
    await this.firstPicture();
    if (this.dead) return;
    const d = this.centre(world, this.fit(world));
    if (motion) {
      const c = { ...this.view };
      await this.animate(900, (t, r) => { this.glide(c, d, t); this.cover(1 - step(r, 0, 0.6)); }, (t) => 1 - (1 - t) ** 3);
    }
    this.arrive(d);
  }
  /** Out again, to a map we came through. */
  async back(i = this.trail.length - 1): Promise<void> {
    const stop = this.trail[i];
    if (!stop || this.busy) return;
    this.busy = true;
    this.closeCard();
    this.say('');
    const left = [...this.trail.slice(i + 1).map((s) => s.path), this.file.path];
    const motion = motionAllowed();
    if (motion) {
      const a = { ...this.view };
      const b = this.centre(this.world, this.fit() * 0.8);
      await this.animate(520, (t, r) => { this.glide(a, b, t); this.cover(step(r, 0.2, 1)); }, (t) => t * t);
      this.cover(1);
    }
    const file = await acquireMap(stop.path, this.hooks);
    releaseMap(stop.path); // The trail had its own hold on it.
    if (this.dead) return;
    this.trail = this.trail.slice(0, i);
    this.show(file, motion ? stop.close : stop.view);
    for (const p of left) releaseMap(p);
    await this.firstPicture();
    if (this.dead) return;
    if (motion) await this.animate(1000, (t, r) => { this.glide(stop.close, stop.view, t); this.cover(1 - step(r, 0, 0.45)); }, INOUT);
    this.arrive(stop.view);
  }
  private arrive(view: MapView2D): void {
    Object.assign(this.view, view);
    this.hold();
    this.cover(0);
    this.busy = false;
    this.pick('look');
    this.moved();
    this.hooks.onTravel(this.trail, this.file.path);
  }

  // ---- Tools ----

  pick(t: Tool): void {
    if (this.busy || !this.file) return;
    this.endText();
    const tool = this.hooks.readOnly && t !== 'look' ? 'look' : t;
    const whole = this.isWhole();
    if (tool !== 'look') this.setup = false;
    this.tool = tool;
    this.syncBorders();
    if (whole) Object.assign(this.view, this.centre(this.world, this.fit()));
    this.from = this.routes = null;
    if (tool !== 'places' && this.picked?.kind === 'place') this.picked = null;
    if (tool !== 'borders' && this.picked?.kind === 'border') this.picked = null;
    if (tool !== 'notes' && this.picked?.kind === 'pin') this.picked = null;
    if (tool !== 'text' && this.picked?.kind === 'text') this.picked = null;
    if (tool !== 'stamps' && this.picked?.kind === 'stamp') this.picked = null;
    this.card = null;
    this.top.style.cursor = tool === 'look' ? 'grab' : 'crosshair';
    this.moved();
    this.say(TIPS[tool]);
  }
  choose(p: Picked): void {
    if (p?.kind !== 'border' || !this.picked || this.picked.id !== p.id) this.o.borderDraw = 'new';
    this.picked = p;
    this.redrawTop();
    this.emit();
  }
  closeCard(): void {
    if (!this.card) return;
    this.card = null;
    this.emit();
  }
  private openCard(card: NonNullable<Card>): void {
    this.card = card;
    this.emit();
  }

  undo(): void {
    if (this.busy || this.throwing) return;
    this.endText();
    this.from = this.routes = null;
    this.card = null;
    this.file.undo();
  }
  redo(): void {
    if (this.busy || this.throwing) return;
    this.endText();
    this.card = null;
    this.file.redo();
  }
  /** One change to the lists or settings, with its own undo step. */
  edit(change: () => void, redraw = true, sameLand = false): void {
    if (this.hooks.readOnly) return;
    this.endText();
    this.file.begin();
    change();
    if (redraw) {
      this.world.blocks();
      this.ink.changed(undefined, sameLand);
    }
    this.file.end(this);
  }

  // Marbles

  get canThrowAgain(): boolean {
    return this.last !== null && this.last.file === this.file && this.last.step !== null && this.last.step === this.file.lastStep && !this.throwing;
  }
  get thrown(): boolean {
    return this.throwing !== null;
  }
  throwAgain(): void {
    const l = this.last;
    if (!l || !this.canThrowAgain) return;
    this.file.undo();
    this.file.dropRedo();
    this.toss(l.at, l.v);
  }
  toss(at: Pt, v: Pt): void {
    if (this.throwing) return;
    const { o, file } = this;
    file.begin(true);
    const w = this.W / this.view.z;
    const burst = w * (0.05 + (o.spread / 100) * 0.34);
    const m: Marble[] = [];
    const r = Math.random;
    for (let i = 0; i < o.count; i++) {
      const a = r() * 6.283;
      const d = Math.sqrt(r()) * w * 0.012;
      const s = burst * (0.25 + 1.1 * r());
      m.push({
        x: at[0] + Math.cos(a) * d, y: at[1] + Math.sin(a) * d, r: w * (0.007 + 0.021 * r() ** 2.1) * (o.size / 50),
        vx: v[0] * (0.55 + 0.7 * r()) + Math.cos(a) * s * 2, vy: v[1] * (0.55 + 0.7 * r()) + Math.sin(a) * s * 1.7,
        up: 0.3, vu: 5 + 4 * r(), spin: r() * 6, c: Math.floor(r() * 6), a: 1, g: 0,
      });
    }
    const T = (this.throwing = { m, t: 0, phase: 'roll' as 'roll' | 'spread', n: 0, fresh: this.world.empty });
    this.last = { at, v, step: null, file };
    this.closeCard();
    this.say('');
    let then = performance.now();
    const rush = !motionAllowed();
    this.runs.add((now) => {
      const dt = clamp((now - then) / 1000, 0.001, 0.05);
      then = now;
      T.t += dt;
      const world = this.world;
      if (T.phase === 'roll') {
        for (let n = rush ? 90 : 1; n--; ) rollMarbles(m, dt, world.w, world.h);
        if (rush || T.t > 2.6 || (T.t > 0.6 && m.every((b) => Math.hypot(b.vx, b.vy) < w * 0.012))) {
          T.phase = 'spread';
          T.t = 0;
        }
      } else {
        // Paint runs out from every marble, one after the other.
        m.forEach((b, i) => {
          const t = rush ? 1 : clamp((T.t - i * 0.018) / 0.95);
          const g = 1 - (1 - t) ** 3;
          const k = g - b.g;
          b.g = g;
          b.a = 1 - step(t, 0.35, 0.95);
          if (k > 0) world.shape(...world.pour([[b.x, b.y, b.r]], k));
        });
        this.paint.land(world);
        if (++T.n % 3 === 0) {
          world.tide();
          this.paint.coast(world);
        }
        this.dirty.gl = true;
        if (m.every((b) => b.g >= 1)) {
          this.landed(T.fresh);
          return false;
        }
      }
      this.dirty.top = true;
      return true;
    });
    this.ask();
    this.emit();
  }
  private landed(fresh: boolean): void {
    this.throwing = null;
    this.file.settle({ raised: true });
    this.paint.all(this.world);
    this.ink.changed();
    this.file.end(this);
    if (this.last) this.last.step = this.file.lastStep;
    if (fresh && motionAllowed()) {
      this.paint.glow = 0;
      this.inkCanvas.style.opacity = '0';
      void this.animate(1000, (t) => {
        this.paint.glow = t;
        this.inkCanvas.style.opacity = String(step(t, 0.25, 1));
        this.dirty.gl = true;
      });
    }
    this.moved();
    this.emit();
  }
  /** Blank paper. */
  clear(): void {
    if (this.throwing || this.hooks.readOnly) return;
    this.file.begin(true);
    this.world.base.fill(0);
    this.world.paint.fill(0);
    this.world.elev.fill(0);
    this.file.set({ stamps: [], roads: [], rivers: [], places: [], borders: [], ink: [], notes: [], texts: [] });
    this.world.shape();
    this.world.settle();
    this.paint.all(this.world);
    this.ink.changed();
    this.file.end(this);
    this.picked = null;
    this.moved();
    this.say('Blank paper. Undo brings the map back.');
  }

  // Land and paint

  private brushTo(x: number, y: number): void {
    const s = this.stroke!;
    const p = this.toMap(x, y);
    const r = this.o.brush / this.view.z;
    const a = s.at ?? p;
    const n = Math.max(1, Math.ceil(Math.hypot(p[0] - a[0], p[1] - a[1]) / (r * 0.3)));
    for (let i = 1; i <= n; i++) {
      const q: Pt = [a[0] + ((p[0] - a[0]) * i) / n, a[1] + ((p[1] - a[1]) * i) / n];
      const { o, world } = this;
      if (this.tool === 'land') world.dig(q[0], q[1], r, o.raise, o.landShape);
      else if (this.tool === 'terrain') world.sculpt(q[0], q[1], r, o.terrain, 0.25 + o.force / 66, 0.12 + (o.level / 100) * 1.3, o.terrainShape);
      else if (this.tool === 'water') {
        if (o.water === 'lake') world.dig(q[0], q[1], r, false, o.landShape);
        else world.brush(q[0], q[1], r, 'swamp', o.paintShape);
      } else world.brush(q[0], q[1], r, o.paint === 'bare' ? null : o.paint, o.paintShape);
      s.box = [Math.min(s.box[0], q[0] - r), Math.min(s.box[1], q[1] - r), Math.max(s.box[2], q[0] + r), Math.max(s.box[3], q[1] + r)];
    }
    s.at = p;
    if (s.wait) return;
    s.wait = true;
    this.runs.add(() => {
      if (this.stroke !== s) return false;
      s.wait = false;
      if (this.sinks) this.paint.land(this.world);
      else {
        if (this.tool === 'terrain') this.paint.height(this.world);
        this.paint.colours(this.world);
        this.ink.dirty(...s.box);
        s.box = [1e9, 1e9, -1e9, -1e9];
        this.dirty.ink = true;
      }
      this.dirty.gl = true;
      return false;
    });
    this.ask();
  }

  private get brushes(): boolean {
    return this.tool === 'land' || this.tool === 'paint' || this.tool === 'terrain' || (this.tool === 'water' && (this.o.water === 'lake' || this.o.water === 'swamp'));
  }
  /** The brush in hand changes where land is, not only how it looks. */
  private get sinks(): boolean {
    return this.tool === 'land' || (this.tool === 'water' && this.o.water === 'lake');
  }

  // Stamps

  private near(x: number, y: number, r: number): boolean {
    return this.stroke!.list.some((s) => Math.abs(s.x - x) < r && Math.abs(s.y - y) * 1.7 < r);
  }
  /** How new stamps look. */
  private get stampHow(): Pick<MapStamp, 'f' | 'c' | 'a'> {
    const { stampFlip: f, stampTint: c, stampTurn: a } = this.o;
    return isNotation(this.o.stamp) ? {} : { ...(f ? { f } : {}), ...(c ? { c } : {}), ...(a ? { a } : {}) };
  }
  private addStamp(n: string, x: number, y: number, z: number, v = Math.floor(Math.random() * 6)): void {
    const s: MapStamp = { id: newMapId(), n, x, y, z, v, ...this.stampHow };
    if (z * this.view.z > 60 && packOf(n) && ['Keep', 'Church', 'Small castle', 'Monastery', 'Hill fort', 'Stepped temple', 'Temple', 'Pagoda'].includes(n)) s.big = true;
    this.stroke!.list.push(s);
    this.ink.insert(s);
    const [side, up, below] = isNotation(n) ? notationReach(n, z, this.doc.settings.km) : [z * 1.4, z * 1.8, z * 0.6];
    this.ink.dirty(x - side, y - up, x + side, y + below);
    this.dirty.ink = true;
    this.ask();
  }
  private stampAt(x: number, y: number, first: boolean): void {
    const { o, world, view } = this;
    const s = this.stroke!;
    const p = this.toMap(x, y);
    const z = o.stampSize / view.z;
    if (o.stampMode === 'remove') {
      const r = o.brush / view.z;
      const left = s.list.filter((q) => Math.hypot(q.x - p[0], q.y - q.z * 0.35 - p[1]) > r);
      if (left.length !== s.list.length) {
        const kept = new Set(left);
        const wide = s.list.some((q) => isNotation(q.n) && !kept.has(q));
        s.list = left;
        this.file.set({ stamps: left });
        this.ink.sort();
        if (wide) this.ink.dirty();
        else this.ink.dirty(p[0] - r * 2, p[1] - r * 2, p[0] + r * 2, p[1] + r * 2);
        this.dirty.ink = true;
        this.ask();
      }
      return;
    }
    if (o.stamp.startsWith('@')) {
      if (!first) return;
      const found = settlement(o.stamp.slice(1) as Settlement, p[0], p[1], z * 0.8, world.landAt(...p), (n) => stamps.has(n), Math.floor(Math.random() * 1e9), newMapId);
      const dry = found.filter((q) => world.isLand(q.x, q.y));
      if (!dry.length) return this.say('There is only water here. Settlements need land.');
      s.list.push(...dry);
      for (const q of dry) this.ink.insert(q);
      this.ink.dirty();
      this.dirty.ink = true;
      return this.ask();
    }
    const afloat = AFLOAT.test(o.stamp);
    if (o.stampMode === 'one') {
      if (!first) return;
      this.addStamp(o.stamp, p[0], p[1], z, this.nextVariant);
      this.nextVariant = Math.floor(Math.random() * 6);
      return;
    }
    if (o.stampMode === 'scatter') {
      const r = o.brush / view.z;
      const g = z * (0.6 + o.gap / 50);
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * 6.283;
        const d = r * Math.sqrt(Math.random());
        const X = p[0] + Math.cos(a) * d;
        const Y = p[1] + Math.sin(a) * d;
        const k = world.index(X, Y);
        if (k < 0 || afloat === world.isLand(X, Y) || (!afloat && world.blocked(k) && !s.set.has(k)) || this.near(X, Y, g)) continue;
        this.addStamp(o.stamp, X, Y, z * (0.88 + 0.24 * Math.random()));
        s.set.add(k);
      }
      return;
    }
    // Along a road.
    let best: { road: MapRoad; d: number } | null = null;
    for (const r of world.roads) {
      if (r.k === 'sea' || r.k === 'wall') continue;
      for (const q of r.p) {
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]) * view.z;
        if (d < (best?.d ?? 90)) best = { road: r, d };
      }
    }
    if (!best) return this.say('Drag along a road. There is none here.');
    const line = resample(best.road.p, Math.max(6, z * 0.3));
    const g = z * (0.75 + o.gap / 90);
    const w = 6 * world.sym;
    for (let i = 1; i < line.length - 1; i++) {
      const q = line[i];
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 46 / view.z) continue;
      const a = line[i - 1];
      const b = line[i + 1];
      const flat = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) * 0.8;
      for (const side of [-1, 1]) {
        const X = q[0] + (flat ? 0 : side * (w + z * 0.68));
        const Y = q[1] + (flat ? (side < 0 ? -w - z * 0.12 : w + z * 0.82) : z * 0.2);
        if (!world.isLand(X, Y) || this.near(X, Y, g)) continue;
        const homes = ['Cottage', 'Timber house', 'Town house', 'Cottage'].filter((n) => stamps.has(n));
        this.addStamp(o.stamp === 'Cottage' ? homes[Math.floor(Math.random() * homes.length)] : o.stamp, X, Y, z * (0.94 + 0.12 * Math.random()));
      }
    }
  }

  get chosenStamp(): MapStamp | undefined {
    const p = this.picked;
    return p?.kind === 'stamp' ? this.doc.stamps.find((s) => s.id === p.id) : undefined;
  }
  /** Room a stamp takes, seen from its foot. */
  private frameOf(s: MapStamp): Box {
    if (isNotation(s.n)) {
      const [side, up, down] = notationReach(s.n, s.z, this.doc.settings.km);
      return [-side, -up, 2 * side, up + down];
    }
    return stamps.frame(s.n, s.v, s.z);
  }
  private stampUnder(x: number, y: number): MapStamp | null {
    const [X, Y] = this.toMap(x, y);
    const slack = 5 / this.view.z;
    let best: MapStamp | null = null;
    for (const s of this.doc.stamps) {
      if (Math.abs(s.x - X) > s.z * 8 + slack || (best && s.y < best.y)) continue;
      const [l, t, w, h] = this.frameOf(s);
      if (X > s.x + l - slack && X < s.x + l + w + slack && Y > s.y + t - slack && Y < s.y + t + h + slack) best = s;
    }
    return best;
  }
  /** Change a stamp, while a slider moves or it is dragged: one step to undo. */
  updateStamp(id: string, change: Partial<MapStamp>, dragging = false): void {
    const was = this.doc.stamps.find((s) => s.id === id);
    if (!was || this.hooks.readOnly) return;
    if (!dragging) {
      if (!this.textTimer) this.file.begin();
      clearTimeout(this.textTimer);
      this.textTimer = window.setTimeout(() => this.endText(), 700);
    }
    const now: MapStamp = { ...was, ...change };
    for (const k of ['f', 'c', 'a'] as const) if (!now[k]) delete now[k];
    this.file.set({ stamps: this.doc.stamps.map((s) => (s === was ? now : s)) });
    this.ink.sort();
    for (const s of [was, now]) {
      const [l, t, w, h] = this.frameOf(s);
      const r = Math.max(w, h);
      this.ink.dirty(s.x + l - r / 2, s.y + t - r / 2, s.x + l + w + r / 2, s.y + t + h + r / 2);
    }
    this.dirty.ink = true;
    this.redrawTop();
    if (!dragging) this.emit();
  }
  removeStamp(id: string): void {
    this.picked = null;
    this.edit(() => this.file.set({ stamps: this.doc.stamps.filter((s) => s.id !== id) }));
    this.moved();
  }
  copyStamp(id: string): void {
    const was = this.doc.stamps.find((s) => s.id === id);
    if (!was) return;
    const { mod: _mod, ...rest } = was;
    const s: MapStamp = { ...rest, id: newMapId(), x: was.x + was.z * 0.9, y: was.y + was.z * 0.25 };
    this.edit(() => this.file.set({ stamps: [...this.doc.stamps, s] }));
    this.moved();
    this.choose({ kind: 'stamp', id: s.id });
  }
  private markStamp(c: CanvasRenderingContext2D, s: MapStamp): void {
    const [l, t, w, h] = this.frameOf(s).map((v) => v * this.view.z);
    const [x, y] = this.toScreen(s.x, s.y);
    c.save();
    c.translate(x, y);
    if (s.a && !isNotation(s.n)) {
      c.translate(0, t + h / 2);
      c.rotate((s.a * Math.PI) / 180);
      c.translate(0, -t - h / 2);
    }
    for (const [color, width] of [['rgba(255,248,230,.9)', 4], ['#2b1c10', 1.6]] as const) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      c.roundRect(l - 6, t - 6, w + 12, h + 12, 6);
      c.stroke();
    }
    c.restore();
  }

  // Water

  /** A change to the ground that isn't a brush stroke. */
  private work(change: () => void): void {
    if (this.hooks.readOnly) return;
    this.file.begin(true);
    change();
    this.world.blocks();
    this.paint.all(this.world);
    this.ink.changed();
    this.file.end(this);
    this.moved();
  }
  private riverAt(x: number, y: number): MapRiver | null {
    let best: MapRiver | null = null;
    let near = 14;
    for (const r of this.doc.rivers)
      for (const q of resample(r.p, 12)) {
        const s = this.toScreen(q[0], q[1]);
        const d = Math.hypot(s[0] - x, s[1] - y) - q[2] * this.view.z;
        if (d < near) {
          near = d;
          best = r;
        }
      }
    return best;
  }
  private waterClick(x: number, y: number): void {
    if (this.o.water === 'remove') {
      const r = this.riverAt(x, y);
      if (!r) return this.say('Click on a river to remove it.');
      return this.edit(() => this.file.set({ rivers: this.doc.rivers.filter((q) => q !== r) }));
    }
    const at = this.toMap(x, y);
    const river = this.world.spring(at[0], at[1], newMapId());
    if (!river) return this.say('A spring needs land.');
    this.work(() => {
      this.world.markLine(river.p);
      this.file.set({ rivers: this.world.reflow([...this.doc.rivers, river]) });
    });
    if (!this.doc.rivers.some((q) => q.id === river.id)) this.say('Water is right here already. Try a spot further up.');
  }
  /** Rivers that form by themselves: on for the whole map, or none. */
  naturalRivers(on: boolean): void {
    this.work(() => {
      this.file.set({ settings: { ...this.doc.settings, water: on } });
      if (on) this.world.markAll();
      this.file.set({ rivers: on ? this.world.reflow(this.doc.rivers) : this.doc.rivers.filter((r) => r.k !== 'auto') });
    });
  }

  // Roads

  private snap(x: number, y: number): Pt {
    let best: Pt | null = null;
    let near = 22;
    for (const p of this.doc.places) {
      const s = this.toScreen(...spotOf(p));
      const d = Math.hypot(s[0] - x, s[1] - y) - 14;
      if (d < near) {
        near = d;
        best = [...spotOf(p)];
      }
    }
    if (best) return best;
    near = 16;
    for (const r of this.doc.roads)
      if (r.k !== 'wall')
        for (const q of r.p) {
          const s = this.toScreen(q[0], q[1]);
          const d = Math.hypot(s[0] - x, s[1] - y);
          if (d < near) {
            near = d;
            best = [q[0], q[1]];
          }
        }
    return best ?? this.toMap(x, y);
  }
  private drawRoute(c: CanvasRenderingContext2D): void {
    const dot = (p: Pt) => {
      c.fillStyle = RED;
      c.strokeStyle = '#f8eed8';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(...this.toScreen(...p), 9, 0, 7);
      c.fill();
      c.stroke();
    };
    const r = this.routes;
    if (r) {
      for (const [w, on] of r.list.map((w, i) => [w, i === r.on] as const).sort((a, b) => Number(a[1]) - Number(b[1]))) {
        const path = () => {
          c.beginPath();
          w.p.forEach((q, i) => (i ? c.lineTo(...this.toScreen(q[0], q[1])) : c.moveTo(...this.toScreen(q[0], q[1]))));
          c.stroke();
        };
        c.lineCap = c.lineJoin = 'round';
        c.strokeStyle = '#f8eed8';
        c.lineWidth = on ? 9 : 5;
        path();
        c.strokeStyle = RED;
        c.lineWidth = on ? 4.5 : 2.4;
        c.setLineDash(on ? [] : [2, 7]);
        path();
        c.setLineDash([]);
      }
      dot(r.to);
    } else if (this.from && this.pointer) {
      c.strokeStyle = RED;
      c.lineWidth = 2;
      c.setLineDash([4, 7]);
      c.beginPath();
      c.moveTo(...this.toScreen(...this.from));
      c.lineTo(this.pointer.x, this.pointer.y);
      c.stroke();
      c.setLineDash([]);
    }
    if (this.from) dot(this.from);
  }
  private roadClick(x: number, y: number): void {
    const { o } = this;
    if (o.roadMode === 'remove') {
      let best: MapRoad | null = null;
      let near = 16;
      for (const r of this.doc.roads)
        for (const q of resample(r.p, 12)) {
          const s = this.toScreen(q[0], q[1]);
          const d = Math.hypot(s[0] - x, s[1] - y);
          if (d < near) {
            near = d;
            best = r;
          }
        }
      if (!best) return this.say('Click on a road to remove it.');
      return this.edit(() => this.file.set({ roads: this.doc.roads.filter((r) => r !== best) }));
    }
    const p = this.snap(x, y);
    const sea = o.road === 'sea';
    if (!this.from || this.routes) {
      this.from = p;
      this.routes = null;
      this.redrawTop();
      return this.say('Now click where it ends.');
    }
    if (Math.hypot(p[0] - this.from[0], p[1] - this.from[1]) < 20) return;
    const easy = this.world.route(this.from, p, { sea });
    if (!easy || (easy.wet && !sea)) return this.say(sea ? 'There is no way there by sea.' : 'There is water in between. Pick a place on the same land, or use a sea route.');
    const list = [easy];
    const direct = sea ? null : this.world.route(this.from, p, { easy: false });
    if (direct && !direct.wet) {
      let far = 0;
      for (const q of direct.p) far = Math.max(far, Math.min(...easy.p.map((s) => Math.hypot(q[0] - s[0], q[1] - s[1]))));
      if (far > 55 * this.world.sym) list.push(direct);
    }
    this.routes = { list, on: 0, to: p };
    this.redrawTop();
    this.say('');
  }
  chooseRoute(i: number): void {
    if (this.routes) this.routes = { ...this.routes, on: i };
    this.redrawTop();
    this.emit();
  }
  buildRoad(): void {
    const r = this.routes;
    if (!r) return;
    const kind = this.o.road;
    const other = this.doc.roads.filter((q) => q.k !== 'sea' && q.k !== 'wall').flatMap((q) => resample(q.p, 12));
    const met = (q: number[]) => other.some((s) => Math.abs(s[0] - q[0]) < 11 && Math.abs(s[1] - q[1]) < 11);
    // Where a road is there already, the new one joins it.
    const parts: number[][][] = [];
    let run: number[][] = [];
    let before: number[] | null = null;
    for (const q of r.list[r.on].p) {
      if (kind !== 'sea' && met(q)) {
        if (run.length) {
          run.push(q);
          parts.push(run);
          run = [];
        }
        before = q;
      } else {
        if (!run.length && before) run.push(before);
        run.push(q);
      }
    }
    if (run.length) parts.push(run);
    const made = parts.filter((q) => q.length > 3).map((q): MapRoad => ({ id: newMapId(), k: kind, p: simplify(q, 0.8) }));
    this.from = this.routes = null;
    this.edit(() => this.file.set({ roads: [...this.doc.roads, ...made] }));
    this.say(made.length ? 'Built. Click for the next road.' : 'There is a road here already.');
  }

  // Places, borders and notes

  private hit(x: number, y: number): Hit | null {
    // The borders tool only takes hold of the names of borders, also where they lie under others.
    const l = this.labels.find(({ b, hit }) => (this.tool !== 'borders' || hit.kind === 'border') && x > b[0] - 4 && x < b[0] + b[2] + 4 && y > b[1] - 4 && y < b[1] + b[3] + 6);
    if (this.tool === 'borders') return l?.hit ?? null;
    if (l && l.hit.kind !== 'border') return l.hit;
    let near = 17;
    let best: MapPin[] | null = null;
    for (const s of this.pinSpots) {
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < near) {
        near = d;
        best = s.pins;
      }
    }
    if (best) return { kind: 'pins', pins: best };
    const p = this.placeNear(x, y, this.tool === 'look' ? (q) => Boolean(q.map) : undefined);
    if (p) return { kind: 'place', place: p };
    return l?.hit ?? null;
  }
  /** The place whose spot is under the pointer. */
  private placeNear(x: number, y: number, ok: (p: MapPlace) => boolean = () => true): MapPlace | null {
    let best: MapPlace | null = null;
    let near = Infinity;
    const reach = 34 * clamp(this.view.z * 2.2, 0.6, 3);
    for (const p of this.doc.places) {
      if (!ok(p)) continue;
      const s = this.toScreen(...spotOf(p));
      const d = Math.hypot(s[0] - x, s[1] - y);
      if (d < reach && d < near) {
        near = d;
        best = p;
      }
    }
    return best;
  }

  addPlace(name: string, at: Pt, r = 2): MapPlace {
    const place: MapPlace = { id: newMapId(), name, x: at[0], y: at[1], r };
    this.edit(() => this.file.set({ places: [...this.doc.places, place] }), false);
    return place;
  }
  updatePlace(id: string, change: Partial<MapPlace>): void {
    this.edit(() => this.file.set({ places: this.doc.places.map((p) => (p.id === id ? { ...p, ...change } : p)) }), false);
  }
  removePlace(id: string): void {
    this.picked = null;
    this.edit(() => this.file.set({ places: this.doc.places.filter((p) => p.id !== id), notes: this.doc.notes.map((n) => (n.place === id ? withoutPlace(n) : n)) }), false);
  }
  updateBorder(id: string, change: Partial<MapBorder>): void {
    this.edit(() => this.file.set({ borders: this.doc.borders.map((b) => (b.id === id ? { ...b, ...change } : b)) }), true, true);
  }
  private readonly dry = (x: number, y: number): boolean => this.world.isLand(x, y);
  /** The outline, up to the coast and to these borders. */
  private fitted(line: number[][] | Shape, coast: boolean, others: readonly MapBorder[], reach = this.world.w / 110): Shape | null {
    return fitBorder(line, { isLand: this.dry, coast, others, reach });
  }
  /** A border with another outline; its name stays where it was put, as long as that is inside. */
  private reshaped(b: MapBorder, shape: Shape): MapBorder {
    const { more: _more, at, ...rest } = b;
    return { ...rest, ...shape, ...(at && insideBorder(shape, ...at) ? { at } : {}) };
  }
  borderCoast(b: MapBorder, on: boolean): void {
    if (!on) return this.updateBorder(b.id, { coast: undefined });
    const shape = this.fitted(b, true, this.doc.borders.filter((q) => q.id !== b.id));
    this.edit(() => this.file.set({ borders: this.doc.borders.map((q) => (q.id === b.id ? { ...(shape ? this.reshaped(b, shape) : b), coast: true } : q)) }), true, true);
  }
  /** Every border that still ends at the water, largest first. */
  allToCoast(): void {
    const list = this.doc.borders.filter((b) => !b.coast).sort((a, b) => borderArea(b) - borderArea(a));
    let all = this.doc.borders;
    for (const b of list) {
      const shape = this.fitted(b, true, all.filter((q) => q.id !== b.id));
      all = all.map((q) => (q.id === b.id ? { ...(shape ? this.reshaped(b, shape) : b), coast: true } : q));
    }
    this.edit(() => this.file.set({ borders: all }), true, true);
  }
  /** With the wash inside or without, for every border. */
  shadeAll(on: boolean): void {
    this.edit(() => this.file.set({ borders: this.doc.borders.map(({ plain: _plain, ...b }) => (on ? b : { ...b, plain: true })) }), true, true);
  }

  // Changing the shape of a border (0.40)

  /** The border that Alt was pressed over. */
  altOn: string | null = null;
  private focusOn(b: MapBorder | null): void {
    this.altOn = b?.id ?? null;
    if (b) this.say(`${b.name}: drag with the left mouse button to add land, with the right one to take it away.`);
    this.redrawTop();
    this.emit();
  }
  /** The smallest border at this point, or the chosen one when it is there too. */
  private borderUnder(x: number, y: number): MapBorder | null {
    const all = bordersAt(this.doc.borders, ...this.toMap(x, y));
    return all.find((b) => this.picked?.kind === 'border' && b.id === this.picked.id) ?? all.pop() ?? null;
  }
  private startShape(e: PointerEvent, base: Gesture, p: { x: number; y: number }): boolean {
    let shape: Gesture['shape'];
    if (e.altKey && (e.button === 0 || e.button === 2)) {
      if (!this.altOn) this.focusOn(this.borderUnder(p.x, p.y));
      if (!this.altOn) {
        this.say('Hold Alt while the pointer is on the border you want to change.');
        this.gesture = { ...base, kind: 'borders' };
        return true;
      }
      shape = { id: this.altOn, how: e.button === 0 ? 'add' : 'cut' };
    } else if (e.button === 0 && this.o.borderDraw !== 'new' && this.picked?.kind === 'border' && this.hit(p.x, p.y)?.kind !== 'border') shape = { id: this.picked.id, how: this.o.borderDraw };
    if (!shape) return false;
    this.endText();
    this.gesture = { ...base, kind: 'borders', shape };
    const at = this.toMap(p.x, p.y);
    this.edgeLines = null;
    this.live = [this.edgeNear(at) ?? at];
    return true;
  }
  private endShape({ id, how }: NonNullable<Gesture['shape']>): void {
    const l = this.live!;
    this.live = null;
    const b = this.doc.borders.find((q) => q.id === id);
    if (!b || l.length < 3) return;
    const z = Math.max(this.view.z, this.fit());
    const p = simplify(resample(chaikin(relax(l, 2), 2), 5 / z), 0.6 / z);
    if (polygonArea(p) * z ** 2 < 120) return this.say('Draw around the land you mean and let go near where you started.');
    const out = reshapeBorder(b, p, how, { isLand: this.dry, others: this.doc.borders, reach: 12 / z });
    if (!out.size) return this.say(how === 'add' ? `${b.name} already covers this area.` : `${b.name} doesn’t reach there.`);
    if (out.get(id) === null) return this.say(`Nothing would be left of ${b.name}. To remove it, choose it and press Delete.`);
    this.edit(() => this.file.set({ borders: this.doc.borders.map((q) => { const s = out.get(q.id); return s ? this.reshaped(q, s) : q; }) }), true, true);
    const others = this.doc.borders.filter((q) => q.id !== id && out.has(q.id)).map((q) => q.name);
    if (others.length) this.say(`Also changed: ${others.slice(0, 4).join(', ')}${others.length > 4 ? ` and ${others.length - 4} more` : ''}.`);
  }
  removeBorder(id: string): void {
    this.picked = null;
    this.card = null;
    this.edit(() => this.file.set({ borders: this.doc.borders.filter((b) => b.id !== id) }), true, true);
  }

  // Text

  get chosenText(): MapText | undefined {
    const p = this.picked;
    return p?.kind === 'text' ? this.doc.texts.find((t) => t.id === p.id) : undefined;
  }
  private textTimer = 0;
  /** Change a text while typing or moving a slider: one step to undo, and saved when there is a pause. */
  updateText(id: string, change: Partial<MapText>): void {
    if (this.hooks.readOnly) return;
    if (!this.textTimer) this.file.begin();
    clearTimeout(this.textTimer);
    this.textTimer = window.setTimeout(() => this.endText(), 700);
    this.setText(id, change);
    const { id: _id, mod: _mod, t: _t, x: _x, y: _y, z, a: _a, ...look } = this.doc.texts.find((t) => t.id === id) ?? ({} as MapText);
    this.o.text = look;
    if (change.z && z) this.o.textSize = clamp(z * this.view.z, 12, 240);
    this.emit();
  }
  private setText(id: string, change: Partial<MapText>): void {
    this.file.set({ texts: this.doc.texts.map((t) => (t.id === id ? { ...t, ...change } : t)) });
    this.redrawTop();
  }
  endText(): void {
    if (!this.textTimer) return;
    clearTimeout(this.textTimer);
    this.textTimer = 0;
    if (this.picked?.kind === 'stamp') this.world.blocks();
    this.file.end(this);
  }
  /** A style's size, smaller in a small window. */
  styleSize(px: number): number {
    return Math.round(px * clamp((this.W - this.side()) / 1150, 0.45, 1));
  }
  addText(at: Pt, t = 'New text'): void {
    if (at[0] < 0 || at[1] < 0 || at[0] > this.world.w || at[1] > this.world.h) return this.say('That is outside the map.');
    const text: MapText = { ...TEXT_DEFAULT, ...this.o.text, id: newMapId(), t, x: at[0], y: at[1], z: this.o.textSize / this.view.z };
    this.edit(() => this.file.set({ texts: [...this.doc.texts, text] }), false);
    this.choose({ kind: 'text', id: text.id });
  }
  /** A copy a little below, chosen. */
  copyText(id: string): void {
    const was = this.doc.texts.find((t) => t.id === id);
    if (!was) return;
    const { mod: _mod, ...rest } = was;
    const text: MapText = { ...rest, id: newMapId(), y: was.y + was.z * 1.4 };
    this.edit(() => this.file.set({ texts: [...this.doc.texts, text] }), false);
    this.choose({ kind: 'text', id: text.id });
  }
  removeText(id: string): void {
    this.picked = null;
    this.edit(() => this.file.set({ texts: this.doc.texts.filter((t) => t.id !== id) }), false);
    this.redrawTop();
    this.emit();
  }
  private handleAt(x: number, y: number): Handle | null {
    const t = this.chosenText;
    if (!t) return null;
    const [u, v] = toText(t, ...this.toMap(x, y));
    let best: Handle | null = null;
    let near = 15 / this.view.z;
    for (const h of handlesOf(t, this.view.z)) {
      const d = Math.hypot(h.u - u, h.v - v);
      if (d < near) (near = d), (best = h.kind);
    }
    return best;
  }
  private dragHandle(h: NonNullable<Gesture['handle']>, p: { x: number; y: number }, even: boolean): void {
    if (!this.file.editing) this.file.begin();
    const { was } = h;
    const now = this.toMap(p.x, p.y);
    if (h.kind === 'turn') {
      let a = (Math.atan2(now[1] - was.y, now[0] - was.x) * 180) / Math.PI + 90;
      // Straight and in steps of 15 degrees with Shift; it also catches near level.
      a = even ? Math.round(a / 15) * 15 : a;
      const level = evenAngle(a);
      this.setText(was.id, { a: (!even && Math.abs(level) < 2.5 ? 0 : level) || undefined });
    } else if (h.kind === 'scale') {
      const far = (q: Pt) => Math.hypot(q[0] - was.x, q[1] - was.y);
      const z = clamp((was.z * far(now)) / Math.max(1 / this.view.z, far(h.at)), 6 / this.view.z, 4000);
      this.setText(was.id, { z });
      this.o.textSize = clamp(z * this.view.z, 12, 240);
    } else {
      if (!canArch(was)) return this.say('This script can’t be arched: its letters are joined.');
      const [, v0] = toText(was, ...h.at);
      const [, v1] = toText(was, ...now);
      let b = clamp((was.b ?? 0) + ((v1 - v0) * this.view.z) / 0.8, -340, 340);
      b = even ? Math.round(b / 15) * 15 : Math.abs(b) < 6 ? 0 : Math.round(b);
      this.setText(was.id, { b: b || undefined });
    }
    this.emit();
  }

  /** Where a note at this pin is: the start of its location tag, readable. */
  whereIs(pin: Pick<MapPin, 'x' | 'y' | 'place'>): string[] {
    return [...this.hooks.prefix(this.file.path), ...pinNames(this.doc, pin)];
  }
  tagOf(pin: Pick<MapPin, 'x' | 'y' | 'place'>): string | null {
    return locationTag(this.whereIs(pin));
  }
  /** Put a note on the map. On open land without a name and without a border around it, ask for one. */
  placeNote(path: string, x: number, y: number): void {
    if (this.hooks.readOnly || !/\.md$/i.test(path)) return;
    const on = this.hit(x, y);
    const place = on?.kind === 'place' || on?.kind === 'badge' ? on.place : this.placeNear(x, y);
    const [mx, my] = place ? spotOf(place) : this.toMap(x, y);
    if (mx < 0 || my < 0 || mx > this.world.w || my > this.world.h) return this.say('That is outside the map.');
    this.pin(path, mx, my, place?.id);
    this.o.note = null;
    const pin = this.doc.notes.find((n) => n.file === path);
    if (!pin) return this.awayNow(path);
    if (!place && !bordersAt(this.doc.borders, mx, my).length) {
      this.openCard({ kind: 'name', pin: pin.id, at: [mx, my] });
    }
  }
  /** Put down in a year its own dates leave out. */
  private awayNow(path: string): void {
    this.picked = null;
    const life = worldTime.life(path);
    const y = worldTime.year;
    const name = mapName(path).replace(/\.md$/i, '');
    this.say(life && y !== null && y < life[0] ? `“${name}” begins in ${life[0]}. It shows from then on.` : life && Number.isFinite(life[1]) ? `“${name}” ended in ${life[1]}, so it isn’t shown in ${y}.` : `“${name}” isn’t shown in ${y}.`, 7000);
  }
  /** From when until when something is on the map. */
  setTimes(list: MapListName, id: string, times: { s?: number; e?: number }): void {
    if (this.hooks.readOnly) return;
    this.endText();
    this.file.setTimes(list, id, times);
  }
  /** A note has one spot on a map: putting it down again moves it. */
  private pin(path: string, x: number, y: number, place?: string): void {
    const old = this.doc.notes.find((n) => n.file.toLowerCase() === path.toLowerCase());
    const pin: MapPin = { id: old?.id ?? newMapId(), file: path, x, y, ...(place ? { place } : {}) };
    this.edit(() => this.file.set({ notes: old ? this.doc.notes.map((n) => (n === old ? pin : n)) : [...this.doc.notes, pin] }), false);
    this.picked = { kind: 'pin', id: pin.id };
    this.say(`Location: ${this.whereIs(pin).join(' › ')}`);
  }
  attach(path: string, place: MapPlace): void {
    this.pin(path, ...spotOf(place), place.id);
  }
  removePin(id: string): void {
    const pin = this.doc.notes.find((n) => n.id === id);
    this.edit(() => this.file.set({ notes: this.doc.notes.filter((n) => n.id !== id) }), false);
    if (pin && worldTime.year !== null) this.say(`“${mapName(pin.file).replace(/\.md$/i, '')}” ends in ${worldTime.year}. Undo brings it back.`, 7000);
  }
  /** Name the spot a note was just put on. */
  nameSpot(pinId: string, name: string): void {
    const pin = this.doc.notes.find((n) => n.id === pinId);
    this.card = null;
    if (!pin) return this.emit();
    const place: MapPlace = { id: newMapId(), name, x: pin.x, y: pin.y + 24 / this.view.z, at: [pin.x, pin.y], r: 1 };
    this.edit(() => this.file.set({ places: [...this.doc.places, place], notes: this.doc.notes.map((n) => (n.id === pinId ? { ...n, place: place.id } : n)) }), false);
    this.say(`Location: ${this.whereIs({ ...pin, place: place.id }).join(' › ')}`);
  }

  // ---- Pointer ----

  private pos(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const r = this.top.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  private down(e: PointerEvent): void {
    if (this.busy || !this.file) return;
    this.flight = null;
    this.focus();
    this.top.setPointerCapture(e.pointerId);
    const p = this.pos(e);
    this.pointer = p;
    this.touches.set(e.pointerId, p);
    const base: Gesture = { kind: 'pan', x: p.x, y: p.y, lx: p.x, ly: p.y, t: [[performance.now(), p.x, p.y]], moved: false, d: 0 };
    if (this.touches.size === 2) {
      const [a, b] = [...this.touches.values()];
      this.drop();
      this.gesture = { ...base, kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), lx: (a.x + b.x) / 2, ly: (a.y + b.y) / 2 };
      return;
    }
    this.closeCard();
    if (this.tool === 'borders' && !this.throwing && !this.hooks.readOnly && !this.space && this.startShape(e, base, p)) return this.redrawTop();
    if (e.button !== 0 || this.space || this.tool === 'look') {
      this.gesture = base;
      this.top.style.cursor = 'grabbing';
      return;
    }
    if (this.throwing) return;
    this.endText();
    const g: Gesture = (this.gesture = { ...base, kind: this.tool });
    if (this.brushes) {
      this.file.begin(true);
      this.stroke = { at: null, box: [1e9, 1e9, -1e9, -1e9], wait: false, set: new Set(), list: [] };
      this.brushTo(p.x, p.y);
    } else if (this.tool === 'stamps' && this.o.stampMode === 'change') {
      const s = this.stampUnder(p.x, p.y);
      if (s) g.drag = { list: 'stamps', id: s.id };
      this.choose(s && { kind: 'stamp', id: s.id });
    } else if (this.tool === 'stamps') {
      this.file.begin();
      const list = [...this.doc.stamps];
      this.file.set({ stamps: list });
      this.stroke = { at: null, box: [1e9, 1e9, -1e9, -1e9], wait: false, set: new Set(), list };
      this.stampAt(p.x, p.y, true);
    } else if (this.tool === 'quill' || (this.tool === 'water' && this.o.water === 'draw') || this.tool === 'borders' || (this.tool === 'roads' && this.o.roadMode === 'draw')) {
      const h = this.tool === 'borders' ? this.hit(p.x, p.y) : null;
      if (h?.kind === 'border') {
        g.drag = { list: 'borders', id: h.border.id };
        g.name = h.at;
      }
      else {
        const at = this.toMap(p.x, p.y);
        this.edgeLines = null;
        this.live = [(this.tool === 'borders' && this.o.borderClear && this.edgeNear(at)) || at];
      }
    } else if (this.tool === 'places' || this.tool === 'notes') {
      const h = this.o.note && this.tool === 'notes' ? null : this.hit(p.x, p.y);
      if (this.tool === 'places' && (h?.kind === 'place' || h?.kind === 'badge')) {
        g.drag = { list: 'places', id: h.place.id };
        this.choose({ kind: 'place', id: h.place.id });
      } else if (this.tool === 'notes' && h?.kind === 'pins') {
        g.drag = { list: 'notes', id: h.pins[0].id };
        this.choose({ kind: 'pin', id: h.pins[0].id });
      }
    }
    else if (this.tool === 'text') {
      const at = this.toMap(p.x, p.y);
      const kind = this.handleAt(p.x, p.y);
      const t = kind ? null : textAt(this.doc.texts, ...at, 4 / this.view.z);
      if (kind) g.handle = { kind, was: this.chosenText!, at };
      else if (t) {
        g.drag = { list: 'texts', id: t.id };
        this.choose({ kind: 'text', id: t.id });
      }
    }
    this.redrawTop();
  }
  private move(e: PointerEvent): void {
    if (!this.file) return;
    const p = this.pos(e);
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, p);
    this.pointer = p;
    this.hooks.onPointer(...this.toMap(p.x, p.y));
    const g = this.gesture;
    if (g?.kind === 'pinch') {
      const [a, b] = [...this.touches.values()];
      if (!b) return;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      this.view.x -= (mx - g.lx) / this.view.z;
      this.view.y -= (my - g.ly) / this.view.z;
      this.zoom(d / (g.d || 1), mx, my);
      Object.assign(g, { d, lx: mx, ly: my });
      return;
    }
    this.redrawTop();
    if (!g) {
      if (!this.busy) this.top.style.cursor = this.tool === 'look' ? (this.hit(p.x, p.y) ? 'pointer' : 'grab') : this.tool === 'text' ? this.textCursor(p.x, p.y) : this.tool === 'stamps' && this.o.stampMode === 'change' ? (this.stampUnder(p.x, p.y) ? 'move' : 'default') : this.tool === 'borders' && !this.altOn && this.hit(p.x, p.y)?.kind === 'border' ? 'move' : 'crosshair';
      return;
    }
    if (!g.moved && Math.hypot(p.x - g.x, p.y - g.y) > 5) g.moved = true;
    g.t.push([performance.now(), p.x, p.y]);
    if (g.t.length > 12) g.t.shift();
    if (g.kind === 'pan') {
      this.view.x -= (p.x - g.lx) / this.view.z;
      this.view.y -= (p.y - g.ly) / this.view.z;
      this.hold();
      this.moved();
    } else if (this.stroke && g.kind !== 'stamps') {
      const all = e.getCoalescedEvents?.() ?? [];
      for (const q of all.length ? all : [e]) {
        const s = this.pos(q);
        this.brushTo(s.x, s.y);
      }
    } else if (this.stroke && g.kind === 'stamps') {
      if (Math.hypot(p.x - g.lx, p.y - g.ly) <= 6) return;
      this.stampAt(p.x, p.y, false);
    } else if (this.live) {
      let q = this.toMap(p.x, p.y);
      if (g.kind === 'borders' && (this.o.borderClear || g.shape)) q = this.edgeNear(q) ?? q;
      const l = this.live[this.live.length - 1];
      if (Math.hypot(q[0] - l[0], q[1] - l[1]) * this.view.z > 3) this.live.push(q);
    } else if (g.handle) {
      if (g.moved) this.dragHandle(g.handle, p, e.shiftKey);
    } else if (g.drag && g.moved) this.dragItem(g.drag, (p.x - g.lx) / this.view.z, (p.y - g.ly) / this.view.z);
    g.lx = p.x;
    g.ly = p.y;
  }
  private textCursor(x: number, y: number): string {
    const h = this.handleAt(x, y);
    if (h) return h === 'turn' ? 'grab' : h === 'arch' ? 'ns-resize' : 'nwse-resize';
    return textAt(this.doc.texts, ...this.toMap(x, y), 4 / this.view.z) ? 'move' : 'text';
  }
  private dragItem(d: NonNullable<Gesture['drag']>, dx: number, dy: number): void {
    if (!this.file.editing) this.file.begin();
    if (d.list === 'borders') {
      // A name stays inside its border.
      const g = this.gesture;
      const b = this.doc.borders.find((q) => q.id === d.id);
      if (!g?.name || !b) return;
      g.name = [g.name[0] + dx, g.name[1] + dy];
      const at: Pt = [...g.name];
      if (insideBorder(b, ...at)) this.file.set({ borders: this.doc.borders.map((q) => (q === b ? { ...b, at } : q)) });
    } else if (d.list === 'texts') this.file.set({ texts: this.doc.texts.map((t) => (t.id === d.id ? { ...t, x: clamp(t.x + dx, 0, this.world.w), y: clamp(t.y + dy, 0, this.world.h) } : t)) });
    else if (d.list === 'stamps') {
      const s = this.doc.stamps.find((q) => q.id === d.id);
      if (s) this.updateStamp(s.id, { x: s.x + dx, y: s.y + dy }, true);
    } else if (d.list === 'places') {
      // The notes on a place go with it.
      this.file.set({
        places: this.doc.places.map((p) => (p.id === d.id ? { ...p, x: p.x + dx, y: p.y + dy, ...(p.at ? { at: [p.at[0] + dx, p.at[1] + dy] as Pt } : {}) } : p)),
        notes: this.doc.notes.some((n) => n.place === d.id) ? this.doc.notes.map((n) => (n.place === d.id ? { ...n, x: n.x + dx, y: n.y + dy } : n)) : this.doc.notes,
      });
    } else this.file.set({ notes: this.doc.notes.map((n) => (n.id === d.id ? { ...withoutPlace(n), x: n.x + dx, y: n.y + dy } : n)) });
  }
  /** Stop what the pointer is doing, keeping what was painted. */
  private drop(): void {
    if (this.stroke) this.endStroke();
    else if (this.file?.editing && !this.throwing) this.file.end(this);
    this.live = this.gesture = null;
  }
  private endStroke(): void {
    const s = this.stroke!;
    this.stroke = null;
    if (this.sinks || this.tool === 'terrain') {
      this.file.settle({ raised: this.tool === 'land' && this.o.raise, hollows: this.tool === 'terrain' && this.o.terrain === 'valley' });
      this.paint.all(this.world);
      this.ink.changed();
    } else if (this.tool !== 'stamps') {
      this.paint.colours(this.world);
      this.ink.dirty();
    } else {
      this.file.set({ stamps: s.list });
      this.world.blocks();
      this.ink.dirty();
    }
    this.file.end(this);
    this.moved();
  }
  private up(e: PointerEvent): void {
    this.touches.delete(e.pointerId);
    const g = this.gesture;
    this.gesture = null;
    if (!g || g.kind === 'pinch') return;
    const p = this.pos(e);
    if (g.kind === 'pan') {
      this.top.style.cursor = this.tool === 'look' ? 'grab' : 'crosshair';
      if (!g.moved && this.tool === 'look' && e.button === 0) this.look(p.x, p.y);
      return;
    }
    if (g.kind === 'marbles') this.release(g, p);
    if (this.stroke) this.endStroke();
    if (g.kind === 'roads' && this.o.roadMode !== 'draw') this.roadClick(p.x, p.y);
    if (g.kind === 'water' && !g.moved && (this.o.water === 'spring' || this.o.water === 'remove')) this.waterClick(p.x, p.y);
    if (this.live) g.shape ? this.endShape(g.shape) : this.endLine();
    if (g.kind === 'borders' && g.drag) {
      if (this.file.editing) this.file.end(this);
      else this.choose({ kind: 'border', id: g.drag.id });
    }
    if (g.kind === 'places' || g.kind === 'notes') this.endPlace(g, p);
    if (g.kind === 'stamps' && g.drag && this.file.editing) {
      this.world.blocks();
      this.file.end(this);
      this.moved();
    }
    if (g.kind === 'text') {
      if (this.file.editing) this.file.end(this);
      else if (!g.drag && !g.handle && !g.moved) {
        // A click beside the chosen text finishes it; the next one writes.
        if (this.picked) this.choose(null);
        else this.addText(this.toMap(p.x, p.y));
      }
    }
    this.redrawTop();
  }
  private look(x: number, y: number): void {
    const h = this.hit(x, y);
    if (this.tool === 'look') this.picked = null;
    if (!h) return this.emit();
    const at = this.toMap(x, y);
    // While putting notes on the map, a click shows what is there; in Look it travels.
    if (h.kind === 'place' && h.place.map && this.tool === 'look') void this.travel(h.place);
    else if (h.kind === 'place') this.openCard({ kind: 'place', id: h.place.id, at });
    else if (h.kind === 'badge') this.openCard({ kind: 'notes', pins: this.doc.notes.filter((n) => n.place === h.place.id).map((n) => n.id), at });
    else if (h.kind === 'pins') this.openCard({ kind: 'notes', pins: h.pins.map((n) => n.id), at });
    else this.openCard({ kind: 'border', id: h.border.id, at });
  }
  private release(g: Gesture, p: { x: number; y: number }): void {
    const now = performance.now();
    const [t, x, y] = g.t.find((q) => now - q[0] < 110) ?? [0, p.x, p.y];
    const dt = Math.max(0.016, (now - t) / 1000);
    const k = 1.5 / this.view.z;
    const v: Pt = [((p.x - x) / dt) * k, ((p.y - y) / dt) * k];
    const s = Math.hypot(...v);
    const max = (this.W / this.view.z) * 1.8;
    this.toss(this.toMap(p.x, p.y), s > max ? [(v[0] * max) / s, (v[1] * max) / s] : v);
  }
  /** While a border is drawn, the line clings to the borders that are there. */
  private edgeLines: { near: Lines; far: number } | null = null;
  private edgeNear(q: Pt): Pt | null {
    if (!this.edgeLines) {
      const far = 11 / this.view.z;
      const near = new Lines(far * 2);
      if (this.bordersOn) for (const b of this.doc.borders) near.add(b.p);
      this.edgeLines = { near, far };
    }
    return this.edgeLines.near.near(...q, this.edgeLines.far);
  }
  private endLine(): void {
    const l = this.live!;
    this.live = null;
    if (l.length < 3) return;
    const { o, view } = this;
    const soft = resample(chaikin(relax(l, 2), 2), 5 / Math.max(view.z, 0.3));
    const p = simplify(soft, 0.35 / Math.max(view.z, 0.3));
    if (this.tool === 'quill') {
      const line: MapInk = { id: newMapId(), w: o.pen / view.z, p };
      return this.edit(() => this.file.set({ ink: [...this.doc.ink, line] }));
    }
    if (this.tool === 'borders') {
      if (polygonArea(p) * view.z ** 2 < 900) return this.say('Draw around an area and let go near where you started.');
      const fitted = this.fitted(p, o.borderCoast, o.borderClear ? this.doc.borders : [], 16 / Math.max(view.z, this.fit()));
      if (!fitted) return this.say('Other borders already cover this area. Turn off “Stop at other borders” to draw over them.');
      const b: MapBorder = { id: newMapId(), name: 'New border', ...fitted, c: o.border, ...(o.borderCol ? { col: o.borderCol } : {}), ...(o.borderCoast ? { coast: true } : {}), ...(o.borderShade ? {} : { plain: true }) };
      this.edit(() => this.file.set({ borders: [...this.doc.borders, b] }));
      this.picked = { kind: 'border', id: b.id };
      return this.openCard({ kind: 'border', id: b.id, at: polygonMiddle(b.p) });
    }
    if (this.tool === 'water') return this.work(() => { const river = this.world.drawn(p, newMapId()); this.file.set({ rivers: [...this.doc.rivers, river] }); });
    const road: MapRoad = { id: newMapId(), k: o.road, p };
    this.edit(() => this.file.set({ roads: [...this.doc.roads, road] }));
  }
  private endPlace(g: Gesture, p: { x: number; y: number }): void {
    if (this.file.editing) {
      if (g.drag?.list === 'notes') {
        const near = this.placeNear(p.x, p.y);
        if (near) this.file.set({ notes: this.doc.notes.map((n) => (n.id === g.drag!.id ? { ...n, x: spotOf(near)[0], y: spotOf(near)[1], place: near.id } : n)) });
      }
      this.file.end(this);
      const pin = g.drag?.list === 'notes' ? this.doc.notes.find((n) => n.id === g.drag!.id) : undefined;
      if (pin) {
        this.say(`Location: ${this.whereIs(pin).join(' › ')}`);
        if (!pin.place && !bordersAt(this.doc.borders, pin.x, pin.y).length) this.openCard({ kind: 'name', pin: pin.id, at: [pin.x, pin.y] });
      }
      return;
    }
    if (g.moved || g.drag) {
      if (g.drag?.list === 'notes') this.look(p.x, p.y);
      return;
    }
    if (g.kind === 'places') {
      const place = this.addPlace('New place', this.toMap(p.x, p.y));
      return this.choose({ kind: 'place', id: place.id });
    }
    if (this.o.note) return this.placeNote(this.o.note, p.x, p.y);
    const h = this.hit(p.x, p.y);
    if (h) this.look(p.x, p.y);
    else this.say('Pick a note in the list first, then click the map.');
  }

  private key(e: KeyboardEvent): void {
    if (this.busy || !this.file) return;
    const k = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    if (mod && (k === 'z' || k === 'y') && !this.hooks.readOnly) {
      e.preventDefault();
      e.stopPropagation();
      if (k === 'y' || e.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (mod || e.altKey) return;
    const { view, o } = this;
    if (k === ' ') {
      this.space = true;
      e.preventDefault();
    } else if (k === '[' || k === ']') this.setOption('brush', clamp(o.brush * (k === ']' ? 1.15 : 0.87), 8, 260));
    else if (k === '+' || k === '=') this.zoom(1.25);
    else if (k === '-') this.zoom(0.8);
    else if (k === '0') this.whole();
    else if (k.startsWith('arrow')) {
      e.preventDefault();
      const s = 80 / view.z;
      view.x += k === 'arrowright' ? s : k === 'arrowleft' ? -s : 0;
      view.y += k === 'arrowdown' ? s : k === 'arrowup' ? -s : 0;
      this.hold();
      this.moved();
    } else if (k === 'enter' && this.routes) this.buildRoad();
    else if ((k === 'delete' || k === 'backspace') && this.picked) {
      const p = this.picked;
      if (p.kind === 'place') this.removePlace(p.id);
      else if (p.kind === 'border') this.removeBorder(p.id);
      else if (p.kind === 'text') this.removeText(p.id);
      else if (p.kind === 'stamp') this.removeStamp(p.id);
      else {
        this.picked = null;
        this.removePin(p.id);
      }
    } else if (k === 'escape') this.escape();
    else {
      const t = TOOLS.find((q) => q.key.toLowerCase() === k);
      if (t) this.pick(t.id);
    }
  }
  private escape(): void {
    if (this.routes || this.from) this.from = this.routes = null;
    else if (this.card) this.card = null;
    else if (this.o.note && this.tool === 'notes') this.o.note = null;
    else if (this.picked) this.picked = null;
    else if (this.trail.length && this.tool === 'look') return void this.back();
    else this.pick('look');
    this.redrawTop();
    this.emit();
  }

  // ---- The whole map as a picture ----

  async picture(onShare: (done: number) => void): Promise<Uint8Array> {
    const make = (width: number) =>
      drawFinished(this.world, this.doc, width, {
        borders: this.bordersOn,
        onShare: (done) => {
          onShare(done);
          return !this.dead;
        },
      });
    const blobOf = (c: HTMLCanvasElement) => new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.93));
    let blob = await blobOf(await make(pictureWidth(this.doc))).catch((err) => {
      if (this.dead) throw err;
      return null;
    });
    // A computer with little memory gets the size of the map itself.
    blob ??= await blobOf(await make(this.doc.w));
    if (!blob) throw new Error('The picture could not be made.');
    return new Uint8Array(await blob.arrayBuffer());
  }

  private marked: { all: MapDoc; version: number; years: number[] } | null = null;
  /** The years in which something on this map changes, with the dates of the notes on it. */
  get years(): number[] {
    const { all } = this.file;
    const version = worldTime.lives;
    if (this.marked?.all !== all || this.marked.version !== version) {
      const years = new Set(changeYears(all));
      for (const n of all.notes) for (const [i, y] of (worldTime.life(n.file) ?? []).entries()) if (Number.isFinite(y)) years.add(i ? y + 1 : y);
      this.marked = { all, version, years: [...years].sort((a, b) => a - b) };
    }
    return this.marked.years;
  }

  get starterOnly(): boolean {
    return stamps.here.size === 1 && stamps.here.has(STARTER_PACK.id);
  }
}

/** Beside the pointer: land is added or taken away. */
function sign(c: CanvasRenderingContext2D, x: number, y: number, add: boolean): void {
  c.save();
  c.fillStyle = add ? '#2f6b3c' : RED;
  c.strokeStyle = '#fff';
  c.lineWidth = 2;
  c.beginPath();
  c.arc(x, y, 9, 0, 7);
  c.fill();
  c.stroke();
  c.beginPath();
  c.moveTo(x - 4, y);
  c.lineTo(x + 4, y);
  if (add) c.moveTo(x, y - 4), c.lineTo(x, y + 4);
  c.stroke();
  c.restore();
}
function withoutPlace(n: MapPin): MapPin {
  const { place: _place, ...rest } = n;
  return rest;
}
