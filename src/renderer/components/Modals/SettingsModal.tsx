import React from 'react';
import { CalendarClock, Check, Minus, Moon, Plus, Puzzle, RotateCcw, Settings2, Sun, X } from 'lucide-react';
import { McpPluginPanel } from '../Plugins/McpPluginPanel';
import soulRenderMark from '../../assets/soulrender-mark.svg';
import { FontPicker } from '../Common/FontPicker';
import { UpdatePanel } from '../Common/UpdatePanel';
import { AppearanceSection } from './AppearanceSection';
import { DEFAULT_EDITOR_FONT_ID, type FontOption } from '../../../shared/fonts';
import { resolveTheme, THEME_PRESETS } from '../../../shared/themes';
import { DEFAULT_UI_SCALE, stepUiScale, UI_SCALE_MAX, UI_SCALE_MIN } from '../../../shared/uiScale';
import type { ParsedNote, ThemeColors, ThemePreset, ThemeSettings, UpdaterStatus, VaultChronologySettings, VaultSnapshot } from '../../../shared/types';
import type { ChronologyIndex } from '../../../shared/chronology/chronology';
import { TimelineSetupPanel } from '../Chronology/TimelineSetupPanel';

interface SettingsModalProps {
  themeSettings: ThemeSettings;
  editorZoom: number;
  graphNodeHoverPreview: boolean;
  updateFeedUrl: string;
  updaterStatus: UpdaterStatus;
  onUpdateTheme: (next: ThemeSettings) => void;
  onUpdateZoom: (nextZoom: number) => void;
  onUpdateHoverPreview: (enabled: boolean) => void;
  uiScale: number;
  onUpdateUiScale: (next: number) => void;
  onUpdateFeedUrl: (nextUrl: string) => void;
  onShowReleaseNotes: () => void;
  onClose: () => void;
  onToast?: (msg: string) => void;
  editorFont: FontOption;
  onUpdateEditorFont: (fontId: string) => void;
  /** Settings → Chronology (needs an open vault). */
  chronology?: {
    index: ChronologyIndex;
    notes: Record<string, ParsedNote>;
    settings: VaultChronologySettings | undefined;
    readOnly: boolean;
    onOpenNote: (path: string) => void;
    onSnapshot?: (snapshot: VaultSnapshot) => void;
  };
}

const COLOR_FIELDS: Array<{ key: keyof ThemeColors; label: string }> = [
  { key: 'bgPrimary', label: 'Primary Background' },
  { key: 'bgEditor', label: 'Editor Canvas' },
  { key: 'bgElevated', label: 'Sidebars & Panels' },
  { key: 'textPrimary', label: 'Primary Text' },
  { key: 'textSecondary', label: 'Secondary Text' },
  { key: 'borderSubtle', label: 'Borders & Dividers' },
  { key: 'accentTeal', label: 'Primary Accent' },
  { key: 'cursorColor', label: 'Text Cursor (Caret)' },
];

const ThemeGrid: React.FC<{
  presets: ThemePreset[];
  selectedId: string;
  onPick: (id: string) => void;
  hint?: (p: ThemePreset) => string;
}> = ({ presets, selectedId, onPick, hint }) => (
  <div className="theme-grid">
    {presets.map((p) => {
      const isSelected = p.id === selectedId;
      const swatches = p.colorVision
        ? [p.colors.accentTeal, p.colors.accentBlue, p.colors.accentAmber, p.colors.accentSage, p.colors.accentRose, p.colors.accentPlum]
        : [p.colors.bgPrimary, p.colors.bgEditor, p.colors.textPrimary, p.colors.accentTeal, p.colors.cursorColor];
      return (
        <button
          key={p.id}
          className={`theme-card ${isSelected ? 'active' : ''}`}
          aria-pressed={isSelected}
          onClick={() => onPick(p.id)}
        >
          {p.mode === 'dark' ? <Moon size={14} color="var(--text-secondary)" /> : <Sun size={14} color="var(--text-secondary)" />}
          <span className="theme-card-text">
            <span className="theme-card-name">{p.name}</span>
            {hint && <span className="theme-card-hint">{hint(p)}</span>}
            <span className="theme-card-swatches" style={{ background: p.colors.bgEditor }}>
              {swatches.map((c, i) => (
                <span key={i} style={{ background: c }} />
              ))}
            </span>
          </span>
          {isSelected && <Check size={15} color="var(--accent-teal)" />}
        </button>
      );
    })}
  </div>
);

