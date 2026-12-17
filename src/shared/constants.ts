import type { GraphSettings, SyncPreferences, VaultConfig, AttachmentCategory } from './types';

export const GITHUB_REPO_OWNER = 'Dzolver';
export const GITHUB_REPO_NAME = 'Osmium';
export const GITHUB_REPO_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}`;
export const GITHUB_RELEASES_DOWNLOAD_URL = `${GITHUB_REPO_URL}/releases/latest/download`;
export const GITHUB_RAW_UPDATES_URL = `https://raw.githubusercontent.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/main/updates`;

export const DEFAULT_SYNC_PREFERENCES: SyncPreferences = {
  excludePatterns: [],
  syncAttachments: true,
  syncPreferences: true,
  maxAttachmentSizeMb: 25,
};

export const LOW_CONTRAST_PALETTE = {
  bgPrimary: '#181A1F',
  bgElevated: '#20242C',
  bgSurface: '#232730',
  bgHover: '#2A2F3A',
  bgActive: '#303644',
  textPrimary: '#C8CDD6',
  textSecondary: '#8B92A0',
  textMuted: '#636A78',
  borderSubtle: '#2E3440',
  accentTeal: '#5E9EA0',
  accentBlue: '#6B8CAE',
  accentAmber: '#C49A6C',
  accentSage: '#7A9E7E',
  accentRose: '#B06E78',
  accentPlum: '#967BB6',
} as const;

export const GRAPH_MUTED_SWATCHES = [
  '#5E9EA0', // Muted Teal
  '#6B8CAE', // Slate Blue
  '#C49A6C', // Soft Amber
  '#7A9E7E', // Muted Sage
  '#B06E78', // Dusty Rose
  '#967BB6', // Soft Plum
  '#B58E7E', // Warm Terracotta
  '#7FA6B8', // Mist Cyan
] as const;

export const CANVAS_CARD_COLORS: Record<string, { border: string; bg: string; label: string }> = {
  default: { border: '#2E3440', bg: '#20242C', label: 'Slate' },
  teal: { border: '#4A7C7E', bg: '#1D292C', label: 'Teal' },
  blue: { border: '#546E8A', bg: '#1E2530', label: 'Blue' },
  amber: { border: '#8F714F', bg: '#28231D', label: 'Amber' },
  sage: { border: '#5B785E', bg: '#1E2620', label: 'Sage' },
  rose: { border: '#85535B', bg: '#291E21', label: 'Rose' },
  plum: { border: '#715D8A', bg: '#231E2B', label: 'Plum' },
};

export const KANBAN_CARD_COLORS = CANVAS_CARD_COLORS;

export const DEFAULT_GRAPH_SETTINGS: GraphSettings = {
  searchQuery: '',
  showTags: false,
  showAttachments: false,
  showOrphans: true,
  showUnresolved: true,
  showArrows: false,
  centerStrength: 0.18,
  repelStrength: 240,
  linkDistance: 95,
  linkThickness: 1.25,
  nodeSize: 6.5,
  textFadeThreshold: 0.75,
  nodeColor: '#6B8CAE',
  edgeColor: '#3B4252',
  unresolvedColor: '#685966',
  tagColor: '#7A9E7E',
  attachmentColor: '#C49A6C',
  localDepth: 1,
  localIncludeIncoming: true,
  localIncludeOutgoing: true,
  groups: [
    {
      id: 'grp-character',
      query: 'tag:#character',
      color: '#5E9EA0',
      enabled: true,
    },
    {
      id: 'grp-location',
      query: 'tag:#location',
      color: '#7A9E7E',
      enabled: true,
    },
    {
      id: 'grp-faction',
      query: 'tag:#faction',
      color: '#C49A6C',
      enabled: true,
    },
    {
      id: 'grp-lore',
      query: 'tag:#lore',
      color: '#967BB6',
      enabled: true,
    },
  ],
};

export function createDefaultVaultConfig(name: string): VaultConfig {
  return {
    name,
    graph: {
      ...DEFAULT_GRAPH_SETTINGS,
      groups: DEFAULT_GRAPH_SETTINGS.groups.map((g) => ({ ...g })),
    },
    starredPaths: [],
    lastOpenTabs: [],
    activeTabPath: null,
    syncPrefs: {
      ...DEFAULT_SYNC_PREFERENCES,
      excludePatterns: [],
    },
  };
}

export const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.bmp',
  '.avif',
]);

export const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.webm']);

export const PDF_EXTENSIONS = new Set(['.pdf']);

export function classifyAttachment(ext: string): AttachmentCategory {
  const lower = ext.toLowerCase();
  if (IMAGE_EXTENSIONS.has(lower)) return 'image';
  if (AUDIO_EXTENSIONS.has(lower)) return 'audio';
  if (PDF_EXTENSIONS.has(lower)) return 'pdf';
  return 'other';
}

export function normalizeVaultPath(p: string): string {
  return p
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/');
}

export function getPosixDirname(p: string): string {
  const norm = normalizeVaultPath(p);
  const idx = norm.lastIndexOf('/');
  return idx === -1 ? '' : norm.slice(0, idx);
}

export function getPosixBasename(p: string): string {
  const norm = normalizeVaultPath(p);
  const idx = norm.lastIndexOf('/');
  return idx === -1 ? norm : norm.slice(idx + 1);
}

export function stripMdExtension(nameOrPath: string): string {
  return nameOrPath.toLowerCase().endsWith('.md')
    ? nameOrPath.slice(0, -3)
    : nameOrPath;
}

export function slugifyHeading(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-');
}
