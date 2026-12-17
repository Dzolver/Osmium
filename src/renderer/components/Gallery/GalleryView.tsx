import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Images,
  LayoutGrid,
  Maximize,
  Minus,
  Plus,
  Search,
  X,
  ZoomIn,
} from 'lucide-react';
import type { ParsedNote, ResolvedLink, VaultEntry } from '../../../shared/types';
import {
  collageBounds,
  collageHeight,
  collageTilt,
  collageWidth,
  placeNewItems,
  relaxStep,
  type CollageItem,
} from '../../../shared/galleryLayout';
import { renderMarkdownToHtml } from '../Editor/markdownRender';
import { useAppearance } from '../../theme/useAppearance';

/** path -> [x, y, width, height?] */
type Layout = Record<string, [number, number, number] | [number, number, number, number]>;

export interface GalleryImage {
  path: string;
  name: string;
  modifiedAt: number;
  /** Notes that embed or link this image (first = primary). */
  notes: Array<{ path: string; line: number }>;
}

interface Props {
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  backlinksByTarget: Record<string, ResolvedLink[]>;
  layout: Layout | undefined;
  onSaveLayout: (next: Layout) => void;
  onOpenNote: (path: string, line?: number) => void;
  /** Local graph for the side panel. */
  renderLocalGraph: (notePath: string) => React.ReactNode;
  /** Ask the gallery to focus an image (e.g. from Claude). */
  focusRequest?: { path: string; nonce: number } | null;
}

export function collectGalleryImages(
  entries: VaultEntry[],
  backlinksByTarget: Record<string, ResolvedLink[]>
): GalleryImage[] {
  return entries
    .filter((e) => e.kind === 'attachment' && e.attachmentCategory === 'image')
    .map((e) => {
      const seen = new Set<string>();
      const refs: Array<{ path: string; line: number }> = [];
      for (const l of backlinksByTarget[e.path] ?? []) {
        if (seen.has(l.sourcePath) || !l.sourcePath.toLowerCase().endsWith('.md')) continue;
        seen.add(l.sourcePath);
        refs.push({ path: l.sourcePath, line: l.line ?? 0 });
      }
      return { path: e.path, name: e.name, modifiedAt: e.modifiedAt, notes: refs };
    })
    .sort((a, b) => b.modifiedAt - a.modifiedAt);
}

