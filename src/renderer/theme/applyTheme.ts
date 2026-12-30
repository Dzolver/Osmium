import { setColorVision } from '../../shared/colorVision';
import { resolveAppearance } from '../../shared/themes';
import type { AppearanceSettings, ThemeColors, ThemePreset } from '../../shared/types';

const VAR_NAMES: Record<keyof ThemeColors, string> = {
  bgPrimary: '--bg-primary',
  bgEditor: '--bg-editor',
  bgElevated: '--bg-elevated',
  bgSurface: '--bg-surface',
  bgHover: '--bg-hover',
  bgActive: '--bg-active',
  textPrimary: '--text-primary',
  textSecondary: '--text-secondary',
  textMuted: '--text-muted',
  borderSubtle: '--border-subtle',
  borderStrong: '--border-strong',
  accentTeal: '--accent-teal',
  accentBlue: '--accent-blue',
  accentAmber: '--accent-amber',
  accentSage: '--accent-sage',
  accentRose: '--accent-rose',
  accentPlum: '--accent-plum',
  cursorColor: '--cursor-color',
};

const HEX = /^#[0-9a-fA-F]{3,8}$/;

/** Bright enough that shadows, not lighter surfaces, have to show depth. */
function isLight(hex: string | undefined): boolean {
  if (!hex || !/^#[0-9a-f]{6}/i.test(hex)) return false;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 140;
}

/**
 * Apply colours + appearance (flat / frosted glass / e-ink) to the document. Used both at boot
 * (from the theme the main process passes in the URL) and whenever settings change.
 */
export function applyThemeToDocument(
  colors: Partial<ThemeColors>,
  appearance: AppearanceSettings,
  preset?: Pick<ThemePreset, 'colorVision' | 'mode'>
): void {
  const root = document.documentElement;
  // Color-blind safe themes: also swaps Nebulore's saved palette colors (graph groups, swatches) and
  // turns on cues that don't rely on color (underlined links).
  const vision = appearance.style === 'eink' ? undefined : preset?.colorVision;
  setColorVision(vision ?? null, preset?.mode ?? 'dark');
  if (vision) root.dataset.colorVision = `${vision}-${preset!.mode}`;
  else delete root.dataset.colorVision;
  for (const [key, cssVar] of Object.entries(VAR_NAMES) as Array<[keyof ThemeColors, string]>) {
    const v = colors[key];
    if (typeof v === 'string' && HEX.test(v)) root.style.setProperty(cssVar, v);
  }
  root.dataset.appearance = appearance.style;
  root.dataset.motion = appearance.motion && appearance.style !== 'eink' ? 'on' : 'off';
  root.dataset.logo = appearance.colorLogo && appearance.style !== 'eink' ? 'color' : 'mono';
  // Shadows and native controls follow how bright the page is, custom colors included.
  root.dataset.mode = isLight(colors.bgEditor) ? 'light' : 'dark';
  root.dataset.glassAnimate = String(appearance.glassAnimate);
  const [g1, g2, g3] = appearance.glassColors;
  root.style.setProperty('--glass-1', g1);
  root.style.setProperty('--glass-2', g2);
  root.style.setProperty('--glass-3', g3);
  root.style.setProperty('--glass-blur', `${appearance.glassBlur}px`);
  root.style.setProperty('--glass-alpha', `${Math.round(appearance.glassOpacity * 100)}%`);
  root.style.setProperty('--glass-alpha-strong', `${Math.round(Math.min(0.97, appearance.glassOpacity + 0.25) * 100)}%`);
  // Menus and popups float over busy content, so they stay nearly opaque at any panel opacity.
  root.style.setProperty('--glass-alpha-menu', `${Math.round(Math.max(0.9, Math.min(0.97, appearance.glassOpacity + 0.3)) * 100)}%`);
}

/** Read the theme the main process put in the page URL (?theme=…) and apply it immediately. */
export function applyBootTheme(): void {
  try {
    const raw = new URLSearchParams(window.location.search).get('theme');
    if (!raw) return;
    const parsed = JSON.parse(raw) as { a?: Partial<AppearanceSettings>; c?: Partial<ThemeColors> };
    applyThemeToDocument(parsed.c ?? {}, resolveAppearance(parsed.a));
  } catch {
    // Fall back to the stylesheet defaults.
  }
}
