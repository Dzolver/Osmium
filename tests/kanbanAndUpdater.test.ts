import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { VaultService } from '../src/main/services/vaultService';
import {
  addKanbanCard,
  addKanbanColumn,
  addKanbanComment,
  archiveAllCardsInColumn,
  archiveKanbanCard,
  createDefaultKanbanBoard,
  deleteArchivedEntry,
  deleteKanbanCard,
  deleteKanbanColumn,
  deleteKanbanComment,
  moveKanbanCard,
  parseKanbanDocument,
  renameKanbanColumn,
  reorderKanbanColumns,
  restoreArchivedEntry,
  updateKanbanCard,
} from '../src/shared/kanban/kanbanUtils';
import { expandUpdateFeedUrls, parseGitHubRepoUrl } from '../src/shared/updateFeed';

describe('Scalable Kanban System & GitHub Auto-Updater', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    while (dirs.length > 0) {
      const dir = dirs.pop();
      if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('supports columns CRUD/reordering, card details/colors/links, comments, and timestamped non-card archiving', () => {
    let board = createDefaultKanbanBoard();
    expect(board.columns).toHaveLength(4);

    board = addKanbanColumn(board, 'Voice Acting');
    expect(board.columns).toHaveLength(5);
    const extraColId = board.columns[4].id;

    board = renameKanbanColumn(board, extraColId, 'Audio & SFX');
    expect(board.columns[4].title).toBe('Audio & SFX');

    board = reorderKanbanColumns(board, 4, 1);
    expect(board.columns[1].title).toBe('Audio & SFX');

    const added = addKanbanCard(board, board.columns[0].id, {
      title: 'Draft Iron Pact lore bible',
      basicDescription: 'Cover founding treaty and leadership',
      detailedDescription: 'Include Citadel of Ash and treaty signatories.',
      color: 'teal',
      linkedNotes: ['Factions/Iron Pact.md', 'Boards/SubTasks.kanban'],
    });
    board = added.doc;
    const cardId = added.card.id;

    // Move card between columns and update fields
    board = moveKanbanCard(board, cardId, board.columns[1].id, 0);
    expect(board.columns[0].cards).toHaveLength(0);
    expect(board.columns[1].cards[0].id).toBe(cardId);

    board = updateKanbanCard(board, cardId, {
      color: 'plum',
      linkedNotes: ['Factions/Iron Pact.md', 'Boards/SubTasks.kanban', 'Citadel of Ash.md'],
    });
    expect(board.columns[1].cards[0].linkedNotes).toHaveLength(3);

    // Add and delete comments
    board = addKanbanComment(board, cardId, {
      authorProfileId: 'user-1',
      authorName: 'Erica Xu',
      authorInitials: 'EX',
      authorColor: '#5E9EA0',
      text: 'Citadel note created directly from selection.',
    });
    expect(board.columns[1].cards[0].comments).toHaveLength(1);
    const commentId = board.columns[1].cards[0].comments[0].id;
    board = deleteKanbanComment(board, cardId, commentId);
    expect(board.columns[1].cards[0].comments).toHaveLength(0);

    // Archive individual card into lightweight entry with timestamp & restore it cleanly
    board = archiveKanbanCard(board, cardId);
    expect(board.columns[1].cards).toHaveLength(0);
    expect(board.archived).toHaveLength(1);
    expect(board.archived[0].archivedAt).toBeGreaterThan(0);
    expect(board.archived[0].originalColumnTitle).toBe('Audio & SFX');

    board = restoreArchivedEntry(board, cardId);
    expect(board.archived).toHaveLength(0);
    expect(board.columns[1].cards).toHaveLength(1);

    // Archive entire column, then delete from archive
    board = archiveAllCardsInColumn(board, board.columns[1].id);
    expect(board.columns[1].cards).toHaveLength(0);
    expect(board.archived).toHaveLength(1);
    board = deleteArchivedEntry(board, cardId);
    expect(board.archived).toHaveLength(0);

    // Delete column and card directly
    const secondCard = addKanbanCard(board, board.columns[0].id, { title: 'Temp Task' });
    board = deleteKanbanCard(secondCard.doc, secondCard.card.id);
    expect(board.columns[0].cards).toHaveLength(0);
    board = deleteKanbanColumn(board, extraColId);
    expect(board.columns).toHaveLength(4);
  });

  it('persists .kanban boards in VaultService and remaps linkedNotes when notes or boards rename', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'osmium-kanban-vault-'));
    dirs.push(dir);

    const vault = new VaultService({ enableWatcher: false });
    try {
      await vault.openVault(dir);
      const note = await vault.createNote('World/Citadel.md', '# Citadel\n\nAncient fortress.');
      const subBoard = await vault.createKanban('Boards/Combat');
      const mainBoard = await vault.createKanban('Boards/MasterPlan');

      const entry = vault.getSnapshot().entries.find((e) => e.path === mainBoard.path);
      expect(entry?.kind).toBe('kanban');

      let parsed = parseKanbanDocument(await vault.readFile(mainBoard.path));
      const added = addKanbanCard(parsed, parsed.columns[0].id, {
        title: 'Build Citadel encounters',
        linkedNotes: [note.path, subBoard.path],
      });
      await vault.writeFile(mainBoard.path, JSON.stringify(added.doc, null, 2));

      // Renaming note & sub-board updates card links automatically inside .kanban file
      await vault.renameEntry(note.path, 'World/Sky Citadel.md', true);
      await vault.renameEntry(subBoard.path, 'Boards/BossEncounters.kanban', true);

      const reloaded = parseKanbanDocument(await vault.readFile(mainBoard.path));
      expect(reloaded.columns[0].cards[0].linkedNotes).toEqual([
        'World/Sky Citadel.md',
        'Boards/BossEncounters.kanban',
      ]);
    } finally {
      await vault.close();
    }
  });

  it('expands default and custom GitHub Dzolver/Osmium update feeds cleanly', () => {
    const def = expandUpdateFeedUrls('');
    expect(def.httpPatchUrls).toContain('https://github.com/Dzolver/Osmium/releases/latest/download');
    expect(def.httpPatchUrls).toContain('https://raw.githubusercontent.com/Dzolver/Osmium/main/updates');
    expect(def.githubRepo).toEqual({ owner: 'Dzolver', repo: 'Osmium' });

    expect(parseGitHubRepoUrl('https://github.com/Dzolver/Osmium')).toEqual({
      owner: 'Dzolver',
      repo: 'Osmium',
    });
    expect(
      parseGitHubRepoUrl('https://github.com/Dzolver/Osmium/releases/latest/download')
    ).toBeNull();

    const customHttp = expandUpdateFeedUrls('http://127.0.0.1:4123/');
    expect(customHttp.httpPatchUrls).toEqual(['http://127.0.0.1:4123']);
    expect(customHttp.githubRepo).toBeNull();
  });
});
