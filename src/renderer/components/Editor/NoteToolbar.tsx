import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen, BookOpenCheck, Braces, CalendarClock, CheckSquare, Code2, Columns2, Columns3, Ellipsis, FileDown, Flag, GitFork, History, ImagePlus, Link2,
  List, ListFilter, ListOrdered, Mic, MicOff, PenLine, SeparatorHorizontal, Star, Table, Underline, ZoomIn, ZoomOut,
} from 'lucide-react';
import type { EditorViewMode } from '../../../shared/types';
import { GRAPH_MUTED_SWATCHES } from '../../../shared/constants';
import type { FontOption } from '../../../shared/fonts';
import { FontPicker } from '../Common/FontPicker';
import { MenuButton, MenuItem } from '../Common/MenuButton';
import type { PageLook } from '../../../shared/paper';
import { PaperButton } from '../../paper/PaperMenu';
import { StyleMenu } from './StyleMenu';
import type { MarkdownEditorHandle } from './MarkdownEditor';

interface Props {
  editor: React.RefObject<MarkdownEditorHandle | null>;
  viewMode: EditorViewMode;
  onViewModeChange: (mode: EditorViewMode) => void;
  readOnly: boolean;
  noteFont: FontOption | null;
  defaultFont?: FontOption;
  onNoteFont: (font: FontOption | null) => void;
  /** Paper and quill of this note. */
  look: PageLook;
  onLook: (look: PageLook) => void;
  onEditStyles: () => void;
  dictating: boolean;
  onToggleDictation: () => void;
  canAddImages: boolean;
  /** Absent when the vault has no timeline yet. */
  onAddMilestone?: () => void;
  /** Milestones up to a year; null when this note has none. */
  asOf: { year: string; onChange: (year: string) => void; onToggle: () => void } | null;
  zoom: number;
  onZoom: (delta: number) => void;
  onResetZoom: () => void;
  isStarred: boolean;
  onToggleStar: () => void;
  onOpenHistory: () => void;
  onExport: () => void;
  onOpenLocalGraph: () => void;
}

const VIEWS: Array<{ id: EditorViewMode; title: string; icon: React.ReactNode }> = [
  { id: 'live', title: 'Live Preview', icon: <PenLine size={15} /> },
  { id: 'source', title: 'Source Mode', icon: <Code2 size={15} /> },
  { id: 'reading', title: 'Reading View (Ctrl+E)', icon: <BookOpen size={15} /> },
  { id: 'book', title: 'Dual Page Book Reading Mode', icon: <BookOpenCheck size={15} /> },
];

const TABLES: Array<[number, number]> = [[2, 2], [3, 3], [4, 3], [4, 4]];

/**
 * The note's tools in one row (0.16). In a narrow pane the inserts, then the lists and the font,
 * move into the "More" menu, so the row never wraps.
 */
