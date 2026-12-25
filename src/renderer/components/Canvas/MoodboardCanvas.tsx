import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ExternalLink,
  FileText,
  Grid,
  ImagePlus,
  Minus,
  Plus,
  RotateCcw,
  StickyNote,
  Trash2,
} from 'lucide-react';
import { CANVAS_CARD_COLORS, classifyAttachment } from '../../../shared/constants';
import { findFreeSpot, placeAtConnectorEnd } from '../../../shared/canvasLayout';
import { useAppearance } from '../../theme/useAppearance';
import type {
  CanvasDocument,
  CanvasEdge,
  CanvasNode,
  CanvasSide,
  ParsedNote,
  VaultEntry,
} from '../../../shared/types';

interface MoodboardCanvasProps {
  canvasPath: string;
  rawContent: string;
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  onSaveCanvas: (nextJson: string) => void;
  onImportImage: (absPath: string) => Promise<string | null>;
  onOpenNote: (path: string) => void;
}

const GRID_SIZE = 24;

function parseCanvas(raw: string): CanvasDocument {
  try {
    const parsed = JSON.parse(raw) as Partial<CanvasDocument>;
    return {
      nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
      edges: Array.isArray(parsed.edges) ? parsed.edges : [],
      viewport: parsed.viewport ?? { x: 80, y: 80, zoom: 1 },
    };
  } catch {
    return { nodes: [], edges: [], viewport: { x: 80, y: 80, zoom: 1 } };
  }
}

function getPortPosition(node: CanvasNode, side: CanvasSide): { x: number; y: number } {
  switch (side) {
    case 'top':
      return { x: node.x + node.width / 2, y: node.y };
    case 'right':
      return { x: node.x + node.width, y: node.y + node.height / 2 };
    case 'bottom':
      return { x: node.x + node.width / 2, y: node.y + node.height };
    case 'left':
      return { x: node.x, y: node.y + node.height / 2 };
  }
}

