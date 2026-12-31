import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ParsedNote, VaultEntry } from '../../../shared/types';
import { paperVars, pxPerMm } from '../../../shared/book/page';
import type { BookLayout } from '../../../shared/book/paper';
import { handleTagChipClick } from '../../tags/tagEvents';
import { mountLists } from '../../autolist/listPanel';
import { mountCode } from '../../code/mountCode';
import { mountSheetPanels } from '../../sheet/mountPanels';
import { renderMarkdownToHtml } from './markdownRender';

interface BookReadingViewProps {
  notePath: string;
  content: string;
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  /** The paper; its proportions are kept, and both pages always fit in the pane. */
  layout: BookLayout;
  /** Number and title above the first page of a chapter. */
  chapter?: { number: number; title: string } | null;
  onNavigateLink: (target: string, heading?: string) => void;
}

/**
 * Two pages side by side, as in the finished book (0.40: on the book's own paper). The text is one
 * row of columns, each as large as the space between the margins of a page, so the browser breaks
 * the pages; the window shows two of them.
 */
export const BookReadingView: React.FC<BookReadingViewProps> = ({ notePath, content, entries, notes, layout, chapter, onNavigateLink }) => {
  const html = useMemo(() => renderMarkdownToHtml(content, entries, notes), [content, entries, notes]);
  const stage = useRef<HTMLDivElement>(null);
  const flow = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const [pages, setPages] = useState(1);
  const [left, setLeft] = useState(0);
  useEffect(() => setLeft(0), [notePath]);
  const at = Math.min(left, Math.max(0, Math.ceil(pages / 2) * 2 - 2));
  const turn = (by: number) => setLeft(Math.min(Math.max(0, at + by), Math.max(0, Math.ceil(pages / 2) * 2 - 2)));

  // Always laid out at the same size and then scaled, so that a page holds the same lines in every window.
  const mm = pxPerMm(layout);
  const [w, h] = [layout.w * mm, layout.h * mm];
  useLayoutEffect(() => {
    const el = stage.current!;
    const fit = () => setScale(Math.min((el.clientWidth - 32) / (2 * w), (el.clientHeight - 24) / h));
    fit();
    const size = new ResizeObserver(fit);
    size.observe(el);
    return () => size.disconnect();
  }, [w, h]);

  const latest = useRef(onNavigateLink);
  latest.current = onNavigateLink;
  useLayoutEffect(() => {
    const el = flow.current!;
    const go = (p: string) => latest.current(p);
    const endLists = mountLists(el, notePath, go);
    mountCode(el);
    const endSheets = mountSheetPanels(el, notePath, go);
    return () => {
      endLists?.();
      endSheets?.();
    };
  }, [html, notePath]);
  useLayoutEffect(() => {
    const el = flow.current!;
    const count = () => {
      // As far as the last thing in it reaches.
      const step = layout.w * mm;
      const zero = el.getBoundingClientRect().left;
      const real = el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1;
      const range = document.createRange();
      range.selectNodeContents(el);
      let far = 0;
      for (const r of range.getClientRects()) if (r.width || r.height) far = Math.max(far, (r.left - zero) / real);
      setPages(Math.max(1, Math.floor(far / step + 0.02) + 1));
    };
    count();
    const size = new ResizeObserver(count);
    for (const c of el.children) size.observe(c);
    el.addEventListener('load', count, true);
    document.fonts.addEventListener('loadingdone', count);
    return () => {
      size.disconnect();
      el.removeEventListener('load', count, true);
      document.fonts.removeEventListener('loadingdone', count);
    };
  }, [html, layout, scale > 0, chapter?.title]);

  const turnRef = useRef(turn);
  turnRef.current = turn;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName) || t?.isContentEditable || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') turnRef.current(2);
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') turnRef.current(-2);
      else if (e.key === 'Home') turnRef.current(-1e6);
      else if (e.key === 'End') turnRef.current(1e6);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const wheel = useRef(0);

  return (
    <>
      <div
        ref={stage}
        className="spread-stage"
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) return;
          wheel.current = Math.sign(wheel.current) === Math.sign(e.deltaY) ? wheel.current + e.deltaY : e.deltaY;
          if (Math.abs(wheel.current) < 60) return;
          turn(wheel.current > 0 ? 2 : -2);
          wheel.current = 0;
        }}
      >
        <div className="spread" style={{ '--mm': `${mm}px`, ...paperVars(layout), transform: `scale(${scale || 0.01})`, margin: `${((scale - 1) * h) / 2}px ${(scale - 1) * w}px` } as React.CSSProperties}>
          <div className="leaf left" data-page={at + 1} />
          <div className="leaf right" data-page={at + 1 < pages ? at + 2 : ''} />
          <div className="spread-window">
            <div
              ref={flow}
              className="markdown-reading spread-flow"
              style={{ transform: `translateX(${-at * w}px)` }}
              onClick={(e) => {
                if (handleTagChipClick(e)) return;
                const a = (e.target as HTMLElement).closest('a.wikilink');
                const target = a?.getAttribute('data-target');
                if (!a) return;
                e.preventDefault();
                if (target) onNavigateLink(target, a.getAttribute('data-heading') || undefined);
              }}
            >
              {chapter && (
                <div className="spread-head">
                  <span className="chapter-number">Chapter {chapter.number}</span>
                  {chapter.title && <b>{chapter.title}</b>}
                </div>
              )}
              <div className="spread-text" dangerouslySetInnerHTML={{ __html: html }} />
            </div>
          </div>
        </div>
      </div>
      <div className="spread-bar">
        <button className="low-btn" aria-label="Previous pages" disabled={at <= 0} onClick={() => turn(-2)}><ChevronLeft size={14} /> <span>Previous pages</span></button>
        <span>{at + 1 < pages ? `Pages ${at + 1} and ${at + 2}` : `Page ${at + 1}`} of {pages}</span>
        <button className="low-btn" aria-label="Next pages" disabled={at + 2 >= pages} onClick={() => turn(2)}><span>Next pages</span> <ChevronRight size={14} /></button>
      </div>
    </>
  );
};
