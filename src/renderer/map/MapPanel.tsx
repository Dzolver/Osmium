import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronLeft, Copy, Download, ImagePlus, RotateCcw, Trash2 } from 'lucide-react';
import { mapName } from '../../shared/map/locations';
import { BORDER_COLORS, MORE_BORDER_COLORS, strokesOf, type MapBorder, type MapPin, type MapPlace, type MapStamp, type RoadKind, STAMP_TINTS } from '../../shared/map/mapTypes';
import { isNotation, kmText, NOTATIONS, scaleOf } from '../../shared/map/notations';
import { isOwnStamp, OWN_STAMP, STAMP_PACKS, STARTER_PACK } from '../../shared/map/stamps';
import { World, type BrushShape, type Terrain } from '../../shared/map/world';
import type { ParsedNote } from '../../shared/types';
import type { MapEngine, MapOptions } from './engine';
import { Ink, type Drawable } from './ink';
import { mapEnv } from './mapEnv';
import { isStampPicture } from './ownStamps';
import { NotePicker } from './NotePicker';
import { PackList, useStamps } from './PackList';
import { stamps } from './stampStore';
import { borderInk, styleOf } from './styles';
import { TextPanel } from './TextPanel';
import { TimeFields } from './TimeBar';

export const Seg = <T extends string | number>({ label, value, items, onPick }: { label: string; value: T; items: ReadonlyArray<readonly [T, string]>; onPick: (v: T) => void }) => (
  <div className="map-seg" role="radiogroup" aria-label={label}>
    {items.map(([v, name]) => (
      <button key={String(v)} type="button" role="radio" aria-checked={v === value} onClick={() => onPick(v)}>
        {name}
      </button>
    ))}
  </div>
);

export interface PanelProps {
  engine: MapEngine;
  notes: Record<string, ParsedNote>;
  /** Vault paths of the other maps. */
  maps: string[];
  onOpenNote: (path: string) => void;
  onNewMap: (place: MapPlace) => void;
  onCreateNote: (title: string) => Promise<string | null>;
  /** Pictures from the computer as stamps; returns their paths in the vault. */
  onAddStamps: (files: File[]) => Promise<string[]>;
}

const PAINTS: Array<[MapOptions['paint'], string, string]> = [
  ['meadow', 'Meadow', '#c3c493'], ['forest', 'Forest', '#a3ae83'], ['desert', 'Desert', '#dfb287'], ['rock', 'Mountains', '#c5b199'],
  ['hills', 'Hills', '#d2bd92'], ['savanna', 'Savanna', '#dfc07c'], ['farmland', 'Farmland', '#d6c88c'], ['jungle', 'Jungle', '#829a66'],
  ['marsh', 'Marsh', '#a4b39b'], ['swamp', 'Swamp', '#7f8f74'], ['moor', 'Moor', '#b39a9a'], ['tundra', 'Tundra', '#c2c6b3'],
  ['snow', 'Snow', '#f0eadc'], ['ash', 'Ash', '#8d8478'], ['earth', 'Earth', '#cdb08a'], ['bare', 'Bare paper', '#e8d6b4'],
];
const ROADS: Array<[RoadKind, string]> = [
  ['highway', 'Highway'], ['road', 'Road'], ['track', 'Track'], ['trail', 'Trail'], ['street', 'Town street'], ['sea', 'Sea route'], ['wall', 'Town wall'],
];
const words = (list: string[]) => (v: number) => list[Math.min(list.length - 1, Math.floor((v / 101) * list.length))];

const Range: React.FC<{ engine: MapEngine; k: 'count' | 'size' | 'spread' | 'brush' | 'force' | 'level' | 'stampSize' | 'gap' | 'pen'; name: string; min: number; max: number; say?: (v: number) => string }> = ({ engine, k, name, min, max, say }) => (
  <label className="map-range">
    <span>{name}<b>{say ? say(engine.o[k]) : Math.round(engine.o[k])}</b></span>
    <input type="range" min={min} max={max} value={engine.o[k]} aria-valuetext={say?.(engine.o[k])} onChange={(e) => engine.setOption(k, Number(e.target.value))} />
  </label>
);
const Brush: React.FC<{ engine: MapEngine }> = ({ engine }) => <Range engine={engine} k="brush" name="Brush size" min={8} max={260} />;

