import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownToLine,
  ArrowRightToLine,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Minus,
  PanelRight,
  Plus,
  Search,
  X,
  ZoomIn,
} from 'lucide-react';
import type { MapIndexEntry, ParsedNote, ResolvedLink, VaultEntry, VaultSnapshot } from '../../../shared/types';
import {
  clampSpan,
  defaultSpan,
  GALLERY_CELL_MAX,
  GALLERY_CELL_MIN,
  GALLERY_GAP,
  gridMetrics,
  moveInOrder,
  orderImages,
  resolveGalleryGrid,
  type GalleryGrid,
} from '../../../shared/galleryGrid';
import type { CityTower } from '../../../shared/vaultCity';
import { mapName } from '../../../shared/map/locations';
import { MapsMenu, Picture, useMaps, usePicture } from './galleryMaps';
import { VaultCloud } from '../../start/VaultCloud';
import { mountLists } from '../../autolist/listPanel';
import { mountCode } from '../../code/mountCode';
import { renderMarkdownToHtml } from '../Editor/markdownRender';


export interface GalleryImage {
  path: string;
  name: string;
  modifiedAt: number;
  /** Notes that embed or link this image (first = primary). */
  notes: Array<{ path: string; line: number }>;
  /** For a map: changes with its file. */
  map?: string;
}

const NO_CITY: CityTower[] = [];

interface Props {
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  backlinksByTarget: Record<string, ResolvedLink[]>;
  grid: unknown;
  onSaveGrid: (next: GalleryGrid) => void;
  onOpenNote: (path: string, line?: number) => void;
  onOpenMap: (path: string) => void;
  /** Missing where maps can't be changed. */
  onSnapshot?: (s: VaultSnapshot) => void;
  onToast: (message: string) => void;
  /** Local graph for the side panel. */
  renderLocalGraph: (notePath: string) => React.ReactNode;
  /** Ask the gallery to focus an image (e.g. from Claude). */
  focusRequest?: { path: string; nonce: number } | null;
}

export function collectGalleryImages(
  entries: VaultEntry[],
  backlinksByTarget: Record<string, ResolvedLink[]>,
  maps: readonly MapIndexEntry[] = []
): GalleryImage[] {
  const shown = new Map(maps.filter((m) => m.gallery).map((m) => [m.path, m]));
  const known = new Set(entries.map((e) => e.path));
  return entries
    .filter((e) => (e.kind === 'attachment' && e.attachmentCategory === 'image') || shown.has(e.path))
    .map((e) => {
      const seen = new Set<string>();
      const refs: Array<{ path: string; line: number }> = [];
      const map = shown.get(e.path);
      // The note that describes a map comes first.
      if (map?.about && known.has(map.about)) {
        seen.add(map.about);
        refs.push({ path: map.about, line: 0 });
      }
      for (const l of backlinksByTarget[e.path] ?? []) {
        if (seen.has(l.sourcePath) || !l.sourcePath.toLowerCase().endsWith('.md')) continue;
        seen.add(l.sourcePath);
        refs.push({ path: l.sourcePath, line: l.line ?? 0 });
      }
      return { path: e.path, name: map ? mapName(e.path) : e.name, modifiedAt: e.modifiedAt, notes: refs, ...(map ? { map: map.stamp } : {}) };
    })
    .sort((a, b) => b.modifiedAt - a.modifiedAt);
}

const plural = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;
function countOf(all: GalleryImage[]): string {
  const maps = all.filter((i) => i.map).length;
  return maps ? `${plural(all.length - maps, 'image')}, ${plural(maps, 'map')}` : plural(all.length, 'image');
}

