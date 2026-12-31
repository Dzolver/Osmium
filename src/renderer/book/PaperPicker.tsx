import React, { useEffect, useState } from 'react';
import { A4, besideA4, PAPER_MAX, PAPER_MIN, PAPERS, withPaper, type BookLayout } from '../../shared/book/paper';

/** Both sheets on the same corner and to the same scale. */
export const PaperScale: React.FC<{ w: number; h: number; name: string }> = ({ w, h, name }) => {
  const [W, H] = [Math.max(w, A4.w), Math.max(h, A4.h)];
  const line = Math.max(W, H) / 130;
  const same = Math.abs(w - A4.w) < 1 && Math.abs(h - A4.h) < 1;
  const letters = Math.max(W, H) / 15;
  // The name of A4 stands where the other sheet doesn't cover it.
  const above = h < A4.h - letters * 1.8;
  const right = w < A4.w - letters * 2;
  return (
    <svg className="paper-scale" viewBox={`${-line} ${-line} ${W + line * 2} ${H + line * 2}`} role="img" aria-label={`${name} is ${besideA4(w, h)}`}>
      <rect x={0} y={H - h} width={w} height={h} rx={line} fill="currentColor" fillOpacity={0.16} stroke="currentColor" strokeWidth={line} />
      {!same && (
        <g className="a4">
          <rect x={0} y={H - A4.h} width={A4.w} height={A4.h} fill="none" stroke="currentColor" strokeOpacity={0.7} strokeWidth={line * 0.8} strokeDasharray={`${line * 3} ${line * 2.4}`} />
          <text style={{ fontSize: letters }} x={A4.w - letters * 0.5} y={H - A4.h + letters * 1.3 + (above || right || h > A4.h ? 0 : letters)} textAnchor="end">A4</text>
        </g>
      )}
      <text style={{ fontSize: letters * 1.1 }} x={w / 2} y={H - h / 2 + letters * 0.35} textAnchor="middle">{name.length > 9 ? name.split(' ')[0] : name}</text>
    </svg>
  );
};

const mm = (n: number) => `${Math.round(n * 10) / 10}`;

/** Choose the paper of a book, with its size beside A4. */
export const PaperPicker: React.FC<{ layout: BookLayout; onChange: (l: BookLayout) => void }> = ({ layout, onChange }) => {
  const known = PAPERS.find((p) => p.id === layout.paper);
  const [own, setOwn] = useState({ w: mm(layout.w), h: mm(layout.h) });
  useEffect(() => setOwn({ w: mm(layout.w), h: mm(layout.h) }), [layout.w, layout.h]);
  const save = () => {
    const [w, h] = [Number(own.w.replace(',', '.')), Number(own.h.replace(',', '.'))];
    if (w > 0 && h > 0) onChange(withPaper(layout, 'Custom', Math.min(PAPER_MAX, Math.max(PAPER_MIN, w)), Math.min(PAPER_MAX, Math.max(PAPER_MIN, h))));
    else setOwn({ w: mm(layout.w), h: mm(layout.h) });
  };
  return (
    <div className="paper-pick">
      <div>
        <label>
          <span>Paper</span>
          <select
            className="low-input"
            value={layout.paper}
            onChange={(e) => {
              const p = PAPERS.find((q) => q.id === e.target.value);
              onChange(p ? withPaper(layout, p.id, p.w, p.h) : { ...layout, paper: 'Custom' });
            }}
          >
            {PAPERS.map((p) => <option key={p.id} value={p.id}>{p.name}: {p.about.charAt(0).toLowerCase() + p.about.slice(1)}</option>)}
            <option value="Custom">Own size</option>
          </select>
        </label>
        {!known && (
          <div className="paper-own">
            {(['w', 'h'] as const).map((k) => (
              <label key={k}>
                <span>{k === 'w' ? 'Width in mm' : 'Height in mm'}</span>
                <input className="low-input" inputMode="decimal" value={own[k]} onChange={(e) => setOwn({ ...own, [k]: e.target.value })} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } }} />
              </label>
            ))}
          </div>
        )}
        <p>{mm(layout.w)} × {mm(layout.h)} mm, {besideA4(layout.w, layout.h)}</p>
      </div>
      <PaperScale w={layout.w} h={layout.h} name={known?.id ?? 'Own size'} />
    </div>
  );
};