export const MapPanel: React.FC<PanelProps> = (p) => {
  const { engine } = p;
  switch (engine.tool) {
    case 'marbles': return <Marbles {...p} />;
    case 'land': return <Land {...p} />;
    case 'terrain': return <TerrainPanel {...p} />;
    case 'water': return <Water {...p} />;
    case 'paint': return <Paints {...p} />;
    case 'roads': return <Roads {...p} />;
    case 'stamps': return <StampsPanel {...p} />;
    case 'quill': return (
      <>
        <h2>Quill</h2>
        <Range engine={engine} k="pen" name="Width" min={1} max={14} />
        <button className="low-btn" disabled={!engine.doc.ink.length} onClick={() => engine.edit(() => engine.file.set({ ink: engine.doc.ink.slice(0, -1) }))}>Remove the last line</button>
      </>
    );
    case 'borders': return <Borders {...p} />;
    case 'places': return <Places {...p} />;
    case 'text': return <TextPanel engine={engine} />;
    case 'notes': return <Notes {...p} />;
    default: return null;
  }
};

const Marbles: React.FC<PanelProps> = ({ engine }) => (
  <>
    <h2>Marbles</h2>
    <Range engine={engine} k="count" name="Marbles in the hand" min={1} max={60} />
    <Range engine={engine} k="size" name="Size" min={5} max={100} say={words(['Tiny', 'Small', 'Mixed', 'Large', 'Huge'])} />
    <Range engine={engine} k="spread" name="Throw" min={0} max={100} say={words(['Tight', 'Close', 'Loose', 'Wide'])} />
    <div className="map-row">
      <button className="low-btn" disabled={!engine.canThrowAgain} onClick={() => engine.throwAgain()}>Throw again</button>
      <button className="low-btn" disabled={engine.thrown} onClick={() => engine.clear()}>Clear the map</button>
    </div>
    <p>Throw again takes the last throw back and lets the marbles fall differently.</p>
  </>
);

/** Width of the whole map, short enough for a small field. */
export const kmWide = (doc: { w: number; settings: { km: number } }): string => {
  const width = doc.settings.km * doc.w;
  return String(width >= 10 ? Math.round(width) : Math.round(width * 100) / 100);
};
export const parseKm = (text: string | null): number | null => {
  const v = Number((text ?? '').trim().replace(',', '.'));
  return text !== null && Number.isFinite(v) && v > 0 && v <= 1e6 ? v : null;
};

/** Choose one note of the vault. */
export const NoteChoice: React.FC<{ notes: Record<string, ParsedNote>; onPick: (path: string) => void; onClose: () => void }> = ({ notes, onPick, onClose }) => {
  const [text, setText] = useState('');
  const q = text.trim().toLowerCase();
  const found = useMemo(() => Object.values(notes).filter((n) => !q || n.title.toLowerCase().includes(q) || n.path.toLowerCase().includes(q)).sort((a, b) => (q ? a.title.length - b.title.length : b.modifiedAt - a.modifiedAt)).slice(0, 8), [notes, q]);
  return (
    <>
      <input className="low-input" autoFocus placeholder="Find a note" aria-label="Find a note" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') onClose(); if (e.key === 'Enter' && found[0]) onPick(found[0].path); }} />
      <div className="map-list">{found.map((n) => <button key={n.path} title={n.path} onClick={() => onPick(n.path)}>{n.title}</button>)}</div>
      <button className="low-btn" onClick={onClose}>Cancel</button>
    </>
  );
};

export const Check: React.FC<{ on: boolean; onChange: (v: boolean) => void; children: React.ReactNode }> = ({ on, onChange, children }) => (
  <label className="map-check"><span>{children}</span><input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} /></label>
);

const SHAPES: Array<[BrushShape, string]> = [['smooth', 'Smooth'], ['rough', 'Rough'], ['jagged', 'Jagged'], ['islands', 'Islands']];
/** One dab of the brush, drawn with the same rules as on the map. */
const shapes = new Map<BrushShape, HTMLCanvasElement>();
function shapeOf(shape: BrushShape): HTMLCanvasElement {
  let c = shapes.get(shape);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = 120;
  c.height = 76;
  const w = new World(960, 600, 5);
  w.begin();
  w.tide();
  w.dig(40, 38, 24, true, shape);
  w.dig(60, 38, 24, true, shape);
  w.dig(80, 38, 24, true, shape);
  const x = c.getContext('2d')!;
  const d = x.createImageData(120, 76);
  for (let j = 0; j < 76; j++)
    for (let i = 0; i < 120; i++) {
      const v = Math.min(1, w.base[j * 960 + i] * 2.2);
      const edge = v > 0.35 && [1, -1, 960, -960].some((k) => w.base[Math.max(0, j * 960 + i + k)] * 2.2 <= 0.35);
      d.data.set(edge ? [60, 40, 28, 255] : v > 0.35 ? [214, 197, 150, 255] : [176, 190, 180, 255], (j * 120 + i) * 4);
    }
  x.putImageData(d, 0, 0);
  shapes.set(shape, c);
  return c;
}
const ShapePicker: React.FC<{ value: BrushShape; onPick: (s: BrushShape) => void }> = ({ value, onPick }) => (
  <div className="map-shapes" role="radiogroup" aria-label="Brush shape">
    {SHAPES.map(([v, name]) => (
      <button key={v} role="radio" aria-checked={value === v} onClick={() => onPick(v)}>
        <canvas width={120} height={76} ref={(el) => { el?.getContext('2d')?.drawImage(shapeOf(v), 0, 0); }} />
        {name}
      </button>
    ))}
  </div>
);

