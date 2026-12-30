import { handleTagChipClick } from '../../tags/tagEvents';
import React, { useLayoutEffect, useMemo, useRef } from 'react';
import type { ParsedNote, VaultEntry } from '../../../shared/types';
import { mountLists } from '../../autolist/listPanel';
import { mountCode } from '../../code/mountCode';
import { mountSheetPanels } from '../../sheet/mountPanels';
import { renderMarkdownToHtml } from './markdownRender';

interface ReadingViewProps {
  notePath: string;
  content: string;
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  editorZoom: number;
  onZoomDelta?: (delta: number) => void;
  onNavigateLink: (target: string, heading?: string) => void;
}

export const ReadingView: React.FC<ReadingViewProps> = ({
  notePath,
  content,
  entries,
  notes,
  editorZoom,
  onZoomDelta,
  onNavigateLink,
}) => {
  const renderedHtml = useMemo(
    () => renderMarkdownToHtml(content, entries, notes),
    [content, entries, notes]
  );
  const body = useRef<HTMLDivElement>(null);
  const navigate = useRef(onNavigateLink);
  navigate.current = onNavigateLink;
  useLayoutEffect(() => {
    const end = mountLists(body.current!, notePath, (p) => navigate.current(p));
    mountCode(body.current!);
    return end;
  }, [renderedHtml, notePath]);
  useLayoutEffect(() => mountSheetPanels(body.current!, notePath, (p) => navigate.current(p)), [renderedHtml, notePath]);

  return (
    <div
      className="note-page"
      onWheel={(e) => {
        if ((e.ctrlKey || e.metaKey) && onZoomDelta) {
          e.preventDefault();
          onZoomDelta(e.deltaY < 0 ? 0.1 : -0.1);
        }
      }}
      style={{
        flex: 1,
        overflowY: 'auto',
        padding: 'var(--note-top, 32px) var(--note-right, 32px) var(--note-bottom, 64px) var(--note-left, 32px)',
        background: 'var(--bg-editor)',
      }}
    >
      <div
        ref={body}
        className="markdown-reading"
        style={{
          maxWidth: 'var(--note-width, 700px)',
          margin: '0 auto',
          fontSize: `calc(var(--ts-body-size, 16px) * ${editorZoom})`,
        }}
        onClick={(e) => {
          if (handleTagChipClick(e)) return;
          const anchor = (e.target as HTMLElement).closest('a.wikilink');
          if (anchor) {
            e.preventDefault();
            const target = anchor.getAttribute('data-target');
            const heading = anchor.getAttribute('data-heading') || undefined;
            if (target) onNavigateLink(target, heading);
          }
        }}
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
      />
    </div>
  );
};
