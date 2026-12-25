import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force';
import {
  centerStrengthFor,
  chargeStrengthFor,
  edgePanVelocity,
  linkDistanceFor,
  linkStrengthFor,
  linkWorldWidth,
  nodeRadiusFor,
  pickNearestNode,
} from '../../../shared/graph/layoutForces';
import {
  folderColor,
  graphDataKey,
  resolveGraphSettings,
  type ResolvedGraphSettings,
} from '../../../shared/graph/graphSettings';
import { GraphControls } from './GraphControls';
import { Maximize2, Play, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { GRAPH_MUTED_SWATCHES } from '../../../shared/constants';
import { shownColor } from '../../../shared/colorVision';
import type {
  GraphEdge,
  GraphNode,
  GraphSettings,
  ParsedNote,
  ThemeColors,
  VaultEntry,
} from '../../../shared/types';

interface SimNode extends SimulationNodeDatum, GraphNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
  appearStartMs: number;
}

interface SimLink extends SimulationLinkDatum<SimNode> {
  id: string;
  kind: GraphEdge['kind'];
  isResolved: boolean;
  /** 0–1 offset so link pulses don't all move in step. */
  phase: number;
}

interface GraphViewProps {
  settings: GraphSettings;
  activeNotePath: string | null;
  entries: VaultEntry[];
  allTags: Array<{ tag: string; count: number }>;
  notes: Record<string, ParsedNote>;
  themeColors: ThemeColors;
  hoverPreviewEnabled?: boolean;
  isLocal?: boolean;
  compact?: boolean;
  refreshToken: number;
  onUpdateSettings: (next: GraphSettings) => void;
  onSelectNode: (node: GraphNode) => void;
  onOpenFullGraph?: () => void;
}

function hashPhase(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(h % 628) / 100;
}

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

/** Node colour for the current "colour by" mode (E-ink: ink only). */
function nodeColorFor(
  node: GraphNode,
  s: ResolvedGraphSettings,
  tc: ThemeColors,
  eink: boolean
): string {
  if (eink) return node.kind === 'unresolved' ? tc.textSecondary : tc.textPrimary;
  if (node.kind === 'unresolved') return s.unresolvedColor;
  if (node.kind === 'tag') return shownColor(node.color || s.tagColor);
  if (node.kind === 'attachment') return shownColor(node.color || s.attachmentColor);
  if (s.colorBy === 'none') return shownColor(s.nodeColor);
  if (s.colorBy === 'folder') return shownColor(folderColor(node.path, GRAPH_MUTED_SWATCHES) ?? s.nodeColor);
  return shownColor(node.color || s.nodeColor);
}

/** Which cluster a node belongs to for "pull groups together" (null = not clustered). */
function clusterKey(node: GraphNode, s: ResolvedGraphSettings): string | null {
  if (node.kind !== 'note') return null;
  if (s.colorBy === 'folder')
    return node.path && node.path.includes('/') ? node.path.split('/')[0] : null;
  return node.color && node.color.toLowerCase() !== s.nodeColor.toLowerCase()
    ? node.color.toLowerCase()
    : null;
}

/** The app-wide appearance ('flat' | 'glass' | 'eink'), set on <html data-appearance>. */
function isEinkAppearance(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.appearance === 'eink';
}

