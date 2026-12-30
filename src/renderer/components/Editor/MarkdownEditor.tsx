import type { ChronologyIndex } from '../../../shared/chronology/chronology';
import { listEditing, toggleListKind } from './listEditing';
import { joinDictationEdit } from '../../../shared/dictationText';
import type { ListKind } from '../../../shared/lists';
import { dictationPreview, setPreview } from './dictationPreview';
import { formEdit, hiddenProperties, hiddenUntil, textChange } from './hiddenProperties';
import { isShownPath, sheetLines, sheetLink } from '../../../shared/sheet/links';
import { isSheetPath, type SheetBook } from '../../../shared/sheet/model';
import { fenceAt } from '../../../shared/code/fences';
import { closeFenceKey, codeBrace, codeNewline, codeTab, codeBlocks, codeCompletions, codeLineDecorations, fencesOf, inCode, insertCodeBlock, setLanguage, type PickLanguage } from '../../code/editorCode';
import { codeHighlighter } from '../../code/codeTags';
import { findLanguage } from '../../code/highlight';
import { LanguageMenu } from '../../code/LanguageMenu';
import { ListBuilder } from '../../autolist/ListBuilder';
import { listPanel, mountLists } from '../../autolist/listPanel';
import { isListInfo } from '../../../shared/autolist/query';
import { mountCode } from '../../code/mountCode';
import { mountSheetPanels, restPanel, takePanel, updatePanel } from '../../sheet/mountPanels';
import { PasteMenu } from '../../sheet/PasteMenu';
import { readClipboardTable, toMarkdownTable, type ClipboardTable } from '../../sheet/pasteTable';
import type { SheetPanelOptions } from '../../sheet/SheetPanel';
import { propertyTagCompletions, tagCompletions } from './tagCompletion';
import { milestoneCards, milestoneInsertPos, refreshMilestonesEffect, type MilestoneContext } from './milestoneCards';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  autocompletion,
  startCompletion,
  type Completion,
  type CompletionContext,
} from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown';
import { yaml } from '@codemirror/lang-yaml';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { searchKeymap } from '@codemirror/search';
import {
  Prec,
  Compartment,
  EditorSelection,
  EditorState,
  RangeSetBuilder,
  StateEffect,
  StateField,
} from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  lineNumbers,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { tags as lezerTags } from '@lezer/highlight';
import {
  Bold,
  CheckSquare,
  Code,
  Columns2,
  Columns3,
  Copy,
  FileText,
  Italic,
  Link2,
  List,
  Lock,
  Scissors,
  Sparkles,
  Underline,
  Unlock,
  Type,
  Wand2,
} from 'lucide-react';
import * as Y from 'yjs';
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
} from 'y-protocols/awareness';
import { yCollab, ySyncAnnotation } from 'y-codemirror.next';
import type {
  EditorViewMode,
  ParsedNote,
  TextSelectionLock,
  ThemeMode,
  UserProfile,
  VaultEntry,
} from '../../../shared/types';
import { checkRangesOverlap } from '../../../shared/sync/syncProtocol';
import { inlineTagRegex, isTagLikeColor, parseWikiLinkContent } from '../../../shared/parser/markdownParser';
import { emitTagClick, lifespanTagTitle } from '../../tags/tagEvents';
import {
  addTableColumn,
  addTableRow,
  createMarkdownTable,
  deleteTableColumn,
  deleteTableRow,
  moveTableColumn,
  moveTableRow,
  parseMarkdownTable,
  serializeMarkdownTable,
  updateTableCell,
  type ParsedTable,
} from '../../../shared/parser/tableUtils';
import { fixGrammar, summarizeText } from '../../../shared/text/textTransforms';
import {
  classifyAttachment,
  getPosixBasename,
  GRAPH_MUTED_SWATCHES,
  stripMdExtension,
} from '../../../shared/constants';
import { renderColumnsHtml } from './markdownRender';
import {
  IMAGE_SIZE_PRESETS,
  imagePresentation,
  parseImageOptions,
  rewriteImageEmbed,
  type ImageLayout,
  type ImageOptions,
} from '../../../shared/imageLayout';
import { FONT_CATALOG, FONT_CATEGORY_LABELS, resolveFont } from '../../../shared/fonts';
import { findFontSpans, fontSpanOpen, FONT_SPAN_CLOSE, stripFontSpans } from '../../../shared/fontSpans';
import { registerEditorView } from './editorRegistry';
import { chapterMode, noteNames, type ChapterPage } from '../../book/chapterMode';

export interface MarkdownEditorHandle {
  toggleBulletList: () => void;
  toggleTaskList: () => void;
  toggleNumberedList: () => void;
  /** Turn the lines of the selection into a heading (1–6) or normal text (0). */
  setHeading: (level: number) => void;
  /** Text being recognized right now, shown greyed at the cursor (null removes it). */
  setDictationPreview: (text: string | null) => void;
  insertColumns: (count: 2 | 3) => void;
  insertTable: (rows: number, cols: number) => void;
  insertPageBreak: () => void;
  /** Opens the form for a list that builds itself. */
  insertList: () => void;
  /** Asks for the language, then adds a code block around the selection. */
  insertCode: () => void;
  applyTextColor: (hexColor: string) => void;
  toggleUnderline: () => void;
  /** Link the selection, or open the list of notes to link to. */
  insertLink: () => void;
  insertTextAtCursor: (text: string) => void;
  /** Add a dictated phrase at the cursor; '' ends the last sentence. `pause` is the silence before it. */
  insertDictation: (text: string, pause: number | null) => void;
  /** Dictation begins: if the cursor was never placed in this note, write at the end. */
  prepareDictation: () => void;
  /** Save image files and embed them at the cursor. */
  addImages: (files: File[]) => void;
  /**
   * Insert a milestone line (`@@ date | title`). With `replaceLineFrom`, it replaces that line (the
   * `@@` the user typed); otherwise it goes where its date belongs among the note's milestones.
   */
  insertMilestone: (line: string, at: number, replaceLineFrom?: number) => void;
  /** Change the text from outside the editor (the note details form); can be undone with Ctrl+Z. */
  editText: (change: (text: string) => string) => void;
}

interface MarkdownEditorProps {
  notePath: string;
  content: string;
  mode: 'live' | 'source';
  themeMode: ThemeMode;
  editorZoom: number;
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  allTags: Array<{ tag: string; count: number }>;
  scrollToLine?: number | null;
  editorHandleRef?: React.MutableRefObject<MarkdownEditorHandle | null>;
  syncActive?: boolean;
  localProfile?: UserProfile | null;
  isMasterOfVault?: boolean;
  activeLocks?: TextSelectionLock[];
  onLockSelection?: (from: number, to: number) => void;
  onUnlockSelection?: (lockId: string) => void;
  onLockedEditBlocked?: (lock: TextSelectionLock) => void;
  onSyncError?: (message: string) => void;
  onZoomDelta?: (delta: number) => void;
  onChange: (nextContent: string) => void;
  onNavigateLink: (target: string, heading?: string) => void;
  /** Save pasted/dropped images into the vault; resolves to their vault paths. */
  onAddImages?: (files: File[]) => Promise<string[]>;
  /** Save a sheet file next to the note; resolves to its vault path. */
  onAddSheet?: (source: SheetBook | File) => Promise<string | null>;
  /** View-only (e.g. a view-only collaborator in a Sync Session). */
  readOnly?: boolean;
  /** Chronology for milestone cards (0.12). */
  chronologyIndex?: ChronologyIndex | null;
  /** Fold milestones after this day ordinal ("As of"). */
  asOf?: number | null;
  /** Typing `@@` on an empty line: open the milestone date picker for that line. */
  onRequestMilestone?: (lineFrom: number) => void;
  /** Set while this note is a chapter of a book (0.33). */
  chapter?: ChapterPage | null;
}

interface EditorContextData {
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  allTags: Array<{ tag: string; count: number }>;
  mode: EditorViewMode;
  notePath: string;
  resolveTarget: (target: string) => VaultEntry | null;
  onNavigateLink: (target: string, heading?: string) => void;
  onSheetDefault: (path: string, n: number, target: string) => void;
  onPickLanguage: PickLanguage;
  /** Open the form for the `n`th list of the note. */
  onEditList: (n: number) => void;
  /** Right-click on an image in the note: show its layout menu. */
  onImageMenu: (info: ImageMenuState) => void;
}

interface ImageMenuState {
  x: number;
  y: number;
  /** Document range of the `![[...]]` embed. */
  from: number;
  to: number;
  embed: string;
  options: ImageOptions;
}

/**
 * An image embed, laid out by its options (full width, floated left/right with text beside it,
 * centred, inline). Inline element so text on the same and following lines can flow around it.
 */
class ImageEmbedWidget extends WidgetType {
  constructor(
    readonly path: string,
    readonly name: string,
    readonly options: ImageOptions,
    readonly embedText: string,
    readonly ctxRef: React.MutableRefObject<EditorContextData>
  ) {
    super();
  }

  eq(other: ImageEmbedWidget): boolean {
    return other.path === this.path && other.embedText === this.embedText;
  }

  toDOM(view: EditorView): HTMLElement {
    const pres = imagePresentation(this.options);
    const box = document.createElement('span');
    box.className = `${pres.className} osm-img-live`;
    if (pres.style) box.setAttribute('style', pres.style);
    const img = document.createElement('img');
    img.src = window.osmium.getAssetUrl(this.path);
    img.alt = this.options.alt ?? this.name;
    img.draggable = false;
    box.title = 'Right-click for image layout and size';
    box.appendChild(img);
    box.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const pos = view.posAtDOM(box);
      const text = view.state.doc.sliceString(pos, pos + this.embedText.length);
      const from = text === this.embedText ? pos : view.state.doc.toString().indexOf(this.embedText);
      if (from < 0) return;
      this.ctxRef.current.onImageMenu({
        x: e.clientX,
        y: e.clientY,
        from,
        to: from + this.embedText.length,
        embed: this.embedText,
        options: this.options,
      });
    });
    return box;
  }

  ignoreEvent(e: Event): boolean {
    return e.type === 'contextmenu';
  }
}

interface SelectionMenuState {
  x: number;
  y: number;
  from: number;
  to: number;
  selectedText: string;
}

const refreshDecorationsEffect = StateEffect.define<null>();

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

const osmiumHighlightStyle = HighlightStyle.define([
  { tag: lezerTags.heading1, color: 'var(--text-primary)', fontWeight: '600', class: 'cm-osm-heading' },
  { tag: lezerTags.heading2, color: 'var(--text-primary)', fontWeight: '600', class: 'cm-osm-heading' },
  { tag: [lezerTags.heading3, lezerTags.heading4, lezerTags.heading5, lezerTags.heading6], color: 'var(--text-primary)', fontWeight: '600', class: 'cm-osm-heading' },
  { tag: lezerTags.strong, color: 'var(--text-primary)', fontWeight: '600' },
  { tag: lezerTags.emphasis, color: 'var(--text-primary)', fontStyle: 'italic' },
  { tag: lezerTags.link, color: 'var(--accent-teal)' },
  { tag: lezerTags.url, color: 'var(--accent-blue)' },
  { tag: lezerTags.quote, color: 'var(--text-secondary)', fontStyle: 'italic' },
  { tag: lezerTags.monospace, color: 'var(--text-primary)', class: 'cm-osm-code' },
  { tag: lezerTags.comment, color: 'var(--text-muted)' },
  { tag: lezerTags.meta, color: 'var(--text-muted)' },
], { scope: markdownLanguage });

class EmbedPreviewWidget extends WidgetType {
  constructor(
    readonly targetName: string,
    readonly entry: VaultEntry | null,
    readonly note: ParsedNote | null,
    readonly onOpen: (target: string) => void
  ) {
    super();
  }

  eq(other: EmbedPreviewWidget): boolean {
    return (
      other.targetName === this.targetName &&
      other.entry?.path === this.entry?.path &&
      other.note?.modifiedAt === this.note?.modifiedAt
    );
  }

  toDOM(): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.className = 'embed-card';

