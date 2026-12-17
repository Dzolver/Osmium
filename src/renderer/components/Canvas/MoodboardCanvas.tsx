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

  // Panning background
  const handleStageMouseDown = (e: React.MouseEvent) => {
    if (e.target !== stageRef.current && !(e.target as HTMLElement).dataset.canvasBg) {
      return;
    }
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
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
      }
      setConnectingFrom(null);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const addTextCard = () => {
    const center = screenToWorld(
      (stageRef.current?.clientWidth ?? 800) / 2,
      (stageRef.current?.clientHeight ?? 600) / 2
    );
    const card: CanvasNode = {
      id: `node-${Date.now()}`,
      type: 'text',
      x: snap(center.x - 130),
      y: snap(center.y - 75),
      width: 264,
      height: 144,
      color: 'default',
      text: 'New moodboard note...',
    };
    scheduleSave({ ...doc, nodes: [...doc.nodes, card] });
    setSelectedNodeId(card.id);
  };

  const addNoteCard = (notePath: string) => {
    const center = screenToWorld(
      (stageRef.current?.clientWidth ?? 800) / 2,
      (stageRef.current?.clientHeight ?? 600) / 2
    );
    const card: CanvasNode = {
      id: `node-${Date.now()}`,
      type: 'file',
      x: snap(center.x - 140),
      y: snap(center.y - 80),
      width: 288,
      height: 168,
      color: 'teal',
      file: notePath,
    };
    scheduleSave({ ...doc, nodes: [...doc.nodes, card] });
    setSelectedNodeId(card.id);
    setShowNotePicker(false);
    setNoteQuery('');
  };

  const addImagesFromPicker = async () => {
    const paths = await window.osmium.pickImageFiles();
    if (paths.length === 0) return;
    const center = screenToWorld(
      (stageRef.current?.clientWidth ?? 800) / 2,
      (stageRef.current?.clientHeight ?? 600) / 2
    );
    const added: CanvasNode[] = [];
    for (let i = 0; i < paths.length; i++) {
      const vaultRel = await onImportImage(paths[i]);
      if (vaultRel) {
        added.push({
          id: `node-${Date.now()}-${i}`,
          type: 'image',
          x: snap(center.x - 140 + i * 32),
          y: snap(center.y - 100 + i * 32),
          width: 288,
          height: 216,
          color: 'default',
          file: vaultRel,
        });
      }
    }
    if (added.length > 0) {
      scheduleSave({ ...doc, nodes: [...doc.nodes, ...added] });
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
      const card: CanvasNode = {
        id: `node-${Date.now()}`,
        type: isImg ? 'image' : 'file',
        x: snap(world.x - 130),
        y: snap(world.y - 80),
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
          added.push({
            id: `node-${Date.now()}-${i}`,
            type: 'image',
            x: snap(world.x - 130 + i * 24),
            y: snap(world.y - 100 + i * 24),
            width: 288,
            height: 216,
            color: 'default',
            file: imported,
          });
        }
      }
      if (added.length > 0) {
        scheduleSave({ ...doc, nodes: [...doc.nodes, ...added] });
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
          backgroundColor: 'var(--bg-primary)',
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
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#7C8596" />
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
                const stroke = isSel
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
                          fill="#20242C"
                          stroke={stroke}
                          strokeWidth={1}
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="#C8CDD6"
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
            const palette =
              CANVAS_CARD_COLORS[node.color ?? 'default'] ?? CANVAS_CARD_COLORS.default;
            const isSel = node.id === selectedNodeId;
            const linkedNote = node.file ? notes[node.file] : undefined;

            return (
              <div
                key={node.id}
                onMouseDown={(e) => startDragNode(e, node)}
                style={{
                  position: 'absolute',
                  left: node.x,
                  top: node.y,
                  width: node.width,
                  height: node.height,
                  background: palette.bg,
                  border: `1.5px solid ${isSel ? '#5E9EA0' : palette.border}`,
                  borderRadius: 8,
                  boxShadow: isSel
                    ? '0 0 0 2px rgba(94, 158, 160, 0.25)'
                    : '0 6px 20px rgba(10, 12, 16, 0.35)',
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'visible',
                  cursor: 'move',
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
                        background: isSel ? '#5E9EA0' : '#3B4252',
                        border: '2px solid #181A1F',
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
                    borderRadius: 7,
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                >
                  {node.type === 'text' && (
                    <textarea
                      value={node.text ?? ''}
                      onChange={(e) =>
                        scheduleSave({
                          ...doc,
                          nodes: doc.nodes.map((n) =>
                            n.id === node.id ? { ...n, text: e.target.value } : n
                          ),
                        })
                      }
                      style={{
                        flex: 1,
                        width: '100%',
                        resize: 'none',
                        border: 'none',
                        outline: 'none',
                        background: 'transparent',
                        color: 'var(--text-primary)',
                        padding: 12,
                        fontSize: 13,
                        lineHeight: 1.55,
                      }}
                    />
                  )}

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
                          borderRadius: 4,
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
                            color: '#D4D9E2',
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
                    borderRight: '2px solid #4B5363',
                    borderBottom: '2px solid #4B5363',
                    borderRadius: 1,
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>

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
          background: 'rgba(32, 36, 44, 0.94)',
          border: '1px solid var(--border-strong)',
          borderRadius: 10,
          boxShadow: '0 10px 30px rgba(10, 12, 16, 0.5)',
        }}
      >
        <button className="low-btn" onClick={addTextCard} title="Add Text Card">
          <StickyNote size={14} color="#C49A6C" /> Card
        </button>
        <button
          className="low-btn"
          onClick={() => setShowNotePicker((v) => !v)}
          title="Add Linked Vault Note"
        >
          <FileText size={14} color="#5E9EA0" /> Note
        </button>
        <button className="low-btn" onClick={addImagesFromPicker} title="Add Local Image">
          <ImagePlus size={14} color="#7A9E7E" /> Image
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
            background: 'rgba(32, 36, 44, 0.94)',
            border: '1px solid var(--border-strong)',
            borderRadius: 8,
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
            borderRadius: 8,
            boxShadow: '0 14px 36px rgba(10, 12, 16, 0.55)',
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
                <FileText size={13} color="#5E9EA0" />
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
