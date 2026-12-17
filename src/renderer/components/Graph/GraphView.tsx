import React, { useEffect, useRef, useState } from 'react';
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
  Maximize2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { DEFAULT_GRAPH_SETTINGS, GRAPH_MUTED_SWATCHES } from '../../../shared/constants';
import type {
  GraphEdge,
  GraphGroupRule,
  GraphNode,
  GraphSettings,
  ParsedNote,
  ThemeColors,
  VaultEntry,
} from '../../../shared/types';
import { FilterSuggestInput } from '../Common/FilterSuggestInput';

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
  const [graphData, setGraphData] = useState<{ nodes: GraphNode[]; edges: GraphEdge[] }>({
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

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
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
      .getGraphData(settings, center)
      .then((res) => {
        if (!cancelled) setGraphData(res);
      })
      .catch(() => {
        if (!cancelled) setGraphData({ nodes: [], edges: [] });
      });

    return () => {
      cancelled = true;
    };
  }, [settings, activeNotePath, isLocal, refreshToken]);

  // Build or update D3 force simulation with Obsidian creation animation & buoyant physics
  useEffect(() => {
    const isReplay = isFirstBuildRef.current || replayCount > 0;
    const prevPositions = new Map<string, { x: number; y: number; vx: number; vy: number }>();
    if (!isReplay) {
      for (const n of simNodesRef.current) {
        prevPositions.set(n.id, { x: n.x, y: n.y, vx: n.vx, vy: n.vy });
      }
    }

    // Sort chronologically by creation time so notes and their links appear in creation order
    const orderedInputNodes = [...graphData.nodes].sort(
      (a, b) =>
        (a.createdAt || 0) - (b.createdAt || 0) ||
        a.label.localeCompare(b.label) ||
        a.id.localeCompare(b.id)
    );
    const totalTimelineMs = isReplay
      ? Math.min(4200, Math.max(1400, orderedInputNodes.length * 140))
      : 0;
    animTotalMsRef.current = totalTimelineMs;

    const simNodes: SimNode[] = orderedInputNodes.map((node, i) => {
      const prev = prevPositions.get(node.id);
      const angle = i * 2.3999632; // Golden angle spiral from center
      const spawnRadius = isReplay ? 6 + Math.sqrt(i + 1) * 8 : 60 + (i % 5) * 28;
      const appearStartMs =
        !isReplay || orderedInputNodes.length <= 1
          ? 0
          : (i / (orderedInputNodes.length - 1)) * Math.max(400, totalTimelineMs - 320);
      return {
        ...node,
        x: prev?.x ?? Math.cos(angle) * spawnRadius,
        y: prev?.y ?? Math.sin(angle) * spawnRadius,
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
      buoyantUntilRef.current = performance.now() + 2000;
    }

    const nodeById = new Map(simNodes.map((n) => [n.id, n]));
    const simLinks: SimLink[] = [];
    for (const e of graphData.edges) {
      const s = nodeById.get(e.source);
      const t = nodeById.get(e.target);
      if (s && t) {
        simLinks.push({
          id: e.id,
          source: s,
          target: t,
          kind: e.kind,
          isResolved: e.isResolved,
        });
      }
    }

    simNodesRef.current = simNodes;
    simLinksRef.current = simLinks;

    if (simRef.current) {
      simRef.current.stop();
    }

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
        if (isEinkAppearance()) return; // e-ink: no idle drifting
        const t = now * 0.001;
        const fade = Math.min(1, remainingMs / 650);
        const amp = 0.042 * fade * Math.max(0.4, Math.min(1.5, alpha * 18));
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

    const sim = forceSimulation<SimNode>(simNodes)
      .velocityDecay(0.28)
      .alphaMin(0.001)
      .alphaDecay(0.022)
      .alphaTarget(0.022)
      .alpha(isReplay ? 1.0 : 0.45)
      .force(
        'link',
        forceLink<SimNode, SimLink>(simLinks)
          .id((d) => d.id)
          .distance((l) => linkDistanceFor(settingsRef.current.linkDistance, l.source as SimNode, l.target as SimNode))
          .strength((l) => linkStrengthFor(l.source as SimNode, l.target as SimNode))
      )
      .force(
        'charge',
        forceManyBody<SimNode>()
          .strength((d) => chargeStrengthFor(settingsRef.current.repelStrength, d, simNodes.length))
          .theta(0.85)
      )
      .force('center', forceCenter(0, 0).strength(0.045))
      .force('x', forceX<SimNode>(0).strength(centerStrengthFor(settingsRef.current.centerStrength, simNodes.length)))
      .force('y', forceY<SimNode>(0).strength(centerStrengthFor(settingsRef.current.centerStrength, simNodes.length)))
      .force(
        'collide',
        forceCollide<SimNode>()
          .radius((d) => nodeRadiusFor(settingsRef.current.nodeSize, d) + 6)
          .strength(0.85)
          .iterations(2)
      )
      .force('buoyancy', buoyancyForce());

    simRef.current = sim;

    return () => {
      sim.stop();
    };
  }, [graphData, replayCount]);

  // Live-update physics parameters without resetting node positions
  useEffect(() => {
    const sim = simRef.current;
    if (!sim) return;

    const count = simNodesRef.current.length;
    const chargeForce = sim.force('charge') as ReturnType<typeof forceManyBody<SimNode>> | undefined;
    if (chargeForce) chargeForce.strength((d) => chargeStrengthFor(settings.repelStrength, d, count));

    const linkForce = sim.force('link') as ReturnType<typeof forceLink<SimNode, SimLink>> | undefined;
    if (linkForce) {
      linkForce.distance((l) => linkDistanceFor(settings.linkDistance, l.source as SimNode, l.target as SimNode));
    }

    const xForce = sim.force('x') as ReturnType<typeof forceX<SimNode>> | undefined;
    const yForce = sim.force('y') as ReturnType<typeof forceY<SimNode>> | undefined;
    if (xForce) xForce.strength(centerStrengthFor(settings.centerStrength, count));
    if (yForce) yForce.strength(centerStrengthFor(settings.centerStrength, count));

    const collideForce = sim.force('collide') as ReturnType<typeof forceCollide<SimNode>> | undefined;
    if (collideForce) {
      collideForce.radius((d) => nodeRadiusFor(settings.nodeSize, d) + 6);
    }

    buoyantUntilRef.current = performance.now() + 2000;
    sim.alpha(Math.max(sim.alpha(), 0.35)).alphaTarget(0.022).restart();
  }, [
    settings.repelStrength,
    settings.linkDistance,
    settings.centerStrength,
    settings.nodeSize,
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
      return pickNearestNode(
        simNodesRef.current,
        wx,
        wy,
        settingsRef.current.nodeSize,
        cameraRef.current.zoom,
        (n) => elapsedMs >= n.appearStartMs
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
        for (const l of simLinksRef.current) {
          const s = (l.source as SimNode).id;
          const t = (l.target as SimNode).id;
          if (s === nextId) neighbors.add(t);
          if (t === nextId) neighbors.add(s);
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
      if (!sim) return;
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

    const onPointerDown = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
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

      if (dragMode === 'node' && draggedNode) {
        draggingRef.current = false;
        draggedNode.fx = null;
        draggedNode.fy = null;
        // Impart a little momentum on release, then settle.
        const still = isEinkAppearance();
        draggedNode.vx = still ? 0 : Math.max(-14, Math.min(14, lastVelX));
        draggedNode.vy = still ? 0 : Math.max(-14, Math.min(14, lastVelY));
        buoyantUntilRef.current = performance.now() + 2000;
        simRef.current?.alpha(0.38).alphaTarget(0.022).restart();

        if (e) {
          const totalMoved = Math.hypot(
            e.clientX - canvas.getBoundingClientRect().left - startScreenX,
            e.clientY - canvas.getBoundingClientRect().top - startScreenY
          );
          if (movedDist < 5 && totalMoved < 5) {
            onSelectNodeRef.current(draggedNode);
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
      if (dragMode !== 'none') endDrag(null);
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
    canvas.addEventListener('wheel', onWheel, { passive: false });

    const render = () => {
      const s = settingsRef.current;
      const tc = themeRef.current;
      const cam = cameraRef.current;
      const hoveredId = hoveredIdRef.current;
      const neighbors = neighborSetRef.current;
      const activeId = activePathRef.current;

      const elapsedMs = performance.now() - animStartRef.current;
      const eink = isEinkAppearance();

      // Edge auto-pan: keep scrolling the view while a dragged node is held near the border.
      if (dragMode === 'node' && draggedNode && (autoPanX !== 0 || autoPanY !== 0)) {
        cam.x += autoPanX;
        cam.y += autoPanY;
        placeDraggedNode();
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = tc.bgPrimary;
      ctx.fillRect(0, 0, width, height);

      ctx.translate(width / 2 + cam.x, height / 2 + cam.y);
      ctx.scale(cam.zoom, cam.zoom);

      // 1. Draw Edges sequentially once both endpoint notes have been created
      for (const link of simLinksRef.current) {
        const src = link.source as SimNode;
        const tgt = link.target as SimNode;
        const edgeAppearMs = Math.max(src.appearStartMs, tgt.appearStartMs);
        if (elapsedMs < edgeAppearMs) continue;

        const edgeT = easeOutCubic((elapsedMs - edgeAppearMs) / 260);
        const endX = src.x + (tgt.x - src.x) * edgeT;
        const endY = src.y + (tgt.y - src.y) * edgeT;

        const isHighlighted =
          hoveredId !== null && (src.id === hoveredId || tgt.id === hoveredId);
        const isDimmed = hoveredId !== null && !isHighlighted;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(src.x, src.y);
        ctx.lineTo(endX, endY);

        if (!link.isResolved) {
          ctx.setLineDash([4 / cam.zoom, 4 / cam.zoom]);
        }

        const edgeColor = eink ? tc.textSecondary : s.edgeColor;
        const hiColor = eink ? tc.textPrimary : tc.accentTeal;
        ctx.strokeStyle = isHighlighted ? hiColor : edgeColor;
        const baseAlpha = isDimmed
          ? eink ? 0.25 : 0.14
          : isHighlighted
            ? 1
            : link.isResolved
              ? eink ? 0.9 : 0.72
              : eink ? 0.7 : 0.5;
        ctx.globalAlpha = baseAlpha * edgeT;
        // Never thinner than ~1 screen pixel, so links stay readable at minimum thickness.
        ctx.lineWidth = linkWorldWidth(
          isHighlighted ? s.linkThickness * 1.6 + 0.4 : s.linkThickness,
          cam.zoom,
          eink ? 1.4 : 1.15
        );
        ctx.stroke();

        if (s.showArrows && edgeT > 0.75 && (!isDimmed || isHighlighted)) {
          const angle = Math.atan2(tgt.y - src.y, tgt.x - src.x);
          const tgtR = (s.nodeSize + Math.min(8, tgt.degree * 0.6)) + 2;
          const ax = tgt.x - Math.cos(angle) * tgtR;
          const ay = tgt.y - Math.sin(angle) * tgtR;
          const headLen = (5 + s.linkThickness) / Math.sqrt(cam.zoom);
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
          ctx.fillStyle = isHighlighted ? hiColor : edgeColor;
          ctx.fill();
        }
        ctx.restore();
      }

      // 2. Draw Nodes in chronological order of creation time
      for (const node of simNodesRef.current) {
        if (elapsedMs < node.appearStartMs) continue;
        const nodeT = easeOutCubic((elapsedMs - node.appearStartMs) / 280);

        const baseR = s.nodeSize + Math.min(8, node.degree * 0.55);
        const r = baseR * (0.25 + 0.75 * nodeT);
        const isHovered = hoveredId === node.id;
        const isNeighbor = neighbors.has(node.id);
        const isDimmed = hoveredId !== null && !isNeighbor;
        const isActive = activeId === node.id;

        ctx.save();
        ctx.globalAlpha =
          (isDimmed ? 0.18 : node.kind === 'unresolved' ? 0.72 : 0.95) * nodeT;

        // Subtle birth ripple ring as each note spawns
        if (nodeT < 0.98 && !eink) {
          ctx.beginPath();
          ctx.arc(node.x, node.y, r + (1 - nodeT) * 14, 0, Math.PI * 2);
          ctx.strokeStyle = tc.accentTeal;
          ctx.globalAlpha = (1 - nodeT) * 0.65;
          ctx.lineWidth = 1.5 / cam.zoom;
          ctx.stroke();
          ctx.globalAlpha =
            (isDimmed ? 0.18 : node.kind === 'unresolved' ? 0.72 : 0.95) * nodeT;
        }

        if (isActive || isHovered) {
          ctx.beginPath();
          ctx.arc(node.x, node.y, r + 4 / cam.zoom, 0, Math.PI * 2);
          ctx.strokeStyle = isHovered || eink ? tc.textPrimary : tc.accentTeal;
          ctx.lineWidth = (eink ? 2 : 1.6) / cam.zoom;
          ctx.stroke();
        }

        ctx.beginPath();
        if (node.kind === 'tag') {
          ctx.moveTo(node.x, node.y - r);
          ctx.lineTo(node.x + r, node.y);
          ctx.lineTo(node.x, node.y + r);
          ctx.lineTo(node.x - r, node.y);
          ctx.closePath();
        } else if (node.kind === 'attachment') {
          ctx.rect(node.x - r * 0.85, node.y - r * 0.85, r * 1.7, r * 1.7);
        } else {
          ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
        }

        ctx.fillStyle = eink
          ? node.kind === 'unresolved'
            ? tc.bgPrimary
            : tc.textPrimary
          : node.color || s.nodeColor;
        ctx.fill();

        if (node.kind === 'unresolved') {
          ctx.setLineDash([2.5 / cam.zoom, 2.5 / cam.zoom]);
          ctx.strokeStyle = eink ? tc.textPrimary : tc.accentAmber;
          ctx.lineWidth = 1.2 / cam.zoom;
          ctx.stroke();
        } else {
          ctx.strokeStyle = tc.bgPrimary;
          ctx.lineWidth = 1.1 / cam.zoom;
          ctx.stroke();
        }

        const showLabel =
          nodeT > 0.5 &&
          (isHovered || isNeighbor || isActive || cam.zoom >= s.textFadeThreshold);
        if (showLabel && !isDimmed) {
          const fontSize = Math.max(9.5, 11.5 / Math.pow(cam.zoom, 0.45));
          ctx.font = `${
            isHovered || isActive ? 600 : 400
          } ${eink ? fontSize * 0.92 : fontSize}px ${
            eink ? "'DSEG14 Classic', 'Share Tech Mono', monospace" : 'Inter, Segoe UI, sans-serif'
          }`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillStyle = isHovered
            ? tc.textPrimary
            : node.kind === 'unresolved'
              ? tc.textSecondary
              : tc.textPrimary;
          ctx.globalAlpha =
            (isHovered || isNeighbor
              ? 0.96
              : Math.min(0.88, (cam.zoom - s.textFadeThreshold + 0.4) * 1.4)) * nodeT;
          ctx.fillText(node.label, node.x, node.y + r + 4 / cam.zoom);
        }

        ctx.restore();
      }

      ctx.restore();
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

  const addGroup = () => {
    const color = GRAPH_MUTED_SWATCHES[settings.groups.length % GRAPH_MUTED_SWATCHES.length];
    const nextGroup: GraphGroupRule = {
      id: `grp-${Date.now()}`,
      query: 'folder:',
      color,
      enabled: true,
    };
    onUpdateSettings({
      ...settings,
      groups: [...settings.groups, nextGroup],
    });
  };

  return (
    <div
      style={{
        position: 'relative',
        flex: 1,
        minHeight: 0,
        display: 'flex',
        background: 'var(--bg-primary)',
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
              fontSize: 11.5,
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
                fontSize: 11.5,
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
              style={{ padding: '4px 8px', fontSize: 11.5 }}
              onClick={onOpenFullGraph}
              title="Open Global Graph"
            >
              <Maximize2 size={13} />
            </button>
          )}
          <button
            className="low-btn"
            style={{ padding: '4px 8px', fontSize: 11.5 }}
            onClick={replayAnimation}
            title="Replay Creation Animation"
          >
            <Play size={13} />
          </button>
          <button
            className="low-btn"
            style={{ padding: '4px 8px', fontSize: 11.5 }}
            onClick={recenter}
            title="Reheat & Center"
          >
            <RefreshCw size={13} />
          </button>
          <button
            className={`low-btn ${drawerOpen ? 'primary' : ''}`}
            style={{ padding: '4px 9px', fontSize: 11.5 }}
            onClick={() => setDrawerOpen((v) => !v)}
            title="Toggle Physics & Filter Controls"
          >
            <SlidersHorizontal size={13} />
            {!compact && <span>Controls</span>}
          </button>
        </div>

        {/* Optional Note Hover Preview Card */}
        {hoverPreviewEnabled && hoveredInfo && hoveredPos && (() => {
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
            hoveredEntry?.kind === 'attachment' &&
            hoveredEntry.attachmentCategory === 'image';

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
                boxShadow: '0 12px 28px rgba(10, 12, 16, 0.45)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-primary)' }}>
                {hoveredNote?.title ?? hoveredInfo.label}
              </div>
              {hoveredInfo.path && (
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {hoveredInfo.path}
                </div>
              )}

              {hoveredNote && hoveredNote.tags.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {hoveredNote.tags.slice(0, 4).map((t) => (
                    <span key={t} className="tag-pill" style={{ fontSize: 10.5 }}>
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
                    borderRadius: 4,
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

              <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                {hoveredInfo.degree} connections · Click to open
              </div>
            </div>
          );
        })()}
      </div>

      {/* Collapsible Physics & Visual Options Drawer */}
      {drawerOpen && (
        <div
          style={{
            width: compact ? 250 : 296,
            background: 'var(--bg-elevated)',
            borderLeft: '1px solid var(--border-subtle)',
            overflowY: 'auto',
            padding: 12,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            fontSize: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Graph Controls</span>
            <button className="icon-btn" onClick={() => setDrawerOpen(false)}>
              <X size={14} />
            </button>
          </div>

          {/* Filters */}
          <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              Filters (folder:, path:, tag:, prop:)
            </div>
            <FilterSuggestInput
              value={settings.searchQuery}
              onChange={(next) => onUpdateSettings({ ...settings, searchQuery: next })}
              entries={entries}
              allTags={allTags}
              notes={notes}
              placeholder="folder:, path:, tag:#, prop:k=v"
            />
            {isLocal && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <label style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Neighborhood Depth</span>
                  <span>{settings.localDepth}</span>
                </label>
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={1}
                  value={settings.localDepth}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, localDepth: Number(e.target.value) })
                  }
                />
                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={settings.localIncludeIncoming}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, localIncludeIncoming: e.target.checked })
                    }
                  />
                  Incoming links
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={settings.localIncludeOutgoing}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, localIncludeOutgoing: e.target.checked })
                    }
                  />
                  Outgoing links
                </label>
              </div>
            )}

            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={settings.showTags}
                onChange={(e) => onUpdateSettings({ ...settings, showTags: e.target.checked })}
              />
              Show #tag nodes
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={settings.showAttachments}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, showAttachments: e.target.checked })
                }
              />
              Show attachments &amp; canvases
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={settings.showOrphans}
                onChange={(e) => onUpdateSettings({ ...settings, showOrphans: e.target.checked })}
              />
              Show orphan notes
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={settings.showUnresolved}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, showUnresolved: e.target.checked })
                }
              />
              Show unresolved targets
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={settings.showArrows}
                onChange={(e) => onUpdateSettings({ ...settings, showArrows: e.target.checked })}
              />
              Show link arrows
            </label>
          </section>

          {/* Groups */}
          <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: 11,
                color: 'var(--text-muted)',
                textTransform: 'uppercase',
              }}
            >
              <span>Groups (Tag / Folder / Prop)</span>
              <button className="icon-btn" onClick={addGroup} title="Add Group Rule">
                <Plus size={13} />
              </button>
            </div>

            {settings.groups.map((grp) => (
              <div
                key={grp.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  background: 'var(--bg-surface)',
                  padding: '4px 6px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <input
                  type="checkbox"
                  checked={grp.enabled}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      groups: settings.groups.map((g) =>
                        g.id === grp.id ? { ...g, enabled: e.target.checked } : g
                      ),
                    })
                  }
                />
                <input
                  type="color"
                  value={grp.color}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      groups: settings.groups.map((g) =>
                        g.id === grp.id ? { ...g, color: e.target.value } : g
                      ),
                    })
                  }
                  style={{
                    width: 22,
                    height: 22,
                    padding: 0,
                    border: 'none',
                    background: 'transparent',
                    cursor: 'pointer',
                  }}
                />
                <FilterSuggestInput
                  value={grp.query}
                  onChange={(next) =>
                    onUpdateSettings({
                      ...settings,
                      groups: settings.groups.map((g) =>
                        g.id === grp.id ? { ...g, query: next } : g
                      ),
                    })
                  }
                  entries={entries}
                  allTags={allTags}
                  notes={notes}
                  placeholder="tag:#... or folder:..."
                  style={{ padding: '2px 6px', fontSize: 11.5 }}
                />
                <button
                  className="icon-btn"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      groups: settings.groups.filter((g) => g.id !== grp.id),
                    })
                  }
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </section>

          {/* Physics & Appearance Sliders */}
          <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              Physics &amp; Appearance
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Center Gravity</span>
                <span style={{ color: 'var(--text-muted)' }}>
                  {settings.centerStrength.toFixed(2)}
                </span>
              </span>
              <input
                type="range"
                min={0}
                max={0.8}
                step={0.02}
                value={settings.centerStrength}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, centerStrength: Number(e.target.value) })
                }
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Repulsion Force</span>
                <span style={{ color: 'var(--text-muted)' }}>{settings.repelStrength}</span>
              </span>
              <input
                type="range"
                min={30}
                max={700}
                step={10}
                value={settings.repelStrength}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, repelStrength: Number(e.target.value) })
                }
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Link Distance</span>
                <span style={{ color: 'var(--text-muted)' }}>{settings.linkDistance}</span>
              </span>
              <input
                type="range"
                min={35}
                max={260}
                step={5}
                value={settings.linkDistance}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, linkDistance: Number(e.target.value) })
                }
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Link Thickness</span>
                <span style={{ color: 'var(--text-muted)' }}>
                  {settings.linkThickness.toFixed(2)}
                </span>
              </span>
              <input
                type="range"
                min={0.5}
                max={4.5}
                step={0.15}
                value={settings.linkThickness}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, linkThickness: Number(e.target.value) })
                }
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Node Size</span>
                <span style={{ color: 'var(--text-muted)' }}>{settings.nodeSize.toFixed(1)}</span>
              </span>
              <input
                type="range"
                min={3}
                max={16}
                step={0.5}
                value={settings.nodeSize}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, nodeSize: Number(e.target.value) })
                }
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Text Fade Threshold</span>
                <span style={{ color: 'var(--text-muted)' }}>
                  {settings.textFadeThreshold.toFixed(2)}
                </span>
              </span>
              <input
                type="range"
                min={0.2}
                max={2.4}
                step={0.05}
                value={settings.textFadeThreshold}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, textFadeThreshold: Number(e.target.value) })
                }
              />
            </label>

            {/* Color Pickers */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 4 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="color"
                  value={settings.nodeColor}
                  onChange={(e) => onUpdateSettings({ ...settings, nodeColor: e.target.value })}
                />
                <span>Node</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="color"
                  value={settings.edgeColor}
                  onChange={(e) => onUpdateSettings({ ...settings, edgeColor: e.target.value })}
                />
                <span>Edge</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="color"
                  value={settings.unresolvedColor}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, unresolvedColor: e.target.value })
                  }
                />
                <span>Unresolved</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="color"
                  value={settings.tagColor}
                  onChange={(e) => onUpdateSettings({ ...settings, tagColor: e.target.value })}
                />
                <span>Tag</span>
              </label>
            </div>

            <button
              className="low-btn"
              style={{ marginTop: 6 }}
              onClick={() =>
                onUpdateSettings({
                  ...DEFAULT_GRAPH_SETTINGS,
                  groups: DEFAULT_GRAPH_SETTINGS.groups.map((g) => ({ ...g })),
                })
              }
            >
              <RotateCcw size={13} /> Reset Defaults
            </button>
          </section>
        </div>
      )}
    </div>
  );
};
