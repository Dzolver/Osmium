import { describe, expect, it } from 'vitest';
import { DEFAULT_GRAPH_SETTINGS } from '../src/shared/constants';
import { VaultIndexer } from '../src/shared/indexing/vaultIndexer';
import type { VaultEntry } from '../src/shared/types';

function makeNoteEntry(path: string, createdAt = 1000): VaultEntry {
  const name = path.split('/').pop()!;
  return {
    path,
    name,
    basename: name.replace(/\.md$/i, ''),
    extension: '.md',
    kind: 'markdown',
    createdAt,
    modifiedAt: createdAt + 1000,
    size: 100,
  };
}

describe('VaultIndexer', () => {
  it('resolves backlinks, circular links, unresolved links, and unlinked mentions', () => {
    const indexer = new VaultIndexer();
    indexer.upsertEntry(
      makeNoteEntry('Characters/Lyra.md'),
      `---\ntype: character\ntags: [character]\naliases: [Warden]\n---\nAlly of [[Corvus]] and seeks [[Sunken Citadel]].`
    );
    indexer.upsertEntry(
      makeNoteEntry('Characters/Corvus.md'),
      `---\ntype: character\ntags: [character]\n---\nWrites to [[Lyra]].`
    );
    indexer.upsertEntry(
      makeNoteEntry('Logs/Field Log.md'),
      `---\ntype: log\ntags: [lore]\n---\nSaw Warden near the tower, though [[Lyra]] wasn't named directly.`
    );
    indexer.upsertEntry(makeNoteEntry('Orphan.md'), `# Orphan\nCompletely isolated.`);
    indexer.rebuildIndex();

    const lyraBacklinks = indexer.getBacklinks('Characters/Lyra.md');
    expect(lyraBacklinks.map((b) => b.sourcePath).sort()).toEqual([
      'Characters/Corvus.md',
      'Logs/Field Log.md',
    ]);

    const unlinked = indexer.getUnlinkedMentions('Characters/Lyra.md');
    expect(unlinked).toHaveLength(1);
    expect(unlinked[0].matchedText).toBe('Warden');
    expect(unlinked[0].sourcePath).toBe('Logs/Field Log.md');

    // Global graph with groups & filters
    const global = indexer.buildGraphData(DEFAULT_GRAPH_SETTINGS);
    expect(global.nodes.some((n) => n.id === 'Orphan.md' && n.isOrphan)).toBe(true);
    expect(
      global.nodes.some((n) => n.id === 'unresolved:Sunken Citadel' && n.kind === 'unresolved')
    ).toBe(true);

    // Filter out orphans and unresolved, and negate lore tag
    const filtered = indexer.buildGraphData({
      ...DEFAULT_GRAPH_SETTINGS,
      showOrphans: false,
      showUnresolved: false,
      searchQuery: '-tag:#lore',
    });
    expect(filtered.nodes.map((n) => n.id).sort()).toEqual([
      'Characters/Corvus.md',
      'Characters/Lyra.md',
    ]);
    expect(filtered.nodes[0].color).toBe('#5E9EA0'); // character group color

    // Local graph depth 1 around Corvus
    const local1 = indexer.buildGraphData(
      { ...DEFAULT_GRAPH_SETTINGS, localDepth: 1, showUnresolved: true },
      { localCenterPath: 'Characters/Corvus.md' }
    );
    expect(local1.nodes.map((n) => n.id).sort()).toEqual([
      'Characters/Corvus.md',
      'Characters/Lyra.md',
    ]);

    // Local graph depth 2 around Corvus reaches Logs/Field Log.md & Sunken Citadel
    const local2 = indexer.buildGraphData(
      { ...DEFAULT_GRAPH_SETTINGS, localDepth: 2, showUnresolved: true },
      { localCenterPath: 'Characters/Corvus.md' }
    );
    expect(local2.nodes.map((n) => n.id)).toContain('unresolved:Sunken Citadel');
    expect(local2.nodes.map((n) => n.id)).toContain('Logs/Field Log.md');
  });

  it('indexes and builds graph for 2,000 markdown notes quickly', () => {
    const indexer = new VaultIndexer();
    const start = performance.now();
    for (let i = 0; i < 2000; i++) {
      const next = (i + 1) % 2000;
      indexer.upsertEntry(
        makeNoteEntry(`Notes/Note-${i}.md`),
        `---\ntype: entry\ntags: [lore/batch-${i % 10}]\n---\n# Note ${i}\nLinks to [[Note-${next}]].`
      );
    }
    indexer.rebuildIndex();
    const graph = indexer.buildGraphData(DEFAULT_GRAPH_SETTINGS);
    const hits = indexer.searchVault('tag:#lore/batch-3 Note-123');
    const elapsedMs = performance.now() - start;

    expect(graph.nodes).toHaveLength(2000);
    expect(graph.edges).toHaveLength(2000);
    expect(hits.length).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(4000);
  });

  it('populates chronological createdAt timestamps on graph nodes for creation animation', () => {
    const indexer = new VaultIndexer();
    indexer.upsertEntry(makeNoteEntry('Third.md', 3000), '# Third\n[[First]]');
    indexer.upsertEntry(makeNoteEntry('First.md', 1000), '# First\n[[UnresolvedPlace]]');
    indexer.upsertEntry(makeNoteEntry('Second.md', 2000), '# Second\n[[First]]');
    indexer.rebuildIndex();

    const graph = indexer.buildGraphData(DEFAULT_GRAPH_SETTINGS);
    const ordered = [...graph.nodes].sort((a, b) => a.createdAt - b.createdAt);
    expect(ordered.map((n) => n.label)).toEqual([
      'First',
      'UnresolvedPlace',
      'Second',
      'Third',
    ]);
  });
});

