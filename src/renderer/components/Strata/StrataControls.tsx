import { shownColor } from '../../../shared/colorVision';
import React from 'react';
import { X } from 'lucide-react';
import type { ChronologyIndex } from '../../../shared/chronology/chronology';
import { STRATA_SHAPES, type StrataShape } from '../../../shared/strata/strataModel';
import type { GraphGroupRule } from '../../../shared/types';
import { Check, Section, Segmented, Slider } from '../Graph/GraphControls';
import type { StrataDetail } from './strataScene';

export interface StrataPrefs {
  detail: StrataDetail;
  showStragglers: boolean;
  depth: number;
  hollowUpTo: number | null;
  /** 0..1: how much more links widen a building. */
  sizeByLinks: number;
  /** Note names at the foot of each stack. */
  showNames: boolean;
  /** Name label size in px. */
  labelSize: number;
  /** The controls side panel is open. */
  panelOpen: boolean;
}

export const LABEL_SIZE_MIN = 10;
export const LABEL_SIZE_MAX = 24;

interface Props {
  prefs: StrataPrefs;
  onPrefs: (next: StrataPrefs) => void;
  index: ChronologyIndex;
  eraFilter: string[];
  onEraFilter: (next: string[]) => void;
  groups: GraphGroupRule[];
  shapes: Record<string, StrataShape>;
  /** null: shapes can't be changed here (someone else's session). */
  onShapes: ((next: Record<string, StrataShape>) => void) | null;
  onClose: () => void;
}

/** The Strata settings, in a side panel like the graph's controls. */
export const StrataControls: React.FC<Props> = ({
  prefs,
  onPrefs,
  index,
  eraFilter,
  onEraFilter,
  groups,
  shapes,
  onShapes,
  onClose,
}) => {
  const set = (patch: Partial<StrataPrefs>) => onPrefs({ ...prefs, ...patch });
  const maxDepth = index.eras.reduce((m, e) => Math.max(m, e.depth), 0);
  const eras = index.eras.filter((e) => Number.isFinite(e.from)).sort((a, b) => a.from - b.from || a.depth - b.depth);
  const levelEras = eras.filter((e) => e.depth === prefs.depth);
  return (
    <div className="graph-controls strata-controls" style={{ width: 280 }} aria-label="Strata controls">
      <div className="gc-header">
        <span>Strata Controls</span>
        <button className="icon-btn" onClick={onClose} title="Close controls" aria-label="Close controls">
          <X size={14} />
        </button>
      </div>

      <Section title="Labels" open>
        <Check label="Show note names" checked={prefs.showNames} onChange={(v) => set({ showNames: v })} />
        <Slider
          label="Name size"
          value={prefs.labelSize}
          min={LABEL_SIZE_MIN}
          max={LABEL_SIZE_MAX}
          step={1}
          format={(v) => `${v}px`}
          hint="How big the names at the foot of the buildings are (era labels follow)"
          onChange={(v) => set({ labelSize: v })}
        />
      </Section>

      <Section title="Buildings" open>
        <Slider
          label="Size by links"
          value={prefs.sizeByLinks}
          min={0}
          max={1}
          step={0.05}
          format={(v) => (v === 0 ? 'Off' : `${Math.round(v * 100)}%`)}
          hint="Make well-linked notes wider, like bigger nodes in the graph"
          onChange={(v) => set({ sizeByLinks: v })}
        />
        <Check
          label="Show undated notes"
          hint="Notes without dates, as low slabs on the ground"
          checked={prefs.showStragglers}
          onChange={(v) => set({ showStragglers: v })}
        />
        <Segmented<StrataDetail>
          label="Detail"
          value={prefs.detail}
          options={[
            { id: 'low', label: 'Low', title: 'For older or built-in graphics' },
            { id: 'medium', label: 'Medium' },
            { id: 'high', label: 'High', title: 'For a strong graphics card' },
          ]}
          onChange={(v) => set({ detail: v })}
        />
        <p className="gc-hint">Near buildings are drawn in full; the rest of the city becomes points.</p>
      </Section>

      <Section title="Eras" open>
        {maxDepth > 0 && (
          <Segmented<string>
            label="Floors follow"
            value={String(prefs.depth)}
            options={Array.from({ length: maxDepth + 1 }, (_, d) => ({
              id: String(d),
              label: d === 0 ? 'Top level' : `Level ${d + 1}`,
            }))}
            onChange={(v) => set({ depth: Number(v), hollowUpTo: null })}
          />
        )}
        <div className="gc-field">
          <span className="gc-label">Show notes alive in</span>
          <div className="strata-era-list" role="group" aria-label="Eras to show">
            <label className="strata-era-option">
              <input type="checkbox" checked={eraFilter.length === 0} onChange={() => onEraFilter([])} />
              <span>All eras</span>
            </label>
            {eras.map((e) => (
              <label key={e.path} className="strata-era-option" style={{ paddingLeft: 8 + e.depth * 14 }}>
                <input
                  type="checkbox"
                  checked={eraFilter.includes(e.path)}
                  onChange={(ev) =>
                    onEraFilter(ev.target.checked ? [...eraFilter, e.path] : eraFilter.filter((p) => p !== e.path))
                  }
                />
                <span>{e.name}</span>
                <em>
                  {e.startYear}–{e.endYear}
                </em>
              </label>
            ))}
            {eras.length === 0 && <span className="gc-hint">No eras yet: set up the timeline in the List view.</span>}
          </div>
        </div>
        <label className="gc-field" title="Show gaps (hollow floors) only up to this era">
          <span className="gc-label">Show gaps up to</span>
          <select
            className="low-input"
            value={prefs.hollowUpTo ?? ''}
            onChange={(e) => set({ hollowUpTo: e.target.value === '' ? null : Number(e.target.value) })}
          >
            <option value="">All eras</option>
            {levelEras.map((e, i) => (
              <option key={e.path} value={i}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
      </Section>

      <Section title="Shapes" open={false}>
        {groups.length === 0 ? (
          <p className="gc-hint">Add colour groups in the Graph controls; each group can then have its own building shape.</p>
        ) : (
          groups.map((g) => (
            <label key={g.id} className="gc-field strata-shape-row">
              <span className="strata-swatch" style={{ background: shownColor(g.color) }} />
              <span className="strata-group-query" title={g.query}>
                {g.query}
              </span>
              <select
                className="low-input"
                aria-label={`Shape for ${g.query}`}
                disabled={!onShapes}
                value={shapes[g.id] ?? 'square'}
                onChange={(e) => onShapes?.({ ...shapes, [g.id]: e.target.value as StrataShape })}
              >
                {STRATA_SHAPES.map((sh) => (
                  <option key={sh} value={sh}>
                    {sh[0].toUpperCase() + sh.slice(1)}
                  </option>
                ))}
              </select>
            </label>
          ))
        )}
        {!onShapes && <p className="gc-hint">In this session the Vault Master sets the shapes.</p>}
      </Section>
    </div>
  );
};
