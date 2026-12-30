import React from 'react';
import { BookOpen, Layers, Square } from 'lucide-react';
import { GLASS_GRADIENT_PRESETS, resolveAppearance } from '../../../shared/themes';
import type { AppearanceSettings, AppearanceStyle, ThemeSettings } from '../../../shared/types';

interface Props {
  themeSettings: ThemeSettings;
  onUpdateTheme: (next: ThemeSettings) => void;
}

const STYLES: Array<{ id: AppearanceStyle; title: string; hint: string; icon: React.ReactNode }> = [
  { id: 'flat', title: 'Flat', hint: 'Solid surfaces.', icon: <Square size={15} /> },
  { id: 'glass', title: 'Frosted Glass', hint: 'Blurred gradient behind see-through panels.', icon: <Layers size={15} /> },
  { id: 'eink', title: 'E-ink', hint: 'Dim paper & ink, one readable font, no motion.', icon: <BookOpen size={15} /> },
];

const label: React.CSSProperties = {
  fontSize: 12,
  color: 'var(--text-muted)',
  marginBottom: 10,
};

export const AppearanceSection: React.FC<Props> = ({ themeSettings, onUpdateTheme }) => {
  const a = resolveAppearance(themeSettings.appearance);
  const update = (patch: Partial<AppearanceSettings>) =>
    onUpdateTheme({ ...themeSettings, appearance: { ...a, ...patch } });

  return (
    <section>
      <div style={label}>Appearance</div>
      <div className="appearance-cards">
        {STYLES.map((st) => (
          <button
            key={st.id}
            className={`appearance-card ${a.style === st.id ? 'active' : ''}`}
            onClick={() => update({ style: st.id })}
            aria-pressed={a.style === st.id}
          >
            <div className={`appearance-preview ${st.id}`} aria-hidden="true">
              <span />
              <span />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 13 }}>
              {st.icon} {st.title}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>{st.hint}</div>
          </button>
        ))}
      </div>

      {a.style === 'glass' && (
        <div className="glass-controls">
          <div className="glass-row">
            <span className="glass-label">Gradient</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {GLASS_GRADIENT_PRESETS.map((p) => {
                const active = p.colors.join() === a.glassColors.join();
                return (
                  <button
                    key={p.id}
                    title={p.name}
                    className={`glass-swatch ${active ? 'active' : ''}`}
                    style={{ background: `linear-gradient(135deg, ${p.colors[0]}, ${p.colors[1]}, ${p.colors[2]})` }}
                    onClick={() => update({ glassColors: p.colors })}
                    aria-label={`${p.name} gradient`}
                  />
                );
              })}
            </div>
          </div>
          <div className="glass-row">
            <span className="glass-label">Colours</span>
            <div style={{ display: 'flex', gap: 8 }}>
              {a.glassColors.map((c, i) => (
                <input
                  key={i}
                  type="color"
                  value={c}
                  aria-label={`Gradient colour ${i + 1}`}
                  onChange={(e) => {
                    const next = [...a.glassColors] as [string, string, string];
                    next[i] = e.target.value;
                    update({ glassColors: next });
                  }}
                  className="glass-color"
                />
              ))}
            </div>
          </div>
          <label className="glass-row">
            <span className="glass-label">Blur</span>
            <input
              type="range"
              min={0}
              max={60}
              step={1}
              value={a.glassBlur}
              onChange={(e) => update({ glassBlur: Number(e.target.value) })}
            />
            <span className="glass-value">{a.glassBlur}px</span>
          </label>
          <label className="glass-row">
            <span className="glass-label">Panel opacity</span>
            <input
              type="range"
              min={0.2}
              max={0.95}
              step={0.05}
              value={a.glassOpacity}
              onChange={(e) => update({ glassOpacity: Number(e.target.value) })}
            />
            <span className="glass-value">{Math.round(a.glassOpacity * 100)}%</span>
          </label>
          <label className="glass-row" style={{ cursor: 'pointer' }}>
            <span className="glass-label">Gentle motion</span>
            <input type="checkbox" checked={a.glassAnimate} onChange={(e) => update({ glassAnimate: e.target.checked })} />
            <span className="glass-value" />
          </label>
        </div>
      )}
      {a.style !== 'eink' && (
        <label className="setting-line">
          <input type="checkbox" checked={a.motion} onChange={(e) => update({ motion: e.target.checked })} />
          <span>
            Interface motion
            <small>Hover effects, transitions and moving point clouds. Also off when your system asks for reduced motion.</small>
          </span>
        </label>
      )}
      {a.style !== 'eink' && (
        <label className="setting-line">
          <input type="checkbox" checked={a.colorLogo} onChange={(e) => update({ colorLogo: e.target.checked })} />
          <span>
            Logo in color
            <small>Off: the Nebulore logo is black and white. Shortcuts on your desktop keep the black and white icon.</small>
          </span>
        </label>
      )}
      {a.style === 'eink' && (
        <div className="glass-controls">
          <label className="glass-row">
            <span className="glass-label">Paper brightness</span>
            <input
              type="range"
              min={0.45}
              max={1}
              step={0.05}
              value={a.einkBrightness}
              onChange={(e) => update({ einkBrightness: Number(e.target.value) })}
            />
            <span className="glass-value">{Math.round(a.einkBrightness * 100)}%</span>
          </label>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            E-ink replaces the colour theme below with paper and ink in one crisp monospace font. Lower the
            brightness for long sessions; text contrast is kept readable at every level.
          </div>
        </div>
      )}
    </section>
  );
};
