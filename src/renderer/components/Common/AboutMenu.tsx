import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Bot, Bug, Command as CommandIcon, ExternalLink, Github, Globe, GraduationCap, Info, Scale, Sparkles } from 'lucide-react';
import { isMac } from '../../commands/commands';
import { Brand } from '../../brand/Brand';
import { LicensesModal } from '../Modals/LicensesModal';

interface Props {
  version: string;
  onShowWhatsNew: () => void;
  /** Replay the welcome tour. */
  onShowTour?: () => void;
  onShowPalette?: () => void;
}

const LINKS = {
  docs: 'https://github.com/Dzolver/Osmium#readme',
  mcp: 'https://github.com/Dzolver/Osmium/blob/main/docs/MCP.md',
  website: 'https://soulrenderstudios.framer.ai',
  source: 'https://github.com/Dzolver/Osmium',
  issues: 'https://github.com/Dzolver/Osmium/issues',
};

/** Header "About" menu: version, documentation and Soul Render Studios links. */
export const AboutMenu: React.FC<Props> = ({ version, onShowWhatsNew, onShowTour, onShowPalette }) => {
  const [open, setOpen] = useState(false);
  const [licenses, setLicenses] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);

  // The menu is rendered at the top of the document (a portal). Inside the title bar it would be
  // trapped in the bar's layer: with Frosted Glass the bar's blur makes it a separate layer that
  // the side panels draw over, so the menu was hidden behind them.
  useLayoutEffect(() => {
    if (!open || !ref.current) return;
    const place = () => {
      const r = ref.current!.getBoundingClientRect();
      setPos({
        top: r.bottom + 6,
        right: Math.max(8, window.innerWidth - r.right),
      });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);

  const link = (href: string, icon: React.ReactNode, text: string) => (
    <a
      className="about-item"
      href={href}
      target="_blank"
      rel="noreferrer"
      onClick={() => setOpen(false)}
    >
      {icon}
      <span>{text}</span>
      <ExternalLink size={11} className="about-ext" />
    </a>
  );

  return (
    <div className="about-wrap titlebar-interactive" ref={ref}>
      <button
        className="about-trigger"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title="About Nebulore"
      >
        <Info size={13} />
        <span>About</span>
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            className="about-menu"
            role="menu"
            ref={menuRef}
            style={{ top: pos.top, right: pos.right }}
          >
            <div className="about-head">
              <div className="about-title">
                <Brand size={34} />
              </div>
              <div className="about-sub">Version {version}</div>
              <div className="about-sub">by Soul Render Studios · AGPL-3.0</div>
            </div>
            <button
              className="about-item"
              onClick={() => {
                setOpen(false);
                onShowWhatsNew();
              }}
            >
              <Sparkles size={14} />
              <span>What's new in {version}</span>
            </button>
            {onShowTour && (
              <button
                className="about-item"
                onClick={() => {
                  setOpen(false);
                  onShowTour();
                }}
              >
                <GraduationCap size={14} />
                <span>Take the tour</span>
              </button>
            )}
            {onShowPalette && (
              <button
                className="about-item"
                onClick={() => {
                  setOpen(false);
                  onShowPalette();
                }}
              >
                <CommandIcon size={14} />
                <span>All commands</span>
                <kbd className="about-kbd">{isMac() ? '⌘P' : 'Ctrl+P'}</kbd>
              </button>
            )}
            {link(LINKS.docs, <BookOpen size={14} />, 'Documentation')}
            {link(LINKS.mcp, <Bot size={14} />, 'Claude plugin guide')}
            <div className="about-sep" />
            {link(LINKS.website, <Globe size={14} />, 'Soul Render Studios')}
            {link(LINKS.source, <Github size={14} />, 'Source code')}
            {link(LINKS.issues, <Bug size={14} />, 'Report a problem')}
            <button
              className="about-item"
              onClick={() => {
                setOpen(false);
                setLicenses(true);
              }}
            >
              <Scale size={14} />
              <span>Licenses</span>
            </button>
          </div>,
          document.body
        )}
      {licenses && createPortal(<LicensesModal onClose={() => setLicenses(false)} />, document.body)}
    </div>
  );
};
