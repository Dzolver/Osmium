import type { AppearanceSettings, ThemeColors, ThemePreset, ThemeSettings } from './types';

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'osmium-slate',
    name: 'Osmium Slate (Dark)',
    mode: 'dark',
    colors: {
      bgPrimary: '#181A1F',
      bgEditor: '#1B1E24',
      bgElevated: '#20242C',
      bgSurface: '#232730',
      bgHover: '#2A2F3A',
      bgActive: '#303644',
      textPrimary: '#C8CDD6',
      textSecondary: '#8B92A0',
      textMuted: '#636A78',
      borderSubtle: '#2E3440',
      borderStrong: '#3B4252',
      accentTeal: '#5E9EA0',
      accentBlue: '#6B8CAE',
      accentAmber: '#C49A6C',
      accentSage: '#7A9E7E',
      accentRose: '#B06E78',
      accentPlum: '#967BB6',
      cursorColor: '#7CE0E3',
    },
  },
  {
    id: 'obsidian-midnight',
    name: 'Obsidian Midnight (Dark)',
    mode: 'dark',
    colors: {
      bgPrimary: '#14161B',
      bgEditor: '#171920',
      bgElevated: '#1C1F27',
      bgSurface: '#222631',
      bgHover: '#292E3B',
      bgActive: '#313849',
      textPrimary: '#D1D6E0',
      textSecondary: '#8E96A6',
      textMuted: '#616878',
      borderSubtle: '#2A2F3C',
      borderStrong: '#3A4154',
      accentTeal: '#7B8CDE',
      accentBlue: '#6B93C4',
      accentAmber: '#C8A06E',
      accentSage: '#7DA688',
      accentRose: '#B87280',
      accentPlum: '#A082C4',
      cursorColor: '#E8EDF5',
    },
  },
  {
    id: 'nordic-frost',
    name: 'Nordic Frost (Dark)',
    mode: 'dark',
    colors: {
      bgPrimary: '#242933',
      bgEditor: '#272C37',
      bgElevated: '#2E3440',
      bgSurface: '#343B48',
      bgHover: '#3B4252',
      bgActive: '#434C5E',
      textPrimary: '#D8DEE9',
      textSecondary: '#A5B0C2',
      textMuted: '#7B869B',
      borderSubtle: '#3B4252',
      borderStrong: '#4C566A',
      accentTeal: '#88C0D0',
      accentBlue: '#81A1C1',
      accentAmber: '#EBCB8B',
      accentSage: '#A3BE8C',
      accentRose: '#BF616A',
      accentPlum: '#B48EAD',
      cursorColor: '#88C0D0',
    },
  },
  {
    id: 'warm-charcoal',
    name: 'Warm Charcoal (Dark)',
    mode: 'dark',
    colors: {
      bgPrimary: '#1D2021',
      bgEditor: '#222526',
      bgElevated: '#282828',
      bgSurface: '#302E2C',
      bgHover: '#3A3734',
      bgActive: '#45403B',
      textPrimary: '#DDD2BC',
      textSecondary: '#A89984',
      textMuted: '#7C6F64',
      borderSubtle: '#383431',
      borderStrong: '#504945',
      accentTeal: '#83A598',
      accentBlue: '#7FA2AC',
      accentAmber: '#D79921',
      accentSage: '#98971A',
      accentRose: '#CC6666',
      accentPlum: '#B16286',
      cursorColor: '#F2C97D',
    },
  },
  {
    id: 'vellum-paper',
    name: 'Vellum Paper (Light)',
    mode: 'light',
    colors: {
      bgPrimary: '#EAE5DA',
      bgEditor: '#F4F1EA',
      bgElevated: '#ECE7DD',
      bgSurface: '#E3DDD1',
      bgHover: '#DBD4C6',
      bgActive: '#D2C9B8',
      textPrimary: '#2B2F36',
      textSecondary: '#585F6B',
      textMuted: '#808794',
      borderSubtle: '#D6CFC1',
      borderStrong: '#BFB6A6',
      accentTeal: '#2F7679',
      accentBlue: '#3F658E',
      accentAmber: '#9E6E35',
      accentSage: '#4D7852',
      accentRose: '#9E4C58',
      accentPlum: '#6E528E',
      cursorColor: '#1E2430',
    },
  },
  {
    id: 'daylight-mist',
    name: 'Daylight Mist (Light)',
    mode: 'light',
    colors: {
      bgPrimary: '#E8ECF2',
      bgEditor: '#F5F7FA',
      bgElevated: '#EDF0F5',
      bgSurface: '#E3E7EE',
      bgHover: '#D8DEE8',
      bgActive: '#CCD4E2',
      textPrimary: '#222834',
      textSecondary: '#545E70',
      textMuted: '#7D8799',
      borderSubtle: '#D3DAE6',
      borderStrong: '#BAC4D4',
      accentTeal: '#2E7D82',
      accentBlue: '#436999',
      accentAmber: '#A47138',
      accentSage: '#4E7D58',
      accentRose: '#A34F5D',
      accentPlum: '#725696',
      cursorColor: '#1D5E63',
    },
  },
  {
    id: 'solarized-parchment',
    name: 'Solarized Parchment (Light)',
    mode: 'light',
    colors: {
      bgPrimary: '#EEE8D5',
      bgEditor: '#FDF6E3',
      bgElevated: '#F2ECDB',
      bgSurface: '#E8E1CE',
      bgHover: '#DFD7C2',
      bgActive: '#D5CCB5',
      textPrimary: '#3D4D54',
      textSecondary: '#657B83',
      textMuted: '#8A9A9E',
      borderSubtle: '#DDD5C0',
      borderStrong: '#C8BEA6',
      accentTeal: '#2AA198',
      accentBlue: '#268BD2',
      accentAmber: '#B58900',
      accentSage: '#6C8B22',
      accentRose: '#CB4B16',
      accentPlum: '#6C71C4',
      cursorColor: '#073642',
    },
  },
];