const Land: React.FC<PanelProps> = ({ engine }) => (
  <>
    <h2>Land</h2>
    <Seg label="Land" value={engine.o.raise ? 'up' : 'down'} items={[['up', 'Raise'], ['down', 'Sink']] as const} onPick={(v) => engine.setOption('raise', v === 'up')} />
    <ShapePicker value={engine.o.landShape} onPick={(v) => engine.setOption('landShape', v)} />
    <Brush engine={engine} />
    <p>New land gets its height, colors and rivers by itself. What is there already stays, except right next to your brush.</p>
  </>
);

const TERRAINS: Array<[Terrain, string, string]> = [
  ['hills', 'Hills', 'Soft hills, up to the height where mountains begin.'], ['mountains', 'Mountains', 'Goes up as long as you brush. High enough, peaks appear.'],
  ['plateau', 'Plateau', 'Flat land at one height, with steep edges. A low height makes a basin or lowland.'], ['valley', 'Valley', 'Goes down as long as you brush. A deep hollow without a way out fills with water.'],
  ['flatten', 'Flatten', 'Evens the ground out.'],
];
const TerrainPanel: React.FC<PanelProps> = ({ engine }) => {
  const { o } = engine;
  return (
    <>
      <h2>Terrain</h2>
      <div className="map-list" role="radiogroup" aria-label="Terrain">
        {TERRAINS.map(([v, name]) => <button key={v} role="radio" aria-checked={o.terrain === v} onClick={() => engine.setOption('terrain', v)}>{name}</button>)}
      </div>
      <p>{TERRAINS.find(([v]) => v === o.terrain)![2]}</p>
      {o.terrain === 'plateau'
        ? <Range engine={engine} k="level" name="Height" min={0} max={100} say={words(['Lowland', 'Low', 'Middle', 'High', 'Highest'])} />
        : <Range engine={engine} k="force" name="Strength" min={0} max={100} say={words(['Gentle', 'Normal', 'Strong'])} />}
      <ShapePicker value={o.terrainShape} onPick={(v) => engine.setOption('terrainShape', v)} />
      <Brush engine={engine} />
      <p>Rivers that run through the part you brush find a new way down. All others stay.</p>
    </>
  );
};

const WATER: Array<[MapOptions['water'], string, string]> = [
  ['lake', 'Lake', 'Brush a lake into the land. Rivers run into it, and out again at its lowest shore. At the coast it becomes a bay.'],
  ['swamp', 'Swamp', 'Brush pools, reeds and dead trees.'],
  ['spring', 'Spring', 'Click on high ground. The water runs downhill to a lake, the sea or another river.'],
  ['draw', 'Draw a river', 'Drag to draw it. It flows from its higher end and cuts its bed into the ground.'],
  ['remove', 'Remove a river', 'Click on a river to take it away.'],
];
const Water: React.FC<PanelProps> = ({ engine }) => {
  const { o } = engine;
  return (
    <>
      <h2>Water</h2>
      <div className="map-list" role="radiogroup" aria-label="Water">
        {WATER.map(([v, name]) => <button key={v} role="radio" aria-checked={o.water === v} onClick={() => engine.setOption('water', v)}>{name}</button>)}
      </div>
      <p>{WATER.find(([v]) => v === o.water)![2]}</p>
      {o.water === 'lake' && <ShapePicker value={o.landShape} onPick={(v) => engine.setOption('landShape', v)} />}
      {o.water === 'swamp' && <ShapePicker value={o.paintShape} onPick={(v) => engine.setOption('paintShape', v)} />}
      {(o.water === 'lake' || o.water === 'swamp') && <Brush engine={engine} />}
      <Check on={engine.doc.settings.water} onChange={(v) => engine.naturalRivers(v)}>Rivers form by themselves</Check>
    </>
  );
};

const Paints: React.FC<PanelProps> = ({ engine }) => {
  const s = engine.doc.settings;
  return (
    <>
      <h2>Paint</h2>
      <div className="map-swatches" role="radiogroup" aria-label="Paint">
        {PAINTS.map(([v, name, color]) => (
          <button key={v} role="radio" aria-checked={engine.o.paint === v} onClick={() => engine.setOption('paint', v)}><i style={{ background: color }} />{name}</button>
        ))}
      </div>
      <ShapePicker value={engine.o.paintShape} onPick={(v) => engine.setOption('paintShape', v)} />
      <Brush engine={engine} />
      <Check on={s.grow} onChange={(grow) => engine.edit(() => engine.file.set({ settings: { ...s, grow } }))}>Let things grow in the paint</Check>
    </>
  );
};

