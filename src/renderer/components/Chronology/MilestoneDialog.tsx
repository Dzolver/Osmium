import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Flag, X } from 'lucide-react';
import { formatDate, parseDate, type ChronologyIndex } from '../../../shared/chronology/chronology';

interface MilestoneDialogProps {
  index: ChronologyIndex;
  /** Prefill (e.g. the line the user typed). */
  initial?: { date?: string; title?: string };
  onInsert: (line: string, dateText: string) => void;
  onClose: () => void;
  /** Field to start in (default year). Strata starts at month: the year comes from the click. */
  focus?: 'year' | 'month' | 'title';
  /** A line under the heading, e.g. where in time the user pointed. */
  hint?: string;
  /** Editing an existing milestone instead of adding one. */
  editing?: boolean;
}

/** Date picker for a milestone: a year with optional month and day, or an era. */
export const MilestoneDialog: React.FC<MilestoneDialogProps> = ({
  index,
  initial,
  onInsert,
  onClose,
  focus = 'year',
  hint,
  editing = false,
}) => {
  const cal = index.calendar;
  const initialParsed = initial?.date ? parseDate(initial.date, cal) : null;
  const initialEra =
    initial?.date && !initialParsed?.ok
      ? index.eras.find((e) => e.name.toLowerCase() === initial.date!.toLowerCase())
      : null;
  const [mode, setMode] = useState<'date' | 'era'>(initialEra ? 'era' : 'date');
  const [year, setYear] = useState(initialParsed?.ok ? String(initialParsed.date.year) : '');
  const [month, setMonth] = useState(
    initialParsed?.ok && initialParsed.date.month ? String(initialParsed.date.month) : ''
  );
  const [day, setDay] = useState(
    initialParsed?.ok && initialParsed.date.day ? String(initialParsed.date.day) : ''
  );
  const [era, setEra] = useState(initialEra?.path ?? index.eras[0]?.path ?? '');
  const [title, setTitle] = useState(initial?.title ?? '');
  const yearRef = useRef<HTMLInputElement | null>(null);

  const monthRef = useRef<HTMLSelectElement | null>(null);
  const titleRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    (focus === 'month' ? monthRef.current : focus === 'title' ? titleRef.current : yearRef.current)?.focus();
  }, [focus]);

  const dateText = useMemo(() => {
    if (mode === 'era') return index.eras.find((e) => e.path === era)?.name ?? '';
    if (!/^\d+$/.test(year)) return '';
    return formatDate({
      year: Number(year),
      month: month ? Number(month) : undefined,
      day: month && day ? Number(day) : undefined,
    });
  }, [mode, era, year, month, day, index.eras]);
  const check = mode === 'date' && dateText ? parseDate(dateText, cal) : null;
  const error =
    mode === 'date' && year && !/^\d+$/.test(year)
      ? 'Years are whole numbers from 0'
      : check && !check.ok
        ? check.error
        : null;
  const canInsert = Boolean(dateText) && !error;

  const submit = () => {
    if (!canInsert) return;
    onInsert(`@@ ${dateText}${title.trim() ? ` | ${title.trim()}` : ''}`, dateText);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card milestone-dialog"
        role="dialog"
        aria-label={editing ? 'Edit milestone' : 'Add milestone'}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
      >
        <div className="milestone-dialog-head">
          <Flag size={15} /> <strong>{editing ? 'Edit milestone' : 'Milestone'}</strong>
          <button
            className="icon-btn"
            style={{ marginLeft: 'auto' }}
            onClick={onClose}
            aria-label="Close"
          >
            <X size={14} />
          </button>
        </div>
        {hint && <div className="timeline-hint">{hint}</div>}
        <div className="milestone-mode" role="tablist">
          <button
            role="tab"
            aria-selected={mode === 'date'}
            className={mode === 'date' ? 'active' : ''}
            onClick={() => setMode('date')}
          >
            Date
          </button>
          <button
            role="tab"
            aria-selected={mode === 'era'}
            className={mode === 'era' ? 'active' : ''}
            disabled={index.eras.length === 0}
            title={
              index.eras.length === 0 ? 'Set up eras first (Settings → Chronology)' : undefined
            }
            onClick={() => setMode('era')}
          >
            Era
          </button>
        </div>
        {mode === 'date' ? (
          <div className="milestone-date">
            <label>
              Year
              <input
                ref={yearRef}
                className="low-input"
                inputMode="numeric"
                value={year}
                onChange={(e) => setYear(e.target.value.trim())}
                placeholder="1350"
              />
            </label>
            <label>
              Month
              <select
                ref={monthRef}
                className="low-input"
                aria-label="Month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              >
                <option value="">—</option>
                {Array.from({ length: cal.monthsPerYear }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Day
              <select
                className="low-input"
                value={day}
                disabled={!month}
                onChange={(e) => setDay(e.target.value)}
              >
                <option value="">—</option>
                {Array.from({ length: cal.daysPerMonth }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : (
          <select className="low-input" value={era} onChange={(e) => setEra(e.target.value)}>
            {index.eras.map((e) => (
              <option key={e.path} value={e.path}>
                {'  '.repeat(e.depth)}
                {e.name} ({e.startYear}–{e.endYear})
              </option>
            ))}
          </select>
        )}
        <input
          ref={titleRef}
          className="low-input"
          placeholder="Title (optional), e.g. The Blight"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        {error && <div className="timeline-warn">{error}</div>}
        <div className="milestone-preview">
          <code>
            {canInsert ? `@@ ${dateText}${title.trim() ? ` | ${title.trim()}` : ''}` : '@@ …'}
          </code>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button className="low-btn" onClick={onClose}>
            Cancel
          </button>
          <button className="low-btn primary" disabled={!canInsert} onClick={submit}>
            {editing ? 'Save' : 'Add milestone'}
          </button>
        </div>
      </div>
    </div>
  );
};