export const MoodboardCanvas: React.FC<MoodboardCanvasProps> = ({
  canvasPath,
  rawContent,
  entries,
  notes,
  onSaveCanvas,
  onImportImage,
  onOpenNote,
}) => {
  const initialDoc = useMemo(() => parseCanvas(rawContent), [canvasPath]);
  const [doc, setDoc] = useState<CanvasDocument>(initialDoc);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [showNotePicker, setShowNotePicker] = useState(false);
  const [noteQuery, setNoteQuery] = useState('');
  /** Text card being edited (double-click); otherwise the whole card drags. */
  const [editingId, setEditingId] = useState<string | null>(null);
  /** A connector dropped on empty space: offer what to create there. */
  const [pendingConnect, setPendingConnect] = useState<{
    fromNodeId: string;
    fromSide: CanvasSide;
    wx: number;
    wy: number;
    sx: number;
    sy: number;
    mode: 'menu' | 'note';
  } | null>(null);
  const [connectQuery, setConnectQuery] = useState('');
  const eink = useAppearance() === 'eink';

  // Pending edge drag state
  const [connectingFrom, setConnectingFrom] = useState<{
    nodeId: string;
    side: CanvasSide;
    mouseWorldX: number;
    mouseWorldY: number;
  } | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const docRef = useRef(doc);
  docRef.current = doc;
  const saveTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    setDoc(parseCanvas(rawContent));
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
  }, [canvasPath]);

  const scheduleSave = (nextDoc: CanvasDocument) => {
    setDoc(nextDoc);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      onSaveCanvas(JSON.stringify(nextDoc, null, 2));
    }, 240);
  };

  const snap = (v: number) => (snapToGrid ? Math.round(v / GRID_SIZE) * GRID_SIZE : v);

  const viewport = doc.viewport ?? { x: 80, y: 80, zoom: 1 };

  const screenToWorld = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - viewport.x) / viewport.zoom,
      y: (clientY - rect.top - viewport.y) / viewport.zoom,
    };
  };

  /** A free spot near the middle of the view, so new cards never stack on top of each other. */
  const spotNearCenter = (w: number, h: number, extra: CanvasNode[] = []) => {
    const center = screenToWorld(
      (stageRef.current?.getBoundingClientRect().left ?? 0) + (stageRef.current?.clientWidth ?? 800) / 2,
      (stageRef.current?.getBoundingClientRect().top ?? 0) + (stageRef.current?.clientHeight ?? 600) / 2
    );
    return findFreeSpot([...docRef.current.nodes, ...extra], center.x, center.y, w, h, GRID_SIZE);
  };

  // Panning background
  const handleStageMouseDown = (e: React.MouseEvent) => {
    if (e.target !== stageRef.current && !(e.target as HTMLElement).dataset.canvasBg) {
      return;
    }
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setEditingId(null);
    setPendingConnect(null);
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = viewport.x;
    const origY = viewport.y;

    const onMove = (ev: MouseEvent) => {
      const nextViewport = {
        ...viewport,
        x: origX + (ev.clientX - startX),
        y: origY + (ev.clientY - startY),
      };
      scheduleSave({ ...docRef.current, viewport: nextViewport });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.09 : 0.92;
    const nextZoom = Math.min(2.5, Math.max(0.25, viewport.zoom * factor));
    const wx = (sx - viewport.x) / viewport.zoom;
    const wy = (sy - viewport.y) / viewport.zoom;

    scheduleSave({
      ...doc,
      viewport: {
        zoom: nextZoom,
        x: sx - wx * nextZoom,
        y: sy - wy * nextZoom,
      },
    });
  };

  const startDragNode = (e: React.MouseEvent, node: CanvasNode) => {
    if ((e.target as HTMLElement).closest('textarea, input, button, [data-port]')) {
      return;
    }
    e.stopPropagation();
    setSelectedNodeId(node.id);
    setSelectedEdgeId(null);

    const startWorld = screenToWorld(e.clientX, e.clientY);
    const origX = node.x;
    const origY = node.y;

    const onMove = (ev: MouseEvent) => {
      const curWorld = screenToWorld(ev.clientX, ev.clientY);
      const nx = snap(origX + (curWorld.x - startWorld.x));
      const ny = snap(origY + (curWorld.y - startWorld.y));
      scheduleSave({
        ...docRef.current,
        nodes: docRef.current.nodes.map((n) => (n.id === node.id ? { ...n, x: nx, y: ny } : n)),
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startResizeNode = (e: React.MouseEvent, node: CanvasNode) => {
    e.stopPropagation();
    e.preventDefault();
    const startWorld = screenToWorld(e.clientX, e.clientY);
    const origW = node.width;
    const origH = node.height;

    const onMove = (ev: MouseEvent) => {
      const curWorld = screenToWorld(ev.clientX, ev.clientY);
      const nw = Math.max(160, snap(origW + (curWorld.x - startWorld.x)));
      const nh = Math.max(96, snap(origH + (curWorld.y - startWorld.y)));
      scheduleSave({
        ...docRef.current,
        nodes: docRef.current.nodes.map((n) =>
          n.id === node.id ? { ...n, width: nw, height: nh } : n
        ),
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startConnectPort = (e: React.MouseEvent, node: CanvasNode, side: CanvasSide) => {
    e.stopPropagation();
    e.preventDefault();
    const pos = getPortPosition(node, side);
    setConnectingFrom({
      nodeId: node.id,
      side,
      mouseWorldX: pos.x,
      mouseWorldY: pos.y,
    });

    const onMove = (ev: MouseEvent) => {
      const w = screenToWorld(ev.clientX, ev.clientY);
      setConnectingFrom((prev) =>
        prev ? { ...prev, mouseWorldX: w.x, mouseWorldY: w.y } : null
      );
    };

    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      const w = screenToWorld(ev.clientX, ev.clientY);

      // Find target node under cursor
      const targetNode = docRef.current.nodes.find(
        (n) =>
          n.id !== node.id &&
          w.x >= n.x - 14 &&
          w.x <= n.x + n.width + 14 &&
          w.y >= n.y - 14 &&
          w.y <= n.y + n.height + 14
      );

      if (targetNode) {
        // Choose closest side on target node
        const sides: CanvasSide[] = ['top', 'right', 'bottom', 'left'];
        let bestSide: CanvasSide = 'left';
        let bestDist = Infinity;
        for (const s of sides) {
          const p = getPortPosition(targetNode, s);
          const d = Math.hypot(p.x - w.x, p.y - w.y);
          if (d < bestDist) {
            bestDist = d;
            bestSide = s;
          }
        }
        const newEdge: CanvasEdge = {
          id: `edge-${Date.now()}`,
          fromNode: node.id,
          fromSide: side,
          toNode: targetNode.id,
          toSide: bestSide,
          fromEnd: 'none',
          toEnd: 'arrow',
          color: 'default',
        };
        scheduleSave({
          ...docRef.current,
          edges: [...docRef.current.edges, newEdge],
        });
        setSelectedEdgeId(newEdge.id);
      } else {
        // Dropped on empty space: offer to create something there, already connected.
        const start = getPortPosition(node, side);
        const rect = stageRef.current?.getBoundingClientRect();
        if (rect && Math.hypot(w.x - start.x, w.y - start.y) > 30) {
          setConnectQuery('');
          setPendingConnect({
            fromNodeId: node.id,
            fromSide: side,
            wx: w.x,
            wy: w.y,
            sx: ev.clientX - rect.left,
            sy: ev.clientY - rect.top,
            mode: 'menu',
          });
        }
      }
      setConnectingFrom(null);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const addTextCard = () => {
    const spot = spotNearCenter(264, 144);
    const card: CanvasNode = {
      id: `node-${Date.now()}`,
      type: 'text',
      x: spot.x,
      y: spot.y,
      width: 264,
      height: 144,
      color: 'default',
      text: '',
    };
    scheduleSave({ ...docRef.current, nodes: [...docRef.current.nodes, card] });
    setSelectedNodeId(card.id);
    setEditingId(card.id);
  };

  /** Create a card at the end of a connector dropped on empty space, connected to its start. */
  const createConnected = (kind: 'text' | 'note' | 'image', file?: string) => {
    const pc = pendingConnect;
    if (!pc) return;
    const from = docRef.current.nodes.find((n) => n.id === pc.fromNodeId);
    if (!from) return setPendingConnect(null);
    const size =
      kind === 'text' ? { w: 264, h: 144 } : kind === 'note' ? { w: 288, h: 168 } : { w: 288, h: 216 };
    const start = getPortPosition(from, pc.fromSide);
    const place = placeAtConnectorEnd(start, { x: pc.wx, y: pc.wy }, size.w, size.h);
    const card: CanvasNode = {
      id: `node-${Date.now()}`,
      type: kind === 'note' ? 'file' : kind,
      x: Math.round(place.x),
      y: Math.round(place.y),
      width: size.w,
      height: size.h,
      color: kind === 'note' ? 'teal' : 'default',
      ...(kind === 'text' ? { text: '' } : { file }),
    };
    const edge: CanvasEdge = {
      id: `edge-${Date.now()}`,
      fromNode: from.id,
      fromSide: pc.fromSide,
      toNode: card.id,
      toSide: place.side,
      fromEnd: 'none',
      toEnd: 'arrow',
      color: 'default',
    };
    scheduleSave({
      ...docRef.current,
      nodes: [...docRef.current.nodes, card],
      edges: [...docRef.current.edges, edge],
    });
    setSelectedNodeId(card.id);
    if (kind === 'text') setEditingId(card.id);
    setPendingConnect(null);
  };

  const createConnectedImage = async () => {
    const paths = await window.osmium.pickImageFiles();
    if (paths.length === 0) return setPendingConnect(null);
    const rel = await onImportImage(paths[0]);
    if (rel) createConnected('image', rel);
    else setPendingConnect(null);
  };

  const addNoteCard = (notePath: string) => {
    const spot = spotNearCenter(288, 168);
    const card: CanvasNode = {
      id: `node-${Date.now()}`,
      type: 'file',
      x: spot.x,
      y: spot.y,
      width: 288,
      height: 168,
      color: 'teal',
      file: notePath,
    };
    scheduleSave({ ...docRef.current, nodes: [...docRef.current.nodes, card] });
    setSelectedNodeId(card.id);
    setShowNotePicker(false);
    setNoteQuery('');
  };

  const addImagesFromPicker = async () => {
    const paths = await window.osmium.pickImageFiles();
    if (paths.length === 0) return;
    const added: CanvasNode[] = [];
    for (let i = 0; i < paths.length; i++) {
      const vaultRel = await onImportImage(paths[i]);
      if (vaultRel) {
        const spot = spotNearCenter(288, 216, added);
        added.push({
          id: `node-${Date.now()}-${i}`,
          type: 'image',
          x: spot.x,
          y: spot.y,
          width: 288,
          height: 216,
          color: 'default',
          file: vaultRel,
        });
      }
    }
    if (added.length > 0) {
      scheduleSave({ ...docRef.current, nodes: [...docRef.current.nodes, ...added] });
      setSelectedNodeId(added[0].id);
    }
  };

  const handleDropOnCanvas = async (e: React.DragEvent) => {
    e.preventDefault();
    const world = screenToWorld(e.clientX, e.clientY);

    // 1. Dropped from Vault Explorer
    const vaultPath = e.dataTransfer.getData('text/osmium-path');
    if (vaultPath) {
      const entry = entries.find((item) => item.path === vaultPath);
      if (!entry || entry.kind === 'folder') return;
      const isImg =
        entry.kind === 'attachment' && classifyAttachment(entry.extension) === 'image';
      const spot = findFreeSpot(docRef.current.nodes, world.x, world.y, 264, isImg ? 216 : 168, GRID_SIZE);
      const card: CanvasNode = {
        id: `node-${Date.now()}`,
        type: isImg ? 'image' : 'file',
        x: spot.x,
        y: spot.y,
        width: 264,
        height: isImg ? 216 : 168,
        color: isImg ? 'default' : 'teal',
        file: entry.path,
      };
      scheduleSave({ ...doc, nodes: [...doc.nodes, card] });
      setSelectedNodeId(card.id);
      return;
    }

    // 2. Dropped image file from OS
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) {
      const added: CanvasNode[] = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i] as File & { path?: string };
        if (!f.path) continue;
        const imported = await onImportImage(f.path);
        if (imported) {
          const spot = findFreeSpot([...docRef.current.nodes, ...added], world.x, world.y, 288, 216, GRID_SIZE);
          added.push({
            id: `node-${Date.now()}-${i}`,
            type: 'image',
            x: spot.x,
            y: spot.y,
            width: 288,
            height: 216,
            color: 'default',
            file: imported,
          });
        }
      }
      if (added.length > 0) {
        scheduleSave({ ...docRef.current, nodes: [...docRef.current.nodes, ...added] });
      }
    }
  };

  const deleteSelected = () => {
    if (selectedNodeId) {
      scheduleSave({
        ...doc,
        nodes: doc.nodes.filter((n) => n.id !== selectedNodeId),
        edges: doc.edges.filter(
          (e) => e.fromNode !== selectedNodeId && e.toNode !== selectedNodeId
        ),
      });
      setSelectedNodeId(null);
    } else if (selectedEdgeId) {
      scheduleSave({
        ...doc,
        edges: doc.edges.filter((e) => e.id !== selectedEdgeId),
      });
      setSelectedEdgeId(null);
    }
  };

  const selectedNode = doc.nodes.find((n) => n.id === selectedNodeId) ?? null;
  const selectedEdge = doc.edges.find((e) => e.id === selectedEdgeId) ?? null;
  const nodeMap = useMemo(() => new Map(doc.nodes.map((n) => [n.id, n])), [doc.nodes]);
  const noteCandidates = useMemo(
    () =>
      entries
        .filter((e) => e.kind === 'markdown')
        .filter((e) =>
          noteQuery.trim()
            ? e.path.toLowerCase().includes(noteQuery.toLowerCase())
            : true
        ),
    [entries, noteQuery]
  );

  return (
    <div style={{ position: 'relative', flex: 1, minHeight: 0, overflow: 'hidden' }}>
      {/* Infinite Stage */}
      <div
        ref={stageRef}
        data-canvas-bg="true"
        onMouseDown={handleStageMouseDown}
        onWheel={handleWheel}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDropOnCanvas}
        style={{
          width: '100%',
          height: '100%',
          position: 'relative',
          backgroundColor: 'var(--bg-editor)',
          backgroundImage: 'radial-gradient(var(--border-subtle) 1.1px, transparent 1.1px)',
          backgroundSize: `${GRID_SIZE * viewport.zoom}px ${GRID_SIZE * viewport.zoom}px`,
          backgroundPosition: `${viewport.x}px ${viewport.y}px`,
          cursor: 'grab',
        }}
      >
        {/* World Transform Layer */}
        <div
          data-canvas-bg="true"
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            transformOrigin: '0 0',
            transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
          }}
        >
          {/* SVG Edges Layer */}
          <svg
            style={{
              position: 'absolute',
              left: -5000,
              top: -5000,
              width: 10000,
              height: 10000,
              pointerEvents: 'none',
              overflow: 'visible',
            }}
          >
            <defs>
              <marker
                id="osmium-arrow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill={eink ? 'var(--text-primary)' : '#7C8596'} />
              </marker>
            </defs>
            <g transform="translate(5000, 5000)">
              {doc.edges.map((edge) => {
                const fromNode = nodeMap.get(edge.fromNode);
                const toNode = nodeMap.get(edge.toNode);
                if (!fromNode || !toNode) return null;

                const p1 = getPortPosition(fromNode, edge.fromSide);
                const p2 = getPortPosition(toNode, edge.toSide);
                const midX = (p1.x + p2.x) / 2;
                const midY = (p1.y + p2.y) / 2;
                const isSel = edge.id === selectedEdgeId;
                const palette = CANVAS_CARD_COLORS[edge.color ?? 'default'] ?? CANVAS_CARD_COLORS.default;
                const stroke = eink
                  ? 'var(--text-primary)'
                  : isSel
                  ? '#5E9EA0'
                  : edge.color && edge.color !== 'default'
                    ? palette.border
                    : '#4B5363';

                const d = `M ${p1.x} ${p1.y} C ${midX} ${p1.y}, ${midX} ${p2.y}, ${p2.x} ${p2.y}`;

                return (
                  <g key={edge.id} style={{ pointerEvents: 'stroke' }}>
                    <path
                      d={d}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={14}
                      style={{ cursor: 'pointer' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedEdgeId(edge.id);
                        setSelectedNodeId(null);
                      }}
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={isSel ? 2.6 : 1.8}
                      markerEnd={edge.toEnd !== 'none' ? 'url(#osmium-arrow)' : undefined}
                      markerStart={edge.fromEnd === 'arrow' ? 'url(#osmium-arrow)' : undefined}
                      style={{ pointerEvents: 'none' }}
                    />
                    {edge.label && (
                      <g transform={`translate(${midX}, ${midY})`}>
                        <rect
                          x={-edge.label.length * 3.8 - 8}
                          y={-11}
                          width={edge.label.length * 7.6 + 16}
                          height={22}
                          rx={4}
                          fill={eink ? 'var(--bg-editor)' : '#20242C'}
                          stroke={stroke}
                          strokeWidth={1}
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill={eink ? 'var(--text-primary)' : '#C8CDD6'}
                          fontSize={11.5}
                          fontFamily="Inter, sans-serif"
                        >
                          {edge.label}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

              {connectingFrom && (() => {
                const fn = nodeMap.get(connectingFrom.nodeId);
                if (!fn) return null;
                const p1 = getPortPosition(fn, connectingFrom.side);
                return (
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={connectingFrom.mouseWorldX}
                    y2={connectingFrom.mouseWorldY}
                    stroke="#5E9EA0"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                  />
                );
              })()}
            </g>
          </svg>

          {/* Cards */}
          {doc.nodes.map((node) => {
            const basePalette =
              CANVAS_CARD_COLORS[node.color ?? 'default'] ?? CANVAS_CARD_COLORS.default;
            // E-ink: paper-coloured cards with ink text and borders.
            const palette = eink
              ? { ...basePalette, bg: 'var(--bg-editor)', border: 'var(--text-primary)' }
              : basePalette;
            const isSel = node.id === selectedNodeId;
            const isEditing = editingId === node.id;
            const linkedNote = node.file ? notes[node.file] : undefined;
            const selColor = eink ? 'var(--text-primary)' : '#5E9EA0';

            return (
              <div
                key={node.id}
                className="canvas-card"
                onMouseDown={(e) => startDragNode(e, node)}
                onDoubleClick={(e) => {
                  if (node.type === 'text') {
                    e.stopPropagation();
                    setEditingId(node.id);
                  } else if (node.type === 'file' && node.file) {
                    onOpenNote(node.file);
                  }
                }}
                style={{
                  position: 'absolute',
                  left: node.x,
                  top: node.y,
                  width: node.width,
                  height: node.height,
                  background: palette.bg,
                  border: `${eink ? (isSel ? 3 : 2) : 1.5}px solid ${isSel ? selColor : palette.border}`,
                  borderRadius: eink ? 3 : 8,
                  boxShadow: eink
                    ? 'none'
                    : isSel
                      ? '0 0 0 2px rgba(94, 158, 160, 0.25)'
                      : '0 6px 20px rgba(10, 12, 16, 0.35)',
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'visible',
                  cursor: isEditing ? 'auto' : 'move',
                  color: eink ? 'var(--text-primary)' : undefined,
                }}
              >
                {/* Port Handles */}
                {(['top', 'right', 'bottom', 'left'] as CanvasSide[]).map((side) => {
                  const posStyle: React.CSSProperties =
                    side === 'top'
                      ? { top: -6, left: '50%', transform: 'translateX(-50%)' }
                      : side === 'right'
                        ? { right: -6, top: '50%', transform: 'translateY(-50%)' }
                        : side === 'bottom'
                          ? { bottom: -6, left: '50%', transform: 'translateX(-50%)' }
                          : { left: -6, top: '50%', transform: 'translateY(-50%)' };
                  return (
                    <div
                      key={side}
                      data-port={side}
                      title="Drag to connect"
                      onMouseDown={(e) => startConnectPort(e, node, side)}
                      style={{
                        position: 'absolute',
                        width: 11,
                        height: 11,
                        borderRadius: '50%',
                        background: eink ? (isSel ? 'var(--text-primary)' : 'var(--bg-editor)') : isSel ? '#5E9EA0' : '#3B4252',
                        border: eink ? '2px solid var(--text-primary)' : '2px solid #181A1F',
                        cursor: 'crosshair',
                        zIndex: 5,
                        ...posStyle,
                      }}
                    />
                  );
                })}

                {/* Card Body */}
                <div
                  style={{
                    flex: 1,
                    minHeight: 0,
                    overflow: 'hidden',
                    borderRadius: 'var(--radius-md)',
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                >
                  {node.type === 'text' &&
                    (isEditing ? (
                      <textarea
                        autoFocus
                        value={node.text ?? ''}
                        placeholder="Type something…"
                        onBlur={() => setEditingId(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') (e.target as HTMLTextAreaElement).blur();
                        }}
                        onChange={(e) =>
                          scheduleSave({
                            ...docRef.current,
                            nodes: docRef.current.nodes.map((n) =>
                              n.id === node.id ? { ...n, text: e.target.value } : n
                            ),
                          })
                        }
                        className="canvas-card-text"
                        style={{ resize: 'none', border: 'none', outline: 'none', background: 'transparent' }}
                      />
                    ) : (
                      <div className="canvas-card-text" title="Double-click to edit">
                        {node.text ? node.text : <span className="canvas-card-placeholder">Double-click to write…</span>}
                      </div>
                    ))}

                  {node.type === 'image' && node.file && (
                    <div
                      style={{
                        flex: 1,
                        display: 'flex',
                        flexDirection: 'column',
                        minHeight: 0,
                        padding: 6,
                      }}
                    >
                      <img
                        src={window.osmium.getAssetUrl(node.file)}
                        alt={node.file}
                        draggable={false}
                        style={{
                          flex: 1,
                          width: '100%',
                          minHeight: 0,
                          objectFit: 'contain',
                          borderRadius: 'var(--radius-sm)',
                        }}
                      />
                      <div
                        style={{
                          fontSize: 11,
                          color: 'var(--text-muted)',
                          paddingTop: 4,
                          textAlign: 'center',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {node.file.split('/').pop()}
                      </div>
                    </div>
                  )}

                  {node.type === 'file' && node.file && (
                    <div
                      style={{
                        flex: 1,
                        padding: 12,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                        }}
                      >
                        <span
                          style={{
                            fontWeight: 600,
                            fontSize: 13.5,
                            color: eink ? 'var(--text-primary)' : '#D4D9E2',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {linkedNote?.title ?? node.file.split('/').pop()}
                        </span>
                        <button
                          className="icon-btn"
                          title="Open Note"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenNote(node.file!);
                          }}
                        >
                          <ExternalLink size={13} />
                        </button>
                      </div>
                      {linkedNote && linkedNote.tags.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          {linkedNote.tags.slice(0, 4).map((t) => (
                            <span key={t} className="tag-pill" style={{ fontSize: 10.5 }}>
                              #{t}
                            </span>
                          ))}
                        </div>
                      )}
                      <div
                        style={{
                          fontSize: 12,
                          color: 'var(--text-secondary)',
                          overflow: 'hidden',
                          lineHeight: 1.5,
                        }}
                      >
                        {linkedNote?.excerpt || 'Linked vault note'}
                      </div>
                    </div>
                  )}
                </div>

                {/* Resize Handle */}
                <div
                  onMouseDown={(e) => startResizeNode(e, node)}
                  style={{
                    position: 'absolute',
                    right: 2,
                    bottom: 2,
                    width: 12,
                    height: 12,
                    cursor: 'nwse-resize',
                    borderRight: `2px solid ${eink ? 'var(--text-primary)' : '#4B5363'}`,
                    borderBottom: `2px solid ${eink ? 'var(--text-primary)' : '#4B5363'}`,
                    borderRadius: 1,
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Connector dropped on empty space: create something there, already connected */}
      {pendingConnect && (
        <div
          className="context-menu canvas-connect-menu"
          style={{
            position: 'absolute',
            left: Math.min(pendingConnect.sx, (stageRef.current?.clientWidth ?? 600) - 250),
            top: Math.min(pendingConnect.sy, (stageRef.current?.clientHeight ?? 400) - 260),
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {pendingConnect.mode === 'menu' ? (
            <>
              <div className="context-menu-title">Create and connect</div>
              <button className="context-menu-item" onClick={() => createConnected('text')}>
                <StickyNote size={14} /> Text card
              </button>
              <button
                className="context-menu-item"
                onClick={() => setPendingConnect({ ...pendingConnect, mode: 'note' })}
              >
                <FileText size={14} /> Linked note…
              </button>
              <button className="context-menu-item" onClick={() => void createConnectedImage()}>
                <ImagePlus size={14} /> Image…
              </button>
              <button className="context-menu-item muted" onClick={() => setPendingConnect(null)}>
                Cancel
              </button>
            </>
          ) : (
            <div className="canvas-connect-search">
              <input
                className="low-input"
                autoFocus
                placeholder="Search notes…"
                value={connectQuery}
                onChange={(e) => setConnectQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setPendingConnect(null);
                  if (e.key === 'Enter') {
                    const first = entries.find(
                      (en) => en.kind === 'markdown' && en.path.toLowerCase().includes(connectQuery.toLowerCase())
                    );
                    if (first) createConnected('note', first.path);
                  }
                }}
              />
              <div className="canvas-connect-results">
                {entries
                  .filter((en) => en.kind === 'markdown' && en.path.toLowerCase().includes(connectQuery.toLowerCase()))
                  .slice(0, 8)
                  .map((en) => (
                    <button key={en.path} className="context-menu-item" onClick={() => createConnected('note', en.path)}>
                      <FileText size={13} /> <span className="ellipsis">{notes[en.path]?.title ?? en.name}</span>
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bottom Floating Toolbar */}
      <div
        style={{
          position: 'absolute',
          bottom: 16,
          left: '50%',
          transform: 'translateX(-50%)',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 10px',
          background: 'color-mix(in srgb, var(--bg-elevated) 94%, transparent)',
          border: '1px solid var(--border-strong)',
          borderRadius: 'var(--radius-lg)',
          boxShadow: eink ? 'none' : '0 10px 30px rgba(10, 12, 16, 0.5)',
        }}
      >
        <button className="low-btn" onClick={addTextCard} title="Add Text Card">
          <StickyNote size={14} color="var(--accent-amber)" /> Card
        </button>
        <button
          className="low-btn"
          onClick={() => setShowNotePicker((v) => !v)}
          title="Add Linked Vault Note"
        >
          <FileText size={14} color="var(--accent-teal)" /> Note
        </button>
        <button className="low-btn" onClick={addImagesFromPicker} title="Add Local Image">
          <ImagePlus size={14} color="var(--accent-sage)" /> Image
        </button>

        <div style={{ width: 1, height: 20, background: 'var(--border-subtle)', margin: '0 2px' }} />

        <button
          className={`icon-btn ${snapToGrid ? 'active' : ''}`}
          onClick={() => setSnapToGrid((v) => !v)}
          title="Snap to Grid"
        >
          <Grid size={14} />
        </button>
        <button
          className="icon-btn"
          onClick={() =>
            scheduleSave({
              ...doc,
              viewport: { ...viewport, zoom: Math.max(0.25, viewport.zoom - 0.15) },
            })
          }
          title="Zoom Out"
        >
          <Minus size={14} />
        </button>
        <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', minWidth: 38, textAlign: 'center' }}>
          {Math.round(viewport.zoom * 100)}%
        </span>
        <button
          className="icon-btn"
          onClick={() =>
            scheduleSave({
              ...doc,
              viewport: { ...viewport, zoom: Math.min(2.5, viewport.zoom + 0.15) },
            })
          }
          title="Zoom In"
        >
          <Plus size={14} />
        </button>
        <button
          className="icon-btn"
          onClick={() => scheduleSave({ ...doc, viewport: { x: 80, y: 80, zoom: 1 } })}
          title="Reset View"
        >
          <RotateCcw size={13} />
        </button>

        {(selectedNode || selectedEdge) && (
          <>
            <div
              style={{ width: 1, height: 20, background: 'var(--border-subtle)', margin: '0 2px' }}
            />
            <button className="low-btn danger" onClick={deleteSelected}>
              <Trash2 size={13} /> Delete
            </button>
          </>
        )}
      </div>

      {/* Selected Card / Edge Inspector Bar */}
      {(selectedNode || selectedEdge) && (
        <div
          style={{
            position: 'absolute',
            top: 12,
            right: 12,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '6px 10px',
            background: 'color-mix(in srgb, var(--bg-elevated) 94%, transparent)',
            border: '1px solid var(--border-strong)',
            borderRadius: 'var(--radius-md)',
            fontSize: 12,
          }}
        >
          {selectedNode && (
            <>
              <span style={{ color: 'var(--text-secondary)' }}>Card Color:</span>
              {Object.entries(CANVAS_CARD_COLORS).map(([key, val]) => (
                <button
                  key={key}
                  onClick={() =>
                    scheduleSave({
                      ...doc,
                      nodes: doc.nodes.map((n) =>
                        n.id === selectedNode.id ? { ...n, color: key } : n
                      ),
                    })
                  }
                  title={val.label}
                  style={{
                    width: 16,
                    height: 16,
                    borderRadius: '50%',
                    background: val.border,
                    border:
                      (selectedNode.color ?? 'default') === key
                        ? '2px solid #C8CDD6'
                        : '1px solid #181A1F',
                  }}
                />
              ))}
            </>
          )}

          {selectedEdge && (
            <>
              <input
                className="low-input"
                placeholder="Edge label..."
                value={selectedEdge.label ?? ''}
                onChange={(e) =>
                  scheduleSave({
                    ...doc,
                    edges: doc.edges.map((ed) =>
                      ed.id === selectedEdge.id ? { ...ed, label: e.target.value } : ed
                    ),
                  })
                }
                style={{ width: 140, padding: '3px 7px' }}
              />
              <button
                className={`low-btn ${selectedEdge.toEnd !== 'none' ? 'primary' : ''}`}
                style={{ padding: '3px 8px' }}
                onClick={() =>
                  scheduleSave({
                    ...doc,
                    edges: doc.edges.map((ed) =>
                      ed.id === selectedEdge.id
                        ? { ...ed, toEnd: ed.toEnd === 'none' ? 'arrow' : 'none' }
                        : ed
                    ),
                  })
                }
                title="Toggle directional arrow"
              >
                <ArrowRight size={13} /> Arrow
              </button>
            </>
          )}
        </div>
      )}

      {/* Note Picker Popover */}
      {showNotePicker && (
        <div
          style={{
            position: 'absolute',
            bottom: 66,
            left: '50%',
            transform: 'translateX(-50%)',
            width: 340,
            maxHeight: 280,
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-strong)',
            borderRadius: 'var(--radius-md)',
            boxShadow: 'var(--shadow-float)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <div style={{ padding: 8, borderBottom: '1px solid var(--border-subtle)' }}>
            <input
              className="low-input"
              autoFocus
              value={noteQuery}
              onChange={(e) => setNoteQuery(e.target.value)}
              placeholder="Choose note to pin..."
              style={{ width: '100%' }}
            />
          </div>
          <div style={{ overflowY: 'auto', padding: 4 }}>
            {noteCandidates.map((n) => (
              <button
                key={n.path}
                className="context-menu-item"
                onClick={() => addNoteCard(n.path)}
              >
                <FileText size={13} color="var(--accent-teal)" />
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {n.basename}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
