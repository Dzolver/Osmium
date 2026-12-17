import { describe, expect, it } from 'vitest';
import { DEFAULT_GRAPH_SETTINGS } from '../src/shared/constants';
import {
  applyFilterSuggestion,
  buildFilterSuggestions,
} from '../src/shared/indexing/filterSuggestions';
import { VaultIndexer } from '../src/shared/indexing/vaultIndexer';
import { resolveTheme, THEME_PRESETS } from '../src/shared/themes';
import type { VaultEntry } from '../src/shared/types';

function makeFolder(path: string): VaultEntry {
  const name = path.split('/').pop()!;
  return {
    path,
    name,
    basename: name,
    extension: '',
    kind: 'folder',
    createdAt: 1000,
    modifiedAt: 1000,
    size: 0,
  };
}

function makeNote(path: string): VaultEntry {
  const name = path.split('/').pop()!;
  return {
    path,
    name,
    basename: name.replace(/\.md$/i, ''),
    extension: '.md',
    kind: 'markdown',
    createdAt: 1000,
    modifiedAt: 2000,
    size: 100,
  };
}

describe('Folder filtering, filter suggestions, and theme resolution', () => {
  it('filters and colors graph nodes by folder name and recommends folder/tag completions', () => {
    const indexer = new VaultIndexer();
    indexer.upsertEntry(makeFolder('01 - Characters'));
    indexer.upsertEntry(makeFolder('03 - Locations'));
    indexer.upsertEntry(
      makeNote('01 - Characters/Lyra.md'),
      `---\ntype: character\ntags: [character]\n---\nLives in [[Bastion]].`
    );
    indexer.upsertEntry(
      makeNote('03 - Locations/Bastion.md'),
      `---\ntype: location\ntags: [location]\n---\nFortress.`
    );
    indexer.rebuildIndex();

    const snap = indexer.getSnapshotSummary();
    const graph = indexer.buildGraphData({
      ...DEFAULT_GRAPH_SETTINGS,
      searchQuery: 'folder:"01 - Characters"',
      groups: [
        { id: 'f1', query: 'folder:"01 - Characters"', color: '#C49A6C', enabled: true },
      ],
    });

    expect(graph.nodes).toHaveLength(1);
    expect(graph.nodes[0].id).toBe('01 - Characters/Lyra.md');
    expect(graph.nodes[0].color).toBe('#C49A6C');

    // Recommendations while typing folder:
    const folderSug = buildFilterSuggestions(
      'folder:char',
      snap.entries,
      snap.allTags,
      snap.notes
    );
    expect(folderSug.some((s) => s.label === 'folder:01 - Characters')).toBe(true);
    expect(applyFilterSuggestion('tag:#character folder:char', folderSug[0].insertText)).toBe(
      'tag:#character folder:"01 - Characters"'
    );

    // Recommendations while typing tag:
    const tagSug = buildFilterSuggestions('tag:#loc', snap.entries, snap.allTags, snap.notes);
    expect(tagSug.some((s) => s.label === '#location')).toBe(true);
  });

  it('resolves dark and light theme presets with custom element overrides', () => {
    expect(THEME_PRESETS.some((p) => p.mode === 'dark')).toBe(true);
    expect(THEME_PRESETS.some((p) => p.mode === 'light')).toBe(true);

    const light = resolveTheme({
      presetId: 'vellum-paper',
      customColors: { cursorColor: '#FF5500' },
    });
    expect(light.mode).toBe('light');
    expect(light.colors.bgEditor).toBe('#F4F1EA');
    expect(light.colors.cursorColor).toBe('#FF5500');
  });
});
