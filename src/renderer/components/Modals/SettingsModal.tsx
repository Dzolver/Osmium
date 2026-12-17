import React from 'react';
import { Check, FolderOpen, Moon, Puzzle, RotateCcw, Settings2, Sun, X } from 'lucide-react';
import { McpPluginPanel } from '../Plugins/McpPluginPanel';
import soulRenderMark from '../../assets/soulrender-mark.svg';
import { FontPicker } from '../Common/FontPicker';
import { AppearanceSection } from './AppearanceSection';
import { DEFAULT_EDITOR_FONT_ID, type FontOption } from '../../../shared/fonts';
import { resolveTheme, THEME_PRESETS } from '../../../shared/themes';
import type { ThemeColors, ThemeSettings, UpdaterStatus } from '../../../shared/types';

interface SettingsModalProps {
  themeSettings: ThemeSettings;
  editorZoom: number;
  graphNodeHoverPreview: boolean;
  updateFeedUrl: string;
  updaterStatus: UpdaterStatus;
  onUpdateTheme: (next: ThemeSettings) => void;
  onUpdateZoom: (nextZoom: number) => void;
  onUpdateHoverPreview: (enabled: boolean) => void;
  onUpdateFeedUrl: (nextUrl: string) => void;
  onPickUpdateFolder: () => void;
  onCheckForUpdates: () => void;
  onInstallUpdate: () => void;
  onShowReleaseNotes: () => void;
  onClose: () => void;
  onToast?: (msg: string) => void;
  editorFont: FontOption;
  onUpdateEditorFont: (fontId: string) => void;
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
  onPickUpdateFolder,
  onCheckForUpdates,
  onInstallUpdate,
  onShowReleaseNotes,
  onClose,
  onToast,
  editorFont,
  onUpdateEditorFont,
}) => {
  const { preset, colors } = resolveTheme(themeSettings);
  const [tab, setTab] = React.useState<'general' | 'plugins'>('general');
  // Changing the update source requires a native confirmation, so commit on Enter/blur only.
  const [feedDraft, setFeedDraft] = React.useState(updateFeedUrl);
  React.useEffect(() => setFeedDraft(updateFeedUrl), [updateFeedUrl]);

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
          {tab === 'plugins' ? (
            <McpPluginPanel onToast={onToast} />
          ) : (
          <>
          <AppearanceSection themeSettings={themeSettings} onUpdateTheme={onUpdateTheme} />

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
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
              {THEME_PRESETS.map((p) => {
                const isSelected = p.id === preset.id;
                return (
                  <button
                    key={p.id}
                    onClick={() =>
                      onUpdateTheme({
                        ...themeSettings,
                        presetId: p.id,
                        customColors: {},
                      })
                    }
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 12px',
                      borderRadius: 'var(--radius-md)',
                      background: isSelected ? 'var(--bg-active)' : 'var(--bg-surface)',
                      border: `1.5px solid ${
                        isSelected ? 'var(--accent-teal)' : 'var(--border-subtle)'
                      }`,
                      textAlign: 'left',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {p.mode === 'dark' ? (
                        <Moon size={14} color={p.colors.accentTeal} />
                      ) : (
                        <Sun size={14} color={p.colors.accentAmber} />
                      )}
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 500 }}>{p.name}</div>
                        <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
                          {[
                            p.colors.bgPrimary,
                            p.colors.bgEditor,
                            p.colors.textPrimary,
                            p.colors.accentTeal,
                            p.colors.cursorColor,
                          ].map((swatch, idx) => (
                            <span
                              key={idx}
                              style={{
                                width: 12,
                                height: 12,
                                borderRadius: 3,
                                background: swatch,
                                border: '1px solid rgba(128,128,128,0.35)',
                              }}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                    {isSelected && <Check size={15} color="var(--accent-teal)" />}
                  </button>
                );
              })}
            </div>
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
              Editor Zoom ({Math.round(editorZoom * 100)}%)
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

          {/* Auto-Updater */}
          <section
            style={{
              padding: '12px',
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-md)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <div>
                <div style={{ fontSize: 13, fontWeight: 500 }}>
                  Osmium v{updaterStatus.currentVersion}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {updaterStatus.message || 'Automatic updates enabled'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="low-btn" onClick={onShowReleaseNotes}>
                  What&apos;s New
                </button>
                {updaterStatus.state === 'downloaded' ? (
                  <button className="low-btn primary" onClick={onInstallUpdate}>
                    Restart &amp; Install Update
                  </button>
                ) : (
                  <button className="low-btn" onClick={onCheckForUpdates}>
                    Check for Updates
                  </button>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                className="low-input"
                value={feedDraft}
                onChange={(e) => setFeedDraft(e.target.value)}
                onBlur={() => {
                  if (feedDraft.trim() !== updateFeedUrl.trim()) onUpdateFeedUrl(feedDraft.trim());
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  if (e.key === 'Escape') setFeedDraft(updateFeedUrl);
                }}
                placeholder="Default: https://github.com/Dzolver/Osmium (or enter custom URL / folder)"
                style={{ flex: 1, fontSize: 12 }}
              />
              <button className="low-btn" onClick={onPickUpdateFolder} title="Browse Patch Folder">
                <FolderOpen size={13} /> Patch Folder
              </button>
            </div>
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
