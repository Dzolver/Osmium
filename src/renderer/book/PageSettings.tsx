import React, { useEffect, useRef } from 'react';
import { RotateCcw } from 'lucide-react';
import { cleanBookPage, ZOOM_LIMITS, type BookPage } from '../../shared/book/page';
import { cleanLayout, layoutFor, LAYOUT_LIMITS, type BookLayout } from '../../shared/book/paper';
import { PaperPicker } from './PaperPicker';

const ROWS = [['size', 'Text size', 'pt'], ['spacing', 'Line spacing', ''], ['side', 'Side margins', 'mm'], ['top', 'Top margin', 'mm'], ['bottom', 'Bottom margin', 'mm']] as const;

/** Paper, margins, text size and line spacing of one book, and how pages are shown. */
export const PageSettings: React.FC<{
  layout: BookLayout;
  onLayout: (l: BookLayout) => void;
  page: BookPage;
  onPage: (p: BookPage) => void;
  readOnly: boolean;
  onClose: () => void;
}> = ({ layout, onLayout, page, onPage, readOnly, onClose }) => {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    box.current?.querySelector<HTMLElement>('select, input')?.focus();
    const away = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (!box.current?.contains(t) && !t.closest?.('[data-page-settings]')) close.current();
    };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, []);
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
      <fieldset disabled={readOnly}>
        <PaperPicker layout={layout} onChange={onLayout} />
        {ROWS.map(([key, label, unit]) => {
          const [min, max, step] = LAYOUT_LIMITS[key];
          return (
            <label key={key} className="page-row">
              <span>{label}</span>
              <input type="range" aria-label={label} min={min} max={unit === 'mm' ? Math.min(max, Math.round((key === 'side' ? layout.w : layout.h) * 0.35)) : max} step={step} value={layout[key]} onChange={(e) => onLayout(cleanLayout({ ...layout, [key]: Number(e.target.value) }))} />
              <output>{key === 'spacing' ? layout.spacing.toFixed(2) : `${layout[key]} ${unit}`}</output>
            </label>
          );
        })}
        <button type="button" className="low-btn" onClick={() => onLayout(layoutFor(layout.w, layout.h, layout.paper))}>
          <RotateCcw size={12} /> Margins and text that suit this paper
        </button>
      </fieldset>
      <hr />
      <label className="page-row">
        <span>Zoom</span>
        <input type="range" aria-label="Zoom" min={ZOOM_LIMITS[0]} max={ZOOM_LIMITS[1]} step={ZOOM_LIMITS[2]} value={page.zoom} onChange={(e) => onPage(cleanBookPage({ ...page, zoom: Number(e.target.value) }))} />
        <output>{Math.round(page.zoom * 100)}%</output>
      </label>
      <label className="page-check">
        <input type="checkbox" checked={page.guides} onChange={(e) => onPage({ ...page, guides: e.target.checked })} /> Show the margins
      </label>
    </div>
  );
};
