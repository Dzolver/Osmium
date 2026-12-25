import React, { useState } from 'react';
import { Italic, RotateCcw } from 'lucide-react';
import { FontPicker } from '../Common/FontPicker';
import { DictationSettings } from './DictationSettings';
import { resolveFont } from '../../../shared/fonts';
import {
  DEFAULT_NOTE_MARGINS, NOTE_MARGIN_LIMITS, TEXT_SIZE_MAX, TEXT_SIZE_MIN, TEXT_STYLES, TEXT_WEIGHTS, textStyle, textStyleVars,
  type NoteMargins, type TextStyle, type TextStyleId, type TextStyles,
} from '../../../shared/textStyles';

export interface NoteSettingsProps {
  margins: NoteMargins;
  onMargins: (next: NoteMargins) => void;
  styles: TextStyles;
  onStyles: (next: TextStyles) => void;
  onToast: (message: string) => void;
}

const SIDES: Array<[Exclude<keyof NoteMargins, 'width'>, string]> = [['left', 'Left'], ['right', 'Right'], ['top', 'Top'], ['bottom', 'Bottom']];
const SAMPLES: Record<TextStyleId, string> = {
  body: 'The lanterns are lit along the coast every night.', h1: 'The Lantern Coast', h2: 'Harbours and towns', h3: 'Saltmere', h4: 'The docks',
  h5: 'After the fire', h6: 'Sources', quote: 'Keep the light, and it keeps you.', code: 'const lit = true;',
};

/** A number box that saves when you finish typing, so half-typed numbers aren't corrected under you. */
const SizeInput: React.FC<{ label: string; value: number; onChange: (n: number) => void }> = ({ label, value, onChange }) => {
  const [typed, setTyped] = useState<string | null>(null);
  const commit = () => {
    const n = Number(typed);
    if (typed !== null && typed.trim() && Number.isFinite(n)) onChange(Math.min(TEXT_SIZE_MAX, Math.max(TEXT_SIZE_MIN, n)));
    setTyped(null);
  };
  return (
    <input
      type="number"
      className="low-input ts-size"
      aria-label={label}
      min={TEXT_SIZE_MIN}
      max={TEXT_SIZE_MAX}
      value={typed ?? value}
      onChange={(e) => {
        // The arrows change the value directly; typing waits for Enter or leaving the box.
        if ((e.nativeEvent as InputEvent).inputType) setTyped(e.target.value);
        else onChange(Number(e.target.value));
      }}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  );
};

