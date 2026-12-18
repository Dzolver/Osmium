import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Compass, Crosshair, Flag, Loader2, Maximize, Search, Shapes, X } from 'lucide-react';
import {
  formatOrdinal,
  isDated,
  resolveWhen,
  type ChronologyIndex,
} from '../../../shared/chronology/chronology';
import {
  hydrateModel,
  milestoneAtHeight,
  sanitizeStrataShapes,
  STRATA_SHAPES,
  type StrataModel,
  type StrataShape,
} from '../../../shared/strata/strataModel';
import type { StrataLayoutFile } from '../../../shared/strata/strataLayoutFile';
import {
  insertMilestoneText,
  replaceMilestoneLine,
  safeNoteName,
  setFrontmatterField,
} from '../../../shared/strata/noteEdits';
import type {
  GraphSettings,
  VaultChronologySettings,
  VaultConfig,
  VaultSnapshot,
} from '../../../shared/types';
import { milestoneInsertPos } from '../Editor/milestoneCards';
import { MilestoneDialog } from '../Chronology/MilestoneDialog';
import { useAppearance } from '../../theme/useAppearance';
import {
  computeStrata,
  slimIndexForStrata,
  type StrataComputeRequest,
  type StrataComputeResult,
} from './strataCompute';
import { StrataLabels } from './strataLabels';
import { DETAIL_BUDGET, StrataScene, type StrataDetail, type StrataHit } from './strataScene';
import StrataWorker from './strataWorker?worker&inline';

interface StrataViewProps {
  index: ChronologyIndex;
  snapshot: VaultSnapshot;
  graphSettings: GraphSettings;
  chronology: VaultChronologySettings | undefined;
  readOnly?: boolean;
  /** In someone else's session: use the host's layout and shapes. */
  isGuest?: boolean;
  onOpenNote: (path: string, line?: number) => void;
  onToast: (msg: string) => void;
  onSnapshot?: (snapshot: VaultSnapshot) => void;
}

interface Prefs {
  detail: StrataDetail;
  showStragglers: boolean;
  depth: number;
  hollowUpTo: number | null;
  /** 0..1: how much more links widen a building. */
  sizeByLinks: number;
  /** Note names at the foot of each stack. */
  showNames: boolean;
}

/** Load-phase timestamps (read by the stress test; cheap). */
const strataMarks: Record<string, number> = {};
const mark = (name: string) => {
  let key = name;
  for (let i = 2; key in strataMarks; i++) key = `${name}${i}`;
  strataMarks[key] = Math.round(performance.now());
  (window as unknown as { __strataMarks?: Record<string, number> }).__strataMarks = strataMarks;
};

const PREFS_KEY = 'osmium.strata.prefs';
const loadPrefs = (): Prefs => {
  const d: Prefs = { detail: 'medium', showStragglers: false, depth: 0, hollowUpTo: null, sizeByLinks: 0.6, showNames: true };
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<Prefs>;
    return {
      detail: raw.detail && raw.detail in DETAIL_BUDGET ? raw.detail : d.detail,
      showStragglers: raw.showStragglers === true,
      depth: Number.isInteger(raw.depth) && (raw.depth as number) >= 0 ? (raw.depth as number) : 0,
      hollowUpTo: Number.isInteger(raw.hollowUpTo) ? (raw.hollowUpTo as number) : null,
      sizeByLinks:
        typeof raw.sizeByLinks === 'number' && raw.sizeByLinks >= 0 && raw.sizeByLinks <= 1 ? raw.sizeByLinks : d.sizeByLinks,
      showNames: raw.showNames !== false,
    };
  } catch {
    return d;
  }
};

const POINT_BUDGET = 1_500_000;

function cssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

type Menu =
  | { kind: 'building'; x: number; y: number; hit: StrataHit }
  | { kind: 'ground'; x: number; y: number; at: { x: number; z: number } };

type Dialog =
  | {
      kind: 'milestone';
      path: string;
      date: string;
      /** Where the user pointed, shown as a hint. */
      hint?: string;
      /** Editing this existing milestone instead of adding one. */
      edit?: { rawDate: string; title: string };
    }
  | { kind: 'end'; path: string; date: string }
  | { kind: 'note'; at: { x: number; z: number } | null }
  | { kind: 'shapes' };

/**
 * Strata: the vault as a city. Each dated note is a building standing where the graph puts it; height
 * is time, eras are floors, filled floors have a milestone and hollow ones are gaps. Far parts of the
 * city become fading point clouds so even huge vaults stay smooth.
 */
