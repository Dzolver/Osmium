import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MapLocations } from '../src/main/services/mapLocations';
import { MapPacks } from '../src/main/services/mapPacks';
import { VaultService } from '../src/main/services/vaultService';
import { emptyMap, parseMap, serializeMap } from '../src/shared/map/mapDoc';
import { STAMP_PACK_SOURCE, STAMP_PACKS } from '../src/shared/map/stamps';
import type { MapDoc } from '../src/shared/map/mapTypes';

const open: Array<{ dir: string; vault?: VaultService; keeper?: MapLocations }> = [];
afterEach(async () => {
  for (const o of open.splice(0)) {
    o.keeper?.stop();
    await o.vault?.close();
    await fs.rm(o.dir, { recursive: true, force: true });
  }
});

async function setup(files: Record<string, string>) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'osmium-map-'));
  for (const [p, t] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(dir, p)), { recursive: true });
    await fs.writeFile(path.join(dir, p), t);
  }
  const vault = new VaultService({ enableWatcher: false });
  await vault.openVault(dir);
  let allowed = true;
  const keeper = new MapLocations({
    vaultPath: () => vault.getVaultPath(), entries: () => vault.getSnapshot().entries, readFile: (p) => vault.readFile(p), writeNotes: (n) => vault.writeNotes(n), allowed: () => allowed,
  });
  open.push({ dir, vault, keeper });
  return { dir, vault, keeper, allow: (v: boolean) => (allowed = v), tags: (p: string) => vault.getSnapshot().notes[p]?.tags ?? [], read: (p: string) => fs.readFile(path.join(dir, p), 'utf-8') };
}
const world = (more: Partial<MapDoc>): string => serializeMap({ ...emptyMap(3840, 2160, 1, 'world'), ...more });
const spot = (id: string, name: string, map?: string) => ({ id, name, x: 50, y: 50, r: 2, ...(map ? { map } : {}) });
const border = { id: 'b', name: 'Ash', p: [[0, 0], [100, 0], [100, 100], [0, 100]], c: 0 };

