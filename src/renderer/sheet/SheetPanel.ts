/**
 * A sheet inside a note: a view that can be moved around, with a search bar. Plain DOM, so the editor and the
 * reading views show exactly the same thing. Draws only when something changes.
 */
import { autoHeights, CfTester, gridSizes, indexAt, mergeAt, searchBook, shownText, todaySerial, type GridSizes, type SheetHit } from '../../shared/sheet/grid';
import { cellKey, type SheetBook, type SheetTab } from '../../shared/sheet/model';
import { cellName, parseSheetTarget, quoteSheet, rangeName, type CellRange } from '../../shared/sheet/refs';
import { makeMeasure, paintSheet, type SheetColors } from './paintSheet';
import { isDark, plainColors } from './sheetColors';
import { watchSheet, type SheetState } from './sheetStore';

export interface SheetPanelOptions {
  path: string;
  name: string;
  /** After the # of the link: "Sheet1!A7:H15". */
  target: string;
  /** Which panel of the note this is, so two views of one file keep their own places. */
  slot: string;
  /** As large as what it is in (a card on a board), instead of a height of its own. */
  fill?: boolean;
  onOpen: (path: string) => void;
  /** Write a new default view into the note. Missing where the note can't be changed. */
  onSetDefault?: (target: string) => void;
}

interface SavedView {
  sheet: string;
  x: number;
  y: number;
  zoom: number;
  height?: number;
  /** The default it was moved away from. */
  from: string;
}

const HEAD = { w: 38, h: 22 };
const MIN_H = 132;
const MAX_H = 900;
const STANDARD_H = 320;
const FOOT = 30;
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2.5;

const VIEWS = 'osmium.sheet.views';
const viewsOf = (): Record<string, SavedView & { at: number }> => {
  try {
    return (JSON.parse(localStorage.getItem(VIEWS) ?? '{}') as Record<string, SavedView & { at: number }>) ?? {};
  } catch {
    return {};
  }
};
function saveView(key: string, view: SavedView | null): void {
  try {
    const all = viewsOf();
    if (view) all[key] = { ...view, at: Date.now() };
    else delete all[key];
    const keys = Object.keys(all);
    if (keys.length > 400) for (const k of keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - 400)) delete all[k];
    localStorage.setItem(VIEWS, JSON.stringify(all));
  } catch {
    // The view is a convenience: without storage the default is shown.
  }
}

