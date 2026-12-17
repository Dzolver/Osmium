import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Type } from 'lucide-react';
import { FONT_CATALOG, FONT_CATEGORY_LABELS, type FontCategory, type FontOption } from '../../../shared/fonts';

interface FontPickerProps {
  /** Currently selected font (null = "Default"). */
  value: FontOption | null;
  /** Label for the "Default" row, e.g. "Default (Literata)". */
  defaultLabel: string;
  onChange: (font: FontOption | null) => void;
  compact?: boolean;
  title?: string;
  /** Which edge of the trigger the menu aligns to. */
  align?: 'left' | 'right';
}

const ORDER: FontCategory[] = ['sans', 'serif', 'display', 'handwriting', 'mono', 'accessibility'];

export const FontPicker: React.FC<FontPickerProps> = ({ value, defaultLabel, onChange, compact, title, align = 'right' }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);

  const pick = (font: FontOption | null) => {
    onChange(font);
    setOpen(false);
  };

  return (
    <div className="font-picker" ref={ref}>
      <button
        className="low-btn font-picker-trigger"
        title={title ?? 'Font'}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        style={compact ? { padding: '4px 8px', fontSize: 12 } : undefined}
      >
        <Type size={13} />
        <span style={{ fontFamily: value?.stack, maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {value ? value.family : compact ? 'Font' : defaultLabel}
        </span>
        <ChevronDown size={12} />
      </button>
      {open && (
        <div className="font-picker-menu" role="listbox" style={align === 'left' ? { left: 0, right: 'auto' } : undefined}>
          <button className={`font-picker-item ${value ? '' : 'selected'}`} onClick={() => pick(null)}>
            <span>{defaultLabel}</span>
            {!value && <Check size={13} />}
          </button>
          {ORDER.map((cat) => (
            <div key={cat}>
              <div className="font-picker-group">{FONT_CATEGORY_LABELS[cat]}</div>
              {FONT_CATALOG.filter((o) => o.category === cat).map((o) => (
                <button
                  key={o.id}
                  role="option"
                  aria-selected={value?.id === o.id}
                  className={`font-picker-item ${value?.id === o.id ? 'selected' : ''}`}
                  style={{ fontFamily: o.stack }}
                  onClick={() => pick(o)}
                >
                  <span>{o.label}</span>
                  {value?.id === o.id && <Check size={13} />}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