describe('location tags from maps', () => {
  it('sets, moves and removes tags, and leaves other tags alone', async () => {
    const v = await setup({
      'World.osmap': world({ borders: [border], places: [spot('p', 'Harbor')], notes: [{ id: 'n', file: 'Inn.md', x: 10, y: 10 }] }),
      'Inn.md': '---\ntags: [tavern, location/Handmade]\n---\nHello', 'Other.md': 'Nothing',
    });
    expect(await v.keeper.run()).toBe(1);
    expect(v.tags('Inn.md')).toEqual(['tavern', 'location/Handmade', 'location/World/Ash']);
    expect(await v.read('Other.md')).toBe('Nothing');
    await v.vault.writeFile('World.osmap', world({ borders: [border], places: [spot('p', 'Harbor')], notes: [{ id: 'n', file: 'Inn.md', x: 10, y: 10, place: 'p' }] }));
    await v.keeper.run();
    expect(v.tags('Inn.md')).toEqual(['tavern', 'location/Handmade', 'location/World/Ash/Harbor']);
    await v.vault.writeFile('World.osmap', world({}));
    await v.keeper.run();
    expect(v.tags('Inn.md')).toEqual(['tavern', 'location/Handmade']);
    expect(await v.read('Inn.md')).toContain('Hello');
  });

  it('0.34: a note taken off its map in a year ends then, and undo takes that back', async () => {
    const pin = { id: 'n', file: 'Aria.md', x: 10, y: 10 };
    const v = await setup({ 'World.osmap': world({ borders: [border], notes: [pin, { ...pin, id: 'm', file: 'Old.md', e: 900 }] }), 'Aria.md': '# Aria', 'Old.md': '---\nend: 850\n---\nOld' });
    await v.keeper.run();
    expect(await v.read('Old.md')).toContain('end: 850');
    await v.vault.writeFile('World.osmap', world({ borders: [border], notes: [{ ...pin, e: 1200 }] }));
    await v.keeper.run();
    expect(await v.read('Aria.md')).toContain('end: 1200');
    expect(v.tags('Aria.md')).toEqual(['location/World/Ash']);
    // On another map from then on: it lives.
    await v.vault.writeFile('Town.osmap', world({ id: 'town', notes: [{ ...pin, s: 1200 }] }));
    await v.keeper.run();
    expect(await v.read('Aria.md')).not.toContain('end:');
    await v.vault.writeFile('Town.osmap', world({ id: 'town' }));
    await v.keeper.run();
    expect(await v.read('Aria.md')).toContain('end: 1200');
    await v.vault.writeFile('World.osmap', world({ borders: [border], notes: [pin] }));
    await v.keeper.run();
    expect(await v.read('Aria.md')).not.toContain('end:');
  });

  it('follows renamed maps, renamed notes and newly linked maps', async () => {
    const v = await setup({
      'Maps/World.osmap': world({ places: [spot('p', 'Silverhold')] }),
      'Maps/Town.osmap': serializeMap({ ...emptyMap(3840, 2160, 1, 'town'), places: [spot('h', 'Harbor')], notes: [{ id: 'n', file: 'Inn.md', x: 0, y: 0, place: 'h' }] }),
      'Inn.md': 'x',
    });
    await v.keeper.run();
    expect(v.tags('Inn.md')).toEqual(['location/Town/Harbor']);
    await v.vault.writeFile('Maps/World.osmap', world({ places: [spot('p', 'Silverhold', 'Maps/Town.osmap')] }));
    await v.keeper.run();
    expect(v.tags('Inn.md')).toEqual(['location/World/Silverhold/Harbor']);
    await v.vault.renameEntry('Maps/Town.osmap', 'Cities/City.osmap');
    await v.vault.renameEntry('Inn.md', 'Pubs/Tavern.md');
    await v.keeper.moved('Inn.md', 'Pubs/Tavern.md');
    await v.vault.renameEntry('Maps/World.osmap', 'Maps/Earth.osmap');
    expect(parseMap(await v.read('Maps/Earth.osmap'))!.places[0].map).toBe('Cities/City.osmap');
    expect(parseMap(await v.read('Cities/City.osmap'))!.notes[0].file).toBe('Pubs/Tavern.md');
    await v.keeper.run();
    expect(v.tags('Pubs/Tavern.md')).toEqual(['location/Earth/Silverhold/Harbor']);
    expect((await v.keeper.index()).find((m) => m.path === 'Cities/City.osmap')).toMatchObject({ names: ['Earth', 'Silverhold'], notes: ['Pubs/Tavern.md'] });
  });

  it('keeps tags when a map is deleted or damaged, and doesn’t bring back a tag someone removed', async () => {
    const map = world({ borders: [border], notes: [{ id: 'n', file: 'Inn.md', x: 10, y: 10 }] });
    const v = await setup({ 'World.osmap': map, 'Inn.md': 'x' });
    await v.keeper.run();
    await v.vault.writeFile('World.osmap', '{ broken');
    await v.keeper.run();
    expect(v.tags('Inn.md')).toEqual(['location/World/Ash']);
    await v.vault.writeFile('World.osmap', map);
    await v.vault.writeFile('Inn.md', 'x');
    (v.keeper as unknown as { recent: Map<string, unknown> }).recent.clear();
    await v.keeper.run();
    expect(v.tags('Inn.md')).toEqual([]);
    await v.vault.writeFile('Inn.md', '---\ntags: [location/World/Ash]\n---\nx');
    await v.vault.deleteEntry('World.osmap');
    await v.keeper.run();
    expect(v.tags('Inn.md')).toEqual(['location/World/Ash']);
  });

  it('writes again when an editor put the old text back', async () => {
    const v = await setup({ 'World.osmap': world({ notes: [{ id: 'n', file: 'Inn.md', x: 10, y: 10 }] }), 'Inn.md': 'x' });
    await v.keeper.run();
    await v.vault.writeFile('Inn.md', 'x and more');
    await v.keeper.run();
    expect(await v.read('Inn.md')).toContain('x and more');
    expect(v.tags('Inn.md')).toEqual(['location/World']);
  });

  it('does nothing in someone else’s session, and tags many notes in one go', async () => {
    const notes = Array.from({ length: 1500 }, (_, i) => ({ id: `n${i}`, file: `N/${i}.md`, x: i % 200, y: 50 }));
    const v = await setup({ 'World.osmap': world({ borders: [border], notes }), ...Object.fromEntries(notes.map((n) => [n.file, `Note ${n.id}`])) });
    v.allow(false);
    expect(await v.keeper.run()).toBe(0);
    v.allow(true);
    const t = performance.now();
    expect(await v.keeper.run()).toBe(1500);
    console.log(`1,500 notes tagged in ${Math.round(performance.now() - t)} ms`);
    expect(v.tags('N/150.md')).toEqual(['location/World']);
    expect(v.tags('N/50.md')).toEqual(['location/World/Ash']);
  });
});

describe('stamp pack downloads', () => {
  const pack = STAMP_PACKS.find((p) => p.id === 'ruins-wrecks')!;
  const good = () => fs.readFile(path.resolve(__dirname, '../stamp-packs', pack.file));
  async function packs(answer: (url: string) => Promise<Response>) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'osmium-packs-'));
    open.push({ dir });
    return { dir, packs: new MapPacks(() => path.join(dir, 'p'), answer, () => undefined) };
  }
  it('downloads, reads and removes a pack', async () => {
    const asked: string[] = [];
    const { packs: p } = await packs(async (u) => { asked.push(u); return new Response(await good()); });
    expect(await p.read(pack.id)).toBeNull();
    await p.download(pack.id);
    expect(asked).toEqual([`${STAMP_PACK_SOURCE}${pack.file}`]);
    expect((await p.list()).filter((s) => s.installed).map((s) => s.id)).toEqual(['starter', pack.id]);
    expect((await p.read(pack.id))!.length).toBe(pack.bytes);
    await p.remove(pack.id);
    expect(await p.read(pack.id)).toBeNull();
  });
  it('refuses files that differ, are too large or missing', async () => {
    const bad = await good();
    bad[500] ^= 1;
    for (const [body, status] of [[bad, 200], [Buffer.concat([bad, bad]), 200], [Buffer.from('no'), 404]] as const) {
      const { dir, packs: p } = await packs(async () => new Response(new Uint8Array(body), { status }));
      await p.download(pack.id);
      expect((await p.list()).find((s) => s.id === pack.id)).toMatchObject({ installed: false, busy: false, error: expect.any(String) });
      expect(await fs.readdir(path.join(dir, 'p')).catch(() => [])).toEqual([]);
    }
  });
  it('ignores ids it doesn’t know', async () => {
    const { packs: p } = await packs(async () => { throw new Error('asked'); });
    for (const id of ['../x', 'starter', 5, null]) { await p.download(id); await p.remove(id); expect(await p.read(id)).toBeNull(); }
  });
});
