import React, { useEffect, useRef, useState } from 'react';
import { AlignLeft, FileSpreadsheet, Table } from 'lucide-react';

export type PasteKind = 'sheet' | 'table' | 'text';

const CHOICES = [
  { kind: 'sheet', icon: FileSpreadsheet, title: 'Sheet', text: 'Keeps colors, merged cells and formulas in its own .xlsx file' },
  { kind: 'table', icon: Table, title: 'Markdown table', text: 'Only the words, inside this note' },
  { kind: 'text', icon: AlignLeft, title: 'Plain text', text: '' },
] as const;

/** After pasting cells into a note: what should they become? */
export const PasteMenu: React.FC<{ x: number; y: number; size: string; onPick: (kind: PasteKind) => void; onClose: () => void }> = ({ x, y, size, onPick, onClose }) => {
  const [on, setOn] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    box.current?.focus();
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && close.current();
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, []);
  return (
    <div
      ref={box}
      className="context-menu paste-menu"
      role="menu"
      aria-label={`Paste ${size} as`}
      tabIndex={-1}
      style={{ left: Math.max(8, Math.min(x, window.innerWidth - 318)), top: Math.max(8, Math.min(y, window.innerHeight - 200)) }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') setOn((i) => (i + (e.key === 'ArrowDown' ? 1 : CHOICES.length - 1)) % CHOICES.length);
        else if (e.key === 'Enter') onPick(CHOICES[on].kind);
        else if (e.key === 'Escape' || e.key === 'Tab') onClose();
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div className="context-menu-title">Paste {size} as</div>
      {CHOICES.map(({ kind, icon: Icon, title, text }, i) => (
        <button key={kind} role="menuitem" tabIndex={-1} className={`context-menu-item${i === on ? ' is-on' : ''}`} onPointerMove={() => setOn(i)} onClick={() => onPick(kind)}>
          <Icon size={15} />
          <span>
            <b>{title}</b>
            {text && <small>{text}</small>}
          </span>
        </button>
      ))}
    </div>
  );
};
