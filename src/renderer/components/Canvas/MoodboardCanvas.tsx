import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Clock, Download, Feather, Grid3x3, ListPlus, Maximize, Minus, MonitorPlay, Plus, Redo2, Undo2, X } from 'lucide-react';
import { CANVAS_CARD_COLORS, classifyAttachment, getPosixBasename } from '../../../shared/constants';
import {
  applyCanvasPatch, boundsOf, canvasPatch, CANVAS_GRID, cleanCanvasEdge, cleanCanvasNode, commitCanvas, copyItems, emptyCanvas, framesInOrder,
  isInside, isSolid, mergeCanvas, parseCanvas, patchIsEmpty, sameCanvas, serializeCanvas, snapTo, tidyCanvas, type Box, type CanvasPatch,
} from '../../../shared/canvas/canvasDoc';
import { dist, EdgeRouter, facingSide, nearestSide, OPPOSITE, portOf, routeElbow, SIDE_DIR, type Pt } from '../../../shared/canvas/canvasRoute';
import { addStroke, inkNode, isNextTo, NIBS, penStroke } from '../../../shared/canvas/canvasInk';
import { cleanLook, type PageLook } from '../../../shared/paper';
import { quillLine, type QPt } from '../../../shared/quill';
import { addRelative, connectPeople, familyFromNotes, isPerson, kinLines, layoutFamilies, layoutFamily, personText, yearsIn, type Added, type Relative } from '../../../shared/canvas/family';
import { buildTemplate, CANVAS_ELEMENTS, CANVAS_TEMPLATES, canvasElement, newElement, type CanvasElementId } from '../../../shared/canvas/canvasElements';
import type {
  CanvasDocument, CanvasEdge, CanvasNode, CanvasShape, CanvasSide, CanvasTextStyle, ParsedNote, UserProfile, VaultEntry, VaultSnapshot,
} from '../../../shared/types';
import { isMac } from '../../commands/commands';
import { linkName } from '../Kanban/kanbanParts';
import { MenuButton, MenuItem } from '../Common/MenuButton';
import { cardsFromList, listLines, roughHeight, type CardArrange, type CardLook } from '../../../shared/canvas/cardList';
import { isSheetPath } from '../../../shared/sheet/model';
import { ListCards } from './ListCards';
import { BoardCard, type CardActions } from './BoardCard';
import { BoardEdge, BoardLabel, DraftEdge, FamilyLine } from './BoardEdges';
import { personLook, pictureFinder, yearsOfPeople } from './people';
import { TimeBar, useWorldTime } from '../../map/TimeBar';
import { worldTime } from '../../map/worldTime';
import { motionAllowed } from '../../theme/motion';
import { PaperButton } from '../../paper/PaperMenu';
import { TILE } from '../../paper/texture';
import { usePage } from '../../paper/usePage';
import '../../paper/paper.css';
import { boardTint, BOARD_COLORS, newId, textCss } from './boardLook';
import { BoardMenu, type BoardMenuState } from './BoardMenu';
import { BoardToolbar, type ArrangeKind } from './BoardToolbar';
import { useBoardPeers } from './boardPeers';
import { boardPdf, boardPng } from './exportBoard';

interface MoodboardCanvasProps {
  canvasPath: string;
  rawContent: string;
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  backlinks: VaultSnapshot['backlinksByTarget'];
  /** A live session is on. */
  live: boolean;
  readOnly: boolean;
  profile: UserProfile | null;
  /** Write the board to its file now. */
  onSave: (json: string) => Promise<void>;
  onImportImage: (absPath: string) => Promise<string | null>;
  onPasteImages: (files: File[]) => Promise<string[]>;
  onCreateNote: (title: string, text: string) => Promise<string>;
  onOpenNote: (path: string) => void;
  onToast: (message: string) => void;
  renderGraph: (files: string[]) => React.ReactNode;
}

interface View {
  x: number;
  y: number;
  zoom: number;
}
type Client = { clientX: number; clientY: number };

const SAVE_AFTER = 300;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 3;
const CLIP_TYPE = 'application/x-osmium-board';
/** The nib that was used last, for every board until the window closes. */
let lastNib = { w: NIBS[1].w as number, color: 'default' };
const NO_IDS: ReadonlySet<string> = new Set();
/** Whom a dot of a person stands for. */
const BY_SIDE: Record<CanvasSide, Relative> = { top: 'parent', bottom: 'child', left: 'partner', right: 'partner' };
const mod = (e: { ctrlKey: boolean; metaKey: boolean }) => e.ctrlKey || e.metaKey;

/** Boards that still have something to write (see flushBoards). */
const waiting = new Set<() => Promise<void>>();
/** Write every open board now, e.g. before a live session starts. */
export const flushBoards = () => Promise.all([...waiting].map((f) => f())).then(() => undefined);

const viewKey = (path: string) => `osmium.board.view:${path}`;
function savedView(path: string): View | null {
  try {
    const v = JSON.parse(localStorage.getItem(viewKey(path)) ?? 'null') as View | null;
    return v && [v.x, v.y, v.zoom].every(Number.isFinite) && v.zoom >= MIN_ZOOM && v.zoom <= MAX_ZOOM ? v : null;
  } catch {
    return null;
  }
}