    if (this.entry && this.entry.kind === 'attachment') {
      const cat = classifyAttachment(this.entry.extension);
      if (cat === 'image') {
        const img = document.createElement('img');
        img.className = 'embed-image';
        img.src = window.osmium.getAssetUrl(this.entry.path);
        img.alt = this.entry.name;
        wrapper.style.padding = '6px';
        wrapper.style.borderLeft = 'none';
        wrapper.style.background = 'transparent';
        wrapper.appendChild(img);
        return wrapper;
      }
      if (cat === 'audio') {
        const audio = document.createElement('audio');
        audio.controls = true;
        audio.src = window.osmium.getAssetUrl(this.entry.path);
        wrapper.appendChild(audio);
        return wrapper;
      }
    }

    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.alignItems = 'center';
    header.style.justifyContent = 'space-between';
    header.style.marginBottom = '4px';

    const title = document.createElement('span');
    title.style.fontWeight = '600';
    title.style.color = 'var(--accent-teal)';
    title.style.fontSize = '13px';
    title.textContent = this.note ? this.note.title : this.targetName;

    const btn = document.createElement('button');
    btn.textContent = this.entry ? 'Open Note' : 'Create Note';
    btn.className = 'low-btn';
    btn.style.padding = '2px 8px';
    btn.style.fontSize = '11px';
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onOpen(this.targetName);
    };

    header.appendChild(title);
    header.appendChild(btn);
    wrapper.appendChild(header);

    const body = document.createElement('div');
    body.style.color = 'var(--text-secondary)';
    body.style.fontSize = '12.5px';
    body.textContent = this.note?.excerpt
      ? this.note.excerpt
      : this.entry
        ? this.entry.path
        : `Unresolved embed: [[${this.targetName}]]`;
    wrapper.appendChild(body);

    return wrapper;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

const unmountSheets = new WeakMap<HTMLElement, () => void>();

class ColumnsPreviewWidget extends WidgetType {
  constructor(
    readonly count: number,
    readonly innerBlock: string,
    readonly blockFrom: number,
    readonly ctxRef: React.MutableRefObject<EditorContextData>
  ) {
    super();
  }

  eq(other: ColumnsPreviewWidget): boolean {
    return (
      other.count === this.count &&
      other.innerBlock === this.innerBlock &&
      other.blockFrom === this.blockFrom
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const container = document.createElement('div');
    container.className = 'markdown-reading';
    container.style.position = 'relative';
    container.innerHTML = renderColumnsHtml(
      this.count,
      this.innerBlock,
      this.ctxRef.current.resolveTarget,
      this.ctxRef.current.notes
    );

    const endLists = mountLists(container, this.ctxRef.current.notePath, (p) => this.ctxRef.current.onNavigateLink(p));
    mountCode(container);
    const endSheets = mountSheetPanels(container, `${this.ctxRef.current.notePath}#columns${this.blockFrom}`, (p) => this.ctxRef.current.onNavigateLink(p));
    unmountSheets.set(container, () => (endLists(), endSheets()));

    const editBadge = document.createElement('button');
    editBadge.textContent = 'Edit Columns';
    editBadge.className = 'low-btn';
    editBadge.style.position = 'absolute';
    editBadge.style.top = '4px';
    editBadge.style.right = '6px';
    editBadge.style.padding = '2px 7px';
    editBadge.style.fontSize = '10.5px';
    editBadge.style.opacity = '0.8';
    editBadge.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      view.dispatch({
        selection: EditorSelection.cursor(this.blockFrom),
      });
      view.focus();
    };
    container.appendChild(editBadge);

    container.addEventListener('click', (e) => {
      const anchor = (e.target as HTMLElement).closest('a.wikilink');
      if (anchor) {
        e.preventDefault();
        e.stopPropagation();
        const target = anchor.getAttribute('data-target');
        const heading = anchor.getAttribute('data-heading') || undefined;
        if (target) this.ctxRef.current.onNavigateLink(target, heading);
      }
    });

    return container;
  }

  destroy(dom: HTMLElement): void {
    unmountSheets.get(dom)?.();
  }

  ignoreEvent(): boolean {
    return true;
  }
}

class TablePreviewWidget extends WidgetType {
  constructor(
    readonly rawBlock: string,
    readonly parsed: ParsedTable,
    readonly blockFrom: number,
    readonly blockTo: number
  ) {
    super();
  }

  eq(other: TablePreviewWidget): boolean {
    return (
      other.rawBlock === this.rawBlock &&
      other.blockFrom === this.blockFrom &&
      other.blockTo === this.blockTo
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'osmium-table-wrap';

    const commitTable = (nextTable: ParsedTable) => {
      const nextMd = serializeMarkdownTable(nextTable);
      view.dispatch({
        changes: { from: this.blockFrom, to: this.blockTo, insert: nextMd },
      });
    };

    const toolbar = document.createElement('div');
    toolbar.className = 'osmium-table-toolbar';

    const hint = document.createElement('span');
    hint.textContent = 'Drag column headers or row handles to reorder · Drag column borders to resize';
    toolbar.appendChild(hint);

    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.gap = '4px';

    const mkBtn = (label: string, onClick: () => void) => {
      const b = document.createElement('button');
      b.className = 'low-btn';
      b.style.padding = '2px 7px';
      b.style.fontSize = '11px';
      b.textContent = label;
      b.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      };
      return b;
    };

    actions.appendChild(mkBtn('+ Row', () => commitTable(addTableRow(this.parsed))));
    actions.appendChild(mkBtn('+ Col', () => commitTable(addTableColumn(this.parsed))));
    actions.appendChild(
      mkBtn('Source', () => {
        view.dispatch({ selection: EditorSelection.cursor(this.blockFrom) });
        view.focus();
      })
    );
    toolbar.appendChild(actions);
    wrap.appendChild(toolbar);

    const tableEl = document.createElement('table');
    tableEl.className = 'osmium-table';

    let draggedCol: number | null = null;
    let draggedRow: number | null = null;

    // Header Row
    const thead = document.createElement('thead');
    const headTr = document.createElement('tr');

    const cornerTh = document.createElement('th');
    cornerTh.style.width = '34px';
    cornerTh.style.textAlign = 'center';
    cornerTh.textContent = '#';
    headTr.appendChild(cornerTh);

    this.parsed.headers.forEach((headerText, colIdx) => {
      const th = document.createElement('th');
      th.draggable = true;
      th.style.minWidth = '90px';

      th.ondragstart = (e) => {
        draggedCol = colIdx;
        draggedRow = null;
        e.dataTransfer?.setData('text/plain', String(colIdx));
      };
      th.ondragover = (e) => {
        if (draggedCol !== null && draggedCol !== colIdx) {
          e.preventDefault();
          th.classList.add('drag-over');
        }
      };
      th.ondragleave = () => th.classList.remove('drag-over');
      th.ondrop = (e) => {
        e.preventDefault();
        th.classList.remove('drag-over');
        if (draggedCol !== null && draggedCol !== colIdx) {
          commitTable(moveTableColumn(this.parsed, draggedCol, colIdx));
        }
        draggedCol = null;
      };

      const inner = document.createElement('div');
      inner.style.display = 'flex';
      inner.style.alignItems = 'center';
      inner.style.gap = '4px';

      const handle = document.createElement('span');
      handle.className = 'osmium-table-drag-handle';
      handle.textContent = '⋮⋮';
      handle.title = 'Drag to reorder column';
      inner.appendChild(handle);

      const input = document.createElement('input');
      input.className = 'osmium-table-cell-input';
      input.style.fontWeight = '600';
      input.value = headerText;
      input.onmousedown = (e) => e.stopPropagation();
      input.onchange = () => commitTable(updateTableCell(this.parsed, -1, colIdx, input.value));
      inner.appendChild(input);

      if (this.parsed.headers.length > 1) {
        const delColBtn = document.createElement('button');
        delColBtn.textContent = '×';
        delColBtn.title = 'Delete column';
        delColBtn.style.color = 'var(--text-muted)';
        delColBtn.style.fontSize = '12px';
        delColBtn.onclick = (e) => {
          e.stopPropagation();
          commitTable(deleteTableColumn(this.parsed, colIdx));
        };
        inner.appendChild(delColBtn);
      }

      th.appendChild(inner);

      // Column width resizer
      const resizer = document.createElement('div');
      resizer.className = 'osmium-table-col-resizer';
      resizer.onmousedown = (e) => {
        e.stopPropagation();
        e.preventDefault();
        const startX = e.clientX;
        const startW = th.getBoundingClientRect().width;
        const onMove = (ev: MouseEvent) => {
          th.style.width = `${Math.max(70, startW + (ev.clientX - startX))}px`;
        };
        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      };
      th.appendChild(resizer);

      headTr.appendChild(th);
    });

    thead.appendChild(headTr);
    tableEl.appendChild(thead);

    // Body Rows
    const tbody = document.createElement('tbody');
    this.parsed.rows.forEach((rowCells, rowIdx) => {
      const tr = document.createElement('tr');

      tr.ondragover = (e) => {
        if (draggedRow !== null && draggedRow !== rowIdx) {
          e.preventDefault();
          tr.classList.add('drag-over');
        }
      };
      tr.ondragleave = () => tr.classList.remove('drag-over');
      tr.ondrop = (e) => {
        e.preventDefault();
        tr.classList.remove('drag-over');
        if (draggedRow !== null && draggedRow !== rowIdx) {
          commitTable(moveTableRow(this.parsed, draggedRow, rowIdx));
        }
        draggedRow = null;
      };

      const handleTd = document.createElement('td');
      handleTd.draggable = true;
      handleTd.style.textAlign = 'center';
      handleTd.style.cursor = 'grab';
      handleTd.style.color = 'var(--text-muted)';
      handleTd.title = 'Drag to reorder row';
      handleTd.textContent = '⋮⋮';
      handleTd.ondragstart = (e) => {
        draggedRow = rowIdx;
        draggedCol = null;
        e.dataTransfer?.setData('text/plain', String(rowIdx));
      };
      if (this.parsed.rows.length > 1) {
        handleTd.ondblclick = () => commitTable(deleteTableRow(this.parsed, rowIdx));
        handleTd.title = 'Drag to reorder row (double-click to remove row)';
      }
      tr.appendChild(handleTd);

      rowCells.forEach((cellVal, colIdx) => {
        const td = document.createElement('td');
        const input = document.createElement('input');
        input.className = 'osmium-table-cell-input';
        input.value = cellVal;
        input.onmousedown = (e) => e.stopPropagation();
        input.onchange = () =>
          commitTable(updateTableCell(this.parsed, rowIdx, colIdx, input.value));
        td.appendChild(input);
        tr.appendChild(td);
      });

      tbody.appendChild(tr);
    });

    tableEl.appendChild(tbody);
    wrap.appendChild(tableEl);
    return wrap;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

/** A sheet file shown in the note, in place of the link or under it while the link is being edited. */
class SheetWidget extends WidgetType {
  constructor(readonly o: SheetPanelOptions) {
    super();
  }
  eq(other: SheetWidget): boolean {
    return other.o.path === this.o.path && other.o.target === this.o.target && other.o.slot === this.o.slot && Boolean(other.o.onSetDefault) === Boolean(this.o.onSetDefault);
  }
  updateDOM(dom: HTMLElement): boolean {
    const el = dom.firstElementChild;
    return el instanceof HTMLElement && updatePanel(el, this.o);
  }
  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('div');
    box.className = 'sheet-slot sheet-slot-live';
    box.append(takePanel(this.o));
    const size = new ResizeObserver(() => view.requestMeasure());
    size.observe(box);
    return box;
  }
  destroy(dom: HTMLElement): void {
    const el = dom.firstElementChild;
    if (el instanceof HTMLElement) restPanel(el);
  }
  get estimatedHeight(): number {
    return 320;
  }
  ignoreEvent(): boolean {
    return true;
  }
}

/** A list that builds itself, in place of its lines or under them while they are being edited. */
class ListWidget extends WidgetType {
  constructor(readonly text: string, readonly notePath: string, readonly n: number, readonly ctxRef: React.MutableRefObject<EditorContextData>, readonly canEdit: boolean) {
    super();
  }
  eq(o: ListWidget): boolean {
    return o.text === this.text && o.notePath === this.notePath && o.n === this.n && o.canEdit === this.canEdit;
  }
  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('div');
    box.className = 'autolist-slot';
    const p = listPanel({
      text: this.text, notePath: this.notePath, onOpen: (path) => this.ctxRef.current.onNavigateLink(path),
      onEdit: this.canEdit ? () => this.ctxRef.current.onEditList(this.n) : undefined,
    });
    box.append(p.el);
    const size = new ResizeObserver(() => view.requestMeasure());
    size.observe(box);
    listEnds.set(box, () => (p.dispose(), size.disconnect()));
    return box;
  }
  destroy(dom: HTMLElement): void {
    listEnds.get(dom)?.();
  }
  get estimatedHeight(): number {
    return 140;
  }
  ignoreEvent(): boolean {
    return true;
  }
}
const listEnds = new WeakMap<HTMLElement, () => void>();
const listFences = (state: EditorState) => fencesOf(state).filter((f) => f.footFrom >= 0 && isListInfo(f.info));

