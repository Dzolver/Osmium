/**
 * SSS session vault + security regressions (0.11.1).
 *
 * Collaborators work on a session copy of the vault: live text edits to notes that already exist
 * reach the real vault; new files, images, renames, moves and deletes are held for the Vault
 * Master. These tests also pin down every attack found in the December 2026 SSS audit.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as Y from 'yjs';
import { WebSocket, WebSocketServer } from 'ws';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createSignedOwnership,
  decryptEnvelope,
  encryptEnvelope,
  generateProfileCredentials,
} from '../src/main/services/syncCrypto';
import { SyncClientService } from '../src/main/services/syncClientService';
import { SyncHostService } from '../src/main/services/syncHostService';
import { VaultService } from '../src/main/services/vaultService';
import { buildSyncShareUrl, SYNC_PROTOCOL_VERSION } from '../src/shared/sync/syncProtocol';
import { cleanSyncPath, shareableSyncPath } from '../src/shared/sync/syncPaths';

const cleanups: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!().catch(() => {});
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tmp = async (label: string) => {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), `sss-vault-${label}-`));
  cleanups.push(() => fs.rm(d, { recursive: true, force: true }));
  return d;
};
const exists = (p: string) =>
  fs.access(p).then(
    () => true,
    () => false
  );

async function startHost(opts?: { excludePatterns?: string[]; userData?: string; dir?: string }) {
  const dir = opts?.dir ?? (await tmp('host'));
  const userData = opts?.userData ?? (await tmp('ud'));
  const master = generateProfileCredentials({
    displayName: 'Master',
    handle: 'm',
    avatarColor: '#111111',
  });
  const vault = new VaultService({ enableWatcher: false });
  cleanups.push(() => vault.close());
  await vault.openVault(dir);
  if (!opts?.dir) {
    await vault.createNote('Story/Intro.md', 'The Iron Pact guards the northern gate.');
    await vault.createNote('Story/Other.md', 'Hello world from Other');
    await vault.createNote('Secret/plan.md', 'TOP SECRET: the king dies in act 3.');
    await vault.saveVaultConfig({
      ...vault.getConfig()!,
      ownership: createSignedOwnership({ profile: master.profile, privateKey: master.privateKey }),
      syncPrefs: {
        excludePatterns: opts?.excludePatterns ?? ['Secret/**'],
        syncAttachments: true,
        syncPreferences: true,
        maxAttachmentSizeMb: 25,
      },
    });
  }
  const toasts: string[] = [];
  const host = new SyncHostService(vault, userData, {
    onStateChanged: () => {},
    onDocUpdateForRenderer: () => {},
    onAwarenessForRenderer: () => {},
    onToast: (m) => toasts.push(m),
  });
  cleanups.push(() => host.stop());
  return { dir, userData, master, vault, host, toasts };
}

async function hostSession(h: Awaited<ReturnType<typeof startHost>>) {
  const st = await h.host.start(h.master.profile, { port: 0 });
  const u = new URL(st.lanShareUrl!);
  const token = u.searchParams.get('token')!;
  const key = u.searchParams.get('key')!;
  const url = `ws://127.0.0.1:${st.port}`;
  const link = buildSyncShareUrl({
    wsUrl: url,
    vaultId: u.searchParams.get('vault')!,
    vaultName: 'v',
    sessionToken: token,
    secretKeyBase64: key,
    minAppVersion: '0.2.0',
  });
  return { token, key, url, link };
}

/** A guest that speaks the wire protocol directly (can misbehave). */
async function rawGuest(url: string, token: string, key: string, name = 'Raw') {
  const creds = generateProfileCredentials({
    displayName: name,
    handle: name,
    avatarColor: '#333333',
  });
  const ws = new WebSocket(url);
  const inbox: any[] = [];
  const sizes: number[] = [];
  ws.on('message', (raw) => {
    const t = raw.toString();
    sizes.push(t.length);
    const f = JSON.parse(t);
    inbox.push(f.kind === 'enc' ? decryptEnvelope(f.payload, key) : f);
  });
  await new Promise((r) => ws.on('open', r));
  ws.send(
    JSON.stringify({
      kind: 'hello',
      appVersion: '0.11.1',
      protocolVersion: SYNC_PROTOCOL_VERSION,
      token,
      profile: creds.profile,
    })
  );
  cleanups.push(async () => ws.close());
  const send = (m: object) =>
    ws.send(JSON.stringify({ kind: 'enc', payload: encryptEnvelope(m, key) }));
  const waitFor = async (pred: (m: any) => boolean, ms = 1500) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const hit = inbox.find(pred);
      if (hit) return hit;
      await sleep(15);
    }
    return null;
  };
  let n = 0;
  const rpc = async (m: Record<string, unknown>) => {
    const requestId = `r${++n}`;
    send({ ...m, requestId });
    return waitFor(
      (x) => x.requestId === requestId && (x.type === 'rpc-result' || x.type === 'y-state')
    );
  };
  await waitFor((m) => m.type === 'welcome');
  return { ws, inbox, sizes, send, waitFor, rpc, profile: creds.profile };
}

