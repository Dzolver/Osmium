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
  // Color-blind safe themes: also swaps Osmium's saved palette colors (graph groups, swatches) and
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
