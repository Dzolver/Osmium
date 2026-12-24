import React, { useState } from 'react';
import { Bookmark, Pin, PinOff, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react';
import { shownColor } from '../../../shared/colorVision';
import { DEFAULT_GRAPH_SETTINGS, GRAPH_MUTED_SWATCHES } from '../../../shared/constants';
import {
  applyGraphView,
  captureGraphView,
  GRAPH_PHYSICS_PRESETS,
  GRAPH_STYLE_DEFAULTS,
  type ResolvedGraphSettings,
} from '../../../shared/graph/graphSettings';
import type {
  GraphColorBy,
  GraphGroupRule,
  GraphLabelMode,
  GraphLinkStyle,
  GraphNodeShape,
  GraphNodeStyle,
  GraphSettings,
  ParsedNote,
  VaultEntry,
} from '../../../shared/types';
import { FilterSuggestInput } from '../Common/FilterSuggestInput';

interface Props {
  settings: GraphSettings;
  resolved: ResolvedGraphSettings;
  isLocal: boolean;
  compact: boolean;
  entries: VaultEntry[];
  allTags: Array<{ tag: string; count: number }>;
  notes: Record<string, ParsedNote>;
  onUpdateSettings: (next: GraphSettings) => void;
  onClose: () => void;
  onPinAll: () => void;
  onUnpinAll: () => void;
}

export const Section: React.FC<{
  title: string;
  open?: boolean;
  children: React.ReactNode;
  extra?: React.ReactNode;
}> = ({ title, open = false, children, extra }) => (
  <details className="gc-section" open={open}>
    <summary>
      <span>{title}</span>
      {extra && (
        <span className="gc-summary-extra" onClick={(e) => e.preventDefault()}>
          {extra}
        </span>
      )}
    </summary>
    <div className="gc-body">{children}</div>
  </details>
);

export const Slider: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format?: (v: number) => string;
  hint?: string;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step, format, hint, onChange }) => (
  <label className="gc-slider" title={hint}>
    <span className="gc-row">
      <span>{label}</span>
      <span className="gc-value">{format ? format(value) : value}</span>
    </span>
    <input
      type="range"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  </label>
);

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label?: string;
  value: T;
  options: Array<{ id: T; label: React.ReactNode; title?: string }>;
  onChange: (v: T) => void;
}) {
  return (
    <div className="gc-field">
      {label && <span className="gc-label">{label}</span>}
      <div className="gc-seg" role="radiogroup">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={value === o.id}
            title={o.title}
            className={value === o.id ? 'active' : ''}
            onClick={() => onChange(o.id)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export const Check: React.FC<{
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
}> = ({ label, checked, onChange, hint }) => (
  <label className="gc-check" title={hint}>
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    {label}
  </label>
);

const ShapeIcon: React.FC<{ shape: GraphNodeShape }> = ({ shape }) => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
    {shape === 'circle' && <circle cx="7" cy="7" r="5" fill="currentColor" />}
    {shape === 'square' && (
      <rect x="2.2" y="2.2" width="9.6" height="9.6" rx="1.4" fill="currentColor" />
    )}
    {shape === 'diamond' && <path d="M7 1.2 12.8 7 7 12.8 1.2 7Z" fill="currentColor" />}
    {shape === 'hexagon' && <path d="M7 1.3 12 4.1v5.8L7 12.7 2 9.9V4.1Z" fill="currentColor" />}
  </svg>
);

const pct = (v: number) => `${Math.round(v * 100)}%`;
const times = (v: number) => (v === 0 ? 'Off' : `${v.toFixed(1)}×`);

/** Graph Controls drawer: views & presets, filters, groups, nodes, labels, links, motion, forces, colours. */
export const GraphControls: React.FC<Props> = ({
  settings,
  resolved: r,
  isLocal,
  compact,
  entries,
  allTags,
  notes,
  onUpdateSettings,
  onClose,
  onPinAll,
  onUnpinAll,
}) => {
  const set = (patch: Partial<GraphSettings>) => onUpdateSettings({ ...settings, ...patch });
  const [viewName, setViewName] = useState('');
  const pinnedCount = Object.keys(r.pinned).length;

  const updateGroup = (id: string, patch: Partial<GraphGroupRule>) =>
    set({
      groups: settings.groups.map((g) => (g.id === id ? { ...g, ...patch } : g)),
    });
  const addGroup = () => {
    const color = GRAPH_MUTED_SWATCHES[settings.groups.length % GRAPH_MUTED_SWATCHES.length];
    set({
      groups: [
        ...settings.groups,
        { id: `grp-${Date.now()}`, query: 'folder:', color, enabled: true },
      ],
    });
  };

  const saveView = () => {
    const name = viewName.trim() || `View ${r.savedViews.length + 1}`;
    const existing = r.savedViews.find((v) => v.name.toLowerCase() === name.toLowerCase());
    const view = captureGraphView(settings, name, existing?.id);
    set({
      savedViews: existing
        ? r.savedViews.map((v) => (v.id === existing.id ? view : v))
        : [...r.savedViews, view],
    });
    setViewName('');
  };

  return (
    <div className="graph-controls" style={{ width: compact ? 252 : 300 }}>
      <div className="gc-header">
        <span>Graph Controls</span>
        <button className="icon-btn" onClick={onClose} title="Close controls">
          <X size={14} />
        </button>
      </div>

      <Section title="Views & presets" open>
        <div className="gc-chips">
          {GRAPH_PHYSICS_PRESETS.map((p) => (
            <button key={p.id} className="gc-chip" title={p.hint} onClick={() => set(p.values)}>
              {p.label}
            </button>
          ))}
        </div>
        {r.savedViews.length > 0 && (
          <div className="gc-views">
            {r.savedViews.map((v) => (
              <div key={v.id} className="gc-view">
                <button
                  className="gc-view-apply"
                  title="Switch to this view"
                  onClick={() => onUpdateSettings(applyGraphView(settings, v))}
                >
                  <Bookmark size={12} />
                  <span>{v.name}</span>
                </button>
                <button
                  className="icon-btn"
                  title="Delete view"
                  onClick={() =>
                    set({
                      savedViews: r.savedViews.filter((x) => x.id !== v.id),
                    })
                  }
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="gc-inline">
          <input
            className="low-input"
            placeholder="Name this view…"
            value={viewName}
            maxLength={60}
            onChange={(e) => setViewName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && saveView()}
          />
          <button
            className="low-btn"
            onClick={saveView}
            title="Save the current look, physics and filters as a view"
          >
            <Save size={13} />
          </button>
        </div>
        <Check
          label="Show minimap"
          checked={r.showMinimap}
          onChange={(v) => set({ showMinimap: v })}
        />
      </Section>

      <Section title="Filters" open={!compact}>
        <FilterSuggestInput
          value={settings.searchQuery}
          onChange={(next) => set({ searchQuery: next })}
          entries={entries}
          allTags={allTags}
          notes={notes}
          placeholder="folder:, path:, tag:#, prop:k=v"
        />
        {isLocal && (
          <>
            <Slider
              label="Neighbourhood depth"
              value={settings.localDepth}
              min={1}
              max={3}
              step={1}
              onChange={(v) => set({ localDepth: v })}
            />
            <Check
              label="Incoming links"
              checked={settings.localIncludeIncoming}
              onChange={(v) => set({ localIncludeIncoming: v })}
            />
            <Check
              label="Outgoing links"
              checked={settings.localIncludeOutgoing}
              onChange={(v) => set({ localIncludeOutgoing: v })}
            />
          </>
        )}
        <Check
          label="Show #tag nodes"
          checked={settings.showTags}
          onChange={(v) => set({ showTags: v })}
        />
        <Check
          label="Show attachments & canvases"
          checked={settings.showAttachments}
          onChange={(v) => set({ showAttachments: v })}
        />
        <Check
          label="Show orphan notes"
          checked={settings.showOrphans}
          onChange={(v) => set({ showOrphans: v })}
        />
        <Check
          label="Show unresolved targets"
          checked={settings.showUnresolved}
          onChange={(v) => set({ showUnresolved: v })}
        />
      </Section>

      <Section
        title="Groups"
        extra={
          <button className="icon-btn" onClick={addGroup} title="Add group rule">
            <Plus size={13} />
          </button>
        }
      >
        {settings.groups.map((grp) => (
          <div key={grp.id} className="gc-group">
            <input
              type="checkbox"
              checked={grp.enabled}
              onChange={(e) => updateGroup(grp.id, { enabled: e.target.checked })}
            />
            <input
              type="color"
              className="gc-color"
              value={shownColor(grp.color)}
              onChange={(e) => updateGroup(grp.id, { color: e.target.value })}
            />
            <FilterSuggestInput
              value={grp.query}
              onChange={(next) => updateGroup(grp.id, { query: next })}
              entries={entries}
              allTags={allTags}
              notes={notes}
              placeholder="tag:#... or folder:..."
              style={{ padding: '2px 6px', fontSize: 11.5 }}
            />
            <button
              className="icon-btn"
              title="Remove group"
              onClick={() => set({ groups: settings.groups.filter((g) => g.id !== grp.id) })}
            >
              <Trash2 size={12} />
            </button>
          </div>
        ))}
        <Segmented<GraphColorBy>
          label="Colour nodes by"
          value={r.colorBy}
          onChange={(v) => set({ colorBy: v })}
          options={[
            { id: 'groups', label: 'Groups' },
            { id: 'folder', label: 'Folder' },
            { id: 'none', label: 'None' },
          ]}
        />
        <Slider
          label="Pull groups together"
          value={r.groupClustering}
          min={0}
          max={1}
          step={0.05}
          format={(v) => (v === 0 ? 'Off' : pct(v))}
          hint="Nodes with the same group colour (or folder) gather into islands"
          onChange={(v) => set({ groupClustering: v })}
        />
      </Section>

      <Section title="Nodes">
        <Segmented<GraphNodeShape>
          label="Shape"
          value={r.nodeShape}
          onChange={(v) => set({ nodeShape: v })}
          options={(['circle', 'square', 'diamond', 'hexagon'] as const).map((id) => ({
            id,
            label: <ShapeIcon shape={id} />,
            title: id,
          }))}
        />
        <Segmented<GraphNodeStyle>
          label="Style"
          value={r.nodeStyle}
          onChange={(v) => set({ nodeStyle: v })}
          options={[
            {
              id: 'auto',
              label: 'Auto',
              title: 'Filled, or outlined in E-ink',
            },
            { id: 'filled', label: 'Filled' },
            { id: 'outline', label: 'Outline' },
            { id: 'ring', label: 'Ring' },
          ]}
        />
        <Slider
          label="Size"
          value={settings.nodeSize}
          min={3}
          max={18}
          step={0.5}
          onChange={(v) => set({ nodeSize: v })}
        />
        <Slider
          label="Grow with links"
          value={r.sizeByLinks}
          min={0}
          max={2}
          step={0.1}
          format={times}
          onChange={(v) => set({ sizeByLinks: v })}
        />
        <Slider
          label="Border width"
          value={r.nodeBorderWidth}
          min={0.5}
          max={6}
          step={0.25}
          format={(v) => `${v}px`}
          onChange={(v) => set({ nodeBorderWidth: v })}
        />
        <Slider
          label="Opacity"
          value={r.nodeOpacity}
          min={0.1}
          max={1}
          step={0.05}
          format={pct}
          onChange={(v) => set({ nodeOpacity: v })}
        />
        <Slider
          label="Glow"
          value={r.glow}
          min={0}
          max={1}
          step={0.05}
          format={(v) => (v === 0 ? 'Off' : pct(v))}
          onChange={(v) => set({ glow: v })}
        />
      </Section>

      <Section title="Labels">
        <Segmented<GraphLabelMode>
          label="Show labels"
          value={r.labelMode}
          onChange={(v) => set({ labelMode: v })}
          options={[
            {
              id: 'zoom',
              label: 'Zoomed in',
              title: 'When zoomed in past the fade threshold',
            },
            { id: 'always', label: 'Always' },
            {
              id: 'hover',
              label: 'Hover',
              title: 'Only for the hovered note and its neighbours',
            },
            { id: 'never', label: 'Never' },
          ]}
        />
        <Slider
          label="Size"
          value={r.labelSize}
          min={8}
          max={20}
          step={0.5}
          format={(v) => `${v}px`}
          onChange={(v) => set({ labelSize: v })}
        />
        {r.labelMode === 'zoom' && (
          <Slider
            label="Fade-in zoom"
            value={settings.textFadeThreshold}
            min={0.2}
            max={3}
            step={0.05}
            format={(v) => `${v.toFixed(2)}×`}
            onChange={(v) => set({ textFadeThreshold: v })}
          />
        )}
        <Check
          label="Background behind labels"
          checked={r.labelBackground}
          onChange={(v) => set({ labelBackground: v })}
        />
      </Section>

      <Section title="Links">
        <Segmented<GraphLinkStyle>
          label="Style"
          value={r.linkStyle}
          onChange={(v) => set({ linkStyle: v })}
          options={[
            { id: 'straight', label: 'Straight' },
            { id: 'curved', label: 'Curved' },
          ]}
        />
        <Slider
          label="Thickness"
          value={settings.linkThickness}
          min={0.5}
          max={5}
          step={0.25}
          format={(v) => `${v}px`}
          onChange={(v) => set({ linkThickness: v })}
        />
        <Slider
          label="Opacity"
          value={r.linkOpacity}
          min={0.05}
          max={1}
          step={0.05}
          format={pct}
          hint="Lower it to make graphs with many links easier to read"
          onChange={(v) => set({ linkOpacity: v })}
        />
        <Check
          label="Arrows"
          checked={settings.showArrows}
          onChange={(v) => set({ showArrows: v })}
        />
        {settings.showArrows && (
          <Slider
            label="Arrow size"
            value={r.arrowSize}
            min={0.5}
            max={3}
            step={0.1}
            format={times}
            onChange={(v) => set({ arrowSize: v })}
          />
        )}
        <Slider
          label="Hover focus"
          value={r.hoverFocus}
          min={0}
          max={1}
          step={0.05}
          format={(v) => (v === 0 ? 'Off' : pct(v))}
          hint="How much unrelated notes fade while you hover a note"
          onChange={(v) => set({ hoverFocus: v })}
        />
        <Segmented<'1' | '2'>
          label="Highlight on hover"
          value={String(r.highlightDepth) as '1' | '2'}
          onChange={(v) => set({ highlightDepth: Number(v) })}
          options={[
            { id: '1', label: 'Neighbours' },
            { id: '2', label: '2 steps' },
          ]}
        />
      </Section>

      <Section title="Motion">
        <Slider
          label="Animation speed"
          value={r.animationSpeed}
          min={0}
          max={2}
          step={0.1}
          format={times}
          hint="Idle drift and the creation animation. Off = completely still."
          onChange={(v) => set({ animationSpeed: v })}
        />
        <Check
          label="Link pulse"
          checked={r.linkPulse}
          onChange={(v) => set({ linkPulse: v })}
          hint="Dots travel along links in their direction"
        />
        {r.linkPulse && (
          <Slider
            label="Pulse speed"
            value={r.pulseSpeed}
            min={0.2}
            max={3}
            step={0.1}
            format={times}
            onChange={(v) => set({ pulseSpeed: v })}
          />
        )}
        <Check
          label="Freeze layout"
          checked={r.frozen}
          onChange={(v) => set({ frozen: v })}
          hint="Stop all physics: nodes stay exactly where you drop them"
        />
        <div className="gc-inline">
          <button className="low-btn" onClick={onPinAll} title="Pin every node where it is now">
            <Pin size={13} /> Pin all
          </button>
          <button
            className="low-btn"
            onClick={onUnpinAll}
            disabled={pinnedCount === 0}
            title="Release all pinned nodes"
          >
            <PinOff size={13} /> Unpin{pinnedCount ? ` (${pinnedCount})` : ''}
          </button>
        </div>
        <div className="gc-hint">
          Right-click a node to pin it. Pinned nodes stay where you drop them.
        </div>
      </Section>

      <Section title="Forces">
        <Slider
          label="Center gravity"
          value={settings.centerStrength}
          min={0}
          max={1}
          step={0.01}
          onChange={(v) => set({ centerStrength: v })}
        />
        <Slider
          label="Repulsion"
          value={settings.repelStrength}
          min={20}
          max={800}
          step={10}
          onChange={(v) => set({ repelStrength: v })}
        />
        <Slider
          label="Link distance"
          value={settings.linkDistance}
          min={30}
          max={300}
          step={5}
          onChange={(v) => set({ linkDistance: v })}
        />
        <Slider
          label="Friction"
          value={r.friction}
          min={0.1}
          max={0.7}
          step={0.02}
          hint="Low = floaty and bouncy, high = settles quickly"
          onChange={(v) => set({ friction: v })}
        />
      </Section>

      <Section title="Colours">
        <div className="gc-colors">
          {(
            [
              ['nodeColor', 'Node'],
              ['edgeColor', 'Link'],
              ['unresolvedColor', 'Unresolved'],
              ['tagColor', 'Tag'],
              ['attachmentColor', 'Attachment'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="gc-check">
              <input
                type="color"
                className="gc-color"
                value={settings[key]}
                onChange={(e) => set({ [key]: e.target.value })}
              />
              {label}
            </label>
          ))}
        </div>
        <div className="gc-hint">E-ink always draws in ink colours.</div>
      </Section>

      <button
        className="low-btn"
        style={{ marginTop: 4 }}
        onClick={() =>
          onUpdateSettings({
            ...DEFAULT_GRAPH_SETTINGS,
            ...GRAPH_STYLE_DEFAULTS,
            groups: settings.groups,
            savedViews: r.savedViews,
            pinned: {},
          })
        }
        title="Reset look, physics and filters (keeps your groups and saved views)"
      >
        <RotateCcw size={13} /> Reset to defaults
      </button>
    </div>
  );
};