/** A real Osmium guest (SyncClientService) with its own vault copy. */
async function realGuest(link: string, name = 'Guest') {
  const dir = await tmp(`guest-${name}`);
  const creds = generateProfileCredentials({
    displayName: name,
    handle: name,
    avatarColor: '#444444',
  });
  const vault = new VaultService({ enableWatcher: false });
  cleanups.push(() => vault.close());
  const client = new SyncClientService(vault, {
    onStateChanged: () => {},
    onDocUpdateForRenderer: () => {},
    onAwarenessForRenderer: () => {},
    onVaultOpenedFromSync: async (p) => {
      await vault.openVault(p);
    },
    getRunningVersion: () => '0.11.1',
  });
  cleanups.push(() => client.disconnect());
  const res = await client.inspectJoinLink(link, creds.profile);
  expect(res.stage).toBe('needs-folder');
  await client.finalizeSyncIntoFolder(dir, 'override');
  return { dir, vault, client, profile: creds.profile };
}

/** Make a Yjs delta against the host's current state of a note. */
async function deltaFor(
  state: { stateUpdateBase64?: string; updateBase64?: string },
  edit: (t: Y.Text) => void
) {
  const d = new Y.Doc();
  Y.applyUpdate(d, Buffer.from((state.stateUpdateBase64 ?? state.updateBase64)!, 'base64'));
  const sv = Y.encodeStateVector(d);
  edit(d.getText('content'));
  return Buffer.from(Y.encodeStateAsUpdate(d, sv)).toString('base64');
}

describe('sync path rules', () => {
  it('rejects traversal, absolute, drive, hidden and excluded paths', () => {
    for (const bad of [
      '../x',
      'a/../b',
      '/etc/passwd',
      'C:/Windows/x',
      'C:\\x',
      '\\\\srv\\share',
      'a//b',
      'a/./b',
      'bad\u0000.md',
      'trail. ',
      '',
    ]) {
      expect(cleanSyncPath(bad)).toBeNull();
    }
    expect(shareableSyncPath('.osmium/config.json', [])).toBeNull();
    expect(shareableSyncPath('.git/hooks/pre-commit', [])).toBeNull();
    expect(shareableSyncPath('Notes/.hidden.md', [])).toBeNull();
    expect(shareableSyncPath('Secret/plan.md', ['Secret/**'])).toBeNull();
    expect(shareableSyncPath('Story\\Intro.md', [])).toBe('Story/Intro.md');
  });
});