export const SettingsModal: React.FC<SettingsModalProps> = ({
  themeSettings,
  editorZoom,
  graphNodeHoverPreview,
  updateFeedUrl,
  updaterStatus,
  onUpdateTheme,
  onUpdateZoom,
  onUpdateHoverPreview,
  onUpdateFeedUrl,
  onShowReleaseNotes,
  onClose,
  onToast,
  editorFont,
  onUpdateEditorFont,
  uiScale,
  onUpdateUiScale,
  chronology,
}) => {
  const { preset, colors } = resolveTheme(themeSettings);
  const [tab, setTab] = React.useState<'general' | 'plugins' | 'chronology'>('general');
  // Changing the update source requires a native confirmation, so commit on Enter/blur only.

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: 640, maxHeight: '82vh', display: 'flex', flexDirection: 'column' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{ fontSize: 16, fontWeight: 600 }}>Osmium Settings</div>
            <div className="settings-tabs" role="tablist">
              <button role="tab" aria-selected={tab === 'general'} className={tab === 'general' ? 'active' : ''} onClick={() => setTab('general')}>
                <Settings2 size={13} /> General
              </button>
              <button role="tab" aria-selected={tab === 'plugins'} className={tab === 'plugins' ? 'active' : ''} onClick={() => setTab('plugins')}>
                <Puzzle size={13} /> Plugins
              </button>
              {chronology && (
                <button role="tab" aria-selected={tab === 'chronology'} className={tab === 'chronology' ? 'active' : ''} onClick={() => setTab('chronology')}>
                  <CalendarClock size={13} /> Chronology
                </button>
              )}
            </div>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            padding: 18,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 20,
          }}
        >
          {tab === 'chronology' && chronology ? (
            <TimelineSetupPanel
              index={chronology.index}
              notes={chronology.notes}
              chronology={chronology.settings}
              readOnly={chronology.readOnly}
              onOpenNote={chronology.onOpenNote}
              onSnapshot={chronology.onSnapshot}
              onToast={(m) => onToast?.(m)}
            />
          ) : tab === 'plugins' ? (
            <McpPluginPanel onToast={onToast} />
          ) : (
          <>
          <section>
            <div className="settings-label">Interface size</div>
            <div className="ui-scale-row">
              <button
                className="low-btn"
                aria-label="Smaller interface"
                disabled={uiScale <= UI_SCALE_MIN}
                onClick={() => onUpdateUiScale(stepUiScale(uiScale, -1))}
              >
                <Minus size={14} />
              </button>
              <output className="ui-scale-value" aria-live="polite">
                {Math.round(uiScale * 100)}%
              </output>
              <button
                className="low-btn"
                aria-label="Bigger interface"
                disabled={uiScale >= UI_SCALE_MAX}
                onClick={() => onUpdateUiScale(stepUiScale(uiScale, 1))}
              >
                <Plus size={14} />
              </button>
              <button className="low-btn" onClick={() => onUpdateUiScale(DEFAULT_UI_SCALE)}>
                Reset
              </button>
            </div>
            <div className="settings-hint">
              Everything gets bigger or smaller: menus, sidebars, notes and views. Or hold <kbd>Ctrl</kbd> and scroll
              over any part of the interface, or press <kbd>Ctrl</kbd> <kbd>+</kbd> / <kbd>Ctrl</kbd> <kbd>−</kbd>.
            </div>
          </section>

          <AppearanceSection themeSettings={themeSettings} onUpdateTheme={onUpdateTheme} />

          <section>
            <div className="settings-label">Color-blind friendly themes</div>
            <ThemeGrid
              presets={THEME_PRESETS.filter((p) => p.colorVision)}
              selectedId={preset.id}
              onPick={(id) => onUpdateTheme({ ...themeSettings, presetId: id, customColors: {} })}
              hint={(p) =>
                p.colorVision === 'red-green'
                  ? 'For protanopia and deuteranopia'
                  : 'For tritanopia'
              }
            />
            <div className="settings-hint">
              High-contrast colors that stay apart, in menus, notes, the graph and Strata. Links are also underlined.
              {themeSettings.appearance?.style === 'eink' ? ' E-ink is on and covers these colors; choose Flat or Frosted Glass above to see them.' : ''}
            </div>
          </section>

          {/* Editor font */}
          <section>
            <div
              style={{
                fontSize: 11.5,
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                color: 'var(--text-muted)',
                marginBottom: 10,
              }}
            >
              Default note font
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <FontPicker
                value={editorFont}
                defaultLabel="Inter (Osmium default)"
                title="Default font for notes"
                align="left"
                onChange={(f) => onUpdateEditorFont(f?.id ?? DEFAULT_EDITOR_FONT_ID)}
              />
              <div style={{ fontFamily: editorFont.stack, fontSize: 15, color: 'var(--text-secondary)' }}>
                The quick brown fox jumps over the lazy dog.
              </div>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8 }}>
              Any note can use its own font from the font button in its toolbar (saved as its <code>font</code> property).
            </div>
          </section>

          {/* Theme Presets */}
          <section>
            <div
              style={{
                fontSize: 11.5,
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                color: 'var(--text-muted)',
                marginBottom: 10,
              }}
            >
              Theme Presets (Dark &amp; Light)
            </div>
            <ThemeGrid
              presets={THEME_PRESETS.filter((p) => !p.colorVision)}
              selectedId={preset.id}
              onPick={(id) => onUpdateTheme({ ...themeSettings, presetId: id, customColors: {} })}
            />
          </section>

          {/* Custom Element Colors */}
          <section>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 10,
              }}
            >
              <span
                style={{
                  fontSize: 11.5,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  color: 'var(--text-muted)',
                }}
              >
                Custom Element Colors
              </span>
              {Object.keys(themeSettings.customColors ?? {}).length > 0 && (
                <button
                  className="low-btn"
                  style={{ padding: '3px 8px', fontSize: 11.5 }}
                  onClick={() =>
                    onUpdateTheme({
                        ...themeSettings,
                      presetId: preset.id,
                      customColors: {},
                    })
                  }
                >
                  <RotateCcw size={12} /> Reset Overrides
                </button>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
              {COLOR_FIELDS.map(({ key, label }) => (
                <label
                  key={key}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 10px',
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: 12.5,
                  }}
                >
                  <span>{label}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <code style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {colors[key]}
                    </code>
                    <input
                      type="color"
                      value={colors[key]}
                      onChange={(e) =>
                        onUpdateTheme({
                        ...themeSettings,
                          presetId: preset.id,
                          customColors: {
                            ...themeSettings.customColors,
                            [key]: e.target.value,
                          },
                        })
                      }
                      style={{
                        width: 24,
                        height: 24,
                        padding: 0,
                        border: 'none',
                        background: 'transparent',
                        cursor: 'pointer',
                      }}
                    />
                  </div>
                </label>
              ))}
            </div>
          </section>

          {/* Editor Zoom */}
          <section>
            <div
              style={{
                fontSize: 11.5,
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                color: 'var(--text-muted)',
                marginBottom: 8,
              }}
            >
              Note text size ({Math.round(editorZoom * 100)}%)
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <input
                type="range"
                min={0.6}
                max={2.2}
                step={0.05}
                value={editorZoom}
                onChange={(e) => onUpdateZoom(Number(e.target.value))}
                style={{ flex: 1 }}
              />
              <button
                className="low-btn"
                style={{ padding: '4px 9px', fontSize: 12 }}
                onClick={() => onUpdateZoom(1)}
              >
                Reset 100%
              </button>
            </div>
          </section>

          {/* Graph Behavior */}
          <section>
            <div
              style={{
                fontSize: 11.5,
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                color: 'var(--text-muted)',
                marginBottom: 8,
              }}
            >
              Graph Options
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={graphNodeHoverPreview}
                onChange={(e) => onUpdateHoverPreview(e.target.checked)}
              />
              Show note preview card when hovering over graph nodes
            </label>
          </section>

          {/* Updates (GitHub releases, installed in the app) */}
          <section className="settings-updates">
            <UpdatePanel
              status={updaterStatus}
              updateFeedUrl={updateFeedUrl}
              onUpdateFeedUrl={onUpdateFeedUrl}
              onShowReleaseNotes={onShowReleaseNotes}
            />
          </section>

          <footer className="settings-about">
            <span
              className="settings-about-mark"
              aria-hidden="true"
              style={{ WebkitMaskImage: `url(${soulRenderMark})`, maskImage: `url(${soulRenderMark})` }}
            />
            <div>
              <div className="settings-about-title">Osmium {updaterStatus.currentVersion}</div>
              <div className="settings-about-sub">
                Made by{' '}
                <a href="https://soulrenderstudios.framer.ai" target="_blank" rel="noreferrer">
                  Soul Render Studios
                </a>{' '}
                ·{' '}
                <a href="https://github.com/Dzolver/Osmium" target="_blank" rel="noreferrer">
                  Source code
                </a>{' '}
                · AGPL-3.0
              </div>
            </div>
          </footer>
          </>
          )}
        </div>
      </div>
    </div>
  );
};
