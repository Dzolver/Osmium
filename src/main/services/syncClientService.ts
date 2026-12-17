import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import * as Y from 'yjs';
import WebSocket from 'ws';
import { DEFAULT_SYNC_PREFERENCES, normalizeVaultPath } from '../../shared/constants';
import { isPathExcluded, MIN_SYNC_APP_VERSION, parseSyncShareUrl, SYNC_PROTOCOL_VERSION } from '../../shared/sync/syncProtocol';
import type {
  GraphSettings,
  NoteRevisionDetail,
  NoteRevisionMeta,
  PendingSyncJoin,
  SyncDivergenceFile,
  SyncPeerInfo,
  SyncPreferences,
  SyncSessionState,
  TextSelectionLock,
  ThemeSettings,
  UserProfile,
  VaultConfig,
  VaultOwnership,
} from '../../shared/types';
import { decryptEnvelope, encryptEnvelope, sha256Buffer } from './syncCrypto';
import type {
  EncryptedSyncEnvelope,
  PlainHelloErrorFrame,
  PlainHelloFrame,
  SyncManifestFile,
  SyncWireMessage,
} from './syncMessages';
import type { VaultService } from './vaultService';
import type { SyncLogService } from './syncLogService';

interface PendingRpc {
  resolve: (val: any) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

interface ClientCallbacks {
  onStateChanged: (state: SyncSessionState) => void;
  onDocUpdateForRenderer: (payload: { notePath: string; updateBase64: string }) => void;
  onNoteTextUpdated?: (payload: {
    notePath: string;
    text: string;
    rev: number;
    authorName?: string;
  }) => void;
  onAwarenessForRenderer: (payload: { notePath: string; awarenessBase64: string }) => void;
  onSharedPrefsReceived?: (payload: { graph?: GraphSettings; theme?: ThemeSettings }) => void;
  onVaultOpenedFromSync?: (vaultPath: string) => Promise<void>;
  onToast?: (message: string) => void;
  getRunningVersion: () => string;
  syncLog?: SyncLogService;
}

export class SyncClientService {
  private vaultService: VaultService;
  private callbacks: ClientCallbacks;

  private ws: WebSocket | null = null;
  private sessionId: string | null = null;
  private vaultId: string | null = null;
  private vaultName: string | null = null;
  private ownership: VaultOwnership | null = null;
  private localProfile: UserProfile | null = null;
  private secretKeyBase64: string | null = null;
  private shareUrl: string | null = null;
  private mode: SyncSessionState['mode'] = 'idle';
  private errorMessage: string | null = null;

  private peers: SyncPeerInfo[] = [];
  private locksByNote = new Map<string, TextSelectionLock[]>();
  private syncPrefs: SyncPreferences = { ...DEFAULT_SYNC_PREFERENCES };
  private remoteManifest: SyncManifestFile[] = [];

  private yDocs = new Map<string, Y.Doc>();
  private lastDiskContents = new Map<string, string>();
  private diskFlushTimers = new Map<string, NodeJS.Timeout>();
  private pendingRpcs = new Map<string, PendingRpc>();
  private pendingAssetBatches = new Map<
    string,
    {
      resolve: (files: Array<{ path: string; kind: string; content: Buffer }>) => void;
      reject: (err: Error) => void;
      collected: Array<{ path: string; kind: string; content: Buffer }>;
    }
  >();

  constructor(vaultService: VaultService, callbacks: ClientCallbacks) {
    this.vaultService = vaultService;
    this.callbacks = callbacks;
  }

  isConnected(): boolean {
    return this.mode === 'connected' && this.ws?.readyState === WebSocket.OPEN;
  }

  private buildLocksRecord(): Record<string, TextSelectionLock[]> {
    const rec: Record<string, TextSelectionLock[]> = {};
    for (const [k, v] of this.locksByNote.entries()) {
      if (v.length > 0) rec[k] = v;
    }
    return rec;
  }