/** Write a sheet's new default view into its link: the `n`th link to that file in the note. */
function setSheetDefault(view: EditorView, resolve: (t: string) => VaultEntry | null, path: string, n: number, target: string): void {
  const l = sheetLines(view.state.doc.toString()).filter((x) => resolve(x.file)?.path === path)[n];
  if (l) view.dispatch({ changes: { from: l.from, to: l.to, insert: sheetLink(l, target) }, userEvent: 'input' });
}

/** Put a block (a table, a sheet link) on its own lines, with an empty line around it. */
function insertOwnLines(view: EditorView, block: string, at?: number): void {
  const doc = view.state.doc;
  const from = at ?? view.state.selection.main.from;
  const to = at ?? view.state.selection.main.to;
  const before = doc.sliceString(Math.max(0, from - 2), from);
  const after = doc.sliceString(to, Math.min(doc.length, to + 2));
  const lead = from === 0 || before === '\n\n' || before === '\n' ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const tail = after.startsWith('\n\n') ? '\n' : after.startsWith('\n') ? '\n' : '\n\n';
  view.dispatch({
    changes: { from, to, insert: lead + block + tail },
    // Past the block, so that it is shown and typing goes on below it.
    selection: { anchor: from + lead.length + block.length + tail.length },
    scrollIntoView: true,
    userEvent: 'input.paste',
  });
}
function insertSheetLinks(view: EditorView, pos: number, paths: string[]): void {
  if (!paths.length) return;
  insertOwnLines(view, paths.map((p) => `[[${p}]]`).join('\n\n'), pos);
  view.focus();
}

class PageBreakWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const el = document.createElement('div');
    el.className = 'osmium-pagebreak-divider';
    el.innerHTML = '<span>Page Break</span>';
    return el;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

function buildBlockDecorations(
  state: EditorState,
  ctxRef: React.MutableRefObject<EditorContextData>
): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  if (ctxRef.current.mode !== 'live') {
    return builder.finish();
  }

  const text = state.doc.toString();
  const sel = state.selection.main;
  const blocks: Array<{ from: number; to: number; deco: Decoration }> = [];
  const fences = fencesOf(state);

  // 0. Links to sheet files, alone on their line
  const sheetCount = new Map<string, number>();
  for (const l of sheetLines(text)) {
    const entry = ctxRef.current.resolveTarget(l.file);
    if (!entry || !isShownPath(entry.path)) continue;
    const n = sheetCount.get(entry.path) ?? 0;
    sheetCount.set(entry.path, n + 1);
    const line = state.doc.lineAt(l.from);
    const editing = sel.from <= line.to && sel.to >= line.from;
    const widget = new SheetWidget({
      path: entry.path,
      name: entry.name,
      target: l.target,
      slot: `${ctxRef.current.notePath}#${n}`,
      onOpen: (p) => ctxRef.current.onNavigateLink(p),
      onSetDefault: state.readOnly ? undefined : (t) => ctxRef.current.onSheetDefault(entry.path, n, t),
    });
    if (editing) blocks.push({ from: line.to, to: line.to, deco: Decoration.widget({ widget, block: true, side: 1 }) });
    else blocks.push({ from: line.from, to: line.to, deco: Decoration.replace({ widget, block: true }) });
  }

  listFences(state).forEach((f, n) => {
    const from = state.doc.lineAt(f.from).from;
    const to = state.doc.lineAt(f.to).to;
    const widget = new ListWidget(text.slice(f.headTo + 1, f.footFrom), ctxRef.current.notePath, n, ctxRef, !state.readOnly);
    if (sel.from <= to && sel.to >= from) blocks.push({ from: to, to, deco: Decoration.widget({ widget, block: true, side: 1 }) });
    else blocks.push({ from, to, deco: Decoration.replace({ widget, block: true }) });
  });

  // 1. :::columns [2|3] ... ::: blocks
  const colRegex = /^:::columns(?:\s+(\d+))?[ \t]*\r?\n([\s\S]*?)^:::[ \t]*$/gm;
  let m: RegExpExecArray | null;
  while ((m = colRegex.exec(text)) !== null) {
    const from = m.index;
    const to = from + m[0].length;
    if (fenceAt(fences, from) || (sel.from <= to && sel.to >= from)) continue;
    // A sheet inside columns is drawn by the columns.
    for (let i = blocks.length - 1; i >= 0; i--) if (blocks[i].from >= from && blocks[i].to <= to) blocks.splice(i, 1);
    const count = Math.max(1, Math.min(3, m[1] ? Number(m[1]) : 2));
    blocks.push({
      from,
      to,
      deco: Decoration.replace({
        block: true,
        widget: new ColumnsPreviewWidget(count, m[2], from, ctxRef),
      }),
    });
  }

  // 2. GFM Markdown tables (only when cursor is outside the table)
  const doc = state.doc;
  let ln = 1;
  while (ln <= doc.lines) {
    const lineObj = doc.line(ln);
    const code = fences.length ? fenceAt(fences, lineObj.from) : null;
    if (code) {
      ln = doc.lineAt(code.to).number + 1;
      continue;
    }
    if (lineObj.text.trim().includes('|') && ln + 1 <= doc.lines) {
      let endLn = ln;
      while (endLn + 1 <= doc.lines && doc.line(endLn + 1).text.trim().includes('|')) {
        endLn++;
      }
      if (endLn >= ln + 1) {
        const from = lineObj.from;
        const to = doc.line(endLn).to;
        const rawBlock = text.slice(from, to);
        const parsed = parseMarkdownTable(rawBlock);
        const overlapsExisting = blocks.some((b) => from < b.to && to > b.from);
        if (parsed && !overlapsExisting && !(sel.from <= to && sel.to >= from)) {
          blocks.push({
            from,
            to,
            deco: Decoration.replace({
              block: true,
              widget: new TablePreviewWidget(rawBlock, parsed, from, to),
            }),
          });
        }
      }
      ln = endLn + 1;
    } else {
      ln++;
    }
  }

  // 3. Page break directives (---pagebreak---, <!-- pagebreak -->, \pagebreak)
  const pbRegex = /^[ \t]*(?:---pagebreak---|<!--\s*pagebreak\s*-->|\\pagebreak)[ \t]*$/gim;
  let pb: RegExpExecArray | null;
  while ((pb = pbRegex.exec(text)) !== null) {
    const from = pb.index;
    const to = from + pb[0].length;
    if (fenceAt(fences, from) || (sel.from <= to && sel.to >= from)) continue;
    const overlapsExisting = blocks.some((b) => from < b.to && to > b.from);
    if (!overlapsExisting) {
      blocks.push({
        from,
        to,
        deco: Decoration.replace({
          block: true,
          widget: new PageBreakWidget(),
        }),
      });
    }
  }

  blocks.sort((a, b) => a.from - b.from || a.to - b.to);
  for (const b of blocks) {
    builder.add(b.from, b.to, b.deco);
  }
  return builder.finish();
}

