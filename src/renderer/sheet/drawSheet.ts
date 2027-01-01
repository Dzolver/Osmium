/** A sheet as part of a picture (the export of a board): the cells it starts with. */
import { autoHeights, CfTester, gridSizes, todaySerial } from '../../shared/sheet/grid';
import type { SheetBook } from '../../shared/sheet/model';
import { parseSheetTarget } from '../../shared/sheet/refs';
import { makeMeasure, paintSheet, type SheetColors } from './paintSheet';
import { isDark, plainColors } from './sheetColors';
import { sheetTask } from './sheetStore';

export const readBook = async (path: string): Promise<SheetBook> => sheetTask({ do: 'read', path, bytes: (await window.osmium.readSheet(path)).bytes });

export function sheetColorsOf(): SheetColors {
  const el = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'sheet-panel', hidden: true }));
  const colors = {
    dark: isDark(),
    eink: document.documentElement.dataset.appearance === 'eink',
    ...plainColors(el, { page: 'var(--sheet-page)', ink: 'var(--sheet-ink)', soft: 'var(--sheet-soft)', grid: 'var(--sheet-grid)', head: 'var(--sheet-head)', accent: 'var(--accent-teal)', mark: 'var(--sheet-mark)' }),
  };
  el.remove();
  return colors;
}

/** Draws at 0, 0; the caller clips and moves. */
export function drawSheet(ctx: CanvasRenderingContext2D, book: SheetBook, target: string, width: number, height: number, colors: SheetColors): void {
  const { sheet, range } = parseSheetTarget(target);
  const named = sheet ? book.tabs.findIndex((t) => t.name.toLowerCase() === sheet.toLowerCase()) : -1;
  const i = named >= 0 ? named : Math.max(0, book.tabs.findIndex((t) => !t.hidden));
  const tab = book.tabs[i];
  const sizes = gridSizes(tab, autoHeights(book, tab, makeMeasure()), { rows: Math.ceil(900 / tab.defaultHeight), cols: Math.ceil(2400 / tab.defaultWidth) });
  const at = (axis: typeof sizes.rows, from: number | undefined, frozen: number) => (from === undefined || from < frozen ? 0 : Math.max(0, axis.at[Math.min(from, axis.count - 1)] - axis.at[Math.min(frozen, axis.count)]));
  paintSheet(ctx, {
    book, tab, sizes, cf: new CfTester(tab, todaySerial(), book.date1904), x: at(sizes.cols, range?.c1, tab.freeze.cols), y: at(sizes.rows, range?.r1, tab.freeze.rows),
    zoom: 1, width, height, colors, head: { w: 38, h: 22 }, selected: null, found: new Set(), current: null,
  });
}
