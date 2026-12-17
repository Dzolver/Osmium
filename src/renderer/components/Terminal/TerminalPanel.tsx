import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, SquareTerminal, X } from 'lucide-react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';

interface Session {
  id: string;
  title: string;
  cwd: string;
  exited?: boolean;
}

interface Props {
  /** Bumped by the parent whenever theme/appearance changes, to re-read colours. */
  themeKey: string;
  onClose: () => void;
}

function cssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function terminalTheme() {
  const eink = document.documentElement.dataset.appearance === 'eink';
  const fg = cssVar('--text-primary', '#c8cdd6');
  const bg = cssVar('--bg-editor', '#1b1e24');
  return {
    background: bg,
    foreground: fg,
    cursor: cssVar('--cursor-color', fg),
    cursorAccent: bg,
    selectionBackground: eink ? '#bdbdb5' : cssVar('--bg-active', '#303644'),
    ...(eink
      ? {
          black: '#111111', red: '#111111', green: '#111111', yellow: '#111111', blue: '#111111',
          magenta: '#111111', cyan: '#111111', white: '#3b3b3b', brightBlack: '#6a6a66',
          brightRed: '#111111', brightGreen: '#111111', brightYellow: '#111111', brightBlue: '#111111',
          brightMagenta: '#111111', brightCyan: '#111111', brightWhite: '#111111',
        }
      : {}),
  };
}

function terminalFont(): string {
  return document.documentElement.dataset.appearance === 'eink'
    ? "'Share Tech Mono', 'IBM Plex Mono', monospace"
    : "'JetBrains Mono', 'Cascadia Code', Consolas, monospace";
}

/** One xterm instance bound to a pty session in the main process. */
const TerminalView: React.FC<{ session: Session; visible: boolean; themeKey: string }> = ({ session, visible, themeKey }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);

  useEffect(() => {
    const term = new Terminal({
      fontFamily: terminalFont(),
      fontSize: 13,
      lineHeight: 1.15,
      cursorBlink: document.documentElement.dataset.appearance !== 'eink',
      allowProposedApi: false,
      scrollback: 5000,
      theme: terminalTheme(),
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(hostRef.current!);
    termRef.current = term;
    fitRef.current = fit;

    const offData = window.osmium.onTerminalData(({ id, data }) => {
      if (id === session.id) term.write(data);
    });
    const offExit = window.osmium.onTerminalExit(({ id, exitCode }) => {
      if (id === session.id) term.write(`\r\n\x1b[2m[process exited with code ${exitCode}]\x1b[0m\r\n`);
    });
    const disp = term.onData((d) => void window.osmium.terminalWrite(session.id, d));
    const dispResize = term.onResize(({ cols, rows }) => void window.osmium.terminalResize(session.id, cols, rows));

    const ro = new ResizeObserver(() => {
      if (hostRef.current && hostRef.current.offsetParent !== null) {
        try {
          fit.fit();
        } catch {
          // not attached yet
        }
      }
    });
    ro.observe(hostRef.current!);
    requestAnimationFrame(() => {
      try {
        fit.fit();
      } catch {
        // ignore
      }
      term.focus();
    });

    return () => {
      ro.disconnect();
      offData();
      offExit();
      disp.dispose();
      dispResize.dispose();
      term.dispose();
    };
  }, [session.id]);

  useEffect(() => {
    // The app applies new theme variables in a parent effect that runs after this one, so wait
    // a frame before reading them.
    const raf = requestAnimationFrame(() => {
      const term = termRef.current;
      if (!term) return;
      term.options.theme = terminalTheme();
      term.options.fontFamily = terminalFont();
      term.options.cursorBlink = document.documentElement.dataset.appearance !== 'eink';
    });
    return () => cancelAnimationFrame(raf);
  }, [themeKey]);

  useEffect(() => {
    if (visible) {
      requestAnimationFrame(() => {
        try {
          fitRef.current?.fit();
        } catch {
          // ignore
        }
        termRef.current?.focus();
      });
    }
  }, [visible]);

  return <div ref={hostRef} className="terminal-host" style={{ display: visible ? 'block' : 'none' }} />;
};

export const TerminalPanel: React.FC<Props> = ({ themeKey, onClose }) => {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [height, setHeight] = useState(260);
  const [error, setError] = useState<string | null>(null);
  const creating = useRef(false);

  const newTerminal = useCallback(async () => {
    if (creating.current) return;
    creating.current = true;
    setError(null);
    try {
      const info = await window.osmium.terminalCreate(100, 24);
      setSessions((prev) => [...prev, { id: info.id, title: info.title, cwd: info.cwd }]);
      setActiveId(info.id);
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err));
    } finally {
      creating.current = false;
    }
  }, []);

  // Open one terminal when the panel first appears.
  useEffect(() => {
    void newTerminal();
  }, [newTerminal]);

  useEffect(
    () =>
      window.osmium.onTerminalExit(({ id }) =>
        setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, exited: true } : s)))
      ),
    []
  );

  const closeSession = (id: string) => {
    void window.osmium.terminalKill(id);
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (activeId === id) setActiveId(next.at(-1)?.id ?? null);
      if (next.length === 0) onClose();
      return next;
    });
  };

  // Kill all sessions if the panel is closed.
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  useEffect(() => () => sessionsRef.current.forEach((s) => void window.osmium.terminalKill(s.id)), []);

  const startResize = (e: React.PointerEvent) => {
    const startY = e.clientY;
    const startH = height;
    const move = (ev: PointerEvent) => setHeight(Math.min(window.innerHeight * 0.75, Math.max(120, startH + (startY - ev.clientY))));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const active = sessions.find((s) => s.id === activeId);

  return (
    <div className="terminal-panel" style={{ height }}>
      <div className="terminal-resize" onPointerDown={startResize} title="Drag to resize" />
      <div className="terminal-tabs">
        <SquareTerminal size={14} style={{ color: 'var(--text-secondary)', marginLeft: 4 }} />
        {sessions.map((s, i) => (
          <div
            key={s.id}
            className={`terminal-tab ${s.id === activeId ? 'active' : ''} ${s.exited ? 'exited' : ''}`}
            onClick={() => setActiveId(s.id)}
            title={s.cwd}
          >
            <span>
              {s.title} {sessions.length > 1 ? i + 1 : ''}
            </span>
            <button
              className="terminal-tab-close"
              onClick={(e) => {
                e.stopPropagation();
                closeSession(s.id);
              }}
              aria-label="Close terminal"
            >
              <X size={11} />
            </button>
          </div>
        ))}
        <button className="icon-btn" onClick={() => void newTerminal()} title="New terminal">
          <Plus size={14} />
        </button>
        <div style={{ flex: 1 }} />
        {active && <span className="terminal-cwd" title={active.cwd}>{active.cwd}</span>}
        <button className="icon-btn" onClick={onClose} title="Close terminal panel (Ctrl+`)">
          <X size={14} />
        </button>
      </div>
      <div className="terminal-body">
        {error && <div className="terminal-error">Couldn’t start a terminal: {error}</div>}
        {sessions.map((s) => (
          <TerminalView key={s.id} session={s} visible={s.id === activeId} themeKey={themeKey} />
        ))}
      </div>
    </div>
  );
};