function buildLiveDecorations(
  view: EditorView,
  ctxRef: React.MutableRefObject<EditorContextData>
): DecorationSet {
  const ctx = ctxRef.current;
  const builder = new RangeSetBuilder<Decoration>();
  const doc = view.state.doc;
  const selection = view.state.selection.main;
  const isLive = ctx.mode === 'live';
  const fences = fencesOf(view.state);

  const activeLineFrom = doc.lineAt(selection.from).number;
  const activeLineTo = doc.lineAt(selection.to).number;

  let yamlEndLine = 0;
  if (doc.lines >= 2 && doc.line(1).text.trim() === '---') {
    for (let ln = 2; ln <= Math.min(doc.lines, 80); ln++) {
      if (doc.line(ln).text.trim() === '---') {
        yamlEndLine = ln;
        break;
      }
    }
  }

  type PendingDeco = { from: number; to: number; deco: Decoration };
  const decos: PendingDeco[] = [];

  for (const { from, to } of view.visibleRanges) {
    let pos = from;
    while (pos <= to) {
      const line = doc.lineAt(pos);
      const lineText = line.text;
      const lineActive = line.number >= activeLineFrom && line.number <= activeLineTo;
      const fence = fences.length && line.number > yamlEndLine ? fenceAt(fences, line.from) : null;
      if (fence) {
        decos.push(...codeLineDecorations(view.state, line, fence, isLive, ctx.onPickLanguage));
        if (line.to >= doc.length) break;
        pos = line.to + 1;
        continue;
      }

      if (line.number > yamlEndLine) {
        const hMatch = /^(#{1,6})(\s+)(.+)$/.exec(lineText);
        if (hMatch) {
          const level = hMatch[1].length;
          const cls = `cm-live-h${level}`;
          if (isLive && !lineActive) {
            decos.push({
              from: line.from,
              to: line.from + hMatch[1].length + hMatch[2].length,
              deco: Decoration.replace({}),
            });
          }
          decos.push({
            from: line.from + hMatch[1].length + hMatch[2].length,
            to: line.to,
            deco: Decoration.mark({ class: cls }),
          });
        }

        const qMatch = /^(>\s?)/.exec(lineText);
        if (qMatch && isLive) {
          decos.push({
            from: line.from,
            to: line.to,
            deco: Decoration.mark({ class: 'cm-live-quote' }),
          });
        }

        // Font for a piece of text: <span data-font="cinzel">...</span>
        for (const fsp of findFontSpans(lineText)) {
          const font = resolveFont(fsp.font);
          if (!font) continue;
          const absOpen = line.from + fsp.openFrom;
          const absInner = line.from + fsp.innerFrom;
          const absInnerEnd = line.from + fsp.innerTo;
          const absClose = line.from + fsp.closeTo;
          const style = `font-family: ${font.stack}`;
          if (isLive && !lineActive) {
            decos.push({ from: absOpen, to: absInner, deco: Decoration.replace({}) });
            if (absInnerEnd > absInner) {
              decos.push({ from: absInner, to: absInnerEnd, deco: Decoration.mark({ attributes: { style } }) });
            }
            decos.push({ from: absInnerEnd, to: absClose, deco: Decoration.replace({}) });
          } else if (absInnerEnd > absInner) {
            decos.push({ from: absInner, to: absInnerEnd, deco: Decoration.mark({ attributes: { style } }) });
          }
        }

        // Colored text <span style="color: #HEX">...</span>
        const colorSpanRegex = /<span\s+style=["']color:\s*([^;"']+)["']\s*>([^<\n]+)<\/span>/gi;
        let csm: RegExpExecArray | null;
        while ((csm = colorSpanRegex.exec(lineText)) !== null) {
          const absStart = line.from + csm.index;
          const openTagLen = csm[0].indexOf('>') + 1;
          const innerLen = csm[2].length;
          const absEnd = absStart + csm[0].length;
          const colorVal = csm[1].trim();
          if (isLive && !lineActive) {
            decos.push({ from: absStart, to: absStart + openTagLen, deco: Decoration.replace({}) });
            decos.push({
              from: absStart + openTagLen,
              to: absStart + openTagLen + innerLen,
              deco: Decoration.mark({ attributes: { style: `color: ${colorVal}` } }),
            });
            decos.push({
              from: absStart + openTagLen + innerLen,
              to: absEnd,
              deco: Decoration.replace({}),
            });
          } else {
            decos.push({
              from: absStart + openTagLen,
              to: absStart + openTagLen + innerLen,
              deco: Decoration.mark({ attributes: { style: `color: ${colorVal}` } }),
            });
          }
        }

        // Underline <u>text</u>
        const underlineRegex = /<u>([^<\n]+)<\/u>/gi;
        let um: RegExpExecArray | null;
        while ((um = underlineRegex.exec(lineText)) !== null) {
          const absStart = line.from + um.index;
          const absEnd = absStart + um[0].length;
          if (isLive && !lineActive) {
            decos.push({ from: absStart, to: absStart + 3, deco: Decoration.replace({}) });
            decos.push({
              from: absStart + 3,
              to: absEnd - 4,
              deco: Decoration.mark({ class: 'cm-live-underline' }),
            });
            decos.push({ from: absEnd - 4, to: absEnd, deco: Decoration.replace({}) });
          } else {
            decos.push({
              from: absStart + 3,
              to: absEnd - 4,
              deco: Decoration.mark({ class: 'cm-live-underline' }),
            });
          }
        }

        // Bold **text**
        const boldRegex = /\*\*([^*]+)\*\*/g;
        let bm: RegExpExecArray | null;
        while ((bm = boldRegex.exec(lineText)) !== null) {
          const absStart = line.from + bm.index;
          const absEnd = absStart + bm[0].length;
          if (isLive && !lineActive) {
            decos.push({ from: absStart, to: absStart + 2, deco: Decoration.replace({}) });
            decos.push({
              from: absStart + 2,
              to: absEnd - 2,
              deco: Decoration.mark({ class: 'cm-live-bold' }),
            });
            decos.push({ from: absEnd - 2, to: absEnd, deco: Decoration.replace({}) });
          } else {
            decos.push({
              from: absStart + 2,
              to: absEnd - 2,
              deco: Decoration.mark({ class: 'cm-live-bold' }),
            });
          }
        }

        // Inline code `text`
        const codeRegex = /`([^`\n]+)`/g;
        let cm: RegExpExecArray | null;
        while ((cm = codeRegex.exec(lineText)) !== null) {
          const absStart = line.from + cm.index;
          const absEnd = absStart + cm[0].length;
          if (isLive && !lineActive) {
            decos.push({ from: absStart, to: absStart + 1, deco: Decoration.replace({}) });
            decos.push({
              from: absStart + 1,
              to: absEnd - 1,
              deco: Decoration.mark({ class: 'cm-live-code' }),
            });
            decos.push({ from: absEnd - 1, to: absEnd, deco: Decoration.replace({}) });
          } else {
            decos.push({
              from: absStart,
              to: absEnd,
              deco: Decoration.mark({ class: 'cm-live-code' }),
            });
          }
        }

        /** `[[not a link]]`, `#not-a-tag` */
        const quoted = lineText.includes('`') ? [...lineText.matchAll(/`[^`\n]+`/g)].map((q) => [q.index, q.index + q[0].length]) : [];
        const inQuotes = (at: number) => quoted.some(([a, b]) => at >= a && at < b);

        // [[wikilinks]] and ![[embeds]]
        const wikiRegex = /(!)?\[\[([^\[\]\r\n]+?)\]\]/g;
        let wm: RegExpExecArray | null;
        while ((wm = wikiRegex.exec(lineText)) !== null) {
          if (inQuotes(wm.index)) continue;
          const isEmbed = Boolean(wm[1]);
          const absStart = line.from + wm.index;
          const absEnd = absStart + wm[0].length;
          const parsed = parseWikiLinkContent(wm[2]);
          const resolved = ctx.resolveTarget(parsed.target);
          const linkClass = resolved ? 'cm-wikilink' : 'cm-wikilink-unresolved';
          // The sheet itself is shown here (buildBlockDecorations).
          if (isLive && !lineActive && resolved && isShownPath(resolved.path) && lineText.trim() === wm[0]) continue;

          const cursorInside = selection.from <= absEnd && selection.to >= absStart;
          const isImage =
            isEmbed &&
            resolved?.kind === 'attachment' &&
            classifyAttachment(resolved.extension) === 'image';
          if (isImage && isLive && !cursorInside) {
            decos.push({
              from: absStart,
              to: absEnd,
              deco: Decoration.replace({
                widget: new ImageEmbedWidget(
                  resolved!.path,
                  resolved!.name,
                  parseImageOptions(parsed.alias),
                  wm[0],
                  ctxRef
                ),
              }),
            });
          } else if (isEmbed && isLive && !lineActive && lineText.trim() === wm[0]) {
            const noteObj =
              resolved && resolved.kind === 'markdown' ? ctx.notes[resolved.path] ?? null : null;
            decos.push({
              from: absStart,
              to: absEnd,
              deco: Decoration.replace({
                widget: new EmbedPreviewWidget(parsed.target, resolved, noteObj, (t) =>
                  ctx.onNavigateLink(t)
                ),
              }),
            });
          } else if (isLive && !lineActive && !isEmbed) {
            const openLen = 2;
            const pipeOffset = wm[2].indexOf('|');
            if (pipeOffset !== -1) {
              decos.push({
                from: absStart,
                to: absStart + openLen + pipeOffset + 1,
                deco: Decoration.replace({}),
              });
              decos.push({
                from: absStart + openLen + pipeOffset + 1,
                to: absEnd - 2,
                deco: Decoration.mark({
                  class: linkClass,
                  attributes: {
                    'data-osmium-target': parsed.target,
                    'data-osmium-heading': parsed.heading ?? '',
                  },
                }),
              });
              decos.push({ from: absEnd - 2, to: absEnd, deco: Decoration.replace({}) });
            } else {
              decos.push({
                from: absStart,
                to: absStart + openLen,
                deco: Decoration.replace({}),
              });
              decos.push({
                from: absStart + openLen,
                to: absEnd - 2,
                deco: Decoration.mark({
                  class: linkClass,
                  attributes: {
                    'data-osmium-target': parsed.target,
                    'data-osmium-heading': parsed.heading ?? '',
                  },
                }),
              });
              decos.push({ from: absEnd - 2, to: absEnd, deco: Decoration.replace({}) });
            }
          } else {
            decos.push({
              from: absStart,
              to: absEnd,
              deco: Decoration.mark({
                class: linkClass,
                attributes: {
                  'data-osmium-target': parsed.target,
                  'data-osmium-heading': parsed.heading ?? '',
                },
              }),
            });
          }
        }

        // Inline #tags (same pattern as the index); click to list notes with the tag.
        const tagRegex = inlineTagRegex();
        let tm: RegExpExecArray | null;
        while ((tm = tagRegex.exec(lineText)) !== null) {
          const tag = tm[2].replace(/\/+$/, '');
          if (isTagLikeColor(tag) || inQuotes(tm.index + tm[1].length)) continue;
          const absStart = line.from + tm.index + tm[1].length;
          const absEnd = absStart + 1 + tag.length;
          const life = lifespanTagTitle(tag);
          decos.push({
            from: absStart,
            to: absEnd,
            deco: Decoration.mark({
              class: life ? 'cm-tag-pill cm-tag-life' : 'cm-tag-pill',
              attributes: { 'data-osmium-tag': tag, title: life ?? `#${tag}: click to see notes with this tag` },
            }),
          });
        }
      }

      if (line.to >= doc.length) break;
      pos = line.to + 1;
    }
  }

  decos.sort((a, b) => a.from - b.from || a.to - b.to);
  let lastEnd = -1;
  for (const item of decos) {
    if (item.from < 0 || item.to < item.from) continue;
    const isReplace = item.deco.spec && 'widget' in item.deco.spec;
    if (item.from < lastEnd && (isReplace || item.deco.startSide === item.deco.endSide)) {
      continue;
    }
    try {
      builder.add(item.from, item.to, item.deco);
      if (item.to > lastEnd) lastEnd = item.to;
    } catch {
      // Ignore rare overlapping edge case cleanly
    }
  }

  return builder.finish();
}

function createEditorThemeExtension(themeMode: ThemeMode, editorZoom: number) {
  return EditorView.theme(
    {
      '&': {
        fontSize: `calc(var(--ts-body-size, 16px) * ${editorZoom})`,
      },
      '.cm-content': {
        caretColor: 'var(--cursor-color)',
      },
      '.cm-cursor, .cm-dropCursor': {
        borderLeftColor: 'var(--cursor-color)',
        borderLeftWidth: '2px',
      },
    },
    { dark: themeMode === 'dark' }
  );
}

