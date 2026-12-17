import type { GraphSavedView, GraphSettings } from '../types';

/** Defaults for the 0.10 look & feel options (older configs don't have them). */
export const GRAPH_STYLE_DEFAULTS = {
  nodeShape: 'circle',
  nodeStyle: 'auto',
  nodeBorderWidth: 2,
  nodeOpacity: 0.95,
  linkOpacity: 0.7,
  sizeByLinks: 1,
  labelSize: 11.5,
  labelMode: 'zoom',
  labelBackground: false,
  linkStyle: 'straight',
  arrowSize: 1,
  hoverFocus: 0.82,
  highlightDepth: 1,
  linkPulse: false,
  pulseSpeed: 1,
  glow: 0,
  animationSpeed: 1,
  friction: 0.28,
  groupClustering: 0,
  colorBy: 'groups',
  showMinimap: false,
  frozen: false,
} as const satisfies Partial<GraphSettings>;

export type ResolvedGraphSettings = GraphSettings & Required<Omit<GraphSettings, 'savedViews' | 'pinned'>> & {
  pinned: Record<string, [number, number]>;
  savedViews: GraphSavedView[];
};

const clamp = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T =>
  typeof v === 'string' && (options as readonly string[]).includes(v) ? (v as T) : fallback;

/** Fill in and clamp every look & feel option so the renderer never sees a bad value. */
export function resolveGraphSettings(s: GraphSettings): ResolvedGraphSettings {
  const d = GRAPH_STYLE_DEFAULTS;
  const pinned: Record<string, [number, number]> = {};
  if (s.pinned && typeof s.pinned === 'object') {
    for (const [id, pos] of Object.entries(s.pinned)) {
      if (Array.isArray(pos) && pos.length === 2 && pos.every((n) => typeof n === 'number' && Number.isFinite(n))) {
        pinned[id] = [pos[0], pos[1]];
      }
    }
  }
  return {
    ...s,
    nodeShape: oneOf(s.nodeShape, ['circle', 'square', 'diamond', 'hexagon'], d.nodeShape),
    nodeStyle: oneOf(s.nodeStyle, ['auto', 'filled', 'outline', 'ring'], d.nodeStyle),
    nodeBorderWidth: clamp(s.nodeBorderWidth, 0.5, 6, d.nodeBorderWidth),
    nodeOpacity: clamp(s.nodeOpacity, 0.1, 1, d.nodeOpacity),
    linkOpacity: clamp(s.linkOpacity, 0.05, 1, d.linkOpacity),
    sizeByLinks: clamp(s.sizeByLinks, 0, 2, d.sizeByLinks),
    labelSize: clamp(s.labelSize, 8, 20, d.labelSize),
    labelMode: oneOf(s.labelMode, ['zoom', 'always', 'hover', 'never'], d.labelMode),
    labelBackground: typeof s.labelBackground === 'boolean' ? s.labelBackground : d.labelBackground,
    linkStyle: oneOf(s.linkStyle, ['straight', 'curved'], d.linkStyle),
    arrowSize: clamp(s.arrowSize, 0.5, 3, d.arrowSize),
    hoverFocus: clamp(s.hoverFocus, 0, 1, d.hoverFocus),
    highlightDepth: Math.round(clamp(s.highlightDepth, 1, 2, d.highlightDepth)),
    linkPulse: typeof s.linkPulse === 'boolean' ? s.linkPulse : d.linkPulse,
    pulseSpeed: clamp(s.pulseSpeed, 0.2, 3, d.pulseSpeed),
    glow: clamp(s.glow, 0, 1, d.glow),
    animationSpeed: clamp(s.animationSpeed, 0, 2, d.animationSpeed),
    friction: clamp(s.friction, 0.1, 0.7, d.friction),
    groupClustering: clamp(s.groupClustering, 0, 1, d.groupClustering),
    colorBy: oneOf(s.colorBy, ['groups', 'folder', 'none'], d.colorBy),
    showMinimap: typeof s.showMinimap === 'boolean' ? s.showMinimap : d.showMinimap,
    frozen: typeof s.frozen === 'boolean' ? s.frozen : d.frozen,
    pinned,
    savedViews: Array.isArray(s.savedViews) ? s.savedViews.filter((v) => v && typeof v.name === 'string') : [],
  };
}