export const NoteToolbar: React.FC<Props> = (p) => {
  const row = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(row.current!);
    return () => ro.disconnect();
  }, []);

  const files = useRef<HTMLInputElement>(null);
  const writing = p.viewMode === 'live' || p.viewMode === 'source';
  const tools = writing && !p.readOnly;
  const inserts = width >= 672;
  const lists = width >= 500;
  const fonts = width >= 430;
  const ed = () => p.editor.current;

  const listTools = [
    { icon: <List size={16} />, name: 'Bullet list', keys: 'Ctrl+Shift+8', run: () => ed()?.toggleBulletList() },
    { icon: <ListOrdered size={16} />, name: 'Numbered list', keys: 'Ctrl+Shift+7', run: () => ed()?.toggleNumberedList() },
    { icon: <CheckSquare size={16} />, name: 'Checklist', keys: 'Ctrl+Shift+9', run: () => ed()?.toggleTaskList() },
  ];
  const insertTools = [
    { icon: <Link2 size={16} />, name: 'Link to a note', run: () => ed()?.insertLink() },
    { icon: <ListFilter size={16} />, name: 'List that builds itself', run: () => ed()?.insertList() },
    { icon: <Braces size={16} />, name: 'Code block', run: () => ed()?.insertCode() },
    ...(p.canAddImages ? [{ icon: <ImagePlus size={16} />, name: 'Image', run: () => files.current?.click() }] : []),
    ...(p.onAddMilestone ? [{ icon: <Flag size={16} />, name: 'Milestone', run: p.onAddMilestone }] : []),
  ];
  const tableRows = (close: () => void) =>
    TABLES.map(([r, c]) => (
      <MenuItem
        key={`${r}x${c}`}
        icon={<Table size={15} />}
        onPick={() => {
          close();
          ed()?.insertTable(r, c);
        }}
      >
        Table, {r} rows × {c} columns
      </MenuItem>
    ));

  return (
    <div className="note-tools" role="toolbar" aria-label="Note tools" ref={row}>
      {tools && <StyleMenu onPick={(level) => ed()?.setHeading(level)} onEditStyles={p.onEditStyles} />}
      {fonts && (
        <FontPicker
          compact
          compactLabel={p.defaultFont?.family ?? 'Inter'}
          value={p.noteFont}
          defaultLabel={`Default (${p.defaultFont?.family ?? 'Inter'})`}
          title="Font for this note (saved in its properties)"
          onChange={p.onNoteFont}
        />
      )}
      {!p.readOnly && <PaperButton look={p.look} onChange={p.onLook} what="note" />}
      {tools && lists && (
        <>
          <span className="tool-gap" />
          {listTools.map((t) => (
            <button key={t.name} className="icon-btn" title={`${t.name} (${t.keys})`} aria-label={t.name} onClick={t.run}>
              {t.icon}
            </button>
          ))}
        </>
      )}
      {tools && inserts && (
        <>
          <span className="tool-gap" />
          {insertTools.map((t) => (
            <button key={t.name} className="icon-btn" title={t.name} aria-label={t.name} onMouseDown={(e) => e.preventDefault()} onClick={t.run}>
              {t.icon}
            </button>
          ))}
          <MenuButton title="Table" icon={<Table size={16} />}>
            {tableRows}
          </MenuButton>
        </>
      )}
      <MenuButton title="More tools" icon={<Ellipsis size={16} />}>
        {(close) => {
          const go = (run: () => void) => () => {
            close();
            run();
          };
          return (
            <>
              {tools && (
                <>
                  {!lists && listTools.map((t) => <MenuItem key={t.name} icon={t.icon} end={t.keys.replaceAll('+', ' ')} onPick={go(t.run)}>{t.name}</MenuItem>)}
                  {!inserts && insertTools.map((t) => <MenuItem key={t.name} icon={t.icon} onPick={go(t.run)}>{t.name}</MenuItem>)}
                  {!inserts && tableRows(close)}
                  <MenuItem icon={<Underline size={15} />} onPick={go(() => ed()?.toggleUnderline())}>Underline</MenuItem>
                  <MenuItem icon={<Columns2 size={15} />} onPick={go(() => ed()?.insertColumns(2))}>Two columns</MenuItem>
                  <MenuItem icon={<Columns3 size={15} />} onPick={go(() => ed()?.insertColumns(3))}>Three columns</MenuItem>
                  <MenuItem icon={<SeparatorHorizontal size={15} />} onPick={go(() => ed()?.insertPageBreak())}>Page break</MenuItem>
                  <div className="menu-label">Text color</div>
                  <div className="tool-colors">
                    {GRAPH_MUTED_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        role="menuitem"
                        aria-label={`Text color ${hex}`}
                        style={{ background: hex }}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={go(() => ed()?.applyTextColor(hex))}
                      />
                    ))}
                    <input
                      type="color"
                      aria-label="Another text color"
                      title="Another color"
                      onChange={(e) => {
                        ed()?.applyTextColor(e.target.value);
                        close();
                      }}
                    />
                  </div>
                  <div className="menu-sep" />
                </>
              )}
              <MenuItem
                icon={<Star size={15} fill={p.isStarred ? 'currentColor' : 'none'} color={p.isStarred ? 'var(--accent-amber)' : undefined} />}
                onPick={go(p.onToggleStar)}
              >
                {p.isStarred ? 'Remove the star' : 'Star this note'}
              </MenuItem>
              <MenuItem icon={<History size={15} />} onPick={go(p.onOpenHistory)}>Version history</MenuItem>
              <MenuItem icon={<FileDown size={15} />} onPick={go(p.onExport)}>Export…</MenuItem>
              <MenuItem icon={<GitFork size={15} />} onPick={go(p.onOpenLocalGraph)}>Graph around this note</MenuItem>
              <div className="menu-sep" />
              <div className="tool-zoom">
                <span>Text size</span>
                <button className="icon-btn" title="Smaller note text (Ctrl+Alt+-)" aria-label="Smaller note text" onClick={() => p.onZoom(-0.1)}>
                  <ZoomOut size={15} />
                </button>
                <button title="Reset note text size" onClick={p.onResetZoom}>
                  {Math.round(p.zoom * 100)}%
                </button>
                <button className="icon-btn" title="Bigger note text (Ctrl+Alt+=)" aria-label="Bigger note text" onClick={() => p.onZoom(0.1)}>
                  <ZoomIn size={15} />
                </button>
              </div>
            </>
          );
        }}
      </MenuButton>
      <span className="grow" />
      {writing && p.asOf && (
        <span className="as-of-control">
          <button
            className={`icon-btn ${p.asOf.year !== '' ? 'active' : ''}`}
            aria-label="As of a year"
            aria-pressed={p.asOf.year !== ''}
            title="As of: fold milestones after a year, to read the note as it stood then"
            onClick={p.asOf.onToggle}
          >
            <CalendarClock size={16} />
          </button>
          {p.asOf.year !== '' && (
            <input
              className="low-input"
              aria-label="As of year"
              inputMode="numeric"
              style={{ width: 70, fontSize: 12, padding: '4px 8px' }}
              value={p.asOf.year}
              onChange={(e) => p.asOf!.onChange(e.target.value.replace(/[^0-9]/g, ''))}
            />
          )}
        </span>
      )}
      {!p.readOnly && (
        <button
          className={`tool-text ${p.dictating ? 'on' : ''}`}
          title={p.dictating ? 'Stop dictation (Ctrl+Shift+D)' : 'Start dictation (Ctrl+Shift+D)'}
          aria-label={p.dictating ? 'Stop dictation' : 'Dictate'}
          onClick={p.onToggleDictation}
        >
          {p.dictating ? <MicOff size={15} /> : <Mic size={15} />}
          {width >= 720 && (p.dictating ? 'Stop' : 'Dictate')}
        </button>
      )}
      <div className="seg" role="group" aria-label="View">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            className={`icon-btn ${p.viewMode === v.id ? 'active' : ''}`}
            title={v.title}
            aria-label={v.title}
            aria-pressed={p.viewMode === v.id}
            onClick={() => p.onViewModeChange(v.id)}
          >
            {v.icon}
          </button>
        ))}
      </div>
      <input
        ref={files}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (picked.length) ed()?.addImages(picked);
        }}
      />
    </div>
  );
};