export const MarkdownEditor: React.FC<MarkdownEditorProps> = ({
  notePath,
  content,
  mode,
  themeMode,
  editorZoom,
  entries,
  notes,
  allTags,
  scrollToLine,
  editorHandleRef,
  syncActive = false,
  localProfile = null,
  isMasterOfVault = false,
  activeLocks = [],
  onLockSelection,
  onUnlockSelection,
  onLockedEditBlocked,
  onSyncError,
  onZoomDelta,
  onChange,
  onNavigateLink,
  onAddImages,
  onAddSheet,
  readOnly = false,
  chronologyIndex = null,
  asOf = null,
  onRequestMilestone,
  chapter = null,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const milestoneCtxRef = useRef<MilestoneContext>({ index: null, asOf: null, mode: 'live', readOnly: false });
  milestoneCtxRef.current = { index: chronologyIndex, asOf, mode, readOnly, onRequestMilestone };
  const viewRef = useRef<EditorView | null>(null);
  const latestOnChange = useRef(onChange);
  latestOnChange.current = onChange;
  const latestZoomDelta = useRef(onZoomDelta);
  const addImagesRef = useRef(onAddImages);
  addImagesRef.current = onAddImages;
  const addSheetRef = useRef(onAddSheet);
  addSheetRef.current = onAddSheet;
  const addSheetsRef = useRef<((view: EditorView, pos: number, sources: Array<SheetBook | File>) => void) | null>(null);
  const [languageMenu, setLanguageMenu] = useState<{ x: number; y: number; from: number | null } | null>(null);
  /** The form for a list: a new one, or the `n`th of the note. */
  const [listForm, setListForm] = useState<{ n: number | null; text?: string } | null>(null);
  const [tablePaste, setTablePaste] = useState<{ x: number; y: number; table: ClipboardTable; plain: string } | null>(null);
  latestZoomDelta.current = onZoomDelta;

  const syncActiveRef = useRef(syncActive);
  syncActiveRef.current = syncActive;
  const localProfileRef = useRef(localProfile);
  localProfileRef.current = localProfile;
  const isMasterRef = useRef(isMasterOfVault);
  isMasterRef.current = isMasterOfVault;
  const activeLocksRef = useRef<TextSelectionLock[]>(activeLocks);
  activeLocksRef.current = activeLocks;
  const cursorPlaced = useRef(false);
  const yDocRef = useRef<Y.Doc | null>(null);
  const lastBlockedToastRef = useRef<number>(0);
  const onLockedEditBlockedRef = useRef(onLockedEditBlocked);
  onLockedEditBlockedRef.current = onLockedEditBlocked;
  const onSyncErrorRef = useRef(onSyncError);
  onSyncErrorRef.current = onSyncError;

  const [selectionMenu, setSelectionMenu] = useState<SelectionMenuState | null>(null);
  const [imageMenu, setImageMenu] = useState<ImageMenuState | null>(null);
  const [fontListOpen, setFontListOpen] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncRetryNonce, setSyncRetryNonce] = useState(0);

  /** Texts reported by `onChange` that haven't come back as `content` yet. */
  const sentRef = useRef<string[]>([]);
  const chapterRef = useRef<ChapterPage | null>(chapter);
  chapterRef.current = chapter;
  const lineNumbersCompartment = useMemo(() => new Compartment(), []);
  const themeCompartment = useMemo(() => new Compartment(), []);
  const historyCompartment = useMemo(() => new Compartment(), []);
  const collabCompartment = useMemo(() => new Compartment(), []);
  const readOnlyCompartment = useMemo(() => new Compartment(), []);
  const readOnlyExt = (on: boolean) => (on ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : []);

  const resolveTarget = useMemo(() => {
    const byPath = new Map<string, VaultEntry>();
    const byTitle = new Map<string, VaultEntry>();
    const byName = new Map<string, VaultEntry>();

    for (const e of entries) {
      if (e.kind === 'folder') continue;
      byPath.set(e.path.toLowerCase(), e);
      byName.set(e.name.toLowerCase(), e);
      if (e.kind === 'markdown') {
        byTitle.set(stripMdExtension(e.name).toLowerCase(), e);
      }
    }

    return (rawTarget: string): VaultEntry | null => {
      const clean = rawTarget.trim().toLowerCase();
      if (!clean) return null;
      return (
        byPath.get(clean) ??
        byPath.get(`${clean}.md`) ??
        byTitle.get(stripMdExtension(getPosixBasename(clean))) ??
        byName.get(getPosixBasename(clean)) ??
        null
      );
    };
  }, [entries]);

  const ctxRef = useRef<EditorContextData>({
    entries,
    notes,
    allTags,
    mode,
    notePath,
    resolveTarget,
    onNavigateLink,
    onSheetDefault: () => undefined,
    onPickLanguage: () => undefined,
    onEditList: () => undefined,
    onImageMenu: () => undefined,
  });

  ctxRef.current = {
    entries,
    notes,
    allTags,
    mode,
    notePath,
    resolveTarget,
    onNavigateLink,
    onPickLanguage: (at, from) => setLanguageMenu({ ...at, from }),
    onEditList: (n) => {
      const view = viewRef.current;
      const f = view && listFences(view.state)[n];
      if (f) setListForm({ n, text: view.state.sliceDoc(f.headTo + 1, f.footFrom) });
    },
    onSheetDefault: (path, n, target) => viewRef.current && setSheetDefault(viewRef.current, resolveTarget, path, n, target),
    onImageMenu: (info) => {
      setSelectionMenu(null);
      setImageMenu(info);
    },
  };

  /** Put a new list at the cursor, or write the `n`th one anew. */
  const changeList = (n: number | null, text: string) => {
    const view = viewRef.current;
    setListForm(null);
    if (!view) return;
    const f = n === null ? null : listFences(view.state)[n];
    if (n === null) insertOwnLines(view, text);
    else if (f) view.dispatch({ changes: { from: f.from, to: f.to, insert: text }, userEvent: 'input' });
    view.focus();
  };

  useEffect(() => {
    const closeMenu = () => {
      setSelectionMenu(null);
      setImageMenu(null);
      setFontListOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeMenu();
    window.addEventListener('click', closeMenu);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', closeMenu);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    if (!hostRef.current) return;

    const wikiCompletionSource = (context: CompletionContext) => {
      const code = codeCompletions(context);
      if (code !== 'pass') return code;
      const line = context.state.doc.lineAt(context.pos);
      const before = line.text.slice(0, context.pos - line.from);

      const headingMatch = /\[\[([^\]|#]+)#([^\]|]*)$/.exec(before);
      if (headingMatch) {
        const targetName = headingMatch[1].trim();
        const entry = ctxRef.current.resolveTarget(targetName);
        if (entry && entry.kind === 'markdown') {
          const note = ctxRef.current.notes[entry.path];
          if (note) {
            const options: Completion[] = note.headings.map((h) => ({
              label: h.text,
              detail: `H${h.level}`,
              type: 'keyword',
            }));
            return {
              from: context.pos - headingMatch[2].length,
              options,
            };
          }
        }
      }

      const wikiMatch = /\[\[([^\]|#]*)$/.exec(before);
      if (wikiMatch) {
        const query = wikiMatch[1];
        const options: Completion[] = ctxRef.current.entries
          .filter((e) => e.kind !== 'folder')
          .map((e) => {
            const label = e.kind === 'markdown' ? e.basename : e.name;
            const note = e.kind === 'markdown' ? ctxRef.current.notes[e.path] : undefined;
            const aliasHint = note?.aliases.length ? ` (${note.aliases.join(', ')})` : '';
            return {
              label,
              detail: `${e.path}${aliasHint}`,
              type: e.kind === 'markdown' ? 'text' : 'file',
              apply: (view, _completion, from, to) => {
                const after = view.state.doc.sliceString(to, to + 2);
                const insertText = after === ']]' ? label : `${label}]]`;
                view.dispatch({
                  changes: { from, to, insert: insertText },
                  selection: EditorSelection.cursor(from + insertText.length),
                });
              },
            };
          });

        return {
          from: context.pos - query.length,
          options,
        };
      }

      // Inside the properties block at the top of the note: `tags:` suggestions.
      const doc = context.state.doc;
      if (doc.line(1).text.trim() === '---' && line.number > 1) {
        let end = 0;
        for (let n = 2; n <= Math.min(doc.lines, 400); n++) {
          if (doc.line(n).text.trim() === '---') {
            end = n;
            break;
          }
        }
        if (end && line.number < end) {
          const above: string[] = [];
          for (let n = Math.max(2, line.number - 60); n < line.number; n++) above.push(doc.line(n).text);
          const r = propertyTagCompletions(before, above, ctxRef.current.allTags);
          if (!r) return null;
          return {
            from: context.pos - r.replace,
            options: r.options.map((o) => ({ label: o.label, detail: o.detail, boost: o.boost, type: 'type' })),
            validFor: /^[\p{L}\p{N}_\-/]*$/u,
          };
        }
      }

      const tagResult = tagCompletions(
        before,
        ctxRef.current.allTags,
        (milestoneCtxRef.current.index?.eras ?? []).map((e) => e.name),
        context.explicit
      );
      if (tagResult) {
        const options: Completion[] = tagResult.options.map((o) => ({
          label: o.label,
          detail: o.detail,
          boost: o.boost,
          type: 'type',
          // Choosing "start/" keeps the list open for the era.
          ...(o.label.endsWith('/')
            ? {
                apply: (view: EditorView, _c: Completion, from: number, to: number) => {
                  view.dispatch({ changes: { from, to, insert: o.label }, selection: { anchor: from + o.label.length } });
                  window.setTimeout(() => startCompletion(view), 0);
                },
              }
            : {}),
        }));
        return {
          from: context.pos - tagResult.replace,
          options,
          // Ask again once "start/" or "end/" is typed, so the eras are listed.
          validFor: tagResult.lifespan
            ? /^(start|end)\/[\p{L}\p{N}_\-]*$/iu
            : (text: string) => !/^(start|end)\//i.test(text) && /^[\p{L}\p{N}_\-/]*$/u.test(text),
        };
      }

      return null;
    };

    const blockField = StateField.define<DecorationSet>({
      create(state) {
        return buildBlockDecorations(state, ctxRef);
      },
      update(value, tr) {
        if (
          tr.docChanged ||
          tr.selection ||
          tr.effects.some((e) => e.is(refreshDecorationsEffect))
        ) {
          return buildBlockDecorations(tr.state, ctxRef);
        }
        return value;
      },
      provide: (f) => EditorView.decorations.from(f),
    });

    const livePlugin = ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        constructor(view: EditorView) {
          this.decorations = buildLiveDecorations(view, ctxRef);
        }
        update(update: ViewUpdate) {
          if (
            update.docChanged ||
            update.selectionSet ||
            update.viewportChanged ||
            update.transactions.some((tr) => tr.effects.length > 0)
          ) {
            this.decorations = buildLiveDecorations(update.view, ctxRef);
          }
        }
      },
      {
        decorations: (v) => v.decorations,
      }
    );

    /** Insert image embeds at `pos`, each on its own line. */
    const insertImageEmbeds = (view: EditorView, pos: number, paths: string[]) => {
      if (paths.length === 0) return;
      const line = view.state.doc.lineAt(pos);
      const before = pos > line.from ? '\n' : '';
      const after = pos < line.to ? '\n' : '';
      const text = before + paths.map((p) => `![[${p}]]`).join('\n') + after;
      view.dispatch({
        changes: { from: pos, to: pos, insert: text },
        selection: { anchor: pos + text.length },
        userEvent: 'input.paste',
      });
      view.focus();
    };
    /** Links to sheets, each on a line of its own so the sheet is shown. */
    const addSheetsAt = (view: EditorView, pos: number, sources: Array<SheetBook | File>) => {
      const fromEnd = view.state.doc.length - pos;
      void (async () => {
        const paths: string[] = [];
        for (const s of sources) {
          const p = await addSheetRef.current?.(s);
          if (p) paths.push(p);
        }
        // Only the editor that is still open may be changed.
        if (viewRef.current === view) insertSheetLinks(view, Math.max(0, Math.min(view.state.doc.length, view.state.doc.length - fromEnd)), paths);
      })();
    };
    addSheetsRef.current = addSheetsAt;
    const sheetFiles = (list: FileList | null | undefined) => Array.from(list ?? []).filter((f) => isSheetPath(f.name));
    const imageFiles = (list: FileList | null | undefined) =>
      Array.from(list ?? []).filter((f) => f.type.startsWith('image/'));
    const addImagesAt = (view: EditorView, pos: number, files: File[]) => {
      const handler = addImagesRef.current;
      if (!handler || files.length === 0) return false;
      // Remember the position relative to the document end, in case the user keeps typing above.
      const fromEnd = view.state.doc.length - pos;
      void handler(files).then((paths) => {
        const cur = view.state.doc.length - fromEnd;
        insertImageEmbeds(view, Math.max(0, Math.min(view.state.doc.length, cur)), paths);
      });
      return true;
    };

    const domHandlers = EditorView.domEventHandlers({
      paste: (event, view) => {
        // Into code goes only text.
        if (view.state.readOnly || inCode(view.state, view.state.selection.main.head)) return false;
        const sheets = sheetFiles(event.clipboardData?.files);
        if (sheets.length && addSheetRef.current) {
          event.preventDefault();
          addSheetsAt(view, view.state.selection.main.head, sheets);
          return true;
        }
        // Cells from Google Sheets or Excel. Excel also puts a picture of them on the clipboard, so this comes first.
        const table = readClipboardTable(event.clipboardData?.getData('text/html') ?? '');
        if (table && addSheetRef.current) {
          event.preventDefault();
          const at = view.coordsAtPos(view.state.selection.main.head);
          setTablePaste({ x: at?.left ?? 200, y: (at?.bottom ?? 200) + 6, table, plain: event.clipboardData?.getData('text/plain') ?? '' });
          return true;
        }
        const files = imageFiles(event.clipboardData?.files);
        if (files.length === 0) return false;
        event.preventDefault();
        return addImagesAt(view, view.state.selection.main.head, files);
      },
      drop: (event, view) => {
        const dt = event.dataTransfer;
        if (!dt) return false;
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.selection.main.head;
        // An image dragged from the file explorer: embed the existing file.
        const vaultPath = dt.getData('text/osmium-path');
        if (vaultPath && /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(vaultPath)) {
          event.preventDefault();
          insertImageEmbeds(view, pos, [vaultPath]);
          return true;
        }
        if (vaultPath && isShownPath(vaultPath) && !view.state.readOnly) {
          event.preventDefault();
          insertSheetLinks(view, pos, [vaultPath]);
          return true;
        }
        const sheets = view.state.readOnly ? [] : sheetFiles(dt.files);
        if (sheets.length && addSheetRef.current) {
          event.preventDefault();
          event.stopPropagation();
          addSheetsAt(view, pos, sheets);
          return true;
        }
        const files = imageFiles(dt.files);
        if (files.length === 0) return false;
        event.preventDefault();
        return addImagesAt(view, pos, files);
      },
      mousedown: (event, view) => {
        setSelectionMenu(null);
        const tagEl = (event.target as HTMLElement | null)?.closest('[data-osmium-tag]');
        if (tagEl && event.button === 0 && (ctxRef.current.mode !== 'source' || event.ctrlKey || event.metaKey)) {
          const tag = tagEl.getAttribute('data-osmium-tag');
          if (tag) {
            event.preventDefault();
            emitTagClick(tag, event.clientX, event.clientY);
            return true;
          }
        }
        const targetEl = (event.target as HTMLElement | null)?.closest('[data-osmium-target]');
        if (!targetEl) return false;
        if (ctxRef.current.mode === 'source' && !event.ctrlKey && !event.metaKey) {
          return false;
        }
        const targetName = targetEl.getAttribute('data-osmium-target');
        const heading = targetEl.getAttribute('data-osmium-heading') || undefined;
        if (targetName) {
          event.preventDefault();
          ctxRef.current.onNavigateLink(targetName, heading);
          view.focus();
          return true;
        }
        return false;
      },
      contextmenu: (event, view) => {
        const sel = view.state.selection.main;
        if (sel.from === sel.to) {
          setSelectionMenu(null);
          return false;
        }
        const selectedText = view.state.doc.sliceString(sel.from, sel.to);
        if (!selectedText) return false;
        event.preventDefault();
        setSelectionMenu({
          x: event.clientX,
          y: event.clientY,
          from: sel.from,
          to: sel.to,
          selectedText,
        });
        return true;
      },
      wheel: (event) => {
        if ((event.ctrlKey || event.metaKey) && latestZoomDelta.current) {
          event.preventDefault();
          latestZoomDelta.current(event.deltaY < 0 ? 0.1 : -0.1);
          return true;
        }
        return false;
      },
    });

    cursorPlaced.current = false;
    sentRef.current = [];
    const state = EditorState.create({
      doc: content,
      selection: { anchor: mode === 'live' ? hiddenUntil(content.replace(/\r\n?/g, '\n')) : 0 },
      extensions: [
        hiddenProperties(
          () => ctxRef.current.mode === 'live',
          (tr) => tr.effects.some((e) => e.is(refreshDecorationsEffect))
        ),
        listEditing(
          () => ctxRef.current.mode === 'live',
          (u) => u.transactions.some((tr) => tr.effects.some((e) => e.is(refreshDecorationsEffect)))
        ),
        historyCompartment.of([history(), keymap.of(historyKeymap)]),
        collabCompartment.of([]),
        readOnlyCompartment.of(readOnlyExt(readOnly)),
        dictationPreview,
        milestoneCards(milestoneCtxRef),
        lineNumbersCompartment.of(mode === 'source' ? lineNumbers() : []),
        themeCompartment.of(createEditorThemeExtension(themeMode, editorZoom)),
        EditorState.transactionFilter.of((tr) => {
          if (!tr.docChanged) return tr;
          if (tr.annotation(ySyncAnnotation) || isMasterRef.current) return tr;
          const locks = activeLocksRef.current;
          if (!locks || locks.length === 0) return tr;
          const myId = localProfileRef.current?.id;
          const liveDoc = yDocRef.current;

          const resolvedForeign = locks
            .filter((l) => l.ownerProfileId !== myId)
            .map((l) => {
              if (liveDoc) {
                try {
                  const s = Y.createAbsolutePositionFromRelativePosition(
                    Y.decodeRelativePosition(base64ToUint8(l.startRelBase64)),
                    liveDoc
                  );
                  const e = Y.createAbsolutePositionFromRelativePosition(
                    Y.decodeRelativePosition(base64ToUint8(l.endRelBase64)),
                    liveDoc
                  );
                  if (s && e) {
                    return { lock: l, from: Math.min(s.index, e.index), to: Math.max(s.index, e.index) };
                  }
                } catch {
                  // fall back to server-resolved offsets
                }
              }
              return { lock: l, from: l.resolvedFrom, to: l.resolvedTo };
            });

          if (resolvedForeign.length === 0) return tr;

          let blockedBy: TextSelectionLock | null = null;
          tr.changes.iterChanges((fromA, toA) => {
            if (blockedBy) return;
            for (const item of resolvedForeign) {
              if (checkRangesOverlap(fromA, toA, item.from, item.to)) {
                blockedBy = item.lock;
                break;
              }
            }
          });
          if (blockedBy) {
            const now = Date.now();
            if (now - lastBlockedToastRef.current > 1200) {
              lastBlockedToastRef.current = now;
              onLockedEditBlockedRef.current?.(blockedBy);
            }
            return [];
          }
          return tr;
        }),
        ViewPlugin.fromClass(
          class {
            decorations: DecorationSet;
            constructor(view: EditorView) {
              this.decorations = this.build(view);
            }
            update(update: ViewUpdate) {
              if (
                update.docChanged ||
                update.viewportChanged ||
                update.transactions.some((t) => t.effects.some((e) => e.is(refreshDecorationsEffect)))
              ) {
                this.decorations = this.build(update.view);
              }
            }
            build(view: EditorView): DecorationSet {
              const locks = activeLocksRef.current;
              if (!locks || locks.length === 0) return Decoration.none;
              const liveDoc = yDocRef.current;
              const docLen = view.state.doc.length;
              const ranges: Array<{ from: number; to: number; deco: Decoration }> = [];
              for (const l of locks) {
                let from = l.resolvedFrom;
                let to = l.resolvedTo;
                if (liveDoc) {
                  try {
                    const s = Y.createAbsolutePositionFromRelativePosition(
                      Y.decodeRelativePosition(base64ToUint8(l.startRelBase64)),
                      liveDoc
                    );
                    const e = Y.createAbsolutePositionFromRelativePosition(
                      Y.decodeRelativePosition(base64ToUint8(l.endRelBase64)),
                      liveDoc
                    );
                    if (s && e) {
                      from = Math.min(s.index, e.index);
                      to = Math.max(s.index, e.index);
                    }
                  } catch {
                    // keep server offsets
                  }
                }
                const clampedFrom = Math.max(0, Math.min(docLen, from));
                const clampedTo = Math.max(clampedFrom, Math.min(docLen, to));
                if (clampedFrom < clampedTo) {
                  ranges.push({
                    from: clampedFrom,
                    to: clampedTo,
                    deco: Decoration.mark({
                      class: 'cm-sync-locked-range',
                      attributes: {
                        style: `--lock-color: ${l.ownerColor}`,
                        title: `Locked by ${l.ownerName}`,
                      },
                    }),
                  });
                }
              }
              ranges.sort((a, b) => a.from - b.from || a.to - b.to);
              const builder = new RangeSetBuilder<Decoration>();
              for (const r of ranges) {
                builder.add(r.from, r.to, r.deco);
              }
              return builder.finish();
            }
          },
          { decorations: (v) => v.decorations }
        ),
        EditorView.lineWrapping,
        markdown({
          base: markdownLanguage,
          codeLanguages: findLanguage,
        }),
        yaml(),
        syntaxHighlighting(osmiumHighlightStyle),
        syntaxHighlighting(codeHighlighter),
        codeBlocks,
        Prec.high(keymap.of([closeFenceKey, codeNewline, codeTab])),
        codeBrace,
        autocompletion({
          override: [wikiCompletionSource],
          activateOnTyping: true,
        }),
        blockField,
        livePlugin,
        chapterMode(chapterRef, () => ctxRef.current.mode === 'live'),
        noteNames(notePath, chapterRef, () => ctxRef.current.mode === 'live'),
        domHandlers,
        keymap.of([
          ...markdownKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.transactions.some((tr) => tr.isUserEvent('select') || tr.isUserEvent('input') || tr.isUserEvent('delete'))) cursorPlaced.current = true;
          if (update.docChanged) {
            const text = update.state.doc.toString();
            sentRef.current.push(text);
            if (sentRef.current.length > 40) sentRef.current.shift();
            latestOnChange.current(text);
          }
        }),
      ],
    });

    const view = new EditorView({
      state,
      parent: hostRef.current,
    });

    viewRef.current = view;
    const unregisterFromMcp = registerEditorView(notePath, view);

    if (editorHandleRef) {
      let dictated = { end: -1, length: -1 };
      const listButton = (kind: ListKind) => {
        toggleListKind(view, kind);
        view.focus();
      };

      const wrapSelection = (before: string, after: string) => {
        const sel = view.state.selection.main;
        const selected = view.state.doc.sliceString(sel.from, sel.to);
        if (selected.startsWith(before) && selected.endsWith(after) && selected.length >= before.length + after.length) {
          const inner = selected.slice(before.length, selected.length - after.length);
          view.dispatch({
            changes: { from: sel.from, to: sel.to, insert: inner },
            selection: EditorSelection.range(sel.from, sel.from + inner.length),
          });
        } else {
          const replacement = `${before}${selected || 'text'}${after}`;
          view.dispatch({
            changes: { from: sel.from, to: sel.to, insert: replacement },
            selection: EditorSelection.range(
              sel.from + before.length,
              sel.from + replacement.length - after.length
            ),
          });
        }
        view.focus();
      };

      editorHandleRef.current = {
        toggleBulletList: () => listButton('bullet'),
        toggleTaskList: () => listButton('task'),
        toggleNumberedList: () => listButton('ordered'),
        setHeading: (level) => {
          const { doc, selection } = view.state;
          const changes: Array<{ from: number; to: number; insert: string }> = [];
          for (let n = doc.lineAt(selection.main.from).number; n <= doc.lineAt(selection.main.to).number; n++) {
            const line = doc.line(n);
            const old = /^#{1,6}\s+/.exec(line.text)?.[0] ?? '';
            changes.push({ from: line.from, to: line.from + old.length, insert: level > 0 ? `${'#'.repeat(level)} ` : '' });
          }
          view.dispatch({ changes, userEvent: 'input.style' });
          view.focus();
        },
        setDictationPreview: (text) => {
          // Bring the cursor into view when a phrase begins; after that, the user may scroll freely.
          const begins = Boolean(text) && !view.dom.querySelector('.cm-dictation-preview');
          view.dispatch({ effects: [setPreview.of(text), ...(begins ? [EditorView.scrollIntoView(view.state.selection.main.head)] : [])] });
        },
        insertColumns: (count: 2 | 3) => {
          const pos = view.state.selection.main.head;
          const line = view.state.doc.lineAt(pos);
          const prefix = line.text.trim() ? '\n\n' : '';
          const body =
            count === 2
              ? `:::columns 2\n### Column 1\n- Point one\n|||\n### Column 2\n- Point two\n:::\n`
              : `:::columns 3\n### Column 1\n- Item A\n|||\n### Column 2\n- Item B\n|||\n### Column 3\n- Item C\n:::\n`;
          const insertPos = line.text.trim() ? line.to : line.from;
          view.dispatch({
            changes: { from: insertPos, to: insertPos, insert: `${prefix}${body}` },
            selection: EditorSelection.cursor(insertPos + prefix.length + 14),
          });
          view.focus();
        },
        insertTable: (rows: number, cols: number) => {
          const pos = view.state.selection.main.head;
          const line = view.state.doc.lineAt(pos);
          const prefix = line.text.trim() ? '\n\n' : '';
          const tableMd = createMarkdownTable(rows, cols);
          const insertPos = line.text.trim() ? line.to : line.from;
          view.dispatch({
            changes: { from: insertPos, to: insertPos, insert: `${prefix}${tableMd}\n\n` },
            selection: EditorSelection.cursor(insertPos + prefix.length + 2),
          });
          view.focus();
        },
        insertList: () => {
          const head = view.state.selection.main.head;
          const n = listFences(view.state).findIndex((f) => head >= f.from && head <= f.to);
          if (n >= 0) ctxRef.current.onEditList(n);
          else setListForm({ n: null });
        },
        insertCode: () => {
          const at = view.coordsAtPos(view.state.selection.main.head);
          const inside = fenceAt(fencesOf(view.state), view.state.selection.main.head);
          setLanguageMenu({ x: at?.left ?? 240, y: (at?.bottom ?? 200) + 6, from: inside?.from ?? null });
        },
        insertPageBreak: () => {
          const pos = view.state.selection.main.head;
          const line = view.state.doc.lineAt(pos);
          const prefix = line.text.trim() ? '\n\n' : '';
          const insertPos = line.text.trim() ? line.to : line.from;
          const payload = `${prefix}---pagebreak---\n\n`;
          view.dispatch({
            changes: { from: insertPos, to: insertPos, insert: payload },
            selection: EditorSelection.cursor(insertPos + payload.length),
          });
          view.focus();
        },
        applyTextColor: (hexColor: string) => {
          wrapSelection(`<span style="color: ${hexColor}">`, '</span>');
        },
        toggleUnderline: () => {
          wrapSelection('<u>', '</u>');
        },
        insertLink: () => {
          const { from, to } = view.state.selection.main;
          view.dispatch({
            changes: [{ from, insert: '[[' }, { from: to, insert: ']]' }],
            selection: { anchor: to + (from === to ? 2 : 4) },
            scrollIntoView: true,
          });
          view.focus();
          if (from === to) startCompletion(view);
        },
        prepareDictation: () => {
          if (!cursorPlaced.current) view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true });
          view.focus();
        },
        insertDictation: (text, pause) => {
          if (view.state.readOnly) return;
          const sel = view.state.selection.main;
          // Only text dictated just now, with the cursor still behind it, is continued.
          const follows = dictated.end === sel.from && sel.empty && dictated.length === view.state.doc.length;
          if (!text && !follows) return;
          const { back, insert } = joinDictationEdit({ before: view.state.doc.sliceString(Math.max(0, sel.from - 400), sel.from), text, pause: follows ? pause ?? 0 : null });
          view.dispatch({
            changes: { from: sel.from - back, to: sel.to, insert },
            selection: { anchor: sel.from - back + insert.length },
            effects: [setPreview.of(null), EditorView.scrollIntoView(sel.from - back + insert.length, { y: 'nearest', yMargin: 60 })],
            userEvent: 'input.dictation',
          });
          dictated = { end: sel.from - back + insert.length, length: view.state.doc.length };
        },
        insertTextAtCursor: (text: string) => {
          const sel = view.state.selection.main;
          const prevChar = sel.from > 0 ? view.state.doc.sliceString(sel.from - 1, sel.from) : '';
          const needsSpace = prevChar && !/\s/.test(prevChar) ? ' ' : '';
          const insert = `${needsSpace}${text}`;
          view.dispatch({
            changes: { from: sel.from, to: sel.to, insert },
            selection: EditorSelection.cursor(sel.from + insert.length),
            effects: EditorView.scrollIntoView(sel.from + insert.length),
          });
        },
        insertMilestone: (msLine: string, at: number, replaceLineFrom?: number) => {
          const doc = view.state.doc;
          if (replaceLineFrom !== undefined && replaceLineFrom <= doc.length) {
            const line = doc.lineAt(replaceLineFrom);
            const insert = `${msLine}\n`;
            view.dispatch({
              changes: { from: line.from, to: line.to, insert },
              selection: { anchor: line.from + insert.length },
              userEvent: 'input',
            });
            view.focus();
            return;
          }
          const index = milestoneCtxRef.current.index;
          const text = doc.toString();
          const { pos, needsGapBefore } = index
            ? milestoneInsertPos(text, index, at)
            : { pos: text.length, needsGapBefore: true };
          const prefix = needsGapBefore && text.length && !text.endsWith('\n\n') ? (text.endsWith('\n') ? '\n' : '\n\n') : '';
          const insert = `${prefix}${msLine}\n${needsGapBefore ? '' : '\n'}`;
          view.dispatch({
            changes: { from: pos, to: pos, insert },
            selection: { anchor: pos + prefix.length + msLine.length + 1 },
            scrollIntoView: true,
            userEvent: 'input',
          });
          view.focus();
        },
        editText: (change) => {
          if (view.state.readOnly) return;
          const text = view.state.doc.toString();
          const changes = textChange(text, change(text).replace(/\r\n?/g, '\n'));
          if (changes) view.dispatch({ changes, annotations: formEdit.of(true), userEvent: 'input.form' });
        },
        addImages: (files: File[]) => {
          addImagesAt(view, view.state.selection.main.head, files);
        },
      };
    }

    return () => {
      unregisterFromMcp();
      if (editorHandleRef) editorHandleRef.current = null;
      view.destroy();
      viewRef.current = null;
    };
  }, [notePath]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || syncActiveRef.current) return;
    // Our own text coming back late: more was typed since.
    const own = sentRef.current.lastIndexOf(content);
    if (own >= 0) {
      sentRef.current.splice(0, own + 1);
      return;
    }
    sentRef.current = [];
    // Only the part that differs, so the cursor and scroll position stay put.
    const changes = textChange(view.state.doc.toString(), content.replace(/\r\n?/g, '\n'));
    if (changes) view.dispatch({ changes });
  }, [content]);

  // Real-time Yjs collaboration lifecycle for the open note
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;

    if (!syncActive) {
      yDocRef.current = null;
      setSyncError(null);
      view.dispatch({
        effects: [
          historyCompartment.reconfigure([history(), keymap.of(historyKeymap)]),
          collabCompartment.reconfigure([]),
          refreshDecorationsEffect.of(null),
        ],
      });
      return;
    }

    let disposed = false;
    setSyncError(null);
    const ydoc = new Y.Doc();
    yDocRef.current = ydoc;
    const ytext = ydoc.getText('content');
    const awareness = new Awareness(ydoc);
    const prof = localProfileRef.current;
    awareness.setLocalStateField('user', {
      name: prof?.displayName ?? 'Collaborator',
      color: prof?.avatarColor ?? '#5E9EA0',
      colorLight: `${prof?.avatarColor ?? '#5E9EA0'}33`,
    });

    const undoManager = new Y.UndoManager(ytext);

    const onDocUpdate = (update: Uint8Array, origin: unknown) => {
      if (disposed || origin === 'remote') return;
      void window.osmium.sendSyncNoteUpdate(notePath, uint8ToBase64(update)).catch((err) => {
        const msg = err instanceof Error ? err.message : 'Failed to push sync edit';
        setSyncError(msg);
        onSyncErrorRef.current?.(msg);
      });
    };

    const onAwarenessChange = (
      { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown
    ) => {
      if (disposed || origin === 'remote') return;
      const changedClients = added.concat(updated, removed);
      const encoded = encodeAwarenessUpdate(awareness, changedClients);
      void window.osmium.sendSyncAwareness(notePath, uint8ToBase64(encoded)).catch(() => {});
    };

    const offRemoteUpdate = window.osmium.onSyncNoteUpdate((payload) => {
      if (disposed || payload.notePath !== notePath) return;
      Y.applyUpdate(ydoc, base64ToUint8(payload.updateBase64), 'remote');
    });

    const offRemoteAwareness = window.osmium.onSyncAwareness((payload) => {
      if (disposed || payload.notePath !== notePath) return;
      applyAwarenessUpdate(awareness, base64ToUint8(payload.awarenessBase64), 'remote');
    });

    const attachNote = async (attempt = 0): Promise<void> => {
      try {
        const { stateUpdateBase64 } = await window.osmium.joinSyncNote(notePath);
        if (disposed) return;
        setSyncError(null);
        Y.applyUpdate(ydoc, base64ToUint8(stateUpdateBase64), 'remote');
        const authoritativeText = ytext.toString();
        const curText = view.state.doc.toString();
        if (curText !== authoritativeText) {
          view.dispatch({
            changes: { from: 0, to: curText.length, insert: authoritativeText },
          });
        }
        view.dispatch({
          effects: [
            historyCompartment.reconfigure([]),
            collabCompartment.reconfigure(yCollab(ytext, awareness, { undoManager })),
            refreshDecorationsEffect.of(null),
          ],
        });
        ydoc.on('update', onDocUpdate);
        awareness.on('update', onAwarenessChange);
      } catch (err) {
        if (disposed) return;
        if (attempt < 1) {
          setTimeout(() => {
            if (!disposed) void attachNote(attempt + 1);
          }, 350);
          return;
        }
        const msg = err instanceof Error ? err.message : 'Failed to attach live note sync';
        setSyncError(msg);
        onSyncErrorRef.current?.(`Sync attach failed for ${notePath}: ${msg}`);
      }
    };

    void attachNote(0);

    return () => {
      disposed = true;
      offRemoteUpdate();
      offRemoteAwareness();
      ydoc.off('update', onDocUpdate);
      awareness.off('update', onAwarenessChange);
      awareness.destroy();
      ydoc.destroy();
      if (yDocRef.current === ydoc) yDocRef.current = null;
    };
  }, [notePath, syncActive, syncRetryNonce, historyCompartment, collabCompartment]);

  // Refresh lock highlight decorations whenever activeLocks update
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: [refreshDecorationsEffect.of(null)],
    });
  }, [activeLocks]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: readOnlyCompartment.reconfigure(readOnlyExt(readOnly)) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly, readOnlyCompartment]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: refreshMilestonesEffect.of(null) });
  }, [chronologyIndex, asOf, mode, readOnly]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: refreshDecorationsEffect.of(null) });
  }, [chapter?.number, chapter?.title, chapter === null]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: [
        lineNumbersCompartment.reconfigure(mode === 'source' ? lineNumbers() : []),
        themeCompartment.reconfigure(createEditorThemeExtension(themeMode, editorZoom)),
        refreshDecorationsEffect.of(null),
      ],
    });
    view.requestMeasure();
  }, [
    mode,
    themeMode,
    editorZoom,
    entries,
    notes,
    lineNumbersCompartment,
    themeCompartment,
  ]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !scrollToLine) return;
    const safeLine = Math.max(1, Math.min(view.state.doc.lines, scrollToLine));
    const lineInfo = view.state.doc.line(safeLine);
    view.dispatch({
      selection: EditorSelection.cursor(lineInfo.from),
      effects: EditorView.scrollIntoView(lineInfo.from, { y: 'center' }),
    });
    view.focus();
  }, [scrollToLine]);

  // Context Menu Action Helpers
  const replaceMenuSelection = (replacement: string) => {
    const view = viewRef.current;
    if (!view || !selectionMenu) return;
    view.dispatch({
      changes: { from: selectionMenu.from, to: selectionMenu.to, insert: replacement },
      selection: EditorSelection.range(
        selectionMenu.from,
        selectionMenu.from + replacement.length
      ),
    });
    setSelectionMenu(null);
    view.focus();
  };

  const wrapMenuSelection = (before: string, after: string) => {
    if (!selectionMenu) return;
    const s = selectionMenu.selectedText;
    if (s.startsWith(before) && s.endsWith(after) && s.length >= before.length + after.length) {
      replaceMenuSelection(s.slice(before.length, s.length - after.length));
    } else {
      replaceMenuSelection(`${before}${s}${after}`);
    }
  };

  /** Give the selected text its own font (or remove one), keeping it selected. */
  const applyFontToSelection = (fontValue: string | null) => {
    if (!selectionMenu) return;
    const inner = stripFontSpans(selectionMenu.selectedText);
    replaceMenuSelection(fontValue ? `${fontSpanOpen(fontValue)}${inner}${FONT_SPAN_CLOSE}` : inner);
    setFontListOpen(false);
  };

  /** Change an image embed's layout/size from its right-click menu. */
  const updateImage = (patch: Partial<ImageOptions>) => {
    const view = viewRef.current;
    if (!view || !imageMenu) return;
    const current = view.state.doc.sliceString(imageMenu.from, imageMenu.to);
    if (current !== imageMenu.embed) return setImageMenu(null);
    const next: ImageOptions = { ...imageMenu.options, ...patch };
    if ('widthPx' in patch) delete next.widthPct;
    if ('widthPct' in patch) delete next.widthPx;
    if (patch.layout === 'full') {
      delete next.widthPx;
      delete next.widthPct;
    }
    const replacement = rewriteImageEmbed(current, next);
    view.dispatch({ changes: { from: imageMenu.from, to: imageMenu.to, insert: replacement }, userEvent: 'input' });
    setImageMenu(null);
  };

  const prefixMenuLines = (prefix: string) => {
    const view = viewRef.current;
    if (!view || !selectionMenu) return;
    const startLine = view.state.doc.lineAt(selectionMenu.from).number;
    const endLine = view.state.doc.lineAt(selectionMenu.to).number;
    const changes: Array<{ from: number; to: number; insert: string }> = [];
    for (let ln = startLine; ln <= endLine; ln++) {
      const line = view.state.doc.line(ln);
      if (line.text.startsWith(prefix)) {
        changes.push({ from: line.from, to: line.from + prefix.length, insert: '' });
      } else {
        changes.push({ from: line.from, to: line.from, insert: prefix });
      }
    }
    view.dispatch({ changes });
    setSelectionMenu(null);
    view.focus();
  };

  const wrapSelectionIntoColumns = (count: 2 | 3) => {
    if (!selectionMenu) return;
    const raw = selectionMenu.selectedText.trim();
    const lines = raw.split(/\r?\n/);
    const chunkSize = Math.max(1, Math.ceil(lines.length / count));
    const parts: string[] = [];
    for (let i = 0; i < count; i++) {
      const slice = lines.slice(i * chunkSize, (i + 1) * chunkSize).join('\n').trim();
      parts.push(slice || `Column ${i + 1}`);
    }
    replaceMenuSelection(`:::columns ${count}\n${parts.join('\n|||\n')}\n:::`);
  };

  return (
    <div
      style={{
        position: 'relative',
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {syncError && (
        <div
          style={{
            padding: '5px 14px',
            fontSize: 12,
            background: 'color-mix(in srgb, var(--accent-rose) 14%, var(--bg-primary))',
            borderBottom: '1px solid color-mix(in srgb, var(--accent-rose) 40%, transparent)',
            color: 'var(--accent-rose)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <span>Live sync disconnected for this note: {syncError}</span>
          <button
            className="low-btn"
            style={{ padding: '2px 8px', fontSize: 11 }}
            onClick={() => setSyncRetryNonce((n) => n + 1)}
          >
            Retry Sync
          </button>
        </div>
      )}
      <div
        ref={hostRef}
        className={`editor-host ${mode}${chapter && mode === 'live' ? ' chapter' : ''}`}
        style={
          {
            flex: 1,
            minHeight: 0,
            overflow: 'hidden',
            padding: mode === 'live' ? 0 : '8px 12px',
            background: 'var(--bg-editor)',
            '--editor-zoom': editorZoom,
          } as React.CSSProperties
        }
      />

      {/* Selection Right-Click Menu (appears when 1+ chars selected & right-clicked) */}
      {languageMenu && (
        <LanguageMenu
          x={languageMenu.x}
          y={languageMenu.y}
          onClose={() => {
            setLanguageMenu(null);
            viewRef.current?.focus();
          }}
          onPick={(info) => {
            const view = viewRef.current;
            setLanguageMenu(null);
            if (!view) return;
            if (languageMenu.from === null) insertCodeBlock(view, info);
            else setLanguage(view, languageMenu.from, info);
            view.focus();
          }}
        />
      )}
      {listForm && (
        <ListBuilder
          text={listForm.text}
          notePath={notePath}
          onClose={() => {
            setListForm(null);
            viewRef.current?.focus();
          }}
          onSave={(lines) => changeList(listForm.n, `\`\`\`list\n${lines}\n\`\`\``)}
          onSource={listForm.n === null ? undefined : () => {
            const view = viewRef.current;
            const f = view && listFences(view.state)[listForm.n!];
            setListForm(null);
            if (!f) return;
            view.dispatch({ selection: EditorSelection.cursor(Math.min(f.headTo + 1, f.footFrom)), scrollIntoView: true });
            view.focus();
          }}
          onKeep={listForm.n === null ? undefined : (text) => changeList(listForm.n, text)}
        />
      )}
      {tablePaste && (
        <PasteMenu
          x={tablePaste.x}
          y={tablePaste.y}
          size={`${tablePaste.table.rows} × ${tablePaste.table.cols} cells`}
          onClose={() => {
            setTablePaste(null);
            viewRef.current?.focus();
          }}
          onPick={(kind) => {
            const view = viewRef.current;
            const { table, plain } = tablePaste;
            setTablePaste(null);
            if (!view || view.state.readOnly) return;
            view.focus();
            const { from, to } = view.state.selection.main;
            if (kind === 'sheet') {
              if (to > from) view.dispatch({ changes: { from, to }, userEvent: 'input.paste' });
              addSheetsRef.current?.(view, from, [table.book]);
            } else if (kind === 'table') insertOwnLines(view, toMarkdownTable(table));
            else view.dispatch({ changes: { from, to, insert: plain.replace(/\r\n?/g, '\n') }, selection: { anchor: from + plain.replace(/\r\n?/g, '\n').length }, userEvent: 'input.paste', scrollIntoView: true });
          }}
        />
      )}
      {imageMenu && (
        <div
          className="context-menu image-layout-menu"
          style={{
            left: Math.min(imageMenu.x, window.innerWidth - 250),
            top: Math.min(imageMenu.y, window.innerHeight - 380),
            width: 236,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="context-menu-title">Image layout</div>
          <div className="img-layout-grid">
            {(
              [
                ['default', 'Own line', 'On its own line at its natural size'],
                ['full', 'Full width', 'Stretch across the whole note'],
                ['left', 'Left · wrap', 'Float left; text flows on the right'],
                ['right', 'Right · wrap', 'Float right; text flows on the left'],
                ['center', 'Centered', 'Centred on its own line'],
                ['inline', 'In line', 'Sits inside the line of text'],
              ] as Array<[ImageLayout, string, string]>
            ).map(([id, label, hint]) => (
              <button
                key={id}
                title={hint}
                className={`img-layout-btn ${imageMenu.options.layout === id ? 'active' : ''}`}
                onClick={() => updateImage({ layout: id })}
              >
                <span className={`img-layout-icon ${id}`} aria-hidden />
                {label}
              </button>
            ))}
          </div>
          <div className="context-menu-title">Size</div>
          {IMAGE_SIZE_PRESETS.map((p) => {
            const active =
              (p.widthPx && imageMenu.options.widthPx === p.widthPx) ||
              (p.widthPct && imageMenu.options.widthPct === p.widthPct) ||
              (!p.widthPx && !p.widthPct && !imageMenu.options.widthPx && !imageMenu.options.widthPct);
            return (
              <button
                key={p.id}
                className={`context-menu-item ${active ? 'active' : ''}`}
                disabled={imageMenu.options.layout === 'full'}
                onClick={() =>
                  updateImage(
                    p.widthPx ? { widthPx: p.widthPx } : p.widthPct ? { widthPct: p.widthPct } : { widthPx: undefined, widthPct: undefined }
                  )
                }
              >
                {p.label}
              </button>
            );
          })}
        </div>
      )}

      {selectionMenu && (
        <div
          className="context-menu"
          style={{
            left: Math.min(selectionMenu.x, window.innerWidth - 250),
            top: Math.min(selectionMenu.y, window.innerHeight - 420),
            width: 236,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            className="context-menu-item"
            onClick={() => replaceMenuSelection(fixGrammar(selectionMenu.selectedText))}
          >
            <Wand2 size={14} color="var(--accent-teal)" /> Fix Grammar
          </button>

          <button
            className="context-menu-item"
            onClick={() => {
              const summary = summarizeText(selectionMenu.selectedText);
              const view = viewRef.current;
              if (view && summary) {
                const quoteSummary = summary
                  .split('\n')
                  .map((l) => `> ${l}`)
                  .join('\n');
                const insert = `\n\n> **Summary**\n${quoteSummary}`;
                view.dispatch({
                  changes: { from: selectionMenu.to, to: selectionMenu.to, insert },
                });
                setSelectionMenu(null);
                view.focus();
              }
            }}
          >
            <Sparkles size={14} color="var(--accent-amber)" /> Summarize (Insert Below)
          </button>

          <button
            className="context-menu-item"
            onClick={() => replaceMenuSelection(summarizeText(selectionMenu.selectedText))}
          >
            <FileText size={14} color="var(--accent-amber)" /> Summarize (Replace)
          </button>

          <div style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 0' }} />

          <div style={{ display: 'flex', gap: 2, padding: '2px 4px' }}>
            <button
              className="icon-btn"
              title="Bold"
              onClick={() => wrapMenuSelection('**', '**')}
            >
              <Bold size={14} />
            </button>
            <button
              className="icon-btn"
              title="Italic"
              onClick={() => wrapMenuSelection('*', '*')}
            >
              <Italic size={14} />
            </button>
            <button
              className="icon-btn"
              title="Underline"
              onClick={() => wrapMenuSelection('<u>', '</u>')}
            >
              <Underline size={14} />
            </button>
            <button
              className="icon-btn"
              title="Inline Code"
              onClick={() => wrapMenuSelection('`', '`')}
            >
              <Code size={14} />
            </button>
            <button
              className="icon-btn"
              title="Create [[WikiLink]]"
              onClick={() => wrapMenuSelection('[[', ']]')}
            >
              <Link2 size={14} />
            </button>
          </div>

          {/* Colored Text Swatches */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              padding: '5px 8px',
            }}
          >
            <span style={{ fontSize: 11, color: 'var(--text-muted)', marginRight: 2 }}>
              Color:
            </span>
            {GRAPH_MUTED_SWATCHES.slice(0, 6).map((hex) => (
              <button
                key={hex}
                title={`Color ${hex}`}
                onClick={() =>
                  wrapMenuSelection(`<span style="color: ${hex}">`, '</span>')
                }
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: '50%',
                  background: hex,
                  border: '1px solid rgba(0,0,0,0.25)',
                }}
              />
            ))}
            <input
              type="color"
              title="Custom text color"
              onChange={(e) =>
                wrapMenuSelection(`<span style="color: ${e.target.value}">`, '</span>')
              }
              style={{
                width: 18,
                height: 18,
                padding: 0,
                border: 'none',
                background: 'transparent',
                cursor: 'pointer',
              }}
            />
          </div>

          {/* Font for just this text */}
          <button
            className="context-menu-item"
            onClick={(e) => {
              e.stopPropagation();
              setFontListOpen((v) => !v);
            }}
            aria-expanded={fontListOpen}
          >
            <Type size={14} /> Font{fontListOpen ? '' : '…'}
          </button>
          {fontListOpen && (
            <div className="ctx-font-list" onClick={(e) => e.stopPropagation()}>
              {/<span data-font=/.test(selectionMenu.selectedText) && (
                <button className="ctx-font-item muted" onClick={() => applyFontToSelection(null)}>
                  Remove font
                </button>
              )}
              {(Object.keys(FONT_CATEGORY_LABELS) as Array<keyof typeof FONT_CATEGORY_LABELS>).map((cat) => (
                <React.Fragment key={cat}>
                  <div className="ctx-font-cat">{FONT_CATEGORY_LABELS[cat]}</div>
                  {FONT_CATALOG.filter((f) => f.category === cat).map((f) => (
                    <button
                      key={f.id}
                      className="ctx-font-item"
                      style={{ fontFamily: f.stack }}
                      onClick={() => applyFontToSelection(f.id)}
                    >
                      {f.label}
                    </button>
                  ))}
                </React.Fragment>
              ))}
            </div>
          )}

          <div style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 0' }} />

          <button className="context-menu-item" onClick={() => prefixMenuLines('- ')}>
            <List size={14} /> Bullet List
          </button>
          <button className="context-menu-item" onClick={() => prefixMenuLines('- [ ] ')}>
            <CheckSquare size={14} /> Checklist
          </button>
          <button className="context-menu-item" onClick={() => wrapSelectionIntoColumns(2)}>
            <Columns2 size={14} /> Wrap in 2 Columns
          </button>
          <button className="context-menu-item" onClick={() => wrapSelectionIntoColumns(3)}>
            <Columns3 size={14} /> Wrap in 3 Columns
          </button>

          <div style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 0' }} />

          {syncActive && onLockSelection && (
            <button
              className="context-menu-item"
              onClick={() => {
                onLockSelection(selectionMenu.from, selectionMenu.to);
                setSelectionMenu(null);
              }}
            >
              <Lock size={14} color="var(--accent-amber)" /> Lock Selection
            </button>
          )}

          {syncActive &&
            onUnlockSelection &&
            (() => {
              const overlapping = activeLocks.find((l) => {
                const canUnlock = isMasterOfVault || l.ownerProfileId === localProfile?.id;
                return canUnlock && checkRangesOverlap(selectionMenu.from, selectionMenu.to, l.resolvedFrom, l.resolvedTo);
              });
              if (!overlapping) return null;
              return (
                <button
                  className="context-menu-item"
                  onClick={() => {
                    onUnlockSelection(overlapping.lockId);
                    setSelectionMenu(null);
                  }}
                >
                  <Unlock size={14} color="var(--accent-teal)" /> Unlock ({overlapping.ownerName})
                </button>
              );
            })()}

          {syncActive && <div style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 0' }} />}

          <button
            className="context-menu-item"
            onClick={() => {
              void navigator.clipboard.writeText(selectionMenu.selectedText);
              replaceMenuSelection('');
            }}
          >
            <Scissors size={14} /> Cut
          </button>
          <button
            className="context-menu-item"
            onClick={() => {
              void navigator.clipboard.writeText(selectionMenu.selectedText);
              setSelectionMenu(null);
            }}
          >
            <Copy size={14} /> Copy
          </button>
        </div>
      )}
    </div>
  );
};
