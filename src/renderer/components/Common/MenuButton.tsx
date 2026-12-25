import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  title: string;
  icon: React.ReactNode;
  className?: string;
  align?: 'left' | 'right';
  /** The menu's rows. Call `close` when one is chosen. */
  children: (close: () => void) => React.ReactNode;
}

/** An icon that opens a floating menu. The menu sits on top of the page, so no panel cuts it off. */
export const MenuButton: React.FC<Props> = ({ title, icon, className = 'icon-btn', align = 'left', children }) => {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !button.current || !menu.current) return;
    const r = button.current.getBoundingClientRect();
    const m = menu.current;
    const x = align === 'left' ? r.left : r.right - m.offsetWidth;
    m.style.left = `${Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, x))}px`;
    m.style.top = `${Math.max(8, Math.min(window.innerHeight - m.offsetHeight - 8, r.bottom + 5))}px`;
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!button.current?.contains(t) && !menu.current?.contains(t)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        button.current?.focus();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = [...(menu.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input') ?? [])];
        if (!items.length) return;
        e.preventDefault();
        const at = items.indexOf(document.activeElement as HTMLElement);
        items[(at + (e.key === 'ArrowDown' ? 1 : at < 0 ? 0 : -1) + items.length) % items.length].focus();
      }
    };
    const shut = () => setOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', key, true);
    window.addEventListener('resize', shut);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('resize', shut);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        className={className}
        title={title}
        aria-label={title}
        aria-haspopup="menu"
        aria-expanded={open}
        // Keep the caret and the selection in the note.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        {icon}
      </button>
      {open &&
        createPortal(
          <div className="context-menu menu-panel" role="menu" aria-label={title} ref={menu}>
            {children(() => setOpen(false))}
          </div>,
          document.body
        )}
    </>
  );
};

export const MenuItem: React.FC<{
  icon?: React.ReactNode;
  end?: React.ReactNode;
  title?: string;
  disabled?: boolean;
  onPick: () => void;
  children: React.ReactNode;
}> = ({ icon, end, title, disabled, onPick, children }) => (
  <button
    className="context-menu-item"
    role="menuitem"
    title={title}
    disabled={disabled}
    onMouseDown={(e) => e.preventDefault()}
    onClick={onPick}
  >
    {icon}
    <span>{children}</span>
    {end && <span className="menu-end">{end}</span>}
  </button>
);