  getState(): SyncSessionState {
    return {
      mode: this.mode,
      role: this.mode === 'idle' ? 'none' : 'collaborator',
      sessionId: this.sessionId,
      vaultId: this.vaultId,
      vaultName: this.vaultName,
      port: null,
      lanUrls: [],
      tunnelUrl: null,
      tunnelStatus: 'off',
      tunnelError: null,
      shareUrl: this.shareUrl,
      lanShareUrl: this.shareUrl,
      tunnelShareUrl: null,
      minAppVersion: MIN_SYNC_APP_VERSION,
      peers: this.peers,
      locksByNote: this.buildLocksRecord(),
      syncPrefs: this.syncPrefs,
      isMasterOfVault: false,
      needsOwnershipClaim: false,
      vaultOwnerName: this.ownership?.ownerDisplayName ?? null,
      errorMessage: this.errorMessage,
    };
  }

  private emitState(): void {
    this.callbacks.onStateChanged(this.getState());
  }

  private sendEncrypted(msg: SyncWireMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.secretKeyBase64) {
      throw new Error('Not connected to Sync Master.');
    }
    const env: EncryptedSyncEnvelope = {
      kind: 'enc',
      payload: encryptEnvelope(msg, this.secretKeyBase64),
    };
    this.ws.send(JSON.stringify(env));
  }