export const StrataView: React.FC<StrataViewProps> = ({
  index,
  snapshot,
  graphSettings,
  chronology,
  readOnly = false,
  isGuest = false,
  onOpenNote,
  onToast,
  onSnapshot,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<StrataScene | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const reqId = useRef(0);
  const layoutRef = useRef<StrataLayoutFile | null>(null);
  const [layoutLoaded, setLayoutLoaded] = useState(false);
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [model, setModel] = useState<StrataModel | null>(null);
  const [busy, setBusy] = useState<{ stage: string; progress: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  // Graph colours (null until loaded: the first build waits for them).
  const [colors, setColors] = useState<{
    colors: Map<string, string | undefined>;
    groupOf: Map<string, string>;
  } | null>(null);
  // One request in flight at a time; a newer one replaces a queued one (big vaults take seconds).
  const inFlight = useRef(false);
  const queued = useRef<StrataComputeRequest | null>(null);
  const [hover, setHover] = useState<{ hit: StrataHit; x: number; y: number } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [search, setSearch] = useState('');
  /** Era paths picked in the filter (empty: every era). */
  const [eraFilter, setEraFilter] = useState<string[]>([]);
  const [eraMenu, setEraMenu] = useState(false);
  const labelsLayer = useRef<StrataLabels | null>(null);
  const [timings, setTimings] = useState<StrataComputeResult['timings'] | null>(null);
  const [stats, setStats] = useState({ instances: 0, points: 0 });
  const appearance = useAppearance();
  const editable = !readOnly;
  const shapes = useMemo(
    () => sanitizeStrataShapes(chronology?.strataShapes) ?? {},
    [chronology?.strataShapes]
  );

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      /* storage unavailable */
    }
  }, [prefs]);

  // ----- scene lifecycle ------------------------------------------------------------------------
  // The scene is rebuilt (sceneGen + 1) if the graphics context is lost and doesn't come back.
  const [sceneGen, setSceneGen] = useState(0);
  const [glLost, setGlLost] = useState<'no' | 'waiting' | 'gone'>('no');
  const lastPoints = useRef<StrataComputeResult['points'] | null>(null);
  const modelRef = useRef<StrataModel | null>(null);
  const savedView = useRef<ReturnType<StrataScene['getView']> | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let scene: StrataScene;
    try {
      scene = new StrataScene(host);
    } catch (err) {
      setError("The 3D city needs WebGL, which isn't available here. The List view still works.");
      return;
    }
    sceneRef.current = scene;
    mark('mounted');
    (host as HTMLElement & { __strata?: StrataScene }).__strata = scene;
    labelsLayer.current = new StrataLabels(host);
    scene.onAfterLod = () =>
      setStats({ instances: scene.stats.instances, points: scene.stats.points });
    let giveUp: number | null = null;
    scene.onContextChange = (lost) => {
      if (giveUp !== null) window.clearTimeout(giveUp);
      giveUp = null;
      if (lost) {
        savedView.current = scene.getView();
        setGlLost('waiting');
        giveUp = window.setTimeout(() => setGlLost('gone'), 4000);
      } else setGlLost('no');
    };
    // Rebuilt after a lost context: put the city and the view back.
    if (modelRef.current && lastPoints.current) {
      scene.setModel(modelRef.current, lastPoints.current, false);
      if (savedView.current) scene.setView(savedView.current);
    }
    return () => {
      if (giveUp !== null) window.clearTimeout(giveUp);
      labelsLayer.current?.dispose();
      labelsLayer.current = null;
      scene.dispose();
      sceneRef.current = null;
    };
  }, [sceneGen]);

  // Theme colours live in CSS variables on <html>; repaint when they change.
  const [themeTick, setThemeTick] = useState(0);
  useEffect(() => {
    const obs = new MutationObserver(() => setThemeTick((t) => t + 1));
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'class', 'data-theme'],
    });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.setPalette(
      {
        background: cssVar('--bg-editor', cssVar('--bg-primary', '#181a1f')),
        ink: cssVar('--text-primary', '#c8cdd6'),
        grid: cssVar('--border-strong', '#3b4252'),
        accent: cssVar('--accent-teal', '#5e9ea0'),
      },
      appearance
    );
  }, [appearance, themeTick, sceneGen]);

  useEffect(() => {
    sceneRef.current?.setDetail(prefs.detail);
  }, [prefs.detail, sceneGen]);

  useEffect(() => {
    sceneRef.current?.setSizeByLinks(prefs.sizeByLinks);
  }, [prefs.sizeByLinks, sceneGen]);

  useEffect(() => {
    sceneRef.current?.setEraLevel(prefs.depth);
  }, [prefs.depth, sceneGen, model]);

  // ----- inputs: layout, colours ----------------------------------------------------------------
  useEffect(() => {
    let alive = true;
    void window.osmium.getStrataLayout().then((r) => {
      if (!alive) return;
      layoutRef.current = r.layout;
      mark('layout');
      setLayoutLoaded(true);
      setLayoutVersion((v) => v + 1);
    });
    const off = window.osmium.onStrataLayoutChanged((layout) => {
      layoutRef.current = layout;
      setLayoutVersion((v) => v + 1);
    });
    return () => {
      alive = false;
      off();
    };
  }, [isGuest]);

  useEffect(() => {
    let alive = true;
    void window.osmium.getNodeColors(graphSettings).then((byPath) => {
      if (!alive) return;
      const groups = (graphSettings.groups ?? []).filter((x) => x.enabled);
      const byColor = new Map(groups.map((g) => [g.color.toLowerCase(), g.id]));
      const c = new Map<string, string | undefined>();
      const groupOf = new Map<string, string>();
      for (const [path, color] of Object.entries(byPath)) {
        c.set(path, color);
        const grp = byColor.get(color.toLowerCase());
        if (grp) groupOf.set(path, grp);
      }
      mark('colors');
      setColors({ colors: c, groupOf });
    });
    return () => {
      alive = false;
    };
  }, [graphSettings, snapshot.notes]);

  const links = useMemo(() => {
    const out: Array<[string, string]> = [];
    for (const [src, list] of Object.entries(snapshot.resolvedLinksBySource ?? {})) {
      for (const l of list)
        if (l.isResolved && l.targetPath !== src && l.targetPath.toLowerCase().endsWith('.md'))
          out.push([src, l.targetPath]);
    }
    return out;
  }, [snapshot.resolvedLinksBySource]);

  // ----- compute --------------------------------------------------------------------------------
  const apply = useCallback(
    (res: StrataComputeResult) => {
      // A newer request has superseded this one, but a new layout is still the latest layout:
      // keep and save it, or the next build would find nothing new to save.
      if (res.layout && !isGuest) {
        // Keep spots it doesn't know yet (e.g. a building just placed by hand).
        const kept = layoutRef.current?.positions ?? {};
        const positions = { ...res.layout.positions };
        for (const [p, xy] of Object.entries(kept)) if (!positions[p]) positions[p] = xy;
        const merged: StrataLayoutFile = { ...res.layout, positions };
        layoutRef.current = merged;
        void window.osmium.saveStrataLayout(merged).catch(() => undefined);
      }
      if (res.id !== reqId.current) return;
      mark('result');
      const m = hydrateModel(res.model);
      const first = !model;
      setModel(m);
      setTimings(res.timings);
      setBusy(null);
      modelRef.current = m;
      lastPoints.current = res.points;
      sceneRef.current?.setModel(m, res.points, first);
      mark('shown');
    },
    [model, isGuest]
  );
  const applyRef = useRef(apply);
  applyRef.current = apply;

  useEffect(() => {
    if (!layoutLoaded || !colors || !sceneRef.current) return;
    mark('build');
    const timer = window.setTimeout(() => {
      const id = ++reqId.current;
      const nodes: string[] = [];
      for (const n of index.notes.values()) if (n.kind === 'note') nodes.push(n.path);
      const pinnedGraph = graphSettings.pinned ?? {};
      const prev = layoutRef.current?.positions ?? {};
      const pinned: Record<string, [number, number]> = {};
      for (const p of Object.keys(pinnedGraph)) if (prev[p]) pinned[p] = prev[p];
      const shapeMap = new Map<string, StrataShape>();
      for (const [p, g] of colors.groupOf) if (shapes[g]) shapeMap.set(p, shapes[g]);
      const req: StrataComputeRequest = {
        id,
        index: slimIndexForStrata(index),
        nodes,
        links,
        previous: layoutRef.current,
        frozen: isGuest && Boolean(layoutRef.current),
        pinned,
        colors: colors.colors,
        shapes: shapeMap,
        depth: prefs.depth,
        showStragglers: prefs.showStragglers,
        hollowUpToEra: prefs.hollowUpTo,
        eraFilter,
        pointBudget: POINT_BUDGET,
      };
      setBusy({ stage: 'Laying out the city', progress: 0 });
      let w = workerRef.current;
      if (!w) {
        try {
          w = new StrataWorker();
          w.onmessage = (e: MessageEvent) => {
            const d = e.data as {
              type: string;
              id: number;
              progress?: number;
              stage?: string;
              result?: StrataComputeResult;
              message?: string;
            };
            if (d.type === 'progress' && d.id === reqId.current)
              setBusy({
                stage: d.stage === 'model' ? 'Raising buildings' : 'Laying out the city',
                progress: d.progress ?? 0,
              });
            else if (d.type === 'done' || d.type === 'error') {
              inFlight.current = false;
              if (d.type === 'done' && d.result) applyRef.current(d.result);
              else if (d.id === reqId.current) {
                setBusy(null);
                setError(d.message ?? 'Could not build the city.');
              }
              const next = queued.current;
              queued.current = null;
              if (next && workerRef.current) {
                if (layoutRef.current && !next.frozen) next.previous = layoutRef.current;
                inFlight.current = true;
                workerRef.current.postMessage(next);
              }
            }
          };
          workerRef.current = w;
        } catch {
          w = null;
        }
      }
      if (w) {
        if (inFlight.current) queued.current = req;
        else {
          inFlight.current = true;
          mark('posted');
          w.postMessage(req);
        }
      } else {
        // No worker: compute here (blocks briefly on big vaults).
        window.setTimeout(() => {
          try {
            applyRef.current(computeStrata(req));
          } catch (err) {
            setBusy(null);
            setError(err instanceof Error ? err.message : String(err));
          }
        }, 0);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    index,
    links,
    colors,
    shapes,
    prefs.depth,
    prefs.showStragglers,
    prefs.hollowUpTo,
    eraFilter,
    layoutLoaded,
    layoutVersion,
    isGuest,
    graphSettings.pinned,
  ]);

  useEffect(() => () => workerRef.current?.terminate(), []);

  // ----- focus: the hovered or selected note and its links stay bright -----------------------------
  const neighbours = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const [a, b] of links) {
      (m.get(a) ?? m.set(a, []).get(a)!).push(b);
      (m.get(b) ?? m.set(b, []).get(b)!).push(a);
    }
    return m;
  }, [links]);
  const buildingIndex = useMemo(() => new Map((model?.buildings ?? []).map((b, i) => [b.path, i])), [model]);
  const focusPath = hover?.hit.building.path ?? selected;
  const focus = useMemo(() => {
    if (!focusPath) return null;
    const set = new Set<number>();
    const me = buildingIndex.get(focusPath);
    if (me === undefined) return null;
    set.add(me);
    for (const n of neighbours.get(focusPath) ?? []) {
      const bi = buildingIndex.get(n);
      if (bi !== undefined) set.add(bi);
    }
    return set;
  }, [focusPath, buildingIndex, neighbours]);
  useEffect(() => {
    sceneRef.current?.setFocus(focus);
  }, [focus, model, sceneGen]);

  // Esc clears the selection and any lit time band (when not typing somewhere).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || dialog || menu) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (!hostRef.current?.isConnected || !hostRef.current.offsetParent) return;
      setSelected(null);
      sceneRef.current?.setSelected(null);
      sceneRef.current?.setBand(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog, menu]);

  // Picked eras are lit as bands across the city.
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || !model) return;
    const color = cssVar('--accent-teal', '#5e9ea0');
    scene.setBands(
      model.eraPlanes.filter((e) => eraFilter.includes(e.path)).map((e) => ({ y0: e.y0, y1: e.y1, color }))
    );
  }, [eraFilter, model, sceneGen]);

  // ----- labels (moved with the camera, outside React) --------------------------------------------
  const labelState = useRef({ showNames: prefs.showNames, focus, selected: null as number | null, depth: prefs.depth });
  labelState.current = {
    showNames: prefs.showNames,
    focus,
    selected: selected ? (buildingIndex.get(selected) ?? null) : null,
    depth: prefs.depth,
  };
  useEffect(() => {
    let raf = 0;
    let lastFrame = -1;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const scene = sceneRef.current;
      const layer = labelsLayer.current;
      if (!scene || !layer || !model) return;
      if (scene.stats.frames === lastFrame) return;
      lastFrame = scene.stats.frames;
      const st = labelState.current;
      layer.update(scene, model, {
        showNames: st.showNames,
        focus: st.focus,
        selected: st.selected,
        eras: model.eraPlanes.filter((e) => e.depth === st.depth),
      });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [model, sceneGen]);
  // Label settings changed without the camera moving: draw a frame so the labels follow.
  useEffect(() => {
    sceneRef.current?.changed();
  }, [prefs.showNames, prefs.depth, focus]);

  // ----- pointer ---------------------------------------------------------------------------------
  const pending = useRef<{ x: number; y: number } | null>(null);
  const onPointerMove = (e: React.PointerEvent) => {
    if (e.buttons || !onCanvas(e)) return;
    const first = !pending.current;
    pending.current = { x: e.clientX, y: e.clientY };
    if (!first) return;
    requestAnimationFrame(() => {
      const at = pending.current;
      pending.current = null;
      const scene = sceneRef.current;
      if (!scene || !at) return;
      const hit = scene.pick(at.x, at.y);
      scene.setHover(hit?.building ?? null);
      const r = hostRef.current!.getBoundingClientRect();
      setHover(hit ? { hit, x: at.x - r.left, y: at.y - r.top } : null);
    });
  };

  // Only the canvas itself counts (the menu, hover card and labels live inside the stage too).
  const onCanvas = (e: React.SyntheticEvent) => (e.target as HTMLElement).tagName === 'CANVAS';
  const downAt = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (!onCanvas(e)) return;
    downAt.current = { x: e.clientX, y: e.clientY };
    setMenu(null);
  };
  const isClick = (e: React.MouseEvent) =>
    downAt.current && Math.hypot(e.clientX - downAt.current.x, e.clientY - downAt.current.y) < 5;

  const dateAt = (y: number) =>
    model ? formatOrdinal(model.yToOrdinal(y), index.calendar, 'year') : '';

  /** The innermost era at a height. */
  const eraAtY = (y: number): string | null => {
    if (!model) return null;
    const o = model.yToOrdinal(y);
    return index.eras.filter((e) => e.from <= o && e.to >= o).sort((a, b) => b.depth - a.depth)[0]?.name ?? null;
  };

  /** Up to three of a note's milestones nearest a height (to edit from the city). */
  const nearestMilestones = (path: string, y: number) => {
    const note = index.notes.get(path);
    if (!note || !model) return [];
    const o = model.yToOrdinal(y);
    return note.milestones
      .filter((m) => m.at !== null)
      .sort((a, b) => Math.abs(a.at! - o) - Math.abs(b.at! - o))
      .slice(0, 3);
  };

  const onClick = (e: React.MouseEvent) => {
    if (!onCanvas(e) || !isClick(e)) return;
    const hit = sceneRef.current?.pick(e.clientX, e.clientY);
    setSelected(hit?.building.path ?? null);
    sceneRef.current?.setSelected(hit?.building ?? null);
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if (!onCanvas(e)) return;
    const hit = sceneRef.current?.pick(e.clientX, e.clientY);
    if (!hit || !model) return;
    const note = index.notes.get(hit.building.path);
    const m = note ? milestoneAtHeight(model, note, hit.y) : null;
    onOpenNote(hit.building.path, m ? m.line : undefined);
  };

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    if (!onCanvas(e)) return;
    const scene = sceneRef.current;
    if (!scene) return;
    const r = hostRef.current!.getBoundingClientRect();
    const hit = scene.pick(e.clientX, e.clientY);
    if (hit) setMenu({ kind: 'building', x: e.clientX - r.left, y: e.clientY - r.top, hit });
    else {
      const at = scene.groundPoint(e.clientX, e.clientY);
      if (at) setMenu({ kind: 'ground', x: e.clientX - r.left, y: e.clientY - r.top, at });
    }
  };

  // ----- search framing ---------------------------------------------------------------------------
  const runSearch = () => {
    const scene = sceneRef.current;
    if (!scene || !model) return;
    const q = search.trim();
    if (!q) {
      scene.setBand(null);
      return;
    }
    const [namePartRaw, whenRaw] = q.includes('@')
      ? [q.slice(0, q.indexOf('@')), q.slice(q.indexOf('@') + 1)]
      : [q, ''];
    const namePart = namePartRaw.trim().toLowerCase();
    const whenPart = whenRaw.trim();
    const erasByName = new Map(index.eras.map((e) => [e.name.toLowerCase(), e]));
    let band: { from: number; to: number } | null = null;
    if (whenPart) {
      const r = resolveWhen(whenPart, index.calendar, erasByName);
      if (!r.ok) {
        onToast(r.error);
        return;
      }
      band = { from: r.from, to: r.to };
    }
    const accent = cssVar('--accent-amber', '#d4a24c');
    const showBand = (from: number, to: number) =>
      scene.setBand({ y0: model.ordinalToY(from), y1: model.ordinalToY(to + 1), color: accent });
    if (namePart) {
      const list = model.buildings;
      const b =
        list.find((x) => x.name.toLowerCase() === namePart) ??
        list.find((x) => x.name.toLowerCase().startsWith(namePart)) ??
        list.find((x) => x.name.toLowerCase().includes(namePart));
      if (b) {
        const y = band ? model.ordinalToY(band.from) : (b.y0 + b.y1) / 2;
        if (band) showBand(band.from, band.to);
        else scene.setBand(null);
        scene.focusOn(b.x, b.z, y);
        scene.setSelected(b);
        setSelected(b.path);
        return;
      }
      const era = erasByName.get(namePart);
      const ev =
        index.events.find((x) => x.name.toLowerCase() === namePart) ??
        index.events.find((x) => x.name.toLowerCase().includes(namePart));
      const span = era
        ? { from: era.from, to: era.to }
        : ev
          ? { from: ev.from, to: ev.to ?? ev.from }
          : null;
      if (!span) {
        onToast(`Nothing called "${namePartRaw.trim()}" in the city`);
        return;
      }
      band = span;
    }
    if (band) {
      showBand(band.from, band.to);
      const b = model.bounds;
      const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ, 200);
      scene.focusOn(
        (b.minX + b.maxX) / 2,
        (b.minZ + b.maxZ) / 2,
        model.ordinalToY(band.from),
        span * 0.9
      );
    }
  };

  // ----- edits ------------------------------------------------------------------------------------
  /** Change a note's text; `change` returns null when there's nothing to do (with `notFound` shown). */
  const editNote = async (
    path: string,
    change: (text: string) => string | null,
    done: string,
    notFound = 'Nothing to change'
  ) => {
    try {
      const text = await window.osmium.readFile(path);
      const next = change(text);
      if (next === null) {
        onToast(notFound);
        return;
      }
      const snap = await window.osmium.writeFile(path, next);
      onSnapshot?.(snap);
      onToast(done);
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err));
    }
  };

  const createNoteAt = async (
    name: string,
    start: string,
    end: string,
    at: { x: number; z: number } | null
  ) => {
    const clean = safeNoteName(name);
    if (!clean) return onToast('Give the note a name');
    const erasByName = new Map(index.eras.map((e) => [e.name.toLowerCase(), e]));
    for (const d of [start, end].filter(Boolean)) {
      const r = resolveWhen(d, index.calendar, erasByName);
      if (!r.ok) return onToast(r.error);
    }
    const fm = [
      '---',
      `start: ${JSON.stringify(start)}`,
      ...(end ? [`end: ${JSON.stringify(end)}`] : []),
      '---',
      `# ${clean}`,
      '',
    ];
    try {
      const res = await window.osmium.createNote(`${clean}.md`, fm.join('\n'));
      if (at && layoutRef.current && !isGuest) {
        // Stand it where the user clicked; later layouts keep it near there.
        const next: StrataLayoutFile = {
          ...layoutRef.current,
          signature: 'manual',
          positions: {
            ...layoutRef.current.positions,
            [res.path]: [Math.round(at.x * 100) / 100, Math.round(at.z * 100) / 100],
          },
        };
        layoutRef.current = next;
      }
      onSnapshot?.(res.snapshot);
      onToast(`"${clean}" added to the city`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err));
    }
  };

  // ----- render -----------------------------------------------------------------------------------
  const maxDepth = index.eras.reduce((m, e) => Math.max(m, e.depth), 0);
  const levelEras = index.eras
    .filter((e) => e.depth === prefs.depth)
    .sort((a, b) => a.from - b.from);
  const hoverNote = hover ? index.notes.get(hover.hit.building.path) : null;
  const hoverMilestone =
    hover && hoverNote && model ? milestoneAtHeight(model, hoverNote, hover.hit.y) : null;
  const hoverEra =
    hover && model
      ? index.eras
          .filter(
            (e) => e.from <= model.yToOrdinal(hover.hit.y) && e.to >= model.yToOrdinal(hover.hit.y)
          )
          .sort((a, b) => b.depth - a.depth)[0]
      : null;
  const datedCount = useMemo(() => {
    let n = 0;
    for (const x of index.notes.values()) if (isDated(x)) n++;
    return n;
  }, [index]);

  return (
    <div className="strata-view">
      <div className="gallery-toolbar strata-toolbar">
        <div
          className="gallery-search strata-search"
          title="A note, a note @ a date or era, an era, or an event"
        >
          <Search size={13} />
          <input
            aria-label="Find in the city"
            placeholder="Find: Valmora · Valmora @ 1350 · Second Age · The Blight"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') runSearch();
              if (e.key === 'Escape') {
                setSearch('');
                sceneRef.current?.setBand(null);
              }
            }}
          />
        </div>
        {maxDepth > 0 && (
          <label className="gallery-check">
            Eras
            <select
              className="low-input"
              value={prefs.depth}
              onChange={(e) =>
                setPrefs({ ...prefs, depth: Number(e.target.value), hollowUpTo: null })
              }
            >
              {Array.from({ length: maxDepth + 1 }, (_, d) => (
                <option key={d} value={d}>
                  {d === 0 ? 'Top level' : `Level ${d + 1}`}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="strata-era-filter">
          <button
            className={`low-btn${eraFilter.length ? ' primary' : ''}`}
            aria-haspopup="listbox"
            aria-expanded={eraMenu}
            title="Show only notes alive in the eras you pick"
            onClick={() => setEraMenu((v) => !v)}
          >
            {eraFilter.length === 0
              ? 'All eras'
              : eraFilter.length === 1
                ? (index.eras.find((e) => e.path === eraFilter[0])?.name ?? '1 era')
                : `${eraFilter.length} eras`}{' '}
            ▾
          </button>
          {eraMenu && (
            <>
              <div className="tab-menu-backdrop" onMouseDown={() => setEraMenu(false)} />
              <div className="strata-era-menu" role="listbox" aria-multiselectable="true" aria-label="Eras to show">
                <button className="context-menu-item" onClick={() => setEraFilter([])}>
                  {eraFilter.length === 0 ? '✓ ' : ''}All eras
                </button>
                {index.eras
                  .filter((e) => Number.isFinite(e.from))
                  .sort((a, b) => a.from - b.from || a.depth - b.depth)
                  .map((e) => (
                    <label key={e.path} className="strata-era-option" style={{ paddingLeft: 10 + e.depth * 14 }}>
                      <input
                        type="checkbox"
                        checked={eraFilter.includes(e.path)}
                        onChange={(ev) =>
                          setEraFilter((cur) => (ev.target.checked ? [...cur, e.path] : cur.filter((p) => p !== e.path)))
                        }
                      />
                      <span>{e.name}</span>
                      <em>
                        {e.startYear}–{e.endYear}
                      </em>
                    </label>
                  ))}
                {index.eras.length === 0 && <span className="context-menu-note">No eras yet</span>}
              </div>
            </>
          )}
        </div>
        <label className="gallery-check" title="Make well-linked notes wider (like bigger nodes in the graph)">
          Size by links
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            aria-label="Size by links"
            value={prefs.sizeByLinks}
            onChange={(e) => setPrefs({ ...prefs, sizeByLinks: Number(e.target.value) })}
          />
        </label>
        <label className="gallery-check" title="Note names at the foot of each building">
          <input
            type="checkbox"
            checked={prefs.showNames}
            onChange={(e) => setPrefs({ ...prefs, showNames: e.target.checked })}
          />
          Names
        </label>
        <label className="gallery-check" title="Show gaps (hollow floors) only up to this era">
          Gaps to
          <select
            className="low-input"
            value={prefs.hollowUpTo ?? ''}
            onChange={(e) =>
              setPrefs({
                ...prefs,
                hollowUpTo: e.target.value === '' ? null : Number(e.target.value),
              })
            }
          >
            <option value="">All eras</option>
            {levelEras.map((e, i) => (
              <option key={e.path} value={i}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
        <label className="gallery-check" title="Notes without dates, as low slabs">
          <input
            type="checkbox"
            checked={prefs.showStragglers}
            onChange={(e) => setPrefs({ ...prefs, showStragglers: e.target.checked })}
          />
          Undated
        </label>
        <label
          className="gallery-check"
          title="How many buildings near the view are drawn in full; the rest become points"
        >
          Detail
          <select
            className="low-input"
            value={prefs.detail}
            onChange={(e) => setPrefs({ ...prefs, detail: e.target.value as StrataDetail })}
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
        </label>
        {!isGuest && editable && (
          <button
            className="icon-btn"
            title="Building shapes by graph group"
            aria-label="Building shapes"
            onClick={() => setDialog({ kind: 'shapes' })}
          >
            <Shapes size={15} />
          </button>
        )}
        <button
          className="icon-btn"
          title="Show the whole city"
          aria-label="Show the whole city"
          onClick={() => sceneRef.current?.frameAll()}
        >
          <Maximize size={15} />
        </button>
        <button
          className="icon-btn"
          title="Look straight down (like the graph)"
          aria-label="Top-down view"
          onClick={() => sceneRef.current?.topDown()}
        >
          <Compass size={15} />
        </button>
        {selected && (
          <button
            className="icon-btn"
            title="Go to the selected building"
            aria-label="Go to the selected building"
            onClick={() => {
              const b = model?.buildings.find((x) => x.path === selected);
              if (b) sceneRef.current?.focusOn(b.x, b.z, (b.y0 + b.y1) / 2);
            }}
          >
            <Crosshair size={15} />
          </button>
        )}
        <span
          className="gallery-count strata-stats"
          data-instances={stats.instances}
          data-points={stats.points}
        >
          {model
            ? `${model.buildings.length.toLocaleString()} buildings · ${stats.instances.toLocaleString()} floors near · ${stats.points.toLocaleString()} points`
            : ''}
          {timings
            ? ` · built in ${((timings.layout + timings.model + timings.points) / 1000).toFixed(1)}s`
            : ''}
        </span>
      </div>

      <div
        className="strata-stage"
        ref={hostRef}
        onPointerMove={onPointerMove}
        onPointerDown={onPointerDown}
        onPointerLeave={() => {
          setHover(null);
          sceneRef.current?.setHover(null);
        }}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        onContextMenu={onContextMenu}
      >
        {error && <div className="strata-empty">{error}</div>}
        {glLost !== 'no' && (
          <div className="strata-empty" role="alert">
            {glLost === 'waiting' ? (
              <>
                <Loader2 size={14} className="strata-spin" /> The graphics driver restarted. Getting
                the city back…
              </>
            ) : (
              <>
                The graphics driver restarted and the 3D view didn't come back on its own.
                <button
                  className="low-btn primary"
                  onClick={() => {
                    setGlLost('no');
                    setSceneGen((g) => g + 1);
                  }}
                >
                  Reload the city
                </button>
              </>
            )}
          </div>
        )}
        {!error && model && !model.hasTimeline && (
          <div className="strata-empty">
            <Box size={18} /> Add eras in the List view (Set up timeline) to raise the city. Until
            then, notes stand as flat slabs.
          </div>
        )}
        {!error && model && model.hasTimeline && datedCount === 0 && (
          <div className="strata-empty">
            No dated notes yet. Give a note a <code>start:</code> to raise its building.
          </div>
        )}
        {busy && (
          <div className="strata-busy" role="status">
            <Loader2 size={14} className="strata-spin" /> {busy.stage}
            {busy.progress > 0 && busy.progress < 1 ? ` ${Math.round(busy.progress * 100)}%` : '…'}
          </div>
        )}
        {hover && !menu && (
          <div className="strata-hover" style={{ left: hover.x + 14, top: hover.y + 14 }}>
            <strong>{hover.hit.building.name}</strong>
            {hoverNote && (
              <span>
                {hoverNote.startLabel ?? '?'} – {hoverNote.endLabel ?? 'now'}
              </span>
            )}
            {model && (
              <span>
                At {dateAt(hover.hit.y)}
                {hoverEra ? ` · ${hoverEra.name}` : ''}
              </span>
            )}
            {hoverMilestone && (
              <span className="strata-hover-ms">
                <Flag size={11} /> {hoverMilestone.rawDate} · {hoverMilestone.title}
              </span>
            )}
            <em>Double-click to open</em>
          </div>
        )}
        {menu && (
          <div
            className="context-menu strata-menu"
            style={{ left: menu.x, top: menu.y }}
            role="menu"
            onClick={(e) => e.stopPropagation()}
          >
            {menu.kind === 'building' ? (
              <>
                <button
                  className="context-menu-item"
                  role="menuitem"
                  onClick={() => {
                    onOpenNote(menu.hit.building.path);
                    setMenu(null);
                  }}
                >
                  Open note
                </button>
                {editable && (
                  <>
                    <button
                      className="context-menu-item"
                      role="menuitem"
                      onClick={() => {
                        setDialog({
                          kind: 'milestone',
                          path: menu.hit.building.path,
                          date: dateAt(menu.hit.y),
                          hint: `You pointed at ${dateAt(menu.hit.y)}${eraAtY(menu.hit.y) ? ` (${eraAtY(menu.hit.y)})` : ''}. Pick a month and day for an exact date, or change the year.`,
                        });
                        setMenu(null);
                      }}
                    >
                      Add milestone near {dateAt(menu.hit.y)}…
                    </button>
                    {nearestMilestones(menu.hit.building.path, menu.hit.y).map((m) => (
                      <button
                        key={`${m.line}-${m.rawDate}`}
                        className="context-menu-item"
                        role="menuitem"
                        onClick={() => {
                          setDialog({
                            kind: 'milestone',
                            path: menu.hit.building.path,
                            date: m.rawDate,
                            edit: { rawDate: m.rawDate, title: m.title },
                          });
                          setMenu(null);
                        }}
                      >
                        Edit “{m.title || m.rawDate}” ({m.rawDate})…
                      </button>
                    ))}
                    <button
                      className="context-menu-item"
                      role="menuitem"
                      onClick={() => {
                        setDialog({
                          kind: 'end',
                          path: menu.hit.building.path,
                          date: dateAt(menu.hit.y),
                        });
                        setMenu(null);
                      }}
                    >
                      Set end…
                    </button>
                  </>
                )}
              </>
            ) : editable ? (
              <button
                className="context-menu-item"
                role="menuitem"
                onClick={() => {
                  setDialog({ kind: 'note', at: isGuest ? null : menu.at });
                  setMenu(null);
                }}
              >
                New note here…
              </button>
            ) : (
              <span className="context-menu-note">View only</span>
            )}
          </div>
        )}
      </div>

      {dialog?.kind === 'milestone' && (
        <MilestoneDialog
          index={index}
          initial={{ date: dialog.date, title: dialog.edit?.title }}
          focus={dialog.edit ? 'year' : 'month'}
          hint={dialog.hint}
          editing={Boolean(dialog.edit)}
          onClose={() => setDialog(null)}
          onInsert={(line, dateText) => {
            const path = dialog.path;
            const edit = dialog.edit;
            setDialog(null);
            if (edit) {
              void editNote(
                path,
                (text) => replaceMilestoneLine(text, edit.rawDate, edit.title, line),
                'Milestone updated',
                'That milestone was changed elsewhere, so nothing was edited'
              );
              return;
            }
            const erasByName = new Map(index.eras.map((e) => [e.name.toLowerCase(), e]));
            const r = resolveWhen(dateText, index.calendar, erasByName);
            const at = r.ok ? r.from : 0;
            void editNote(
              path,
              (text) => {
                const { pos, needsGapBefore } = milestoneInsertPos(text, index, at);
                return insertMilestoneText(text, pos, line, needsGapBefore);
              },
              'Milestone added'
            );
          }}
        />
      )}
      {dialog?.kind === 'end' && (
        <SmallDialog
          title="When does it end?"
          fields={[{ key: 'end', label: 'End (date or era)', value: dialog.date }]}
          onClose={() => setDialog(null)}
          onSubmit={(v) => {
            const erasByName = new Map(index.eras.map((e) => [e.name.toLowerCase(), e]));
            const r = resolveWhen(v.end, index.calendar, erasByName);
            if (!r.ok) return onToast(r.error);
            const path = dialog.path;
            setDialog(null);
            void editNote(
              path,
              (text) => setFrontmatterField(text, 'end', v.end.trim()),
              'End set'
            );
          }}
        />
      )}
      {dialog?.kind === 'note' && (
        <SmallDialog
          title="New note in the city"
          fields={[
            { key: 'name', label: 'Name', value: '' },
            { key: 'start', label: 'Start (date or era)', value: index.eras[0]?.name ?? '0' },
            { key: 'end', label: 'End (optional)', value: '' },
          ]}
          onClose={() => setDialog(null)}
          onSubmit={(v) => {
            const at = dialog.at;
            setDialog(null);
            void createNoteAt(v.name, v.start.trim(), v.end.trim(), at);
          }}
        />
      )}
      {dialog?.kind === 'shapes' && (
        <ShapesDialog
          groups={(graphSettings.groups ?? []).filter((g) => g.enabled)}
          shapes={shapes}
          onClose={() => setDialog(null)}
          onSave={async (next) => {
            setDialog(null);
            const cfg = snapshot.config;
            const chronologyNext: VaultChronologySettings = {
              ...(cfg.chronology ?? { calendar: index.calendar }),
              strataShapes: next,
            };
            const updated: VaultConfig = { ...cfg, chronology: chronologyNext };
            try {
              await window.osmium.saveVaultConfig(updated);
              onSnapshot?.({ ...snapshot, config: updated });
            } catch (err) {
              onToast(err instanceof Error ? err.message : String(err));
            }
          }}
        />
      )}
    </div>
  );
};

const SmallDialog: React.FC<{
  title: string;
  fields: Array<{ key: string; label: string; value: string }>;
  onSubmit: (values: Record<string, string>) => void;
  onClose: () => void;
}> = ({ title, fields, onSubmit, onClose }) => {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((f) => [f.key, f.value]))
  );
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form
        className="modal-card strata-dialog"
        role="dialog"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(values);
        }}
      >
        <div className="strata-dialog-head">
          <h3>{title}</h3>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        {fields.map((f, i) => (
          <label key={f.key} className="strata-field">
            {f.label}
            <input
              className="low-input"
              autoFocus={i === 0}
              value={values[f.key]}
              onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
            />
          </label>
        ))}
        <div className="strata-dialog-actions">
          <button type="button" className="low-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="low-btn primary">
            OK
          </button>
        </div>
      </form>
    </div>
  );
};

const ShapesDialog: React.FC<{
  groups: Array<{ id: string; query: string; color: string }>;
  shapes: Record<string, StrataShape>;
  onSave: (next: Record<string, StrataShape>) => void;
  onClose: () => void;
}> = ({ groups, shapes, onSave, onClose }) => {
  const [next, setNext] = useState<Record<string, StrataShape>>({ ...shapes });
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal-card strata-dialog"
        role="dialog"
        aria-label="Building shapes"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="strata-dialog-head">
          <h3>Building shapes</h3>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        {groups.length === 0 ? (
          <p className="timeline-hint">
            Add colour groups in the Graph settings first; each group can then have its own shape.
          </p>
        ) : (
          groups.map((g) => (
            <label key={g.id} className="strata-field strata-shape-row">
              <span className="strata-swatch" style={{ background: g.color }} />
              <span className="strata-group-query">{g.query}</span>
              <select
                className="low-input"
                value={next[g.id] ?? 'square'}
                onChange={(e) => setNext({ ...next, [g.id]: e.target.value as StrataShape })}
              >
                {STRATA_SHAPES.map((s) => (
                  <option key={s} value={s}>
                    {s[0].toUpperCase() + s.slice(1)}
                  </option>
                ))}
              </select>
            </label>
          ))
        )}
        <p className="timeline-hint">
          Other notes are squares. Colours come from the graph groups.
        </p>
        <div className="strata-dialog-actions">
          <button type="button" className="low-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="low-btn primary" onClick={() => onSave(next)}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
};
