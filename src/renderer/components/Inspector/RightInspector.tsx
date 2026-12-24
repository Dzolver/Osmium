import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  GitFork,
  Link2,
  ListTree,
  PlusCircle,
} from 'lucide-react';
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
}

type InspectorTab = 'links' | 'local-graph' | 'outline';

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
}) => {
  const [tab, setTab] = useState<InspectorTab>('links');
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
        <button
          className={`sidebar-tab ${tab === 'links' ? 'active' : ''}`}
          onClick={() => setTab('links')}
          title="Backlinks & Outgoing"
        >
          <ArrowLeftRight size={13} /> Links
        </button>
        <button
          className={`sidebar-tab ${tab === 'local-graph' ? 'active' : ''}`}
          onClick={() => setTab('local-graph')}
          title="Local Graph"
        >
          <GitFork size={13} /> Graph
        </button>
        <button
          className={`sidebar-tab ${tab === 'outline' ? 'active' : ''}`}
          onClick={() => setTab('outline')}
          title="Heading Outline"
        >
          <ListTree size={13} /> Outline
        </button>
      </div>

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

      {tab === 'links' && (
        <div style={{ flex: 1, overflowY: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 16 }}>
          {!activeNote ? (
            <div style={{ padding: 12, color: 'var(--text-muted)', fontSize: 12.5 }}>
              Select a Markdown note to inspect its backlinks and outgoing links.
            </div>
          ) : (
            <>
              {/* Linked Backlinks */}
              <section>
                <div
                  style={{
                    fontSize: 11,
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    color: 'var(--text-muted)',
                    marginBottom: 6,
                    display: 'flex',
                    justifyContent: 'space-between',
                  }}
                >
                  <span>Backlinks</span>
                  <span>{backlinks.length}</span>
                </div>
                {backlinks.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '4px 0' }}>
                    No notes link here yet.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {backlinks.map((bl, idx) => (
                      <div
                        key={`${bl.sourcePath}-${bl.line}-${idx}`}
                        onClick={() => onOpenNote(bl.sourcePath, bl.line)}
                        style={{
                          padding: '7px 9px',
                          background: 'var(--bg-surface)',
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-sm)',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--accent-teal)' }}>
                          {bl.sourcePath.split('/').pop()?.replace(/\.md$/i, '')}
                        </div>
                        <div
                          style={{
                            fontSize: 11.5,
                            color: 'var(--text-secondary)',
                            marginTop: 3,
                            lineHeight: 1.4,
                          }}
                        >
                          <span style={{ color: 'var(--text-muted)', marginRight: 5 }}>L{bl.line}</span>
                          {bl.snippet}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Unlinked Mentions */}
              <section>
                <div
                  style={{
                    fontSize: 11,
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    color: 'var(--text-muted)',
                    marginBottom: 6,
                    display: 'flex',
                    justifyContent: 'space-between',
                  }}
                >
                  <span>Unlinked Mentions</span>
                  <span>{unlinked.length}</span>
                </div>
                {unlinked.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    No unlinked mentions found.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {unlinked.map((u, idx) => (
                      <div
                        key={`${u.sourcePath}-${u.startOffset}-${idx}`}
                        style={{
                          padding: '7px 9px',
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-sm)',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 6,
                          }}
                        >
                          <span
                            style={{ fontSize: 12.5, fontWeight: 500, cursor: 'pointer' }}
                            onClick={() => onOpenNote(u.sourcePath, u.line)}
                          >
                            {u.sourceTitle}
                          </span>
                          <button
                            className="low-btn"
                            style={{ padding: '2px 7px', fontSize: 11 }}
                            onClick={() => onLinkUnlinkedMention(u)}
                          >
                            <PlusCircle size={11} /> Link
                          </button>
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 3 }}>
                          {u.snippet}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Outgoing Links */}
              <section>
                <div
                  style={{
                    fontSize: 11,
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    color: 'var(--text-muted)',
                    marginBottom: 6,
                    display: 'flex',
                    justifyContent: 'space-between',
                  }}
                >
                  <span>Outgoing Links</span>
                  <span>{outgoingLinks.length}</span>
                </div>
                {outgoingLinks.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    No outgoing links in this note.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {outgoingLinks.map((ol, idx) => (
                      <button
                        key={`${ol.targetPath}-${ol.line}-${idx}`}
                        className="tree-row"
                        style={{ margin: 0, justifyContent: 'space-between' }}
                        onClick={() => onNavigateLink(ol.targetName, ol.heading)}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                          <Link2
                            size={12}
                            color={ol.isResolved ? 'var(--accent-teal)' : 'var(--accent-amber)'}
                          />
                          <span
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              color: ol.isResolved ? 'var(--text-primary)' : 'var(--accent-amber)',
                            }}
                          >
                            {ol.targetName}
                          </span>
                        </span>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {ol.isResolved ? `L${ol.line}` : 'missing'}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {tab === 'outline' && (
        <div style={{ flex: 1, overflowY: 'auto', padding: 10 }}>
          {!activeNote ? (
            <div style={{ padding: 12, color: 'var(--text-muted)', fontSize: 12.5 }}>
              Open a note to view its heading outline.
            </div>
          ) : activeNote.headings.length === 0 ? (
            <div style={{ padding: 12, color: 'var(--text-muted)', fontSize: 12.5 }}>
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
                    fontSize: 12.5,
                  }}
                  onClick={() => onOpenNote(activeNote.path, h.line)}
                >
                  <span style={{ color: 'var(--text-muted)', fontSize: 10.5, marginRight: 4 }}>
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