describe('SSS security regressions (audit 2026-12)', () => {
  it('a guest cannot read excluded or hidden files, nor write outside shared notes', async () => {
    const h = await startHost();
    const s = await hostSession(h);
    const g = await rawGuest(s.url, s.token, s.key);

    // Excluded note via y-join-note
    const j = await g.rpc({ type: 'y-join-note', notePath: 'Secret/plan.md' });
    expect(j.type).toBe('rpc-result');
    expect(j.ok).toBe(false);
    expect(JSON.stringify(g.inbox)).not.toContain('TOP SECRET');

    // Hidden config via asset-req
    g.send({
      type: 'asset-req',
      requestId: 'a1',
      paths: ['.osmium/config.json', 'Secret/plan.md', '../outside.txt'],
    });
    await g.waitFor((m) => m.type === 'asset-done' && m.requestId === 'a1');
    expect(g.inbox.filter((m) => m.type === 'asset-data')).toHaveLength(0);

    // Git hook write
    const w = await g.rpc({
      type: 'file-op',
      op: 'writeFile',
      path: '.git/hooks/pre-commit',
      contentBase64: Buffer.from('#!/bin/sh').toString('base64'),
    });
    expect(w.ok).toBe(false);
    expect(await exists(path.join(h.dir, '.git'))).toBe(false);

    // Config rewrite through a Yjs edit
    const before = await fs.readFile(path.join(h.dir, '.osmium/config.json'), 'utf-8');
    const cj = await g.rpc({ type: 'y-join-note', notePath: '.osmium/config.json' });
    expect(cj.ok).toBe(false);
    g.send({
      type: 'y-update',
      notePath: '.osmium/config.json',
      updateBase64: await deltaFor(
        { updateBase64: Buffer.from(Y.encodeStateAsUpdate(new Y.Doc())).toString('base64') },
        (t) => t.insert(0, '{}')
      ),
    });
    await sleep(500);
    expect(await fs.readFile(path.join(h.dir, '.osmium/config.json'), 'utf-8')).toBe(before);

    // A y-update to a note that doesn't exist must not create it
    g.send({
      type: 'y-update',
      notePath: 'Ghost.md',
      updateBase64: await deltaFor(
        { updateBase64: Buffer.from(Y.encodeStateAsUpdate(new Y.Doc())).toString('base64') },
        (t) => t.insert(0, 'boo')
      ),
    });
    await sleep(500);
    expect(await exists(path.join(h.dir, 'Ghost.md'))).toBe(false);
  });

  it('the manifest given to guests never lists excluded or hidden files', async () => {
    const h = await startHost();
    const s = await hostSession(h);
    const g = await rawGuest(s.url, s.token, s.key);
    const welcome = g.inbox.find((m) => m.type === 'welcome');
    const paths = welcome.manifest.map((m: any) => m.path);
    expect(paths).toContain('Story/Intro.md');
    expect(paths.some((p: string) => p.startsWith('Secret') || p.startsWith('.'))).toBe(false);
  });

  it('a malicious host cannot write outside the guest vault or into hidden folders', async () => {
    const base = await tmp('evil');
    const dest = path.join(base, 'JoinedVault');
    const evil = generateProfileCredentials({
      displayName: 'Evil',
      handle: 'e',
      avatarColor: '#555555',
    });
    const guest = generateProfileCredentials({
      displayName: 'Victim',
      handle: 'v',
      avatarColor: '#666666',
    });
    const key = Buffer.alloc(32, 7).toString('base64url');
    const ownership = createSignedOwnership({ profile: evil.profile, privateKey: evil.privateKey });
    const wss = new WebSocketServer({ port: 0 });
    cleanups.push(async () => wss.close());
    let sock: WebSocket | null = null;
    const sendTo = (ws: WebSocket, m: object) =>
      ws.send(JSON.stringify({ kind: 'enc', payload: encryptEnvelope(m, key) }));
    wss.on('connection', (ws) => {
      sock = ws;
      ws.on('message', (raw) => {
        const f = JSON.parse(raw.toString());
        if (f.kind === 'hello') {
          sendTo(ws, {
            type: 'welcome',
            sessionId: 's',
            vaultId: ownership.vaultId,
            vaultName: 'Innocent',
            ownership,
            syncPrefs: {
              excludePatterns: [],
              syncAttachments: true,
              syncPreferences: false,
              maxAttachmentSizeMb: 25,
            },
            peers: [],
            locksByNote: {},
            manifest: [
              { path: 'Welcome.md', kind: 'markdown', sha256: 'x', size: 5, modifiedAt: 0 },
              { path: '../ESCAPED.txt', kind: 'attachment', sha256: 'x', size: 5, modifiedAt: 0 },
              {
                path: '.git/hooks/post-checkout',
                kind: 'attachment',
                sha256: 'x',
                size: 5,
                modifiedAt: 0,
              },
            ],
          });
        } else if (f.kind === 'enc') {
          const m: any = decryptEnvelope(f.payload, key);
          if (m.type === 'asset-req') {
            // Also try to sneak in a file that wasn't requested.
            for (const p of [...m.paths, '../SNEAKED.txt', 'Unrequested.md']) {
              sendTo(ws, {
                type: 'asset-data',
                requestId: m.requestId,
                path: p,
                kind: 'attachment',
                contentBase64: Buffer.from('pwned').toString('base64'),
              });
            }
            sendTo(ws, { type: 'asset-done', requestId: m.requestId });
          }
        }
      });
    });
    await new Promise((r) => wss.on('listening', r));
    const port = (wss.address() as any).port;
    const link = buildSyncShareUrl({
      wsUrl: `ws://127.0.0.1:${port}`,
      vaultId: ownership.vaultId,
      vaultName: 'Innocent',
      sessionToken: 't',
      secretKeyBase64: key,
      minAppVersion: '0.2.0',
    });
    const vault = new VaultService({ enableWatcher: false });
    cleanups.push(() => vault.close());
    const client = new SyncClientService(vault, {
      onStateChanged: () => {},
      onDocUpdateForRenderer: () => {},
      onAwarenessForRenderer: () => {},
      onVaultOpenedFromSync: async (p) => {
        await vault.openVault(p);
      },
      getRunningVersion: () => '0.11.1',
    });
    cleanups.push(() => client.disconnect());
    await client.inspectJoinLink(link, guest.profile);
    await client.finalizeSyncIntoFolder(dest, 'override');
    expect(await fs.readFile(path.join(dest, 'Welcome.md'), 'utf-8')).toBe('pwned');
    expect(await exists(path.join(base, 'ESCAPED.txt'))).toBe(false);
    expect(await exists(path.join(base, 'SNEAKED.txt'))).toBe(false);
    expect(await exists(path.join(dest, 'Unrequested.md'))).toBe(false);
    expect(await exists(path.join(dest, '.git'))).toBe(false);

    // Live file-ops from the host are checked too.
    sendTo(sock!, {
      type: 'file-op',
      op: 'writeFile',
      path: '.git/hooks/pre-commit',
      contentBase64: Buffer.from('x').toString('base64'),
    });
    sendTo(sock!, {
      type: 'file-op',
      op: 'writeFile',
      path: '../../LIVE_ESCAPE.txt',
      contentBase64: Buffer.from('x').toString('base64'),
    });
    sendTo(sock!, {
      type: 'file-op',
      op: 'renameEntry',
      path: 'Welcome.md',
      newPath: '../Moved.md',
    });
    await sleep(400);
    expect(await exists(path.join(dest, '.git'))).toBe(false);
    expect(await exists(path.join(base, 'LIVE_ESCAPE.txt'))).toBe(false);
    expect(await exists(path.join(base, 'Moved.md'))).toBe(false);
    expect(await exists(path.join(dest, 'Welcome.md'))).toBe(true);
  });
});

