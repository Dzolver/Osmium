import { handleTagChipClick } from '../../tags/tagEvents';
import React, { useMemo } from 'react';
import type { ParsedNote, VaultEntry } from '../../../shared/types';
import { renderMarkdownToHtml } from './markdownRender';

interface ReadingViewProps {
  content: string;
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  editorZoom: number;
  onZoomDelta?: (delta: number) => void;
  onNavigateLink: (target: string, heading?: string) => void;
}

export const ReadingView: React.FC<ReadingViewProps> = ({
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

  return (
    <div
      onWheel={(e) => {
        if ((e.ctrlKey || e.metaKey) && onZoomDelta) {
          e.preventDefault();
          onZoomDelta(e.deltaY < 0 ? 0.1 : -0.1);
        }
      }}
      style={{
        flex: 1,
        overflowY: 'auto',
        padding: '24px 48px 64px',
        background: 'var(--bg-editor)',
      }}
    >
      <div
        className="markdown-reading"
        style={{
          maxWidth: 820,
          margin: '0 auto',
          fontSize: `${Math.round(15 * editorZoom * 10) / 10}px`,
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
