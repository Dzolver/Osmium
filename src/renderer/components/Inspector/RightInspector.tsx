import React, { useEffect, useMemo, useState } from 'react';
import type {
  GraphNode,
  GraphSettings,
  ParsedNote,
  ResolvedLink,
  ThemeColors,
  UnlinkedMention,
  VaultEntry,
} from '../../../shared/types';
import { GraphView } from '../Graph/GraphView';
import { ReferencePanel } from '../../book/ReferencePanel';

interface RightInspectorProps {
  activeNotePath: string | null;
  activeNote?: ParsedNote;
  entries: VaultEntry[];
  allTags: Array<{ tag: string; count: number }>;
  notes: Record<string, ParsedNote>;
  themeColors: ThemeColors;
  hoverPreviewEnabled?: boolean;
  backlinks: ResolvedLink[];
  outgoingLinks: ResolvedLink[];
  graphSettings: GraphSettings;
  refreshToken: number;
  onUpdateGraphSettings: (next: GraphSettings) => void;
  onOpenNote: (path: string, line?: number) => void;
  onNavigateLink: (target: string, heading?: string) => void;
  onLinkUnlinkedMention: (mention: UnlinkedMention) => void;
  onSelectGraphNode: (node: GraphNode) => void;
  onOpenFullGraph: () => void;
  /** A chapter of a book is open: its references come first (0.33). */
  writing?: boolean;
}

type InspectorTab = 'reference' | 'links' | 'local-graph' | 'outline';