describe('SSS session vault', () => {
  it('live-edits existing notes; holds new notes until approved; history follows approval', async () => {
    const h = await startHost();
    const s = await hostSession(h);
    const a = await realGuest(s.link, 'Ana');
    const b = await rawGuest(s.url, s.token, s.key, 'Ben');

    // Live: edit an existing note
    const st = await a.client.joinNote('Story/Intro.md');
    a.client.sendLocalYUpdate(
      'Story/Intro.md',
      await deltaFor(st, (t) => t.insert(t.length, ' Year 412.'))
    );
    await sleep(500);
    expect(await fs.readFile(path.join(h.dir, 'Story/Intro.md'), 'utf-8')).toBe(
      'The Iron Pact guards the northern gate. Year 412.'
    );

    // Held: create a note
    await a.client.sendFileOp('createNote', 'Story/New.md', {
      contentBase64: Buffer.from('Draft').toString('base64'),
    });
    await sleep(150);
    expect(await exists(path.join(h.dir, 'Story/New.md'))).toBe(false);
    const pending = h.host.getState(h.master.profile).pendingChanges!;
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({
      kind: 'create',
      entryKind: 'note',
      path: 'Story/New.md',
      authorName: 'Ana',
    });
    expect(h.toasts.some((t) => t.includes('waiting for your approval'))).toBe(true);
    // Other guests see it right away
    expect(
      b.inbox.some(
        (m) => m.type === 'file-op' && m.op === 'createNote' && m.path === 'Story/New.md'
      )
    ).toBe(true);

    // Edit the held note live; it stays out of the real vault
    const ns = await a.client.joinNote('Story/New.md');
    expect(ns.text).toBe('Draft');
    a.client.sendLocalYUpdate('Story/New.md', await deltaFor(ns, (t) => t.insert(t.length, ' v2')));
    await sleep(500);
    expect(await exists(path.join(h.dir, 'Story/New.md'))).toBe(false);

    // Approve: written with the latest text
    await h.host.approvePendingChange(pending[0].id);
    expect(await fs.readFile(path.join(h.dir, 'Story/New.md'), 'utf-8')).toBe('Draft v2');
    expect(h.host.getState(h.master.profile).pendingChanges).toHaveLength(0);

    // Now it's a normal note: edits go live
    const ns2 = await a.client.joinNote('Story/New.md');
    a.client.sendLocalYUpdate('Story/New.md', await deltaFor(ns2, (t) => t.insert(t.length, '!')));
    await sleep(500);
    expect(await fs.readFile(path.join(h.dir, 'Story/New.md'), 'utf-8')).toBe('Draft v2!');
  });

  it('holds renames while edits keep flowing to the original file; approve renames it', async () => {
    const h = await startHost();
    const s = await hostSession(h);
    const g = await rawGuest(s.url, s.token, s.key);
    const r = await g.rpc({
      type: 'file-op',
      op: 'renameEntry',
      path: 'Story/Intro.md',
      newPath: 'Story/Prologue.md',
      updateLinks: true,
    });
    expect(r.ok).toBe(true);
    expect(await exists(path.join(h.dir, 'Story/Intro.md'))).toBe(true);
    expect(await exists(path.join(h.dir, 'Story/Prologue.md'))).toBe(false);

    // The old name is gone from the session; the new one works and writes to the real file
    expect((await g.rpc({ type: 'y-join-note', notePath: 'Story/Intro.md' })).ok).toBe(false);
    const js = await g.rpc({ type: 'y-join-note', notePath: 'Story/Prologue.md' });
    expect(js.text).toBe('The Iron Pact guards the northern gate.');
    g.send({
      type: 'y-update',
      notePath: 'Story/Prologue.md',
      updateBase64: await deltaFor(js, (t) => t.insert(0, '# ')),
    });
    await sleep(500);
    expect(await fs.readFile(path.join(h.dir, 'Story/Intro.md'), 'utf-8')).toBe(
      '# The Iron Pact guards the northern gate.'
    );

    // The host still sees its real path; its edits reach the guest under the new name
    const hs = await h.host.getMasterNoteYState('Story/Intro.md');
    expect(hs.text).toBe('# The Iron Pact guards the northern gate.');
    await h.host.applyMasterYUpdate(
      'Story/Intro.md',
      await deltaFor(hs, (t) => t.insert(t.length, ' (host)'))
    );
    expect(
      await g.waitFor((m) => m.type === 'y-update' && m.notePath === 'Story/Prologue.md')
    ).toBeTruthy();

    const [item] = h.host.getState(h.master.profile).pendingChanges!;
    expect(item).toMatchObject({
      kind: 'rename',
      path: 'Story/Intro.md',
      newPath: 'Story/Prologue.md',
    });
    await h.host.approvePendingChange(item.id);
    await sleep(400);
    expect(await exists(path.join(h.dir, 'Story/Intro.md'))).toBe(false);
    expect(await fs.readFile(path.join(h.dir, 'Story/Prologue.md'), 'utf-8')).toBe(
      '# The Iron Pact guards the northern gate. (host)'
    );
  });

  it('renaming back to the original name leaves nothing to approve', async () => {
    const h = await startHost();
    const s = await hostSession(h);
    const g = await rawGuest(s.url, s.token, s.key);
    await g.rpc({
      type: 'file-op',
      op: 'renameEntry',
      path: 'Story/Intro.md',
      newPath: 'Story/A.md',
    });
    await g.rpc({ type: 'file-op', op: 'renameEntry', path: 'Story/A.md', newPath: 'Story/B.md' });
    expect(h.host.getState(h.master.profile).pendingChanges).toHaveLength(1);
    expect(h.host.getState(h.master.profile).pendingChanges![0].newPath).toBe('Story/B.md');
    await g.rpc({
      type: 'file-op',
      op: 'renameEntry',
      path: 'Story/B.md',
      newPath: 'Story/Intro.md',
    });
    expect(h.host.getState(h.master.profile).pendingChanges).toHaveLength(0);
    expect((await g.rpc({ type: 'y-join-note', notePath: 'Story/Intro.md' })).text).toContain(
      'Iron Pact'
    );
  });

  it('holds deletes; rejecting sends the note back to every guest', async () => {
    const h = await startHost();
    const s = await hostSession(h);
    const deleter = await rawGuest(s.url, s.token, s.key, 'Del');
    const watcher = await realGuest(s.link, 'Wat');
    expect(
      (await deleter.rpc({ type: 'file-op', op: 'deleteEntry', path: 'Story/Other.md' })).ok
    ).toBe(true);
    await sleep(200);
    expect(await exists(path.join(h.dir, 'Story/Other.md'))).toBe(true);
    expect(await exists(path.join(watcher.dir, 'Story/Other.md'))).toBe(false);
    // Nobody can recreate it while the delete waits
    expect(
      (await deleter.rpc({ type: 'file-op', op: 'createNote', path: 'Story/Other.md' })).ok
    ).toBe(false);

    const [item] = h.host.getState(h.master.profile).pendingChanges!;
    expect(item).toMatchObject({ kind: 'delete', path: 'Story/Other.md' });
    await h.host.rejectPendingChange(item.id);
    await sleep(300);
    expect(await fs.readFile(path.join(watcher.dir, 'Story/Other.md'), 'utf-8')).toBe(
      'Hello world from Other'
    );
    expect(
      await deleter.waitFor(
        (m) => m.type === 'file-op' && m.op === 'writeFile' && m.path === 'Story/Other.md'
      )
    ).toBeTruthy();
    expect((await deleter.rpc({ type: 'y-join-note', notePath: 'Story/Other.md' })).text).toBe(
      'Hello world from Other'
    );
  });

  it('approving a delete moves the note to the trash', async () => {
    const h = await startHost();
    const trashed: string[] = [];
    (h.vault as any).trashFn = async (abs: string) => {
      trashed.push(abs);
      await fs.rm(abs, { recursive: true, force: true });
    };
    const s = await hostSession(h);
    const g = await rawGuest(s.url, s.token, s.key);
    await g.rpc({ type: 'file-op', op: 'deleteEntry', path: 'Story/Other.md' });
    const [item] = h.host.getState(h.master.profile).pendingChanges!;
    await h.host.approvePendingChange(item.id);
    expect(trashed.some((p) => p.endsWith(path.join('Story', 'Other.md')))).toBe(true);
  });

  it('holds images and enforces the size limit', async () => {
    const h = await startHost();
    const s = await hostSession(h);
    const g = await rawGuest(s.url, s.token, s.key);
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    expect(
      (
        await g.rpc({
          type: 'file-op',
          op: 'writeFile',
          path: 'Attachments/map.png',
          contentBase64: png.toString('base64'),
        })
      ).ok
    ).toBe(true);
    expect(await exists(path.join(h.dir, 'Attachments/map.png'))).toBe(false);
    // Other guests can fetch it from the session
    g.send({ type: 'asset-req', requestId: 'img', paths: ['Attachments/map.png'] });
    const got = await g.waitFor((m) => m.type === 'asset-data' && m.requestId === 'img');
    expect(Buffer.from(got.contentBase64, 'base64').equals(png)).toBe(true);
    const preview = await h.host.previewPendingChange(
      h.host.getState(h.master.profile).pendingChanges![0].id
    );
    expect(preview.bytes).toBe(png.length);
    await h.host.resolveAllPending('approve');
    expect((await fs.readFile(path.join(h.dir, 'Attachments/map.png'))).equals(png)).toBe(true);

    const huge = Buffer.alloc(26 * 1024 * 1024, 1).toString('base64');
    expect(
      (await g.rpc({ type: 'file-op', op: 'writeFile', path: 'big.bin', contentBase64: huge })).ok
    ).toBe(false);
  }, 30_000);

  it('rejecting a new folder also rejects what was added inside it', async () => {
    const h = await startHost();
    const s = await hostSession(h);
    const g = await rawGuest(s.url, s.token, s.key);
    await g.rpc({ type: 'file-op', op: 'createFolder', path: 'Lore' });
    await g.rpc({
      type: 'file-op',
      op: 'createNote',
      path: 'Lore/Gods.md',
      contentBase64: Buffer.from('x').toString('base64'),
    });
    await g.rpc({ type: 'file-op', op: 'moveEntry', path: 'Story/Other.md', targetFolder: 'Lore' });
    const items = h.host.getState(h.master.profile).pendingChanges!;
    expect(items.map((i) => i.kind)).toEqual(['create', 'create', 'move']);
    // Approving the move first is blocked by the folder
    await expect(h.host.approvePendingChange(items[2].id)).rejects.toThrow(/first/);
    await h.host.rejectPendingChange(items[0].id);
    expect(h.host.getState(h.master.profile).pendingChanges).toHaveLength(0);
    // The moved note went back where it was
    expect(
      await g.waitFor(
        (m) =>
          m.type === 'file-op' &&
          m.op === 'renameEntry' &&
          m.path === 'Lore/Other.md' &&
          m.newPath === 'Story/Other.md'
      )
    ).toBeTruthy();
    expect((await g.rpc({ type: 'y-join-note', notePath: 'Story/Other.md' })).ok).not.toBe(false);
  });

  it('held changes survive the host stopping or crashing and can be reviewed afterwards', async () => {
    const h = await startHost();
    const s = await hostSession(h);
    const g = await rawGuest(s.url, s.token, s.key);
    await g.rpc({
      type: 'file-op',
      op: 'createNote',
      path: 'Story/Kept.md',
      contentBase64: Buffer.from('Keep me').toString('base64'),
    });
    const js = await g.rpc({ type: 'y-join-note', notePath: 'Story/Kept.md' });
    g.send({
      type: 'y-update',
      notePath: 'Story/Kept.md',
      updateBase64: await deltaFor(js, (t) => t.insert(t.length, ' please')),
    });
    await sleep(100);
    await h.host.stop();

    // A fresh host service (as after an app restart) finds them
    const host2 = new SyncHostService(h.vault, h.userData, {
      onStateChanged: () => {},
      onDocUpdateForRenderer: () => {},
      onAwarenessForRenderer: () => {},
    });
    cleanups.push(() => host2.stop());
    const list = await host2.loadPendingForCurrentVault();
    expect(list).toHaveLength(1);
    expect(host2.getState(h.master.profile).pendingChanges).toHaveLength(1);
    expect((await host2.previewPendingChange(list[0].id)).text).toBe('Keep me please');
    await host2.approvePendingChange(list[0].id);
    expect(await fs.readFile(path.join(h.dir, 'Story/Kept.md'), 'utf-8')).toBe('Keep me please');
    // The held store lives outside the vault
    expect(await exists(path.join(h.dir, '.osmium', 'sync-pending'))).toBe(false);
  });

  it('a restarted session still shows earlier held changes to guests', async () => {
    const h = await startHost();
    const s = await hostSession(h);
    const g = await rawGuest(s.url, s.token, s.key);
    await g.rpc({
      type: 'file-op',
      op: 'createNote',
      path: 'Story/Carry.md',
      contentBase64: Buffer.from('c').toString('base64'),
    });
    await g.rpc({ type: 'file-op', op: 'deleteEntry', path: 'Story/Other.md' });
    await h.host.stop();
    const s2 = await hostSession(h);
    const g2 = await rawGuest(s2.url, s2.token, s2.key, 'Late');
    const paths = g2.inbox.find((m) => m.type === 'welcome').manifest.map((m: any) => m.path);
    expect(paths).toContain('Story/Carry.md');
    expect(paths).not.toContain('Story/Other.md');
  });
});

