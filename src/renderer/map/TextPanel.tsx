import React, { useEffect, useRef, useState } from 'react';
import { TimeFields } from './TimeBar';
import { Bold, Copy, Italic, Trash2 } from 'lucide-react';
import { resolveFont } from '../../shared/fonts';
import { canArch, MAX_TEXT, TEXT_STYLES } from '../../shared/map/mapText';
import type { MapText } from '../../shared/map/mapTypes';
import { FontPicker } from '../components/Common/FontPicker';
import type { MapEngine } from './engine';

const INKS = ['#33221a', '#7d2a1f', '#3d5f73', '#3f5a2c', '#8a6414', '#5d3a68', '#f6ead2', '#ffffff'];

const Slide: React.FC<{ name: string; value: number; min: number; max: number; step?: number; say: string; disabled?: boolean; onChange: (v: number) => void; onReset?: () => void }> = ({ name, value, min, max, step = 1, say, disabled, onChange, onReset }) => (
  <label className="map-range">
    <span>{name}<b>{say}</b></span>
    <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} aria-valuetext={say} title={onReset ? 'Double-click to reset' : undefined} onDoubleClick={onReset} onChange={(e) => onChange(Number(e.target.value))} />
  </label>
);

const Colors: React.FC<{ label: string; value: string | undefined; onPick: (c: string) => void; children?: React.ReactNode }> = ({ label, value, onPick, children }) => (
  <div className="map-field">
    <span>{label}</span>
    <div className="map-inks" role="group" aria-label={label}>
      {children}
      {INKS.map((c) => <button key={c} type="button" aria-pressed={value === c} aria-label={c} title={c} style={{ background: c }} onClick={() => onPick(c)} />)}
      <input type="color" aria-label={`${label}: any color`} title="Any color" value={value ?? '#33221a'} onChange={(e) => onPick(e.target.value)} />
    </div>
  </div>
);

/** Settings of the chosen text (0.33), or how the next one will look. */
export const TextPanel: React.FC<{ engine: MapEngine }> = ({ engine }) => {
  const t = engine.chosenText;
  const look: Partial<MapText> = t ?? engine.o.text;
  const change = (c: Partial<MapText>) => {
    if (t) engine.updateText(t.id, c);
    else engine.setOption('text', { ...engine.o.text, ...c });
  };
  const size = t ? t.z * engine.view.z : engine.o.textSize;
  const scale = (px: number) => (t ? engine.updateText(t.id, { z: px / engine.view.z }) : engine.setOption('textSize', px));
  return (
    <>
      <h2>Text</h2>
      {t ? <Words key={t.id} engine={engine} t={t} /> : <p>Click the map where the text should be. Click a text to change it.</p>}
      <div className="map-styles" role="group" aria-label="Styles">
        {TEXT_STYLES.map((s) => {
          const font = resolveFont(s.look.f)!;
          return (
            <button
              key={s.name}
              type="button"
              style={{ fontFamily: font.stack, fontStyle: s.look.i ? 'italic' : undefined, letterSpacing: `${(s.look.g ?? 0) / 200}em` }}
              onClick={() => {
                const all: Partial<MapText> = { b: undefined, g: undefined, o: undefined, h: undefined, i: undefined, w: undefined, ...s.look };
                if (t) engine.updateText(t.id, { ...all, z: engine.styleSize(s.z) / engine.view.z });
                else {
                  engine.o.textSize = engine.styleSize(s.z);
                  engine.setOption('text', all);
                }
              }}
            >
              {s.name}
            </button>
          );
        })}
      </div>
      <div className="map-field">
        <span>Font</span>
        <div className="map-row">
          <FontPicker align="left" value={resolveFont(look.f)} defaultLabel="IM Fell English" allowInstalled onChange={(f) => change({ f: f?.id ?? 'im-fell-english' })} />
          <button type="button" className={`icon-btn${look.w ? ' active' : ''}`} aria-pressed={Boolean(look.w)} aria-label="Bold" title="Bold" onClick={() => change({ w: look.w ? undefined : true })}><Bold size={15} /></button>
          <button type="button" className={`icon-btn${look.i ? ' active' : ''}`} aria-pressed={Boolean(look.i)} aria-label="Italic" title="Italic" onClick={() => change({ i: look.i ? undefined : true })}><Italic size={15} /></button>
        </div>
      </div>
      <Colors label="Color" value={look.c} onPick={(c) => change({ c })} />
      <Colors label="Outline" value={look.h} onPick={(h) => change({ h })}>
        <button type="button" className="none" aria-pressed={!look.h} aria-label="No outline" title="No outline" onClick={() => change({ h: undefined })} />
      </Colors>
      <Slide name="Opacity" min={5} max={100} value={Math.round((look.o ?? 1) * 100)} say={`${Math.round((look.o ?? 1) * 100)}%`} onChange={(v) => change({ o: v >= 100 ? undefined : v / 100 })} />
      <Slide name="Size" min={0} max={100} value={(Math.log(Math.min(600, Math.max(8, size)) / 8) / Math.log(75)) * 100} say={`${Math.round(size)}`} onChange={(v) => scale(8 * 75 ** (v / 100))} />
      <Slide name="Letter spacing" min={-10} max={150} value={look.g ?? 0} say={`${look.g ?? 0}`} onChange={(v) => change({ g: v || undefined })} onReset={() => change({ g: undefined })} />
      <Slide name="Arch" min={-340} max={340} value={look.b ?? 0} disabled={t && !canArch(t)} say={t && !canArch(t) ? 'Not for this script' : `${look.b ?? 0}°`} step={5} onChange={(v) => change({ b: v || undefined })} onReset={() => change({ b: undefined })} />
      <Slide name="Turn" min={-180} max={180} value={look.a ?? 0} say={`${Math.round(look.a ?? 0)}°`} onChange={(v) => change({ a: Math.abs(v) < 2 ? undefined : v })} onReset={() => change({ a: undefined })} />
      {t && <TimeFields key={`${t.id}t`} item={t} onChange={(v) => engine.setTimes('texts', t.id, v)} />}
      {t && (
        <div className="map-row">
          <button type="button" className="low-btn" onClick={() => engine.copyText(t.id)}><Copy size={14} /> Copy</button>
          <button type="button" className="low-btn danger" onClick={() => engine.removeText(t.id)}><Trash2 size={14} /> Remove</button>
        </div>
      )}
    </>
  );
};

const Words: React.FC<{ engine: MapEngine; t: MapText }> = ({ engine, t }) => {
  const [text, setText] = useState(t.t);
  const own = useRef(t.t);
  const box = useRef<HTMLTextAreaElement>(null);
  // Undo, or someone else in a live session
  useEffect(() => {
    if (t.t !== own.current) setText((own.current = t.t));
  }, [t.t]);
  useEffect(() => {
    if (t.t !== 'New text') return;
    box.current?.focus();
    box.current?.select();
  }, []);
  return (
    <label className="map-field">
      <span>Text</span>
      <textarea
        ref={box}
        className="low-input"
        rows={2}
        maxLength={MAX_TEXT}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          // An empty text would vanish from the map while it is being rewritten.
          if (e.target.value.trim()) engine.updateText(t.id, { t: (own.current = e.target.value) });
        }}
        onBlur={() => { if (!text.trim()) setText(own.current); }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') engine.focus();
        }}
      />
    </label>
  );
};