/** Settings that change which nodes/links exist (need a new query); everything else is visual. */
export function graphDataKey(s: GraphSettings): string {
  return JSON.stringify([
    s.searchQuery,
    s.showTags,
    s.showAttachments,
    s.showOrphans,
    s.showUnresolved,
    s.localDepth,
    s.localIncludeIncoming,
    s.localIncludeOutgoing,
    s.groups,
  ]);
}

export interface GraphPhysicsPreset {
  id: string;
  label: string;
  hint: string;
  values: Partial<GraphSettings>;
}

export const GRAPH_PHYSICS_PRESETS: GraphPhysicsPreset[] = [
  {
    id: 'calm',
    label: 'Calm',
    hint: 'Slow, gentle, settles quickly',
    values: { centerStrength: 0.14, repelStrength: 200, linkDistance: 110, friction: 0.5, animationSpeed: 0.4, groupClustering: 0 },
  },
  {
    id: 'balanced',
    label: 'Balanced',
    hint: 'The default feel',
    values: { centerStrength: 0.18, repelStrength: 240, linkDistance: 95, friction: 0.28, animationSpeed: 1, groupClustering: 0 },
  },
  {
    id: 'lively',
    label: 'Lively',
    hint: 'Bouncy and floaty',
    values: { centerStrength: 0.2, repelStrength: 330, linkDistance: 100, friction: 0.16, animationSpeed: 1.7, groupClustering: 0 },
  },
  {
    id: 'clusters',
    label: 'Tight clusters',
    hint: 'Groups gather into islands',
    values: { centerStrength: 0.3, repelStrength: 150, linkDistance: 60, friction: 0.32, animationSpeed: 0.8, groupClustering: 0.65 },
  },
  {
    id: 'spread',
    label: 'Spread out',
    hint: 'Lots of room for big vaults',
    values: { centerStrength: 0.07, repelStrength: 620, linkDistance: 185, friction: 0.3, animationSpeed: 0.8, groupClustering: 0 },
  },
];

/** Everything a saved view captures (not pinned positions or the list of views itself). */
const VIEW_EXCLUDED: Array<keyof GraphSettings> = ['pinned', 'savedViews'];

export function captureGraphView(s: GraphSettings, name: string, id = `view-${Date.now().toString(36)}`): GraphSavedView {
  const settings: Partial<GraphSettings> = {};
  for (const [k, v] of Object.entries(s) as Array<[keyof GraphSettings, unknown]>) {
    if (!VIEW_EXCLUDED.includes(k)) (settings as Record<string, unknown>)[k] = structuredClone(v);
  }
  return { id, name: name.trim().slice(0, 60) || 'View', settings };
}

export function applyGraphView(s: GraphSettings, view: GraphSavedView): GraphSettings {
  const next: GraphSettings = { ...s };
  for (const [k, v] of Object.entries(view.settings) as Array<[keyof GraphSettings, unknown]>) {
    if (!VIEW_EXCLUDED.includes(k)) (next as unknown as Record<string, unknown>)[k] = structuredClone(v);
  }
  return next;
}

/** Stable colour per top-level folder, for "colour by folder". */
export function folderColor(path: string | undefined, palette: readonly string[]): string | null {
  if (!path || !path.includes('/')) return null;
  const top = path.split('/')[0];
  let h = 0;
  for (let i = 0; i < top.length; i++) h = (h * 31 + top.charCodeAt(i)) | 0;
  return palette[Math.abs(h) % palette.length];
}
