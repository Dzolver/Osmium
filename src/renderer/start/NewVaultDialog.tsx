import React, { useEffect, useState } from 'react';
import { Globe2, NotebookPen } from 'lucide-react';

export type VaultKind = 'world' | 'classic';

/** What a new vault is for (0.34). Nothing is hidden either way: a world gets a tour of its own, and can start with examples. */
export const NewVaultDialog: React.FC<{ onClose: () => void; onCreate: (kind: VaultKind, examples: boolean) => void }> = ({ onClose, onCreate }) => {
  const [kind, setKind] = useState<VaultKind>('world');
  const [examples, setExamples] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  const card = (k: VaultKind, icon: React.ReactNode, name: string, text: string) => (
    <button type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}>
      {icon}
      <b>{name}</b>
      <span>{text}</span>
    </button>
  );
  return (
    <div className="modal-backdrop new-vault-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal-card new-vault" role="dialog" aria-label="New vault" onSubmit={(e) => { e.preventDefault(); onCreate(kind, kind === 'world' && examples); }}>
        <h2>New vault</h2>
        <div className="new-vault-kinds" role="radiogroup" aria-label="Kind of vault">
          {card('world', <Globe2 size={26} />, 'World building', 'For a world, a novel or a campaign. Starts with a short tour of maps, stamp packs, the timeline and Strata.')}
          {card('classic', <NotebookPen size={26} />, 'Classic', 'For notes, projects and everything else. Opens straight away.')}
        </div>
        <label className="new-vault-more" data-off={kind !== 'world'}>
          <input type="checkbox" checked={kind === 'world' && examples} disabled={kind !== 'world'} onChange={(e) => setExamples(e.target.checked)} />
          Add a small example world to look around in
        </label>
        <p>Both kinds have every feature.</p>
        <div className="new-vault-buttons">
          <button type="button" className="low-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="low-btn primary" autoFocus>Choose a folder</button>
        </div>
      </form>
    </div>
  );
};
