import React from 'react';
import { Feather } from 'lucide-react';
import { isDarkPaper, PAGE_INKS, PAGE_PAPERS, QUILL_HANDS, type PageLook } from '../../shared/paper';
import { resolveFont } from '../../shared/fonts';
import { MenuButton } from '../components/Common/MenuButton';
import { TILE, usePaperTile } from './texture';
import './paper.css';

const Sheet: React.FC<{ id?: (typeof PAGE_PAPERS)[number]['id']; name: string; base: string; on: boolean; onPick: () => void }> = ({ id, name, base, on, onPick }) => {
  const tile = usePaperTile(id);
  return (
    <button role="radio" aria-checked={on} onMouseDown={(e) => e.preventDefault()} onClick={onPick}>
      <i style={{ backgroundColor: base, backgroundImage: tile ? `url("${tile}")` : undefined, backgroundSize: TILE / 2 }} />
      {name}
    </button>
  );
};

/** What is written on and with what: the settings of one note or one board. */
export const PaperChoices: React.FC<{ look: PageLook; onChange: (look: PageLook) => void; what: string }> = ({ look, onChange, what }) => {
  const set = (change: PageLook) => onChange({ ...look, ...change });
  const dark = isDarkPaper(look.paper);
  const ink = look.ink ?? (dark ? 'black' : 'brown');
  return (
    <div className="paper-menu">
      <b id="paper-p">Paper</b>
      <div className="paper-sheets" role="radiogroup" aria-labelledby="paper-p">
        <Sheet name="Theme" base="var(--bg-editor)" on={!look.paper} onPick={() => set({ paper: undefined, ink: undefined })} />
        {PAGE_PAPERS.map((p) => (
          <Sheet key={p.id} id={p.id} name={p.name} base={p.base} on={look.paper === p.id} onPick={() => set({ paper: p.id })} />
        ))}
      </div>
      {look.paper && (
        <>
          <b id="paper-i">Ink</b>
          <div className="paper-inks" role="radiogroup" aria-labelledby="paper-i">
            {PAGE_INKS.map((i) => (
              <button key={i.id} role="radio" aria-checked={ink === i.id} title={dark && i.id === 'black' ? 'White' : i.name} aria-label={dark && i.id === 'black' ? 'White' : i.name} style={{ background: dark ? i.light : i.dark }} onMouseDown={(e) => e.preventDefault()} onClick={() => set({ ink: i.id })} />
            ))}
          </div>
        </>
      )}
      <b id="paper-q">Quill</b>
      <div className="paper-hands" role="radiogroup" aria-labelledby="paper-q">
        <button role="radio" aria-checked={!look.quill} onMouseDown={(e) => e.preventDefault()} onClick={() => set({ quill: undefined })}>
          Off
        </button>
        {QUILL_HANDS.map((h) => (
          <button key={h.id} role="radio" aria-checked={look.quill === h.id} style={{ fontFamily: resolveFont(h.font)!.stack }} className={`hand-${h.id}`} onMouseDown={(e) => e.preventDefault()} onClick={() => set({ quill: h.id })}>
            {h.name}
          </button>
        ))}
      </div>
      <small>Only for this {what}.</small>
    </div>
  );
};

export const PaperButton: React.FC<{ look: PageLook; onChange: (look: PageLook) => void; what: string; label?: boolean }> = ({ look, onChange, what, label }) => (
  <MenuButton
    title={`Paper and quill for this ${what}`}
    className={`${label ? 'tool-text' : 'icon-btn'}${look.paper || look.quill ? ' active' : ''}`}
    align={label ? 'right' : 'left'}
    icon={
      <>
        <Feather size={label ? 15 : 16} />
        {label && <span>Paper</span>}
      </>
    }
  >
    {() => <PaperChoices look={look} onChange={onChange} what={what} />}
  </MenuButton>
);
