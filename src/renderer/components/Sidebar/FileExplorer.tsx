import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FileImage,
  FileMusic,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  KanbanSquare,
  LayoutGrid,
  Pencil,
  Search,
  Trash2,
  FolderSearch,
} from 'lucide-react';
import type { SortMode, VaultEntry } from '../../../shared/types';
import { getPosixDirname } from '../../../shared/constants';

interface FileExplorerProps {
  tree: VaultEntry[];
  activePath: string | null;
  sortMode: SortMode;
  onSortChange: (mode: SortMode) => void;
  onOpenFile: (path: string) => void;
  onCreateNote: (folderPath: string) => void;
  onCreateFolder: (folderPath: string) => void;
  onCreateCanvas: (folderPath: string) => void;
  onCreateKanban: (folderPath: string) => void;
  onRenameRequest: (entry: VaultEntry) => void;
  onMoveEntry: (oldPath: string, targetFolder: string) => void;
  onDeleteEntry: (entry: VaultEntry) => void;
  onRevealEntry: (entry: VaultEntry) => void;
}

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
  onCreateNote,
  onCreateFolder,
  onCreateCanvas,
  onCreateKanban,
  onRenameRequest,
  onMoveEntry,
  onDeleteEntry,
  onRevealEntry,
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

  const renderIcon = (entry: VaultEntry, isOpen: boolean) => {
    if (entry.kind === 'folder') {
      return isOpen ? (
        <FolderOpen size={14} color="var(--text-secondary)" />
      ) : (
        <Folder size={14} color="var(--text-secondary)" />
      );
    }
    if (entry.kind === 'canvas') {
      return <LayoutGrid size={14} color="var(--accent-amber)" />;
    }
    if (entry.kind === 'kanban') {
      return <KanbanSquare size={14} color="var(--accent-plum)" />;
    }
    if (entry.kind === 'attachment') {
      if (entry.attachmentCategory === 'image') {
        return <FileImage size={14} color="var(--accent-sage)" />;
      }
      if (entry.attachmentCategory === 'audio') {
        return <FileMusic size={14} color="var(--accent-plum)" />;
      }
      return <FileText size={14} color="var(--text-secondary)" />;
    }
    return <FileText size={14} color="var(--accent-blue)" />;
  };

  const renderNode = (entry: VaultEntry, depth: number): React.ReactNode => {
    const isFolder = entry.kind === 'folder';
    const isExpanded = filterText.trim() ? true : expandedFolders.has(entry.path);
    const isActive = activePath === entry.path;
    const isDrop = dropTargetPath === entry.path;

    return (
      <div key={entry.path}>
        <div
          className={`tree-row ${isActive ? 'active' : ''} ${isDrop ? 'drop-target' : ''}`}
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
          ) : (
            <span style={{ width: 13, display: 'inline-block' }} />
          )}
          {renderIcon(entry, isExpanded)}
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
          {entry.kind === 'canvas' && (
            <span style={{ fontSize: 10, color: 'var(--accent-amber)', opacity: 0.75 }}>canvas</span>
          )}
          {entry.kind === 'kanban' && (
            <span style={{ fontSize: 10, color: 'var(--accent-plum)', opacity: 0.75 }}>kanban</span>
          )}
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
      {/* Explorer Toolbar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          padding: '8px 8px 6px',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <button className="icon-btn" title="New Note" onClick={() => onCreateNote(activeFolder)}>
          <FilePlus size={15} />
        </button>
        <button
          className="icon-btn"
          title="New Folder"
          onClick={() => onCreateFolder(activeFolder)}
        >
          <FolderPlus size={15} />
        </button>
        <button
          className="icon-btn"
          title="New Moodboard Canvas"
          onClick={() => onCreateCanvas(activeFolder)}
        >
          <LayoutGrid size={15} />
        </button>
        <button
          className="icon-btn"
          title="New Kanban Board"
          onClick={() => onCreateKanban(activeFolder)}
        >
          <KanbanSquare size={15} />
        </button>
        <div style={{ flex: 1 }} />
        <select
          className="low-input"
          value={sortMode}
          onChange={(e) => onSortChange(e.target.value as SortMode)}
          title="Sort files"
          style={{ padding: '2px 6px', fontSize: 11.5 }}
        >
          <option value="name-asc">Name A–Z</option>
          <option value="name-desc">Name Z–A</option>
          <option value="modified-desc">Modified ↓</option>
          <option value="modified-asc">Modified ↑</option>
          <option value="created-desc">Created ↓</option>
          <option value="created-asc">Created ↑</option>
        </select>
        <button className="icon-btn" title="Expand all folders" onClick={expandAll}>
          <ChevronsUpDown size={14} />
        </button>
        <button className="icon-btn" title="Collapse all folders" onClick={collapseAll}>
          <ChevronsDownUp size={14} />
        </button>
      </div>

      {/* Quick Filter */}
      <div style={{ padding: '6px 8px' }}>
        <div
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <Search
            size={13}
            color="var(--text-muted)"
            style={{ position: 'absolute', left: 8, pointerEvents: 'none' }}
          />
          <input
            className="low-input"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter files..."
            style={{ width: '100%', paddingLeft: 26, fontSize: 12 }}
          />
        </div>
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
              fontSize: 12.5,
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
              top: Math.min(contextMenu.y, window.innerHeight - 230),
            }}
            onClick={(e) => e.stopPropagation()}
          >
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
                onCreateKanban(targetDir);
              }}
            >
              <KanbanSquare size={14} /> New Kanban Board
            </button>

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
