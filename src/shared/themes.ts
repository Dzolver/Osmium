import type { AppearanceSettings, ThemeColors, ThemePreset, ThemeSettings } from './types';

export const THEME_PRESETS: ThemePreset[] = [
  // The default pair (0.16): true black and white, with color kept for links and kinds of notes.
  // The first one keeps the id of the old default, so everyone who never picked a theme gets it.
  {
    id: 'osmium-slate',
    name: 'Nebulore Black (Dark)',
    mode: 'dark',
    colors: {
      bgPrimary: '#000000',
      bgEditor: '#161617',
      bgElevated: '#1F1F21',
      bgSurface: '#1C1C1E',
      bgHover: '#2A2A2D',
      bgActive: '#37373B',
      textPrimary: '#F5F5F7',
      textSecondary: '#A9A9AE',
      textMuted: '#929297',
      borderSubtle: '#2A2A2D',
      borderStrong: '#4A4A4F',
      accentTeal: '#9CC4EE',
      accentBlue: '#7FA8D6',
      accentAmber: '#E0A458',
      accentSage: '#7FBF8E',
      accentRose: '#EC7F8B',
      accentPlum: '#A99BF0',
      cursorColor: '#F5F5F7',
    },
  },
  {
    id: 'osmium-white',
    name: 'Nebulore White (Light)',
    mode: 'light',
    colors: {
      bgPrimary: '#F5F5F7',
      bgEditor: '#FFFFFF',
      bgElevated: '#FFFFFF',
      bgSurface: '#F2F2F4',
      bgHover: '#E9E9EC',
      bgActive: '#DCDCE0',
      textPrimary: '#1D1D1F',
      textSecondary: '#515154',
      textMuted: '#66666B',
      borderSubtle: '#E2E2E6',
      borderStrong: '#BDBDC3',
      accentTeal: '#1F5F9E',
      accentBlue: '#3A6EA5',
      accentAmber: '#8A5208',
      accentSage: '#2B7345',
      accentRose: '#B92F3E',
      accentPlum: '#5F4BB8',
      cursorColor: '#1D1D1F',
    },
  },
  {
    id: 'slate-classic',
    name: 'Slate (Dark)',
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
    id: 'midnight',
    name: 'Midnight (Dark)',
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
  // Color-blind safe themes (0.14). The accents were chosen by simulating each kind of color vision
  // and keeping every pair well apart (tests/colorVision.test.ts checks this). Accent keys keep
  // their names, but the hues differ: "sage" and "rose" also differ in lightness, for example.
  {
    id: 'colorblind-red-green-dark',
    name: 'Red-Green Safe (Dark)',
    mode: 'dark',
    colorVision: 'red-green',
    colors: {
      bgPrimary: '#15181D',
      bgEditor: '#1A1D23',
      bgElevated: '#1F232B',
      bgSurface: '#232833',
      bgHover: '#292F39',
      bgActive: '#354052',
      textPrimary: '#E6EAF1',
      textSecondary: '#B4BCCA',
      textMuted: '#919BAC',
      borderSubtle: '#343B49',
      borderStrong: '#5A6579',
      accentTeal: '#63A48C',
      accentBlue: '#8FDCFF',
      accentAmber: '#FFDF23',
      accentSage: '#D2FFBC',
      accentRose: '#D1883B',
      accentPlum: '#A680FF',
      cursorColor: '#FFDF23',
    },
  },
  {
    id: 'colorblind-red-green-light',
    name: 'Red-Green Safe (Light)',
    mode: 'light',
    colorVision: 'red-green',
    colors: {
      bgPrimary: '#E9EDF3',
      bgEditor: '#F6F8FB',
      bgElevated: '#EEF1F6',
      bgSurface: '#E7EBF2',
      bgHover: '#E3E8F0',
      bgActive: '#CBD6E6',
      textPrimary: '#161B24',
      textSecondary: '#3E4859',
      textMuted: '#566073',
      borderSubtle: '#C6CEDB',
      borderStrong: '#8793A6',
      accentTeal: '#054158',
      accentBlue: '#0555F6',
      accentAmber: '#9F5400',
      accentSage: '#346F58',
      accentRose: '#650100',
      accentPlum: '#7D4EB4',
      cursorColor: '#0555F6',
    },
  },
  {
    id: 'colorblind-blue-yellow-dark',
    name: 'Blue-Yellow Safe (Dark)',
    mode: 'dark',
    colorVision: 'blue-yellow',
    colors: {
      bgPrimary: '#15181D',
      bgEditor: '#1A1D23',
      bgElevated: '#1F232B',
      bgSurface: '#232833',
      bgHover: '#292F39',
      bgActive: '#354052',
      textPrimary: '#E6EAF1',
      textSecondary: '#B4BCCA',
      textMuted: '#919BAC',
      borderSubtle: '#343B49',
      borderStrong: '#5A6579',
      accentTeal: '#DAFFF5',
      accentBlue: '#758FFF',
      accentAmber: '#FBD858',
      accentSage: '#53F87E',
      accentRose: '#FF6352',
      accentPlum: '#DF64EB',
      cursorColor: '#DAFFF5',
    },
  },
  {
    id: 'colorblind-blue-yellow-light',
    name: 'Blue-Yellow Safe (Light)',
    mode: 'light',
    colorVision: 'blue-yellow',
    colors: {
      bgPrimary: '#E9EDF3',
      bgEditor: '#F6F8FB',
      bgElevated: '#EEF1F6',
      bgSurface: '#E7EBF2',
      bgHover: '#E3E8F0',
      bgActive: '#CBD6E6',
      textPrimary: '#161B24',
      textSecondary: '#3E4859',
      textMuted: '#566073',
      borderSubtle: '#C6CEDB',
      borderStrong: '#8793A6',
      accentTeal: '#00453C',
      accentBlue: '#245AE8',
      accentAmber: '#783900',
      accentSage: '#696726',
      accentRose: '#D10000',
      accentPlum: '#C30087',
      cursorColor: '#D10000',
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
  motion: true,
  colorLogo: false,
  einkBrightness: 0.55, // same as EINK_DEFAULT_BRIGHTNESS (declared below)
};

/** E-ink: warm grey paper, near-black ink, greys only — like an electronic-paper display. */
export const EINK_DEFAULT_BRIGHTNESS = 0.55;

function hslHex(h: number, sat: number, light: number): string {
  const s = sat / 100;
  const l = Math.min(1, Math.max(0, light / 100));
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const hex = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0');
  return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`.toUpperCase();
}

/**
 * E-ink palette: warm grey "paper" whose brightness the user chooses, with near-black ink. At
 * 1.0 the paper is almost white; the default is a much dimmer, glare-free grey. Ink stays dark
 * enough for strong contrast at every brightness (lowest paper lightness 52%).
 */
function relLum(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [relLum(a), relLum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

export function einkColors(brightness = EINK_DEFAULT_BRIGHTNESS): ThemeColors {
  const b = Math.min(1, Math.max(0.45, brightness));
  const paper = 30 + 62 * b; // lightness %: 51.7 (0.35) … 92 (1.0)
  const p = (delta: number) => hslHex(45, 9, paper + delta);
  // The lightest ink that still reaches `target` contrast on the darkest panel colour it is used
  // on, so muted text stays readable (WCAG AA 4.5:1) even on the dimmest paper.
  const darkestPanel = p(-8);
  const ink = (target: number, maxLight: number) => {
    for (let l = maxLight; l > 0; l -= 1) {
      const c = hslHex(40, 6, l);
      if (contrastRatio(c, darkestPanel) >= target) return c;
    }
    return '#000000';
  };
  const primary = ink(7, 10);
  const secondary = ink(6, 24);
  const muted = ink(4.5, 40);
  return {
    bgPrimary: p(-3),
    bgEditor: p(0),
    bgElevated: p(-5),
    bgSurface: p(-8),
    bgHover: p(-12),
    bgActive: p(-17),
    textPrimary: primary,
    textSecondary: secondary,
    textMuted: muted,
    borderSubtle: p(-24),
    borderStrong: primary,
    accentTeal: primary,
    accentBlue: secondary,
    accentAmber: secondary,
    accentSage: muted,
    accentRose: secondary,
    accentPlum: muted,
    cursorColor: primary,
  };
}

/** @deprecated kept for callers that want the default e-ink palette */
export const EINK_COLORS: ThemeColors = einkColors();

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
    motion: raw?.motion !== false,
    colorLogo: raw?.colorLogo === true,
    einkBrightness: clampNum(raw?.einkBrightness, 0.45, 1, EINK_DEFAULT_BRIGHTNESS),
  };
}

/** Names that themes had before, so that a chosen theme stays chosen (0.37.1). */
const RENAMED: Record<string, string> = { 'obsidian-midnight': 'midnight' };
export const currentPresetId = (id: string): string => (Object.hasOwn(RENAMED, id) ? RENAMED[id] : id);
export function currentTheme(theme: ThemeSettings): ThemeSettings {
  const presetId = typeof theme.presetId === 'string' ? currentPresetId(theme.presetId) : theme.presetId;
  return presetId === theme.presetId ? theme : { ...theme, presetId };
}

export function resolveTheme(settings?: ThemeSettings): {
  preset: ThemePreset;
  mode: 'dark' | 'light';
  colors: ThemeColors;
  appearance: AppearanceSettings;
} {
  const preset =
    THEME_PRESETS.find((p) => settings?.presetId && p.id === currentPresetId(settings.presetId)) ?? THEME_PRESETS[0];
  const appearance = resolveAppearance(settings?.appearance);
  if (appearance.style === 'eink') {
    return { preset, mode: 'light', colors: einkColors(appearance.einkBrightness), appearance };
  }
  const colors: ThemeColors = {
    ...preset.colors,
    ...(settings?.customColors ?? {}),
  };
  return { preset, mode: preset.mode, colors, appearance };
}

/** True when the chosen theme is one of the color-blind safe ones (and e-ink isn't covering it). */
export function isColorSafeTheme(settings?: ThemeSettings): boolean {
  const { preset, appearance } = resolveTheme(settings);
  return Boolean(preset.colorVision) && appearance.style !== 'eink';
}