  private rpcCall<T>(buildMsg: (requestId: string) => SyncWireMessage): Promise<T> {
    const requestId = crypto.randomUUID();
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRpcs.delete(requestId);
        reject(new Error('Sync request timed out'));
      }, 15_000);
      this.pendingRpcs.set(requestId, { resolve, reject, timer });
      try {
        this.sendEncrypted(buildMsg(requestId));
      } catch (err) {
        clearTimeout(timer);
        this.pendingRpcs.delete(requestId);
        reject(err instanceof Error ? err : new Error('Failed to send sync message'));
      }
    });
  }

  async inspectJoinLink(
    rawLink: string,
    localProfile: UserProfile | null,
    knownLocalVaultPath?: string | null
  ): Promise<PendingSyncJoin> {
    const parsed = parseSyncShareUrl(rawLink);
    if (!parsed) {
      return {
        linkUrl: rawLink,
        vaultId: '',
        vaultName: 'Unknown Vault',
        ownerProfileId: '',
        ownerName: '',
        minAppVersion: MIN_SYNC_APP_VERSION,
        wsUrl: '',
        sessionToken: '',
        secretKeyBase64: '',
        stage: 'error',
        errorMessage: 'Invalid Osmium Sync link.',
      };
    }

    if (!localProfile) {
      return {
        linkUrl: rawLink,
        vaultId: parsed.vaultId,
        vaultName: parsed.vaultName,
        ownerProfileId: '',
        ownerName: 'Vault Master',
        minAppVersion: parsed.minAppVersion,
        wsUrl: parsed.wsUrl,
        sessionToken: parsed.sessionToken,
        secretKeyBase64: parsed.secretKeyBase64,
        stage: 'needs-profile',
      };
    }

    await this.disconnect();

    this.mode = 'connecting';
    this.errorMessage = null;
    this.shareUrl = rawLink;
    this.secretKeyBase64 = parsed.secretKeyBase64;
    this.localProfile = localProfile;
    this.callbacks.syncLog?.startSession({
      vaultRoot: knownLocalVaultPath,
      role: 'collaborator',
      actorName: localProfile.displayName,
      actorId: localProfile.id,
      detail: `Connecting to ${parsed.wsUrl} for vault "${parsed.vaultName}"`,
    });
    this.emitState();

    const welcomeData = await new Promise<
      | { ok: true; welcome: Extract<SyncWireMessage, { type: 'welcome' }> }
      | { ok: false; upgradeRequired?: boolean; minAppVersion?: string; error: string }
    >((resolve) => {
      const ws = new WebSocket(parsed.wsUrl, { maxPayload: 256 * 1024 * 1024 });
      this.ws = ws;
      let settled = false;

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            ws.close();
          } catch {
            // ignore
          }
          resolve({ ok: false, error: 'Could not reach the Vault Master server (connection timed out).' });
        }
      }, 12_000);

      ws.on('open', () => {
        this.callbacks.syncLog?.log('WS_OPEN', {
          role: 'collaborator',
          actorId: localProfile.id,
          actorName: localProfile.displayName,
          detail: `Connected to ${parsed.wsUrl}`,
        });
        const hello: PlainHelloFrame = {
          kind: 'hello',
          appVersion: this.callbacks.getRunningVersion(),
          protocolVersion: SYNC_PROTOCOL_VERSION,
          token: parsed.sessionToken,
          profile: localProfile,
        };
        ws.send(JSON.stringify(hello));
      });

      ws.on('message', async (raw) => {
        try {
          const text = typeof raw === 'string' ? raw : raw.toString('utf-8');
          const frame = JSON.parse(text) as PlainHelloErrorFrame | EncryptedSyncEnvelope;

          if (!settled) {
            if (frame.kind === 'upgrade-required') {
              settled = true;
              clearTimeout(timeout);
              resolve({
                ok: false,
                upgradeRequired: true,
                minAppVersion: frame.minAppVersion,
                error: frame.message,
              });
              return;
            }
            if (frame.kind === 'auth-error') {
              settled = true;
              clearTimeout(timeout);
              resolve({ ok: false, error: frame.message });
              return;
            }
            if (frame.kind === 'enc') {
              const msg = decryptEnvelope<SyncWireMessage>(frame.payload, parsed.secretKeyBase64);
              if (msg.type === 'welcome') {
                settled = true;
                clearTimeout(timeout);
                resolve({ ok: true, welcome: msg });
                return;
              }
            }
            return;
          }

          if (frame.kind === 'enc') {
            const msg = decryptEnvelope<SyncWireMessage>(frame.payload, parsed.secretKeyBase64);
            await this.handleServerMessage(msg);
          }
        } catch {
          // ignore malformed frame
        }
      });

      ws.on('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          resolve({ ok: false, error: err.message || 'Connection error' });
        }
      });

      ws.on('close', (code, reason) => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          resolve({ ok: false, error: 'Connection closed by Master.' });
        } else if (this.ws === ws) {
          this.ws = null;
          this.mode = 'offline';
          this.errorMessage = 'Connection to Vault Master dropped';
          this.callbacks.syncLog?.log('WS_CLOSE', {
            role: 'collaborator',
            actorId: this.localProfile?.id,
            actorName: this.localProfile?.displayName,
            detail: `Socket closed (code=${code}, reason=${reason?.toString() || 'none'})`,
          });
          this.emitState();
          this.callbacks.onToast?.('Sync host disconnected — working offline on local copy');
        }
      });
    });

    if (!welcomeData.ok) {
      await this.disconnect();
      return {
        linkUrl: rawLink,
        vaultId: parsed.vaultId,
        vaultName: parsed.vaultName,
        ownerProfileId: '',
        ownerName: 'Vault Master',
        minAppVersion: parsed.minAppVersion,
        wsUrl: parsed.wsUrl,
        sessionToken: parsed.sessionToken,
        secretKeyBase64: parsed.secretKeyBase64,
        stage: welcomeData.upgradeRequired ? 'upgrade-required' : 'error',
        requiredMinVersion: welcomeData.minAppVersion,
        errorMessage: welcomeData.error,
      };
    }

    const w = welcomeData.welcome;
    this.sessionId = w.sessionId;
    this.vaultId = w.vaultId;
    this.vaultName = w.vaultName;
    this.ownership = w.ownership;
    this.peers = w.peers;
    this.syncPrefs = w.syncPrefs;
    this.remoteManifest = w.manifest;
    this.locksByNote.clear();
    for (const [k, v] of Object.entries(w.locksByNote)) {
      this.locksByNote.set(k, v);
    }
    this.callbacks.syncLog?.log('HELLO_AUTH', {
      role: 'collaborator',
      actorId: localProfile.id,
      actorName: localProfile.displayName,
      detail: `Authenticated with Master (${w.ownership.ownerDisplayName}), manifest=${w.manifest.length} entries`,
    });

    if (!knownLocalVaultPath) {
      return {
        linkUrl: rawLink,
        vaultId: w.vaultId,
        vaultName: w.vaultName,
        ownerProfileId: w.ownership.ownerProfileId,
        ownerName: w.ownership.ownerDisplayName,
        minAppVersion: parsed.minAppVersion,
        wsUrl: parsed.wsUrl,
        sessionToken: parsed.sessionToken,
        secretKeyBase64: parsed.secretKeyBase64,
        stage: 'needs-folder',
      };
    }

    const divergedFiles = await this.computeLocalDivergence(knownLocalVaultPath, w.manifest, w.syncPrefs);
    if (divergedFiles.length > 0) {
      return {
        linkUrl: rawLink,
        vaultId: w.vaultId,
        vaultName: w.vaultName,
        ownerProfileId: w.ownership.ownerProfileId,
        ownerName: w.ownership.ownerDisplayName,
        minAppVersion: parsed.minAppVersion,
        wsUrl: parsed.wsUrl,
        sessionToken: parsed.sessionToken,
        secretKeyBase64: parsed.secretKeyBase64,
        stage: 'diverged',
        existingVaultPath: knownLocalVaultPath,
        divergedFiles,
      };
    }

    // Exact match or clean empty folder -> finish sync right away
    await this.finalizeSyncIntoFolder(knownLocalVaultPath, 'override');
    return {
      linkUrl: rawLink,
      vaultId: w.vaultId,
      vaultName: w.vaultName,
      ownerProfileId: w.ownership.ownerProfileId,
      ownerName: w.ownership.ownerDisplayName,
      minAppVersion: parsed.minAppVersion,
      wsUrl: parsed.wsUrl,
      sessionToken: parsed.sessionToken,
      secretKeyBase64: parsed.secretKeyBase64,
      stage: 'ready',
      existingVaultPath: knownLocalVaultPath,
      snapshot: this.vaultService.getVaultPath() ? this.vaultService.getSnapshot() : undefined,
    };
  }

  async computeLocalDivergence(
    folderPath: string,
    remoteManifest: SyncManifestFile[],
    prefs: SyncPreferences
  ): Promise<SyncDivergenceFile[]> {
    const diverged: SyncDivergenceFile[] = [];
    const localHashes = new Map<string, string>();

    const walk = async (absDir: string, relPrefix: string) => {
      let dirents;
      try {
        dirents = await fs.readdir(absDir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const d of dirents) {
        if (d.name.startsWith('.')) continue;
        const rel = relPrefix ? `${relPrefix}/${d.name}` : d.name;
        if (isPathExcluded(rel, prefs.excludePatterns)) continue;
        const abs = path.join(absDir, d.name);
        if (d.isDirectory()) {
          await walk(abs, rel);
        } else if (d.isFile()) {
          const buf = await fs.readFile(abs);
          localHashes.set(normalizeVaultPath(rel), sha256Buffer(buf));
        }
      }
    };

    await walk(folderPath, '');
    if (localHashes.size === 0) return []; // Empty folder needs no divergence warning

    const remoteMap = new Map(remoteManifest.filter((f) => f.kind !== 'folder').map((f) => [f.path, f.sha256]));
    for (const [p, remoteSha] of remoteMap.entries()) {
      const localSha = localHashes.get(p);
      if (!localSha) {
        diverged.push({ path: p, status: 'only-remote' });
      } else if (localSha !== remoteSha) {
        diverged.push({ path: p, status: 'modified-locally' });
      }
    }
    for (const p of localHashes.keys()) {
      if (!remoteMap.has(p)) {
        diverged.push({ path: p, status: 'only-local' });
      }
    }
    return diverged;
  }

  private async requestAssets(paths: string[]): Promise<Array<{ path: string; kind: string; content: Buffer }>> {
    if (paths.length === 0) return [];
    const requestId = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      this.pendingAssetBatches.set(requestId, { resolve, reject, collected: [] });
      this.sendEncrypted({ type: 'asset-req', requestId, paths });
    });
  }

  async finalizeSyncIntoFolder(
    targetFolderPath: string,
    strategy: 'override' | 'copy',
    newCopyFolderPath?: string
  ): Promise<string> {
    if (!this.ws || !this.ownership || !this.vaultId) {
      throw new Error('No active handshake to finalize.');
    }

    const destPath =
      strategy === 'copy'
        ? newCopyFolderPath || `${targetFolderPath} (Sync ${new Date().toISOString().slice(0, 10)})`
        : targetFolderPath;

    await fs.mkdir(destPath, { recursive: true });

    // If overriding non-empty folder, back up locally changed/extra files first
    if (strategy === 'override') {
      const diverged = await this.computeLocalDivergence(destPath, this.remoteManifest, this.syncPrefs);
      if (diverged.length > 0) {
        const backupDir = path.join(destPath, '.osmium', `sync-backup-${Date.now()}`);
        for (const item of diverged) {
          if (item.status === 'modified-locally' || item.status === 'only-local') {
            const srcAbs = path.join(destPath, ...item.path.split('/'));
            const bkpAbs = path.join(backupDir, ...item.path.split('/'));
            await fs.mkdir(path.dirname(bkpAbs), { recursive: true });
            await fs.copyFile(srcAbs, bkpAbs).catch(() => {});
            if (item.status === 'only-local') {
              await fs.rm(srcAbs, { force: true }).catch(() => {});
            }
          }
        }
      }
    }

    // Determine which remote files need downloading
    const neededPaths: string[] = [];
    for (const entry of this.remoteManifest) {
      if (entry.kind === 'folder') {
        await fs.mkdir(path.join(destPath, ...entry.path.split('/')), { recursive: true });
        continue;
      }
      const absFile = path.join(destPath, ...entry.path.split('/'));
      try {
        const buf = await fs.readFile(absFile);
        if (sha256Buffer(buf) !== entry.sha256) {
          neededPaths.push(entry.path);
        }
      } catch {
        neededPaths.push(entry.path);
      }
    }

    const fetched = await this.requestAssets(neededPaths);
    for (const file of fetched) {
      const absFile = path.join(destPath, ...file.path.split('/'));
      await fs.mkdir(path.dirname(absFile), { recursive: true });
      await fs.writeFile(absFile, file.content);
    }

    // Open this folder in VaultService and mark syncedOrigin + Master ownership cleanly
    await this.callbacks.onVaultOpenedFromSync?.(destPath);
    const currentCfg = this.vaultService.getConfig();
    if (currentCfg) {
      const nextCfg: VaultConfig = {
        ...currentCfg,
        ownership: this.ownership,
        syncPrefs: this.syncPrefs,
        syncedOrigin: {
          vaultId: this.vaultId,
          ownerProfileId: this.ownership.ownerProfileId,
          ownerName: this.ownership.ownerDisplayName,
          ownerPublicKey: this.ownership.ownerPublicKey,
          lastShareUrl: this.shareUrl ?? undefined,
        },
      };
      await this.vaultService.saveVaultConfig(nextCfg);
    }

    this.callbacks.syncLog?.attachVaultRoot(destPath);
    this.mode = 'connected';
    this.emitState();
    this.callbacks.onToast?.(`Synced & connected to ${this.ownership.ownerDisplayName}'s vault`);
    return destPath;
  }

  async disconnect(): Promise<void> {
    const wasLive = this.mode === 'connected' || this.mode === 'connecting';
    for (const [notePath, timer] of this.diskFlushTimers.entries()) {
      clearTimeout(timer);
      this.diskFlushTimers.delete(notePath);
      await this.flushDocToDisk(notePath);
    }
    for (const rpc of this.pendingRpcs.values()) {
      clearTimeout(rpc.timer);
      rpc.reject(new Error('Sync session closed'));
    }
    this.pendingRpcs.clear();
    this.pendingAssetBatches.clear();

    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try {
        sock.close(1000, 'Client disconnected');
      } catch {
        // ignore
      }
    }

    if (wasLive) {
      this.callbacks.syncLog?.log('SESSION_STOP', {
        role: 'collaborator',
        actorId: this.localProfile?.id,
        actorName: this.localProfile?.displayName,
        detail: 'Disconnected from Sync Session',
      });
      await this.callbacks.syncLog?.flush();
    }

    this.mode = 'idle';
    this.sessionId = null;
    this.peers = [];
    this.locksByNote.clear();
    this.yDocs.clear();
    this.lastDiskContents.clear();
    this.errorMessage = null;
    this.emitState();
    if (wasLive) {
      this.callbacks.onToast?.('Disconnected from Sync Session');
    }
  }

  private async handleServerMessage(msg: SyncWireMessage): Promise<void> {
    if (msg.type === 'asset-data') {
      const batch = this.pendingAssetBatches.get(msg.requestId);
      if (batch) {
        batch.collected.push({
          path: msg.path,
          kind: msg.kind,
          content: Buffer.from(msg.contentBase64, 'base64'),
        });
      }
      return;
    }

    if (msg.type === 'asset-done') {
      const batch = this.pendingAssetBatches.get(msg.requestId);
      if (batch) {
        this.pendingAssetBatches.delete(msg.requestId);
        batch.resolve(batch.collected);
      }
      return;
    }

    if (msg.type === 'rpc-result') {
      const pending = this.pendingRpcs.get(msg.requestId);
      if (pending) {
        clearTimeout(pending.timer);
        this.pendingRpcs.delete(msg.requestId);
        if (msg.ok) pending.resolve(msg.data);
        else pending.reject(new Error(msg.error || 'Sync RPC error'));
      }
      return;
    }

    if (msg.type === 'peers-update') {
      this.peers = msg.peers;
      this.emitState();
      return;
    }

    if (msg.type === 'locks-update') {
      this.locksByNote.set(msg.notePath, msg.locks);
      this.emitState();
      return;
    }

    if (msg.type === 'session-ended') {
      const sock = this.ws;
      this.ws = null;
      this.mode = 'offline';
      this.errorMessage = `Session ended by ${msg.endedBy}`;
      this.callbacks.syncLog?.log('SESSION_ENDED', {
        role: 'collaborator',
        actorId: this.localProfile?.id,
        actorName: msg.endedBy,
        detail: msg.reason,
      });
      try {
        sock?.close(1000, msg.reason);
      } catch {
        // ignore
      }
      this.emitState();
      this.callbacks.onToast?.(`Sync session ended by ${msg.endedBy} — working offline`);
      return;
    }

    if (msg.type === 'y-state') {
      const norm = normalizeVaultPath(msg.notePath);
      const doc = this.getOrCreateDoc(norm);
      Y.applyUpdate(doc, Buffer.from(msg.updateBase64, 'base64'), 'remote');
      const liveText = msg.text ?? doc.getText('content').toString();
      this.locksByNote.set(norm, msg.locks);
      this.callbacks.onDocUpdateForRenderer({ notePath: norm, updateBase64: msg.updateBase64 });
      this.callbacks.onNoteTextUpdated?.({
        notePath: norm,
        text: liveText,
        rev: msg.rev ?? 0,
      });
      this.callbacks.syncLog?.log('NOTE_JOIN', {
        role: 'collaborator',
        actorId: this.localProfile?.id,
        actorName: this.localProfile?.displayName,
        notePath: norm,
        rev: msg.rev ?? 0,
        afterLen: liveText.length,
      });
      this.emitState();
      if (msg.requestId) {
        const pending = this.pendingRpcs.get(msg.requestId);
        if (pending) {
          clearTimeout(pending.timer);
          this.pendingRpcs.delete(msg.requestId);
          pending.resolve({
            stateUpdateBase64: msg.updateBase64,
            text: liveText,
            rev: msg.rev ?? 0,
            locks: msg.locks,
          });
        }
      }
      return;
    }

    if (msg.type === 'y-update') {
      const norm = normalizeVaultPath(msg.notePath);
      const doc = this.getOrCreateDoc(norm);
      const beforeLen = doc.getText('content').length;
      const bytes = Buffer.from(msg.updateBase64, 'base64');
      Y.applyUpdate(doc, bytes, 'remote');
      const liveText = msg.fullText ?? doc.getText('content').toString();
      const afterLen = liveText.length;
      this.scheduleDiskFlush(norm);
      this.callbacks.onDocUpdateForRenderer({ notePath: norm, updateBase64: msg.updateBase64 });
      this.callbacks.onNoteTextUpdated?.({
        notePath: norm,
        text: liveText,
        rev: msg.rev ?? 0,
        authorName: msg.authorName,
      });
      this.callbacks.syncLog?.log('Y_UPDATE_RX', {
        role: 'collaborator',
        actorId: msg.authorProfileId,
        actorName: msg.authorName,
        notePath: norm,
        rev: msg.rev,
        beforeLen,
        afterLen,
        bytes: bytes.length,
        summary: `${afterLen >= beforeLen ? '+' : ''}${afterLen - beforeLen} chars`,
      });
      return;
    }

    if (msg.type === 'y-awareness') {
      this.callbacks.onAwarenessForRenderer({
        notePath: msg.notePath,
        awarenessBase64: msg.awarenessBase64,
      });
      return;
    }

    if (msg.type === 'file-op') {
      await this.applyRemoteFileOp(msg);
      return;
    }

    if (msg.type === 'prefs-update') {
      this.syncPrefs = msg.syncPrefs;
      if (msg.syncPrefs.syncPreferences) {
        this.callbacks.onSharedPrefsReceived?.({
          graph: msg.sharedGraph,
          theme: msg.sharedTheme,
        });
      }
      this.emitState();
      return;
    }

    if (msg.type === 'error' || msg.type === 'toast') {
      this.callbacks.onToast?.(msg.message);
    }
  }

  private getOrCreateDoc(notePath: string): Y.Doc {
    let doc = this.yDocs.get(notePath);
    if (!doc) {
      doc = new Y.Doc();
      this.yDocs.set(notePath, doc);
    }
    return doc;
  }

  private scheduleDiskFlush(notePath: string): void {
    const existing = this.diskFlushTimers.get(notePath);
    if (existing) clearTimeout(existing);
    this.diskFlushTimers.set(
      notePath,
      setTimeout(() => {
        this.diskFlushTimers.delete(notePath);
        void this.flushDocToDisk(notePath);
      }, 280)
    );
  }

  private async flushDocToDisk(notePath: string): Promise<void> {
    const doc = this.yDocs.get(notePath);
    if (!doc || !this.vaultService.getVaultPath()) return;
    const text = doc.getText('content').toString();
    if (this.lastDiskContents.get(notePath) === text) return;
    this.lastDiskContents.set(notePath, text);
    try {
      await this.vaultService.writeFile(notePath, text);
      this.vaultService.emitSnapshotRefresh([
        { eventType: 'change', path: notePath, external: false },
      ]);
    } catch {
      // ignore
    }
  }

  private async applyRemoteFileOp(msg: Extract<SyncWireMessage, { type: 'file-op' }>): Promise<void> {
    if (!this.vaultService.getVaultPath()) return;
    if (
      msg.op === 'createNote' ||
      msg.op === 'createCanvas' ||
      msg.op === 'createKanban' ||
      msg.op === 'writeFile'
    ) {
      if (msg.contentBase64) {
        await this.vaultService.writeBinaryFile(msg.path, Buffer.from(msg.contentBase64, 'base64'));
      } else if (msg.op === 'createNote') {
        await this.vaultService.writeFile(msg.path, '');
      }
    } else if (msg.op === 'createFolder') {
      await this.vaultService.ensureFolderDirect(msg.path);
    } else if (msg.op === 'renameEntry' && msg.newPath) {
      await this.vaultService.renameEntry(msg.path, msg.newPath, msg.updateLinks ?? true);
    } else if (msg.op === 'moveEntry' && msg.targetFolder !== undefined) {
      await this.vaultService.moveEntry(msg.path, msg.targetFolder, msg.updateLinks ?? true);
    } else if (msg.op === 'deleteEntry') {
      await this.vaultService.removeEntryForSync(msg.path);
      this.yDocs.delete(normalizeVaultPath(msg.path));
      this.locksByNote.delete(normalizeVaultPath(msg.path));
    }
    this.vaultService.emitSnapshotRefresh([
      { eventType: msg.op === 'deleteEntry' ? 'unlink' : 'change', path: msg.path, external: false },
    ]);
  }

  // ---- Collaborator Renderer & File API ----

  async joinNote(
    notePath: string
  ): Promise<{ stateUpdateBase64: string; text: string; rev: number; locks: TextSelectionLock[] }> {
    const norm = normalizeVaultPath(notePath);
    return this.rpcCall<{
      stateUpdateBase64: string;
      text: string;
      rev: number;
      locks: TextSelectionLock[];
    }>((requestId) => ({
      type: 'y-join-note',
      requestId,
      notePath: norm,
    }));
  }

  sendLocalYUpdate(notePath: string, updateBase64: string): void {
    if (!this.isConnected()) return;
    const norm = normalizeVaultPath(notePath);
    const doc = this.getOrCreateDoc(norm);
    const beforeLen = doc.getText('content').length;
    const bytes = Buffer.from(updateBase64, 'base64');
    Y.applyUpdate(doc, bytes, 'local');
    const afterText = doc.getText('content').toString();
    const afterLen = afterText.length;
    this.scheduleDiskFlush(norm);
    this.callbacks.onNoteTextUpdated?.({
      notePath: norm,
      text: afterText,
      rev: 0,
      authorName: this.localProfile?.displayName,
    });
    this.callbacks.syncLog?.log('Y_UPDATE_LOCAL', {
      role: 'collaborator',
      actorId: this.localProfile?.id,
      actorName: this.localProfile?.displayName,
      notePath: norm,
      beforeLen,
      afterLen,
      bytes: bytes.length,
      summary: `${afterLen >= beforeLen ? '+' : ''}${afterLen - beforeLen} chars -> sent to Master`,
    });
    this.sendEncrypted({ type: 'y-update', notePath: norm, updateBase64 });
  }

  sendLocalAwareness(notePath: string, awarenessBase64: string): void {
    if (!this.isConnected()) return;
    this.sendEncrypted({ type: 'y-awareness', notePath: normalizeVaultPath(notePath), awarenessBase64 });
  }

  async lockSelection(notePath: string, from: number, to: number): Promise<TextSelectionLock> {
    return this.rpcCall<TextSelectionLock>((requestId) => ({
      type: 'lock-req',
      requestId,
      notePath: normalizeVaultPath(notePath),
      from,
      to,
    }));
  }

  async unlockSelection(notePath: string, lockId: string): Promise<void> {
    await this.rpcCall<null>((requestId) => ({
      type: 'lock-release',
      requestId,
      notePath: normalizeVaultPath(notePath),
      lockId,
    }));
  }

  async getNoteHistory(notePath: string): Promise<NoteRevisionMeta[]> {
    return this.rpcCall<NoteRevisionMeta[]>((requestId) => ({
      type: 'history-list',
      requestId,
      notePath: normalizeVaultPath(notePath),
    }));
  }

  async getRevisionDiff(notePath: string, revisionId: string): Promise<NoteRevisionDetail> {
    return this.rpcCall<NoteRevisionDetail>((requestId) => ({
      type: 'history-diff',
      requestId,
      notePath: normalizeVaultPath(notePath),
      revisionId,
    }));
  }

  async restoreRevision(notePath: string, revisionId: string): Promise<string> {
    const res = await this.rpcCall<{ restoredContent: string }>((requestId) => ({
      type: 'history-restore',
      requestId,
      notePath: normalizeVaultPath(notePath),
      revisionId,
    }));
    return res.restoredContent;
  }

  async sendFileOp(
    op: Extract<SyncWireMessage, { type: 'file-op' }>['op'],
    relPath: string,
    extra?: { newPath?: string; targetFolder?: string; updateLinks?: boolean; contentBase64?: string }
  ): Promise<void> {
    await this.rpcCall<null>((requestId) => ({
      type: 'file-op',
      requestId,
      op,
      path: normalizeVaultPath(relPath),
      ...extra,
    }));
  }
}
