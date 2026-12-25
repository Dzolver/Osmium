import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Heading } from 'lucide-react';
import { TEXT_STYLES } from '../../../shared/textStyles';

/** Paragraph styles for the lines of the selection, like in a word processor (0.15). */
export const StyleMenu: React.FC<{ onPick: (level: number) => void; onEditStyles: () => void }> = ({ onPick, onEditStyles }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div className="font-picker" ref={ref}>
      <button
        className="low-btn font-picker-trigger"
        style={{ padding: '4px 8px', fontSize: 12 }}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Text style of this line: normal text or a heading"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        <Heading size={13} /> Style <ChevronDown size={12} />
      </button>
      {open && (
        <div className="font-picker-menu style-menu" role="menu">
          {TEXT_STYLES.filter((s) => s.level !== undefined).map((s) => (
            <button
              key={s.id}
              role="menuitem"
              className="font-picker-item"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setOpen(false);
                onPick(s.level!);
              }}
            >
              <span
                style={
                  s.id === 'body'
                    ? { fontFamily: 'var(--editor-font)' }
                    : { fontFamily: `var(--ts-${s.id}-font)`, fontSize: `min(22px, var(--ts-${s.id}-size))`, fontWeight: `var(--ts-${s.id}-weight)` as never }
                }
              >
                {s.name}
              </span>
            </button>
          ))}
          <button
            role="menuitem"
            className="font-picker-item style-menu-edit"
            onClick={() => {
              setOpen(false);
              onEditStyles();
            }}
          >
            Edit fonts and sizes…
          </button>
        </div>
      )}
    </div>
  );
};