describe('VaultIndexer at scale (0.13)', () => {
  it('resolves paths case-insensitively, relative to the note, first match first, and stays fresh', () => {
    const ix = new VaultIndexer();
    ix.upsertEntry(makeNoteEntry('World/Places/Harbor.md'), '# Harbor');
    ix.upsertEntry(makeNoteEntry('World/places/harbor.md'), '# harbor (dup)');
    ix.upsertEntry(makeNoteEntry('World/Places/Notes/Tide.md'), 'See [[Notes/Tide]]');
    ix.upsertEntry(makeNoteEntry('Index.md'), '[[world/PLACES/harbor]] and [[Notes/Tide]]');
    ix.rebuildIndex();
    expect(ix.resolveLinkTarget('world/places/HARBOR')).toBe('World/Places/Harbor.md');
    expect(ix.resolveLinkTarget('Notes/Tide', 'World/Places/Harbor.md')).toBe(
      'World/Places/Notes/Tide.md'
    );
    ix.removePath('World/Places/Harbor.md');
    expect(ix.resolveLinkTarget('world/places/HARBOR')).toBe('World/places/harbor.md');
    ix.upsertEntry(makeNoteEntry('New.md'), '');
    expect(ix.resolveLinkTarget('new')).toBe('New.md');
  });

  it('indexes 20,000 linked notes in seconds, not minutes', () => {
    const ix = new VaultIndexer();
    for (let i = 0; i < 20_000; i++) {
      ix.upsertEntry(
        makeNoteEntry(`Notes/n${Math.floor(i / 1000)}/Note ${i}.md`),
        `# Note ${i}\n\n[[Note ${Math.max(0, i - 3)}]] [[Notes/n0/Note ${i % 1000}]]\n`
      );
    }
    const t0 = performance.now();
    ix.rebuildIndex();
    const ms = performance.now() - t0;
    expect(ix.getBacklinks('Notes/n0/Note 0.md').length).toBeGreaterThan(20);
    expect(ms).toBeLessThan(5000);
  }, 60_000);
});