/** Settings → Notes (0.15): margins, a style per kind of text, and dictation. */
export const NoteSettings: React.FC<NoteSettingsProps> = ({ margins, onMargins, styles, onStyles, onToast }) => {
  const vars = textStyleVars(styles) as React.CSSProperties;
  const change = (id: TextStyleId, patch: Partial<TextStyle>) => {
    const merged: TextStyle = { ...styles[id], ...patch };
    const defaults = textStyle({}, id) as TextStyle;
    for (const k of Object.keys(merged) as Array<keyof TextStyle>) if (merged[k] === undefined || merged[k] === defaults[k]) delete merged[k];
    const next = { ...styles, [id]: merged };
    if (!Object.keys(merged).length) delete next[id];
    onStyles(next);
  };

  return (
    <>
      <section>
        <div className="settings-label">Space around the text</div>
        <div className="margin-settings">
          <div className="margin-sliders">
            {SIDES.map(([key, label]) => {
              const [min, max, step] = NOTE_MARGIN_LIMITS[key];
              return (
                <label key={key}>
                  <span>{label}</span>
                  <input type="range" aria-label={`${label} margin`} min={min} max={max} step={step} value={margins[key]} onChange={(e) => onMargins({ ...margins, [key]: Number(e.target.value) })} />
                  <output>{margins[key]} px</output>
                </label>
              );
            })}
            <label>
              <span>Line width</span>
              <input
                type="range"
                aria-label="Line width"
                min={NOTE_MARGIN_LIMITS.width[0]}
                max={NOTE_MARGIN_LIMITS.width[1]}
                step={NOTE_MARGIN_LIMITS.width[2]}
                disabled={margins.width === 0}
                value={margins.width || NOTE_MARGIN_LIMITS.width[1]}
                onChange={(e) => onMargins({ ...margins, width: Number(e.target.value) })}
              />
              <output>{margins.width ? `${margins.width} px` : 'Full'}</output>
            </label>
          </div>
          <div className="margin-preview" aria-hidden="true">
            <div
              style={{
                left: `${(margins.left / 200) * 30 + 4}%`,
                right: `${(margins.right / 200) * 30 + 4}%`,
                top: `${(margins.top / 200) * 30 + 5}%`,
                bottom: `${(margins.bottom / 800) * 45 + 5}%`,
              }}
            />
          </div>
        </div>
        <div className="ts-actions">
          <label>
            <input type="checkbox" checked={margins.width === 0} onChange={(e) => onMargins({ ...margins, width: e.target.checked ? 0 : DEFAULT_NOTE_MARGINS.width })} />{' '}
            Use the full width of the pane
          </label>
          <button className="low-btn" onClick={() => onMargins(DEFAULT_NOTE_MARGINS)}>
            <RotateCcw size={12} /> Reset
          </button>
        </div>
        <div className="settings-hint">
          Text is centered when the pane is wider than the line width. Bottom space lets you scroll past the end, so you don't write at the edge of the screen.
        </div>
      </section>

      <section>
        <div className="settings-label">Text styles</div>
        <div className="ts-list">
          {TEXT_STYLES.map(({ id, name }) => {
            const s = textStyle(styles, id);
            return (
              <div key={id} className="ts-row" role="group" aria-label={name}>
                <div className="ts-name">{name}</div>
                <FontPicker
                  value={s.font ? resolveFont(s.font) : null}
                  defaultLabel={id === 'body' ? 'Inter (default)' : id === 'code' ? 'JetBrains Mono (default)' : 'Same as Normal text'}
                  title={`Font for ${name}`}
                  align="left"
                  allowInstalled
                  onChange={(f) => change(id, { font: f ? (f.id.startsWith('system:') ? f.family : f.id) : undefined })}
                />
                <SizeInput label={`${name} size`} value={s.size} onChange={(size) => change(id, { size })} />
                <select className="low-input" aria-label={`${name} weight`} value={s.weight} onChange={(e) => change(id, { weight: Number(e.target.value) })}>
                  {TEXT_WEIGHTS.map(([w, label]) => (
                    <option key={w} value={w}>
                      {label}
                    </option>
                  ))}
                </select>
                <button className={`icon-btn ${s.italic ? 'active' : ''}`} aria-pressed={s.italic} aria-label={`${name} italic`} title="Italic" onClick={() => change(id, { italic: !s.italic })}>
                  <Italic size={14} />
                </button>
                <button
                  className="icon-btn"
                  aria-label={`Reset ${name}`}
                  title="Back to the default"
                  style={{ visibility: styles[id] ? 'visible' : 'hidden' }}
                  onClick={() => {
                    const next = { ...styles };
                    delete next[id];
                    onStyles(next);
                  }}
                >
                  <RotateCcw size={13} />
                </button>
                <div className="ts-sample" style={vars}>
                  <span
                    style={
                      id === 'body'
                        ? { fontWeight: s.weight, fontStyle: s.italic ? 'italic' : 'normal' }
                        : { fontFamily: `var(--ts-${id}-font)`, fontSize: `var(--ts-${id}-size)`, fontWeight: s.weight, fontStyle: s.italic ? 'italic' : 'normal' }
                    }
                  >
                    {SAMPLES[id]}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
        <label className="ts-spacing">
          Line spacing
          <input type="range" aria-label="Line spacing" min={1} max={2.5} step={0.05} value={textStyle(styles, 'body').spacing} onChange={(e) => change('body', { spacing: Number(e.target.value) })} />
          <output>{(textStyle(styles, 'body').spacing ?? 1.6).toFixed(2)}</output>
        </label>
        <div className="settings-hint">
          These apply to every note. A note can still have its own font for normal text (the Font button in its toolbar), and selected words can have their own font from the right-click
          menu. The E-ink look uses one font for everything.
        </div>
      </section>

      <DictationSettings onToast={onToast} />
    </>
  );
};
