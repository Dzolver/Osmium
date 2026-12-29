import React from 'react';
import { FileText, KanbanSquare, LayoutGrid, Map as MapIcon } from 'lucide-react';
import { getPosixBasename, KANBAN_CARD_COLORS, stripMdExtension } from '../../../shared/constants';
import { safeCardColor } from '../../../shared/colorVision';
import type { KanbanCardColor } from '../../../shared/types';

export const COLOR_KEYS = Object.keys(KANBAN_CARD_COLORS) as KanbanCardColor[];

/** `--card` for the styles. Without a color it is reset, so a card doesn't take its column's. */
export function cardTint(color: KanbanCardColor): React.CSSProperties {
  const safe = safeCardColor(color);
  if (safe) return { '--card': safe } as React.CSSProperties;
  const hex = color !== 'default' ? KANBAN_CARD_COLORS[color]?.border : undefined;
  // The stored colors are quiet border shades: move them a little toward the text to stand out.
  return { '--card': hex ? `color-mix(in oklab, ${hex} var(--card-strength), var(--text-primary))` : 'initial' } as React.CSSProperties;
}

export function linkName(path: string): string {
  const name = getPosixBasename(path);
  return path.toLowerCase().endsWith('.md') ? stripMdExtension(name) : name.replace(/\.(kanban|canvas|osmap)$/i, '');
}

export const LinkIcon: React.FC<{ path: string; size?: number }> = ({ path, size = 13 }) => {
  const p = path.toLowerCase();
  if (p.endsWith('.kanban')) return <KanbanSquare size={size} />;
  if (p.endsWith('.osmap')) return <MapIcon size={size} />;
  if (p.endsWith('.canvas')) return <LayoutGrid size={size} />;
  return <FileText size={size} />;
};

/** A row of color dots; the first one means "no color". */
export const ColorDots: React.FC<{
  value: KanbanCardColor;
  label: string;
  onPick: (color: KanbanCardColor) => void;
}> = ({ value, label, onPick }) => (
  <div className="kb-dots" role="radiogroup" aria-label={label}>
    {COLOR_KEYS.map((key) => {
      const name = key === 'default' ? 'No color' : KANBAN_CARD_COLORS[key].label;
      return (
        <button key={key} type="button" role="radio" aria-checked={value === key} aria-label={name} title={name} style={cardTint(key)} onClick={() => onPick(key)} />
      );
    })}
  </div>
);