/** Drawn by the same pen as the map. */
const RoadSample: React.FC<{ kind: RoadKind }> = ({ kind }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const x = ref.current?.getContext('2d');
    if (!x) return;
    const p = Array.from({ length: 38 }, (_, i) => [i * 4 - 8, 21 + 5 * Math.sin((i * 4 - 8) / 21) + (kind === 'wall' ? 11 : 0), 4.5]);
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.fillStyle = kind === 'sea' ? '#c3cbbd' : '#e6d4ae';
    x.fillRect(0, 0, 268, 84);
    x.setTransform(2, 0, 0, 2, 0, 0);
    const map: Drawable = {
      w: 1e5, h: 1e5, stamps: [], borders: [], bridges: [], ink: [], rivers: [],
      roads: [{ id: 'sample', k: kind, p: p.map((q) => [q[0] + 1000, q[1] + 1000]), bare: true }],
      settings: { sym: kind === 'wall' ? 0.6 : 1.15, km: 1, grow: false, water: false, smooth: false }, isLand: () => true, growth: () => null, downhill: () => null,
    };
    const ink = new Ink();
    ink.setMap(map);
    x.translate(-1000, -1000);
    ink.draw(x, 990, 960, 1150, 1090, 2, 1);
  }, [kind]);
  return <canvas ref={ref} width={268} height={84} />;
};

const Roads: React.FC<PanelProps> = ({ engine }) => {
  const { o, routes } = engine;
  const sea = o.road === 'sea';
  const [wide, setWide] = useState<string | null>(null);
  const s = engine.doc.settings;
  const shown = wide ?? kmWide(engine.doc);
  const save = () => {
    const v = parseKm(wide);
    if (v) engine.edit(() => engine.file.set({ settings: { ...s, km: v / engine.doc.w } }));
    setWide(null);
  };
  return (
    <>
      <h2>Roads</h2>
      <div className="map-kinds" role="radiogroup" aria-label="Kind">
        {ROADS.map(([v, name]) => (
          <button key={v} role="radio" aria-checked={o.road === v} onClick={() => engine.setOption('road', v)}><RoadSample kind={v} />{name}</button>
        ))}
      </div>
      <Seg label="How" value={o.roadMode} items={[['find', 'Find'], ['draw', 'Draw'], ['remove', 'Remove']] as const} onPick={(v) => engine.setOption('roadMode', v)} />
      {routes ? (
        <>
          {routes.list.map((r, i) => {
            const days = Math.max(1, Math.round(r.days));
            return (
              <button key={i} className="map-way" aria-pressed={routes.on === i} onClick={() => engine.chooseRoute(i)}>
                <b>{sea ? 'By sea' : routes.list.length < 2 ? 'The best way' : i ? 'Straight on' : 'Along roads and valleys'}</b>
                <small>{r.km < 1 ? `${Math.round(r.km * 1000)} m` : `${Math.round(r.km)} km${sea ? '' : r.days < 0.7 ? `, about ${Math.max(1, Math.round(r.km / 4))} h on foot` : `, about ${days} ${days > 1 ? 'days' : 'day'} on foot`}`}</small>
              </button>
            );
          })}
          <button className="low-btn primary" onClick={() => engine.buildRoad()}>{sea ? 'Draw route' : 'Build road'}</button>
        </>
      ) : (
        <p>{o.roadMode === 'find' ? 'The road goes round mountains, crosses rivers at one point and uses roads that are there already.' : o.roadMode === 'draw' ? 'Drag to draw it by hand.' : 'Click on a road or wall to take it away.'}</p>
      )}
      <label className="map-inline"><span>This map is</span><input className="low-input" inputMode="decimal" value={shown} onChange={(e) => setWide(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && save()} /><span>km wide</span></label>
    </>
  );
};

const Thumb: React.FC<{ name: string; on: boolean; onPick: () => void }> = React.memo(({ name, on, onPick }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (ref.current) stamps.thumb(ref.current, name); }, [name]);
  const title = isOwnStamp(name) ? stampFile(name) : name;
  return <button role="radio" aria-checked={on} title={title} aria-label={title} onClick={onPick}><canvas ref={ref} width={100} height={100} /></button>;
}, (a, b) => a.name === b.name && a.on === b.on);

