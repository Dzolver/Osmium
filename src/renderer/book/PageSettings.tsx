import React, { useEffect, useRef } from 'react';
import { RotateCcw } from 'lucide-react';
import { BOOK_PAGE_LIMITS, cleanBookPage, DEFAULT_BOOK_PAGE, type BookPage } from '../../shared/book/page';

const ROWS = [['size', 'Text size'], ['spacing', 'Line spacing'], ['width', 'Page width'], ['side', 'Side margins'], ['top', 'Top margin'], ['bottom', 'Bottom margin'], ['zoom', 'Zoom']] as const;

/** Size, margins and line spacing of the page chapters are written on. */
export const PageSettings: React.FC<{ page: BookPage; onChange: (p: BookPage) => void; onClose: () => void }> = ({ page, onChange, onClose }) => {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    box.current?.querySelector('input')?.focus();
    const away = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (!box.current?.contains(t) && !t.closest?.('[data-page-settings]')) close.current();
    };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, []);
  const set = (change: Partial<BookPage>) => onChange(cleanBookPage({ ...page, ...change }));
  return (
    <div
      ref={box}
      className="page-settings"
      role="dialog"
      aria-label="Page of the book"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onClose();
      }}
    >
      {ROWS.map(([key, label]) => {
        const [min, max, step] = BOOK_PAGE_LIMITS[key];
        return (
          <label key={key}>
            <span>{label}</span>
            <input type="range" aria-label={label} min={min} max={max} step={step} value={page[key]} onChange={(e) => set({ [key]: Number(e.target.value) })} />
            <output>{key === 'spacing' ? page.spacing.toFixed(2) : key === 'zoom' ? `${Math.round(page.zoom * 100)}%` : `${page[key]} px`}</output>
          </label>
        );
      })}
      <div className="page-settings-foot">
        <label>
          <input type="checkbox" checked={page.guides} onChange={(e) => set({ guides: e.target.checked })} /> Show the margins
        </label>
        <button type="button" className="low-btn" onClick={() => onChange(DEFAULT_BOOK_PAGE)}>
          <RotateCcw size={12} /> Reset
        </button>
      </div>
      <p>For all books. Notes keep their own margins.</p>
    </div>
  );
};