export const DEFAULT_THEME_SETTINGS: ThemeSettings = {
  presetId: 'osmium-slate',
  customColors: {},
};

export const GLASS_GRADIENT_PRESETS: Array<{ id: string; name: string; colors: [string, string, string] }> = [
  { id: 'aurora', name: 'Aurora', colors: ['#2E8C8F', '#5B4BB7', '#1F6FB2'] },
  { id: 'ember', name: 'Ember', colors: ['#C4572E', '#8E2F56', '#D19A3A'] },
  { id: 'ocean', name: 'Deep Ocean', colors: ['#1C5D8C', '#147A73', '#3A3F9E'] },
  { id: 'forest', name: 'Old Forest', colors: ['#3F7A45', '#1F5E5A', '#8A7A2E'] },
  { id: 'twilight', name: 'Twilight', colors: ['#7A4BB0', '#C2557E', '#3D4FA8'] },
  { id: 'mono', name: 'Moonstone', colors: ['#6B7280', '#9CA3AF', '#4B5563'] },
];

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  style: 'flat',
  glassColors: GLASS_GRADIENT_PRESETS[0].colors,
  glassBlur: 36,
  glassOpacity: 0.55,
  glassAnimate: true,
};

/** E-ink: paper white, ink black, greys only — like an electronic-paper display. */
export const EINK_COLORS: ThemeColors = {
  bgPrimary: '#ECECE6',
  bgEditor: '#F4F4EF',
  bgElevated: '#E6E6DF',
  bgSurface: '#DEDED7',
  bgHover: '#D2D2CB',
  bgActive: '#C4C4BC',
  textPrimary: '#111111',
  textSecondary: '#3B3B3B',
  textMuted: '#6A6A66',
  borderSubtle: '#9A9A93',
  borderStrong: '#2B2B2B',
  accentTeal: '#111111',
  accentBlue: '#2B2B2B',
  accentAmber: '#3B3B3B',
  accentSage: '#4A4A4A',
  accentRose: '#2B2B2B',
  accentPlum: '#3B3B3B',
  cursorColor: '#000000',
};

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

const HEX = /^#[0-9a-fA-F]{6}$/;

export function resolveAppearance(raw?: Partial<AppearanceSettings>): AppearanceSettings {
  const style = raw?.style === 'glass' || raw?.style === 'eink' ? raw.style : 'flat';
  const colors = Array.isArray(raw?.glassColors) && raw!.glassColors.length === 3 && raw!.glassColors.every((c) => typeof c === 'string' && HEX.test(c))
    ? (raw!.glassColors as [string, string, string])
    : DEFAULT_APPEARANCE.glassColors;
  return {
    style,
    glassColors: colors,
    glassBlur: clampNum(raw?.glassBlur, 0, 60, DEFAULT_APPEARANCE.glassBlur),
    glassOpacity: clampNum(raw?.glassOpacity, 0.2, 0.95, DEFAULT_APPEARANCE.glassOpacity),
    glassAnimate: raw?.glassAnimate !== false,
  };
}

export function resolveTheme(settings?: ThemeSettings): {
  preset: ThemePreset;
  mode: 'dark' | 'light';
  colors: ThemeColors;
  appearance: AppearanceSettings;
} {
  const preset =
    THEME_PRESETS.find((p) => p.id === settings?.presetId) ?? THEME_PRESETS[0];
  const appearance = resolveAppearance(settings?.appearance);
  if (appearance.style === 'eink') {
    return { preset, mode: 'light', colors: { ...EINK_COLORS }, appearance };
  }
  const colors: ThemeColors = {
    ...preset.colors,
    ...(settings?.customColors ?? {}),
  };
  return { preset, mode: preset.mode, colors, appearance };
}
