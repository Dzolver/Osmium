import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, Clock, Search, Settings2 } from 'lucide-react';
import {
  daysPerYear,
  eraState,
  erasAtDepth,
  isDated,
  ordinalToDate,
  runChronoQuery,
  type ChronologyIndex,
  type ChronoNote,
  type EraState,
} from '../../../shared/chronology/chronology';
import type { ParsedNote, VaultChronologySettings, VaultSnapshot } from '../../../shared/types';
import { TimeBar, useWorldTime } from '../../map/TimeBar';
import { worldTime } from '../../map/worldTime';
import { TimelineSetupPanel } from './TimelineSetupPanel';

interface ChronologyViewProps {
  index: ChronologyIndex;
  notes: Record<string, ParsedNote>;
  chronology: VaultChronologySettings | undefined;
  readOnly?: boolean;
  onOpenNote: (path: string, line?: number) => void;
  onToast: (msg: string) => void;
  onSnapshot?: (snapshot: VaultSnapshot) => void;
  /** The 3D city (0.13); when given, a List | Strata switch appears. */
  renderStrata?: () => React.ReactNode;
}

const MODE_KEY = 'osmium.chronology.mode';

const ModeSwitch: React.FC<{ mode: 'list' | 'strata'; onChange: (m: 'list' | 'strata') => void }> = ({ mode, onChange }) => (
  <div className="segmented chronology-mode" role="tablist" aria-label="Chronology view">
    {(['list', 'strata'] as const).map((m) => (
      <button key={m} role="tab" aria-selected={mode === m} className={mode === m ? 'active' : ''} onClick={() => onChange(m)}>
        {m === 'list' ? 'List' : 'Strata'}
      </button>
    ))}
  </div>
);

/** Shows or hides the time scale, which is the same one the maps have (0.34). */
const YearSwitch: React.FC = () => (
  <button className={`low-btn${worldTime.shown ? ' active' : ''}`} aria-pressed={worldTime.shown} title="Pick a year. Maps show the same one" onClick={() => worldTime.show(!worldTime.shown)}>
    <Clock size={13} /> Year
  </button>
);

const MARK: Record<EraState, { label: string; text: string }> = {
  filled: { label: 'Has a milestone in this era', text: '■' },
  hollow: { label: 'Alive in this era but nothing written (gap)', text: '□' },
  absent: { label: 'Not alive in this era', text: '' },
};

/**
 * Chronology (List view): every dated note against the eras, filled where something is written,
 * hollow where there is a gap. The 3D Strata view builds on the same data in a later release.
 */
