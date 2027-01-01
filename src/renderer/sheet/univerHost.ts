/** The spreadsheet editor (Univer) inside Nebulore. Loaded only when a sheet is opened. */
import { createUniver, defaultTheme, IContextService, LocaleType, mergeLocales, ThemeService } from '@univerjs/presets';
import { UniverSheetsConditionalFormattingPreset } from '@univerjs/preset-sheets-conditional-formatting';
import cfText from '@univerjs/preset-sheets-conditional-formatting/locales/en-US';
import '@univerjs/preset-sheets-conditional-formatting/lib/index.css';
import { CalculationMode, DISABLE_AUTO_FOCUS_KEY, FormulaDataModel, ICanvasColorService, UniverSheetsCorePreset } from '@univerjs/preset-sheets-core';
import coreText from '@univerjs/preset-sheets-core/locales/en-US';
import '@univerjs/preset-sheets-core/lib/index.css';
import { UniverSheetsDataValidationPreset } from '@univerjs/preset-sheets-data-validation';
import dvText from '@univerjs/preset-sheets-data-validation/locales/en-US';
import '@univerjs/preset-sheets-data-validation/lib/index.css';
import { UniverSheetsFilterPreset } from '@univerjs/preset-sheets-filter';
import filterText from '@univerjs/preset-sheets-filter/locales/en-US';
import '@univerjs/preset-sheets-filter/lib/index.css';
import { UniverSheetsSortPreset } from '@univerjs/preset-sheets-sort';
import sortText from '@univerjs/preset-sheets-sort/locales/en-US';
import '@univerjs/preset-sheets-sort/lib/index.css';
import { autoHeights } from '../../shared/sheet/grid';
import type { SheetEdits } from '../../shared/sheet/edits';
import type { SheetBook } from '../../shared/sheet/model';
import { parseCell, parseRange, parseSheetTarget, quoteSheet, rangeName } from '../../shared/sheet/refs';
import { fromUniver, toUniver, type Spill, type UniverBook } from '../../shared/sheet/univer';
import { GOOGLE_FUNCTIONS } from './googleFunctions';
import { coverMissingFonts } from './missingFonts';
import { makeMeasure } from './paintSheet';
import { editorTheme, forDark, isDark, plainColors, rgbOf } from './sheetColors';

export interface SheetHost {
  open: (book: SheetBook, name: string) => void;
  /** The book as it is now. */
  read: () => SheetBook | null;
  /** Changes from Claude; done when the formulas are worked out. Throws what is wrong. */
  apply: (edits: SheetEdits) => Promise<void>;
  /** Finish what is being typed into a cell. */
  endTyping: () => Promise<void>;
  typing: () => boolean;
  setEditable: (on: boolean) => void;
  /** The selection as in a link: "Sheet1!A1:C3". */
  selection: () => string | null;
  goTo: (target: string) => void;
  /** The selected cell. */
  place: () => { sheet: string; r: number; c: number } | null;
  /** Show what a search found and go to one of them, without taking the cursor out of the search field. */
  mark: (hits: Array<{ sheet: string; r: number; c: number }>, at: number) => void;
  focus: () => void;
  dispose: () => void;
}

/** Protecting ranges isn't written to the file, so it isn't offered. */
const HIDDEN = [
  'sheet.command.add-range-protection-from-context-menu',
  'sheet.command.add-range-protection-from-sheet-bar',
  'sheet.command.add-range-protection-from-toolbar',
  'sheet.command.change-sheet-protection-from-sheet-bar',
  'sheet.command.delete-range-protection-from-context-menu',
  'sheet.command.delete-worksheet-protection-from-sheet-bar',
  'sheet.command.set-range-protection-from-context-menu',
  'sheet.command.view-sheet-permission-from-context-menu',
  'sheet.command.view-sheet-permission-from-sheet-bar',
  'sheet.contextMenu.permission',
];
/** Changes that belong to the file; the rest is about the view or the engine. */
const MUTATION = 2;
const NOT_THE_FILE = /^(formula\.|sheet\.mutation\.(set-worksheet-activ|set-selection|set-scroll)|doc\.|ui\.)/;

