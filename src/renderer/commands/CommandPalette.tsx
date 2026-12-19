import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Command as CommandIcon, Search } from 'lucide-react';
import { rankCommands, recentCommandIds, rememberCommand, shortcutKeys, type Command } from './commands';

interface Props {
  commands: Command[];
  onClose: () => void;
}

/** Ctrl+P: find any command by name and run it. Shortcuts are shown on the right. */
export const CommandPalette: React.FC<Props> = ({ commands, onClose }) => {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const recent = useMemo(() => recentCommandIds(), []);
  const shown = useMemo(() => rankCommands(commands, query, recent), [commands, query, recent]);

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const run = (cmd: Command | undefined) => {
    if (!cmd) return;
    rememberCommand(cmd.id);
    onClose();
    // After the palette is gone, so focus and dialogs behave as when run from their own button.
    window.setTimeout(() => cmd.run(), 0);
  };

  return (
    <div className="modal-backdrop palette-backdrop" onMouseDown={onClose}>
      <div className="command-palette" role="dialog" aria-label="Command palette" onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input">
          <Search size={15} />
          <input
            autoFocus
            aria-label="Search commands"
            placeholder="Type a command…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((a) => Math.min(shown.length - 1, a + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((a) => Math.max(0, a - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                run(shown[active]);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
          />
        </div>
        <div className="palette-list" ref={listRef} role="listbox" aria-label="Commands">
          {shown.map((c, i) => (
            <button
              key={c.id}
              data-index={i}
              role="option"
              aria-selected={i === active}
              className={`palette-item${i === active ? ' active' : ''}`}
              onMouseMove={() => i !== active && setActive(i)}
              onClick={() => run(c)}
            >
              <span className="palette-section">{c.section}</span>
              <span className="palette-title">{c.title}</span>
              {!query && recent.includes(c.id) && <span className="palette-recent">recent</span>}
              {c.shortcut && (
                <span className="palette-keys" aria-label={`Shortcut ${shortcutKeys(c.shortcut).join(' ')}`}>
                  {shortcutKeys(c.shortcut).map((k, j) => (
                    <kbd key={j}>{k}</kbd>
                  ))}
                </span>
              )}
            </button>
          ))}
          {!shown.length && <div className="palette-empty">No command matches “{query}”.</div>}
        </div>
        <div className="palette-foot">
          <CommandIcon size={12} /> <span>↑↓ to choose · Enter to run · Esc to close</span>
        </div>
      </div>
    </div>
  );
};
