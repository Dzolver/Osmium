import React, { useMemo, useRef, useState } from 'react';
import { BookOpenText, Braces, File, FileText, PencilRuler, ScrollText, UserRound, X } from 'lucide-react';
import { checkNoteTitle, findTemplate, NOTE_TEMPLATES, type TemplateId } from '../../../shared/noteTemplates';

interface Props {
  folder: string;
  initialTemplate: TemplateId;
  skipByDefault: boolean;
  onSkipChange: (skip: boolean) => void;
  onCreate: (title: string, template: TemplateId) => void;
  onClose: () => void;
}

const ICONS: Record<TemplateId, React.ReactNode> = {
  blank: <File size={18} />,
  profile: <UserRound size={18} />,
  'design-document': <PencilRuler size={18} />,
  'literature-event': <ScrollText size={18} />,
  'coding-specification': <Braces size={18} />,
  'light-novel-chapter': <BookOpenText size={18} />,
};

/** New note: a name, and a template if wanted (0.14). Enter creates. */
export const NewNoteModal: React.FC<Props> = ({ folder, initialTemplate, skipByDefault, onSkipChange, onCreate, onClose }) => {
  const [title, setTitle] = useState('');
  const [template, setTemplate] = useState<TemplateId>(initialTemplate);
  const cards = useRef<HTMLDivElement>(null);
  const check = useMemo(() => checkNoteTitle(title), [title]);
  const chosen = findTemplate(template);
  const headings = chosen.body.match(/^## .+$/gm)?.map((h) => h.slice(3)) ?? [];

  const move = (e: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 2, ArrowUp: -2 }[e.key];
    if (!step) return;
    e.preventDefault();
    const at = NOTE_TEMPLATES.findIndex((t) => t.id === template);
    const next = Math.min(NOTE_TEMPLATES.length - 1, Math.max(0, at + step));
    setTemplate(NOTE_TEMPLATES[next].id);
    (cards.current?.children[next] as HTMLElement | undefined)?.focus();
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <form
        className="modal-card new-note"
        role="dialog"
        aria-label="New note"
        onSubmit={(e) => {
          e.preventDefault();
          if (check.ok) onCreate(check.title, template);
        }}
      >
        <div className="new-note-head">
          <h2>New note</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <label className="new-note-name">
          <span>Name</span>
          <input
            autoFocus
            className="low-input"
            placeholder="Untitled"
            value={title}
            maxLength={160}
            aria-invalid={!check.ok || undefined}
            onChange={(e) => setTitle(e.target.value)}
          />
          <small className={check.ok ? '' : 'nd-error'}>{check.ok ? `In ${folder || 'the vault’s main folder'}` : check.error}</small>
        </label>
        <div className="settings-label" id="new-note-templates">
          Start from
        </div>
        <div className="template-grid" role="radiogroup" aria-labelledby="new-note-templates" ref={cards} onKeyDown={move}>
          {NOTE_TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={t.id === template}
              tabIndex={t.id === template ? 0 : -1}
              className={`template-card ${t.id === template ? 'active' : ''}`}
              onClick={() => setTemplate(t.id)}
              onDoubleClick={() => check.ok && onCreate(check.title, t.id)}
            >
              {ICONS[t.id]}
              <span>
                <b>{t.name}</b>
                <small>{t.description}</small>
              </span>
            </button>
          ))}
        </div>
        <p className="new-note-outline">
          <FileText size={13} />
          {headings.length ? <span>Sections: {headings.join(' · ')}</span> : <span>An empty page with the title at the top.</span>}
        </p>
        <div className="new-note-foot">
          <label title="You can still pick a template with Ctrl+N or from the command palette.">
            <input type="checkbox" checked={skipByDefault} onChange={(e) => onSkipChange(e.target.checked)} /> Make the New Note buttons
            skip this and create a blank note
          </label>
          <button type="submit" className="low-btn primary" disabled={!check.ok}>
            Create note
          </button>
        </div>
      </form>
    </div>
  );
};
