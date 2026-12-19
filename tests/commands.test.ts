// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { rankCommands, recentCommandIds, rememberCommand, scoreCommand, shortcutKeys, type Command } from '../src/renderer/commands/commands';

const cmd = (id: string, title: string, section = 'Notes', keywords?: string): Command => ({ id, title, section, keywords, run: () => undefined });
const list = [
  cmd('note.new', 'New note'),
  cmd('folder.new', 'New folder'),
  cmd('view.strata', 'Open Strata (3D city)', 'Time', 'city 3d chronology'),
  cmd('settings', 'Settings', 'App', 'preferences'),
  cmd('help.tour', 'Take the tour', 'Help', 'tutorial guide'),
];

describe('command palette (0.13.2)', () => {
  it('writes shortcuts for each platform', () => {
    expect(shortcutKeys('Mod+Shift+Y', false)).toEqual(['Ctrl', 'Shift', 'Y']);
    expect(shortcutKeys('Mod+Shift+Y', true)).toEqual(['⌘', '⇧', 'Y']);
    expect(shortcutKeys('Ctrl+Backquote', false)).toEqual(['Ctrl', '`']);
    expect(shortcutKeys('Mod+,', false)).toEqual(['Ctrl', ',']);
    expect(shortcutKeys('Mod+-', false)).toEqual(['Ctrl', '-']);
  });

  it('finds commands by title, word starts and keywords', () => {
    expect(rankCommands(list, 'new f')[0].id).toBe('folder.new');
    expect(rankCommands(list, 'tutorial')[0].id).toBe('help.tour');
    expect(rankCommands(list, 'city')[0].id).toBe('view.strata');
    expect(rankCommands(list, 'prefs').map((c) => c.id)).toContain('settings');
    expect(rankCommands(list, 'zzzz')).toEqual([]);
    expect(scoreCommand(list[0], 'new note')).toBeGreaterThan(scoreCommand(list[1], 'new note'));
  });

  it('lists recently used commands first when nothing is typed', () => {
    localStorage.clear();
    rememberCommand('settings');
    rememberCommand('help.tour');
    rememberCommand('settings');
    expect(recentCommandIds()).toEqual(['settings', 'help.tour']);
    expect(rankCommands(list, '', recentCommandIds()).slice(0, 2).map((c) => c.id)).toEqual(['settings', 'help.tour']);
  });
});
