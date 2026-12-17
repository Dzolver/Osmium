import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createSampleWorldbuildingVault } from '../src/main/services/sampleVault';
import { VaultService } from '../src/main/services/vaultService';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'osmium-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('VaultService filesystem CRUD & link updating', () => {
  it('handles empty vaults cleanly', async () => {
    const dir = await makeTempDir();
    const service = new VaultService({ enableWatcher: false });
    const snap = await service.openVault(dir);
    expect(snap.entries).toEqual([]);
    expect(snap.tree).toEqual([]);
    await service.close();
  });

  it('creates sample vault, supports CRUD, rewrites links on rename/move, and trashes safely', async () => {
    const dir = await makeTempDir();
    await createSampleWorldbuildingVault(dir);

    const trashed: string[] = [];
    const service = new VaultService({
      enableWatcher: false,
      trashItem: async (fullPath) => {
        trashed.push(fullPath);
        await fs.rm(fullPath, { recursive: true, force: true });
      },
    });

    const snap1 = await service.openVault(dir);
    expect(snap1.entries.length).toBeGreaterThan(10);
    expect(snap1.notes['01 - Characters/Lyra Vance.md']).toBeDefined();

    // Rename Lyra Vance -> Commander Lyra and verify wikilinks & canvas update
    await service.renameEntry(
      '01 - Characters/Lyra Vance.md',
      '01 - Characters/Commander Lyra.md',
      true
    );

    const corvusContent = await service.readFile('01 - Characters/Archivist Corvus.md');
    expect(corvusContent).toContain('[[Commander Lyra|Lantern Warden]]');

    const canvasRaw = await service.readFile('05 - Moodboards/Northern Reach Moodboard.canvas');
    expect(canvasRaw).toContain('01 - Characters/Commander Lyra.md');

    // Move note into a new folder
    await service.createFolder('99 - Archive');
    await service.moveEntry('04 - Lore & Magic/Field Journal Draft.md', '99 - Archive', true);
    const movedExists = await service.readFile('99 - Archive/Field Journal Draft.md');
    expect(movedExists).toContain('Field Journal Draft');

    // Delete moves to trash callback
    await service.deleteEntry('99 - Archive/Field Journal Draft.md');
    expect(trashed).toHaveLength(1);
    expect(trashed[0]).toContain('Field Journal Draft.md');

    // Path traversal guard
    await expect(service.readFile('../../outside.txt')).rejects.toThrow(/Unsafe vault path/);

    await service.close();
  });
});