/** Colors to dye a stamp with; the first is as it was drawn. */
const Tints: React.FC<{ value: number; onPick: (c: number) => void }> = ({ value, onPick }) => (
  <div className="map-inks map-tints" role="radiogroup" aria-label="Color">
    <button type="button" role="radio" aria-checked={!value} title="As drawn" aria-label="As drawn" className="none" onClick={() => onPick(0)} />
    {STAMP_TINTS.map((t) => <button key={t.id} type="button" role="radio" aria-checked={value === t.id} title={t.name} aria-label={t.name} style={{ background: t.hex }} onClick={() => onPick(t.id)} />)}
  </div>
);
const Turn: React.FC<{ value: number; onChange: (a: number) => void }> = ({ value, onChange }) => (
  <label className="map-range">
    <span>Turn<b>{value ? `${value}°` : 'Upright'}</b></span>
    <input type="range" min={-180} max={180} step={5} value={value} aria-valuetext={`${value} degrees`} onChange={(e) => onChange(Number(e.target.value))} />
  </label>
);

/** The stamp that was clicked in Change. */
const OneStamp: React.FC<{ engine: MapEngine; s: MapStamp }> = ({ engine, s }) => {
  const plain = isNotation(s.n);
  const own = isOwnStamp(s.n);
  // Sizes go from a bush to a mountain range, so the slider counts in steps that grow.
  const step = Math.round(Math.log2(s.z) * 20);
  return (
    <>
      <h3>{own ? stampFile(s.n) : s.n}</h3>
      <label className="map-range">
        <span>Size</span>
        <input type="range" min={40} max={210} value={step} aria-valuetext={`${Math.round(s.z)}`} onChange={(e) => engine.updateStamp(s.id, { z: 2 ** (Number(e.target.value) / 20) })} />
      </label>
      {!plain && <Turn value={s.a ?? 0} onChange={(a) => engine.updateStamp(s.id, { a })} />}
      {!plain && !own && <Tints value={s.c ?? 0} onPick={(c) => engine.updateStamp(s.id, { c })} />}
      {!plain && <Check on={s.f === true} onChange={(f) => engine.updateStamp(s.id, { f })}>Mirror</Check>}
      <Check on={s.big === true} onChange={(big) => engine.updateStamp(s.id, { big: big || undefined })}>Always show, also from far away</Check>
      <div className="map-row">
        <button className="low-btn" onClick={() => engine.copyStamp(s.id)}><Copy size={14} /> Duplicate</button>
        <button className="low-btn" onClick={() => engine.removeStamp(s.id)}><Trash2 size={14} /> Remove</button>
      </div>
      <TimeFields item={s} onChange={(t) => engine.updateStamp(s.id, t)} />
    </>
  );
};
const stampFile = (n: string) => n.slice(n.lastIndexOf('/') + 1).replace(/^file:/, '').replace(/\.[a-z0-9]+$/i, '');

