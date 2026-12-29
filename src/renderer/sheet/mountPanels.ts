import { getPosixBasename } from '../../shared/constants';
import { isMapPath } from '../../shared/map/mapTypes';
import { MapEmbedPanel } from '../map/MapEmbedPanel';
import { SheetPanel, type SheetPanelOptions } from './SheetPanel';

/** Sheets and maps are shown the same way. */
type Panel = SheetPanel | MapEmbedPanel;
const newPanel = (o: SheetPanelOptions): Panel => (isMapPath(o.path) ? new MapEmbedPanel(o) : new SheetPanel(o));

/** Put sheets where a rendered note has their placeholders. Returns what takes them away again. */
export function mountSheetPanels(root: HTMLElement, notePath: string, onOpen: (path: string) => void, before: (path: string) => number = () => 0): () => void {
  const seen = new Map<string, number>();
  const panels: Panel[] = [];
  root.querySelectorAll<HTMLElement>('[data-sheet-path]').forEach((slot) => {
    const path = slot.dataset.sheetPath!;
    const n = seen.get(path) ?? before(path);
    seen.set(path, n + 1);
    const panel = newPanel({ path, name: getPosixBasename(path), target: slot.dataset.sheetTarget ?? '', slot: `${notePath}#${n}`, onOpen });
    slot.replaceChildren(panel.el);
    panels.push(panel);
  });
  return () => panels.forEach((p) => p.destroy());
}

/**
 * Panels of the editor. CodeMirror makes a line's elements anew when the cursor enters or leaves it, so a panel is
 * kept for a moment and used again.
 */
const resting = new Map<string, { panel: Panel; timer: ReturnType<typeof setTimeout> }>();
const owners = new WeakMap<HTMLElement, { key: string; panel: Panel }>();
const keyOf = (o: SheetPanelOptions) => `${o.path}\n${o.slot}`;

export function takePanel(o: SheetPanelOptions): HTMLElement {
  const key = keyOf(o);
  const old = resting.get(key);
  if (old) {
    clearTimeout(old.timer);
    resting.delete(key);
    old.panel.update(o);
    return old.panel.el;
  }
  const panel = newPanel(o);
  owners.set(panel.el, { key, panel });
  return panel.el;
}
export function updatePanel(el: HTMLElement, o: SheetPanelOptions): boolean {
  const own = owners.get(el);
  if (!own || own.key !== keyOf(o)) return false;
  own.panel.update(o);
  return true;
}
export function restPanel(el: HTMLElement): void {
  const own = owners.get(el);
  if (!own) return;
  const before = resting.get(own.key);
  if (before) {
    clearTimeout(before.timer);
    before.panel.destroy();
  }
  resting.set(own.key, {
    panel: own.panel,
    timer: setTimeout(() => {
      resting.delete(own.key);
      own.panel.destroy();
    }, 400),
  });
}