/** Follow the pointer until it is released. */
function track(onMove: (e: PointerEvent) => void, onUp?: (e: PointerEvent) => void): void {
  const up = (e: PointerEvent) => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    onUp?.(e);
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

const InkDraft: React.FC<{ pts: QPt[]; nib: { w: number; color: string } }> = ({ pts, nib }) => {
  const l = quillLine(pts, nib.w, pts.length > 1 ? 13 : 1);
  return (
    <svg className="bd-edges bd-ink-draft" style={boardTint(nib.color)}>
      <path d={l.d} strokeWidth={l.w} />
    </svg>
  );
};

export const MoodboardCanvas: React.FC<MoodboardCanvasProps> = (props) => {
  const { canvasPath, rawContent, entries, notes, backlinks, live, readOnly, profile } = props;
  const propsRef = useRef(props);
  propsRef.current = props;

  const [doc, setDocState] = useState<CanvasDocument>(() => parseCanvas(rawContent) ?? emptyCanvas());
  const [damaged, setDamaged] = useState(() => parseCanvas(rawContent) === null);
  const [view, setViewState] = useState<View>(() => savedView(canvasPath) ?? { x: 60, y: 60, zoom: 1 });
  const [selected, setSelectedState] = useState<ReadonlySet<string>>(NO_IDS);
  const [editing, setEditingState] = useState<string | null>(null);
  const [menu, setMenuState] = useState<(BoardMenuState & { at: Pt; from?: { node: string; side: CanvasSide }; edit?: string }) | null>(null);
  const [draft, setDraft] = useState<{ points: Pt[]; target: string | null } | null>(null);
  const [guides, setGuides] = useState<Array<{ x?: number; y?: number; from: number; to: number }>>([]);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [snapOn, setSnapOn] = useState(true);
  const [quillOn, setQuillOn] = useState(false);
  const [nib, setNibState] = useState(lastNib);
  const setNib = (n: Partial<typeof lastNib>) => setNibState((lastNib = { ...lastNib, ...n }));
  /** The stroke that is being drawn. */
  const [stroke, setStroke] = useState<QPt[] | null>(null);
  /** The form for cards from a list, and where they go. */
  const [listAt, setListAt] = useState<{ at: Pt; like: CanvasNode | null } | null>(null);
  const [openMap, setOpenMap] = useState<string[] | null>(null);
  const [slide, setSlide] = useState<number | null>(null);
  const [glide, setGlide] = useState(false);
  /** A family is taking its places. */
  const [settling, setSettling] = useState(false);
  useWorldTime();
  const [size, setSize] = useState({ w: 1200, h: 800 });
  const [canUndo, setCanUndo] = useState({ undo: false, redo: false });

  const root = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  stageRef.current = stage;

  // The newest values, for handlers that outlive a render.
  const docRef = useRef(doc);
  const viewRef = useRef(view);
  const selRef = useRef(selected);
  const editRef = useRef(editing);
  const menuRef = useRef(menu);
  const slideRef = useRef(slide);
  slideRef.current = slide;
  const setDoc = useCallback((d: CanvasDocument) => {
    docRef.current = d;
    setDocState(d);
  }, []);
  const setSelected = useCallback((ids: Iterable<string>) => {
    const next = new Set(ids);
    if (next.size === selRef.current.size && [...next].every((i) => selRef.current.has(i))) return;
    selRef.current = next;
    setSelectedState(next);
  }, []);
  const setMenu = useCallback((m: typeof menu) => {
    menuRef.current = m;
    setMenuState(m);
    if (!m) setDraft(null);
  }, []);
  const viewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setView = useCallback(
    (v: View) => {
      viewRef.current = v;
      setViewState(v);
      if (slideRef.current !== null) return;
      if (viewTimer.current) clearTimeout(viewTimer.current);
      viewTimer.current = setTimeout(() => {
        try {
          localStorage.setItem(viewKey(canvasPath), JSON.stringify(v));
        } catch {
          /* storage unavailable */
        }
      }, 400);
    },
    [canvasPath]
  );

  // ---- Saving, and joining changes made elsewhere ----

  /** The board as it was last read from or written to disk. */
  const known = useRef<CanvasDocument | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef<Promise<void>>(Promise.resolve());
  const written = useRef<string[]>([]);
  const alive = useRef(true);

  const flush = useCallback((): Promise<void> => {
    if (!saveTimer.current) return saving.current;
    clearTimeout(saveTimer.current);
    saveTimer.current = null;
    saving.current = saving.current.then(async () => {
      try {
        const raw = await window.osmium.readFile(canvasPath);
        const disk = parseCanvas(raw);
        if (!disk) {
          propsRef.current.onToast('This board’s file can’t be read, so your changes were not saved over it.');
          return;
        }
        // Someone else (or another program) may have written it since: keep both sets of changes.
        const joined = written.current.includes(raw) ? docRef.current : mergeCanvas(docRef.current, disk, live ? null : known.current);
        if (joined !== docRef.current && !sameCanvas(joined, docRef.current)) {
          docRef.current = joined;
          if (alive.current) setDocState(joined);
        }
        const json = serializeCanvas(docRef.current);
        const now = docRef.current;
        if (json === raw) return;
        written.current = [json, ...written.current].slice(0, 6);
        await propsRef.current.onSave(json);
        known.current = now;
      } catch (err) {
        propsRef.current.onToast(err instanceof Error ? err.message : 'The board could not be saved.');
      }
    });
    return saving.current;
  }, [canvasPath, live]);

  const flushRef = useRef(flush);
  flushRef.current = flush;
  const schedule = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void flushRef.current(), SAVE_AFTER);
  }, []);

  useEffect(() => {
    alive.current = true;
    const run = () => flushRef.current();
    waiting.add(run);
    return () => {
      alive.current = false;
      waiting.delete(run);
      void run();
    };
  }, []);

  useEffect(() => {
    // Our own write coming back.
    if (written.current.includes(rawContent)) return;
    const theirs = parseCanvas(rawContent);
    setDamaged(theirs === null);
    if (!theirs) return;
    const mine = docRef.current;
    const joined = known.current ? mergeCanvas(mine, theirs, live ? null : known.current) : theirs;
    known.current = theirs;
    if (!sameCanvas(joined, mine)) setDoc(joined);
    if (!sameCanvas(joined, theirs)) schedule();
  }, [rawContent, live, setDoc, schedule]);

  // Items that are gone can't stay selected.
  useEffect(() => {
    const all = new Set([...doc.nodes, ...doc.edges].map((i) => i.id));
    if ([...selected].some((i) => !all.has(i))) setSelected([...selected].filter((i) => all.has(i)));
  }, [doc, selected, setSelected]);

  // ---- Changes and undo ----

  const past = useRef<CanvasPatch[]>([]);
  const future = useRef<CanvasPatch[]>([]);
  const undoState = () => setCanUndo({ undo: past.current.length > 0, redo: future.current.length > 0 });

  /** Show a change without an undo step (while dragging or typing). */
  const show = useCallback(
    (next: CanvasDocument) => {
      if (propsRef.current.readOnly) return;
      setDoc(commitCanvas(docRef.current, next));
      schedule();
    },
    [setDoc, schedule]
  );
  /** Add an undo step from a state before to now, only for the items this person touched. */
  const remember = useCallback((before: CanvasDocument, touched?: Iterable<string>) => {
    const patch = canvasPatch(before, docRef.current);
    if (touched) {
      const ids = new Set(touched);
      for (const m of [patch.nodes, patch.edges] as Array<Map<string, unknown>>) for (const id of [...m.keys()]) if (!ids.has(id)) m.delete(id);
    }
    if (patchIsEmpty(patch)) return;
    past.current = [...past.current.slice(-99), patch];
    future.current = [];
    undoState();
  }, []);
  const apply = useCallback(
    (next: CanvasDocument) => {
      const before = docRef.current;
      if (next === before) return;
      show(next);
      remember(before);
    },
    [show, remember]
  );
  const step = useCallback(
    (from: React.MutableRefObject<CanvasPatch[]>, to: React.MutableRefObject<CanvasPatch[]>) => {
      if (propsRef.current.readOnly) return;
      const patch = from.current.at(-1);
      if (!patch) return;
      from.current = from.current.slice(0, -1);
      const r = applyCanvasPatch(docRef.current, patch);
      to.current = [...to.current, r.back];
      setDoc(r.doc);
      schedule();
      setSelected([...patch.nodes.keys(), ...patch.edges.keys()].filter((id) => r.doc.nodes.some((n) => n.id === id) || r.doc.edges.some((e) => e.id === id)));
      undoState();
    },
    [setDoc, schedule, setSelected]
  );
  const undo = () => step(past, future);
  const redo = () => step(future, past);

  const mapNodes = (ids: ReadonlySet<string>, f: (n: CanvasNode) => CanvasNode) => ({
    ...docRef.current,
    nodes: docRef.current.nodes.map((n) => (ids.has(n.id) ? f(n) : n)),
  });
  const mapEdges = (f: (e: CanvasEdge) => CanvasEdge) => ({
    ...docRef.current,
    edges: docRef.current.edges.map((e) => (selRef.current.has(e.id) ? f(e) : e)),
  });

  // ---- View ----

  const toWorld = useCallback((e: Client): Pt => {
    const r = stageRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (e.clientX - r.left - v.x) / v.zoom, y: (e.clientY - r.top - v.y) / v.zoom };
  }, []);
  const local = (e: Client): Pt => {
    const r = stageRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const zoomBy = useCallback(
    (factor: number, at?: Pt) => {
      const s = stageRef.current;
      if (!s) return;
      const v = viewRef.current;
      const p = at ?? { x: s.clientWidth / 2, y: s.clientHeight / 2 };
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * factor));
      const k = zoom / v.zoom;
      setView({ zoom, x: p.x - (p.x - v.x) * k, y: p.y - (p.y - v.y) * k });
    },
    [setView]
  );
  const showBox = useCallback(
    (b: Box, pad = 56, most = 1.5, animate = true) => {
      const s = stageRef.current;
      if (!s) return;
      const zoom = Math.max(MIN_ZOOM, Math.min(most, (s.clientWidth - pad * 2) / b.width, (s.clientHeight - pad * 2) / b.height));
      if (animate) {
        setGlide(true);
        setTimeout(() => setGlide(false), 480);
      }
      setView({ zoom, x: (s.clientWidth - b.width * zoom) / 2 - b.x * zoom, y: (s.clientHeight - b.height * zoom) / 2 - b.y * zoom });
    },
    [setView]
  );
  const showAll = useCallback(
    (animate = true) => {
      const b = boundsOf(docRef.current.nodes);
      if (b) showBox({ ...b, y: b.y - 30, height: b.height + 70 }, 40, 1, animate);
    },
    [showBox]
  );

  useLayoutEffect(() => {
    if (!stage) return;
    const measure = () => setSize({ w: stage.clientWidth, h: stage.clientHeight });
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(stage);
    // The first time a board is opened here, show all of it.
    if (!savedView(canvasPath)) showAll(false);
    return () => seen.disconnect();
  }, [stage, canvasPath, showAll]);

  useEffect(() => {
    if (!stage) return;
    const wheel = (e: WheelEvent) => {
      if ((e.target as Element).closest('.bd-menu, .bd-tools, .bd-map-open')) return;
      e.preventDefault();
      const v = viewRef.current;
      // A pinch arrives as a wheel with Ctrl. A mouse wheel moves in large, purely vertical steps.
      const notch = e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && !isMac());
      if (mod(e) || (notch && !e.shiftKey)) {
        const d = e.deltaMode ? e.deltaY * 33 : e.deltaY;
        zoomBy(Math.exp(-Math.max(-60, Math.min(60, d)) * (notch ? 0.0024 : 0.01)), local(e));
      } else if (e.shiftKey && !e.deltaX) setView({ ...v, x: v.x - e.deltaY });
      else setView({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY });
    };
    stage.addEventListener('wheel', wheel, { passive: false });
    return () => stage.removeEventListener('wheel', wheel);
  }, [stage, zoomBy, setView]);

  // ---- Adding ----

  const pointer = useRef<Client | null>(null);
  const middle = (): Pt => {
    const r = stageRef.current!.getBoundingClientRect();
    return toWorld({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
  };
  const pointerInStage = (): Pt => {
    const r = stageRef.current!.getBoundingClientRect();
    const p = pointer.current;
    return p && p.clientX > r.left && p.clientX < r.right && p.clientY > r.top && p.clientY < r.bottom ? toWorld(p) : middle();
  };
  const grid = (v: number) => (snapOn ? snapTo(v) : Math.round(v));

  const startEdit = useCallback(
    (id: string) => {
      const n = docRef.current.nodes.find((x) => x.id === id);
      if (!n || propsRef.current.readOnly || (n.type !== 'text' && n.type !== 'group') || n.ink) return;
      typing.current = { before: docRef.current, id };
      editRef.current = id;
      setEditingState(id);
      setSelected([id]);
    },
    [setSelected]
  );
  const typing = useRef<{ before: CanvasDocument; id: string } | null>(null);
  const cardActions = useMemo<CardActions>(
    () => ({
      onText: (id, text, needs) =>
        show({
          ...docRef.current,
          nodes: docRef.current.nodes.map((n) => {
            if (n.id !== id) return n;
            if (n.type === 'group') return { ...n, label: text };
            const room = n.shape === 'decision' ? needs + 44 : needs;
            return { ...n, text, height: room > n.height ? Math.ceil(room / CANVAS_GRID) * CANVAS_GRID : n.height };
          }),
        }),
      onDone: () => {
        const t = typing.current;
        typing.current = null;
        editRef.current = null;
        setEditingState(null);
        if (t) remember(t.before, [t.id]);
      },
      onOpen: (path) => propsRef.current.onOpenNote(path),
      onTarget: (id, target) => apply({ ...docRef.current, nodes: docRef.current.nodes.map((n) => (n.id === id ? { ...n, target } : n)) }),
    }),
    [show, remember, apply]
  );

  // ---- Families ----

  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Apply a change in which people move to their places, and keep `id` in view. */
  const applyFamily = (next: CanvasDocument, id?: string) => {
    if (motionAllowed()) {
      setSettling(true);
      if (settleTimer.current) clearTimeout(settleTimer.current);
      settleTimer.current = setTimeout(() => setSettling(false), 460);
    }
    apply(next);
    const n = id && next.nodes.find((x) => x.id === id);
    const s = stageRef.current;
    if (!n || !s) return;
    const v = viewRef.current;
    // Room for the toolbar above and the zoom bar below.
    const by = (at: number, size: number, room: number, before: number, after: number) => (at < before ? before - at : at + size > room - after ? Math.max(before - at, room - after - at - size) : 0);
    const dx = by(n.x * v.zoom + v.x, n.width * v.zoom, s.clientWidth, 40, 40);
    const dy = by(n.y * v.zoom + v.y, n.height * v.zoom, s.clientHeight, 90, 90);
    if (!dx && !dy) return;
    setGlide(true);
    setTimeout(() => setGlide(false), 480);
    setView({ ...v, x: v.x + dx, y: v.y + dy });
  };
  const takeFamily = (r: Added): string | null => {
    if ('error' in r) {
      props.onToast(r.error);
      return null;
    }
    applyFamily(r.doc.freeFamilies ? r.doc : layoutFamily(r.doc, r.id), r.id);
    return r.id;
  };
  const relative = (id: string, as: Relative, withPartner?: string) => {
    const me = docRef.current.nodes.find((n) => n.id === id);
    const made = takeFamily(addRelative(docRef.current, id, as, newId, me?.color ? { color: me.color } : {}, withPartner));
    if (made) startEdit(made);
  };
  const pickPortrait = async (id: string) => {
    const [path] = await window.osmium.pickImageFiles();
    const rel = path && (await propsRef.current.onImportImage(path));
    if (rel) apply(mapNodes(new Set([id]), (n) => ({ ...n, portrait: rel })));
  };
  const relativesFrom = (file: string, at: Pt) => {
    const r = familyFromNotes(docRef.current, file, Object.values(propsRef.current.notes), newId, { x: grid(at.x), y: grid(at.y) });
    if ('error' in r) return props.onToast(r.error);
    if (r.doc.nodes.length === docRef.current.nodes.length && r.doc.edges.length === docRef.current.edges.length) return props.onToast('Everyone their notes name is on the board already.');
    applyFamily(r.doc, r.id);
    setSelected([r.id]);
    if (docRef.current.nodes.length > 4) requestAnimationFrame(() => showAll());
  };

  /** Put new items on the board, optionally connected, as one step. */
  const place = (nodes: CanvasNode[], from?: { node: string; side: CanvasSide }, at?: Pt, edges: CanvasEdge[] = []) => {
    let first = nodes[0];
    const more = [...edges];
    const start = from && docRef.current.nodes.find((n) => n.id === from.node);
    if (from && start && at) {
      const side = facingSide(portOf(start, from.side), at);
      const w = first.width;
      const h = first.height;
      const p = {
        left: { x: at.x, y: at.y - h / 2 },
        right: { x: at.x - w, y: at.y - h / 2 },
        top: { x: at.x - w / 2, y: at.y },
        bottom: { x: at.x - w / 2, y: at.y - h },
      }[side];
      first = { ...first, x: grid(p.x), y: grid(p.y) };
      more.push({ id: newId(), fromNode: start.id, fromSide: from.side, toNode: first.id, toSide: side, toEnd: 'arrow' });
    }
    const list = [first, ...nodes.slice(1)];
    apply({ ...docRef.current, nodes: [...docRef.current.nodes, ...list], edges: [...docRef.current.edges, ...more] });
    setSelected(list.map((n) => n.id));
    return list;
  };

  const add = async (kind: CanvasElementId, at: Pt, from?: { node: string; side: CanvasSide }) => {
    if (readOnly) return;
    setQuillOn(false);
    const e = canvasElement(kind);
    const box = { x: grid(at.x - e.width / 2), y: grid(at.y - e.height / 2) };
    if (kind === 'file' || kind === 'map' || kind === 'sheet') {
      const v = viewRef.current;
      setMenu({ mode: kind, x: at.x * v.zoom + v.x, y: at.y * v.zoom + v.y, connect: Boolean(from), at, from });
      return;
    }
    setMenu(null);
    if (kind === 'image') {
      const picked = await window.osmium.pickImageFiles();
      const paths: string[] = [];
      for (const p of picked) {
        const rel = await propsRef.current.onImportImage(p);
        if (rel) paths.push(rel);
      }
      if (paths.length) await addImages(paths, at, from);
      return;
    }
    if (kind === 'person' && from && isPerson(docRef.current.nodes.find((x) => x.id === from.node))) {
      relative(from.node, BY_SIDE[from.side]);
      return;
    }
    const [n] = place([newElement(kind, newId(), box.x, box.y)], from, at);
    startEdit(n.id);
  };

  /** Images side by side, each in its own proportions. */
  const addImages = async (paths: string[], at: Pt, from?: { node: string; side: CanvasSide }) => {
    const shapes = await Promise.all(
      paths.map(async (file) => {
        const img = new Image();
        img.src = window.osmium.getAssetUrl(file);
        const ok = await img.decode().then(() => true, () => false);
        const ratio = ok && img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 4 / 3;
        return { file, height: Math.max(72, Math.min(600, Math.round(288 / ratio))) };
      })
    );
    let x = at.x - (shapes.length > 1 ? 0 : 144);
    place(
      shapes.map((s) => {
        const n = newElement('image', newId(), grid(x), grid(at.y - s.height / 2), { file: s.file, height: s.height });
        x += 312;
        return n;
      }),
      from,
      at
    );
  };

  const pickNotes = (paths: string[]) => {
    const m = menuRef.current;
    setMenu(null);
    if (!m || !paths.length) return;
    if (m.mode === 'family') {
      relativesFrom(paths[0], m.at);
      stage?.focus({ preventScroll: true });
      return;
    }
    if (m.mode === 'person' && m.edit) {
      apply(mapNodes(new Set([m.edit]), ({ text: _t, ...n }) => ({ ...n, type: 'file', file: paths[0] })));
      stage?.focus({ preventScroll: true });
      return;
    }
    if (m.edit) apply(mapNodes(new Set([m.edit]), (n) => ({ ...n, files: paths })));
    else {
      const kind = m.mode === 'map' || m.mode === 'sheet' ? m.mode : 'file';
      const e = canvasElement(kind);
      place([newElement(kind, newId(), grid(m.at.x - e.width / 2), grid(m.at.y - e.height / 2), kind === 'map' ? { files: paths } : { file: paths[0] })], m.from, m.at);
    }
    stage?.focus({ preventScroll: true });
  };

  /** How tall a text is in a card that looks like this, measured on the board itself. */
  const measureCard = (text: string, l: CardLook, width: number): number => {
    const world = stageRef.current?.querySelector('.bd-world');
    if (!world) return roughHeight(text, l, width);
    const el = document.createElement('div');
    el.className = `bd-card ${l.shape}`;
    Object.assign(el.style, { left: '0', top: '0', width: `${width}px`, height: '24px', visibility: 'hidden' });
    const body = el.appendChild(Object.assign(document.createElement('div'), { className: 'bd-body' }));
    const t = body.appendChild(Object.assign(document.createElement('div'), { className: 'bd-text', textContent: text }));
    const css = textCss(newElement(l.shape, 'x', 0, 0, { style: l.style }));
    Object.assign(t.style, { fontFamily: css.fontFamily ?? '', fontSize: `${css.fontSize}px`, fontWeight: String(css.fontWeight), flex: 'none' });
    world.appendChild(el);
    const h = t.offsetHeight;
    el.remove();
    return h;
  };
  const addList = (lines: string[], l: CardLook, arrange: CardArrange, at: Pt) => {
    const cards = cardsFromList(lines, l, arrange, newId, measureCard);
    const b = boundsOf(cards);
    if (!b) return;
    const dx = grid(at.x);
    let dy = grid(at.y);
    // Never on top of what is there: further down instead.
    for (let i = 0; i < 200; i++) {
      const hit = docRef.current.nodes.find((o) => isSolid(o) && o.x < dx + b.width + 12 && o.x + o.width + 12 > dx && o.y < dy + b.height + 12 && o.y + o.height + 12 > dy);
      if (!hit) break;
      dy = Math.ceil((hit.y + hit.height + 24) / CANVAS_GRID) * CANVAS_GRID;
    }
    place(cards.map((n) => ({ ...n, x: n.x + dx, y: n.y + dy })));
    const v = viewRef.current;
    const s = stageRef.current!;
    const fits = dx * v.zoom + v.x >= 0 && dy * v.zoom + v.y >= 0 && (dx + b.width) * v.zoom + v.x <= s.clientWidth && (dy + b.height) * v.zoom + v.y <= s.clientHeight;
    if (!fits) requestAnimationFrame(() => showBox({ x: dx, y: dy, width: b.width, height: b.height }, 90, 1));
    s.focus({ preventScroll: true });
  };
  /** A card with several lines becomes one card for each, where it was. */
  const splitLines = () => {
    const n = picked().nodes[0];
    const lines = n ? listLines(n.text ?? '') : [];
    if (!n || lines.length < 2 || readOnly) return;
    const cards = cardsFromList(lines, { shape: n.shape ?? 'card', color: n.color ?? 'default', style: n.style, width: n.width }, 'column', newId, measureCard).map((c) => ({ ...c, x: c.x + n.x, y: c.y + n.y }));
    apply({ ...docRef.current, nodes: [...docRef.current.nodes.filter((x) => x !== n), ...cards] });
    setSelected(cards.map((c) => c.id));
  };

  const addTemplate = (id: string, at: Pt, center = false) => {
    if (id === 'list') {
      setMenu(null);
      const one = picked().nodes;
      setListAt({ at, like: one.length === 1 && one[0].type === 'text' && !one[0].person && !one[0].ink ? one[0] : null });
      return;
    }
    if (id === 'family-notes') {
      const v = viewRef.current;
      setMenu({ mode: 'family', x: at.x * v.zoom + v.x, y: at.y * v.zoom + v.y, connect: false, at });
      return;
    }
    setMenu(null);
    const t = buildTemplate(id, newId);
    const b = boundsOf(t.nodes)!;
    const dx = grid(at.x - (center ? b.width / 2 : 0));
    const dy = grid(at.y - (center ? b.height / 2 : 0));
    place(t.nodes.map((n) => ({ ...n, x: n.x + dx, y: n.y + dy })), undefined, undefined, t.edges);
    requestAnimationFrame(() => showBox({ x: dx, y: dy - 30, width: b.width, height: b.height + 70 }, 40, 1));
    stage?.focus({ preventScroll: true });
  };

  // ---- Editing the selection ----

  /** The undo step of the label being typed. */
  const labelStep = useRef<CanvasPatch | null>(null);

  const removeSelected = () => {
    const ids = selRef.current;
    if (!ids.size || readOnly) return;
    apply({ ...docRef.current, nodes: docRef.current.nodes.filter((n) => !ids.has(n.id)), edges: docRef.current.edges.filter((e) => !ids.has(e.id)) });
    setSelected([]);
    stage?.focus({ preventScroll: true });
  };
  const picked = () => {
    const ids = selRef.current;
    return { nodes: docRef.current.nodes.filter((n) => ids.has(n.id)), edges: docRef.current.edges.filter((e) => ids.has(e.id)) };
  };
  /** The arrows between copied items come along even when only the items were selected. */
  const pickedWithLinks = () => {
    const { nodes } = picked();
    const ids = new Set(nodes.map((n) => n.id));
    return { nodes, edges: docRef.current.edges.filter((e) => ids.has(e.fromNode) && ids.has(e.toNode)) };
  };
  const duplicate = (by = CANVAS_GRID * 2) => {
    const { nodes, edges } = pickedWithLinks();
    if (!nodes.length) return;
    const c = copyItems(nodes, edges, by, by, newId);
    place(c.nodes, undefined, undefined, c.edges);
  };
  const styleText = (style: Partial<CanvasTextStyle>) => {
    apply(
      mapNodes(selRef.current, (n) => {
        if (n.type !== 'text' || n.ink) return n;
        const next = Object.fromEntries(Object.entries({ ...n.style, ...style }).filter(([, v]) => v !== undefined && v !== false)) as CanvasTextStyle;
        return { ...n, style: Object.keys(next).length ? next : undefined };
      })
    );
    // Bigger text gets a taller card rather than being cut off.
    if (style.size || style.font !== undefined) requestAnimationFrame(growToText);
  };
  const growToText = () => {
    const need = new Map<string, number>();
    for (const n of picked().nodes) {
      const el = n.type === 'text' && stageRef.current?.querySelector<HTMLElement>(`[data-node="${CSS.escape(n.id)}"] .bd-text`);
      if (el && el.offsetHeight > n.height) need.set(n.id, Math.ceil((el.offsetHeight + (n.shape === 'decision' ? 44 : 0)) / CANVAS_GRID) * CANVAS_GRID);
    }
    if (!need.size) return;
    const before = docRef.current;
    show(mapNodes(new Set(need.keys()), (n) => ({ ...n, height: need.get(n.id)! })));
    // One step together with the size.
    const last = past.current.at(-1);
    if (last) for (const [id, was] of canvasPatch(before, docRef.current).nodes) if (!last.nodes.has(id)) last.nodes.set(id, was);
  };
  const arrange = (kind: ArrangeKind) => {
    const { nodes } = picked();
    const b = boundsOf(nodes);
    if (!b) return;
    const spots = new Map<string, Partial<CanvasNode>>();
    if (kind === 'across' || kind === 'down') {
      const x = kind === 'across';
      const sorted = [...nodes].sort((m, n) => (x ? m.x - n.x : m.y - n.y));
      const used = sorted.reduce((t, n) => t + (x ? n.width : n.height), 0);
      const gap = ((x ? b.width : b.height) - used) / (sorted.length - 1);
      let at = x ? b.x : b.y;
      for (const n of sorted) {
        spots.set(n.id, x ? { x: Math.round(at) } : { y: Math.round(at) });
        at += (x ? n.width : n.height) + gap;
      }
    } else
      for (const n of nodes)
        spots.set(
          n.id,
          {
            left: { x: b.x },
            center: { x: b.x + (b.width - n.width) / 2 },
            right: { x: b.x + b.width - n.width },
            top: { y: b.y },
            middle: { y: b.y + (b.height - n.height) / 2 },
            bottom: { y: b.y + b.height - n.height },
          }[kind]
        );
    apply(mapNodes(selRef.current, (n) => ({ ...n, ...spots.get(n.id) })));
  };
  const frameSelection = () => {
    const b = boundsOf(picked().nodes);
    if (!b) return;
    const f = newElement('group', newId(), b.x - 36, b.y - 36, { width: b.width + 72, height: b.height + 72 });
    apply({ ...docRef.current, nodes: [...docRef.current.nodes, f] });
    startEdit(f.id);
  };
  const order = (to: 'front' | 'back') => {
    const ids = selRef.current;
    const inSel = docRef.current.nodes.filter((n) => ids.has(n.id));
    const rest = docRef.current.nodes.filter((n) => !ids.has(n.id));
    show({ ...docRef.current, nodes: to === 'front' ? [...rest, ...inSel] : [...inSel, ...rest] });
  };
  const makeNote = async () => {
    const n = picked().nodes[0];
    if (!n || n.type !== 'text') return;
    if (n.person) {
      const { name, about } = personText(n);
      const safe = name.replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Unknown';
      const life = yearsIn(about);
      const dates = life ? [Number.isFinite(life[0]) && `start: ${life[0]}`, Number.isFinite(life[1]) && `end: ${life[1]}`].filter(Boolean) : [];
      try {
        const path = await propsRef.current.onCreateNote(safe, `${dates.length ? `---\n${dates.join('\n')}\n---\n` : ''}# ${safe}\n${n.portrait ? `\n![[${n.portrait}]]\n` : ''}${about && !/^[\d\s–—-]+$/.test(about) ? `\n${about}\n` : ''}`);
        apply(mapNodes(new Set([n.id]), ({ text: _t, ...rest }) => ({ ...rest, type: 'file', file: path })));
        props.onToast(`Made the note “${linkName(path)}”.`);
      } catch (err) {
        props.onToast(err instanceof Error ? err.message : 'The note could not be made.');
      }
      return;
    }
    const text = (n.text ?? '').trim();
    const [head, ...body] = text.split('\n');
    const title = head.replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled';
    try {
      const path = await propsRef.current.onCreateNote(title, `# ${title}\n\n${head.trim().length > 80 ? text : body.join('\n').trim()}\n`);
      apply(mapNodes(new Set([n.id]), ({ text: _t, shape: _s, style: _y, ...rest }) => ({ ...rest, type: 'file', file: path, width: Math.max(n.width, 216), height: Math.max(n.height, 108) })));
      props.onToast(`Made the note “${linkName(path)}”.`);
    } catch (err) {
      props.onToast(err instanceof Error ? err.message : 'The note could not be made.');
    }
  };

  /** The next box in a direction, connected: what a click on a dot does. */
  const addNext = (n: CanvasNode, side: CanvasSide) => {
    if (isPerson(n)) return relative(n.id, BY_SIDE[side]);
    const shape: CanvasShape = n.type !== 'text' || n.shape === 'plain' ? 'card' : n.shape === 'decision' || n.shape === 'pill' ? 'step' : n.shape ?? 'card';
    const same = n.type === 'text' && (n.shape ?? 'card') === shape;
    const e = canvasElement(shape);
    const w = same ? n.width : e.width;
    const h = same ? n.height : e.height;
    const [dx, dy] = SIDE_DIR[side];
    let x = n.x + n.width / 2 - w / 2 + dx * (n.width / 2 + 96 + w / 2);
    let y = n.y + n.height / 2 - h / 2 + dy * (n.height / 2 + 96 + h / 2);
    for (let i = 0; i < 40; i++) {
      const hit = docRef.current.nodes.find((o) => isSolid(o) && o.x < x + w + 12 && o.x + o.width + 12 > x && o.y < y + h + 12 && o.y + o.height + 12 > y);
      if (!hit) break;
      if (dx) y = hit.y + hit.height + 36;
      else x = hit.x + hit.width + 36;
    }
    const next = newElement(shape, newId(), Math.round(x), Math.round(y), {
      width: w,
      height: h,
      ...(n.type === 'text' && n.shape !== 'decision' && n.color ? { color: n.color } : {}),
      ...(same && n.style ? { style: n.style } : {}),
    });
    const edge: CanvasEdge = { id: newId(), fromNode: n.id, fromSide: side, toNode: next.id, toSide: OPPOSITE[side], toEnd: 'arrow' };
    place([next], undefined, undefined, [edge]);
    startEdit(next.id);
  };

  // ---- Pointer ----

  const held = useRef<{ used: boolean; moved: boolean } | null>(null);
  const space = useRef(false);
  const router = useRef(new EdgeRouter());
  const solidBoxes = () => docRef.current.nodes.filter(isSolid);
  const peersApi = useBoardPeers(canvasPath, live, profile, selected);

  const pan = (e: React.PointerEvent, onEnd?: (moved: boolean, u: PointerEvent) => void, stopped?: () => boolean) => {
    const v = viewRef.current;
    let moved = false;
    track(
      (m) => {
        if (stopped?.()) return;
        const dx = m.clientX - e.clientX;
        const dy = m.clientY - e.clientY;
        if (!moved && Math.hypot(dx, dy) < 5) return;
        moved = true;
        if (held.current) held.current.moved = true;
        setView({ ...viewRef.current, x: v.x + dx, y: v.y + dy });
      },
      (u) => onEnd?.(moved, u)
    );
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const t = e.target as HTMLElement;
    if (slide !== null || t.closest('.bd-over')) return;
    const el = t.closest<HTMLElement>('[data-node]');
    const id = el?.dataset.node;
    if (editRef.current && id === editRef.current && t.closest('.bd-text')) return; // placing the caret
    if (menuRef.current) setMenu(null);
    if (t.closest('button')) return;
    // Taking the focus ends typing, and makes the keys work on this board.
    e.preventDefault();
    stage?.focus({ preventScroll: true });
    const edgeId = t.closest<SVGElement>('[data-edge]')?.dataset.edge;

    // On a Mac, Ctrl+click is a right click.
    if (e.button === 2 || (e.button === 0 && e.ctrlKey && isMac())) {
      const h = { used: false, moved: false };
      held.current = h;
      const hit = id ?? edgeId;
      pan(
        e,
        (moved, u) => {
          held.current = null;
          if (h.used || moved || readOnly) return;
          if (hit && !(id && docRef.current.nodes.find((n) => n.id === id)?.type === 'group' && !t.closest('.bd-text'))) {
            if (!selRef.current.has(hit)) setSelected([hit]);
            return;
          }
          const p = local(u);
          setMenu({ mode: 'elements', x: p.x, y: p.y, connect: false, at: toWorld(u) });
        },
        () => h.used
      );
      return;
    }
    if (e.button === 1 || space.current || (e.pointerType === 'touch' && !el && !edgeId)) {
      pan(e);
      return;
    }
    if (e.button !== 0) return;
    if (quillOn && !readOnly) return drawInk(e);

    const node = id ? docRef.current.nodes.find((n) => n.id === id) : undefined;
    const dot = t.closest<HTMLElement>('[data-side]');
    if (dot && node && !readOnly) return connect(e, node, dot.dataset.side as CanvasSide);
    if (t.closest('.bd-resize') && node && !readOnly) return resize(e, node);
    if (edgeId) {
      const next = new Set(e.shiftKey ? selRef.current : []);
      // A child's line stands for the arrows from both parents.
      const own = kin.find((l) => l.id === edgeId)?.edges.map((x) => x.id) ?? [edgeId];
      const off = e.shiftKey && next.has(edgeId);
      for (const x of own) if (off) next.delete(x);
      else next.add(x);
      setSelected(next);
      return;
    }
    // Inside an empty part of a frame a drag selects, unless the frame itself is selected.
    if (node && !(node.type === 'group' && !t.closest('.bd-text') && !selRef.current.has(node.id))) return moveNodes(e, node, t);
    selectBox(e);
  };

  /** The drawing a stroke is added to while someone goes on writing. */
  const sketch = useRef<{ id: string; at: number } | null>(null);
  const drawInk = (e: React.PointerEvent) => {
    setSelected([]);
    const begun = Date.now();
    const p = toWorld(e);
    const pts: QPt[] = [[p.x, p.y]];
    let [x, y] = pts[0];
    setStroke([...pts]);
    track(
      (m) => {
        const zoom = viewRef.current.zoom;
        const all = m.getCoalescedEvents?.() ?? [];
        for (const c of all.length ? all : [m]) {
          const q = toWorld(c);
          // The hand trembles more than the line should.
          x += (q.x - x) * 0.62;
          y += (q.y - y) * 0.62;
          const l = pts[pts.length - 1];
          if (Math.hypot(x - l[0], y - l[1]) * zoom >= 1.2) pts.push([x, y]);
        }
        setStroke([...pts]);
      },
      (u) => {
        setStroke(null);
        if (u.type === 'pointercancel') return;
        const q = toWorld(u);
        if (pts.length > 1) pts.push([q.x, q.y]);
        const s = penStroke(pts, lastNib.w);
        const color = lastNib.color === 'default' ? undefined : lastNib.color;
        const on = sketch.current && begun - sketch.current.at < 3000 ? docRef.current.nodes.find((n) => n.id === sketch.current!.id) : undefined;
        const more = on && on.color === color && isNextTo(on, s) ? addStroke(on, s) : null;
        const node = more ?? inkNode(newId(), [s], color);
        apply({ ...docRef.current, nodes: more ? docRef.current.nodes.map((n) => (n === on ? node : n)) : [...docRef.current.nodes, node] });
        sketch.current = { id: node.id, at: Date.now() };
      }
    );
  };

  const selectBox = (e: React.PointerEvent) => {
    const keep = e.shiftKey ? [...selRef.current] : [];
    setSelected(keep);
    const a = local(e);
    const start = toWorld(e);
    let moved = false;
    track(
      (m) => {
        if (!moved && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 4) return;
        if (!moved) setBusy(true);
        moved = true;
        const b = local(m);
        setBox({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
        const w = toWorld(m);
        const area: Box = { x: Math.min(start.x, w.x), y: Math.min(start.y, w.y), width: Math.abs(start.x - w.x), height: Math.abs(start.y - w.y) };
        const ids = new Set(keep);
        for (const n of docRef.current.nodes) {
          const touches = n.x < area.x + area.width && n.x + n.width > area.x && n.y < area.y + area.height && n.y + n.height > area.y;
          if (n.type === 'group' ? isInside(n, area) : touches) ids.add(n.id);
        }
        for (const x of docRef.current.edges) if (ids.has(x.fromNode) && ids.has(x.toNode)) ids.add(x.id);
        setSelected(ids);
      },
      () => {
        setBox(null);
        setBusy(false);
      }
    );
  };

  const moveNodes = (e: React.PointerEvent, node: CanvasNode, target: HTMLElement) => {
    const was = selRef.current;
    if (e.shiftKey) {
      const next = new Set(was);
      if (next.has(node.id)) next.delete(node.id);
      else next.add(node.id);
      setSelected(next);
    } else if (!was.has(node.id)) setSelected([node.id]);
    const onGraph = Boolean(target.closest('.bd-map-box'));
    const before = docRef.current;
    let start: Map<string, Pt> | null = null;
    let base: Box | null = null;
    let others: CanvasNode[] = [];
    track(
      (m) => {
        const zoom = viewRef.current.zoom;
        if (!start) {
          if (readOnly || Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 4 || !selRef.current.has(node.id)) return;
          setBusy(true);
          if (m.altKey) {
            const { nodes, edges } = pickedWithLinks();
            const c = copyItems(nodes, edges, 0, 0, newId);
            show({ ...docRef.current, nodes: [...docRef.current.nodes, ...c.nodes], edges: [...docRef.current.edges, ...c.edges] });
            setSelected(c.nodes.map((n) => n.id));
          }
          const ids = new Set(selRef.current);
          const nodes = docRef.current.nodes;
          // A frame takes along what is inside it.
          for (const f of nodes) if (f.type === 'group' && ids.has(f.id)) for (const n of nodes) if (isInside(n, f)) ids.add(n.id);
          const moving = nodes.filter((n) => ids.has(n.id));
          start = new Map(moving.map((n) => [n.id, { x: n.x, y: n.y }]));
          base = boundsOf(moving);
          const v = viewRef.current;
          const seen: Box = { x: -v.x / zoom, y: -v.y / zoom, width: stageRef.current!.clientWidth / zoom, height: stageRef.current!.clientHeight / zoom };
          others = nodes.filter((n) => !ids.has(n.id) && isSolid(n) && n.x < seen.x + seen.width && n.x + n.width > seen.x && n.y < seen.y + seen.height && n.y + n.height > seen.y);
        }
        if (!base) return;
        let dx = (m.clientX - e.clientX) / zoom;
        let dy = (m.clientY - e.clientY) / zoom;
        const lines: typeof guides = [];
        if (!mod(m)) {
          dx = grid(base.x + dx) - base.x;
          dy = grid(base.y + dy) - base.y;
          // Line up with the edges and centers of the other cards.
          const near = 7 / Math.max(0.5, zoom);
          for (const axis of ['x', 'y'] as const) {
            const len = axis === 'x' ? 'width' : 'height';
            const d = axis === 'x' ? dx : dy;
            let best: { gap: number; other: CanvasNode; at: number } | null = null;
            for (const o of others)
              for (const f of [0, 0.5, 1]) {
                const at = o[axis] + o[len] * f;
                const gap = at - (base[axis] + d + base[len] * f);
                if (Math.abs(gap) <= near && (!best || Math.abs(gap) < Math.abs(best.gap))) best = { gap, other: o, at };
              }
            if (!best) continue;
            if (axis === 'x') dx += best.gap;
            else dy += best.gap;
            const cross = axis === 'x' ? 'y' : 'x';
            const size = axis === 'x' ? 'height' : 'width';
            const own = base[cross] + (axis === 'x' ? dy : dx);
            lines.push({
              [axis]: best.at,
              from: Math.min(best.other[cross], own) - 8,
              to: Math.max(best.other[cross] + best.other[size], own + base[size]) + 8,
            } as (typeof guides)[number]);
          }
        }
        setGuides(lines);
        const from = start;
        show({
          ...docRef.current,
          nodes: docRef.current.nodes.map((n) => {
            const s = from.get(n.id);
            return s ? { ...n, x: s.x + dx, y: s.y + dy } : n;
          }),
        });
      },
      () => {
        setGuides([]);
        setBusy(false);
        if (start) remember(before, [...start.keys(), ...docRef.current.edges.filter((x) => start!.has(x.fromNode) && !before.edges.includes(x)).map((x) => x.id)]);
        else if (onGraph && !e.shiftKey && node.files?.length) setOpenMap(node.files);
        else if (!e.shiftKey && was.size > 1 && was.has(node.id)) setSelected([node.id]);
      }
    );
  };

  const resize = (e: React.PointerEvent, node: CanvasNode) => {
    const before = docRef.current;
    const ratio = node.type === 'image' || node.ink ? node.width / node.height : 0;
    setBusy(true);
    track(
      (m) => {
        const zoom = viewRef.current.zoom;
        const round = (v: number) => (mod(m) ? Math.round(v) : grid(v));
        const width = Math.max(node.ink ? 24 : 48, round(node.width + (m.clientX - e.clientX) / zoom));
        let height = Math.max(36, round(node.height + (m.clientY - e.clientY) / zoom));
        // Images keep their proportions; Shift lets them go.
        if (ratio && !m.shiftKey) height = Math.max(node.ink ? 24 : 36, Math.round(width / ratio));
        show(mapNodes(new Set([node.id]), (n) => ({ ...n, width, height })));
      },
      () => {
        setBusy(false);
        remember(before, [node.id]);
      }
    );
  };

  const connect = (e: React.PointerEvent, node: CanvasNode, side: CanvasSide) => {
    const p = portOf(node, side);
    let moved = false;
    let end: { node: CanvasNode; side: CanvasSide } | null = null;
    setBusy(true);
    track(
      (m) => {
        if (!moved && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 6) return;
        moved = true;
        const w = toWorld(m);
        const near = 20 / Math.max(0.5, viewRef.current.zoom);
        const over = (n: CanvasNode, r: number) => w.x > n.x - r && w.x < n.x + n.width + r && w.y > n.y - r && w.y < n.y + n.height + r;
        const hit = [...docRef.current.nodes].reverse().find((n) => n.id !== node.id && isSolid(n) && over(n, near));
        end = hit ? { node: hit, side: nearestSide(hit, w) } : null;
        const points = end
          ? routeElbow(p, side, { x: portOf(end.node, end.side).x + SIDE_DIR[end.side][0] * 5, y: portOf(end.node, end.side).y + SIDE_DIR[end.side][1] * 5 }, end.side, solidBoxes().slice(0, 60))
          : routeElbow(p, side, w, facingSide(p, w), [node]);
        setDraft({ points, target: end?.node.id ?? null });
      },
      (u) => {
        setBusy(false);
        if (!moved) {
          addNext(node, side);
          return;
        }
        const w = toWorld(u);
        if (end) {
          setDraft(null);
          if (isPerson(node) && isPerson(end.node)) {
            takeFamily(connectPeople(docRef.current, node.id, side, end.node.id, newId));
            return;
          }
          const edge: CanvasEdge = { id: newId(), fromNode: node.id, fromSide: side, toNode: end.node.id, toSide: end.side, toEnd: 'arrow' };
          apply({ ...docRef.current, edges: [...docRef.current.edges, edge] });
          setSelected([edge.id]);
        } else if (dist(w, p) > 30) {
          const at = local(u);
          setMenu({ mode: 'elements', x: at.x, y: at.y, connect: true, at: w, from: { node: node.id, side } });
          setDraft({ points: routeElbow(p, side, w, facingSide(p, w), [node]), target: null });
        } else setDraft(null);
      }
    );
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if (slide !== null || quillOn || (e.target as Element).closest('.bd-over, button')) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const id = hit?.closest<HTMLElement>('[data-node]')?.dataset.node;
    const n = id ? docRef.current.nodes.find((x) => x.id === id) : undefined;
    if (editRef.current && editRef.current === id) return;
    if (hit?.closest('[data-edge]')) root.current?.querySelector<HTMLInputElement>('.bd-label-input')?.focus();
    else if (n?.type === 'file' && n.file) props.onOpenNote(n.file);
    else if (n && ((n.type === 'image' && n.file) || n.ink)) return;
    else if (n && !(n.type === 'group' && !hit?.closest('.bd-text'))) startEdit(n.id);
    else if (!n || n.type === 'group') void add('plain', toWorld(e));
  };

  // ---- Keys, clipboard and files ----

  const onKeyDown = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (slide !== null) return;
    const key = e.key.toLowerCase();
    if (e.key === 'Escape') {
      if (openMap) setOpenMap(null);
      else if (menuRef.current) setMenu(null);
      else if (quillOn) setQuillOn(false);
      else setSelected([]);
      return;
    }
    const inText = t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
    if (mod(e) && (key === 'b' || key === 'i') && (editRef.current || (!inText && selRef.current.size))) {
      const first = picked().nodes.find((n) => n.type === 'text');
      if (first && !readOnly) {
        e.preventDefault();
        e.stopPropagation();
        styleText(key === 'b' ? { bold: !first.style?.bold } : { italic: !first.style?.italic });
      }
      return;
    }
    if (inText || openMap || t.closest('.sheet-panel')) return;
    const stop = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.key === ' ' && t === stage) {
      space.current = true;
      return stop();
    }
    if (mod(e)) {
      if (key === 'z') (stop(), e.shiftKey ? redo() : undo());
      else if (key === 'y') (stop(), redo());
      else if (key === 'a') (stop(), setSelected([...docRef.current.nodes, ...docRef.current.edges].map((i) => i.id)));
      else if (key === 'd' && !readOnly) (stop(), duplicate());
      else if (key === '0') (stop(), zoomBy(1 / viewRef.current.zoom));
      return;
    }
    if (readOnly) return;
    if (e.key === 'Delete' || e.key === 'Backspace') return stop(), removeSelected();
    if (t !== stage) return; // Enter and letters belong to a focused button
    if (e.key === 'Enter' && selRef.current.size === 1) {
      const n = picked().nodes[0];
      stop();
      if (n?.type === 'file' && n.file) props.onOpenNote(n.file);
      else if (n?.type === 'map') setOpenMap(n.files ?? null);
      else if (n) startEdit(n.id);
      return;
    }
    if (e.key.startsWith('Arrow') && selRef.current.size) {
      stop();
      const d = e.shiftKey ? 48 : e.altKey ? 1 : CANVAS_GRID;
      const [dx, dy] = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key] ?? [0, 0];
      apply(mapNodes(selRef.current, (n) => ({ ...n, x: n.x + dx, y: n.y + dy })));
      return;
    }
    if (e.repeat || e.altKey) return;
    if (key === 'q') return stop(), setQuillOn((v) => !v);
    if (key === 'l') return stop(), addTemplate('list', pointerInStage());
    const kind = CANVAS_ELEMENTS.find((x) => x.key.toLowerCase() === key);
    if (kind) {
      stop();
      if (held.current) held.current.used = true;
      void add(kind.id, pointerInStage());
    }
  };

  const onCopy = (e: ClipboardEvent, cut = false) => {
    if (!e.clipboardData || !selRef.current.size) return;
    const c = pickedWithLinks();
    if (!c.nodes.length) return;
    e.preventDefault();
    e.clipboardData.setData(CLIP_TYPE, JSON.stringify(c));
    e.clipboardData.setData('text/plain', c.nodes.map((n) => n.text ?? n.label ?? (n.file ? `[[${linkName(n.file)}]]` : '')).filter(Boolean).join('\n\n'));
    if (cut) removeSelected();
  };
  const onPaste = async (e: ClipboardEvent) => {
    if (readOnly || !e.clipboardData) return;
    const at = pointerInStage();
    const own = e.clipboardData.getData(CLIP_TYPE);
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
    const text = e.clipboardData.getData('text/plain').trim();
    e.preventDefault();
    if (own) {
      try {
        const d = JSON.parse(own) as { nodes: unknown[]; edges: unknown[] };
        const nodes = d.nodes.map(cleanCanvasNode).filter((n): n is CanvasNode => n !== null);
        const edges = d.edges.map(cleanCanvasEdge).filter((x): x is CanvasEdge => x !== null);
        const b = boundsOf(nodes);
        if (!b) return;
        const c = copyItems(nodes, edges, grid(at.x - b.width / 2) - b.x, grid(at.y - b.height / 2) - b.y, newId);
        place(c.nodes, undefined, undefined, c.edges);
      } catch {
        /* not a board after all */
      }
    } else if (files.length) {
      const paths = await props.onPasteImages(files);
      if (paths.length) await addImages(paths, at);
    } else if (text) {
      const rows = text.split('\n').reduce((t, l) => t + 1 + Math.floor(l.length / 34), 0);
      place([newElement('card', newId(), grid(at.x - 132), grid(at.y - 40), { text: text.slice(0, 20_000), width: 264, height: Math.max(72, Math.min(720, Math.ceil((rows * 20.3 + 24) / 12) * 12)) })]);
    }
  };

  // Without a caret, the browser sends these events to the page rather than to the focused board.
  const clip = useRef({ onCopy, onPaste, readOnly });
  clip.current = { onCopy, onPaste, readOnly };
  useEffect(() => {
    const here = () => stageRef.current !== null && document.activeElement === stageRef.current && slideRef.current === null;
    const copy = (e: ClipboardEvent) => here() && clip.current.onCopy(e);
    const cut = (e: ClipboardEvent) => here() && clip.current.onCopy(e, !clip.current.readOnly);
    const paste = (e: ClipboardEvent) => here() && void clip.current.onPaste(e);
    document.addEventListener('copy', copy);
    document.addEventListener('cut', cut);
    document.addEventListener('paste', paste);
    return () => {
      document.removeEventListener('copy', copy);
      document.removeEventListener('cut', cut);
      document.removeEventListener('paste', paste);
    };
  }, []);

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const at = toWorld(e);
    const path = e.dataTransfer.getData('text/osmium-path');
    if (path) {
      const entry = entries.find((x) => x.path === path);
      if (!entry || entry.kind === 'folder') return;
      if (entry.kind === 'attachment' && classifyAttachment(entry.extension) === 'image') await addImages([path], at);
      else if (isSheetPath(path)) place([newElement('sheet', newId(), grid(at.x - 288), grid(at.y - 20), { file: path })]);
      else place([newElement('file', newId(), grid(at.x - 132), grid(at.y - 72), { file: path })]);
      stage?.focus({ preventScroll: true });
      return;
    }
    const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
    if (files.length) {
      const paths = await props.onPasteImages(files);
      if (paths.length) await addImages(paths, at);
    }
  };

  useEffect(() => {
    const up = (e: KeyboardEvent) => {
      if (e.key === ' ') space.current = false;
    };
    window.addEventListener('keyup', up);
    return () => window.removeEventListener('keyup', up);
  }, []);

  // ---- Presenting ----

  const frames = useMemo(() => framesInOrder(doc.nodes), [doc.nodes]);
  const viewBefore = useRef<View | null>(null);
  const present = () => {
    if (!doc.nodes.length) return;
    viewBefore.current = viewRef.current;
    setSelected([]);
    setMenu(null);
    setQuillOn(false);
    slideRef.current = 0;
    setSlide(0);
    root.current?.requestFullscreen?.().catch(() => {});
  };
  const stopPresenting = useCallback(() => {
    if (slideRef.current === null) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    slideRef.current = null;
    setSlide(null);
    if (viewBefore.current) setView(viewBefore.current);
  }, [setView]);
  const shown = slide === null ? null : frames[Math.min(slide, frames.length - 1)] ?? null;
  useEffect(() => {
    if (slide === null) return;
    const b = shown ?? boundsOf(doc.nodes);
    if (b) showBox({ x: b.x, y: b.y, width: b.width, height: b.height }, 48, 3, slide > 0);
    // Only when the frame or the room for it changes; edits by others shouldn't move the picture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slide, shown?.id, size.w, size.h]);
  useEffect(() => {
    if (slide === null) return;
    const go = (d: number) => setSlide((s) => (s === null ? s : Math.max(0, Math.min(Math.max(0, frames.length - 1), s + d))));
    const key = (e: KeyboardEvent) => {
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) go(1);
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) go(-1);
      else if (e.key === 'Home') setSlide(0);
      else if (e.key === 'End') setSlide(Math.max(0, frames.length - 1));
      else if (e.key === 'Escape') stopPresenting();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    let entered = Boolean(document.fullscreenElement);
    const full = () => {
      if (document.fullscreenElement) entered = true;
      else if (entered) stopPresenting();
    };
    window.addEventListener('keydown', key, true);
    document.addEventListener('fullscreenchange', full);
    return () => {
      window.removeEventListener('keydown', key, true);
      document.removeEventListener('fullscreenchange', full);
    };
  }, [slide, frames.length, stopPresenting]);

  // ---- Export ----

  const [exporting, setExporting] = useState(false);
  const save = async (kind: 'png' | 'pdf' | 'copy') => {
    setExporting(true);
    try {
      const look = { notes, backlinks, picture: findPicture };
      const only = new Set(picked().nodes.map((n) => n.id));
      const bytes = kind === 'pdf' ? await boardPdf(docRef.current, look) : await boardPng(docRef.current, look, only);
      if (kind === 'copy') {
        await window.osmium.copyPicture(bytes);
        props.onToast('Picture copied.');
      } else if (await window.osmium.saveExport(`${linkName(canvasPath)}.${kind}`, bytes)) props.onToast(kind === 'pdf' ? 'PDF saved.' : 'Picture saved.');
    } catch (err) {
      props.onToast(err instanceof Error ? err.message : 'The board could not be exported.');
    } finally {
      setExporting(false);
    }
  };

  // ---- Drawing ----

  const byId = useMemo(() => new Map(doc.nodes.map((n) => [n.id, n])), [doc.nodes]);
  // Only what is near the view is drawn, so large boards stay quick. Steps of half a screen keep
  // the list the same while moving a little.
  const cell = 400 / view.zoom;
  const left = Math.floor(-view.x / view.zoom / cell) * cell;
  const top = Math.floor(-view.y / view.zoom / cell) * cell;
  const right = left + size.w / view.zoom + cell * 2;
  const bottom = top + size.h / view.zoom + cell * 2;
  const near = useCallback((b: Box) => b.x < right && b.x + b.width > left - cell && b.y < bottom && b.y + b.height > top - cell, [left, top, right, bottom, cell]);
  const visible = useMemo(
    () => doc.nodes.filter((n) => near(n) || n.id === editing),
    [doc.nodes, near, editing]
  );
  const solid = useMemo(() => doc.nodes.filter(isSolid), [doc.nodes]);
  useEffect(() => router.current.keep(new Set(doc.edges.map((e) => e.id))), [doc.edges]);
  // Couples on top: a click on the dot chooses them, not one of their children.
  const kin = useMemo(() => kinLines(doc).sort((a, b) => Number(a.edges[0].kin === 'partner') - Number(b.edges[0].kin === 'partner')), [doc]);
  const people = useMemo(() => doc.nodes.filter(isPerson), [doc.nodes]);
  const findPicture = useMemo(() => pictureFinder(entries), [entries]);
  const marks = useMemo(() => yearsOfPeople(people, notes), [people, notes, worldTime.lives]); // eslint-disable-line react-hooks/exhaustive-deps
  const visiblePaths = useMemo(
    () =>
      doc.edges.flatMap((edge) => {
        if (edge.kin) return [];
        const a = byId.get(edge.fromNode);
        const b = byId.get(edge.toNode);
        if (!a || !b) return [];
        const x = Math.min(a.x, b.x) - 80;
        const y = Math.min(a.y, b.y) - 80;
        if (!near({ x, y, width: Math.max(a.x + a.width, b.x + b.width) + 80 - x, height: Math.max(a.y + a.height, b.y + b.height) + 80 - y })) return [];
        const points = router.current.route(edge, byId, solid);
        return points ? [{ edge, points }] : [];
      }),
    [doc.edges, byId, solid, near]
  );

  const sel = useMemo(() => ({ nodes: doc.nodes.filter((n) => selected.has(n.id)), edges: doc.edges.filter((e) => selected.has(e.id)) }), [doc, selected]);
  const lonely = sel.nodes.length === 1 && !sel.edges.length;
  const anchorBox = boundsOf(sel.nodes.length ? sel.nodes : sel.edges.flatMap((e) => [byId.get(e.fromNode), byId.get(e.toNode)]).filter((n): n is CanvasNode => Boolean(n)));
  const showTools = anchorBox && !listAt && !busy && !readOnly && !menu && slide === null && !openMap;

  const card = (n: CanvasNode) => {
    const who = n.person ? personLook(n, notes, findPicture) : undefined;
    const year = worldTime.year;
    return (
    <BoardCard
      name={who?.name}
      about={who?.about}
      picture={who?.picture}
      away={Boolean(who?.life && year !== null && (year < who.life[0] || year > who.life[1]))}
      key={n.id}
      node={n}
      selected={selected.has(n.id)}
      single={lonely && selected.has(n.id) && !readOnly}
      editing={editing === n.id}
      target={draft?.target === n.id}
      hints={doc.edges.length < 3}
      notes={notes}
      backlinks={backlinks}
      actions={cardActions}
      quill={drawn}
      {...(n.type === 'file' && n.file && isSheetPath(n.file) ? { board: canvasPath, sharp: view.zoom > 1.6 ? 3 : view.zoom > 1.05 ? 2 : 1, readOnly } : {})}
    />
    );
  };
  const spacing = CANVAS_GRID * 2 * view.zoom * (view.zoom < 0.3 ? 4 : view.zoom < 0.6 ? 2 : 1);
  const title = linkName(getPosixBasename(canvasPath));
  const look = useMemo(() => cleanLook(doc.look), [doc.look]);
  const page = usePage(look);
  // From far away the strokes can't be seen, only paid for.
  const drawn = Boolean(page.look.quill) && view.zoom >= 0.3;
  // Strokes are slow to paint, so the board is kept as one picture while it moves. After zooming it is painted again, sharp.
  const [sharp, setSharp] = useState(false);
  useEffect(() => {
    if (!drawn) return;
    const t = setTimeout(() => {
      setSharp(true);
      requestAnimationFrame(() => requestAnimationFrame(() => setSharp(false)));
    }, 260);
    return () => clearTimeout(t);
  }, [drawn, view.zoom]);
  const changeLook = (next: PageLook) => show({ ...docRef.current, look: { ...next } });
  // The sheet moves and grows with the board, within sizes at which its grain still looks like paper.
  let sheet = TILE * view.zoom;
  while (sheet < 380) sheet *= 2;
  while (sheet > 1500) sheet /= 2;
  /** A pattern that moves with the board on a layer of its own, so that moving the board paints nothing again. */
  const pattern = (step: number, image?: string): React.CSSProperties => ({
    width: size.w + step,
    height: size.h + step,
    backgroundImage: image,
    backgroundSize: `${step}px ${step}px`,
    transform: `translate(${(((view.x % step) + step) % step) - step}px, ${(((view.y % step) + step) % step) - step}px)`,
  });
  const backdrop = page.colors ? ({ backgroundColor: page.colors['--bg-editor'], '--page-age': (page.style as Record<string, unknown>)['--page-age'] } as React.CSSProperties) : undefined;

  return (
    <div
      ref={root}
      className={`bd${slide !== null ? ' presenting' : ''}${readOnly ? ' read-only' : ''}`}
      onKeyDown={onKeyDown}
      // After a button or menu that closed itself, the keys should work on the board again.
      onClick={() =>
        requestAnimationFrame(() => {
          if (!document.activeElement || document.activeElement === document.body) stageRef.current?.focus({ preventScroll: true });
        })
      }
    >
      <header className="view-bar">
        <h2>{title}</h2>
        <span className="view-count">
          {doc.nodes.length} {doc.nodes.length === 1 ? 'item' : 'items'}
          {readOnly && ', view only'}
        </span>
        <span className="grow" />
        {peersApi.peers.some((p) => p.name) && (
          <span className="bd-here">
            {peersApi.peers.filter((p) => p.name).map((p) => (
              <i key={p.id} title={`${p.name} is here`} style={{ background: p.color }}>
                {p.name.slice(0, 1).toUpperCase()}
              </i>
            ))}
          </span>
        )}
        {people.length > 0 && (
          <button className={`tool-text${worldTime.shown ? ' active' : ''}`} aria-pressed={worldTime.shown} title="Show who is alive in a year" onClick={() => worldTime.show(!worldTime.shown)}>
            <Clock size={15} />
            <span>Year</span>
          </button>
        )}
        <MenuButton title="Save or copy as a picture or PDF" className="tool-text" align="right" icon={<><Download size={15} /><span>{exporting ? 'Exporting…' : 'Export'}</span></>}>
          {(close) =>
            (
              [
                ['png', sel.nodes.length ? 'Selection as a picture (PNG)…' : 'Picture (PNG)…'],
                ['copy', sel.nodes.length ? 'Copy selection as a picture' : 'Copy as a picture'],
                ['pdf', frames.length ? `PDF, a page for each frame (${frames.length})…` : 'PDF…'],
              ] as const
            ).map(([kind, name]) => (
              <MenuItem
                key={kind}
                disabled={exporting || !doc.nodes.length}
                onPick={() => {
                  close();
                  void save(kind);
                }}
              >
                {name}
              </MenuItem>
            ))
          }
        </MenuButton>
        {!readOnly && <PaperButton label look={look} onChange={changeLook} what="board" />}
        <button className="tool-text" title={frames.length ? 'Show the frames one by one' : 'Show the whole board. Add frames to step through it'} disabled={!doc.nodes.length} onClick={present}>
          <MonitorPlay size={15} />
          <span>Present</span>
        </button>
      </header>

      <div
        ref={setStage}
        className={`bd-stage${busy ? ' busy' : ''}${quillOn ? ' drawing' : ''}${page.colors ? ` sheet${page.look.paper === 'night' ? ' night' : ''}` : ''}`}
        tabIndex={0}
        role="application"
        aria-label={`${title}, moodboard`}
        style={backdrop}
        onPointerDown={onPointerDown}
        onPointerMove={(e) => {
          pointer.current = { clientX: e.clientX, clientY: e.clientY };
          if (live) {
            const p = toWorld(e);
            peersApi.move(p.x, p.y);
          }
        }}
        onPointerLeave={() => live && peersApi.move(null, null)}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => void onDrop(e)}
      >
        {page.tile && <div className="bd-paper" style={pattern(sheet, `url("${page.tile}")`)} />}
        {slide === null && <div className="bd-paper bd-grid" style={pattern(spacing, page.colors ? `radial-gradient(${page.colors['--border-strong']} 1px, transparent 1.2px)` : undefined)} />}
        <div className={`bd-world${glide ? ' glide' : ''}${settling ? ' settle' : ''}${view.zoom < 0.22 ? ' far' : ''}${page.className}${drawn ? ' drawn' : ''}${drawn && !sharp ? ' moving' : ''}`} style={{ ...page.style, transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
          {visible.filter((n) => n.type === 'group').map(card)}
          <svg className="bd-edges">
            {visiblePaths.map(({ edge, points }) => (
              <BoardEdge key={edge.id} edge={edge} points={points} quill={drawn} selected={selected.has(edge.id)} />
            ))}
            {kin.map((l) => (
              <FamilyLine key={l.id} line={l} quill={drawn} selected={selected.has(l.id)} />
            ))}
            {draft && <DraftEdge points={draft.points} />}
          </svg>
          {visible.filter((n) => n.type !== 'group').map(card)}
          {visiblePaths.map(({ edge, points }) => edge.label && <BoardLabel key={edge.id} edge={edge} points={points} />)}
          {kin.map(
            (l) =>
              l.label && (
                <div key={`${l.id}-label`} className="bd-label" style={{ left: l.labelAt.x, top: l.labelAt.y, ...boardTint(l.edges[0].color) }}>
                  {l.label}
                </div>
              )
          )}
          {stroke && <InkDraft pts={stroke} nib={nib} />}
          {guides.map((g, i) => (
            <div
              key={i}
              className="bd-guide"
              style={
                g.x !== undefined
                  ? { left: g.x, top: g.from, width: 1.2 / view.zoom, height: g.to - g.from }
                  : { top: g.y, left: g.from, height: 1.2 / view.zoom, width: g.to - g.from }
              }
            />
          ))}
          {shown && <div className="bd-mask" style={{ left: shown.x, top: shown.y, width: shown.width, height: shown.height }} />}
          {slide === null &&
            peersApi.peers.map((p) => (
              <React.Fragment key={p.id}>
                {p.selected.map((id) => {
                  const n = byId.get(id);
                  return n && <div key={id} className="bd-peer-box" style={{ left: n.x, top: n.y, width: n.width, height: n.height, color: p.color }} />;
                })}
                {p.x !== null && p.y !== null && p.name && (
                  <div className="bd-peer" style={{ transform: `translate(${p.x}px, ${p.y}px) scale(${1 / view.zoom})`, color: p.color }}>
                    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                      <path d="M2 2l5.5 13 2-5.5L15 7.5z" fill="currentColor" stroke="var(--bg-editor)" strokeWidth="1.2" />
                    </svg>
                    <span style={{ background: p.color }}>{p.name}</span>
                  </div>
                )}
              </React.Fragment>
            ))}
        </div>

        {box && <div className="bd-box" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}

        {doc.nodes.length === 0 && !menu && slide === null && (
          <div className={`bd-empty bd-over${page.className}`} style={page.style}>
            {damaged ? (
              <>
                <h3>This board’s file can’t be read</h3>
                <p>Its contents aren’t a moodboard. Nothing will be written over it.</p>
              </>
            ) : readOnly ? (
              <p>This board is empty.</p>
            ) : (
              <>
                <h3>Right-click to add something</h3>
                <p>Or press a key: C for a card, S for a sticky note, D for a decision. Or start from a template.</p>
                <div>
                  {CANVAS_TEMPLATES.map((t) => (
                    <button key={t.id} className="low-btn" title={t.about} onClick={() => addTemplate(t.id, middle(), true)}>
                      {t.name}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {menu && (
          <div className="bd-over">
            <BoardMenu
              key={menu.mode}
              state={menu}
              stage={stage}
              entries={entries}
              notes={notes}
              onElement={(k) => void add(k, menu.at, menu.from)}
              onTemplate={(id) => addTemplate(id, menu.at)}
              onNotes={pickNotes}
              onClose={() => {
                setMenu(null);
                stage?.focus({ preventScroll: true });
              }}
            />
          </div>
        )}

        {listAt && !readOnly && (
          <div className="bd-over">
            <ListCards
              like={listAt.like}
              onMake={(lines, l, arrange) => {
                setListAt(null);
                addList(lines, l, arrange, listAt.at);
              }}
              onClose={() => {
                setListAt(null);
                stage?.focus({ preventScroll: true });
              }}
            />
          </div>
        )}

        {showTools && (
          <div className="bd-over">
            <BoardToolbar
              nodes={sel.nodes}
              edges={sel.edges}
              stage={stage}
              anchor={{
                x: view.x + (anchorBox.x + anchorBox.width / 2) * view.zoom,
                top: view.y + (anchorBox.y - (sel.nodes.some((n) => n.type === 'group') ? 26 : 0)) * view.zoom,
                bottom: view.y + (anchorBox.y + anchorBox.height) * view.zoom,
              }}
              onColor={(color) => {
                const c = color === 'default' ? undefined : color;
                apply({ ...mapNodes(selRef.current, (n) => ({ ...n, color: c })), edges: mapEdges((x) => ({ ...x, color: c })).edges });
              }}
              onStyle={styleText}
              onShape={(shape) => apply(mapNodes(selRef.current, (n) => (n.type === 'text' && !n.ink ? { ...n, shape: shape === 'card' ? undefined : shape } : n)))}
              onEdge={(change, typingLabel) => {
                const before = docRef.current;
                const next = mapEdges((x) =>
                  change === 'flip'
                    ? { ...x, fromNode: x.toNode, fromSide: x.toSide, toNode: x.fromNode, toSide: x.fromSide }
                    : { ...x, ...change }
                );
                show(next);
                // Typing a label is one step, not one for each letter.
                const last = past.current.at(-1);
                if (typingLabel && last === labelStep.current && last) return;
                remember(before);
                labelStep.current = typingLabel ? past.current.at(-1) ?? null : null;
              }}
              onTidy={(d) => apply(tidyCanvas(docRef.current, selRef.current, d))}
              onArrange={arrange}
              onFrame={frameSelection}
              onOrder={order}
              onDuplicate={() => duplicate()}
              onMakeNote={() => void makeNote()}
              onEditMap={() => {
                const n = sel.nodes[0];
                setMenu({ mode: 'map', x: n.x * view.zoom + view.x, y: n.y * view.zoom + view.y, connect: false, at: { x: n.x, y: n.y }, edit: n.id });
              }}
              onDelete={removeSelected}
              onSplitLines={splitLines}
              onRelative={(as) => {
                const n = sel.nodes[0];
                const e = sel.edges[0];
                if (n) relative(n.id, as);
                else if (e) relative(e.fromNode, 'child', e.toNode);
              }}
              onPortrait={(remove) => {
                const n = sel.nodes[0];
                if (remove) apply(mapNodes(new Set([n.id]), ({ portrait: _p, ...x }) => x));
                else void pickPortrait(n.id);
              }}
              onPersonNote={() => {
                const n = sel.nodes[0];
                setMenu({ mode: 'person', x: n.x * view.zoom + view.x, y: n.y * view.zoom + view.y, connect: false, at: { x: n.x, y: n.y }, edit: n.id });
              }}
              onRelativesFromNote={() => {
                const n = sel.nodes[0];
                if (n.file) relativesFrom(n.file, { x: n.x, y: n.y });
              }}
              onPerson={(on) =>
                apply({
                  ...mapNodes(selRef.current, (n) => {
                    if (!on) return (({ person: _p, portrait: _q, ...x }) => x)(n);
                    if ((n.type !== 'text' && n.type !== 'file') || n.ink) return n;
                    const e = canvasElement('person');
                    return (({ shape: _s, style: _y, ...x }) => ({ ...x, person: true, width: e.width, height: e.height }))(n);
                  }),
                  // Between cards, a line of a family is an ordinary one again.
                  edges: on ? docRef.current.edges : docRef.current.edges.map((x) => (x.kin && (selRef.current.has(x.fromNode) || selRef.current.has(x.toNode)) ? (({ kin: _k, ...o }) => o)(x) : x)),
                })
              }
              onArrangeFamily={() => applyFamily(layoutFamilies(docRef.current, sel.nodes.map((n) => n.id)))}
              freeFamilies={doc.freeFamilies === true}
              onFreeFamilies={(free) => {
                const { freeFamilies: _f, ...rest } = docRef.current;
                show(free ? { ...rest, freeFamilies: true } : rest);
              }}
            />
          </div>
        )}

        {quillOn && slide === null && !openMap && (
          <div className="bd-dock bd-nibs bd-over" role="toolbar" aria-label="Quill" onPointerDown={(e) => e.stopPropagation()}>
            {NIBS.map((n) => (
              <button key={n.w} className={`icon-btn${nib.w === n.w ? ' active' : ''}`} title={`${n.name} nib`} aria-label={`${n.name} nib`} aria-pressed={nib.w === n.w} onClick={() => setNib({ w: n.w })}>
                <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
                  <path d="M3 14C7 4 11 18 17 6" fill="none" stroke="currentColor" strokeWidth={n.w * 0.75} strokeLinecap="round" />
                </svg>
              </button>
            ))}
            <i className="bd-sep" />
            <div className="kb-dots" role="radiogroup" aria-label="Color of the ink">
              {BOARD_COLORS.map((c) => (
                <button key={c} role="radio" aria-checked={nib.color === c} title={c === 'default' ? 'The ink of the board' : CANVAS_CARD_COLORS[c].label} aria-label={c === 'default' ? 'The ink of the board' : CANVAS_CARD_COLORS[c].label} style={boardTint(c)} onClick={() => setNib({ color: c })} />
              ))}
            </div>
            <i className="bd-sep" />
            <button className="low-btn" title="Stop drawing (Esc)" onClick={() => setQuillOn(false)}>
              Done
            </button>
          </div>
        )}

        {slide === null && !openMap && (
          <div className="bd-dock bd-over" onPointerDown={(e) => e.stopPropagation()}>
            {!readOnly && (
              <>
                <button
                  className="low-btn primary"
                  title="Add something (right-click the board)"
                  onClick={() => {
                    if (menuRef.current) return setMenu(null);
                    setSelected([]);
                    setMenu({ mode: 'elements', x: size.w / 2 - 145, y: size.h - 470, connect: false, at: middle() });
                  }}
                >
                  <Plus size={14} /> Add
                </button>
                <button className="icon-btn" title="Cards from a list (L)" aria-label="Cards from a list" onClick={() => addTemplate('list', middle())}>
                  <ListPlus size={15} />
                </button>
                <button
                  className={`icon-btn${quillOn ? ' active' : ''}`}
                  title="Draw with the quill (Q)"
                  aria-label="Draw with the quill"
                  aria-pressed={quillOn}
                  onClick={() => {
                    setMenu(null);
                    setSelected([]);
                    setQuillOn((v) => !v);
                  }}
                >
                  <Feather size={15} />
                </button>
                <button className="icon-btn" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!canUndo.undo} onClick={undo}>
                  <Undo2 size={15} />
                </button>
                <button className="icon-btn" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!canUndo.redo} onClick={redo}>
                  <Redo2 size={15} />
                </button>
                <i className="bd-sep" />
                <button className={`icon-btn ${snapOn ? 'active' : ''}`} title="Snap to the grid" aria-label="Snap to the grid" aria-pressed={snapOn} onClick={() => setSnapOn((v) => !v)}>
                  <Grid3x3 size={15} />
                </button>
              </>
            )}
            <button className="icon-btn" title="Zoom out" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.2)}>
              <Minus size={15} />
            </button>
            <button className="bd-zoom" title="Back to 100% (Ctrl+0)" onClick={() => zoomBy(1 / view.zoom)}>
              {Math.round(view.zoom * 100)}%
            </button>
            <button className="icon-btn" title="Zoom in" aria-label="Zoom in" onClick={() => zoomBy(1.2)}>
              <Plus size={15} />
            </button>
            <button className="icon-btn" title="Show everything" aria-label="Show everything" onClick={() => showAll()}>
              <Maximize size={15} />
            </button>
          </div>
        )}

        {openMap && (
          <div className="bd-map-open bd-over" role="dialog" aria-label="Notes in this map">
            <header>
              <b>{openMap.map((f) => notes[f]?.title || linkName(f)).join(', ')}</b>
              <button
                className="low-btn"
                autoFocus
                onClick={() => {
                  setOpenMap(null);
                  stage?.focus({ preventScroll: true });
                }}
              >
                <X size={14} /> Back to the board
              </button>
            </header>
            <div>{props.renderGraph(openMap)}</div>
          </div>
        )}
      </div>

      {worldTime.shown && slide === null && people.length > 0 && (
        <div className="time-foot">
          <TimeBar className="below" marks={marks} />
        </div>
      )}

      {slide !== null && (
        <div className="bd-show">
          {frames.length > 1 && (
            <button className="icon-btn" title="Previous frame" aria-label="Previous frame" disabled={slide === 0} onClick={() => setSlide((s) => Math.max(0, (s ?? 0) - 1))}>
              <ChevronLeft size={16} />
            </button>
          )}
          <span>
            {shown ? shown.label || `Frame ${slide + 1}` : title}
            {frames.length > 1 && <small>{`${Math.min(slide, frames.length - 1) + 1} of ${frames.length}`}</small>}
          </span>
          {frames.length > 1 && (
            <button className="icon-btn" title="Next frame" aria-label="Next frame" disabled={slide >= frames.length - 1} onClick={() => setSlide((s) => Math.min(frames.length - 1, (s ?? 0) + 1))}>
              <ChevronRight size={16} />
            </button>
          )}
          <button className="low-btn" onClick={stopPresenting}>
            End
          </button>
        </div>
      )}
    </div>
  );
};
