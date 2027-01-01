import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownUp,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FileImage,
  FileMusic,
  FileDown,
  Columns2,
  FilePlus,
  FileText,
  FolderPlus,
  KanbanSquare,
  Sheet,
  LayoutGrid,
  Map as MapIcon,
  Pencil,
  Plus,
  Search,
  Trash2,
  FolderSearch,
} from 'lucide-react';
import { MenuButton, MenuItem } from '../Common/MenuButton';
import { isSheetPath } from '../../../shared/sheet/model';
import type { SortMode, VaultEntry } from '../../../shared/types';
import { getPosixDirname } from '../../../shared/constants';

interface FileExplorerProps {
  tree: VaultEntry[];
  activePath: string | null;
  sortMode: SortMode;
  onSortChange: (mode: SortMode) => void;
  onOpenFile: (path: string) => void;
  /** In a pane next to what is open. */
  onOpenBeside: (path: string) => void;
  onCreateNote: (folderPath: string) => void;
  onCreateFolder: (folderPath: string) => void;
  onCreateCanvas: (folderPath: string) => void;
  onCreateKanban: (folderPath: string) => void;
  onCreateMap: (folderPath: string) => void;
  onCreateSheet: (folderPath: string) => void;
  /** A note, a folder, or '' for everything. */
  onExport: (path: string) => void;
  onRenameRequest: (entry: VaultEntry) => void;
  onMoveEntry: (oldPath: string, targetFolder: string) => void;
  onDeleteEntry: (entry: VaultEntry) => void;
  onRevealEntry: (entry: VaultEntry) => void;
  /** The color a note has in the graph, for its dot in the list. */
  noteColor?: (path: string) => string | undefined;
}

const SORTS: Array<[SortMode, string]> = [
  ['name-asc', 'Name, A to Z'],
  ['name-desc', 'Name, Z to A'],
  ['modified-desc', 'Last changed first'],
  ['modified-asc', 'Last changed last'],
  ['created-desc', 'Newest first'],
  ['created-asc', 'Oldest first'],
];

