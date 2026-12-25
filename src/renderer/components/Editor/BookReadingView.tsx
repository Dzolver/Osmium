import { handleTagChipClick } from '../../tags/tagEvents';
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ParsedNote, VaultEntry } from '../../../shared/types';
import { paginateMarkdownNote } from './bookPagination';
import { renderMarkdownToHtml } from './markdownRender';

interface BookReadingViewProps {
  notePath: string;
  content: string;
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  editorZoom: number;
  onZoomDelta?: (delta: number) => void;
  onNavigateLink: (target: string, heading?: string) => void;
}

export const BookReadingView: React.FC<BookReadingViewProps> = ({
  notePath,
  content,
  entries,
  notes,
  editorZoom,
  onZoomDelta,
  onNavigateLink,
}) => {
  const pages = useMemo(() => paginateMarkdownNote(content), [content]);
  const totalSpreads = Math.max(1, Math.ceil(pages.length / 2));
  const [spreadIndex, setSpreadIndex] = useState(0);

  useEffect(() => {
    setSpreadIndex(0);
  }, [notePath]);

  useEffect(() => {
    if (spreadIndex >= totalSpreads) {
      setSpreadIndex(Math.max(0, totalSpreads - 1));
    }
  }, [totalSpreads, spreadIndex]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'ArrowRight') {
        setSpreadIndex((i) => Math.min(totalSpreads - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setSpreadIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [totalSpreads]);

  const leftPageIdx = spreadIndex * 2;
  const rightPageIdx = spreadIndex * 2 + 1;

  const leftHtml = useMemo(
    () => renderMarkdownToHtml(pages[leftPageIdx] ?? '', entries, notes),
    [pages, leftPageIdx, entries, notes]
  );

  const rightHtml = useMemo(
    () =>
      rightPageIdx < pages.length
        ? renderMarkdownToHtml(pages[rightPageIdx] ?? '', entries, notes)
        : '',
    [pages, rightPageIdx, entries, notes]
  );

  const handleLinkClick = (e: React.MouseEvent) => {
    if (handleTagChipClick(e)) return;
    const anchor = (e.target as HTMLElement).closest('a.wikilink');
    if (anchor) {
      e.preventDefault();
      const target = anchor.getAttribute('data-target');
      const heading = anchor.getAttribute('data-heading') || undefined;
      if (target) onNavigateLink(target, heading);
    }
  };

  const fontSizePx = `calc(var(--ts-body-size, 16px) * ${Math.round(editorZoom * 95) / 100})`;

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
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--bg-primary)',
        padding: '18px 24px 14px',
        overflow: 'hidden',
      }}
    >
      {/* Book Spread Container */}
      <div className="osmium-book-spread" onClick={handleLinkClick}>
        {/* Left Page */}
        <div className="osmium-book-page osmium-book-page-left">
          <div
            className="markdown-reading osmium-book-page-body"
            style={{ fontSize: fontSizePx }}
            dangerouslySetInnerHTML={{ __html: leftHtml }}
          />
          <div className="osmium-book-page-footer">
            <span>{leftPageIdx + 1}</span>
          </div>
        </div>

        {/* Center Spine */}
        <div className="osmium-book-spine" />

        {/* Right Page */}
        <div className="osmium-book-page osmium-book-page-right">
          {rightPageIdx < pages.length ? (
            <>
              <div
                className="markdown-reading osmium-book-page-body"
                style={{ fontSize: fontSizePx }}
                dangerouslySetInnerHTML={{ __html: rightHtml }}
              />
              <div className="osmium-book-page-footer" style={{ justifyContent: 'flex-end' }}>
                <span>{rightPageIdx + 1}</span>
              </div>
            </>
          ) : (
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--text-muted)',
                fontSize: 12,
                fontStyle: 'italic',
              }}
            >
              End of note
            </div>
          )}
        </div>
      </div>

      {/* Book Pagination Controls */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 14,
          paddingTop: 12,
        }}
      >
        <button
          className="low-btn"
          disabled={spreadIndex <= 0}
          style={{ opacity: spreadIndex <= 0 ? 0.45 : 1 }}
          onClick={() => setSpreadIndex((i) => Math.max(0, i - 1))}
        >
          <ChevronLeft size={14} /> Previous Pages
        </button>

        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          Pages {leftPageIdx + 1}
          {rightPageIdx < pages.length ? `–${rightPageIdx + 1}` : ''} of {pages.length}
        </span>

        <button
          className="low-btn"
          disabled={spreadIndex >= totalSpreads - 1}
          style={{ opacity: spreadIndex >= totalSpreads - 1 ? 0.45 : 1 }}
          onClick={() => setSpreadIndex((i) => Math.min(totalSpreads - 1, i + 1))}
        >
          Next Pages <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
};
