import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isMac } from '../../commands/commands';

const DELAY = 380;

/** "Open the graph (Ctrl+G)" → the text and its shortcut. */
export function splitTip(title: string, mac = isMac()): { text: string; keys: string | null } {
  const m = /^(.*\S)\s*\(((?:Ctrl|Cmd|Shift|Alt|F\d+|⌘|⌥|⇧)[^()]{0,24})\)$/s.exec(title.trim());
  // The terminal's Ctrl+` is Ctrl on a Mac too.
  const keys = m && mac && !m[2].includes('`') ? m[2].replace(/Ctrl\+/g, '⌘').replace(/Shift\+/g, '⇧').replace(/Alt\+/g, '⌥') : m?.[2];
  return m ? { text: m[1], keys: keys! } : { text: title.trim(), keys: null };
}

/**
 * One tooltip for every `title` in the app (0.16). While it shows, the title is taken off the
 * element so the system's own tooltip doesn't appear as well; it is put back right after.
 */
export const Tooltips: React.FC = () => {
  const [tip, setTip] = useState<{ text: string; keys: string | null; rect: DOMRect } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over: HTMLElement | null = null;
    let taken: { el: HTMLElement; title: string } | null = null;

    const hide = () => {
      clearTimeout(timer);
      if (taken && !taken.el.hasAttribute('title')) taken.el.setAttribute('title', taken.title);
      taken = null;
      setTip(null);
    };
    const show = (el: HTMLElement, take: boolean) => {
      const title = el.getAttribute('title');
      if (!title?.trim() || !el.isConnected) return;
      if (take) {
        el.removeAttribute('title');
        taken = { el, title };
      }
      setTip({ ...splitTip(title), rect: el.getBoundingClientRect() });
    };
    const onOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const el = (e.target as Element).closest?.<HTMLElement>('[title]') ?? null;
      if (taken?.el.contains(e.target as Node)) return;
      if (el === over && el) return;
      hide();
      over = el;
      if (el) timer = setTimeout(() => show(el, true), DELAY);
    };
    const onPress = () => hide(); // stays hidden until the pointer moves to something else
    const onFocus = (e: FocusEvent) => {
      const el = (e.target as Element).closest?.<HTMLElement>('button[title]');
      if (!el?.matches(':focus-visible')) return;
      hide();
      timer = setTimeout(() => show(el, false), DELAY);
    };
    const onLeave = () => {
      over = null;
      hide();
    };
    document.addEventListener('pointerover', onOver);
    document.addEventListener('pointerdown', onPress, true);
    document.addEventListener('keydown', onPress, true);
    document.addEventListener('scroll', onPress, true);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', onPress);
    document.documentElement.addEventListener('pointerleave', onLeave);
    window.addEventListener('blur', onLeave);
    return () => {
      hide();
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerdown', onPress, true);
      document.removeEventListener('keydown', onPress, true);
      document.removeEventListener('scroll', onPress, true);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', onPress);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('blur', onLeave);
    };
  }, []);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !tip) return;
    const { rect } = tip;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const rail = rect.right < 60; // the icon bar: beside it, not over the next icon
    const x = rail ? rect.right + 8 : rect.left + rect.width / 2 - w / 2;
    let y = rail ? rect.top + rect.height / 2 - h / 2 : rect.bottom + 7;
    if (y + h > window.innerHeight - 6) y = rect.top - h - 7;
    el.style.left = `${Math.max(6, Math.min(window.innerWidth - w - 6, x))}px`;
    el.style.top = `${Math.max(6, y)}px`;
  }, [tip]);

  if (!tip) return null;
  return (
    <div className="osm-tip" ref={box} role="tooltip">
      {tip.text}
      {tip.keys && <span>{tip.keys.replaceAll('+', ' ')}</span>}
    </div>
  );
};