export function createHost(container: HTMLElement, onChange: (byPerson: boolean) => void): SheetHost {
  let page = [255, 255, 255];
  /** The accent marks selections: it is the same on light and dark. */
  let accents = new Set<string>();
  const theme = () => {
    const c = plainColors(container, { page: 'var(--bg-editor)', raised: 'var(--bg-elevated)', ink: 'var(--text-primary)', accent: 'var(--accent-teal)' });
    // On light pages the whole editor is laid over the page's color (ui.css).
    if (!isDark()) c.page = c.raised = '#ffffff';
    page = rgbOf(c.page);
    const own = editorTheme(c.page, c.raised, c.ink, c.accent, isDark());
    accents = new Set(Object.values(own.primary).map((v) => String(rgbOf(v))));
    return { ...defaultTheme, ...own } as typeof defaultTheme;
  };
  const { univer, univerAPI } = createUniver({
    locale: LocaleType.EN_US,
    locales: { [LocaleType.EN_US]: mergeLocales(coreText, cfText, dvText, sortText, filterText) },
    theme: theme(),
    darkMode: isDark(),
    presets: [
      UniverSheetsCorePreset({ container, ribbonType: 'simple', menu: Object.fromEntries(HIDDEN.map((id) => [id, { hidden: true }])), formula: { initialFormulaComputing: CalculationMode.WHEN_EMPTY } }),
      UniverSheetsConditionalFormattingPreset(),
      UniverSheetsDataValidationPreset(),
      UniverSheetsSortPreset(),
      UniverSheetsFilterPreset(),
    ],
  });
  // White cells take the page's color in dark themes, as in notes.
  const injector = univer.__getInjector();
  (injector.get(ICanvasColorService) as unknown as { _invertAlgo: (c: number[]) => number[] })._invertAlgo = (c) => (accents.has(String(c)) ? c : forDark(c, page));
  let look = '';
  const themes = new MutationObserver(() => {
    const next = theme();
    const key = JSON.stringify([next.gray, next.primary, isDark()]);
    if (key === look) return;
    look = key;
    univerAPI.toggleDarkMode(isDark());
    injector.get(ThemeService).setTheme(next);
  });
  themes.observe(document.documentElement, { attributes: true });
  // The editor takes the focus whenever a cell is selected. Not while someone types elsewhere, e.g. in a note beside it.
  const context = injector.get(IContextService);
  const mayFocus = (on: boolean) => context.setContextValue(DISABLE_AUTO_FOCUS_KEY, !on);
  let typingElsewhere: HTMLElement | null = null;
  const inside = (e: Event) => {
    if (e.type === 'pointerdown') typingElsewhere = null;
    // Loading a new version of the file must not take the cursor out of a note.
    if (typingElsewhere?.isConnected) typingElsewhere.focus({ preventScroll: true });
    else mayFocus(true);
  };
  const left = (e: FocusEvent) => {
    const to = e.relatedTarget as Element | null;
    if (to && !container.contains(to) && !to.closest('[id^="univer-popup"], [class*="univer-"]')) mayFocus(false);
  };
  container.addEventListener('pointerdown', inside, true);
  container.addEventListener('focusin', inside, true);
  container.addEventListener('focusout', left, true);
  const formula = univerAPI.getFormula();
  for (const f of GOOGLE_FUNCTIONS)
    formula.registerFunction(f.name, f.run as never, {
      description: {
        functionName: f.name, functionType: f.name === 'COUNTUNIQUE' ? 3 : 7, description: f.about, abstract: f.about,
        functionParameter: f.params.map((p) => ({ name: p.name, detail: p.detail, example: p.example, require: p.require ?? 0, repeat: p.repeat ?? 0 })),
      } as never,
    });

  // Only in builds made for the smoke tests (vite build --mode smoke).
  if (import.meta.env.MODE === 'smoke') (globalThis as never as { __uni: unknown }).__uni = univerAPI;
  const measure = makeMeasure();
  let opened: { book: SheetBook; data: UniverBook } | null = null;
  let count = 0;
  let editable = true;
  let quiet = true;
  let edited = false;
  const wb = () => univerAPI.getActiveWorkbook();
  const watch = univerAPI.addEvent(univerAPI.Event.CommandExecuted, (e) => {
    if (quiet || !opened) return;
    const { id, type, options } = e as { id: string; type?: number; options?: { applyFormulaCalculationResult?: boolean } };
    if (type !== MUTATION || NOT_THE_FILE.test(id)) return;
    // Results that follow a change belong in the file too; those from opening it don't.
    if (!options?.applyFormulaCalculationResult) edited = true;
    if (edited) onChange(!options?.applyFormulaCalculationResult);
  });
  let busy = false;
  const calc = [formula.calculationStart(() => (busy = true)), formula.calculationEnd(() => (busy = false))];
  /** Until the formulas are worked out (or it takes too long). */
  const settled = async () => {
    for (let quietFor = 0, i = 0; quietFor < 4 && i < 300; i++) {
      await new Promise((r) => setTimeout(r, 40));
      quietFor = busy ? 0 : quietFor + 1;
    }
  };

  /** Marks of a search; only those near the one that is shown, as there can be thousands. */
  let marks: Array<{ dispose: () => void }> = [];
  const unmark = () => {
    for (const m of marks.splice(0)) m.dispose();
  };

  const host: SheetHost = {
    open(book, name) {
      unmark();
      quiet = true;
      edited = false;
      const old = wb();
      const place = old ? host.selection() : null;
      const typing = document.activeElement;
      if (old && typing instanceof HTMLElement && typing !== document.body && !container.contains(typing)) {
        typingElsewhere = typing;
        setTimeout(() => (typingElsewhere = null), 1000);
      }
      if (old) univerAPI.disposeUnit(old.getId());
      coverMissingFonts(book.looks.map((l) => l.name));
      const data = toUniver(book, name, (tab) => autoHeights(book, tab, measure));
      // The editor keeps what it is given and changes it: compare with a copy later.
      opened = { book, data: { ...data, resources: data.resources?.map((r) => ({ ...r })) } };
      univerAPI.createWorkbook({ ...data, id: `sheet-${++count}` } as never);
      if (!editable) wb()?.setEditable(false);
      if (place) host.goTo(place);
      // Opening makes changes of its own (e.g. row heights): only what comes later is the person's.
      setTimeout(() => (quiet = false), 0);
    },
    read() {
      const now = wb();
      if (!now || !opened) return null;
      const engine = injector.get(FormulaDataModel);
      const ranges = engine.getArrayFormulaRange()[now.getId()] ?? {};
      const cells = engine.getArrayFormulaCellData()[now.getId()] ?? {};
      const spills = Object.fromEntries(Object.keys(ranges).map((id) => [id, { ranges: ranges[id], cells: cells[id] } as Spill]));
      return fromUniver(now.save() as unknown as UniverBook, opened.book, opened.data, spills);
    },
    async apply(edits) {
      const now = wb();
      if (!now) throw new Error('The sheet is not open.');
      const names = () => now.getSheets().map((s) => s.getSheetName());
      for (const n of edits.addSheets ?? []) if (!names().some((x) => x.toLowerCase() === n.toLowerCase())) now.insertSheet(n.slice(0, 31));
      const tab = edits.sheet ? now.getSheets().find((s) => s.getSheetName().toLowerCase() === edits.sheet!.toLowerCase()) : now.getSheets().find((s) => !s.isSheetHidden());
      if (!tab) throw new Error(`There is no sheet "${edits.sheet}". The sheets are: ${names().join(', ')}.`);
      const range = (text: string) => {
        const g = parseRange(text)!;
        const [r2, c2] = [Math.min(g.r2, tab.getMaxRows() - 1), Math.min(g.c2, tab.getMaxColumns() - 1)];
        return tab.getRange(g.r1, g.c1, Math.max(1, r2 - g.r1 + 1), Math.max(1, c2 - g.c1 + 1));
      };
      for (const { at, values } of edits.cells ?? []) {
        const p = parseCell(at)!;
        const width = Math.max(0, ...values.map((row) => row.length));
        if (!width) continue;
        const [rows, cols] = [p.r + values.length, p.c + width];
        if (rows > tab.getMaxRows()) tab.setRowCount(rows + 100);
        if (cols > tab.getMaxColumns()) tab.setColumnCount(cols + 10);
        // Short rows leave the cells past their end alone.
        values.forEach((row, i) => {
          if (!row.length) return;
          tab.getRange(p.r + i, p.c, 1, row.length).setValues([row.map((v) => (typeof v === 'string' && v.startsWith('=') && v.length > 1 ? { f: v, v: null, t: null, p: null } : { v: typeof v === 'boolean' ? Number(v) : v, t: v === null ? null : typeof v === 'number' ? 2 : typeof v === 'boolean' ? 3 : 1, f: null, si: null, p: null }))] as never);
        });
      }
      for (const m of edits.unmerge ?? []) range(m).breakApart();
      for (const m of edits.merge ?? []) range(m).merge();
      for (const f of edits.format ?? []) {
        const g = range(f.range);
        if (f.bold !== undefined) g.setFontWeight(f.bold ? 'bold' : 'normal');
        if (f.italic !== undefined) g.setFontStyle(f.italic ? 'italic' : 'normal');
        if (f.underline !== undefined) g.setFontLine(f.underline ? 'underline' : 'none');
        if (f.color) g.setFontColor(f.color);
        if (f.fill !== undefined) g.setBackground((f.fill ?? '') as string);
        if (f.size) g.setFontSize(f.size);
        // The API calls right "normal".
        if (f.align) g.setHorizontalAlignment(f.align === 'right' ? 'normal' : f.align);
        if (f.wrap !== undefined) g.setWrap(f.wrap);
        if (f.numberFormat) g.setNumberFormat(f.numberFormat);
      }
      for (const w of edits.columnWidths ?? []) {
        const g = parseRange(w.columns)!;
        tab.setColumnWidths(g.c1, Math.min(g.c2, tab.getMaxColumns() - 1) - g.c1 + 1, w.width);
      }
      if (edits.freeze?.rows !== undefined) tab.setFrozenRows(edits.freeze.rows);
      if (edits.freeze?.columns !== undefined) tab.setFrozenColumns(edits.freeze.columns);
      await settled();
    },
    async endTyping() {
      await wb()?.endEditingAsync(true);
    },
    typing: () => wb()?.isCellEditing() ?? false,
    setEditable(on) {
      if (editable === on) return;
      editable = on;
      wb()?.setEditable(on);
    },
    selection() {
      const now = wb();
      const range = now?.getActiveRange();
      if (!now || !range) return null;
      const r = range.getRange();
      return `${quoteSheet(now.getActiveSheet().getSheetName())}!${rangeName({ r1: r.startRow, c1: r.startColumn, r2: r.endRow, c2: r.endColumn })}`;
    },
    goTo(target) {
      const now = wb();
      if (!now) return;
      const { sheet, range } = parseSheetTarget(target);
      const tab = (sheet && now.getSheets().find((s) => s.getSheetName().toLowerCase() === sheet.toLowerCase())) || now.getActiveSheet();
      if (tab.isSheetHidden()) return;
      now.setActiveSheet(tab);
      if (!range) return;
      const r = Math.min(range.r1, tab.getMaxRows() - 1);
      const c = Math.min(range.c1, tab.getMaxColumns() - 1);
      tab.getRange(r, c, Math.max(1, Math.min(range.r2, tab.getMaxRows() - 1) - r + 1), Math.max(1, Math.min(range.c2, tab.getMaxColumns() - 1) - c + 1)).activate();
      // The view is laid out a moment after the workbook opens.
      setTimeout(() => {
        try {
          tab.scrollToCell(Math.max(0, r - 2), Math.max(0, c - 1));
        } catch {
          // Closed meanwhile.
        }
      }, 60);
    },
    place() {
      const now = wb();
      const range = now?.getActiveRange()?.getRange();
      return now && range ? { sheet: now.getActiveSheet().getSheetName(), r: range.startRow, c: range.startColumn } : null;
    },
    mark(hits, at) {
      unmark();
      const now = wb();
      const hit = hits[at];
      if (!now || !hit) return;
      const typing = document.activeElement;
      if (typing instanceof HTMLElement && !container.contains(typing)) {
        typingElsewhere = typing;
        setTimeout(() => typingElsewhere === typing && (typingElsewhere = null), 400);
        mayFocus(false);
      }
      host.goTo(`${quoteSheet(hit.sheet)}!${rangeName({ r1: hit.r, c1: hit.c, r2: hit.r, c2: hit.c })}`);
      const tab = now.getActiveSheet();
      const { mark } = plainColors(container, { mark: 'var(--sheet-mark)' });
      const near = hits.slice(Math.max(0, at - 150), at + 150).filter((h) => h !== hit && h.sheet === hit.sheet);
      const fill = `rgba(${rgbOf(mark).join(',')},0.3)`;
      for (const h of near) marks.push(tab.getRange(h.r, h.c).highlight({ stroke: mark, strokeWidth: 1, fill, rowHeaderFill: 'rgba(0,0,0,0)', columnHeaderFill: 'rgba(0,0,0,0)' } as never));
    },
    focus() {
      mayFocus(true);
      wb()?.getActiveRange()?.activate();
    },
    dispose() {
      unmark();
      themes.disconnect();
      watch.dispose();
      for (const c of calc) c.dispose();
      univer.dispose();
    },
  };
  return host;
}