export const GraphView: React.FC<GraphViewProps> = ({
  settings,
  activeNotePath,
  entries,
  allTags,
  notes,
  themeColors,
  hoverPreviewEnabled = true,
  isLocal = false,
  compact = false,
  refreshToken,
  onUpdateSettings,
  onSelectNode,
  onOpenFullGraph,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(!compact);
  const [graphData, setGraphData] = useState<{
    nodes: GraphNode[];
    edges: GraphEdge[];
  }>({
    nodes: [],
    edges: [],
  });
  const [hoveredInfo, setHoveredInfo] = useState<GraphNode | null>(null);
  const [hoveredPos, setHoveredPos] = useState<{ x: number; y: number } | null>(null);
  const [replayCount, setReplayCount] = useState(0);

  const simRef = useRef<Simulation<SimNode, SimLink> | null>(null);
  const simNodesRef = useRef<SimNode[]>([]);
  const simLinksRef = useRef<SimLink[]>([]);
  const cameraRef = useRef({ x: 0, y: 0, zoom: 1 });
  const hoveredIdRef = useRef<string | null>(null);
  const neighborSetRef = useRef<Set<string>>(new Set());
  const animStartRef = useRef<number>(performance.now());
  const animTotalMsRef = useRef<number>(1800);
  const buoyantUntilRef = useRef<number>(performance.now() + 3400);
  /** True while the user is dragging a node: physics must keep running so it follows instantly. */
  const draggingRef = useRef(false);
  const isFirstBuildRef = useRef(true);

  const [nodeMenu, setNodeMenu] = useState<{
    node: SimNode;
    x: number;
    y: number;
  } | null>(null);

  const rs = useMemo(() => resolveGraphSettings(settings), [settings]);
  const dataKey = graphDataKey(settings);
  const pinnedKey = JSON.stringify(rs.pinned);
  const settingsRef = useRef(rs);
  settingsRef.current = rs;
  const settingsRawRef = useRef(settings);
  settingsRawRef.current = settings;
  const onUpdateSettingsRef = useRef(onUpdateSettings);
  onUpdateSettingsRef.current = onUpdateSettings;
  /** Pin (or move pins of) nodes: id -> position, or null to unpin. */
  const onPinNodesRef = useRef((changes: Record<string, [number, number] | null>) => {
    const cur = settingsRawRef.current;
    const pinned = { ...(cur.pinned ?? {}) };
    for (const [id, pos] of Object.entries(changes)) {
      if (pos) pinned[id] = [Math.round(pos[0] * 10) / 10, Math.round(pos[1] * 10) / 10];
      else delete pinned[id];
    }
    onUpdateSettingsRef.current({ ...cur, pinned });
  });
  const themeRef = useRef(themeColors);
  themeRef.current = themeColors;
  const activePathRef = useRef(activeNotePath);
  activePathRef.current = activeNotePath;
  const onSelectNodeRef = useRef(onSelectNode);
  onSelectNodeRef.current = onSelectNode;

  // Fetch filtered graph data from main indexer
  useEffect(() => {
    let cancelled = false;
    const center = isLocal ? activeNotePath : null;
    if (isLocal && !center) {
      setGraphData({ nodes: [], edges: [] });
      return;
    }

    window.osmium
      .getGraphData(settingsRawRef.current, center)
      .then((res) => {
        if (!cancelled) setGraphData(res);
      })
      .catch(() => {
        if (!cancelled) setGraphData({ nodes: [], edges: [] });
      });

    return () => {
      cancelled = true;
    };
    // Only filters/groups change which nodes exist; look & physics settings don't need a refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataKey, activeNotePath, isLocal, refreshToken]);

  // Build or update the force simulation (creation animation + buoyant physics)
  useEffect(() => {
    const s0 = settingsRef.current;
    const speed = s0.animationSpeed;
    const isReplay = (isFirstBuildRef.current || replayCount > 0) && speed > 0;
    const prevPositions = new Map<string, { x: number; y: number; vx: number; vy: number }>();
    for (const n of simNodesRef.current) {
      prevPositions.set(n.id, { x: n.x, y: n.y, vx: n.vx, vy: n.vy });
    }
    if (isReplay) prevPositions.clear();

    // Sort chronologically by creation time so notes and their links appear in creation order
    const orderedInputNodes = [...graphData.nodes].sort(
      (a, b) =>
        (a.createdAt || 0) - (b.createdAt || 0) ||
        a.label.localeCompare(b.label) ||
        a.id.localeCompare(b.id)
    );
    const totalTimelineMs = isReplay
      ? Math.min(4200, Math.max(1400, orderedInputNodes.length * 140)) / Math.max(0.25, speed)
      : 0;
    animTotalMsRef.current = totalTimelineMs;

    const pinned = s0.pinned;
    const simNodes: SimNode[] = orderedInputNodes.map((node, i) => {
      const prev = prevPositions.get(node.id);
      const pin = pinned[node.id];
      const angle = i * 2.3999632; // Golden angle spiral from center
      const spawnRadius = isReplay ? 6 + Math.sqrt(i + 1) * 8 : 60 + (i % 5) * 28;
      const appearStartMs =
        !isReplay || orderedInputNodes.length <= 1
          ? 0
          : (i / (orderedInputNodes.length - 1)) * Math.max(400, totalTimelineMs - 320);
      const x = pin ? pin[0] : (prev?.x ?? Math.cos(angle) * spawnRadius);
      const y = pin ? pin[1] : (prev?.y ?? Math.sin(angle) * spawnRadius);
      return {
        ...node,
        x,
        y,
        fx: pin ? pin[0] : undefined,
        fy: pin ? pin[1] : undefined,
        vx: prev?.vx ?? Math.cos(angle) * (isReplay ? 1.4 : 0),
        vy: prev?.vy ?? Math.sin(angle) * (isReplay ? 1.4 : 0),
        phase: hashPhase(node.id),
        appearStartMs,
      };
    });

    if (isReplay) {
      animStartRef.current = performance.now();
      isFirstBuildRef.current = false;
      buoyantUntilRef.current = performance.now() + totalTimelineMs + 1600;
    } else {
      if (isFirstBuildRef.current) {
        animStartRef.current = performance.now() - 10_000; // no creation animation
        isFirstBuildRef.current = false;
      }
      buoyantUntilRef.current = performance.now() + 2000;
    }

    const nodeById = new Map(simNodes.map((n) => [n.id, n]));
    const simLinks: SimLink[] = [];
    for (const e of graphData.edges) {
      const src = nodeById.get(e.source);
      const tgt = nodeById.get(e.target);
      if (src && tgt) {
        simLinks.push({
          id: e.id,
          source: src,
          target: tgt,
          kind: e.kind,
          isResolved: e.isResolved,
          phase: hashPhase(e.id) / 6.28,
        });
      }
    }

    simNodesRef.current = simNodes;
    simLinksRef.current = simLinks;
    simRef.current?.stop();

    // Subtle harmonic buoyancy force that settles cleanly to a complete stop 2s after drag/creation
    const buoyancyForce = () => {
      let nodes: SimNode[] = [];
      const force = (alpha: number) => {
        const now = performance.now();
        const remainingMs = buoyantUntilRef.current - now;
        if (draggingRef.current) return; // keep the simulation alive while a node is held
        if (remainingMs <= 0) {
          if (simRef.current && simRef.current.alphaTarget() > 0) {
            simRef.current.alphaTarget(0);
          }
          for (const n of nodes) {
            if (n.fx != null || n.fy != null) continue;
            n.vx *= 0.72;
            n.vy *= 0.72;
          }
          if (remainingMs < -250 && simRef.current) {
            for (const n of nodes) {
              n.vx = 0;
              n.vy = 0;
            }
            simRef.current.stop();
          }
          return;
        }
        const animSpeed = settingsRef.current.animationSpeed;
        if (isEinkAppearance() || animSpeed <= 0) return; // no idle drifting
        const t = now * 0.001 * Math.max(0.3, animSpeed);
        const fade = Math.min(1, remainingMs / 650);
        const amp = 0.042 * animSpeed * fade * Math.max(0.4, Math.min(1.5, alpha * 18));
        for (const n of nodes) {
          if (n.fx != null || n.fy != null) continue;
          n.vx += Math.sin(t * 0.9 + n.phase) * amp;
          n.vy += Math.cos(t * 0.74 + n.phase * 1.37) * amp;
        }
      };
      force.initialize = (initNodes: SimNode[]) => {
        nodes = initNodes;
      };
      return force;
    };

    // Pull nodes that share a colour group (or folder) toward that group's centre.
    const clusterForce = () => {
      let nodes: SimNode[] = [];
      const force = (alpha: number) => {
        const st = settingsRef.current;
        const k = st.groupClustering;
        if (k <= 0) return;
        const centres = new Map<string, { x: number; y: number; n: number }>();
        for (const n of nodes) {
          const key = clusterKey(n, st);
          if (!key) continue;
          const c = centres.get(key) ?? { x: 0, y: 0, n: 0 };
          c.x += n.x;
          c.y += n.y;
          c.n += 1;
          centres.set(key, c);
        }
        const strength = k * 0.12 * alpha;
        for (const n of nodes) {
          if (n.fx != null) continue;
          const key = clusterKey(n, st);
          const c = key ? centres.get(key) : undefined;
          if (!c || c.n < 2) continue;
          n.vx += (c.x / c.n - n.x) * strength;
          n.vy += (c.y / c.n - n.y) * strength;
        }
      };
      force.initialize = (initNodes: SimNode[]) => {
        nodes = initNodes;
      };
      return force;
    };

    const radius = (d: SimNode) =>
      nodeRadiusFor(settingsRef.current.nodeSize, d, settingsRef.current.sizeByLinks);
    const sim = forceSimulation<SimNode>(simNodes)
      .velocityDecay(s0.friction)
      .alphaMin(0.001)
      .alphaDecay(0.022)
      .alphaTarget(0.022)
      .alpha(isReplay ? 1.0 : 0.45)
      .force(
        'link',
        forceLink<SimNode, SimLink>(simLinks)
          .id((d) => d.id)
          .distance((l) =>
            linkDistanceFor(
              settingsRef.current.linkDistance,
              l.source as SimNode,
              l.target as SimNode
            )
          )
          .strength((l) => linkStrengthFor(l.source as SimNode, l.target as SimNode))
      )
      .force(
        'charge',
        forceManyBody<SimNode>()
          .strength((d) => chargeStrengthFor(settingsRef.current.repelStrength, d, simNodes.length))
          .theta(0.85)
      )
      .force('center', forceCenter(0, 0).strength(0.045))
      .force(
        'x',
        forceX<SimNode>(0).strength(centerStrengthFor(s0.centerStrength, simNodes.length))
      )
      .force(
        'y',
        forceY<SimNode>(0).strength(centerStrengthFor(s0.centerStrength, simNodes.length))
      )
      .force(
        'collide',
        forceCollide<SimNode>()
          .radius((d) => radius(d) + 6)
          .strength(0.85)
          .iterations(2)
      )
      .force('cluster', clusterForce())
      .force('buoyancy', buoyancyForce());

    if (s0.frozen) sim.stop();
    simRef.current = sim;

    return () => {
      sim.stop();
    };
  }, [graphData, replayCount]);

  // Live-update physics parameters without resetting node positions
  useEffect(() => {
    const sim = simRef.current;
    if (!sim) return;
    const st = rs;

    const count = simNodesRef.current.length;
    const chargeForce = sim.force('charge') as
      ReturnType<typeof forceManyBody<SimNode>> | undefined;
    if (chargeForce) chargeForce.strength((d) => chargeStrengthFor(st.repelStrength, d, count));

    const linkForce = sim.force('link') as
      ReturnType<typeof forceLink<SimNode, SimLink>> | undefined;
    if (linkForce) {
      linkForce.distance((l) =>
        linkDistanceFor(st.linkDistance, l.source as SimNode, l.target as SimNode)
      );
    }

    const xForce = sim.force('x') as ReturnType<typeof forceX<SimNode>> | undefined;
    const yForce = sim.force('y') as ReturnType<typeof forceY<SimNode>> | undefined;
    if (xForce) xForce.strength(centerStrengthFor(st.centerStrength, count));
    if (yForce) yForce.strength(centerStrengthFor(st.centerStrength, count));

    const collideForce = sim.force('collide') as
      ReturnType<typeof forceCollide<SimNode>> | undefined;
    if (collideForce) collideForce.radius((d) => nodeRadiusFor(st.nodeSize, d, st.sizeByLinks) + 6);

    sim.velocityDecay(st.friction);

    // Pins can change from the controls ("unpin all") or from Claude.
    for (const n of simNodesRef.current) {
      const pin = st.pinned[n.id];
      if (pin) {
        n.fx = pin[0];
        n.fy = pin[1];
      } else if (!draggingRef.current) {
        n.fx = null;
        n.fy = null;
      }
    }

    if (st.frozen) {
      sim.stop();
      return;
    }
    buoyantUntilRef.current = performance.now() + 2000;
    sim.alpha(Math.max(sim.alpha(), 0.35)).alphaTarget(0.022).restart();
  }, [
    rs.repelStrength,
    rs.linkDistance,
    rs.centerStrength,
    rs.nodeSize,
    rs.sizeByLinks,
    rs.friction,
    rs.groupClustering,
    rs.colorBy,
    rs.frozen,
    pinnedKey,
  ]);

  // 60 FPS Canvas Render Loop + Pointer Interaction
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let width = container.clientWidth;
    let height = container.clientHeight;
    let dpr = window.devicePixelRatio || 1;

    const resize = () => {
      width = Math.max(100, container.clientWidth);
      height = Math.max(100, container.clientHeight);
      dpr = window.devicePixelRatio || 1;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const screenToWorld = (sx: number, sy: number) => {
      const cam = cameraRef.current;
      return {
        x: (sx - width / 2 - cam.x) / cam.zoom,
        y: (sy - height / 2 - cam.y) / cam.zoom,
      };
    };

    const findNodeAt = (wx: number, wy: number): SimNode | null => {
      const elapsedMs = performance.now() - animStartRef.current;
      const st = settingsRef.current;
      return pickNearestNode(
        simNodesRef.current,
        wx,
        wy,
        st.nodeSize,
        cameraRef.current.zoom,
        (n) => elapsedMs >= n.appearStartMs,
        6,
        st.sizeByLinks
      );
    };

    const updateHover = (node: SimNode | null, sx?: number, sy?: number) => {
      const nextId = node?.id ?? null;
      if (node && sx !== undefined && sy !== undefined) {
        setHoveredPos({ x: sx, y: sy });
      } else if (!node) {
        setHoveredPos(null);
      }
      if (hoveredIdRef.current === nextId) return;
      hoveredIdRef.current = nextId;
      const neighbors = new Set<string>();
      if (nextId) {
        neighbors.add(nextId);
        let frontier = new Set([nextId]);
        for (let depth = 0; depth < settingsRef.current.highlightDepth; depth++) {
          const next = new Set<string>();
          for (const l of simLinksRef.current) {
            const a = (l.source as SimNode).id;
            const b = (l.target as SimNode).id;
            if (frontier.has(a) && !neighbors.has(b)) next.add(b);
            if (frontier.has(b) && !neighbors.has(a)) next.add(a);
          }
          for (const id of next) neighbors.add(id);
          frontier = next;
        }
      }
      neighborSetRef.current = neighbors;
      setHoveredInfo(node);
    };

    let dragMode: 'none' | 'pan' | 'node' = 'none';
    let draggedNode: SimNode | null = null;
    // Edge auto-pan while dragging a node (screen px per frame) + last pointer position.
    let autoPanX = 0;
    let autoPanY = 0;
    let dragScreenX = 0;
    let dragScreenY = 0;

    /** Pin the dragged node under the pointer immediately (no waiting for the next tick). */
    const placeDraggedNode = () => {
      if (!draggedNode) return;
      const world = screenToWorld(dragScreenX, dragScreenY);
      draggedNode.fx = world.x;
      draggedNode.fy = world.y;
      draggedNode.x = world.x;
      draggedNode.y = world.y;
      draggedNode.vx = 0;
      draggedNode.vy = 0;
    };

    /** Make sure physics is running so neighbours follow the dragged node smoothly. */
    const wakeSimulation = () => {
      const sim = simRef.current;
      if (!sim || settingsRef.current.frozen) return;
      sim.alphaTarget(0.3);
      if (sim.alpha() < 0.3) sim.alpha(0.3);
      sim.restart();
    };
    let startScreenX = 0;
    let startScreenY = 0;
    let lastScreenX = 0;
    let lastScreenY = 0;
    let lastVelX = 0;
    let lastVelY = 0;
    let movedDist = 0;

    // Minimap (bottom-right, screen space)
    const MINI_W = 168;
    const MINI_H = 112;
    const miniRect = () => ({
      x: width - MINI_W - 12,
      y: height - MINI_H - 12,
      w: MINI_W,
      h: MINI_H,
    });
    let miniBounds: {
      minX: number;
      minY: number;
      scale: number;
      offX: number;
      offY: number;
    } | null = null;
    const inMinimap = (sx: number, sy: number) => {
      if (!settingsRef.current.showMinimap || !miniBounds) return false;
      const r = miniRect();
      return sx >= r.x && sx <= r.x + r.w && sy >= r.y && sy <= r.y + r.h;
    };
    const centerOnMinimap = (sx: number, sy: number) => {
      if (!miniBounds) return;
      const r = miniRect();
      const wx = (sx - r.x - miniBounds.offX) / miniBounds.scale + miniBounds.minX;
      const wy = (sy - r.y - miniBounds.offY) / miniBounds.scale + miniBounds.minY;
      const cam = cameraRef.current;
      cam.x = -wx * cam.zoom;
      cam.y = -wy * cam.zoom;
    };
    let draggingMinimap = false;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 2) return; // right-click is handled by the context menu
      setNodeMenu(null);
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (inMinimap(sx, sy)) {
        draggingMinimap = true;
        canvas.setPointerCapture(e.pointerId);
        centerOnMinimap(sx, sy);
        return;
      }

      const world = screenToWorld(sx, sy);
      const hit = findNodeAt(world.x, world.y);

      startScreenX = sx;
      startScreenY = sy;
      lastScreenX = sx;
      lastScreenY = sy;
      lastVelX = 0;
      lastVelY = 0;
      movedDist = 0;

      canvas.setPointerCapture(e.pointerId);

      if (hit) {
        dragMode = 'node';
        draggedNode = hit;
        draggingRef.current = true;
        dragScreenX = sx;
        dragScreenY = sy;
        placeDraggedNode();
        wakeSimulation();
      } else {
        dragMode = 'pan';
        draggedNode = null;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (draggingMinimap) {
        centerOnMinimap(sx, sy);
        return;
      }

      if (dragMode === 'node' && draggedNode) {
        const dx = sx - lastScreenX;
        const dy = sy - lastScreenY;
        movedDist += Math.hypot(dx, dy);
        lastScreenX = sx;
        lastScreenY = sy;
        lastVelX = (dx / cameraRef.current.zoom) * 0.35;
        lastVelY = (dy / cameraRef.current.zoom) * 0.35;
        dragScreenX = sx;
        dragScreenY = sy;
        autoPanX = edgePanVelocity(sx, width);
        autoPanY = edgePanVelocity(sy, height);
        placeDraggedNode();
        wakeSimulation();
        return;
      }

      if (dragMode === 'pan') {
        const dx = sx - lastScreenX;
        const dy = sy - lastScreenY;
        movedDist += Math.hypot(dx, dy);
        lastScreenX = sx;
        lastScreenY = sy;
        cameraRef.current.x += dx;
        cameraRef.current.y += dy;
        return;
      }

      if (inMinimap(sx, sy)) {
        canvas.style.cursor = 'crosshair';
        updateHover(null);
        return;
      }
      const world = screenToWorld(sx, sy);
      const hit = findNodeAt(world.x, world.y);
      canvas.style.cursor = hit ? 'pointer' : 'grab';
      updateHover(hit, sx, sy);
    };

    const endDrag = (e: PointerEvent | null) => {
      if (e && canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
      autoPanX = 0;
      autoPanY = 0;
      if (draggingMinimap) {
        draggingMinimap = false;
        return;
      }

      if (dragMode === 'node' && draggedNode) {
        draggingRef.current = false;
        const st = settingsRef.current;
        const node = draggedNode;
        const wasPinned = Boolean(st.pinned[node.id]);
        const moved = movedDist >= 5;
        if (wasPinned && moved) {
          // Pinned nodes stay pinned where they are dropped.
          onPinNodesRef.current({ [node.id]: [node.x, node.y] });
        } else if (st.frozen) {
          node.fx = node.x;
          node.fy = node.y;
        } else if (!wasPinned) {
          node.fx = null;
          node.fy = null;
          // Impart a little momentum on release, then settle.
          const still = isEinkAppearance() || st.animationSpeed <= 0;
          node.vx = still ? 0 : Math.max(-14, Math.min(14, lastVelX));
          node.vy = still ? 0 : Math.max(-14, Math.min(14, lastVelY));
          buoyantUntilRef.current = performance.now() + 2000;
          simRef.current?.alpha(0.38).alphaTarget(0.022).restart();
        }

        if (e) {
          const totalMoved = Math.hypot(
            e.clientX - canvas.getBoundingClientRect().left - startScreenX,
            e.clientY - canvas.getBoundingClientRect().top - startScreenY
          );
          if (movedDist < 5 && totalMoved < 5) {
            onSelectNodeRef.current(node);
          }
        }
      }

      dragMode = 'none';
      draggedNode = null;
    };

    const onPointerUp = (e: PointerEvent) => endDrag(e);
    // If the OS/browser steals the pointer (e.g. window loses focus mid-drag), release cleanly
    // instead of leaving the node pinned and the graph frozen.
    const onPointerCancel = (e: PointerEvent) => endDrag(e);
    const onLostCapture = () => {
      if (dragMode !== 'none' || draggingMinimap) endDrag(null);
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const world = screenToWorld(sx, sy);
      const hit = findNodeAt(world.x, world.y);
      setNodeMenu(hit ? { node: hit, x: sx, y: sy } : null);
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      const cam = cameraRef.current;
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      const nextZoom = Math.min(4.5, Math.max(0.15, cam.zoom * factor));
      const worldX = (sx - width / 2 - cam.x) / cam.zoom;
      const worldY = (sy - height / 2 - cam.y) / cam.zoom;

      cam.zoom = nextZoom;
      cam.x = sx - width / 2 - worldX * nextZoom;
      cam.y = sy - height / 2 - worldY * nextZoom;
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    canvas.addEventListener('lostpointercapture', onLostCapture);
    canvas.addEventListener('contextmenu', onContextMenu);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    /** Trace a node outline of the chosen shape (or the kind's fixed shape for tags/attachments). */
    const traceShape = (shape: string, x: number, y: number, r: number) => {
      ctx.beginPath();
      if (shape === 'diamond') {
        ctx.moveTo(x, y - r * 1.15);
        ctx.lineTo(x + r * 1.15, y);
        ctx.lineTo(x, y + r * 1.15);
        ctx.lineTo(x - r * 1.15, y);
        ctx.closePath();
      } else if (shape === 'square') {
        const h = r * 0.9;
        if (typeof ctx.roundRect === 'function')
          ctx.roundRect(x - h, y - h, h * 2, h * 2, r * 0.18);
        else ctx.rect(x - h, y - h, h * 2, h * 2);
      } else if (shape === 'hexagon') {
        for (let i = 0; i < 6; i++) {
          const a = (Math.PI / 3) * i + Math.PI / 6;
          const px = x + Math.cos(a) * r * 1.05;
          const py = y + Math.sin(a) * r * 1.05;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      } else {
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
    };

    /** Control point for a curved link: bows to the left of source→target, so A→B and B→A separate. */
    const curveControl = (ax: number, ay: number, bx: number, by: number) => {
      const mx = (ax + bx) / 2;
      const my = (ay + by) / 2;
      const dx = bx - ax;
      const dy = by - ay;
      return { cx: mx - dy * 0.18, cy: my + dx * 0.18 };
    };

    const render = () => {
      const s = settingsRef.current;
      const tc = themeRef.current;
      const cam = cameraRef.current;
      const hoveredId = hoveredIdRef.current;
      const neighbors = neighborSetRef.current;
      const activeId = activePathRef.current;
      const now = performance.now();

      const elapsedMs = now - animStartRef.current;
      const eink = isEinkAppearance();
      const nodeCount = simNodesRef.current.length;
      const effects = !eink && nodeCount <= 1500;
      const dimAlpha = Math.max(0.04, 1 - s.hoverFocus);
      const style = s.nodeStyle === 'auto' ? (eink ? 'outline' : 'filled') : s.nodeStyle;
      const curved = s.linkStyle === 'curved';

      // Edge auto-pan: keep scrolling the view while a dragged node is held near the border.
      if (dragMode === 'node' && draggedNode && (autoPanX !== 0 || autoPanY !== 0)) {
        cam.x += autoPanX;
        cam.y += autoPanY;
        placeDraggedNode();
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = (isLocal ? tc.bgPrimary : tc.bgEditor);
      ctx.fillRect(0, 0, width, height);

      ctx.translate(width / 2 + cam.x, height / 2 + cam.y);
      ctx.scale(cam.zoom, cam.zoom);

      const edgeColor = eink ? tc.textSecondary : s.edgeColor;
      const hiColor = eink ? tc.textPrimary : tc.accentTeal;

      // 1. Edges, appearing once both endpoint notes have been created
      for (const link of simLinksRef.current) {
        const src = link.source as SimNode;
        const tgt = link.target as SimNode;
        const edgeAppearMs = Math.max(src.appearStartMs, tgt.appearStartMs);
        if (elapsedMs < edgeAppearMs) continue;

        const edgeT = easeOutCubic((elapsedMs - edgeAppearMs) / 260);
        const endX = src.x + (tgt.x - src.x) * edgeT;
        const endY = src.y + (tgt.y - src.y) * edgeT;

        const isHighlighted =
          hoveredId !== null &&
          neighbors.has(src.id) &&
          neighbors.has(tgt.id) &&
          (src.id === hoveredId || tgt.id === hoveredId || s.highlightDepth > 1);
        const isDimmed = hoveredId !== null && !isHighlighted;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(src.x, src.y);
        const ctl = curved ? curveControl(src.x, src.y, endX, endY) : null;
        if (ctl) ctx.quadraticCurveTo(ctl.cx, ctl.cy, endX, endY);
        else ctx.lineTo(endX, endY);

        if (!link.isResolved) {
          ctx.setLineDash([4 / cam.zoom, 4 / cam.zoom]);
        }

        ctx.strokeStyle = isHighlighted ? hiColor : edgeColor;
        const kindAlpha = link.isResolved ? 1 : 0.75;
        const alpha = isDimmed
          ? Math.min(dimAlpha, s.linkOpacity)
          : isHighlighted
            ? 1
            : s.linkOpacity * kindAlpha;
        ctx.globalAlpha = alpha * edgeT;
        // Never thinner than ~1 screen pixel, so links stay readable at minimum thickness.
        ctx.lineWidth = linkWorldWidth(
          isHighlighted ? s.linkThickness * 1.6 + 0.4 : s.linkThickness,
          cam.zoom,
          eink ? 1.4 : 1.15
        );
        ctx.stroke();
        ctx.setLineDash([]);

        const tgtR =
          nodeRadiusFor(s.nodeSize, tgt, s.sizeByLinks) +
          2 +
          (style === 'filled' ? 0 : s.nodeBorderWidth / cam.zoom);
        if (s.showArrows && edgeT > 0.75 && (!isDimmed || isHighlighted)) {
          // Direction at the target: along the line, or along the curve's last tangent.
          const angle = ctl
            ? Math.atan2(tgt.y - ctl.cy, tgt.x - ctl.cx)
            : Math.atan2(tgt.y - src.y, tgt.x - src.x);
          const ax = tgt.x - Math.cos(angle) * tgtR;
          const ay = tgt.y - Math.sin(angle) * tgtR;
          const headLen = ((5 + s.linkThickness) * s.arrowSize) / Math.sqrt(cam.zoom);
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(
            ax - headLen * Math.cos(angle - Math.PI / 7),
            ay - headLen * Math.sin(angle - Math.PI / 7)
          );
          ctx.lineTo(
            ax - headLen * Math.cos(angle + Math.PI / 7),
            ay - headLen * Math.sin(angle + Math.PI / 7)
          );
          ctx.closePath();
          ctx.globalAlpha = Math.max(alpha, 0.5) * edgeT;
          ctx.fillStyle = isHighlighted ? hiColor : edgeColor;
          ctx.fill();
        }

        // Link pulse: a small dot travelling from source to target.
        if (s.linkPulse && effects && edgeT >= 1 && !isDimmed && link.isResolved) {
          const t = (now * 0.00028 * s.pulseSpeed + link.phase) % 1;
          let px: number;
          let py: number;
          if (ctl) {
            const u = 1 - t;
            px = u * u * src.x + 2 * u * t * ctl.cx + t * t * tgt.x;
            py = u * u * src.y + 2 * u * t * ctl.cy + t * t * tgt.y;
          } else {
            px = src.x + (tgt.x - src.x) * t;
            py = src.y + (tgt.y - src.y) * t;
          }
          ctx.beginPath();
          ctx.arc(
            px,
            py,
            Math.max(1.4, s.linkThickness * 1.3) / Math.sqrt(cam.zoom),
            0,
            Math.PI * 2
          );
          ctx.globalAlpha = Math.min(1, s.linkOpacity + 0.3) * Math.sin(Math.PI * t);
          ctx.fillStyle = isHighlighted ? hiColor : tc.accentTeal;
          ctx.fill();
        }
        ctx.restore();
      }

      // 2. Nodes, in creation order
      const labelFamily = eink
        ? "'Share Tech Mono', 'IBM Plex Mono', monospace"
        : 'Inter, Segoe UI, sans-serif';
      const borderW = s.nodeBorderWidth / cam.zoom;
      for (const node of simNodesRef.current) {
        if (elapsedMs < node.appearStartMs) continue;
        const nodeT =
          s.animationSpeed <= 0
            ? 1
            : easeOutCubic(
                (elapsedMs - node.appearStartMs) / (280 / Math.max(0.25, s.animationSpeed))
              );

        const baseR = nodeRadiusFor(s.nodeSize, node, s.sizeByLinks);
        const r = baseR * (0.25 + 0.75 * nodeT);
        const isHovered = hoveredId === node.id;
        const isNeighbor = neighbors.has(node.id);
        const isDimmed = hoveredId !== null && !isNeighbor;
        const isActive = activeId === node.id;
        const isPinned = Boolean(s.pinned[node.id]);
        const color = nodeColorFor(node, s, tc, eink);
        const shape =
          node.kind === 'tag' ? 'diamond' : node.kind === 'attachment' ? 'square' : s.nodeShape;
        const baseAlpha =
          (isDimmed
            ? dimAlpha
            : node.kind === 'unresolved'
              ? Math.min(0.75, s.nodeOpacity)
              : s.nodeOpacity) * nodeT;

        ctx.save();

        // Subtle birth ripple ring as each note spawns
        if (nodeT < 0.98 && effects) {
          traceShape(shape, node.x, node.y, r + (1 - nodeT) * 14);
          ctx.strokeStyle = tc.accentTeal;
          ctx.globalAlpha = (1 - nodeT) * 0.65;
          ctx.lineWidth = 1.5 / cam.zoom;
          ctx.stroke();
        }

        ctx.globalAlpha = baseAlpha;
        if (isActive || isHovered) {
          traceShape(
            shape,
            node.x,
            node.y,
            r + 4 / cam.zoom + (style === 'filled' ? 0 : borderW / 2)
          );
          ctx.strokeStyle = isHovered || eink ? tc.textPrimary : tc.accentTeal;
          ctx.lineWidth = (eink ? 2 : 1.6) / cam.zoom;
          ctx.stroke();
        }

        if (s.glow > 0 && effects && !isDimmed) {
          ctx.shadowColor = color;
          ctx.shadowBlur = 4 + s.glow * 22;
        }

        traceShape(shape, node.x, node.y, r);
        if (node.kind === 'unresolved') {
          ctx.fillStyle = (isLocal ? tc.bgPrimary : tc.bgEditor);
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.setLineDash([2.5 / cam.zoom, 2.5 / cam.zoom]);
          ctx.strokeStyle = eink ? tc.textPrimary : s.unresolvedColor;
          ctx.lineWidth = Math.max(1.2 / cam.zoom, borderW * 0.7);
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (style === 'outline') {
          // Paper-coloured centre with a thick ink border (the E-ink look).
          ctx.fillStyle = (isLocal ? tc.bgPrimary : tc.bgEditor);
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.strokeStyle = color;
          ctx.lineWidth = borderW;
          ctx.stroke();
        } else if (style === 'ring') {
          ctx.fillStyle = color;
          ctx.globalAlpha = baseAlpha * 0.28;
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.globalAlpha = baseAlpha;
          ctx.strokeStyle = color;
          ctx.lineWidth = borderW;
          ctx.stroke();
        } else {
          ctx.fillStyle = color;
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.strokeStyle = (isLocal ? tc.bgPrimary : tc.bgEditor);
          ctx.lineWidth = 1.1 / cam.zoom;
          ctx.stroke();
        }

        if (isPinned) {
          // Small pin dot at the top-right of pinned nodes.
          ctx.beginPath();
          ctx.arc(node.x + r * 0.8, node.y - r * 0.8, Math.max(1.8, r * 0.28), 0, Math.PI * 2);
          ctx.fillStyle = eink ? tc.textPrimary : tc.accentAmber;
          ctx.globalAlpha = baseAlpha;
          ctx.fill();
        }

        const zoomShows = cam.zoom >= s.textFadeThreshold;
        const showLabel =
          nodeT > 0.5 &&
          s.labelMode !== 'never' &&
          (isHovered ||
            isActive ||
            s.labelMode === 'always' ||
            (s.labelMode === 'zoom' && (isNeighbor || zoomShows)) ||
            (s.labelMode === 'hover' && isNeighbor && hoveredId !== null));
        if (showLabel && !isDimmed) {
          const fontSize = Math.max(s.labelSize * 0.82, s.labelSize / Math.pow(cam.zoom, 0.45));
          ctx.font = `${isHovered || isActive ? 600 : 400} ${fontSize}px ${labelFamily}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          const ly = node.y + r + (style === 'filled' ? 4 : 4 + s.nodeBorderWidth) / cam.zoom;
          const labelAlpha =
            isHovered || isNeighbor || s.labelMode === 'always'
              ? 0.96
              : Math.min(0.9, (cam.zoom - s.textFadeThreshold + 0.4) * 1.4);
          if (s.labelBackground) {
            const w = ctx.measureText(node.label).width;
            const pad = 3 / cam.zoom;
            ctx.globalAlpha = 0.82 * labelAlpha * nodeT;
            ctx.fillStyle = (isLocal ? tc.bgPrimary : tc.bgEditor);
            ctx.fillRect(node.x - w / 2 - pad, ly - pad * 0.6, w + pad * 2, fontSize + pad * 1.4);
          }
          ctx.fillStyle = node.kind === 'unresolved' ? tc.textSecondary : tc.textPrimary;
          ctx.globalAlpha = labelAlpha * nodeT;
          ctx.fillText(node.label, node.x, ly);
        }

        ctx.restore();
      }

      ctx.restore();

      // 3. Minimap (screen space)
      if (s.showMinimap && nodeCount > 0) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const n of simNodesRef.current) {
          if (n.x < minX) minX = n.x;
          if (n.y < minY) minY = n.y;
          if (n.x > maxX) maxX = n.x;
          if (n.y > maxY) maxY = n.y;
        }
        const pad = 40;
        minX -= pad;
        minY -= pad;
        maxX += pad;
        maxY += pad;
        const mr = miniRect();
        const scale = Math.min(mr.w / (maxX - minX), mr.h / (maxY - minY));
        const offX = (mr.w - (maxX - minX) * scale) / 2;
        const offY = (mr.h - (maxY - minY) * scale) / 2;
        miniBounds = { minX, minY, scale, offX, offY };
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.globalAlpha = 0.92;
        ctx.fillStyle = tc.bgElevated;
        ctx.fillRect(mr.x, mr.y, mr.w, mr.h);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = tc.borderStrong;
        ctx.lineWidth = 1;
        ctx.strokeRect(mr.x + 0.5, mr.y + 0.5, mr.w - 1, mr.h - 1);
        for (const n of simNodesRef.current) {
          ctx.fillStyle = nodeColorFor(n, s, tc, eink);
          ctx.fillRect(
            mr.x + offX + (n.x - minX) * scale - 1,
            mr.y + offY + (n.y - minY) * scale - 1,
            2.2,
            2.2
          );
        }
        // Current viewport
        const tl = screenToWorld(0, 0);
        const br = screenToWorld(width, height);
        const vx = mr.x + offX + (tl.x - minX) * scale;
        const vy = mr.y + offY + (tl.y - minY) * scale;
        ctx.beginPath();
        ctx.rect(mr.x, mr.y, mr.w, mr.h);
        ctx.clip();
        ctx.strokeStyle = eink ? tc.textPrimary : tc.accentTeal;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(vx, vy, (br.x - tl.x) * scale, (br.y - tl.y) * scale);
        ctx.restore();
      } else {
        miniBounds = null;
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animId);
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('lostpointercapture', onLostCapture);
      canvas.removeEventListener('contextmenu', onContextMenu);
      draggingRef.current = false;
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
    };
  }, []);

  const recenter = () => {
    cameraRef.current = { x: 0, y: 0, zoom: 1 };
    buoyantUntilRef.current = performance.now() + 2000;
    simRef.current?.alpha(0.6).alphaTarget(0.022).restart();
  };

  const replayAnimation = () => {
    cameraRef.current = { x: 0, y: 0, zoom: 1 };
    setReplayCount((c) => c + 1);
  };

  return (
    <div
      style={{
        position: 'relative',
        flex: 1,
        minHeight: 0,
        display: 'flex',
        background: isLocal ? 'var(--bg-primary)' : 'var(--bg-editor)',
        overflow: 'hidden',
      }}
    >
      {/* Canvas Stage */}
      <div ref={containerRef} style={{ position: 'relative', flex: 1, minWidth: 0, minHeight: 0 }}>
        <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%' }} />

        {graphData.nodes.length === 0 && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
              color: 'var(--text-muted)',
              fontSize: 13,
              padding: 20,
              textAlign: 'center',
            }}
          >
            {isLocal
              ? 'Open a note to view its local connection graph.'
              : 'No graph nodes match the current filters.'}
          </div>
        )}

        {/* Top-left Stats & Hover Pill */}
        <div
          style={{
            position: 'absolute',
            top: 10,
            left: 12,
            maxWidth: `calc(100% - ${compact ? 110 : 215}px)`,
            overflow: 'hidden',
            whiteSpace: 'nowrap',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            pointerEvents: 'none',
          }}
        >
          <span
            style={{
              background: 'color-mix(in srgb, var(--bg-elevated) 88%, transparent)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-sm)',
              padding: '3px 8px',
              fontSize: 12,
              color: 'var(--text-secondary)',
            }}
          >
            {isLocal ? 'Local Graph' : 'Global Graph'} · {graphData.nodes.length} nodes ·{' '}
            {graphData.edges.length} links
          </span>

          {hoveredInfo && (
            <span
              style={{
                background: 'color-mix(in srgb, var(--bg-elevated) 94%, transparent)',
                border: '1px solid var(--border-strong)',
                borderRadius: 'var(--radius-sm)',
                padding: '3px 8px',
                fontSize: 12,
                color: 'var(--text-primary)',
              }}
            >
              {hoveredInfo.label} ({hoveredInfo.degree} connections)
            </span>
          )}
        </div>

        {/* Top-right Controls */}
        <div
          style={{
            position: 'absolute',
            top: 10,
            right: 12,
            display: 'flex',
            gap: 6,
          }}
        >
          {isLocal && onOpenFullGraph && (
            <button
              className="low-btn"
              style={{ padding: '4px 8px', fontSize: 12 }}
              onClick={onOpenFullGraph}
              title="Open Global Graph"
            >
              <Maximize2 size={13} />
            </button>
          )}
          <button
            className="low-btn"
            style={{ padding: '4px 8px', fontSize: 12 }}
            onClick={replayAnimation}
            title="Replay Creation Animation"
          >
            <Play size={13} />
          </button>
          <button
            className="low-btn"
            style={{ padding: '4px 8px', fontSize: 12 }}
            onClick={recenter}
            title="Reheat & Center"
          >
            <RefreshCw size={13} />
          </button>
          <button
            className={`low-btn ${drawerOpen ? 'primary' : ''}`}
            style={{ padding: '4px 9px', fontSize: 12 }}
            onClick={() => setDrawerOpen((v) => !v)}
            title="Toggle Physics & Filter Controls"
          >
            <SlidersHorizontal size={13} />
            {!compact && <span>Controls</span>}
          </button>
        </div>

        {/* Optional Note Hover Preview Card */}
        {hoverPreviewEnabled &&
          hoveredInfo &&
          hoveredPos &&
          (() => {
            const containerW = containerRef.current?.clientWidth ?? 600;
            const containerH = containerRef.current?.clientHeight ?? 400;
            const cardW = compact ? 230 : 280;
            const left = Math.max(10, Math.min(containerW - cardW - 12, hoveredPos.x + 16));
            const top = Math.max(44, Math.min(containerH - 180, hoveredPos.y + 14));
            const hoveredNote =
              hoveredInfo.kind === 'note' && hoveredInfo.path ? notes[hoveredInfo.path] : undefined;
            const hoveredEntry = hoveredInfo.path
              ? entries.find((e) => e.path === hoveredInfo.path)
              : undefined;
            const isImage =
              hoveredEntry?.kind === 'attachment' && hoveredEntry.attachmentCategory === 'image';

            return (
              <div
                style={{
                  position: 'absolute',
                  left,
                  top,
                  width: cardW,
                  pointerEvents: 'none',
                  zIndex: 25,
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-strong)',
                  borderRadius: 'var(--radius-md)',
                  padding: '10px 12px',
                  boxShadow: 'var(--shadow-float)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div
                  style={{
                    fontWeight: 600,
                    fontSize: 13,
                    color: 'var(--text-primary)',
                  }}
                >
                  {hoveredNote?.title ?? hoveredInfo.label}
                </div>
                {hoveredInfo.path && (
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{hoveredInfo.path}</div>
                )}

                {hoveredNote && hoveredNote.tags.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {hoveredNote.tags.slice(0, 4).map((t) => (
                      <span key={t} className="tag-pill" style={{ fontSize: 11 }}>
                        #{t}
                      </span>
                    ))}
                  </div>
                )}

                {isImage && hoveredEntry && (
                  <img
                    src={window.osmium.getAssetUrl(hoveredEntry.path)}
                    alt={hoveredEntry.name}
                    style={{
                      maxWidth: '100%',
                      maxHeight: 120,
                      objectFit: 'contain',
                      borderRadius: 'var(--radius-sm)',
                    }}
                  />
                )}

                {hoveredNote && (
                  <div
                    style={{
                      fontSize: 12,
                      color: 'var(--text-secondary)',
                      lineHeight: 1.45,
                      display: '-webkit-box',
                      WebkitLineClamp: 4,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                  >
                    {hoveredNote.excerpt || 'Empty note'}
                  </div>
                )}

                {hoveredInfo.kind === 'unresolved' && (
                  <div style={{ fontSize: 12, color: 'var(--accent-amber)' }}>
                    Unresolved target — click to create this note.
                  </div>
                )}

                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {hoveredInfo.degree} connections · Click to open
                </div>
              </div>
            );
          })()}
      </div>

      {/* Node right-click menu */}
      {nodeMenu && (
        <div
          className="context-menu graph-node-menu"
          style={{
            position: 'absolute',
            left: Math.min(nodeMenu.x, (containerRef.current?.clientWidth ?? 400) - 200),
            top: nodeMenu.y,
          }}
          onMouseLeave={() => setNodeMenu(null)}
        >
          <div className="context-menu-title">{nodeMenu.node.label}</div>
          <button
            className="context-menu-item"
            onClick={() => {
              onSelectNode(nodeMenu.node);
              setNodeMenu(null);
            }}
          >
            Open
          </button>
          {rs.pinned[nodeMenu.node.id] ? (
            <button
              className="context-menu-item"
              onClick={() => {
                onPinNodesRef.current({ [nodeMenu.node.id]: null });
                setNodeMenu(null);
              }}
            >
              Unpin
            </button>
          ) : (
            <button
              className="context-menu-item"
              onClick={() => {
                onPinNodesRef.current({
                  [nodeMenu.node.id]: [nodeMenu.node.x, nodeMenu.node.y],
                });
                setNodeMenu(null);
              }}
            >
              Pin here
            </button>
          )}
          <button
            className="context-menu-item"
            onClick={() => {
              const n = nodeMenu.node;
              const cam = cameraRef.current;
              cam.x = -n.x * cam.zoom;
              cam.y = -n.y * cam.zoom;
              setNodeMenu(null);
            }}
          >
            Center view here
          </button>
        </div>
      )}

      {drawerOpen && (
        <GraphControls
          settings={settings}
          resolved={rs}
          isLocal={isLocal}
          compact={compact}
          entries={entries}
          allTags={allTags}
          notes={notes}
          onUpdateSettings={onUpdateSettings}
          onClose={() => setDrawerOpen(false)}
          onPinAll={() => {
            const changes: Record<string, [number, number]> = {};
            for (const n of simNodesRef.current) changes[n.id] = [n.x, n.y];
            onPinNodesRef.current(changes);
          }}
          onUnpinAll={() => onUpdateSettings({ ...settings, pinned: {} })}
        />
      )}
    </div>
  );
};