export const GalleryView: React.FC<Props> = ({
  entries,
  notes,
  backlinksByTarget,
  grid: gridProp,
  onSaveGrid,
  onOpenNote,
  onOpenMap,
  onSnapshot,
  onToast,
  renderLocalGraph,
  focusRequest,
}) => {
  const maps = useMaps(entries);
  const allImages = useMemo(() => collectGalleryImages(entries, backlinksByTarget, maps), [entries, backlinksByTarget, maps]);
  const [grid, setGrid] = useState<GalleryGrid>(() => resolveGalleryGrid(gridProp));
  const gridRef = useRef(grid);
  gridRef.current = grid;
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSaveRef = useRef(onSaveGrid);
  onSaveRef.current = onSaveGrid;

  /** Update the grid and save it shortly after (drags/resizes save once at the end). */
  const updateGrid = useCallback((fn: (g: GalleryGrid) => GalleryGrid, save = true) => {
    setGrid((g) => {
      const next = fn(g);
      gridRef.current = next;
      return next;
    });
    if (save) {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => onSaveRef.current(gridRef.current), 500);
    }
  }, []);
  useEffect(
    () => () => {
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        onSaveRef.current(gridRef.current);
      }
    },
    []
  );

  const [query, setQuery] = useState('');
  const [unusedOnly, setUnusedOnly] = useState(false);
  const ordered = useMemo(() => orderImages(allImages, grid.order), [allImages, grid.order]);
  const images = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ordered.filter((img) => {
      if (unusedOnly && img.notes.length > 0) return false;
      if (!q) return true;
      if (img.name.toLowerCase().includes(q)) return true;
      return img.notes.some((n) => (notes[n.path]?.title ?? n.path).toLowerCase().includes(q));
    });
  }, [ordered, query, unusedOnly, notes]);

  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const clicked = useRef<{ path: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  useEffect(() => () => { if (clicked.current) clearTimeout(clicked.current.timer); }, []);

  // ---- measure the scroll area: the fixed dimension decides columns (vertical) or rows (horizontal)
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 800, h: 600 });
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth - 24, h: el.clientHeight - 24 });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const vertical = grid.direction === 'vertical';
  const { count, size } = gridMetrics(vertical ? box.w : box.h, grid.cell);
  const spanOf = useCallback(
    (path: string): [number, number] => clampSpan(grid.spans[path] ?? [1, 1], grid.direction, count),
    [grid.spans, grid.direction, count]
  );

  // First size from the picture's shape, once it has loaded (only if the user never sized it).
  const onImageLoad = (path: string, img: HTMLImageElement) => {
    if (gridRef.current.spans[path] || !img.naturalWidth || !img.naturalHeight) return;
    const span = defaultSpan(path, img.naturalWidth / img.naturalHeight);
    updateGrid((g) => (g.spans[path] ? g : { ...g, spans: { ...g.spans, [path]: span } }));
  };

  // ---- smooth reflow: animate tiles from their old to their new place (FLIP)
  const itemEls = useRef(new Map<string, HTMLDivElement>());
  const lastPos = useRef(new Map<string, { x: number; y: number }>());
  const [dragId, setDragId] = useState<string | null>(null);
  useLayoutEffect(() => {
    const next = new Map<string, { x: number; y: number }>();
    for (const [id, el] of itemEls.current) {
      const pos = { x: el.offsetLeft, y: el.offsetTop };
      next.set(id, pos);
      const prev = lastPos.current.get(id);
      if (!prev || (prev.x === pos.x && prev.y === pos.y)) continue;
      el.style.transition = 'none';
      el.style.transform = `translate(${prev.x - pos.x}px, ${prev.y - pos.y}px)`;
      void el.offsetWidth; // apply the inverted position before animating back
      el.style.transition = 'transform 260ms cubic-bezier(.2,.8,.2,1)';
      el.style.transform = '';
    }
    lastPos.current = next;
  });

  // ---- drag to reorder (window listeners, so every tile can be dragged again and again)
  const [ghost, setGhost] = useState<{ path: string; x: number; y: number; w: number; h: number } | null>(null);
  const onTilePointerDown = (e: React.PointerEvent, path: string) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('.gg-resize')) return;
    e.preventDefault();
    const sx = e.clientX;
    const sy = e.clientY;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    let dragging = false;
    let lastTarget: string | null = null;
    const move = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
        dragging = true;
        setDragId(path);
        // Make sure every image has a place in the saved order before shuffling.
        updateGrid((g) => {
          const ids = orderImages(allImages, g.order).map((i) => i.path);
          return ids.join('\n') === g.order.join('\n') ? g : { ...g, order: ids };
        }, false);
      }
      setGhost({ path, x: ev.clientX - (sx - rect.left), y: ev.clientY - (sy - rect.top), w: rect.width, h: rect.height });
      const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-gg-id]');
      const target = under?.dataset.ggId ?? null;
      if (target && target !== path && target !== lastTarget) {
        lastTarget = target;
        updateGrid((g) => ({ ...g, order: moveInOrder(g.order, path, target) }), false);
      } else if (!target) lastTarget = null;
      // Auto-scroll near the edges
      const sc = scrollRef.current;
      if (sc) {
        const r = sc.getBoundingClientRect();
        const edge = 50;
        if (vertical) {
          if (ev.clientY < r.top + edge) sc.scrollTop -= 14;
          else if (ev.clientY > r.bottom - edge) sc.scrollTop += 14;
        } else if (ev.clientX < r.left + edge) sc.scrollLeft -= 14;
        else if (ev.clientX > r.right - edge) sc.scrollLeft += 14;
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (dragging) {
        setDragId(null);
        setGhost(null);
        updateGrid((g) => g); // save the new order
      } else {
        const idx = images.findIndex((img) => img.path === path);
        if (idx < 0) return;
        if (!images[idx].map) return setFocusIndex(idx);
        // A second click opens the map itself.
        if (clicked.current?.path === path) {
          clearTimeout(clicked.current.timer);
          clicked.current = null;
          onOpenMap(path);
        } else {
          if (clicked.current) clearTimeout(clicked.current.timer);
          clicked.current = { path, timer: setTimeout(() => { clicked.current = null; setFocusIndex(idx); }, 260) };
        }
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  // ---- resize a tile by its corner: snaps to whole cells, the rest of the grid reflows
  const [resizing, setResizing] = useState<string | null>(null);
  const onResizeDown = (e: React.PointerEvent, path: string) => {
    e.preventDefault();
    e.stopPropagation();
    const start = spanOf(path);
    const sx = e.clientX;
    const sy = e.clientY;
    const step = size + GALLERY_GAP;
    setResizing(path);
    const move = (ev: PointerEvent) => {
      const next = clampSpan(
        [start[0] + Math.round((ev.clientX - sx) / step), start[1] + Math.round((ev.clientY - sy) / step)],
        gridRef.current.direction,
        count
      );
      const cur = gridRef.current.spans[path];
      if (!cur || cur[0] !== next[0] || cur[1] !== next[1]) {
        updateGrid((g) => ({ ...g, spans: { ...g.spans, [path]: next } }), false);
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setResizing(null);
      updateGrid((g) => g);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  // Horizontal galleries scroll sideways with the mouse wheel.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || vertical) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [vertical]);

  const autoArrange = () => {
    updateGrid((g) => ({ ...g, order: [], spans: {} }));
    // Spans come back from each image's shape as they're measured again.
    requestAnimationFrame(() => {
      for (const [path, el] of itemEls.current) {
        const img = el.querySelector('img');
        if (img) onImageLoad(path, img);
      }
    });
  };

  // Focus requests (from Claude): clear filters, then open that image.
  useEffect(() => {
    if (!focusRequest) return;
    setQuery('');
    setUnusedOnly(false);
    const idx = ordered.findIndex((i) => i.path === focusRequest.path);
    if (idx >= 0) setFocusIndex(idx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest?.nonce]);

  const unusedCount = allImages.filter((i) => i.notes.length === 0).length;
  const gridStyle: React.CSSProperties = vertical
    ? { gridTemplateColumns: `repeat(${count}, ${size}px)`, gridAutoRows: `${size}px`, gridAutoFlow: 'row dense' }
    : { gridTemplateRows: `repeat(${count}, ${size}px)`, gridAutoColumns: `${size}px`, gridAutoFlow: 'column dense' };

  return (
    <div className="gallery-view">
      <div className="view-bar">
        <h2>Gallery</h2>
        <span className="view-count">
          {images.length === allImages.length
            ? countOf(allImages)
            : `${images.length.toLocaleString()} of ${allImages.length.toLocaleString()}`}
        </span>
        <span className="grow" />
        <div className="explorer-filter view-filter">
          <Search size={14} />
          <input
            className="low-input"
            aria-label="Filter by image or note name"
            placeholder="Filter by image or note"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
          />
        </div>
        <button
          className={`tool-text gallery-unused${unusedOnly ? ' pressed' : ''}`}
          aria-pressed={unusedOnly}
          title="Show only images that no note uses"
          onClick={() => setUnusedOnly(!unusedOnly)}
        >
          Unused <span className="view-count">{unusedCount}</span>
        </button>
        {onSnapshot && <MapsMenu maps={maps} onSnapshot={onSnapshot} onToast={onToast} />}
        <input
          className="gallery-cell"
          type="range"
          aria-label="Image size"
          title="Image size"
          min={GALLERY_CELL_MIN}
          max={GALLERY_CELL_MAX}
          step={10}
          value={grid.cell}
          onChange={(e) => updateGrid((g) => ({ ...g, cell: Number(e.target.value) }))}
        />
        <button className="icon-btn" title="Arrange again: newest first, sized by each picture's shape" aria-label="Arrange again" onClick={autoArrange}>
          <LayoutGrid size={15} />
        </button>
        <div className="seg gallery-dir" role="radiogroup" aria-label="Scroll direction">
          <button role="radio" aria-checked={vertical} className={`icon-btn${vertical ? ' active' : ''}`} title="Scroll down" aria-label="Scroll down" onClick={() => updateGrid((g) => ({ ...g, direction: 'vertical' }))}>
            <ArrowDownToLine size={15} />
          </button>
          <button role="radio" aria-checked={!vertical} className={`icon-btn${vertical ? '' : ' active'}`} title="Scroll sideways" aria-label="Scroll sideways" onClick={() => updateGrid((g) => ({ ...g, direction: 'horizontal' }))}>
            <ArrowRightToLine size={15} />
          </button>
        </div>
      </div>

      <div ref={scrollRef} className={`gallery-scroll ${vertical ? 'vertical' : 'horizontal'}`}>
        <div className="gallery-grid" style={gridStyle}>
          {images.map((img) => {
            const [c, r] = spanOf(img.path);
            const note = img.notes.length ? notes[img.notes[0].path]?.title ?? img.notes[0].path : null;
            return (
              <div
                key={img.path}
                data-gg-id={img.path}
                ref={(el) => {
                  if (el) itemEls.current.set(img.path, el);
                  else itemEls.current.delete(img.path);
                }}
                className={`gg-item ${img.notes.length === 0 ? 'unused' : ''} ${dragId === img.path ? 'placeholder' : ''} ${
                  resizing === img.path ? 'resizing' : ''
                }`}
                style={{ gridColumn: `span ${c}`, gridRow: `span ${r}` }}
                role="button"
                tabIndex={0}
                aria-label={img.map ? `Map: ${img.name}` : note ? `${img.name}, in ${note}` : `${img.name}, not used in any note`}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' && e.key !== ' ') return;
                  e.preventDefault();
                  setFocusIndex(images.indexOf(img));
                }}
                onPointerDown={(e) => onTilePointerDown(e, img.path)}
              >
                <Picture
                  path={img.path}
                  stamp={img.map}
                  alt={img.name}
                  loading="lazy"
                  decoding="async"
                  draggable={false}
                  onLoad={(e) => onImageLoad(img.path, e.currentTarget)}
                />
                <div className="gg-caption">
                  <b>{img.map ? img.name : note ?? 'Not in any note'}</b>
                  <span>{img.map ? 'Map. Double-click to open it.' : img.name}</span>
                </div>
                {!note && !img.map && <span className="gg-unused">Unused</span>}
                <div className="gg-size-badge">
                  {c}×{r}
                </div>
                <div className="gg-resize" onPointerDown={(e) => onResizeDown(e, img.path)} />
              </div>
            );
          })}
        </div>
        {images.length === 0 && (
          <div className="graph-empty">
            {allImages.length === 0 && <VaultCloud city={NO_CITY} place="center" />}
            <p>
              {allImages.length === 0
                ? 'No images yet. Paste or drop one into a note and it appears here.'
                : unusedOnly && !query.trim()
                  ? 'Every image is used in a note.'
                  : 'No image matches.'}
            </p>
          </div>
        )}
      </div>

      {ghost && (
        <div className="gg-ghost" style={{ left: ghost.x, top: ghost.y, width: ghost.w, height: ghost.h }}>
          <Picture path={ghost.path} stamp={images.find((i) => i.path === ghost.path)?.map} alt="" draggable={false} />
        </div>
      )}

      {focusIndex !== null && images[focusIndex] && (
        <GalleryLightbox
          images={images}
          index={focusIndex}
          notes={notes}
          entries={entries}
          onIndex={setFocusIndex}
          onClose={() => setFocusIndex(null)}
          onOpenNote={(p, line) => {
            setFocusIndex(null);
            onOpenNote(p, line);
          }}
          onOpenMap={(p) => {
            setFocusIndex(null);
            onOpenMap(p);
          }}
          renderLocalGraph={renderLocalGraph}
        />
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------------------------
// Focus view (lightbox)

interface LightboxProps {
  images: GalleryImage[];
  index: number;
  notes: Record<string, ParsedNote>;
  entries: VaultEntry[];
  onIndex: (i: number) => void;
  onClose: () => void;
  onOpenNote: (path: string, line?: number) => void;
  onOpenMap: (path: string) => void;
  renderLocalGraph: (notePath: string) => React.ReactNode;
}

const PANEL_KEY = 'osmium.gallery.notePanel';
/** Thumbnails kept on each side of the current one; the pictures are the full files. */
const STRIP = 7;

const GalleryLightbox: React.FC<LightboxProps> = ({ images, index, notes, entries, onIndex, onClose, onOpenNote, onOpenMap, renderLocalGraph }) => {
  const img = images[index];
  const [noteIdx, setNoteIdx] = useState(0);
  const notePath = img.notes[noteIdx]?.path ?? img.notes[0]?.path;
  const note = notePath ? notes[notePath] : undefined;
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [magnifier, setMagnifier] = useState(false);
  const [showNote, setShowNote] = useState(() => localStorage.getItem(PANEL_KEY) !== 'off');
  const togglePanel = useCallback(
    () =>
      setShowNote((v) => {
        localStorage.setItem(PANEL_KEY, v ? 'off' : 'on');
        return !v;
      }),
    []
  );
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [lens, setLens] = useState<{ x: number; y: number; bx: number; by: number } | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setNoteIdx(0);
    setLens(null);
    setSize(null);
  }, [index]);

  const go = useCallback((d: number) => onIndex((index + d + images.length) % images.length), [index, images.length, onIndex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'Escape') onClose();
      else if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(8, z * 1.25));
      else if (e.key === '-') setZoom((z) => Math.max(1, z / 1.25));
      else if (e.key === '0') {
        setZoom(1);
        setPan({ x: 0, y: 0 });
      } else if (e.key.toLowerCase() === 'm') setMagnifier((m) => !m);
      else if (e.key.toLowerCase() === 'i') togglePanel();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [go, onClose, togglePanel]);

  const previewHtml = useMemo(
    () => (note ? renderMarkdownToHtml(note.contentWithoutFrontmatter.slice(0, 20000), entries, notes) : ''),
    [note, entries, notes]
  );

  const preview = useRef<HTMLDivElement>(null);
  const openNote = useRef(onOpenNote);
  openNote.current = onOpenNote;
  useLayoutEffect(() => {
    if (preview.current && note) return mountLists(preview.current, note.path, (p) => openNote.current(p));
  }, [previewHtml]);
  useLayoutEffect(() => {
    if (preview.current) mountCode(preview.current);
  });

  // Wheel zoom around the cursor.
  const onWheel = (e: React.WheelEvent) => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const cx = e.clientX - rect.left - rect.width / 2;
    const cy = e.clientY - rect.top - rect.height / 2;
    const next = Math.min(8, Math.max(1, zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    const k = next / zoom;
    setPan(next === 1 ? { x: 0, y: 0 } : { x: cx - (cx - pan.x) * k, y: cy - (cy - pan.y) * k });
    setZoom(next);
  };

  // Drag to pan when zoomed; a click (no drag) opens the note.
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const sx = e.clientX;
    const sy = e.clientY;
    const orig = { ...pan };
    let moved = false;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const target = e.currentTarget as HTMLElement;
    const onMove = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 4) moved = true;
      if (zoom > 1 && moved) setPan({ x: orig.x + ev.clientX - sx, y: orig.y + ev.clientY - sy });
    };
    const onUp = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      if (!moved && notePath && !img.map) onOpenNote(notePath, img.notes[noteIdx]?.line);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (!magnifier || !imgRef.current) return;
    const r = imgRef.current.getBoundingClientRect();
    const fx = (e.clientX - r.left) / r.width;
    const fy = (e.clientY - r.top) / r.height;
    if (fx < 0 || fy < 0 || fx > 1 || fy > 1) return setLens(null);
    const stage = stageRef.current!.getBoundingClientRect();
    setLens({ x: e.clientX - stage.left, y: e.clientY - stage.top, bx: fx, by: fy });
  };

  const first = Math.max(0, Math.min(index - STRIP, images.length - STRIP * 2 - 1));
  // A map's small picture is there at once; the sharp one takes a moment.
  const small = usePicture(img.path, img.map, 960);
  const large = usePicture(img.path, img.map, 2560);
  const url = large ?? small;
  const LENS = 190;
  const LENS_ZOOM = 3;
  const imgRect = imgRef.current?.getBoundingClientRect();

  return createPortal(
    <div className="lightbox" role="dialog" aria-label={`Image ${index + 1} of ${images.length}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="lightbox-main">
        <div className="lightbox-top">
          <div className="lightbox-name" title={img.path}>
            <b>{img.name}</b>
            <span>
              {index + 1} of {images.length}
              {size && `, ${size.w} × ${size.h}`}
            </span>
          </div>
          <div className="lightbox-tools">
            <button className="lb-btn" title="Zoom out (−)" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(1, z / 1.25))}>
              <Minus size={15} />
            </button>
            <button
              className="lightbox-zoom"
              title="Fit to the window (0)"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button className="lb-btn" title="Zoom in (+)" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(8, z * 1.25))}>
              <Plus size={15} />
            </button>
            <button
              className={`lb-btn ${magnifier ? 'active' : ''}`}
              title="Magnifier (M)"
              aria-label="Magnifier"
              aria-pressed={magnifier}
              onClick={() => {
                setMagnifier((m) => !m);
                setLens(null);
              }}
            >
              <ZoomIn size={15} />
            </button>
            <button className={`lb-btn lb-panel ${showNote ? 'active' : ''}`} title="Note beside the image (I)" aria-label="Note beside the image" aria-pressed={showNote} onClick={togglePanel}>
              <PanelRight size={15} />
            </button>
            {img.map && <button className="low-btn" onClick={() => onOpenMap(img.path)}>Open map</button>}
            <button className="lb-btn" title="Close (Esc)" aria-label="Close" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>

        <div
          ref={stageRef}
          className={`lightbox-stage ${zoom > 1 ? 'zoomed' : ''} ${magnifier ? 'magnifying' : ''}`}
          onWheel={onWheel}
          onMouseMove={onMouseMove}
          onMouseLeave={() => setLens(null)}
        >
          {!url && <span className="gg-map-wait">Drawing the map…</span>}
          <img
            ref={imgRef}
            src={url ?? undefined}
            hidden={!url}
            alt={img.name}
            title={img.map ? 'Double-click to open the map' : undefined}
            draggable={false}
            onDoubleClick={() => img.map && onOpenMap(img.path)}
            onPointerDown={onPointerDown}
            onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
          />
          {magnifier && lens && imgRect && (
            <div
              className="lightbox-lens"
              style={{
                left: lens.x - LENS / 2,
                top: lens.y - LENS / 2,
                width: LENS,
                height: LENS,
                backgroundImage: `url("${url}")`,
                backgroundSize: `${imgRect.width * LENS_ZOOM}px ${imgRect.height * LENS_ZOOM}px`,
                backgroundPosition: `${-(lens.bx * imgRect.width * LENS_ZOOM - LENS / 2)}px ${-(lens.by * imgRect.height * LENS_ZOOM - LENS / 2)}px`,
              }}
            />
          )}
          <button className="lb-nav prev" title="Previous (←)" aria-label="Previous image" disabled={images.length < 2} onClick={() => go(-1)}>
            <ChevronLeft size={22} />
          </button>
          <button className="lb-nav next" title="Next (→)" aria-label="Next image" disabled={images.length < 2} onClick={() => go(1)}>
            <ChevronRight size={22} />
          </button>
        </div>
        {images.length > 1 && (
          <div className="lightbox-strip">
            {images.slice(first, first + STRIP * 2 + 1).map((other, i) => (
              <button key={other.path} className={first + i === index ? 'active' : ''} aria-label={other.name} aria-current={first + i === index || undefined} onClick={() => onIndex(first + i)}>
                <Picture path={other.path} stamp={other.map} alt="" decoding="async" draggable={false} />
              </button>
            ))}
          </div>
        )}
      </div>

      {showNote && (
      <aside className="lightbox-side">
        {notePath && note ? (
          <>
            <div className="lb-side-head">
              <span className="lb-side-title" title={notePath}>
                {note.title}
              </span>
              <button className="low-btn" onClick={() => onOpenNote(notePath, img.notes[noteIdx]?.line)} title={img.map ? undefined : 'Or click the image'}>
                Open note
              </button>
            </div>
            {img.notes.length > 1 && (
              <div className="lb-side-tabs">
                {img.notes.map((n, i) => (
                  <button key={n.path} className={i === noteIdx ? 'active' : ''} onClick={() => setNoteIdx(i)} title={n.path}>
                    {notes[n.path]?.title ?? n.path}
                  </button>
                ))}
              </div>
            )}
            <div ref={preview} className="lb-side-preview markdown-reading" dangerouslySetInnerHTML={{ __html: previewHtml }} />
                        <div className="lb-side-graph">{renderLocalGraph(notePath)}</div>
          </>
        ) : (
          <div className="lb-side-empty">
            <div className="lb-side-title">{img.map ? 'No note about this map yet' : 'Not used in any note'}</div>
            <div className="lb-side-empty-hint">{img.map ? 'Open the map and press Note about this map to write one.' : 'This image is in your vault but no note shows it. Drag it from the file list into a note to use it.'}</div>
          </div>
        )}
      </aside>
      )}
    </div>,
    document.body
  );
};