export const ChronologyView: React.FC<ChronologyViewProps> = ({
  index,
  notes,
  chronology,
  readOnly = false,
  onOpenNote,
  onToast,
  onSnapshot,
  renderStrata,
}) => {
  const [mode, setModeState] = useState<'list' | 'strata'>(() => {
    try {
      return localStorage.getItem(MODE_KEY) === 'strata' ? 'strata' : 'list';
    } catch {
      return 'list';
    }
  });
  // The command palette can switch the view ("Open Strata").
  useEffect(() => {
    const onMode = (e: Event) => {
      const m = (e as CustomEvent<'list' | 'strata'>).detail;
      if (m === 'list' || m === 'strata') setMode(m);
    };
    window.addEventListener('osmium:chronology-mode', onMode);
    return () => window.removeEventListener('osmium:chronology-mode', onMode);
  });
  const setMode = (m: 'list' | 'strata') => {
    setModeState(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      /* storage unavailable */
    }
  };
  useWorldTime();
  const now = worldTime.year;
  const marks = useMemo(() => {
    const days = daysPerYear(index.calendar);
    const out = new Set<number>();
    for (const e of index.eras) if (Number.isFinite(e.startYear)) out.add(e.startYear);
    for (const n of index.notes.values()) {
      if (n.from !== null) out.add(Math.floor(n.from / days));
      for (const m of n.milestones) if (m.at !== null && m.precision !== 'era') out.add(Math.floor(m.at / days));
    }
    return [...out].sort((a, b) => a - b);
  }, [index]);
  const maxDepth = index.eras.reduce((m, e) => Math.max(m, e.depth), 0);
  const [depth, setDepth] = useState(0);
  const [query, setQuery] = useState('');
  const [gapsOnly, setGapsOnly] = useState(false);
  // Large vaults: render the table a page at a time (20k rows x 30 eras would be ~1M cells).
  const PAGE = 300;
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => setLimit(PAGE), [query, depth, gapsOnly]);
  const needsSetup = !chronology?.calendar || index.eras.length === 0;
  // Once setup is showing it stays open (adding the first era shouldn't hide the form).
  const [showSetup, setShowSetup] = useState(needsSetup);
  useEffect(() => {
    if (needsSetup) setShowSetup(true);
  }, [needsSetup]);
  const eras = erasAtDepth(index, Math.min(depth, maxDepth));
  const year = (o: number | null) => (o === null ? null : ordinalToDate(o, index.calendar).year);

  const { rows, error } = useMemo(() => {
    let list: ChronoNote[] = Array.from(index.notes.values()).filter(isDated);
    let err: string | null = null;
    if (query.trim()) {
      const res = runChronoQuery(index, query);
      err = res.error;
      const keep = new Set(res.results.map((r) => r.path));
      list = list.filter((n) => keep.has(n.path));
    }
    if (gapsOnly) list = list.filter((n) => eras.some((e) => eraState(n, e, index) === 'hollow'));
    list.sort((a, b) => (a.from ?? 0) - (b.from ?? 0) || a.name.localeCompare(b.name));
    return { rows: list, error: err };
  }, [index, query, gapsOnly, eras]);

  const totals = useMemo(() => {
    let hollow = 0;
    let warnings = 0;
    for (const n of index.notes.values()) {
      if (!isDated(n)) continue;
      hollow += eras.filter((e) => eraState(n, e, index) === 'hollow').length;
      warnings += n.warnings.length + n.milestones.filter((m) => m.error || m.outOfOrder).length;
    }
    return { hollow, warnings };
  }, [index, eras]);

  const openAt = (n: ChronoNote, era?: { from: number; to: number }) => {
    const m = era
      ? n.milestones.find((x) => x.at !== null && x.at <= era.to && (x.atEnd ?? x.at) >= era.from)
      : null;
    onOpenNote(n.path, m ? m.line : undefined);
  };

  if (renderStrata && mode === 'strata') {
    return (
      <div className="chronology-view chronology-strata">
        <div className="chronology-modebar">
          <CalendarClock size={15} />
          <span className="gallery-title">Chronology</span>
          <ModeSwitch mode={mode} onChange={setMode} />
          <YearSwitch />
        </div>
        {renderStrata()}
        {worldTime.shown && <div className="time-foot"><TimeBar className="below" marks={marks} /></div>}
      </div>
    );
  }

  return (
    <div className="chronology-view">
      <div className="gallery-toolbar">
        <CalendarClock size={15} />
        <span className="gallery-title">Chronology</span>
        {renderStrata && <ModeSwitch mode={mode} onChange={setMode} />}
        <YearSwitch />
        <span className="gallery-count">
          {rows.length} dated note{rows.length === 1 ? '' : 's'} · {index.eras.length} era
          {index.eras.length === 1 ? '' : 's'} · {index.calendar.monthsPerYear} ×{' '}
          {index.calendar.daysPerMonth} calendar
        </span>
        <div
          className="gallery-search chronology-search"
          title='Try: tag:crop hollow era:"Second Age"  ·  population:>3000 @ 1300..1400  ·  allied:[[Iron Pact]]'
        >
          <Search size={13} />
          <input
            aria-label="Filter the timeline"
            placeholder='Filter: name, tag:x, era:"…", hollow, population:>100, @ 1300..1400'
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {maxDepth > 0 && (
          <label className="gallery-check">
            Eras
            <select
              className="low-input"
              value={depth}
              onChange={(e) => setDepth(Number(e.target.value))}
            >
              {Array.from({ length: maxDepth + 1 }, (_, d) => (
                <option key={d} value={d}>
                  {d === 0 ? 'Top level' : `Level ${d + 1}`}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="gallery-check">
          <input
            type="checkbox"
            checked={gapsOnly}
            onChange={(e) => setGapsOnly(e.target.checked)}
          />
          Gaps only
        </label>
        <button
          className={`low-btn ${showSetup ? 'active' : ''}`}
          style={{ marginLeft: 'auto' }}
          onClick={() => setShowSetup((v) => !v)}
        >
          <Settings2 size={13} /> {showSetup ? 'Hide setup' : 'Timeline setup'}
        </button>
      </div>

      <div className="chronology-body">
        {showSetup && (
          <div className="chronology-setup-card">
            {needsSetup && (
              <p className="timeline-hint">
                Set up this world&apos;s timeline: its calendar, then its eras. Notes then get a
                lifespan with <code>start:</code> and <code>end:</code>, and dated milestones with{' '}
                <code>@@ 1350 | Title</code>.
              </p>
            )}
            <TimelineSetupPanel
              index={index}
              notes={notes}
              chronology={chronology}
              readOnly={readOnly}
              onOpenNote={(p) => onOpenNote(p)}
              onToast={onToast}
              onSnapshot={onSnapshot}
            />
          </div>
        )}

        {index.events.length > 0 && (
          <div className="chronology-events" aria-label="Events">
            {index.events.map((ev) => (
              <button
                key={ev.path}
                className="chronology-event"
                title={`Show notes with something written during ${ev.name}`}
                onClick={() => setQuery(`event:"${ev.name}"`)}
              >
                {ev.name}{' '}
                <span>
                  {year(ev.from)}–{ev.to === null ? '…' : year(ev.to)}
                </span>
              </button>
            ))}
          </div>
        )}

        {error && <div className="timeline-warn chronology-error">{error}</div>}
        {totals.warnings > 0 && (
          <div className="chronology-note">
            <AlertTriangle size={13} /> {totals.warnings} date problem
            {totals.warnings === 1 ? '' : 's'} (out of order, unknown era or outside the lifespan):
            open a note to see the warning on its card.
          </div>
        )}

        {rows.length === 0 && !error ? (
          <div className="timeline-empty">
            {index.notes.size && Array.from(index.notes.values()).some(isDated)
              ? 'Nothing matches.'
              : 'No dated notes yet. Give a note a start: property, or add a milestone with @@.'}
          </div>
        ) : (
          <div className="chronology-table-wrap">
            <table className="chronology-table">
              <thead>
                <tr>
                  <th scope="col">Note</th>
                  <th scope="col">Lifespan</th>
                  {eras.map((e) => (
                    <th
                      key={e.path}
                      scope="col"
                      className={`era-col${now !== null && now >= e.startYear && now <= e.endYear ? ' now' : ''}`}
                      title={`${e.name}: ${e.startYear}–${e.endYear}`}
                    >
                      <span>{e.name}</span>
                      <small>
                        {e.startYear}–{e.endYear}
                      </small>
                    </th>
                  ))}
                  <th scope="col" className="num">
                    Milestones
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((n) => {
                  const problems =
                    n.warnings.length + n.milestones.filter((m) => m.error || m.outOfOrder).length;
                  return (
                    <tr key={n.path} className={now !== null && !worldTime.alive(n.path, now) ? 'away' : undefined}>
                      <th scope="row">
                        <button className="link-btn" onClick={() => onOpenNote(n.path)}>
                          {n.name}
                        </button>
                        {problems > 0 && (
                          <span
                            className="chronology-warn"
                            title={n.warnings.join('\n') || 'A milestone has a date problem'}
                          >
                            <AlertTriangle size={12} />
                          </span>
                        )}
                      </th>
                      <td className="num">
                        {n.startLabel ?? '?'} – {n.endLabel ?? '…'}
                      </td>
                      {eras.map((e) => {
                        const st = eraState(n, e, index);
                        return (
                          <td key={e.path} className={`era-cell era-${st}`}>
                            {st !== 'absent' && (
                              <button
                                className="era-mark"
                                aria-label={`${n.name}, ${e.name}: ${MARK[st].label}`}
                                title={MARK[st].label}
                                onClick={() => openAt(n, e)}
                              >
                                {MARK[st].text}
                              </button>
                            )}
                          </td>
                        );
                      })}
                      <td className="num">{n.milestones.length}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {rows.length > limit && (
              <div className="chronology-more">
                Showing {limit.toLocaleString()} of {rows.length.toLocaleString()} notes.
                <button className="low-btn" onClick={() => setLimit((l) => l + PAGE * 3)}>
                  Show more
                </button>
                <span className="timeline-hint">Or narrow it with the filter above.</span>
              </div>
            )}
          </div>
        )}
        {totals.hollow > 0 && (
          <div className="chronology-legend">
            ■ something written in that era · □ alive then but nothing written ({totals.hollow} gap
            {totals.hollow === 1 ? '' : 's'}) · blank = not alive
          </div>
        )}
      </div>
      {worldTime.shown && <div className="time-foot"><TimeBar className="below" marks={marks} /></div>}
    </div>
  );
};
