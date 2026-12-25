import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Type } from 'lucide-react';
import { FONT_CATALOG, FONT_CATEGORY_LABELS, resolveFont, type FontCategory, type FontOption } from '../../../shared/fonts';

interface FontPickerProps {
  /** Currently selected font (null = "Default"). */
  value: FontOption | null;
  /** Label for the "Default" row, e.g. "Default (Literata)". */
  defaultLabel: string;
  onChange: (font: FontOption | null) => void;
  compact?: boolean;
  /** Shown on a compact picker while the default font is in use. */
  compactLabel?: string;
  title?: string;
  /** Which edge of the trigger the menu aligns to. */
  align?: 'left' | 'right';
  /** Offer a box to type the name of a font installed on this computer. */
  allowInstalled?: boolean;
}

const ORDER: FontCategory[] = ['sans', 'serif', 'display', 'handwriting', 'mono', 'accessibility'];

export const FontPicker: React.FC<FontPickerProps> = ({ value, defaultLabel, onChange, compact, compactLabel = 'Font', title, align = 'right', allowInstalled }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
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

  const q = query.trim().toLowerCase();
  const matches = FONT_CATALOG.filter((o) => !q || o.family.toLowerCase().includes(q));
  const installed = allowInstalled && q.length > 1 && !matches.some((o) => o.family.toLowerCase() === q) ? resolveFont(query) : null;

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
        {!compact && <Type size={13} />}
        <span style={{ fontFamily: value?.stack, maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {value ? value.family : compact ? compactLabel : defaultLabel}
        </span>
        <ChevronDown size={12} />
      </button>
      {open && (
        <div className="font-picker-menu" role="listbox" style={align === 'left' ? { left: 0, right: 'auto' } : undefined}>
          {allowInstalled && (
            <input
              autoFocus
              className="low-input font-picker-search"
              aria-label="Find a font"
              placeholder="Find, or type an installed font"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (matches.length || installed) && q) pick(matches[0] ?? installed);
              }}
            />
          )}
          {installed && (
            <button className="font-picker-item" style={{ fontFamily: installed.stack }} onClick={() => pick(installed)}>
              <span>Use “{installed.family}” from this computer</span>
            </button>
          )}
          <button className={`font-picker-item ${value ? '' : 'selected'}`} onClick={() => pick(null)}>
            <span>{defaultLabel}</span>
            {!value && <Check size={13} />}
          </button>
          {ORDER.filter((cat) => matches.some((o) => o.category === cat)).map((cat) => (
            <div key={cat}>
              <div className="font-picker-group">{FONT_CATEGORY_LABELS[cat]}</div>
              {matches.filter((o) => o.category === cat).map((o) => (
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