export const RightInspector: React.FC<RightInspectorProps> = ({
  activeNotePath,
  activeNote,
  entries,
  allTags,
  notes,
  themeColors,
  hoverPreviewEnabled = true,
  backlinks,
  outgoingLinks,
  graphSettings,
  refreshToken,
  onUpdateGraphSettings,
  onOpenNote,
  onNavigateLink,
  onLinkUnlinkedMention,
  onSelectGraphNode,
  onOpenFullGraph,
  writing = false,
}) => {
  const [tab, setTab] = useState<InspectorTab>(writing ? 'reference' : 'links');
  useEffect(() => {
    if (writing) setTab('reference');
  }, [writing]);
  // Every name shows in the small graph of the Reference tab.
  const smallGraph = useMemo(() => ({ ...graphSettings, textFadeThreshold: 0 }), [graphSettings]);
  const [unlinked, setUnlinked] = useState<UnlinkedMention[]>([]);

  useEffect(() => {
    let cancelled = false;
    if (!activeNotePath || !activeNotePath.toLowerCase().endsWith('.md')) {
      setUnlinked([]);
      return;
    }
    window.osmium
      .getUnlinkedMentions(activeNotePath)
      .then((res) => {
        if (!cancelled) setUnlinked(res);
      })
      .catch(() => {
        if (!cancelled) setUnlinked([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeNotePath, refreshToken]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div className="sidebar-tabs">
        <button className={`sidebar-tab ${tab === 'reference' ? 'active' : ''}`} onClick={() => setTab('reference')} title="The note whose name the cursor is on">
          Reference
        </button>
        <button
          className={`sidebar-tab ${tab === 'links' ? 'active' : ''}`}
          onClick={() => setTab('links')}
          title="Backlinks & Outgoing"
        >
          Links
        </button>
        <button
          className={`sidebar-tab ${tab === 'local-graph' ? 'active' : ''}`}
          onClick={() => setTab('local-graph')}
          title="Local Graph"
        >
          Graph
        </button>
        <button
          className={`sidebar-tab ${tab === 'outline' ? 'active' : ''}`}
          onClick={() => setTab('outline')}
          title="Heading Outline"
        >
          Outline
        </button>
      </div>

      {tab === 'reference' && (
        <ReferencePanel
          activePath={activeNotePath}
          entries={entries}
          notes={notes}
          refreshToken={refreshToken}
          onOpenNote={(p) => onOpenNote(p)}
          renderGraph={(p) => (
            <GraphView
              settings={smallGraph}
              activeNotePath={p}
              entries={entries}
              allTags={allTags}
              notes={notes}
              themeColors={themeColors}
              hoverPreviewEnabled={hoverPreviewEnabled}
              isLocal
              compact
              startZoom={0.72}
              refreshToken={refreshToken}
              onUpdateSettings={onUpdateGraphSettings}
              onSelectNode={onSelectGraphNode}
            />
          )}
        />
      )}
      {tab === 'local-graph' && (
        <GraphView
          settings={graphSettings}
          activeNotePath={activeNotePath}
          entries={entries}
          allTags={allTags}
          notes={notes}
          themeColors={themeColors}
          hoverPreviewEnabled={hoverPreviewEnabled}
          isLocal
          compact
          refreshToken={refreshToken}
          onUpdateSettings={onUpdateGraphSettings}
          onSelectNode={onSelectGraphNode}
          onOpenFullGraph={onOpenFullGraph}
        />
      )}

      {tab === 'links' &&
        (!activeNote ? (
          <div className="links-panel">
            <div className="links-empty">Open a note to see what links to it.</div>
          </div>
        ) : (
          <div className="links-panel">
            <section>
              <h3 className="links-head">
                Backlinks <span>{backlinks.length}</span>
              </h3>
              {backlinks.length === 0 && <div className="links-empty">No notes link here yet.</div>}
              {backlinks.map((bl, idx) => (
                <button
                  key={`${bl.sourcePath}-${bl.line}-${idx}`}
                  className="links-item backlink-item"
                  data-peek-path={bl.sourcePath}
                  onClick={() => onOpenNote(bl.sourcePath, bl.line)}
                >
                  <b>{bl.sourcePath.split('/').pop()?.replace(/\.md$/i, '')}</b>
                  <span>{bl.snippet}</span>
                </button>
              ))}
            </section>

            <section>
              <h3 className="links-head">
                Outgoing links <span>{outgoingLinks.length}</span>
              </h3>
              {outgoingLinks.length === 0 && <div className="links-empty">This note links to nothing yet.</div>}
              {outgoingLinks.map((ol, idx) => (
                <button
                  key={`${ol.targetPath}-${ol.line}-${idx}`}
                  className={`links-item ${ol.isResolved ? '' : 'missing'}`}
                  data-peek-path={ol.isResolved ? ol.targetPath : undefined}
                  onClick={() => onNavigateLink(ol.targetName, ol.heading)}
                >
                  <b>{ol.targetName}</b>
                  <span>{ol.isResolved ? `Line ${ol.line}` : 'No such note yet. Click to create it.'}</span>
                </button>
              ))}
            </section>

            <section>
              <h3 className="links-head">
                Unlinked mentions <span>{unlinked.length}</span>
              </h3>
              {unlinked.length === 0 && <div className="links-empty">No other note names this one without a link.</div>}
              {unlinked.map((u, idx) => (
                <div className="links-row" key={`${u.sourcePath}-${u.startOffset}-${idx}`}>
                  <button className="links-item" data-peek-path={u.sourcePath} onClick={() => onOpenNote(u.sourcePath, u.line)}>
                    <b>{u.sourceTitle}</b>
                    <span>{u.snippet}</span>
                  </button>
                  <button className="low-btn" title="Turn this mention into a link" onClick={() => onLinkUnlinkedMention(u)}>
                    Link
                  </button>
                </div>
              ))}
            </section>
          </div>
        ))}

      {tab === 'outline' && (
        <div style={{ flex: 1, overflowY: 'auto', padding: 10 }}>
          {!activeNote ? (
            <div style={{ padding: 12, color: 'var(--text-muted)', fontSize: 13 }}>
              Open a note to view its heading outline.
            </div>
          ) : activeNote.headings.length === 0 ? (
            <div style={{ padding: 12, color: 'var(--text-muted)', fontSize: 13 }}>
              No headings in this note.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {activeNote.headings.map((h, idx) => (
                <button
                  key={`${h.slug}-${idx}`}
                  className="tree-row"
                  style={{
                    margin: 0,
                    paddingLeft: `${8 + (h.level - 1) * 12}px`,
                    fontSize: 13,
                  }}
                  onClick={() => onOpenNote(activeNote.path, h.line)}
                >
                  <span style={{ color: 'var(--text-muted)', fontSize: 11, marginRight: 4 }}>
                    H{h.level}
                  </span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {h.text}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