const StampsPanel: React.FC<PanelProps> = ({ engine, onAddStamps }) => {
  useStamps();
  useSyncExternalStore(mapEnv.subscribe, mapEnv.get);
  const files = useRef<HTMLInputElement>(null);
  const { o } = engine;
  const [find, setFind] = useState('');
  const [packs, setPacks] = useState(false);
  const q = find.trim().toLowerCase();
  const here = stamps.here;
  const more = STAMP_PACKS.filter((p) => !here.has(p.id)).length;
  if (packs)
    return (
      <>
        <button className="low-btn map-back" onClick={() => setPacks(false)}><ChevronLeft size={15} /> Stamps</button>
        <h2>Stamp packs</h2>
        <p>Free downloads. They are kept on this computer and work in every vault.</p>
        <PackList />
      </>
    );
  const modes = <Seg label="How" value={o.stampMode} items={[['one', 'One'], ['scatter', 'Scatter'], ['road', 'Road'], ['change', 'Change'], ['remove', 'Remove']] as const} onPick={(v) => engine.setOption('stampMode', v)} />;
  const chosen = engine.chosenStamp;
  const own = mapEnv.get().entries.filter(isStampPicture).map((e) => `${OWN_STAMP}${e.path}`).filter((n) => !q || n.toLowerCase().includes(q));
  const add = async (list: FileList | null) => {
    const paths = await onAddStamps([...(list ?? [])]);
    if (files.current) files.current.value = '';
    if (paths[0]) engine.setOption('stamp', `${OWN_STAMP}${paths[0]}`);
  };
  if (o.stampMode === 'change')
    return (
      <>
        <h2>Stamps</h2>
        {modes}
        {chosen ? <OneStamp engine={engine} s={chosen} /> : <p>Click a stamp on the map to change its size, color or direction. Drag it to move it. Trees and hills that grow in the paint can’t be changed one by one.</p>}
      </>
    );
  const signs = q ? NOTATIONS.filter((n) => n.toLowerCase().includes(q)) : [];
  const groups = STAMP_PACKS.filter((p) => here.has(p.id))
    .map((p) => ({ p, names: Object.keys(p.stamps).filter((n) => !q || n.toLowerCase().includes(q) || (p !== STARTER_PACK && p.name.toLowerCase().includes(q))) }))
    .filter((g) => g.names.length);
  const elsewhere = q ? STAMP_PACKS.filter((p) => !here.has(p.id) && Object.keys(p.stamps).some((n) => n.toLowerCase().includes(q))) : [];
  return (
    <>
      <h2>Stamps</h2>
      {modes}
      {o.stampMode !== 'remove' && <Range engine={engine} k="stampSize" name="Size" min={12} max={240} />}
      {o.stampMode !== 'remove' && !isNotation(o.stamp) && !o.stamp.startsWith('@') && (
        <details className="map-more">
          <summary>Color, turn and mirror{o.stampTint || o.stampTurn || o.stampFlip ? ' (in use)' : ''}</summary>
          {!isOwnStamp(o.stamp) && <Tints value={o.stampTint} onPick={(c) => engine.setOption('stampTint', c)} />}
          <Turn value={o.stampTurn} onChange={(a) => engine.setOption('stampTurn', a)} />
          <Check on={o.stampFlip} onChange={(f) => engine.setOption('stampFlip', f)}>Mirror</Check>
        </details>
      )}
      {(o.stampMode === 'scatter' || o.stampMode === 'remove') && <Brush engine={engine} />}
      {(o.stampMode === 'scatter' || o.stampMode === 'road') && <Range engine={engine} k="gap" name="Spacing" min={0} max={100} say={words(['Tight', 'Normal', 'Wide'])} />}
      {!q && (
        <section className="map-pack">
          <h3>Compass and scale</h3>
          <div className="map-stamps" role="radiogroup" aria-label="Compass and scale">
            {NOTATIONS.map((n) => <Thumb key={n} name={n} on={o.stamp === n} onPick={() => engine.setOption('stamp', n)} />)}
          </div>
          {isNotation(o.stamp) && o.stamp.startsWith('Scale') && <p>{kmText(scaleOf(o.stampSize / engine.view.z, engine.doc.settings.km).km)} at this size. The numbers follow the width of the map, which you set under Map settings.</p>}
        </section>
      )}
      <h3>Whole settlements</h3>
      <Seg label="Whole settlements" value={o.stamp} items={[['@village', 'Village'], ['@town', 'Town'], ['@city', 'City']]} onPick={(v) => engine.setOption('stamp', v)} />
      <button className="low-btn" onClick={() => setPacks(true)}><Download size={14} /> {more ? `Get more stamps (${more} packs)` : 'Stamp packs'}</button>
      <input className="low-input" type="search" placeholder="Find a stamp" aria-label="Find a stamp" value={find} onChange={(e) => setFind(e.target.value)} />
      {(own.length > 0 || !q) && (
        <section className="map-pack">
          <h3>My stamps{own.length > 0 && <span>{own.length}</span>}</h3>
          {own.length > 0 ? (
            <div className="map-stamps" role="radiogroup" aria-label="My stamps">
              {own.map((n) => <Thumb key={n} name={n} on={o.stamp === n} onPick={() => engine.setOption('stamp', n)} />)}
            </div>
          ) : <p>Use your own pictures as stamps. PNG, WebP or SVG pictures without a background look best.</p>}
          <button className="low-btn" onClick={() => files.current?.click()}><ImagePlus size={14} /> Add pictures</button>
          <input ref={files} type="file" accept="image/png,image/webp,image/svg+xml,image/jpeg,image/gif" multiple hidden onChange={(e) => void add(e.target.files)} />
        </section>
      )}
      {signs.length > 0 && <div className="map-stamps" role="radiogroup" aria-label="Compass and scale">{signs.map((n) => <Thumb key={n} name={n} on={o.stamp === n} onPick={() => engine.setOption('stamp', n)} />)}</div>}
      {groups.map(({ p, names }) => (
        <section key={p.id} className="map-pack">
          <h3>{p.name}<span>{names.length}</span></h3>
          <div className="map-stamps" role="radiogroup" aria-label={p.name}>
            {names.map((n) => <Thumb key={n} name={n} on={o.stamp === n} onPick={() => engine.setOption('stamp', n)} />)}
          </div>
        </section>
      ))}
      {!groups.length && !elsewhere.length && !signs.length && !own.length && <p>No stamp has this name.</p>}
      {elsewhere.length > 0 && <p>Also in {elsewhere.map((p) => p.name).join(', ')}, which you can download.</p>}
    </>
  );
};

