import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Bot, Bug, ExternalLink, Github, Globe, Info, Sparkles } from 'lucide-react';

interface Props {
  version: string;
  onShowWhatsNew: () => void;
}

const LINKS = {
  docs: 'https://github.com/Dzolver/Osmium#readme',
  mcp: 'https://github.com/Dzolver/Osmium/blob/main/docs/MCP.md',
  website: 'https://soulrenderstudios.framer.ai',
  source: 'https://github.com/Dzolver/Osmium',
  issues: 'https://github.com/Dzolver/Osmium/issues',
};

/** Header "About" menu: version, documentation and Soul Render Studios links. */
export const AboutMenu: React.FC<Props> = ({ version, onShowWhatsNew }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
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
    <a className="about-item" href={href} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
      {icon}
      <span>{text}</span>
      <ExternalLink size={11} className="about-ext" />
    </a>
  );

  return (
    <div className="about-wrap titlebar-interactive" ref={ref}>
      <button className="about-trigger" onClick={() => setOpen((v) => !v)} aria-expanded={open} title="About Osmium">
        <Info size={13} />
        <span>About</span>
      </button>
      {open && (
        <div className="about-menu" role="menu">
          <div className="about-head">
            <div className="about-title">Osmium</div>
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
          {link(LINKS.docs, <BookOpen size={14} />, 'Documentation')}
          {link(LINKS.mcp, <Bot size={14} />, 'Claude plugin guide')}
          <div className="about-sep" />
          {link(LINKS.website, <Globe size={14} />, 'Soul Render Studios')}
          {link(LINKS.source, <Github size={14} />, 'Source code')}
          {link(LINKS.issues, <Bug size={14} />, 'Report a problem')}
        </div>
      )}
    </div>
  );
};
