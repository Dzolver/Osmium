import { describe, expect, it } from 'vitest';
import { buildVaultTree, isSnapshotWire, SnapshotDecoder, SnapshotEncoder } from '../src/shared/snapshotDelta';
import { VaultIndexer } from '../src/shared/indexing/vaultIndexer';
import type { VaultEntry, VaultSnapshot } from '../src/shared/types';
import { createDefaultVaultConfig } from '../src/shared/constants';

const entry = (path: string, modifiedAt = 1, kind: VaultEntry['kind'] = 'markdown'): VaultEntry => {
  const name = path.split('/').pop()!;
  return {
    path,
    name,
    basename: name.replace(/\.md$/, ''),
    extension: kind === 'folder' ? '' : '.md',
    kind,
    createdAt: 1,
    modifiedAt,
    size: 1,
  };
};

function snapshotOf(ix: VaultIndexer, vaultPath = '/v'): VaultSnapshot {
  const s = ix.getSnapshotSummary();
  return {
    vaultPath,
    vaultName: 'v',
    config: createDefaultVaultConfig('v'),
    get tree() {
      return buildVaultTree(s.entries);
    },
    entries: s.entries,
    notes: s.notes,
    resolvedLinksBySource: s.resolvedLinksBySource,
    backlinksByTarget: s.backlinksByTarget,
    allTags: s.allTags,
  };
}

const plain = (s: VaultSnapshot) => JSON.parse(JSON.stringify({ ...s, tree: s.tree }));

describe('vault snapshot deltas', () => {
  it('rebuilds exactly the same snapshot through many random changes', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
    const ix = new VaultIndexer();
    const folders = ['A', 'B', 'A/Deep'];
    for (const f of folders) ix.upsertEntry(entry(f, 1, 'folder'));
    const notePath = (i: number) => `${folders[i % 3]}/N${i}.md`;
    const body = (i: number) => `# N${i} #t${Math.floor(rnd() * 5)}\n\n[[N${Math.floor(rnd() * 40)}]]\n`;
    for (let i = 0; i < 40; i++) ix.upsertEntry(entry(notePath(i)), body(i));
    ix.rebuildIndex();
    const enc = new SnapshotEncoder();
    const dec = new SnapshotDecoder();
    let prev = dec.apply(enc.encode(snapshotOf(ix)))!;
    for (let step = 0; step < 150; step++) {
      const r = rnd();
      const i = Math.floor(rnd() * 60);
      if (r < 0.6) ix.upsertEntry(entry(notePath(i), step + 2), body(i)); // edit or add
      else if (r < 0.8) ix.removePath(notePath(i)); // delete
      else ix.upsertEntry(entry(`C/New${step}.md`, step), body(step)); // new folderless path
      ix.rebuildIndex();
      const snap = snapshotOf(ix);
      const wire = enc.encode(snap);
      expect(isSnapshotWire(wire)).toBe(true);
      const got = dec.apply(structuredClone(wire))!;
      expect(plain(got)).toEqual(plain(snap));
      // Untouched notes keep their identity in the window, so memoised views don't redo work.
      const sameNotes = Object.keys(got.notes).filter((k) => prev.notes[k] && got.notes[k] === prev.notes[k]).length;
      expect(sameNotes).toBeGreaterThanOrEqual(Object.keys(got.notes).length - wire.notes.set.length);
      prev = got;
    }
  });

  it('sends only what changed on a save, and nothing heavy', () => {
    const ix = new VaultIndexer();
    for (let i = 0; i < 2000; i++) ix.upsertEntry(entry(`N${i}.md`), `# N${i}\n[[N${(i + 1) % 2000}]]`);
    ix.rebuildIndex();
    const enc = new SnapshotEncoder();
    const first = JSON.stringify(enc.encode(snapshotOf(ix))).length;
    ix.upsertEntry(entry('N5.md', 99), '# N5\n[[N6]] edited');
    ix.rebuildIndex();
    const wire = enc.encode(snapshotOf(ix));
    expect(wire.notes.set.map(([k]) => k)).toEqual(['N5.md']);
    expect(wire.entries.set.map(([k]) => k)).toEqual(['N5.md']);
    expect(wire.links.set.map(([k]) => k)).toEqual(['N5.md']);
    expect(wire.backlinks.set.map(([k]) => k)).toEqual(['N6.md']);
    expect(JSON.stringify(wire).length).toBeLessThan(first / 50);
  });

  it('asks to start over after a gap or another vault', () => {
    const ix = new VaultIndexer();
    ix.upsertEntry(entry('A.md'), '# A');
    ix.rebuildIndex();
    const enc = new SnapshotEncoder();
    const dec = new SnapshotDecoder();
    expect(dec.apply(enc.encode(snapshotOf(ix)))).not.toBeNull();
    enc.encode(snapshotOf(ix)); // lost on the way
    expect(dec.apply(enc.encode(snapshotOf(ix)))).toBeNull();
    enc.reset();
    expect(dec.apply(enc.encode(snapshotOf(ix)))).not.toBeNull();
    // A different vault always comes in full.
    expect(enc.encode(snapshotOf(ix, '/other')).base).toBeNull();
  });
});
