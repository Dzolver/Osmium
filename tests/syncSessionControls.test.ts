/**
 * SSS protocol v2 and session controls (0.12): no secret on the wire, mutual key proof, signed
 * identity, per-connection keys with numbered frames, join approval, kick/block, view-only
 * access, invite rotation and expiry, and flood protection.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as Y from 'yjs';
import { WebSocket, WebSocketServer } from 'ws';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createSignedOwnership,
  generateProfileCredentials,
  randomNonce,
} from '../src/main/services/syncCrypto';
import { SyncClientService } from '../src/main/services/syncClientService';
import { SyncHostService } from '../src/main/services/syncHostService';
import { VaultService } from '../src/main/services/vaultService';
import { buildSyncShareUrl, SYNC_PROTOCOL_VERSION } from '../src/shared/sync/syncProtocol';
import { rawGuest, sleep } from './helpers/sssWire';

const cleanups: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!().catch(() => {});
});
const tmp = async (label: string) => {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), `sss-ctl-${label}-`));
  cleanups.push(() => fs.rm(d, { recursive: true, force: true }));
  return d;
};
const exists = (p: string) =>
  fs.access(p).then(
    () => true,
    () => false
  );

async function hostWith(opts: { requireApproval?: boolean } = {}) {
  const dir = await tmp('host');
  const master = generateProfileCredentials({
    displayName: 'Master',
    handle: 'm',
    avatarColor: '#111111',
  });
  const vault = new VaultService({ enableWatcher: false });
  cleanups.push(() => vault.close());
  await vault.openVault(dir);
  await vault.createNote('Story/Intro.md', 'The Iron Pact guards the northern gate.');
  await vault.saveVaultConfig({
    ...vault.getConfig()!,
    ownership: createSignedOwnership({ profile: master.profile, privateKey: master.privateKey }),
  });
  const host = new SyncHostService(vault, await tmp('ud'), {
    onStateChanged: () => {},
    onDocUpdateForRenderer: () => {},
    onAwarenessForRenderer: () => {},
  });
  cleanups.push(() => host.stop());
  const st = await host.start(master.profile, {
    port: 0,
    requireApproval: opts.requireApproval ?? false,
  });
  const info = () => {
    const u = new URL(host.getState(master.profile).lanShareUrl!);
    const key = u.searchParams.get('key')!;
    const token = u.searchParams.get('token')!;
    const link = buildSyncShareUrl({
      wsUrl: `ws://127.0.0.1:${st.port}`,
      vaultId: u.searchParams.get('vault')!,
      vaultName: 'v',
      sessionToken: token,
      secretKeyBase64: key,
      minAppVersion: '0.2.0',
    });
    return { key, token, link, url: `ws://127.0.0.1:${st.port}` };
  };
  return { dir, master, vault, host, port: st.port!, info };
}

function realClient(creds: { profile: any; privateKey: string }, wsOverride?: string) {
  const vault = new VaultService({ enableWatcher: false });
  cleanups.push(() => vault.close());
  const states: any[] = [];
  const client = new SyncClientService(vault, {
    onStateChanged: (s) => states.push(s),
    onDocUpdateForRenderer: () => {},
    onAwarenessForRenderer: () => {},
    onVaultOpenedFromSync: async (p) => {
      await vault.openVault(p);
    },
    getRunningVersion: () => '0.12.0',
    getProfilePrivateKey: () => creds.privateKey,
  });
  cleanups.push(() => client.disconnect());
  void wsOverride;
  return { vault, client, states };
}

const creds = (name: string) =>
  generateProfileCredentials({ displayName: name, handle: name, avatarColor: '#444444' });

describe('SSS v2 handshake', () => {
  it('never sends the invite key or token, and a recorded session cannot be replayed', async () => {
    const h = await hostWith();
    const { key, token, link } = h.info();
    // A sniffing relay between the collaborator and the host records every frame both ways.
    const recorded: string[] = [];
    const relay = new WebSocketServer({ port: 0 });
    cleanups.push(async () => relay.close());
    relay.on('connection', (client) => {
      const upstream = new WebSocket(`ws://127.0.0.1:${h.port}`);
      const queue: string[] = [];
      upstream.on('open', () => queue.splice(0).forEach((m) => upstream.send(m)));
      client.on('message', (m) => {
        const t = m.toString();
        recorded.push(`c2h ${t}`);
        if (upstream.readyState === WebSocket.OPEN) upstream.send(t);
        else queue.push(t);
      });
      upstream.on('message', (m) => {
        recorded.push(`h2c ${m.toString()}`);
        client.send(m.toString());
      });
    });
    await new Promise((r) => relay.on('listening', r));
    const viaRelay = link.replace(
      `127.0.0.1%3A${h.port}`,
      `127.0.0.1%3A${(relay.address() as any).port}`
    );
    expect(viaRelay).not.toBe(link);
    const guest = creds('Ana');
    const { client } = realClient(guest);
    expect((await client.inspectJoinLink(viaRelay, guest.profile)).stage).toBe('needs-folder');
    await client.finalizeSyncIntoFolder(await tmp('ana'), 'override');
    const st = await client.joinNote('Story/Intro.md');
    expect(st.text).toContain('Iron Pact');

    const wire = recorded.join('\n');
    expect(wire).not.toContain(key);
    expect(wire).not.toContain(token);
    expect(wire).not.toContain('Iron Pact'); // note text only travels encrypted

    // Replay the recorded collaborator frames on a fresh connection: the host refuses.
    const replay = new WebSocket(`ws://127.0.0.1:${h.port}`);
    const got: string[] = [];
    replay.on('message', (m) => got.push(m.toString()));
    const closed = new Promise<number>((r) => replay.on('close', (c) => r(c)));
    await new Promise((r) => replay.on('open', r));
    for (const line of recorded.filter((l) => l.startsWith('c2h ')).slice(0, 3)) {
      replay.send(line.slice(4));
      await sleep(50);
    }
    expect(await closed).toBe(4004);
    expect(got.some((g) => g.includes('"welcome"'))).toBe(false);
    expect(h.host.getState(h.master.profile).peers.filter((p) => p.role !== 'owner')).toHaveLength(
      1
    );
  });

  it('refuses a wrong key, a forged identity and a borrowed Master identity', async () => {
    const h = await hostWith();
    const { key, url } = h.info();
    const wrong = await rawGuest(url, key, {
      waitForWelcome: false,
      tamper: { wrongKey: Buffer.alloc(32, 9).toString('base64url') },
      cleanups,
    });
    expect((await wrong.closed).code).toBe(4004);

    const someone = creds('Someone');
    const forged = await rawGuest(url, key, {
      waitForWelcome: false,
      creds: creds('Forger'),
      tamper: { signWith: someone.privateKey },
      cleanups,
    });
    expect((await forged.closed).code).toBe(4005);

    const asMaster = await rawGuest(url, key, {
      waitForWelcome: false,
      tamper: { profile: { id: h.master.profile.id, displayName: 'Master' } },
      cleanups,
    });
    expect((await asMaster.closed).code).toBe(4005);

    // First key to use a profile id keeps it for the session.
    const ana = creds('Ana');
    await rawGuest(url, key, { creds: ana, cleanups });
    const impostor = await rawGuest(url, key, {
      waitForWelcome: false,
      tamper: { profile: { id: ana.profile.id, displayName: 'Ana' } },
      cleanups,
    });
    expect((await impostor.closed).code).toBe(4005);
  });

  it('a collaborator refuses a host that cannot prove the invite key', async () => {
    const key = Buffer.alloc(32, 7).toString('base64url');
    const fake = new WebSocketServer({ port: 0 });
    cleanups.push(async () => fake.close());
    fake.on('connection', (ws) =>
      ws.on('message', (m) => {
        const f = JSON.parse(m.toString());
        if (f.kind === 'hello')
          ws.send(
            JSON.stringify({
              kind: 'challenge',
              serverNonce: randomNonce(),
              hostProof: 'not-a-proof',
            })
          );
      })
    );
    await new Promise((r) => fake.on('listening', r));
    const link = buildSyncShareUrl({
      wsUrl: `ws://127.0.0.1:${(fake.address() as any).port}`,
      vaultId: 'v',
      vaultName: 'v',
      sessionToken: 't',
      secretKeyBase64: key,
      minAppVersion: '0.2.0',
    });
    const guest = creds('Careful');
    const { client } = realClient(guest);
    const res = await client.inspectJoinLink(link, guest.profile);
    expect(res.stage).toBe('error');
    expect(res.errorMessage).toMatch(/could not prove/i);
  });

  it('a replayed frame closes the connection and is not applied twice', async () => {
    const h = await hostWith();
    const { key, url } = h.info();
    const g = await rawGuest(url, key, { cleanups });
    const frame = JSON.stringify(
      g.channel!.seal({
        type: 'file-op',
        requestId: 'x',
        op: 'createNote',
        path: 'Once.md',
        contentBase64: Buffer.from('1').toString('base64'),
      })
    );
    g.ws.send(frame);
    await g.waitFor((m) => m.requestId === 'x');
    g.ws.send(frame);
    expect((await g.closed).code).toBe(4006);
    expect(
      h.host.getState(h.master.profile).pendingChanges!.filter((c) => c.path === 'Once.md')
    ).toHaveLength(1);
  });

  it('old (v1) clients are asked to update', async () => {
    const h = await hostWith();
    const ws = new WebSocket(h.info().url);
    const got: any[] = [];
    ws.on('message', (m) => got.push(JSON.parse(m.toString())));
    await new Promise((r) => ws.on('open', r));
    ws.send(
      JSON.stringify({
        kind: 'hello',
        appVersion: '0.11.1',
        protocolVersion: 1,
        token: h.info().token,
        profile: creds('Old').profile,
      })
    );
    await sleep(200);
    expect(got[0]).toMatchObject({ kind: 'upgrade-required' });
    expect(SYNC_PROTOCOL_VERSION).toBe(2);
  });
});

describe('SSS session controls', () => {
  it('asks the Master before letting anyone in; approved people can rejoin without asking', async () => {
    const h = await hostWith({ requireApproval: true });
    const { key, url, link } = h.info();
    const guest = creds('Ana');
    const { client, states } = realClient(guest);
    const joining = client.inspectJoinLink(link, guest.profile);
    let req: any = null;
    for (let i = 0; i < 60 && !req; i++) {
      await sleep(50);
      req = h.host.getState(h.master.profile).joinRequests?.[0];
    }
    expect(req).toMatchObject({ profile: { displayName: 'Ana' } });
    expect(req.fingerprint).toMatch(/^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/);
    expect(states.some((s) => s.joinStatus === 'waiting-approval')).toBe(true);
    await h.host.approveJoin(req.requestId, 'edit');
    expect((await joining).stage).toBe('needs-folder');
    await client.disconnect();

    // Same key again: straight in.
    const again = await rawGuest(url, key, { creds: guest, cleanups });
    expect(again.inbox.find((m) => m.type === 'welcome').access).toBe('edit');

    // Someone else: denied.
    const other = await rawGuest(url, key, { waitForWelcome: false, cleanups });
    expect(await other.waitFor((m) => m.type === 'join-pending')).toBeTruthy();
    const otherReq = h.host
      .getState(h.master.profile)
      .joinRequests!.find((r) => r.profile.displayName === 'Raw')!;
    h.host.denyJoin(otherReq.requestId);
    expect(await other.waitFor((m) => m.type === 'join-denied')).toBeTruthy();
    expect((await other.closed).code).toBe(4009);
  });

  it('a pending collaborator can send nothing before approval', async () => {
    const h = await hostWith({ requireApproval: true });
    const { key, url } = h.info();
    const g = await rawGuest(url, key, { waitForWelcome: false, cleanups });
    await g.waitFor((m) => m.type === 'join-pending');
    g.send({ type: 'file-op', requestId: 'early', op: 'createNote', path: 'Early.md' });
    await sleep(300);
    expect(g.inbox.some((m) => m.requestId === 'early')).toBe(false);
    expect(h.host.getState(h.master.profile).pendingChanges ?? []).toHaveLength(0);
  });

  it('view-only collaborators can read but every edit is refused', async () => {
    const h = await hostWith({ requireApproval: true });
    const { key, url } = h.info();
    const g = await rawGuest(url, key, { waitForWelcome: false, cleanups });
    await g.waitFor((m) => m.type === 'join-pending');
    await h.host.approveJoin(h.host.getState(h.master.profile).joinRequests![0].requestId, 'view');
    const welcome = await g.waitFor((m) => m.type === 'welcome');
    expect(welcome.access).toBe('view');
    expect(h.host.getState(h.master.profile).peers.find((p) => p.role === 'viewer')).toBeTruthy();

    const st = await g.rpc({ type: 'y-join-note', notePath: 'Story/Intro.md' });
    expect(st.text).toContain('Iron Pact');
    const d = new Y.Doc();
    Y.applyUpdate(d, Buffer.from(st.updateBase64, 'base64'));
    const sv = Y.encodeStateVector(d);
    d.getText('content').insert(0, 'VANDAL ');
    g.send({
      type: 'y-update',
      notePath: 'Story/Intro.md',
      updateBase64: Buffer.from(Y.encodeStateAsUpdate(d, sv)).toString('base64'),
    });
    await sleep(500);
    expect(await fs.readFile(path.join(h.dir, 'Story/Intro.md'), 'utf-8')).not.toContain('VANDAL');
    expect(g.inbox.some((m) => m.type === 'error' && /not edit/.test(m.message))).toBe(true);
    for (const m of [
      { type: 'file-op', op: 'createNote', path: 'X.md' },
      { type: 'lock-req', notePath: 'Story/Intro.md', from: 0, to: 3 },
    ]) {
      const r = await g.rpc(m);
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/not edit/);
    }

    // Promote to editor live.
    const peerId = h.host
      .getState(h.master.profile)
      .peers.find((p) => p.role === 'viewer')!.peerId!;
    h.host.setPeerAccess(peerId, 'edit');
    expect(await g.waitFor((m) => m.type === 'access-update' && m.access === 'edit')).toBeTruthy();
    expect((await g.rpc({ type: 'file-op', op: 'createNote', path: 'Now.md' })).ok).toBe(true);
  });

  it('kick removes someone; kick with block keeps their key out', async () => {
    const h = await hostWith();
    const { key, url } = h.info();
    const ana = creds('Ana');
    const g = await rawGuest(url, key, { creds: ana, cleanups });
    const peerId = h.host
      .getState(h.master.profile)
      .peers.find((p) => p.profile.displayName === 'Ana')!.peerId!;
    h.host.kickPeer(peerId, true);
    expect(await g.waitFor((m) => m.type === 'kicked')).toBeTruthy();
    expect((await g.closed).code).toBe(4010);
    const back = await rawGuest(url, key, { creds: ana, waitForWelcome: false, cleanups });
    expect((await back.closed).code).toBe(4007);
  });

  it('a new invite link keeps people connected but retires the old link; expired links are refused', async () => {
    const h = await hostWith();
    const before = h.info();
    const g = await rawGuest(before.url, before.key, { cleanups });
    h.host.rotateInvite();
    const after = h.info();
    expect(after.key).not.toBe(before.key);
    // Old link no longer works for new joins
    const late = await rawGuest(before.url, before.key, { waitForWelcome: false, cleanups });
    expect((await late.closed).code).toBe(4004);
    // Existing collaborator keeps working
    expect((await g.rpc({ type: 'y-join-note', notePath: 'Story/Intro.md' })).text).toContain(
      'Iron Pact'
    );
    // New link works
    await rawGuest(after.url, after.key, { cleanups });
    // Expiry
    (h.host as any).inviteExpiresAt = Date.now() - 1;
    const expired = await rawGuest(after.url, after.key, { waitForWelcome: false, cleanups });
    expect((await expired.closed).code).toBe(4004);
    expect(expired.inbox[0].message).toMatch(/expired/i);
  });

  it('a flooding collaborator is cut off without hurting the host', async () => {
    const h = await hostWith();
    const { key, url } = h.info();
    const flood = await rawGuest(url, key, { cleanups });
    for (let i = 0; i < 7000; i++)
      flood.send({ type: 'y-awareness', notePath: 'Story/Intro.md', awarenessBase64: 'AA==' });
    expect((await flood.closed).code).toBe(4008);
    const fine = await rawGuest(url, key, { cleanups });
    expect((await fine.rpc({ type: 'y-join-note', notePath: 'Story/Intro.md' })).text).toContain(
      'Iron Pact'
    );
    expect(await exists(h.dir)).toBe(true);
  });
});

describe('key fingerprints', () => {
  it('the profile window shows the same fingerprint the Master sees', async () => {
    const { keyFingerprint } = await import('../src/main/services/syncHostService');
    const c = creds('Finger');
    const buf = await globalThis.crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(c.profile.publicKey)
    );
    const hex = Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 16)
      .toUpperCase();
    expect(hex.match(/.{4}/g)!.join('-')).toBe(keyFingerprint(c.profile.publicKey));
  });
});

describe('chronology in a session', () => {
  it('sends the calendar to joiners; a collaborator calendar change waits for the Master', async () => {
    const h = await hostWith();
    await h.vault.saveVaultConfig({
      ...h.vault.getConfig()!,
      chronology: { calendar: { monthsPerYear: 13, daysPerMonth: 28 } },
    });
    const { link, key, url } = h.info();
    const guest = creds('Ana');
    const { client, vault: gv } = realClient(guest);
    await client.inspectJoinLink(link, guest.profile);
    await client.finalizeSyncIntoFolder(await tmp('ana-chrono'), 'override');
    expect(gv.getConfig()!.chronology).toEqual({
      calendar: { monthsPerYear: 13, daysPerMonth: 28 },
    });

    await client.requestCalendarChange({ monthsPerYear: 10, daysPerMonth: 36 }, 2);
    const [item] = h.host.getState(h.master.profile).pendingChanges!;
    expect(item).toMatchObject({
      kind: 'calendar',
      calendar: { monthsPerYear: 10, daysPerMonth: 36 },
      conflicts: 2,
      authorName: 'Ana',
    });
    expect(h.vault.getConfig()!.chronology!.calendar.monthsPerYear).toBe(13);

    const watcher = await rawGuest(url, key, { cleanups });
    await h.host.approvePendingChange(item.id);
    expect(h.vault.getConfig()!.chronology!.calendar).toEqual({
      monthsPerYear: 10,
      daysPerMonth: 36,
    });
    expect(await watcher.waitFor((m) => m.type === 'chronology-update')).toBeTruthy();
    for (let i = 0; i < 40 && gv.getConfig()!.chronology!.calendar.monthsPerYear !== 10; i++)
      await sleep(25);
    expect(gv.getConfig()!.chronology!.calendar).toEqual({ monthsPerYear: 10, daysPerMonth: 36 });
    // The config file itself never travelled
    expect(watcher.inbox.some((m) => m.type === 'file-op' && /\.osmium/.test(m.path ?? ''))).toBe(
      false
    );
  });

  it('view-only collaborators cannot propose a calendar', async () => {
    const h = await hostWith({ requireApproval: true });
    const { key, url } = h.info();
    const g = await rawGuest(url, key, { waitForWelcome: false, cleanups });
    await g.waitFor((m) => m.type === 'join-pending');
    await h.host.approveJoin(h.host.getState(h.master.profile).joinRequests![0].requestId, 'view');
    await g.waitFor((m) => m.type === 'welcome');
    const r = await g.rpc({
      type: 'chronology-request',
      calendar: { monthsPerYear: 2, daysPerMonth: 2 },
      conflicts: 0,
    });
    expect(r.ok).toBe(false);
    expect(h.host.getState(h.master.profile).pendingChanges ?? []).toHaveLength(0);
  });
});