/** A name that is saved when you leave the field or press Enter. */
export const NameField: React.FC<{ value: string; label: string; autoFocus?: boolean; onSave: (v: string) => void }> = ({ value, label, autoFocus, onSave }) => {
  const [text, setText] = useState(value);
  const latest = useRef({ text, value, onSave });
  latest.current = { text, value, onSave };
  // The same name can stand in two fields; only the one that was typed in saves it.
  const typed = useRef(false);
  useEffect(() => setText(value), [value]);
  const save = () => {
    typed.current = false;
    const { text: t, value: v, onSave: done } = latest.current;
    if (t.trim() && t.trim() !== v) done(t.trim());
    else setText(v);
  };
  // Another place is chosen before the field loses the focus.
  useEffect(() => () => { const { text: t, value: v, onSave: done } = latest.current; if (typed.current && t.trim() && t.trim() !== v) done(t.trim()); }, []);
  return (
    <label className="map-field">
      <span>{label}</span>
      <input className="low-input" autoFocus={autoFocus} value={text} maxLength={80} onFocus={(e) => autoFocus && e.target.select()} onChange={(e) => { typed.current = true; setText(e.target.value); }} onBlur={save} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') save(); }} />
    </label>
  );
};

/** The colors that follow the style of the map, more of them, those used on this map, and any other. */
export const BorderColors: React.FC<{ engine: MapEngine; border?: MapBorder }> = ({ engine, border }) => {
  const look = styleOf(engine.doc.settings);
  const col = border ? border.col : engine.o.borderCol ?? undefined;
  const c = border ? border.c : engine.o.border;
  const pick = (next: { c: number; col?: string }) => {
    engine.setOption('border', next.c);
    engine.setOption('borderCol', next.col ?? null);
    if (border) engine.updateBorder(border.id, { c: next.c, col: next.col });
  };
  const known = new Set<string>(MORE_BORDER_COLORS.map((q) => q.ink));
  const own = [...new Set(engine.doc.borders.map((q) => q.col).filter((q): q is string => !!q && !known.has(q)))].slice(0, 7);
  // The picker reports every color on the way; only the last one is an edit.
  const wait = useRef<ReturnType<typeof setTimeout> | null>(null);
  const free = (hex: string) => {
    if (wait.current) clearTimeout(wait.current);
    wait.current = setTimeout(() => pick({ c: strokesOf(hex), col: hex }), 220);
  };
  const dot = (name: string, ink: string, on: boolean, next: { c: number; col?: string }) => (
    <button key={name} type="button" role="radio" aria-checked={on} title={name} aria-label={name} style={{ background: ink }} onClick={() => pick(next)} />
  );
  return (
    <div className="map-inks many" role="radiogroup" aria-label="Color">
      {BORDER_COLORS.map((q, i) => dot(q.name, look.borders[i], !col && c === i, { c: i }))}
      {MORE_BORDER_COLORS.map((q) => dot(q.name, q.ink, col === q.ink, { c: strokesOf(q.ink), col: q.ink }))}
      {own.map((q) => dot(q, q, col === q, { c: strokesOf(q), col: q }))}
      <input key={`${border?.id}${col}`} type="color" aria-label="Any color" title="Any color" defaultValue={col ?? BORDER_COLORS[c].ink} onChange={(e) => free(e.target.value)} />
    </div>
  );
};

const Borders: React.FC<PanelProps> = ({ engine }) => {
  const b = engine.picked?.kind === 'border' ? (engine.find(engine.picked) as MapBorder | undefined) : undefined;
  const { doc, o } = engine;
  if (b)
    return (
      <>
        <h2>Border</h2>
        <NameField key={b.id} label="Name" value={b.name} onSave={(name) => engine.updateBorder(b.id, { name })} />
        <BorderColors engine={engine} border={b} />
        <Seg label="Drawing on the map" value={o.borderDraw} items={[['new', 'New border'], ['add', 'Add land'], ['cut', 'Take away']] as const} onPick={(v) => engine.setOption('borderDraw', v)} />
        <Check on={b.coast === true} onChange={(on) => engine.borderCoast(b, on)}>Follow the coast</Check>
        <Check on={!b.plain} onChange={(on) => engine.updateBorder(b.id, { plain: on ? undefined : true })}>Shade the inside</Check>
        {b.at && <button className="low-btn" onClick={() => engine.updateBorder(b.id, { at: undefined })}><RotateCcw size={14} /> Put the name back in the middle</button>}
        <TimeFields key={`${b.id}t`} item={b} onChange={(t) => engine.setTimes('borders', b.id, t)} />
        <button className="low-btn danger" onClick={() => engine.removeBorder(b.id)}><Trash2 size={14} /> Remove border</button>
        <button className="low-btn" onClick={() => engine.choose(null)}>Back to all borders</button>
        <p>Land you add is taken from other borders. Drag the name on the map to move it.</p>
      </>
    );
  const mixed = doc.borders.some((q) => !q.plain !== o.borderShade);
  return (
    <>
      <h2>Borders</h2>
      <BorderColors engine={engine} />
      <Check on={o.borderCoast} onChange={(on) => engine.setOption('borderCoast', on)}>Follow the coast</Check>
      <Check on={o.borderClear} onChange={(on) => engine.setOption('borderClear', on)}>Stop at other borders</Check>
      <Check on={o.borderShade} onChange={(on) => engine.setOption('borderShade', on)}>Shade the inside</Check>
      {mixed && <button className="low-btn" onClick={() => engine.shadeAll(o.borderShade)}>{o.borderShade ? 'Shade all borders' : 'Remove the shading from all borders'}</button>}
      <p>Draw around an area and let go near the start. A rough line is enough.</p>
      <p><b>Change a border:</b> hold <kbd>Alt</kbd> over it. Drag with the left mouse button to add land, with the right one to take it away. Drag a name to move it.</p>
      {doc.borders.some((q) => !q.coast) && <button className="low-btn" onClick={() => engine.allToCoast()}>Fit all borders to the coast</button>}
      {doc.borders.length > 0 && (
        <div className="map-list">
          {doc.borders.map((q) => <button key={q.id} onClick={() => engine.choose({ kind: 'border', id: q.id })}><i style={{ background: borderInk(styleOf(doc.settings), q) }} />{q.name}</button>)}
        </div>
      )}
    </>
  );
};