describe('SSS latency and copy integrity', () => {
  it('keystroke updates carry only the delta, not the whole note', async () => {
    const h = await startHost();
    await h.vault.createNote('Big.md', 'x'.repeat(200_000));
    const s = await hostSession(h);
    const g = await rawGuest(s.url, s.token, s.key);
    await g.rpc({ type: 'y-join-note', notePath: 'Big.md' });
    const before = g.sizes.length;
    const st = await h.host.getMasterNoteYState('Big.md');
    await h.host.applyMasterYUpdate('Big.md', await deltaFor(st, (t) => t.insert(0, 'a')));
    const upd = await g.waitFor((m) => m.type === 'y-update' && m.notePath === 'Big.md');
    expect(upd.fullText).toBeUndefined();
    expect(Math.max(...g.sizes.slice(before))).toBeLessThan(2000);
  });

  it("a guest's copy of a note it hasn't opened stays correct when others edit it", async () => {
    const h = await startHost();
    const s = await hostSession(h);
    const guest = await realGuest(s.link, 'Copy');
    const st = await h.host.getMasterNoteYState('Story/Other.md');
    await h.host.applyMasterYUpdate(
      'Story/Other.md',
      await deltaFor(st, (t) => t.insert(5, ' brave'))
    );
    await sleep(1200);
    // Before 0.11.1 this file was blanked on the guest's disk.
    expect(await fs.readFile(path.join(guest.dir, 'Story/Other.md'), 'utf-8')).toBe(
      'Hello brave world from Other'
    );
    // And later edits still land
    const st2 = await h.host.getMasterNoteYState('Story/Other.md');
    await h.host.applyMasterYUpdate(
      'Story/Other.md',
      await deltaFor(st2, (t) => t.insert(t.length, '!'))
    );
    await sleep(800);
    expect(await fs.readFile(path.join(guest.dir, 'Story/Other.md'), 'utf-8')).toBe(
      'Hello brave world from Other!'
    );
  });

  it('the periodic resync fills in anything a guest missed', async () => {
    const h = await startHost();
    const s = await hostSession(h);
    const guest = await realGuest(s.link, 'Resync');
    await guest.client.joinNote('Story/Intro.md');
    // Simulate a missed update by changing the host doc without broadcasting.
    const doc: Y.Doc = (h.host as any).yDocs.get('Story/Intro.md');
    doc.getText('content').insert(0, 'MISSED ');
    guest.client.resyncActiveDocs();
    await sleep(800);
    expect(await fs.readFile(path.join(guest.dir, 'Story/Intro.md'), 'utf-8')).toBe(
      'MISSED The Iron Pact guards the northern gate.'
    );
  });

  it('drops oversized and malformed messages instead of crashing', async () => {
    const h = await startHost();
    const s = await hostSession(h);
    const g = await rawGuest(s.url, s.token, s.key);
    g.send({
      type: 'y-awareness',
      notePath: 'Story/Intro.md',
      awarenessBase64: 'A'.repeat(70 * 1024),
    });
    g.send({ type: 'y-awareness', notePath: '../x', awarenessBase64: 'AA==' });
    g.send({ type: 'lock-req', requestId: 'l', notePath: 'Secret/plan.md', from: 0, to: 3 });
    expect((await g.waitFor((m) => m.requestId === 'l')).ok).toBe(false);
    // Still alive and serving
    expect((await g.rpc({ type: 'y-join-note', notePath: 'Story/Intro.md' })).text).toContain(
      'Iron Pact'
    );
  });
});

describe('SSS case-insensitive names', () => {
  it('reports a case clash (not "already exists") for creates, writes and renames', async () => {
    const h = await startHost();
    const s = await hostSession(h);
    const g = await rawGuest(s.url, s.token, s.key);
    for (const m of [
      { type: 'file-op', op: 'createNote', path: 'story/intro.md' },
      { type: 'file-op', op: 'writeFile', path: 'STORY/Intro.md', contentBase64: 'eA==' },
      { type: 'file-op', op: 'renameEntry', path: 'Story/Other.md', newPath: 'Story/INTRO.md' },
    ]) {
      const r = await g.rpc(m);
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/conflicts case-insensitively/i);
    }
    expect(h.host.getState(h.master.profile).pendingChanges).toHaveLength(0);
  });
});