export const GalleryView: React.FC<Props> = ({
  entries,
  notes,
  backlinksByTarget,
  layout,
  onSaveLayout,
  onOpenNote,
  renderLocalGraph,
  focusRequest,
}) => {
  const eink = useAppearance() === 'eink';
  const allImages = useMemo(() => collectGalleryImages(entries, backlinksByTarget), [entries, backlinksByTarget]);
  const [query, setQuery] = useState('');
  const [unusedOnly, setUnusedOnly] = useState(false);
  const images = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allImages.filter((img) => {
      if (unusedOnly && img.notes.length > 0) return false;
      if (!q) return true;
      if (img.name.toLowerCase().includes(q)) return true;
      return img.notes.some((n) => (notes[n.path]?.title ?? n.path).toLowerCase().includes(q));
    });
  }, [allImages, query, unusedOnly, notes]);

  const [focusIndex, setFocusIndex] = useState<number | null>(null);

  // ---- collage state (kept in refs; positions are written straight to the DOM each frame) ----
  const stageRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<HTMLDivElement | null>(null);
  const itemEls = useRef(new Map<string, HTMLDivElement>());
  const itemsRef = useRef(new Map<string, CollageItem>());
  const aspectRef = useRef(new Map<string, number>());
  const camRef = useRef({ x: 0, y: 0, zoom: 1 });
  const dragRef = useRef<{ id: string; offX: number; offY: number } | null>(null);
  const rafRef = useRef<number | null>(null);
  const dirtyRef = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const onSaveRef = useRef(onSaveLayout);
  onSaveRef.current = onSaveLayout;
  const [zoomLabel, setZoomLabel] = useState(100);
  /** Images placed automatically and not yet moved by the user: re-laid out when their real sizes load. */
  const autoIdsRef = useRef(new Set<string>());
  const relayoutTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const applyCamera = useCallback(() => {
    const cam = camRef.current;
    if (worldRef.current) worldRef.current.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.zoom})`;
    if (stageRef.current) {
      stageRef.current.style.backgroundSize = `${24 * cam.zoom}px ${24 * cam.zoom}px`;
      stageRef.current.style.backgroundPosition = `${cam.x}px ${cam.y}px`;
    }
    setZoomLabel(Math.round(cam.zoom * 100));
  }, []);

  const paint = useCallback(() => {
    const dragging = dragRef.current?.id;
    for (const [id, it] of itemsRef.current) {
      const el = itemEls.current.get(id);
      if (!el) continue;
      const tilt = eink ? 0 : collageTilt(id);
      el.style.width = `${it.w}px`;
      el.style.height = `${it.h}px`;
      el.style.transform = `translate(${it.x}px, ${it.y}px) rotate(${dragging === id ? 0 : tilt}deg) scale(${dragging === id ? 1.04 : 1})`;
      el.style.zIndex = dragging === id ? '5' : '';
    }
  }, [eink]);

  const scheduleSave = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      const next: Layout = { ...(layoutRef.current ?? {}) };
      for (const [id, it] of itemsRef.current) next[id] = [Math.round(it.x), Math.round(it.y), Math.round(it.w), Math.round(it.h)];
      onSaveRef.current(next);
    }, 700);
  }, []);

  /** Run the bubble relaxation until everything has settled. */
  const startLoop = useCallback(() => {
    if (rafRef.current != null) return;
    let calmFrames = 0;
    let frames = 0;
    const step = () => {
      frames += 1;
      const list = [...itemsRef.current.values()];
      const moved = relaxStep(list, dragRef.current?.id ?? null, eink ? 0.5 : 0.16);
      paint();
      if (moved > 0.15 || dragRef.current) {
        dirtyRef.current = true;
        calmFrames = 0;
      } else calmFrames += 1;
      // Settled, or a safety stop after ~15 s of pushing (never spin forever).
      if (calmFrames > 8 || (frames > 900 && !dragRef.current)) {
        rafRef.current = null;
        if (dirtyRef.current) {
          dirtyRef.current = false;
          scheduleSave();
        }
        return;
      }
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  }, [paint, scheduleSave, eink]);

  useEffect(
    () => () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      if (saveTimer.current) clearTimeout(saveTimer.current);
    },
    []
  );

  // Build/refresh collage items when the set of images changes.
  useLayoutEffect(() => {
    const items = itemsRef.current;
    const present = new Set(allImages.map((i) => i.path));
    for (const id of [...items.keys()]) if (!present.has(id)) items.delete(id);
    const toPlace: Array<{ id: string; w: number; h: number }> = [];
    for (const img of allImages) {
      if (items.has(img.path)) continue;
      const saved = layoutRef.current?.[img.path];
      const w = saved?.[2] ?? collageWidth(img.path);
      const h = saved?.[3] ?? collageHeight(w, aspectRef.current.get(img.path));
      if (saved) items.set(img.path, { id: img.path, x: saved[0], y: saved[1], w, h });
      else toPlace.push({ id: img.path, w, h });
    }
    if (toPlace.length) {
      const fixed = [...items.values()];
      for (const it of placeNewItems(fixed, toPlace)) {
        items.set(it.id, it);
        autoIdsRef.current.add(it.id);
      }
      dirtyRef.current = true;
    }
    paint();
    startLoop();
  }, [allImages, paint, startLoop]);

  // Re-paint after filtering re-mounts items.
  useLayoutEffect(() => paint(), [images, paint]);

  const fitView = useCallback(() => {
    const stage = stageRef.current;
    const list = images.map((i) => itemsRef.current.get(i.path)).filter((x): x is CollageItem => Boolean(x));
    const b = collageBounds(list);
    if (!stage || !b) return;
    const pad = 60;
    const zoom = Math.min(1.6, Math.max(0.1, Math.min((stage.clientWidth - pad * 2) / (b.maxX - b.minX), (stage.clientHeight - pad * 2) / (b.maxY - b.minY))));
    camRef.current = {
      zoom,
      x: stage.clientWidth / 2 - ((b.minX + b.maxX) / 2) * zoom,
      y: stage.clientHeight / 2 - ((b.minY + b.maxY) / 2) * zoom,
    };
    applyCamera();
  }, [images, applyCamera]);

  const allImagesRef = useRef(allImages);
  allImagesRef.current = allImages;
  const fitViewRef = useRef(fitView);
  fitViewRef.current = fitView;
  const fittedOnceAfterLoad = useRef(false);

  // Fit once when first shown.
  const fittedRef = useRef(false);
  useEffect(() => {
    if (fittedRef.current || images.length === 0) return;
    fittedRef.current = true;
    requestAnimationFrame(() => fitView());
  }, [images.length, fitView]);

  const zoomBy = (factor: number, cx?: number, cy?: number) => {
    const stage = stageRef.current;
    if (!stage) return;
    const cam = camRef.current;
    const sx = cx ?? stage.clientWidth / 2;
    const sy = cy ?? stage.clientHeight / 2;
    const next = Math.min(3, Math.max(0.1, cam.zoom * factor));
    const wx = (sx - cam.x) / cam.zoom;
    const wy = (sy - cam.y) / cam.zoom;
    camRef.current = { zoom: next, x: sx - wx * next, y: sy - wy * next };
    applyCamera();
  };

  const rearrange = () => {
    const ordered = allImages.map((img) => {
      const w = collageWidth(img.path);
      return { id: img.path, w, h: collageHeight(w, aspectRef.current.get(img.path)) };
    });
    itemsRef.current.clear();
    autoIdsRef.current.clear();
    for (const it of placeNewItems([], ordered)) {
      itemsRef.current.set(it.id, it);
      autoIdsRef.current.add(it.id);
    }
    dirtyRef.current = true;
    paint();
    startLoop();
    requestAnimationFrame(() => fitView());
  };

  // ---- pointer handling: drag images, pan the background, wheel zoom ----
  const onStagePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const cam = camRef.current;
    const toWorld = (cx: number, cy: number) => ({ x: (cx - rect.left - cam.x) / cam.zoom, y: (cy - rect.top - cam.y) / cam.zoom });
    const itemEl = (e.target as HTMLElement).closest<HTMLElement>('[data-gallery-id]');
    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;
    stage.setPointerCapture(e.pointerId);

    if (itemEl) {
      const id = itemEl.dataset.galleryId!;
      const it = itemsRef.current.get(id);
      if (!it) return;
      const w0 = toWorld(e.clientX, e.clientY);
      const offX = w0.x - it.x;
      const offY = w0.y - it.y;
      const onMove = (ev: PointerEvent) => {
        if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
        if (!moved) {
          moved = true;
          autoIdsRef.current.delete(id);
          dragRef.current = { id, offX, offY };
          itemEl.classList.add('dragging');
          startLoop();
        }
        const w = toWorld(ev.clientX, ev.clientY);
        it.x = w.x - offX;
        it.y = w.y - offY;
      };
      const onUp = () => {
        stage.removeEventListener('pointermove', onMove);
        stage.removeEventListener('pointerup', onUp);
        stage.removeEventListener('pointercancel', onUp);
        itemEl.classList.remove('dragging');
        if (moved) {
          dragRef.current = null;
          dirtyRef.current = true;
          startLoop();
        } else {
          const idx = images.findIndex((img) => img.path === id);
          if (idx >= 0) setFocusIndex(idx);
        }
      };
      stage.addEventListener('pointermove', onMove);
      stage.addEventListener('pointerup', onUp);
      stage.addEventListener('pointercancel', onUp);
      return;
    }

    // Background: pan
    const orig = { ...camRef.current };
    const onMove = (ev: PointerEvent) => {
      camRef.current = { ...orig, x: orig.x + ev.clientX - startX, y: orig.y + ev.clientY - startY };
      applyCamera();
    };
    const onUp = () => {
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerup', onUp);
      stage.removeEventListener('pointercancel', onUp);
    };
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerup', onUp);
    stage.addEventListener('pointercancel', onUp);
  };

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      zoomBy(e.deltaY < 0 ? 1.1 : 0.9, e.clientX - rect.left, e.clientY - rect.top);
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onImageLoad = (id: string, img: HTMLImageElement) => {
    if (!img.naturalWidth || !img.naturalHeight) return;
    const aspect = img.naturalWidth / img.naturalHeight;
    const prev = aspectRef.current.get(id);
    aspectRef.current.set(id, aspect);
    const it = itemsRef.current.get(id);
    if (!it) return;
    const h = collageHeight(it.w, aspect);
    if (Math.abs(h - it.h) <= 1 && prev !== undefined) return;
    it.h = h;
    if (autoIdsRef.current.has(id)) {
      // Lay the automatically placed images out again with their real sizes (no overlap, no jiggle).
      if (relayoutTimer.current) clearTimeout(relayoutTimer.current);
      relayoutTimer.current = setTimeout(() => {
        const auto = [...autoIdsRef.current].map((a) => itemsRef.current.get(a)).filter((x): x is CollageItem => Boolean(x));
        const fixed = [...itemsRef.current.values()].filter((x) => !autoIdsRef.current.has(x.id));
        const order = allImagesRef.current.map((i) => i.path);
        auto.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
        for (const it2 of placeNewItems(fixed, auto.map((a) => ({ id: a.id, w: a.w, h: a.h })))) {
          const cur = itemsRef.current.get(it2.id);
          if (cur) Object.assign(cur, { x: it2.x, y: it2.y });
        }
        dirtyRef.current = true;
        paint();
        startLoop();
        if (!fittedOnceAfterLoad.current) {
          fittedOnceAfterLoad.current = true;
          requestAnimationFrame(() => fitViewRef.current());
        }
      }, 150);
      return;
    }
    paint();
    startLoop();
  };

  // Focus requests (from Claude): clear filters, then open that image.
  useEffect(() => {
    if (!focusRequest) return;
    setQuery('');
    setUnusedOnly(false);
    const idx = allImages.findIndex((i) => i.path === focusRequest.path);
    if (idx >= 0) setFocusIndex(idx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest?.nonce]);

  const unusedCount = allImages.filter((i) => i.notes.length === 0).length;

  return (
    <div className="gallery-view">
      <div className="gallery-toolbar">
        <Images size={15} />
        <span className="gallery-title">Gallery</span>
        <span className="gallery-count">
          {images.length === allImages.length ? `${allImages.length} images` : `${images.length} of ${allImages.length}`}
        </span>
        <div className="gallery-search">
          <Search size={13} />
          <input
            placeholder="Find by image or note name…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
          />
        </div>
        <label className="gallery-check" title="Images that no note uses">
          <input type="checkbox" checked={unusedOnly} onChange={(e) => setUnusedOnly(e.target.checked)} />
          Unused ({unusedCount})
        </label>
        <span style={{ flex: 1 }} />
        <button className="icon-btn" title="Tidy the collage" onClick={rearrange}>
          <LayoutGrid size={14} />
        </button>
        <button className="icon-btn" title="Zoom out" onClick={() => zoomBy(0.8)}>
          <Minus size={14} />
        </button>
        <span className="gallery-zoom">{zoomLabel}%</span>
        <button className="icon-btn" title="Zoom in" onClick={() => zoomBy(1.25)}>
          <Plus size={14} />
        </button>
        <button className="icon-btn" title="Fit all" onClick={fitView}>
          <Maximize size={14} />
        </button>
      </div>

      <div ref={stageRef} className="gallery-stage" onPointerDown={onStagePointerDown}>
        <div ref={worldRef} className="gallery-world">
          {images.map((img) => (
            <div
              key={img.path}
              data-gallery-id={img.path}
              className={`gallery-item ${img.notes.length === 0 ? 'unused' : ''}`}
              ref={(el) => {
                if (el) itemEls.current.set(img.path, el);
                else itemEls.current.delete(img.path);
              }}
              title={img.notes.length ? `${img.name} — in “${notes[img.notes[0].path]?.title ?? img.notes[0].path}”` : `${img.name} — not used in any note`}
            >
              <img
                src={window.osmium.getAssetUrl(img.path)}
                alt={img.name}
                loading="lazy"
                decoding="async"
                draggable={false}
                onLoad={(e) => onImageLoad(img.path, e.currentTarget)}
              />
              <div className="gallery-caption">
                {img.notes.length ? notes[img.notes[0].path]?.title ?? img.notes[0].path : 'Unused'}
              </div>
            </div>
          ))}
        </div>
        {allImages.length === 0 && (
          <div className="gallery-empty">
            <Images size={28} />
            <div>No images yet.</div>
            <div className="gallery-empty-hint">Paste or drop an image into a note and it appears here.</div>
          </div>
        )}
      </div>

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
  renderLocalGraph: (notePath: string) => React.ReactNode;
}

const GalleryLightbox: React.FC<LightboxProps> = ({ images, index, notes, entries, onIndex, onClose, onOpenNote, renderLocalGraph }) => {
  const img = images[index];
  const [noteIdx, setNoteIdx] = useState(0);
  const notePath = img.notes[noteIdx]?.path ?? img.notes[0]?.path;
  const note = notePath ? notes[notePath] : undefined;
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [magnifier, setMagnifier] = useState(false);
  const [lens, setLens] = useState<{ x: number; y: number; bx: number; by: number } | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setNoteIdx(0);
    setLens(null);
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
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [go, onClose]);

  const previewHtml = useMemo(
    () => (note ? renderMarkdownToHtml(note.contentWithoutFrontmatter.slice(0, 20000), entries, notes) : ''),
    [note, entries, notes]
  );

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
      if (!moved && notePath) onOpenNote(notePath, img.notes[noteIdx]?.line);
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

  const url = window.osmium.getAssetUrl(img.path);
  const LENS = 190;
  const LENS_ZOOM = 3;
  const imgRect = imgRef.current?.getBoundingClientRect();

  return createPortal(
    <div className="lightbox" role="dialog" aria-label={`Image ${index + 1} of ${images.length}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="lightbox-main">
        <div className="lightbox-top">
          <span className="lightbox-counter">
            {index + 1} / {images.length}
          </span>
          <span className="lightbox-name" title={img.path}>
            {img.name}
          </span>
          <span style={{ flex: 1 }} />
          <button className="lb-btn" title="Zoom out (−)" onClick={() => setZoom((z) => Math.max(1, z / 1.25))}>
            <Minus size={15} />
          </button>
          <span className="lightbox-zoom">{Math.round(zoom * 100)}%</span>
          <button className="lb-btn" title="Zoom in (+)" onClick={() => setZoom((z) => Math.min(8, z * 1.25))}>
            <Plus size={15} />
          </button>
          <button
            className={`lb-btn ${magnifier ? 'active' : ''}`}
            title="Magnifier (M)"
            aria-pressed={magnifier}
            onClick={() => {
              setMagnifier((m) => !m);
              setLens(null);
            }}
          >
            <ZoomIn size={15} />
          </button>
          <button className="lb-btn" title="Close (Esc)" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div
          ref={stageRef}
          className={`lightbox-stage ${zoom > 1 ? 'zoomed' : ''} ${magnifier ? 'magnifying' : ''}`}
          onWheel={onWheel}
          onMouseMove={onMouseMove}
          onMouseLeave={() => setLens(null)}
        >
          <img
            ref={imgRef}
            src={url}
            alt={img.name}
            draggable={false}
            onPointerDown={onPointerDown}
            title={notePath ? 'Click to open the note' : undefined}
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
          <button className="lb-nav prev" title="Previous (←)" onClick={() => go(-1)}>
            <ChevronLeft size={28} />
          </button>
          <button className="lb-nav next" title="Next (→)" onClick={() => go(1)}>
            <ChevronRight size={28} />
          </button>
        </div>
        <div className="lightbox-hint">Click the image to open its note · ← → to browse · scroll to zoom · M for magnifier</div>
      </div>

      <aside className="lightbox-side">
        {notePath && note ? (
          <>
            <div className="lb-side-head">
              <FileText size={14} />
              <span className="lb-side-title" title={notePath}>
                {note.title}
              </span>
              <button className="low-btn" onClick={() => onOpenNote(notePath, img.notes[noteIdx]?.line)} title="Open this note">
                <ExternalLink size={13} /> Open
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
            <div className="lb-side-preview markdown-reading" dangerouslySetInnerHTML={{ __html: previewHtml }} />
            <div className="lb-side-graph-label">Connected notes</div>
            <div className="lb-side-graph">{renderLocalGraph(notePath)}</div>
          </>
        ) : (
          <div className="lb-side-empty">
            <div className="lb-side-title">Not used in any note</div>
            <div className="lb-side-empty-hint">This image is in your vault but no note shows it. Drag it from the file explorer into a note to use it.</div>
          </div>
        )}
      </aside>
    </div>,
    document.body
  );
};