const Places: React.FC<PanelProps> = ({ engine, maps, onNewMap }) => {
  const p = engine.picked?.kind === 'place' ? (engine.find(engine.picked) as MapPlace | undefined) : undefined;
  if (!p)
    return (
      <>
        <h2>Places</h2>
        <p>Click the map to name a place, or click a name to change or move it. A place can lead to another map: a city, a dungeon, an island.</p>
      </>
    );
  const known = p.map && maps.some((m) => m.toLowerCase() === p.map!.toLowerCase());
  return (
    <>
      <h2>Place</h2>
      <NameField key={p.id} label="Name" value={p.name} autoFocus={p.name === 'New place'} onSave={(name) => engine.updatePlace(p.id, { name })} />
      <Seg label="Size of the name" value={p.r} items={[[1, 'Small'], [2, 'Medium'], [3, 'Large']] as const} onPick={(r) => engine.updatePlace(p.id, { r })} />
      <label className="map-field">
        <span>Map behind this place</span>
        <select
          className="low-input"
          value={p.map ?? ''}
          onChange={(e) => {
            const v = e.target.value;
            if (v === '+') onNewMap(p);
            else engine.updatePlace(p.id, { map: v || undefined });
          }}
        >
          <option value="">None</option>
          {p.map && !known && <option value={p.map}>{mapName(p.map)} (missing)</option>}
          {maps.map((m) => <option key={m} value={known && m.toLowerCase() === p.map!.toLowerCase() ? p.map : m}>{mapName(m)}</option>)}
          <option value="+">New map…</option>
        </select>
      </label>
      {known && <button className="low-btn primary" onClick={() => void engine.travel(p)}>Travel there</button>}
      <TimeFields key={`${p.id}t`} item={p} onChange={(t) => engine.setTimes('places', p.id, t)} />
      <button className="low-btn danger" onClick={() => engine.removePlace(p.id)}><Trash2 size={14} /> Remove place</button>
    </>
  );
};

const Notes: React.FC<PanelProps> = ({ engine, notes, onOpenNote, onCreateNote }) => {
  const pins = engine.doc.notes;
  const onMap = useMemo(() => new Set(pins.map((n) => n.file.toLowerCase())), [pins]);
  const pin = engine.picked?.kind === 'pin' ? (engine.find(engine.picked) as MapPin | undefined) : undefined;
  return (
    <>
      <h2>Notes</h2>
      {pin && (
        <div className="map-picked">
          <b>{notes[pin.file]?.title ?? pin.file}</b>
          <small>{engine.whereIs(pin).join(' › ')}</small>
          <TimeFields key={`${pin.id}t`} item={pin} onChange={(t) => engine.setTimes('notes', pin.id, t)} />
          <div className="map-row">
            <button className="low-btn" disabled={!notes[pin.file]} onClick={() => onOpenNote(pin.file)}>Open</button>
            <button className="low-btn" onClick={() => { engine.choose(null); engine.removePin(pin.id); }}>Take off the map</button>
          </div>
        </div>
      )}
      <NotePicker
        notes={notes}
        onMap={onMap}
        chosen={engine.o.note}
        onChoose={(path) => {
          engine.setOption('note', path);
          engine.choose(null);
          if (path) {
            engine.say(`Click where “${notes[path]?.title ?? path}” belongs.`, 8000);
            engine.focus();
          }
        }}
        onCreate={(title) => void onCreateNote(title).then((path) => { if (path) { engine.setOption('note', path); engine.say('Click where the new note belongs.', 8000); } })}
      />
    </>
  );
};
