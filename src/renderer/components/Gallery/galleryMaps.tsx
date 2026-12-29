/** Maps in the gallery (0.31): which ones, their pictures, and the menu that adds them. */
import React, { useEffect, useRef, useState } from 'react';
import { Check, Map as MapIcon } from 'lucide-react';
import type { MapIndexEntry, VaultEntry, VaultSnapshot } from '../../../shared/types';
import { mapName } from '../../../shared/map/locations';

/** Every map of the vault, read again when one changes. */
export function useMaps(entries: VaultEntry[]): MapIndexEntry[] {
  const [maps, setMaps] = useState<MapIndexEntry[]>([]);
  const key = entries.filter((e) => e.kind === 'map').map((e) => `${e.path}:${e.modifiedAt}`).join('|');
  useEffect(() => {
    let on = true;
    if (!key) setMaps([]);
    else void window.osmium.getMapIndex().then((all) => on && setMaps([...all].sort((a, b) => a.path.localeCompare(b.path))), () => undefined);
    return () => { on = false; };
  }, [key]);
  return maps;
}

/** The address of a picture: the file itself, or for a map a drawing of it. */
export function usePicture(path: string, stamp: string | undefined, width: number): string | null {
  const [made, setMade] = useState<{ of: string; url: string } | null>(null);
  useEffect(() => {
    if (stamp === undefined) return;
    let on = true;
    void import('../../map/mapPicture').then((m) => m.mapPicture(path, stamp, width)).then((p) => on && setMade({ of: path, url: p.url }), () => undefined);
    return () => { on = false; };
  }, [path, stamp, width]);
  // Never the picture of the map that was shown before.
  return stamp === undefined ? window.osmium.getAssetUrl(path) : made?.of === path ? made.url : null;
}

export const Picture = React.forwardRef<HTMLImageElement, { path: string; stamp?: string; width?: number } & Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src' | 'width'>>(
  ({ path, stamp, width = 960, ...rest }, ref) => {
    const url = usePicture(path, stamp, width);
    return url ? <img ref={ref} src={url} {...rest} /> : <span className="gg-map-wait"><MapIcon size={22} aria-hidden="true" /></span>;
  }
);
Picture.displayName = 'Picture';

export const MapsMenu: React.FC<{ maps: MapIndexEntry[]; onSnapshot: (s: VaultSnapshot) => void; onToast: (m: string) => void }> = ({ maps, onSnapshot, onToast }) => {
  const [open, setOpen] = useState(false);
  /** Shown at once, while the map is being saved. */
  const [soon, setSoon] = useState<Record<string, boolean>>({});
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setSoon({}), [maps]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [open]);
  const toggle = async (m: MapIndexEntry) => {
    const on = !(soon[m.path] ?? m.gallery);
    setSoon((s) => ({ ...s, [m.path]: on }));
    try {
      const { changeMapSettings } = await import('../../map/mapFile');
      await changeMapSettings(m.path, { gallery: on || undefined }, { live: false, onSnapshot, onToast });
    } catch (err) {
      setSoon((s) => ({ ...s, [m.path]: !on }));
      onToast(err instanceof Error ? err.message : 'The map could not be changed.');
    }
  };
  return (
    <div className="gg-maps" ref={box} onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}>
      <button className={`tool-text${open ? ' pressed' : ''}`} aria-haspopup="menu" aria-expanded={open} title="Choose which maps the gallery shows" onClick={() => setOpen(!open)}>
        <MapIcon size={14} /> Maps
      </button>
      {open && (
        <div className="gg-maps-menu" role="menu" aria-label="Maps in the gallery">
          {maps.map((m) => {
            const on = soon[m.path] ?? m.gallery;
            return (
              <button key={m.path} role="menuitemcheckbox" aria-checked={on} title={m.path} onClick={() => void toggle(m)}>
                <i>{on && <Check size={14} />}</i>
                {mapName(m.path)}
              </button>
            );
          })}
          {!maps.length && <p>No maps in this vault yet.</p>}
        </div>
      )}
    </div>
  );
};
