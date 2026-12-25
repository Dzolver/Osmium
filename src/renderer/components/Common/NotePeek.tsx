import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { stripMdExtension, getPosixBasename, getPosixDirname } from '../../../shared/constants';
import type { ParsedNote, ResolvedLink, VaultEntry } from '../../../shared/types';

interface Props {
  entries: VaultEntry[];
  notes: Record<string, ParsedNote>;
  backlinks: Record<string, ResolvedLink[]>;
}

const DELAY = 320;
/** Links in the editor, in reading views, and rows elsewhere that name a note's path. */
const LINKS = '[data-peek-path], .cm-wikilink[data-osmium-target], a.wikilink[data-target]';

function finder(entries: VaultEntry[]): (target: string) => string | null {
  const byPath = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const e of entries) {
    if (e.kind !== 'markdown') continue;
    byPath.set(e.path.toLowerCase(), e.path);
    byName.set(stripMdExtension(e.name).toLowerCase(), e.path);
  }
  return (target) => {
    const t = target.trim().toLowerCase();
    return byPath.get(t) ?? byPath.get(`${t}.md`) ?? byName.get(stripMdExtension(getPosixBasename(t))) ?? null;
  };
}

/** The excerpt starts with the title and carries tags and milestone marks: leave those out. */
export function peekText(note: Pick<ParsedNote, 'title' | 'excerpt'>): string {
  const text = note.excerpt.trim();
  const body = text.toLowerCase().startsWith(note.title.toLowerCase()) ? text.slice(note.title.length) : text;
  const cut = body.indexOf('@@');
  return (cut > 40 ? body.slice(0, cut) : body)
    .replace(/@@\s*([^|@]{1,40}?)\s*\|/g, '$1:')
    .replace(/(^|\s)#[\p{L}\p{N}_/-]+/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Rest the pointer on a link to see the start of the note it leads to (0.16). */
export const NotePeek: React.FC<Props> = (props) => {
  const latest = useRef(props);
  latest.current = props;
  const lookup = useRef<{ entries: VaultEntry[]; find: (t: string) => string | null } | null>(null);
  const [peek, setPeek] = useState<{ path: string; rect: DOMRect } | null>(null);
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over: Element | null = null;
    const hide = () => {
      clearTimeout(timer);
      setPeek(null);
    };
    const onOver = (e: PointerEvent) => {
      const el = (e.target as Element).closest?.<HTMLElement>(LINKS) ?? null;
      if (el === over) return;
      over = el;
      hide();
      if (!el || e.buttons || e.pointerType === 'touch') return;
      timer = setTimeout(() => {
        if (!el.isConnected) return;
        const { entries, notes } = latest.current;
        // Built on the first hover after the vault changed, not on every save.
        if (lookup.current?.entries !== entries) lookup.current = { entries, find: finder(entries) };
        const path = el.dataset.peekPath ?? lookup.current.find(el.dataset.osmiumTarget ?? el.dataset.target ?? '');
        if (path && notes[path]) setPeek({ path, rect: el.getBoundingClientRect() });
      }, DELAY);
    };
    const onLeave = () => {
      over = null;
      hide();
    };
    document.addEventListener('pointerover', onOver);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('keydown', hide, true);
    document.addEventListener('scroll', hide, true);
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('keydown', hide, true);
      document.removeEventListener('scroll', hide, true);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  useLayoutEffect(() => {
    const el = card.current;
    if (!el || !peek) return;
    const { rect } = peek;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const side = rect.left > window.innerWidth - w - 40; // the links panel: beside it
    const x = side ? rect.left - w - 12 : rect.left - 14;
    let y = side ? rect.top : rect.bottom + 7;
    if (y + h > window.innerHeight - 8) y = side ? window.innerHeight - h - 8 : rect.top - h - 7;
    el.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, x))}px`;
    el.style.top = `${Math.max(8, y)}px`;
  }, [peek]);

  const note = peek && props.notes[peek.path];
  if (!peek || !note) return null;
  const count = props.backlinks[peek.path]?.length ?? 0;
  const facts = [getPosixDirname(peek.path), count === 0 ? 'no links to it yet' : `${count} ${count === 1 ? 'link' : 'links'} to it`];
  return (
    <div className="note-peek" ref={card} role="tooltip">
      <b>{note.title}</b>
      <p>{peekText(note) || 'Nothing written yet.'}</p>
      <small>{facts.filter(Boolean).join(', ')}</small>
    </div>
  );
};
