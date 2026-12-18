/**
 * Strata over SSS (0.13): the host's city layout reaches collaborators (in parts when large),
 * collaborators get the host's building shapes, and nothing a collaborator sends can change the
 * host's layout.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createSignedOwnership, generateProfileCredentials } from '../src/main/services/syncCrypto';
import { SyncClientService } from '../src/main/services/syncClientService';
import { SyncHostService } from '../src/main/services/syncHostService';
import { VaultService } from '../src/main/services/vaultService';
import type { StrataLayoutFile } from '../src/shared/strata/strataLayoutFile';
import { buildSyncShareUrl } from '../src/shared/sync/syncProtocol';
import { rawGuest, sleep } from './helpers/sssWire';

const cleanups: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!().catch(() => {});
});
const tmp = async (label: string) => {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), `sss-strata-${label}-`));
  cleanups.push(() => fs.rm(d, { recursive: true, force: true }));
  return d;
};

const layoutOf = (n: number, sig: string): StrataLayoutFile => {
  const positions: Record<string, [number, number]> = {};
  for (let i = 0; i < n; i++) positions[`Notes/Note ${i}.md`] = [i, -i / 2];
  return { version: 1, signature: sig, positions };
};

async function host() {
  const dir = await tmp('host');
  const master = generateProfileCredentials({
    displayName: 'Master',
    handle: 'm',
    avatarColor: '#111111',
  });
  const vault = new VaultService({ enableWatcher: false });
  cleanups.push(() => vault.close());
  await vault.openVault(dir);
  await vault.createNote('Notes/Note 0.md', '---\nstart: 1\n---\n# Note 0');
  await vault.saveVaultConfig({
    ...vault.getConfig()!,
    ownership: createSignedOwnership({ profile: master.profile, privateKey: master.privateKey }),
    chronology: {
      calendar: { monthsPerYear: 12, daysPerMonth: 30 },
      strataShapes: { g1: 'hexagon' },
    },
  });
  await vault.writeStrataLayout(layoutOf(3, 'small'));
  const h = new SyncHostService(vault, await tmp('ud'), {
    onStateChanged: () => {},
    onDocUpdateForRenderer: () => {},
    onAwarenessForRenderer: () => {},
  });
  cleanups.push(() => h.stop());
  const st = await h.start(master.profile, { port: 0, requireApproval: false });
  const u = new URL(h.getState(master.profile).lanShareUrl!);
  const key = u.searchParams.get('key')!;
  const link = buildSyncShareUrl({
    wsUrl: `ws://127.0.0.1:${st.port}`,
    vaultId: u.searchParams.get('vault')!,
    vaultName: 'v',
    sessionToken: u.searchParams.get('token')!,
    secretKeyBase64: key,
    minAppVersion: '0.2.0',
  });
  return { dir, vault, h, key, link, url: `ws://127.0.0.1:${st.port}` };
}

describe('Strata over SSS', () => {
  it('sends the layout on join and in parts when it changes; guests cannot change it', async () => {
    const H = await host();
    const g = await rawGuest(H.url, H.key, { name: 'Ana', cleanups });
    const first = await g.waitFor((m) => m.type === 'strata-layout');
    expect(first).toMatchObject({ signature: 'small', part: 0, parts: 1 });
    expect(Object.keys(first.positions)).toHaveLength(3);
    const welcome = g.inbox.find((m) => m.type === 'welcome');
    expect(welcome.chronology.strataShapes).toEqual({ g1: 'hexagon' });

    await H.h.broadcastStrataLayout(layoutOf(45_000, 'big'));
    await g.waitFor(
      (m) => m.type === 'strata-layout' && m.signature === 'big' && m.part === 2,
      10_000
    );
    const parts = g.inbox.filter((m) => m.type === 'strata-layout' && m.signature === 'big');
    expect(parts.map((p) => p.part)).toEqual([0, 1, 2]);
    expect(parts.reduce((s, p) => s + Object.keys(p.positions).length, 0)).toBe(45_000);

    // A collaborator sending a layout changes nothing on the host.
    g.send({
      type: 'strata-layout',
      signature: 'evil',
      part: 0,
      parts: 1,
      positions: { 'Notes/Note 0.md': [9e5, 9e5] },
    });
    await sleep(300);
    const onDisk = await H.vault.readStrataLayout();
    expect(onDisk?.signature).toBe('small');
  }, 30_000);

  it("a real client assembles the layout and keeps the host's shapes", async () => {
    const H = await host();
    await H.vault.writeStrataLayout(layoutOf(25_000, 'mid'));
    const creds = generateProfileCredentials({
      displayName: 'Bo',
      handle: 'bo',
      avatarColor: '#444444',
    });
    const vault = new VaultService({ enableWatcher: false });
    cleanups.push(() => vault.close());
    const got: StrataLayoutFile[] = [];
    const client = new SyncClientService(vault, {
      onStateChanged: () => {},
      onDocUpdateForRenderer: () => {},
      onAwarenessForRenderer: () => {},
      onVaultOpenedFromSync: async (p) => {
        await vault.openVault(p);
      },
      onStrataLayout: (l) => got.push(l),
      getRunningVersion: () => '0.13.0',
      getProfilePrivateKey: () => creds.privateKey,
    });
    cleanups.push(() => client.disconnect());
    expect((await client.inspectJoinLink(H.link, creds.profile)).stage).toBe('needs-folder');
    await client.finalizeSyncIntoFolder(await tmp('bo'), 'override');
    for (let i = 0; i < 50 && !got.length; i++) await sleep(100);
    expect(got).toHaveLength(1);
    expect(Object.keys(got[0].positions)).toHaveLength(25_000);
    expect(client.getStrataLayout()?.signature).toBe('mid');
    expect(vault.getConfig()?.chronology?.strataShapes).toEqual({ g1: 'hexagon' });
    await client.disconnect();
    expect(client.getStrataLayout()).toBeNull();
  }, 30_000);
});