const ICON = {
  open: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  sheet: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  pin: '<path d="M12 17v5M9 10.8V4h6v6.8a2 2 0 0 0 1.1 1.8l1.8.9A2 2 0 0 1 19 15.2V17H5v-1.8a2 2 0 0 1 1.1-1.7l1.8-.9A2 2 0 0 0 9 10.8Z"/>',
  back: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/>',
};
const icon = (name: keyof typeof ICON) =>
  `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;

function button(name: keyof typeof ICON, label: string, run: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'sheet-btn';
  b.title = label;
  b.setAttribute('aria-label', label);
  b.innerHTML = icon(name);
  b.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    run();
  });
  return b;
}

// One watcher for theme changes, however many panels there are.
const panels = new Set<SheetPanel>();
let themes: MutationObserver | null = null;
function watchThemes(): void {
  if (themes || !panels.size) return;
  themes = new MutationObserver(() => panels.forEach((p) => p.themeChanged()));
  themes.observe(document.documentElement, { attributes: true });
}

export class SheetPanel {
  readonly el: HTMLElement;
  private canvas = document.createElement('canvas');
  private view = document.createElement('div');
  private bar = document.createElement('div');
  private input = document.createElement('input');
  private count = document.createElement('span');
  private tabsEl = document.createElement('div');
  private info = document.createElement('span');
  private note = document.createElement('div');
  private back: HTMLButtonElement;
  private pin: HTMLButtonElement | null = null;
  private stops: Array<() => void> = [];
  private book: SheetBook | null = null;
  private tab = 0;
  private sizes: GridSizes | null = null;
  private heights = new Map<SheetTab, Map<number, number>>();
  private cf: CfTester | null = null;
  private x = 0;
  private y = 0;
  private zoom = 1;
  private height = STANDARD_H;
  private moved = false;
  private placed = false;
  private active = false;
  private selected: CellRange | null = null;
  private anchor: { r: number; c: number } | null = null;
  private hits: SheetHit[] = [];
  private hit = -1;
  private found = new Set<number>();
  private frame = 0;
  private visible = false;
  private stale = true;
  private colors: SheetColors | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private measure = makeMeasure();
  private closed = false;

  constructor(private o: SheetPanelOptions) {
    const el = (this.el = document.createElement('div'));
    el.className = 'sheet-panel';
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', `Sheet ${o.name}`);
    el.dataset.sheetPath = o.path;
    this.view.className = 'sheet-view';
    this.view.tabIndex = 0;
    this.view.setAttribute('role', 'application');
    this.view.setAttribute('aria-label', `${o.name}. Drag or use the arrow keys to move, Ctrl+F to search, Enter to open.`);
    this.view.append(this.canvas);
    this.note.className = 'sheet-note';
    this.note.textContent = 'Opening…';
    this.view.append(this.note);

    this.bar.className = 'sheet-find';
    const field = document.createElement('label');
    field.className = 'sheet-find-field';
    field.innerHTML = icon('search');
    this.input.type = 'text';
    this.input.placeholder = 'Search this file';
    this.input.setAttribute('aria-label', `Search ${o.name}`);
    this.input.spellcheck = false;
    this.count.className = 'sheet-find-count';
    this.count.setAttribute('role', 'status');
    field.append(this.input, this.count);
    this.bar.append(field, button('up', 'Previous result (Shift+Enter)', () => this.step(-1)), button('down', 'Next result (Enter)', () => this.step(1)));
    this.view.append(this.bar);

    const foot = document.createElement('div');
    foot.className = 'sheet-foot';
    const name = document.createElement('button');
    name.type = 'button';
    name.className = 'sheet-name';
    name.title = `Open ${o.name}`;
    name.innerHTML = icon('sheet');
    name.append(Object.assign(document.createElement('span'), { textContent: o.name }));
    name.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      o.onOpen(o.path);
    });
    this.tabsEl.className = 'sheet-tabs';
    this.tabsEl.setAttribute('role', 'tablist');
    this.info.className = 'sheet-info';
    this.back = button('back', 'Go back to the default view', () => this.reset());
    this.back.hidden = true;
    foot.append(name, this.tabsEl, this.info, this.back);
    if (o.onSetDefault) {
      this.pin = button('pin', 'Set as default view', () => this.setDefault());
      foot.append(this.pin);
    }
    foot.append(button('open', 'Open the sheet', () => o.onOpen(o.path)));
    const grip = document.createElement('div');
    grip.className = 'sheet-grip';
    grip.title = 'Drag to change the height';
    el.append(this.view, foot);
    if (o.fill) {
      el.classList.add('sheet-fill');
      name.hidden = true;
    } else el.append(grip);
    this.setHeight(this.savedView()?.height ?? this.guessHeight());

    this.listen(grip);
    panels.add(this);
    watchThemes();
    this.stops.push(watchSheet(o.path, (s) => this.show(s)));
  }

  private get key(): string {
    return `${this.o.path}\n${this.o.slot}`;
  }
  private savedView(): SavedView | null {
    const v = viewsOf()[this.key];
    return v && v.from === this.o.target && [v.x, v.y, v.zoom].every(Number.isFinite) ? v : null;
  }
  /** Before the file is read: about as tall as the rows the link names, so the note doesn't jump. */
  private guessHeight(): number {
    const g = parseSheetTarget(this.o.target).range;
    return g && g.r2 - g.r1 < 200 && g.r2 > g.r1 ? (g.r2 - g.r1 + 1) * 21 + HEAD.h + FOOT + 2 : STANDARD_H;
  }
  private setHeight(h: number): void {
    this.height = Math.round(Math.min(MAX_H, Math.max(MIN_H, h)));
    if (!this.o.fill) this.el.style.height = `${this.height}px`;
  }

  // ---- The file ----

  private show(s: SheetState): void {
    if (this.closed) return;
    if (!s.book) {
      this.book = null;
      this.note.hidden = false;
      this.note.textContent = s.error ?? 'Opening…';
      this.el.classList.toggle('sheet-failed', Boolean(s.error));
      this.draw();
      return;
    }
    const before = this.book?.tabs[this.tab]?.name;
    this.book = s.book;
    this.heights.clear();
    this.note.hidden = true;
    this.el.classList.remove('sheet-failed');
    if (!this.placed) this.place();
    else {
      const same = s.book.tabs.findIndex((t) => t.name === before && !t.hidden);
      this.pickTab(same >= 0 ? same : this.firstTab(), false);
    }
    this.drawTabs();
    if (this.input.value) this.search(false);
    this.draw();
  }

  private firstTab(): number {
    return Math.max(0, this.book!.tabs.findIndex((t) => !t.hidden));
  }

  private pickTab(i: number, home: boolean): void {
    this.tab = i;
    const tab = this.book!.tabs[i];
    if (!this.heights.has(tab)) this.heights.set(tab, autoHeights(this.book!, tab, this.measure));
    this.resize();
    this.cf = new CfTester(tab, todaySerial(), this.book!.date1904);
    if (home) {
      this.x = 0;
      this.y = 0;
      this.selected = null;
    }
    this.markHits();
    this.clamp();
  }

  /** Room for scrolling past the end, but not without limit. */
  private resize(): void {
    const tab = this.book!.tabs[this.tab];
    this.sizes = gridSizes(tab, this.heights.get(tab)!, { rows: Math.ceil(900 / tab.defaultHeight / this.zoom), cols: Math.ceil(2400 / tab.defaultWidth / this.zoom) });
  }

  /** First look: where it was left, else the default from the link. */
  private place(): void {
    this.placed = true;
    const saved = this.savedView();
    const i = saved ? this.book!.tabs.findIndex((t) => t.name === saved.sheet && !t.hidden) : -1;
    if (saved && i >= 0) {
      this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, saved.zoom));
      this.pickTab(i, true);
      this.x = saved.x;
      this.y = saved.y;
      this.moved = true;
      if (saved.height) this.setHeight(saved.height);
      this.clamp();
    } else this.goDefault();
    this.back.hidden = !this.moved;
  }

  private goDefault(): void {
    const { sheet, range } = parseSheetTarget(this.o.target);
    const wanted = sheet ? this.book!.tabs.findIndex((t) => t.name.toLowerCase() === sheet.toLowerCase()) : -1;
    this.zoom = 1;
    this.pickTab(wanted >= 0 ? wanted : this.firstTab(), true);
    this.moved = false;
    if (range && this.sizes) {
      const tab = this.book!.tabs[this.tab];
      const r1 = Math.min(range.r1, this.sizes.rows.count - 1);
      const c1 = Math.min(range.c1, this.sizes.cols.count - 1);
      const r2 = Math.min(range.r2, this.sizes.rows.count - 1);
      const c2 = Math.min(range.c2, this.sizes.cols.count - 1);
      const { rows, cols } = this.sizes;
      this.x = Math.max(0, cols.at[c1] - (c1 >= tab.freeze.cols ? cols.at[tab.freeze.cols] : 0));
      this.y = Math.max(0, rows.at[r1] - (r1 >= tab.freeze.rows ? rows.at[tab.freeze.rows] : 0));
      if (r2 > r1 || c2 > c1) {
        const frozen = r1 >= tab.freeze.rows ? rows.at[tab.freeze.rows] : 0;
        // A range that is wider than the note is made smaller, down to a size that can still be read.
        const w = this.view.clientWidth - HEAD.w;
        const need = cols.at[c2 + 1] - cols.at[c1] + (c1 >= tab.freeze.cols ? cols.at[tab.freeze.cols] : 0);
        if (w > 0 && need > w) this.zoom = Math.max(0.6, w / need);
        this.setHeight((rows.at[r2 + 1] - rows.at[r1] + frozen) * this.zoom + HEAD.h + FOOT + 4);
      }
    } else if (this.sizes) {
      const used = this.sizes.rows.at[this.book!.tabs[this.tab].rowCount];
      this.setHeight(Math.min(STANDARD_H, used + HEAD.h + FOOT + 14));
    }
    this.clamp();
  }

  private reset(): void {
    saveView(this.key, null);
    this.goDefault();
    this.back.hidden = true;
    this.drawTabs();
    this.draw();
  }

  /** What is on screen, as it is written in a link: "Sheet1!A7:H15". */
  private target(): string {
    const g = this.shownRange();
    const tab = this.book!.tabs[this.tab];
    return `${quoteSheet(tab.name)}!${rangeName(g)}`;
  }
  private shownRange(): CellRange {
    const { rows, cols } = this.sizes!;
    const tab = this.book!.tabs[this.tab];
    const w = (this.view.clientWidth - HEAD.w) / this.zoom;
    const h = (this.view.clientHeight - HEAD.h) / this.zoom;
    const near = (axis: GridSizes['rows'], from: number, to: number, frozen: number) => {
      const skip = axis.at[Math.min(frozen, axis.count)];
      let a = indexAt(axis, from + skip);
      if (from + skip - axis.at[a] > (axis.at[a + 1] - axis.at[a]) / 2 && a < axis.count - 1) a++;
      let b = indexAt(axis, to - 1);
      if (to - axis.at[b] < (axis.at[b + 1] - axis.at[b]) / 2 && b > a) b--;
      return [a, Math.max(a, b)];
    };
    const [r1, r2] = near(rows, this.y, this.y + h, tab.freeze.rows);
    const [c1, c2] = near(cols, this.x, this.x + w, tab.freeze.cols);
    return { r1, c1, r2, c2 };
  }

  private setDefault(): void {
    if (!this.book || !this.sizes) return;
    const target = this.target();
    if (/[|\][#]/.test(target)) {
      this.say('This sheet’s name can’t be used in a link. Rename it without | [ ] #.');
      return;
    }
    saveView(this.key, null);
    this.moved = false;
    this.back.hidden = true;
    this.o.onSetDefault?.(target);
  }

  private sayTimer: ReturnType<typeof setTimeout> | null = null;
  private say(text: string): void {
    this.info.textContent = text;
    if (this.sayTimer) clearTimeout(this.sayTimer);
    this.sayTimer = setTimeout(() => this.readout(), 5000);
  }

  /** The note was edited around the panel: same file, other default. */
  update(o: SheetPanelOptions): void {
    const other = o.target !== this.o.target;
    this.o = o;
    if (other && this.book) {
      this.goDefault();
      this.back.hidden = true;
      this.drawTabs();
      this.draw();
    }
  }

  // ---- Moving around ----

  private clamp(): void {
    if (!this.sizes) return;
    const { rows, cols } = this.sizes;
    const w = Math.max(0, this.view.clientWidth - HEAD.w) / this.zoom;
    const h = Math.max(0, this.view.clientHeight - HEAD.h) / this.zoom;
    this.x = Math.min(Math.max(0, this.x), Math.max(0, cols.at[cols.count] - w));
    this.y = Math.min(Math.max(0, this.y), Math.max(0, rows.at[rows.count] - h));
  }

  private pan(dx: number, dy: number): void {
    this.x += dx / this.zoom;
    this.y += dy / this.zoom;
    this.clamp();
    this.changed();
  }

  private changed(): void {
    this.moved = true;
    this.back.hidden = false;
    this.draw();
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.keep(), 300);
  }
  private keep(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.book || !this.moved) return;
    saveView(this.key, { sheet: this.book.tabs[this.tab].name, x: Math.round(this.x), y: Math.round(this.y), zoom: Math.round(this.zoom * 1000) / 1000, height: this.height, from: this.o.target });
  }

  private zoomAt(factor: number, sx: number, sy: number): void {
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * factor));
    const px = Math.max(0, sx - HEAD.w);
    const py = Math.max(0, sy - HEAD.h);
    this.x += px / this.zoom - px / next;
    this.y += py / this.zoom - py / next;
    this.zoom = next;
    this.resize();
    this.clamp();
    this.changed();
  }

  /** Bring a cell into view. */
  private reveal(r: number, c: number, center: boolean): void {
    if (!this.sizes) return;
    const tab = this.book!.tabs[this.tab];
    const { rows, cols } = this.sizes;
    const one = (axis: GridSizes['rows'], i: number, end: number, at: number, room: number, frozen: number) => {
      if (i < frozen) return at;
      const skip = axis.at[frozen];
      const a = axis.at[i];
      const b = axis.at[Math.min(axis.count, end + 1)];
      if (a >= at + skip && b <= at + room) return at;
      if (center) return a - skip - Math.max(0, (room - skip - (b - a)) / 2);
      return a < at + skip ? a - skip : b - room;
    };
    const g = mergeAt(tab, r, c) ?? { r1: r, c1: c, r2: r, c2: c };
    this.x = one(cols, g.c1, g.c2, this.x, (this.view.clientWidth - HEAD.w) / this.zoom, tab.freeze.cols);
    this.y = one(rows, g.r1, g.r2, this.y, (this.view.clientHeight - HEAD.h) / this.zoom, tab.freeze.rows);
    this.clamp();
  }

  private cellAt(sx: number, sy: number): { r: number; c: number } | null {
    if (!this.sizes || sx < HEAD.w || sy < HEAD.h) return null;
    const tab = this.book!.tabs[this.tab];
    const { rows, cols } = this.sizes;
    const px = (sx - HEAD.w) / this.zoom;
    const py = (sy - HEAD.h) / this.zoom;
    const c = indexAt(cols, px < cols.at[tab.freeze.cols] ? px : px + this.x);
    const r = indexAt(rows, py < rows.at[tab.freeze.rows] ? py : py + this.y);
    const g = mergeAt(tab, r, c);
    return g ? { r: g.r1, c: g.c1 } : { r, c };
  }

  private select(r: number, c: number, extend: boolean): void {
    const tab = this.book!.tabs[this.tab];
    if (!extend || !this.anchor) this.anchor = { r, c };
    const a = this.anchor;
    const g = mergeAt(tab, r, c);
    this.selected = { r1: Math.min(a.r, r), c1: Math.min(a.c, c), r2: Math.max(a.r, g?.r2 ?? r), c2: Math.max(a.c, g?.c2 ?? c) };
    this.readout();
    this.draw();
  }

  private readout(): void {
    if (this.sayTimer) clearTimeout(this.sayTimer);
    this.sayTimer = null;
    const s = this.selected;
    if (!s || !this.book) {
      this.info.textContent = '';
      this.info.title = '';
      return;
    }
    const tab = this.book.tabs[this.tab];
    const cell = tab.cells.get(cellKey(s.r1, s.c1));
    const g = mergeAt(tab, s.r1, s.c1);
    const one = (s.r1 === s.r2 && s.c1 === s.c2) || (g && g.r2 === s.r2 && g.c2 === s.c2);
    const text = one ? (cell?.f ? `=${cell.f}` : cell ? shownText(cell, this.book.looks[cell.s] ?? {}, this.book.date1904).text : '') : '';
    this.info.textContent = `${one ? cellName(s.r1, s.c1) : `${cellName(s.r1, s.c1)}:${cellName(s.r2, s.c2)}`}${text ? `  ${text.replace(/\s+/g, ' ').slice(0, 200)}` : ''}`;
    this.info.title = text;
  }

  private copy(): void {
    const s = this.selected;
    if (!s || !this.book) return;
    const tab = this.book.tabs[this.tab];
    const lines: string[] = [];
    for (let r = s.r1; r <= Math.min(s.r2, s.r1 + 20_000); r++) {
      const line: string[] = [];
      for (let c = s.c1; c <= s.c2; c++) {
        const cell = tab.cells.get(cellKey(r, c));
        const t = cell ? shownText(cell, this.book.looks[cell.s] ?? {}, this.book.date1904).text : '';
        line.push(/[\t\n"]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t);
      }
      lines.push(line.join('\t'));
    }
    void navigator.clipboard.writeText(lines.join('\n')).then(() => this.say('Copied'), () => this.say('Could not copy'));
  }

  // ---- Search ----

  private search(go: boolean): void {
    this.hits = this.book ? searchBook(this.book, this.input.value) : [];
    if (!go) {
      this.hit = Math.min(this.hit, this.hits.length - 1);
      this.markHits();
      this.showCount();
      return;
    }
    // Start with the first result at or after what is on screen now.
    const at = this.sizes ? this.shownRange() : { r1: 0, c1: 0, r2: 0, c2: 0 };
    const near = this.hits.findIndex((h) => h.tab > this.tab || (h.tab === this.tab && (h.r > at.r1 || (h.r === at.r1 && h.c >= at.c1))));
    this.hit = this.hits.length ? Math.max(0, near) : -1;
    this.goHit();
  }
  private step(by: number): void {
    if (!this.hits.length) return this.search(true);
    this.hit = (this.hit + by + this.hits.length) % this.hits.length;
    this.goHit();
  }
  private goHit(): void {
    const h = this.hits[this.hit];
    if (h) {
      if (h.tab !== this.tab) {
        this.pickTab(h.tab, true);
        this.drawTabs();
      }
      this.reveal(h.r, h.c, true);
      this.select(h.r, h.c, false);
      this.changed();
    }
    this.markHits();
    this.showCount();
    this.draw();
  }
  private markHits(): void {
    this.found = new Set(this.hits.filter((h) => h.tab === this.tab).map((h) => cellKey(h.r, h.c)));
  }
  private showCount(): void {
    const n = this.hits.length;
    this.count.textContent = !this.input.value.trim() ? '' : n ? `${this.hit + 1} of ${n >= 2000 ? '2000+' : n}` : 'No results';
  }

  // ---- Input ----

  private activate(on: boolean): void {
    if (this.active === on) return;
    this.active = on;
    this.el.classList.toggle('sheet-active', on);
  }

  private listen(grip: HTMLElement): void {
    const { view, canvas, input } = this;
    // The editor around the panel must not take these for itself.
    for (const type of ['mousedown', 'pointerdown', 'dblclick', 'beforeinput', 'input', 'copy', 'cut', 'paste', 'contextmenu'] as const) this.el.addEventListener(type, (e) => e.stopPropagation());

    canvas.addEventListener('pointerdown', (e) => {
      if (!this.book || e.button > 1) return;
      e.preventDefault();
      view.focus({ preventScroll: true });
      this.activate(true);
      const box = canvas.getBoundingClientRect();
      const scale = box.width / Math.max(1, view.clientWidth);
      const at = { x: e.clientX, y: e.clientY };
      let last = at;
      let dragging = false;
      canvas.setPointerCapture(e.pointerId);
      const move = (m: PointerEvent) => {
        if (!dragging && Math.hypot(m.clientX - at.x, m.clientY - at.y) < 4) return;
        dragging = true;
        view.classList.add('sheet-dragging');
        this.pan((last.x - m.clientX) / scale, (last.y - m.clientY) / scale);
        last = { x: m.clientX, y: m.clientY };
      };
      const up = (u: PointerEvent) => {
        canvas.removeEventListener('pointermove', move);
        canvas.removeEventListener('pointerup', up);
        canvas.removeEventListener('pointercancel', up);
        view.classList.remove('sheet-dragging');
        if (dragging) return;
        const cell = this.cellAt((u.clientX - box.left) / scale, (u.clientY - box.top) / scale);
        if (cell) this.select(cell.r, cell.c, u.shiftKey);
      };
      canvas.addEventListener('pointermove', move);
      canvas.addEventListener('pointerup', up);
      canvas.addEventListener('pointercancel', up);
    });
    canvas.addEventListener('dblclick', () => this.o.onOpen(this.o.path));
    view.addEventListener(
      'wheel',
      (e) => {
        if (!this.book) return;
        const zooming = e.ctrlKey || e.metaKey;
        // Until the panel is clicked, the wheel scrolls the note past it.
        if (!this.active && !zooming) return;
        e.preventDefault();
        e.stopPropagation();
        const step = e.deltaMode === 1 ? 33 : 1;
        if (zooming) {
          const box = canvas.getBoundingClientRect();
          const scale = box.width / Math.max(1, view.clientWidth);
          this.zoomAt(Math.exp(-Math.max(-120, Math.min(120, e.deltaY * step)) / 500), (e.clientX - box.left) / scale, (e.clientY - box.top) / scale);
        } else if (e.shiftKey && !e.deltaX) this.pan(e.deltaY * step, 0);
        else this.pan(e.deltaX * step, e.deltaY * step);
      },
      { passive: false }
    );
    view.addEventListener('keydown', (e) => {
      if (e.target === input || !this.book) return;
      const mod = e.ctrlKey || e.metaKey;
      const arrows: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
      if (mod && e.key.toLowerCase() === 'f') {
        input.focus();
        input.select();
      } else if (mod && e.key.toLowerCase() === 'c' && this.selected) this.copy();
      else if (arrows[e.key] && !mod) {
        const [dr, dc] = arrows[e.key];
        this.activate(true);
        if (this.selected && this.sizes) {
          const s = this.selected;
          const g = mergeAt(this.book.tabs[this.tab], s.r1, s.c1);
          const r = Math.max(0, Math.min(this.sizes.rows.count - 1, dr > 0 && g ? g.r2 + 1 : s.r1 + dr));
          const c = Math.max(0, Math.min(this.sizes.cols.count - 1, dc > 0 && g ? g.c2 + 1 : s.c1 + dc));
          this.select(r, c, e.shiftKey);
          this.reveal(r, c, false);
          this.changed();
        } else this.pan(dc * 60, dr * 42);
      } else if (e.key === 'PageDown' || e.key === 'PageUp') this.pan(0, (e.key === 'PageUp' ? -1 : 1) * (view.clientHeight - HEAD.h - 20));
      else if (e.key === 'Home') {
        this.x = 0;
        if (mod) this.y = 0;
        this.changed();
      } else if (e.key === 'Enter') this.o.onOpen(this.o.path);
      else if (e.key === 'Escape') {
        this.selected = null;
        this.readout();
        this.activate(false);
        this.draw();
        view.blur();
      } else if (mod && (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '0')) {
        if (e.key === '0') this.zoomAt(1 / this.zoom, HEAD.w, HEAD.h);
        else this.zoomAt(e.key === '-' ? 1 / 1.15 : 1.15, view.clientWidth / 2, view.clientHeight / 2);
      } else return;
      e.preventDefault();
      e.stopPropagation();
    });
    input.addEventListener('input', () => {
      if (this.searchTimer) clearTimeout(this.searchTimer);
      this.searchTimer = setTimeout(() => this.search(true), 140);
    });
    input.addEventListener('keydown', (e) => {
      // Shortcuts of the app still work; everything else is for the search field.
      if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        if (this.searchTimer) {
          clearTimeout(this.searchTimer);
          this.searchTimer = null;
          if (!this.hits.length || this.count.dataset.for !== input.value) {
            this.count.dataset.for = input.value;
            this.search(true);
            return;
          }
        }
        this.step(e.shiftKey ? -1 : 1);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        input.value = '';
        this.search(false);
        this.draw();
        view.focus({ preventScroll: true });
      }
    });
    this.el.addEventListener('focusout', (e) => {
      if (!(e.relatedTarget instanceof Node) || !this.el.contains(e.relatedTarget)) this.activate(false);
    });

    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const y = e.clientY;
      const h = this.height;
      grip.setPointerCapture(e.pointerId);
      const move = (m: PointerEvent) => {
        this.setHeight(h + m.clientY - y);
        this.changed();
      };
      const up = () => {
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', up);
        grip.removeEventListener('pointercancel', up);
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
      grip.addEventListener('pointercancel', up);
    });

    const size = new ResizeObserver(() => {
      if (this.book) this.clamp();
      this.draw();
    });
    size.observe(view);
    const seen = new IntersectionObserver(
      (entries) => {
        this.visible = entries[entries.length - 1].isIntersecting;
        if (this.visible && this.stale) this.draw();
      },
      { rootMargin: '200px' }
    );
    seen.observe(view);
    this.stops.push(() => size.disconnect(), () => seen.disconnect());
  }

  private drawTabs(): void {
    if (!this.book) return;
    const tabs = this.book.tabs.map((t, i) => ({ t, i })).filter(({ t }) => !t.hidden);
    this.tabsEl.replaceChildren(
      ...tabs.map(({ t, i }) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sheet-tab';
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', String(i === this.tab));
        b.textContent = t.name;
        b.title = t.name;
        if (t.color) b.style.setProperty('--tab-color', t.color);
        b.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.pickTab(i, true);
          this.readout();
          this.drawTabs();
          this.changed();
        });
        return b;
      })
    );
    this.tabsEl.hidden = tabs.length < 2 && this.book.kind === 'csv';
    const on = this.tabsEl.querySelector<HTMLElement>('[aria-selected="true"]');
    if (on) this.tabsEl.scrollLeft = Math.max(0, on.offsetLeft - this.tabsEl.offsetLeft - 40);
  }

  // ---- Drawing ----

  private sharp = 1;
  /** Drawn larger, for a board that is zoomed in. */
  setSharp(by: number): void {
    if (by === this.sharp) return;
    this.sharp = by;
    this.draw();
  }

  themeChanged(): void {
    this.colors = null;
    this.draw();
  }
  private readColors(): SheetColors {
    return {
      dark: isDark(),
      eink: document.documentElement.dataset.appearance === 'eink',
      ...plainColors(this.el, {
        page: 'var(--sheet-page)', ink: 'var(--sheet-ink)', soft: 'var(--sheet-soft)', grid: 'var(--sheet-grid)', head: 'var(--sheet-head)', accent: 'var(--accent-teal)', mark: 'var(--sheet-mark)',
      }),
    };
  }

  private draw(): void {
    this.stale = true;
    if (this.frame || !this.visible) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.paint();
    });
  }

  private paint(): void {
    const w = this.view.clientWidth;
    const h = this.view.clientHeight;
    if (!w || !h) return;
    this.stale = false;
    const dpr = Math.min(3, (window.devicePixelRatio || 1) * this.sharp);
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.canvas.style.width = `${w}px`;
      this.canvas.style.height = `${h}px`;
    }
    const ctx = this.canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!this.book || !this.sizes || !this.cf) return;
    this.colors ??= this.readColors();
    const cur = this.hits[this.hit];
    paintSheet(ctx, {
      book: this.book, tab: this.book.tabs[this.tab], sizes: this.sizes, cf: this.cf, x: this.x, y: this.y, zoom: this.zoom, width: w, height: h, colors: this.colors,
      head: HEAD, selected: this.selected, found: this.found, current: cur && cur.tab === this.tab ? cellKey(cur.r, cur.c) : null,
    });
  }

  destroy(): void {
    if (this.closed) return;
    this.keep();
    this.closed = true;
    for (const t of [this.saveTimer, this.searchTimer, this.sayTimer]) if (t) clearTimeout(t);
    if (this.frame) cancelAnimationFrame(this.frame);
    for (const s of this.stops) s();
    panels.delete(this);
    if (!panels.size) {
      themes?.disconnect();
      themes = null;
    }
  }
}

