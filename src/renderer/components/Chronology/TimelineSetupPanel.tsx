import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, ExternalLink, Plus } from 'lucide-react';
import {
  calendarConflicts,
  CALENDAR_LIMITS,
  normalizeCalendar,
  type ChronologyIndex,
} from '../../../shared/chronology/chronology';
import type { ParsedNote, VaultChronologySettings, VaultSnapshot } from '../../../shared/types';
import { chronoSources } from './useChronology';

interface TimelineSetupPanelProps {
  index: ChronologyIndex;
  notes: Record<string, ParsedNote>;
  chronology: VaultChronologySettings | undefined;
  readOnly?: boolean;
  onOpenNote: (path: string) => void;
  onToast: (msg: string) => void;
  /** The vault after a change made here (so the window shows new era notes at once). */
  onSnapshot?: (snapshot: VaultSnapshot) => void;
}

const safeName = (s: string) => s.trim().replace(/[\\/:*?"<>|#^[\]]/g, '-');

/**
 * Timeline setup: the calendar first, then eras. Used in Settings → Chronology and from the
 * Chronology view when the timeline isn't set up yet.
 */
export const TimelineSetupPanel: React.FC<TimelineSetupPanelProps> = ({
  index,
  notes,
  chronology,
  readOnly = false,
  onOpenNote,
  onToast,
  onSnapshot,
}) => {
  const saved = chronology?.calendar;
  const [months, setMonths] = useState(String(saved?.monthsPerYear ?? 12));
  const [days, setDays] = useState(String(saved?.daysPerMonth ?? 30));
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [eraName, setEraName] = useState('');
  const [eraStart, setEraStart] = useState('');
  const [eraEnd, setEraEnd] = useState('');
  const [eraParent, setEraParent] = useState('');

  const next = normalizeCalendar({ monthsPerYear: Number(months), daysPerMonth: Number(days) });
  const valid = Number(months) === next.monthsPerYear && Number(days) === next.daysPerMonth;
  const changing =
    !saved ||
    saved.monthsPerYear !== next.monthsPerYear ||
    saved.daysPerMonth !== next.daysPerMonth;
  const conflicts = useMemo(
    () => (changing && valid ? calendarConflicts(chronoSources(notes), next) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notes, next.monthsPerYear, next.daysPerMonth, changing, valid]
  );

  const saveCalendar = async () => {
    if (saved && conflicts.length && !confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    try {
      const res = await window.osmium.setChronologyCalendar(next);
      onToast(
        res.status === 'requested'
          ? 'Calendar change sent to the Vault Master for approval'
          : `Calendar saved: ${next.monthsPerYear} months × ${next.daysPerMonth} days`
      );
      setConfirming(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const addEra = async () => {
    const name = eraName.trim();
    const s = Number(eraStart);
    const e = Number(eraEnd);
    if (!name || !Number.isInteger(s) || !Number.isInteger(e) || s < 0 || e < s) {
      onToast('An era needs a name, a start year and an end year (whole numbers, end ≥ start).');
      return;
    }
    if (index.eras.some((x) => x.name.toLowerCase() === name.toLowerCase())) {
      onToast(`There is already an era called "${name}".`);
      return;
    }
    const parent = index.eras.find((x) => x.path === eraParent);
    const content = [
      '---',
      'tags: [era]',
      `start: ${s}`,
      `end: ${e}`,
      ...(parent ? [`parent: "${parent.name.replace(/"/g, '')}"`] : []),
      '---',
      `# ${name}`,
      '',
    ].join('\n');
    setBusy(true);
    try {
      const res = await window.osmium.createNote(`Eras/${safeName(name)}.md`, content);
      onSnapshot?.(res.snapshot);
      setEraName('');
      setEraStart(String(e + 1));
      setEraEnd('');
      onToast(`Era "${name}" created`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="timeline-setup">
      <section>
        <h3>1. Calendar</h3>
        <p className="timeline-hint">
          How this world counts time. Years start at 0; there are no negative years.
        </p>
        <div className="timeline-row">
          <label>
            Months per year
            <input
              className="low-input"
              type="number"
              min={CALENDAR_LIMITS.monthsMin}
              max={CALENDAR_LIMITS.monthsMax}
              value={months}
              disabled={readOnly}
              onChange={(e) => {
                setMonths(e.target.value);
                setConfirming(false);
              }}
            />
          </label>
          <label>
            Days per month
            <input
              className="low-input"
              type="number"
              min={CALENDAR_LIMITS.daysMin}
              max={CALENDAR_LIMITS.daysMax}
              value={days}
              disabled={readOnly}
              onChange={(e) => {
                setDays(e.target.value);
                setConfirming(false);
              }}
            />
          </label>
          <button
            className="low-btn primary"
            disabled={readOnly || busy || !valid || !changing}
            onClick={() => void saveCalendar()}
          >
            <Check size={13} />{' '}
            {saved ? (confirming ? 'Change anyway' : 'Save calendar') : 'Save calendar'}
          </button>
        </div>
        {!valid && (
          <div className="timeline-warn">
            Months: {CALENDAR_LIMITS.monthsMin}–{CALENDAR_LIMITS.monthsMax}; days:{' '}
            {CALENDAR_LIMITS.daysMin}–{CALENDAR_LIMITS.daysMax}.
          </div>
        )}
        {saved && changing && valid && conflicts.length > 0 && (
          <div className="timeline-warn" role="alert">
            <AlertTriangle size={13} /> {conflicts.length} date{conflicts.length === 1 ? '' : 's'}{' '}
            would no longer fit. Nothing is rewritten; you fix them yourself.
            <ul>
              {conflicts.slice(0, 12).map((c, i) => (
                <li key={i}>
                  <button className="link-btn" onClick={() => onOpenNote(c.path)}>
                    {c.path.replace(/\.md$/, '')}
                  </button>{' '}
                  {c.where} {c.value}: {c.problem}
                </li>
              ))}
              {conflicts.length > 12 && <li>…and {conflicts.length - 12} more</li>}
            </ul>
          </div>
        )}
      </section>

      <section>
        <h3>2. Eras</h3>
        <p className="timeline-hint">
          Eras are notes tagged <code>era</code>. Eras at the same level can&apos;t overlap; an era
          can sit inside another.
        </p>
        {index.eras.length === 0 ? (
          <div className="timeline-empty">No eras yet. Add the first one below.</div>
        ) : (
          <table className="timeline-eras">
            <thead>
              <tr>
                <th>Era</th>
                <th>Years</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {index.eras.map((era) => (
                <tr key={era.path}>
                  <td style={{ paddingLeft: 8 + era.depth * 16 }}>
                    {era.name}
                    {era.warnings.length > 0 && (
                      <span className="timeline-era-warn" title={era.warnings.join('\n')}>
                        <AlertTriangle size={12} /> {era.warnings[0]}
                      </span>
                    )}
                  </td>
                  <td className="num">
                    {Number.isFinite(era.startYear) ? `${era.startYear}–${era.endYear}` : '—'}
                  </td>
                  <td>
                    <button
                      className="icon-btn"
                      title="Open the era note"
                      onClick={() => onOpenNote(era.path)}
                    >
                      <ExternalLink size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!readOnly && (
          <div className="timeline-row timeline-add-era">
            <input
              className="low-input"
              placeholder="Era name"
              value={eraName}
              onChange={(e) => setEraName(e.target.value)}
            />
            <input
              className="low-input"
              type="number"
              min={0}
              placeholder="Start year"
              value={eraStart}
              onChange={(e) => setEraStart(e.target.value)}
            />
            <input
              className="low-input"
              type="number"
              min={0}
              placeholder="End year"
              value={eraEnd}
              onChange={(e) => setEraEnd(e.target.value)}
            />
            <select
              className="low-input"
              value={eraParent}
              onChange={(e) => setEraParent(e.target.value)}
              title="Sits inside"
            >
              <option value="">Top level</option>
              {index.eras.map((era) => (
                <option key={era.path} value={era.path}>
                  Inside {era.name}
                </option>
              ))}
            </select>
            <button className="low-btn" disabled={busy} onClick={() => void addEra()}>
              <Plus size={13} /> Add era
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
