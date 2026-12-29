import React, { useMemo, useSyncExternalStore } from 'react';
import { ExternalLink, Pin } from 'lucide-react';
import { stripMdExtension } from '../../shared/constants';
import type { ParsedNote, VaultEntry } from '../../shared/types';
import { createTargetResolver, renderMarkdownToHtml } from '../components/Editor/markdownRender';
import { references } from './references';

const CHIPS = 40;

/** The note whose name the cursor is on, and what it is connected to (0.33). */
export const ReferencePanel: React.FC<{
  activePath: string | null;
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  /** Changes whenever a note was saved. */
  refreshToken: number;
  onOpenNote: (path: string) => void;
  renderGraph: (path: string) => React.ReactNode;
}> = ({ activePath, entries, notes, refreshToken, onOpenNote, renderGraph }) => {
  useSyncExternalStore(references.subscribe, references.getVersion);
  const shown = references.shown && notes[references.shown] ? references.shown : null;
  const names = references.inText.path === activePath ? references.inText.names.filter((p) => notes[p]) : [];
  return (
    <div className="ref-panel">
      {names.length > 0 && (
        <div className="ref-names" role="group" aria-label="Notes named in this text">
          {names.slice(0, CHIPS).map((p) => (
            <button key={p} type="button" aria-pressed={p === shown} onClick={() => references.show(p, references.pinned)}>
              {notes[p].title}
            </button>
          ))}
          {names.length > CHIPS && <span>and {names.length - CHIPS} more</span>}
        </div>
      )}
      {shown ? (
        <>
          <div className="ref-head">
            <h3>{notes[shown].title}</h3>
            <button type="button" className={`icon-btn${references.pinned ? ' active' : ''}`} aria-pressed={references.pinned} title={references.pinned ? 'Follow the cursor again' : 'Keep this note here'} aria-label="Keep this note here" onClick={() => references.setPinned(!references.pinned)}>
              <Pin size={14} />
            </button>
            <button type="button" className="icon-btn" title="Open the note" aria-label="Open the note" onClick={() => onOpenNote(shown)}>
              <ExternalLink size={14} />
            </button>
          </div>
          <Preview key={shown} path={shown} entries={entries} notes={notes} refreshToken={refreshToken} />
          <div className="ref-graph">{renderGraph(shown)}</div>
        </>
      ) : (
        <p className="links-empty">Write the name of a note, or put the cursor on one. The note and its connections show up here.</p>
      )}
      <label className="ref-mark">
        <input type="checkbox" checked={references.mark} onChange={(e) => references.setMark(e.target.checked)} />
        Underline names in chapters
      </label>
    </div>
  );
};

const Preview: React.FC<{ path: string; entries: VaultEntry[]; notes: Record<string, ParsedNote>; refreshToken: number }> = ({ path, entries, notes, refreshToken }) => {
  const [text, setText] = React.useState<string | null>(null);
  React.useEffect(() => {
    let over = false;
    window.osmium.readFile(path).then((t) => !over && setText(t.length > 12_000 ? `${t.slice(0, 12_000).replace(/\n[^\n]*$/, '')}\n\n…` : t), () => !over && setText(''));
    return () => {
      over = true;
    };
  }, [path, refreshToken]);
  // The title is above already.
  const html = useMemo(() => (text === null ? '' : renderMarkdownToHtml(text.replace(/^((?:---\n[\s\S]*?\n---\n)?\s*)# .*\n/, '$1'), entries, notes)), [text, entries, notes]);
  if (text === null) return <div className="ref-note" />;
  /** Links lead on inside the panel, so the chapter stays open. */
  const follow = (e: React.MouseEvent) => {
    const link = (e.target as HTMLElement).closest<HTMLElement>('a');
    if (!link) return;
    e.preventDefault();
    const to = link.dataset.target ? createTargetResolver(entries)(link.dataset.target) : null;
    if (to?.kind === 'markdown') references.show(to.path, references.pinned);
  };
  return html.trim() ? <div className="ref-note markdown-reading" onClick={follow} aria-label={stripMdExtension(path)} dangerouslySetInnerHTML={{ __html: html }} /> : <p className="links-empty">This note is still empty.</p>;
};