interface ContextMenuState {
  x: number;
  y: number;
  entry: VaultEntry | null;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
/**
 * Sorted folders, cached by the folder's children array: after a save only the folders on the
 * changed file's path are new arrays, so only they are sorted again (a 100k-note tree took ~1.5 s).
 */
const sortCache = new Map<SortMode, WeakMap<VaultEntry[], VaultEntry[]>>();

function sortEntries(entries: VaultEntry[], sortMode: SortMode): VaultEntry[] {
  let cache = sortCache.get(sortMode);
  if (!cache) sortCache.set(sortMode, (cache = new WeakMap()));
  const hit = cache.get(entries);
  if (hit) return hit;
  const sorted = [...entries].sort((a, b) => {
    if (a.kind === 'folder' && b.kind !== 'folder') return -1;
    if (a.kind !== 'folder' && b.kind === 'folder') return 1;

    switch (sortMode) {
      case 'name-desc':
        return collator.compare(b.name, a.name);
      case 'modified-desc':
        return b.modifiedAt - a.modifiedAt;
      case 'modified-asc':
        return a.modifiedAt - b.modifiedAt;
      case 'created-desc':
        return b.createdAt - a.createdAt;
      case 'created-asc':
        return a.createdAt - b.createdAt;
      case 'name-asc':
      default:
        return collator.compare(a.name, b.name);
    }
  });
  const out = sorted.map((entry) =>
    entry.children ? { ...entry, children: sortEntries(entry.children, sortMode) } : entry
  );
  cache.set(entries, out);
  return out;
}

function filterTree(entries: VaultEntry[], query: string): VaultEntry[] {
  if (!query.trim()) return entries;
  const q = query.trim().toLowerCase();
  const result: VaultEntry[] = [];
  for (const entry of entries) {
    if (entry.kind === 'folder') {
      const filteredChildren = filterTree(entry.children ?? [], query);
      if (entry.name.toLowerCase().includes(q) || filteredChildren.length > 0) {
        result.push({ ...entry, children: filteredChildren });
      }
    } else if (entry.name.toLowerCase().includes(q) || entry.path.toLowerCase().includes(q)) {
      result.push(entry);
    }
  }
  return result;
}

function countEntries(entries: VaultEntry[]): number {
  let n = 0;
  for (const e of entries) n += 1 + (e.children ? countEntries(e.children) : 0);
  return n;
}

/** Large vaults: render at most this many rows per folder until asked for more. */
const FOLDER_PAGE = 400;
/** Above this many entries the tree starts collapsed (opening every folder of a huge vault is slow). */
const AUTO_EXPAND_LIMIT = 3000;

function collectFolderPaths(entries: VaultEntry[]): string[] {
  const out: string[] = [];
  for (const e of entries) {
    if (e.kind === 'folder') {
      out.push(e.path);
      if (e.children) out.push(...collectFolderPaths(e.children));
    }
  }
  return out;
}

export const FileExplorer: React.FC<FileExplorerProps> = ({
  tree,
  activePath,
  sortMode,
  onSortChange,
  onOpenFile,
  onOpenBeside,
  onCreateNote,
  onCreateFolder,
  onCreateCanvas,
  onCreateMap,
  onCreateKanban,
  onCreateSheet,
  onExport,
  onRenameRequest,
  onMoveEntry,
  onDeleteEntry,
  onRevealEntry,
  noteColor,
}) => {
  const [filterText, setFilterText] = useState('');
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(
    () => new Set(countEntries(tree) <= AUTO_EXPAND_LIMIT ? collectFolderPaths(tree) : [])
  );
  const [folderLimits, setFolderLimits] = useState<Record<string, number>>({});
  const [draggedPath, setDraggedPath] = useState<string | null>(null);
  const [dropTargetPath, setDropTargetPath] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  const displayTree = useMemo(() => {
    const sorted = sortEntries(tree, sortMode);
    return filterTree(sorted, filterText);
  }, [tree, sortMode, filterText]);

  const toggleFolder = (folderPath: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });
  };

  const expandAll = () => setExpandedFolders(new Set(collectFolderPaths(tree)));
  const collapseAll = () => setExpandedFolders(new Set());

  const activeFolder = activePath
    ? tree.some((e) => e.path === activePath && e.kind === 'folder')
      ? activePath
      : getPosixDirname(activePath)
    : '';

  const renderIcon = (entry: VaultEntry) => {
    if (entry.kind === 'folder') return null;
    if (entry.kind === 'markdown') {
      return <span className="tree-dot" style={{ '--dot': noteColor?.(entry.path) } as React.CSSProperties} />;
    }
    const color = 'var(--text-muted)';
    if (entry.kind === 'canvas') return <LayoutGrid size={14} color={color} />;
    if (entry.kind === 'map') return <MapIcon size={14} color={color} />;
    if (entry.kind === 'kanban') return <KanbanSquare size={14} color={color} />;
    if (isSheetPath(entry.path)) return <Sheet size={14} color={color} />;
    if (entry.attachmentCategory === 'image') return <FileImage size={14} color={color} />;
    if (entry.attachmentCategory === 'audio') return <FileMusic size={14} color={color} />;
    return <FileText size={14} color={color} />;
  };

  const renderNode = (entry: VaultEntry, depth: number): React.ReactNode => {
    const isFolder = entry.kind === 'folder';
    const isExpanded = filterText.trim() ? true : expandedFolders.has(entry.path);
    const isActive = activePath === entry.path;
    const isDrop = dropTargetPath === entry.path;

    return (
      <div key={entry.path}>
        <div
          className={`tree-row ${isFolder ? 'folder ' : ''}${isActive ? 'active' : ''} ${isDrop ? 'drop-target' : ''}`}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          draggable
          onDragStart={(e) => {
            setDraggedPath(entry.path);
            e.dataTransfer.setData('text/osmium-path', entry.path);
            e.dataTransfer.effectAllowed = 'move';
          }}
          onDragOver={(e) => {
            if (!draggedPath || draggedPath === entry.path) return;
            if (isFolder) {
              e.preventDefault();
              setDropTargetPath(entry.path);
            }
          }}
          onDragLeave={() => {
            if (dropTargetPath === entry.path) setDropTargetPath(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const source = e.dataTransfer.getData('text/osmium-path') || draggedPath;
            setDropTargetPath(null);
            setDraggedPath(null);
            if (source && isFolder && source !== entry.path) {
              onMoveEntry(source, entry.path);
            }
          }}
          onClick={() => {
            if (isFolder) toggleFolder(entry.path);
            else onOpenFile(entry.path);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setContextMenu({ x: e.clientX, y: e.clientY, entry });
          }}
        >
          {isFolder ? (
            isExpanded ? (
              <ChevronDown size={13} color="var(--text-muted)" />
            ) : (
              <ChevronRight size={13} color="var(--text-muted)" />
            )
          ) : null}
          {renderIcon(entry)}
          <span
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              flex: 1,
            }}
          >
            {entry.kind === 'markdown' ? entry.basename : entry.name}
          </span>
        </div>
        {isFolder && isExpanded && entry.children && (
          <div>
            {entry.children
              .slice(0, folderLimits[entry.path] ?? FOLDER_PAGE)
              .map((child) => renderNode(child, depth + 1))}
            {entry.children.length > (folderLimits[entry.path] ?? FOLDER_PAGE) && (
              <button
                className="tree-row tree-more"
                style={{ paddingLeft: `${22 + depth * 14}px` }}
                onClick={() =>
                  setFolderLimits((prev) => ({
                    ...prev,
                    [entry.path]: (prev[entry.path] ?? FOLDER_PAGE) + FOLDER_PAGE * 5,
                  }))
                }
              >
                Show {(entry.children.length - (folderLimits[entry.path] ?? FOLDER_PAGE)).toLocaleString()} more…
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        minHeight: 0,
      }}
      onClick={() => setContextMenu(null)}
    >
      <div className="explorer-bar">
        <div className="explorer-filter">
          <Search size={14} />
          <input
            className="low-input"
            aria-label="Filter files"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter files"
          />
        </div>
        <MenuButton title="New" icon={<Plus size={17} />}>
          {(close) => {
            const make = (create: (dir: string) => void) => () => {
              close();
              create(activeFolder);
            };
            return (
              <>
                <MenuItem icon={<FilePlus size={15} />} onPick={make(onCreateNote)}>New note</MenuItem>
                <MenuItem icon={<FolderPlus size={15} />} onPick={make(onCreateFolder)}>New folder</MenuItem>
                <MenuItem icon={<LayoutGrid size={15} />} onPick={make(onCreateCanvas)}>New moodboard canvas</MenuItem>
                <MenuItem icon={<MapIcon size={15} />} onPick={make(onCreateMap)}>New map</MenuItem>
                <MenuItem icon={<KanbanSquare size={15} />} onPick={make(onCreateKanban)}>New kanban board</MenuItem>
                <MenuItem icon={<Sheet size={15} />} onPick={make(onCreateSheet)}>New sheet</MenuItem>
              </>
            );
          }}
        </MenuButton>
        <MenuButton title="Sort and folders" icon={<ArrowDownUp size={15} />} align="right">
          {(close) => (
            <>
              {SORTS.map(([mode, name]) => (
                <MenuItem
                  key={mode}
                  end={mode === sortMode ? <Check size={14} aria-label="In use" /> : undefined}
                  onPick={() => {
                    close();
                    onSortChange(mode);
                  }}
                >
                  {name}
                </MenuItem>
              ))}
              <div className="menu-sep" />
              <MenuItem icon={<ChevronsUpDown size={15} />} onPick={() => { close(); expandAll(); }}>Open all folders</MenuItem>
              <MenuItem icon={<ChevronsDownUp size={15} />} onPick={() => { close(); collapseAll(); }}>Close all folders</MenuItem>
            </>
          )}
        </MenuButton>
      </div>

      {/* Tree Scroll Area (also root drop zone) */}
      <div
        className={dropTargetPath === '__ROOT__' ? 'drop-target' : ''}
        style={{ flex: 1, overflowY: 'auto', paddingBottom: 18 }}
        onDragOver={(e) => {
          if (draggedPath) {
            e.preventDefault();
            setDropTargetPath('__ROOT__');
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          const source = e.dataTransfer.getData('text/osmium-path') || draggedPath;
          setDropTargetPath(null);
          setDraggedPath(null);
          if (source) {
            onMoveEntry(source, '');
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setContextMenu({ x: e.clientX, y: e.clientY, entry: null });
        }}
      >
        {displayTree.length === 0 ? (
          <div
            style={{
              padding: '24px 14px',
              textAlign: 'center',
              color: 'var(--text-muted)',
              fontSize: 13,
            }}
          >
            {filterText ? 'No matching files.' : 'Empty vault. Create your first note!'}
          </div>
        ) : (
          displayTree.slice(0, folderLimits[''] ?? FOLDER_PAGE * 2).map((entry) => renderNode(entry, 0))
        )}
      </div>

      {/* Context Menu */}
      {contextMenu &&
        createPortal(
          <div
            className="context-menu"
            style={{
              left: Math.min(contextMenu.x, window.innerWidth - 210),
              top: Math.max(8, Math.min(contextMenu.y, window.innerHeight - (contextMenu.entry ? 415 : 270))),
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {contextMenu.entry && contextMenu.entry.kind !== 'folder' && (
              <button
                className="context-menu-item"
                onClick={() => {
                  const path = contextMenu.entry!.path;
                  setContextMenu(null);
                  onOpenBeside(path);
                }}
              >
                <Columns2 size={14} /> Open on the Right
              </button>
            )}
            <button
              className="context-menu-item"
              onClick={() => {
                const targetDir =
                  contextMenu.entry?.kind === 'folder'
                    ? contextMenu.entry.path
                    : contextMenu.entry
                      ? getPosixDirname(contextMenu.entry.path)
                      : '';
                setContextMenu(null);
                onCreateNote(targetDir);
              }}
            >
              <FilePlus size={14} /> New Note
            </button>
            <button
              className="context-menu-item"
              onClick={() => {
                const targetDir =
                  contextMenu.entry?.kind === 'folder'
                    ? contextMenu.entry.path
                    : contextMenu.entry
                      ? getPosixDirname(contextMenu.entry.path)
                      : '';
                setContextMenu(null);
                onCreateFolder(targetDir);
              }}
            >
              <FolderPlus size={14} /> New Folder
            </button>
            <button
              className="context-menu-item"
              onClick={() => {
                const targetDir =
                  contextMenu.entry?.kind === 'folder'
                    ? contextMenu.entry.path
                    : contextMenu.entry
                      ? getPosixDirname(contextMenu.entry.path)
                      : '';
                setContextMenu(null);
                onCreateCanvas(targetDir);
              }}
            >
              <LayoutGrid size={14} /> New Moodboard Canvas
            </button>
            <button
              className="context-menu-item"
              onClick={() => {
                const targetDir =
                  contextMenu.entry?.kind === 'folder'
                    ? contextMenu.entry.path
                    : contextMenu.entry
                      ? getPosixDirname(contextMenu.entry.path)
                      : '';
                setContextMenu(null);
                onCreateMap(targetDir);
              }}
            >
              <MapIcon size={14} /> New Map
            </button>
            <button
              className="context-menu-item"
              onClick={() => {
                const targetDir =
                  contextMenu.entry?.kind === 'folder'
                    ? contextMenu.entry.path
                    : contextMenu.entry
                      ? getPosixDirname(contextMenu.entry.path)
                      : '';
                setContextMenu(null);
                onCreateKanban(targetDir);
              }}
            >
              <KanbanSquare size={14} /> New Kanban Board
            </button>
            <button
              className="context-menu-item"
              onClick={() => {
                const targetDir =
                  contextMenu.entry?.kind === 'folder'
                    ? contextMenu.entry.path
                    : contextMenu.entry
                      ? getPosixDirname(contextMenu.entry.path)
                      : '';
                setContextMenu(null);
                onCreateSheet(targetDir);
              }}
            >
              <Sheet size={14} /> New Sheet
            </button>

            {(!contextMenu.entry || contextMenu.entry.kind === 'markdown' || contextMenu.entry.kind === 'folder') && (
              <button
                className="context-menu-item"
                onClick={() => {
                  const target = contextMenu.entry?.path ?? '';
                  setContextMenu(null);
                  onExport(target);
                }}
              >
                <FileDown size={14} /> Export…
              </button>
            )}

            {contextMenu.entry && (
              <>
                <div
                  style={{
                    height: 1,
                    background: 'var(--border-subtle)',
                    margin: '4px 0',
                  }}
                />
                <button
                  className="context-menu-item"
                  onClick={() => {
                    const target = contextMenu.entry!;
                    setContextMenu(null);
                    onRenameRequest(target);
                  }}
                >
                  <Pencil size={14} /> Rename / Move
                </button>
                <button
                  className="context-menu-item"
                  onClick={() => {
                    const target = contextMenu.entry!;
                    setContextMenu(null);
                    onRevealEntry(target);
                  }}
                >
                  <FolderSearch size={14} /> Reveal in File Explorer
                </button>
                <button
                  className="context-menu-item danger"
                  onClick={() => {
                    const target = contextMenu.entry!;
                    setContextMenu(null);
                    onDeleteEntry(target);
                  }}
                >
                  <Trash2 size={14} /> Move to Trash
                </button>
              </>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
