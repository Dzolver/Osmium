/** The note that describes a map (0.31). */
import { mapName } from './locations';

/** What a new description note says: the map itself, and room to write. */
export function aboutText(mapPath: string, text = ''): string {
  return `---\ntype: map\n---\n# ${mapName(mapPath)}\n\n[[${mapPath}]]\n\n## About this map\n\n${text.trim()}${text.trim() ? '\n' : ''}`;
}
/** Beside the map and with its name; "… map" when a note already has that name, so that links stay clear. */
export function aboutPath(mapPath: string, taken: (path: string) => boolean): string {
  const dir = mapPath.includes('/') ? mapPath.slice(0, mapPath.lastIndexOf('/') + 1) : '';
  const name = mapName(mapPath);
  for (const n of [name, `${name} map`, ...Array.from({ length: 50 }, (_, i) => `${name} map ${i + 2}`)]) if (!taken(`${dir}${n}.md`)) return `${dir}${n}.md`;
  return `${dir}${name} map ${Date.now()}.md`;
}
