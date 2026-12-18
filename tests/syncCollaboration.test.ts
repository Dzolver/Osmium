import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as Y from 'yjs';
import { afterEach, describe, expect, it } from 'vitest';
import { createSignedOwnership, generateProfileCredentials } from '../src/main/services/syncCrypto';
import { SyncClientService } from '../src/main/services/syncClientService';
import { SyncHostService } from '../src/main/services/syncHostService';
import { SyncLogService } from '../src/main/services/syncLogService';
import { VaultService } from '../src/main/services/vaultService';
import { buildSyncShareUrl, MIN_SYNC_APP_VERSION } from '../src/shared/sync/syncProtocol';

describe('Real-Time Sync Collaboration, Locks, History & Divergence', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  async function makeTempDir(label: string): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), `osmium-sync-${label}-`));
    cleanups.push(async () => {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    });
    return dir;
  }

  it('enforces Master-only hosting, min-version gating, Yjs CRDT convergence, selection locks, history restore, and Override/Copy divergence', async () => {
    const masterVaultDir = await makeTempDir('master');
    const peerVaultDir = await makeTempDir('peer-a');
    const copyVaultDir = await makeTempDir('peer-copy');
    const userDataMaster = await makeTempDir('ud-master');

    const masterCreds = generateProfileCredentials({
      displayName: 'Erica Xu',
      handle: 'erica@world.io',
      avatarColor: '#5E9EA0',
    });
    const peerACreds = generateProfileCredentials({
      displayName: 'Liam Cain',
      handle: 'liam@world.io',
      avatarColor: '#7A9E7E',
    });

    const masterVault = new VaultService({ enableWatcher: false });
    cleanups.push(() => masterVault.close());
    await masterVault.openVault(masterVaultDir);
    await masterVault.createNote('Story/Intro.md', 'The Iron Pact guards the northern gate.');
    const ownership = createSignedOwnership({
      profile: masterCreds.profile,
      privateKey: masterCreds.privateKey,
    });
    await masterVault.saveVaultConfig({
      ...masterVault.getConfig()!,
      ownership,
    });

    const host = new SyncHostService(masterVault, userDataMaster, {
      onStateChanged: () => {},
      onDocUpdateForRenderer: () => {},
      onAwarenessForRenderer: () => {},
    });
    cleanups.push(() => host.stop());

    // 1. Only Master can start sync session
    await expect(host.start(peerACreds.profile)).rejects.toThrow(/Only the Vault Master/i);

    const hostState = await host.start(masterCreds.profile, { port: 0, requireApproval: false });
    expect(hostState.mode).toBe('hosting');
    expect(hostState.lanShareUrl).toBeTruthy();

    // Rewrite share URL to loopback for reliable test connection
    const parsedHostUrl = new URL(hostState.lanShareUrl!);
    const testShareUrl = buildSyncShareUrl({
      wsUrl: `ws://127.0.0.1:${hostState.port}`,
      vaultId: parsedHostUrl.searchParams.get('vault')!,
      vaultName: parsedHostUrl.searchParams.get('name')!,
      sessionToken: parsedHostUrl.searchParams.get('token')!,
      secretKeyBase64: parsedHostUrl.searchParams.get('key')!,
      minAppVersion: '0.2.0',
    });

    // 2. Minimum version gate rejects an older Osmium client
    const oldVault = new VaultService({ enableWatcher: false });
    cleanups.push(() => oldVault.close());
    const oldClient = new SyncClientService(oldVault, {
      onStateChanged: () => {},
      onDocUpdateForRenderer: () => {},
      onAwarenessForRenderer: () => {},
      getRunningVersion: () => '0.11.1',
      getProfilePrivateKey: () => peerACreds.privateKey,
    });
    cleanups.push(() => oldClient.disconnect());

    const upgradeRes = await oldClient.inspectJoinLink(testShareUrl, peerACreds.profile);
    expect(upgradeRes.stage).toBe('upgrade-required');
    expect(upgradeRes.requiredMinVersion).toBe(MIN_SYNC_APP_VERSION);

    // 3. Compatible Peer A connects cleanly and clones initial vault
    const peerVault = new VaultService({ enableWatcher: false });
    cleanups.push(() => peerVault.close());
    let peerLatestUpdateB64: string | null = null;
    const peerClient = new SyncClientService(peerVault, {
      onStateChanged: () => {},
      onDocUpdateForRenderer: (p) => {
        peerLatestUpdateB64 = p.updateBase64;
      },
      onAwarenessForRenderer: () => {},
      onVaultOpenedFromSync: async (p) => {
        await peerVault.openVault(p);
      },
      getRunningVersion: () => '0.12.0',
      getProfilePrivateKey: () => peerACreds.privateKey,
    });
    cleanups.push(() => peerClient.disconnect());

    const joinRes = await peerClient.inspectJoinLink(testShareUrl, peerACreds.profile);
    expect(joinRes.stage).toBe('needs-folder');
    await peerClient.finalizeSyncIntoFolder(peerVaultDir, 'override');

    const clonedText = await peerVault.readFile('Story/Intro.md');
    expect(clonedText).toBe('The Iron Pact guards the northern gate.');
    // Cloned VaultConfig retains Master's ownership, so peer cannot hijack Master SSS
    expect(peerVault.getConfig()?.ownership?.ownerProfileId).toBe(masterCreds.profile.id);

    // 4. Master edits locally with zero latency -> broadcasts delta to Peer A
    const masterState = await host.getMasterNoteYState('Story/Intro.md');
    const masterDoc = new Y.Doc();
    Y.applyUpdate(masterDoc, Buffer.from(masterState.stateUpdateBase64, 'base64'));
    const svBeforeMasterEdit = Y.encodeStateVector(masterDoc);
    masterDoc.transact(() => {
      masterDoc.getText('content').insert(masterDoc.getText('content').length, ' Year 412.');
    });
    const masterDelta = Buffer.from(Y.encodeStateAsUpdate(masterDoc, svBeforeMasterEdit)).toString(
      'base64'
    );
    await host.applyMasterYUpdate('Story/Intro.md', masterDelta);

    // Peer A hasn't opened the note, so it fetches the full state once (0.11.1) instead of
    // applying a delta it can't place.
    for (let i = 0; i < 40 && !peerLatestUpdateB64; i++) await new Promise((r) => setTimeout(r, 50));
    expect(peerLatestUpdateB64).toBeTruthy();

    // 5. Selection Locking: Master locks "Iron Pact" -> Peer A cannot edit inside it, but CAN edit before it!
    const currentMasterText = masterDoc.getText('content').toString();
    const lockStart = currentMasterText.indexOf('Iron Pact');
    const lockEnd = lockStart + 'Iron Pact'.length;
    const lock = await host.lockSelection('Story/Intro.md', lockStart, lockEnd, masterCreds.profile);
    expect(lock.snippetPreview).toBe('Iron Pact');

    const peerNoteJoin = await peerClient.joinNote('Story/Intro.md');
    const peerDoc = new Y.Doc();
    Y.applyUpdate(peerDoc, Buffer.from(peerNoteJoin.stateUpdateBase64, 'base64'));

    // Forbidden edit: Peer A tries to replace "Iron" inside locked range
    const svForbid = Y.encodeStateVector(peerDoc);
    peerDoc.transact(() => {
      peerDoc.getText('content').delete(lockStart, 4);
      peerDoc.getText('content').insert(lockStart, 'Gold');
    });
    const forbiddenDelta = Buffer.from(Y.encodeStateAsUpdate(peerDoc, svForbid)).toString('base64');
    peerClient.sendLocalYUpdate('Story/Intro.md', forbiddenDelta);

    await new Promise((r) => setTimeout(r, 80));
    // Authoritative Master state MUST still contain "Iron Pact" (rejected!)
    const afterReject = await host.getMasterNoteYState('Story/Intro.md');
    const verifyDoc = new Y.Doc();
    Y.applyUpdate(verifyDoc, Buffer.from(afterReject.stateUpdateBase64, 'base64'));
    expect(verifyDoc.getText('content').toString()).toContain('Iron Pact');

    // Allowed edit: Peer A inserts prefix at index 0 BEFORE the locked span -> succeeds & lock shifts cleanly!
    const peerDocFresh = new Y.Doc();
    Y.applyUpdate(peerDocFresh, Buffer.from(afterReject.stateUpdateBase64, 'base64'));
    const svAllow = Y.encodeStateVector(peerDocFresh);
    peerDocFresh.transact(() => {
      peerDocFresh.getText('content').insert(0, 'Note: ');
    });
    const allowedDelta = Buffer.from(Y.encodeStateAsUpdate(peerDocFresh, svAllow)).toString('base64');
    peerClient.sendLocalYUpdate('Story/Intro.md', allowedDelta);

    await new Promise((r) => setTimeout(r, 80));
    const afterAllow = await host.getMasterNoteYState('Story/Intro.md');
    const shiftedDoc = new Y.Doc();
    Y.applyUpdate(shiftedDoc, Buffer.from(afterAllow.stateUpdateBase64, 'base64'));
    expect(shiftedDoc.getText('content').toString().startsWith('Note: The Iron Pact')).toBe(true);
    expect(afterAllow.locks[0].resolvedFrom).toBe(lockStart + 6);

    // Unlock allows editing cleanly again
    await host.unlockSelection('Story/Intro.md', lock.lockId, masterCreds.profile);
    const unlockedState = await host.getMasterNoteYState('Story/Intro.md');
    expect(unlockedState.locks).toHaveLength(0);

    // 5b. Cross-platform case collision guard blocks 'story/intro.md' when 'Story/Intro.md' exists
    await expect(
      peerClient.sendFileOp('createNote', 'story/intro.md', {
        contentBase64: Buffer.from('Duplicate case file', 'utf-8').toString('base64'),
      })
    ).rejects.toThrow(/conflicts case-insensitively/i);

    // 6. Version History records edits with attribution and restores earlier revision
    const history = await peerClient.getNoteHistory('Story/Intro.md');
    expect(history.length).toBeGreaterThanOrEqual(1);
    const firstRev = history[history.length - 1];
    const diff = await peerClient.getRevisionDiff('Story/Intro.md', firstRev.revisionId);
    expect(diff.content).toContain('Iron Pact');

    await peerClient.restoreRevision('Story/Intro.md', firstRev.revisionId);
    const restoredMaster = await host.getMasterNoteYState('Story/Intro.md');
    const restoredDoc = new Y.Doc();
    Y.applyUpdate(restoredDoc, Buffer.from(restoredMaster.stateUpdateBase64, 'base64'));
    expect(restoredDoc.getText('content').toString()).toBe(diff.content);

    // 7. Divergence detection: Peer A disconnects, modifies local note, reconnects -> chooses Separate Copy or Override
    await peerClient.disconnect();
    await fs.writeFile(
      path.join(peerVaultDir, 'Story', 'Intro.md'),
      'Peer local divergent draft content',
      'utf-8'
    );

    const rejoin = await peerClient.inspectJoinLink(testShareUrl, peerACreds.profile, peerVaultDir);
    expect(rejoin.stage).toBe('diverged');
    expect(rejoin.divergedFiles?.some((f) => f.path === 'Story/Intro.md')).toBe(true);

    // Choose 'copy' -> keeps original modified folder intact & clones live session into copyVaultDir
    await peerClient.finalizeSyncIntoFolder(peerVaultDir, 'copy', copyVaultDir);
    const untouchedLocal = await fs.readFile(path.join(peerVaultDir, 'Story', 'Intro.md'), 'utf-8');
    expect(untouchedLocal).toBe('Peer local divergent draft content');
    const syncedCopyContent = await fs.readFile(
      path.join(copyVaultDir, 'Story', 'Intro.md'),
      'utf-8'
    );
    expect(syncedCopyContent).toBe(diff.content);

    // Disconnect and test 'override' on peerVaultDir -> backs up local edits and aligns with Master
    await peerClient.disconnect();
    const rejoinOverride = await peerClient.inspectJoinLink(
      testShareUrl,
      peerACreds.profile,
      peerVaultDir
    );
    expect(rejoinOverride.stage).toBe('diverged');
    await peerClient.finalizeSyncIntoFolder(peerVaultDir, 'override');
    const overriddenText = await fs.readFile(path.join(peerVaultDir, 'Story', 'Intro.md'), 'utf-8');
    expect(overriddenText).toBe(diff.content);
  });

  it('virtualizes Master docs with monotonic revisions, logs all session edits to .osmium/sync-logs/last-session.log, and notifies peers cleanly on session stop', async () => {
    const masterVaultDir = await makeTempDir('v22-master');
    const peerVaultDir = await makeTempDir('v22-peer');
    const udMaster = await makeTempDir('v22-ud-master');
    const udPeer = await makeTempDir('v22-ud-peer');

    const masterCreds = generateProfileCredentials({
      displayName: 'Erica Xu',
      handle: 'erica@world.io',
      avatarColor: '#5E9EA0',
    });
    const peerCreds = generateProfileCredentials({
      displayName: 'Tony Grosinger',
      handle: 'tony@world.io',
      avatarColor: '#B06E78',
    });

    const masterVault = new VaultService({ enableWatcher: false });
    cleanups.push(() => masterVault.close());
    await masterVault.openVault(masterVaultDir);
    await masterVault.createNote('Notes/SessionLogTest.md', 'Initial line.');
    await masterVault.saveVaultConfig({
      ...masterVault.getConfig()!,
      ownership: createSignedOwnership({
        profile: masterCreds.profile,
        privateKey: masterCreds.privateKey,
      }),
    });

    const masterLog = new SyncLogService(udMaster);
    const peerLog = new SyncLogService(udPeer);
    const hostToasts: string[] = [];
    const peerToasts: string[] = [];
    const peerLiveTexts: Array<{ notePath: string; text: string; rev: number }> = [];

    const host = new SyncHostService(masterVault, udMaster, {
      syncLog: masterLog,
      onStateChanged: () => {},
      onDocUpdateForRenderer: () => {},
      onAwarenessForRenderer: () => {},
      onToast: (m) => hostToasts.push(m),
    });
    cleanups.push(() => host.stop());

    const hostState = await host.start(masterCreds.profile, { port: 0, requireApproval: false });
    expect(hostToasts.some((t) => /Sync Session Started/i.test(t))).toBe(true);

    const parsed = new URL(hostState.lanShareUrl!);
    const shareUrl = buildSyncShareUrl({
      wsUrl: `ws://127.0.0.1:${hostState.port}`,
      vaultId: parsed.searchParams.get('vault')!,
      vaultName: parsed.searchParams.get('name')!,
      sessionToken: parsed.searchParams.get('token')!,
      secretKeyBase64: parsed.searchParams.get('key')!,
      minAppVersion: '0.2.0',
    });

    const peerVault = new VaultService({ enableWatcher: false });
    cleanups.push(() => peerVault.close());
    const client = new SyncClientService(peerVault, {
      syncLog: peerLog,
      onStateChanged: () => {},
      onDocUpdateForRenderer: () => {},
      onNoteTextUpdated: (p) => peerLiveTexts.push({ notePath: p.notePath, text: p.text, rev: p.rev }),
      onAwarenessForRenderer: () => {},
      onVaultOpenedFromSync: async (p) => {
        await peerVault.openVault(p);
      },
      onToast: (m) => peerToasts.push(m),
      getRunningVersion: () => '0.12.1',
      getProfilePrivateKey: () => peerCreds.privateKey,
    });
    cleanups.push(() => client.disconnect());

    await client.inspectJoinLink(shareUrl, peerCreds.profile);
    await client.finalizeSyncIntoFolder(peerVaultDir, 'override');

    // Second inspect on synced clean folder returns ready + snapshot while keeping connection alive!
    const readyCheck = await client.inspectJoinLink(shareUrl, peerCreds.profile, peerVaultDir);
    expect(readyCheck.stage).toBe('ready');
    expect(readyCheck.snapshot?.vaultPath).toBe(peerVaultDir);
    expect(client.isConnected()).toBe(true);

    // Join note & exchange virtualized edits
    const joined = await client.joinNote('Notes/SessionLogTest.md');
    expect(joined.text).toBe('Initial line.');
    expect(joined.rev).toBe(0);

    const peerYDoc = new Y.Doc();
    Y.applyUpdate(peerYDoc, Buffer.from(joined.stateUpdateBase64, 'base64'));
    const sv = Y.encodeStateVector(peerYDoc);
    peerYDoc.transact(() => {
      peerYDoc.getText('content').insert(joined.text.length, ' Edited by Tony.');
    });
    client.sendLocalYUpdate(
      'Notes/SessionLogTest.md',
      Buffer.from(Y.encodeStateAsUpdate(peerYDoc, sv)).toString('base64')
    );

    await new Promise((r) => setTimeout(r, 80));
    const hostNote = await host.getMasterNoteYState('Notes/SessionLogTest.md');
    expect(hostNote.text).toBe('Initial line. Edited by Tony.');
    expect(hostNote.rev).toBe(1);

    // Master replies and peer receives monotonic rev=2 fullText update
    const masterYDoc = new Y.Doc();
    Y.applyUpdate(masterYDoc, Buffer.from(hostNote.stateUpdateBase64, 'base64'));
    const svMaster = Y.encodeStateVector(masterYDoc);
    masterYDoc.transact(() => {
      masterYDoc.getText('content').insert(masterYDoc.getText('content').length, ' Confirmed.');
    });
    await host.applyMasterYUpdate(
      'Notes/SessionLogTest.md',
      Buffer.from(Y.encodeStateAsUpdate(masterYDoc, svMaster)).toString('base64')
    );

    await new Promise((r) => setTimeout(r, 80));
    expect(
      peerLiveTexts.some((u) => u.text === 'Initial line. Edited by Tony. Confirmed.' && u.rev === 2)
    ).toBe(true);

    // Stop host -> peer receives session-ended notification and transitions to offline cleanly
    await host.stop();
    await new Promise((r) => setTimeout(r, 80));
    expect(hostToasts.some((t) => /Sync Session Stopped/i.test(t))).toBe(true);
    expect(peerToasts.some((t) => /ended by Erica Xu/i.test(t))).toBe(true);
    expect(client.getState().mode).toBe('offline');

    // Audit log written to .osmium/sync-logs/last-session.log contains key telemetry
    const masterLogSnap = await masterLog.getLastSessionLog(masterVaultDir);
    expect(masterLogSnap.logPath).toContain('last-session.log');
    expect(masterLogSnap.text).toContain('SESSION_START');
    expect(masterLogSnap.text).toContain('HELLO_AUTH');
    expect(masterLogSnap.text).toContain('EDIT_APPLIED');
    expect(masterLogSnap.text).toContain('Y_UPDATE_LOCAL');
    expect(masterLogSnap.text).toContain('SESSION_STOP');

    const peerLogSnap = await peerLog.getLastSessionLog(peerVaultDir);
    expect(peerLogSnap.text).toContain('SESSION_ENDED');
    expect(peerLogSnap.text).toContain('Y_UPDATE_LOCAL');
    expect(peerLogSnap.text).toContain('Y_UPDATE_RX');
  });
});
