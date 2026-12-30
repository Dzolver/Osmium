import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { splitNotices } from '../../../shared/notices';

/** The open-source software Nebulore is made of, with its licenses. The list is written by scripts/third-party.mjs. */
export const LicensesModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    let on = true;
    void import('../../../../THIRD-PARTY-NOTICES.txt?raw').then((m) => on && setText(m.default));
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', key, true);
    return () => {
      on = false;
      window.removeEventListener('keydown', key, true);
    };
  }, [onClose]);
  const parts = useMemo(() => splitNotices(text), [text]);
  const q = query.trim().toLowerCase();
  const shown = q ? parts.filter((p) => p.names.some((n) => n.toLowerCase().includes(q))) : parts;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card licenses" role="dialog" aria-modal="true" aria-label="Licenses" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>Licenses</h2>
          <button className="icon-btn" title="Close" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </header>
        <p>Nebulore is made with this open-source software. Thank you to everyone who works on it.</p>
        <input className="low-input" autoFocus placeholder="Find a name" aria-label="Find a name" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="licenses-list" tabIndex={0}>
          {shown.map((p) => (
            <details key={p.names[0]}>
              <summary>
                <b>{p.names[0]}</b>
                {p.names.length > 1 && <span>and {p.names.length - 1} more with the same text</span>}
              </summary>
              {p.names.length > 1 && <p>{p.names.join(', ')}</p>}
              <pre>{p.text}</pre>
            </details>
          ))}
          {text && !shown.length && <p>Nothing by that name.</p>}
        </div>
      </div>
    </div>
  );
};
