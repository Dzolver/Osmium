import React, { useMemo, useState } from 'react';
import type { ParsedNote, VaultSnapshot } from '../../../shared/types';
import { linkName } from '../Kanban/kanbanParts';
import { noteMapData } from './noteMapData';

interface Props {
  files: string[];
  width: number;
  height: number;
  notes: Record<string, ParsedNote>;
  backlinks: VaultSnapshot['backlinksByTarget'];
}

/** The small graph in a note map card. Hovering shows what a note is linked with. */
export const NoteMap: React.FC<Props> = React.memo(({ files, width, height, notes, backlinks }) => {
  const [over, setOver] = useState<number | null>(null);
  const map = useMemo(() => noteMapData(files, backlinks, (p) => p in notes), [files, backlinks, notes]);
  const w = Math.max(80, width);
  const h = Math.max(60, height);
  const px = (x: number) => w / 2 + x * (w / 2 - 54);
  const py = (y: number) => h / 2 - 6 + y * (h / 2 - 28);
  const lit = useMemo(() => {
    if (over === null) return null;
    const s = new Set([over]);
    for (const [a, b] of map.links) if (a === over || b === over) s.add(a).add(b);
    return s;
  }, [over, map]);
  // With many notes, only the ones that matter get a name until the pointer is on one.
  const named = (i: number) => map.notes[i].hub || (lit ? lit.has(i) : map.notes.length <= 16);

  if (!map.notes.length) return <p className="bd-map-empty">These notes are no longer in the vault.</p>;
  return (
    <svg className={`bd-map ${lit ? 'lit' : ''}`} viewBox={`0 0 ${w} ${h}`} onPointerLeave={() => setOver(null)} role="img" aria-label={`${map.notes.length} linked notes`}>
      {map.links.map(([a, b]) => (
        <line
          key={`${a}-${b}`}
          className={over === a || over === b ? 'on' : ''}
          x1={px(map.notes[a].x)}
          y1={py(map.notes[a].y)}
          x2={px(map.notes[b].x)}
          y2={py(map.notes[b].y)}
        />
      ))}
      {map.notes.map((n, i) => {
        const name = notes[n.path]?.title || linkName(n.path);
        const r = n.hub ? 9 : 5;
        return (
          <g key={n.path} className={`${n.hub ? 'hub' : ''} ${lit?.has(i) ? 'on' : ''}`} data-map-note={n.path} onPointerEnter={() => setOver(i)}>
            <circle className="hit" cx={px(n.x)} cy={py(n.y)} r={r + 8} />
            <circle cx={px(n.x)} cy={py(n.y)} r={r} />
            {named(i) && (
              <text x={px(n.x)} y={py(n.y) + r + 13}>
                {name.length > 22 ? `${name.slice(0, 21)}…` : name}
              </text>
            )}
          </g>
        );
      })}
      {map.more > 0 && (
        <text className="more" x={w - 8} y={h - 8}>
          and {map.more} more
        </text>
      )}
    </svg>
  );
});
NoteMap.displayName = 'NoteMap';
