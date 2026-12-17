import crypto from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import * as Y from 'yjs';
import { WebSocketServer, WebSocket } from 'ws';
import { DEFAULT_SYNC_PREFERENCES, normalizeVaultPath } from '../../shared/constants';
import {
  buildSyncShareUrl,
  compareSemver,
  isPathExcluded,
  MIN_SYNC_APP_VERSION,
  SYNC_PROTOCOL_VERSION,
} from '../../shared/sync/syncProtocol';
import type {
  GraphSettings,
  NoteRevisionDetail,
  NoteRevisionMeta,
  SyncPeerInfo,
  SyncPreferences,
  SyncSessionState,
  TextSelectionLock,
  ThemeSettings,
  UserProfile,
  VaultOwnership,
} from '../../shared/types';
import { CloudflaredService } from './cloudflaredService';
import { decryptEnvelope, encryptEnvelope, generateSessionSecrets, verifyVaultOwnership } from './syncCrypto';
import {
  getNoteRevisionDetail,
  getRevisionContent,
  listNoteRevisions,
  recordNoteRevision,
} from './syncHistoryService';
import type {
  EncryptedSyncEnvelope,
  PlainHelloErrorFrame,
  PlainHelloFrame,
  SyncWireMessage,
} from './syncMessages';
import type { VaultService } from './vaultService';
import type { SyncLogService } from './syncLogService';

interface ConnectedPeer {
  id: string;
  ws: WebSocket;
  profile: UserProfile;
  connectedAt: number;
  activeNotePath: string | null;
}

interface HostCallbacks {
  onStateChanged: (state: SyncSessionState) => void;
  onDocUpdateForRenderer: (payload: { notePath: string; updateBase64: string }) => void;
  onNoteTextUpdated?: (payload: {
    notePath: string;
    text: string;
    rev: number;
    authorName?: string;
  }) => void;
  onAwarenessForRenderer: (payload: { notePath: string; awarenessBase64: string }) => void;
  onToast?: (message: string) => void;
  getThemeSettings?: () => Promise<ThemeSettings | undefined>;
  syncLog?: SyncLogService;
}

/** Upper bound for a single encrypted sync frame. Attachments travel whole, so keep this generous. */
export const SYNC_MAX_FRAME_BYTES = 256 * 1024 * 1024;

/** Constant-time comparison so the invite token can't be recovered via response timing. */
function tokensEqual(a: unknown, b: string): boolean {
  if (typeof a !== 'string') return false;
  const ba = crypto.createHash('sha256').update(a).digest();
  const bb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ba, bb);
}

export class SyncHostService {
  private vaultService: VaultService;
  private cloudflared: CloudflaredService;
  private callbacks: HostCallbacks;

  private server: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private port: number | null = null;
  private sessionId: string | null = null;
  private sessionToken: string | null = null;
  private secretKeyBase64: string | null = null;
  private ownership: VaultOwnership | null = null;
  private masterProfile: UserProfile | null = null;

  private peers = new Map<string, ConnectedPeer>();
  private yDocs = new Map<string, Y.Doc>();
  private noteRevs = new Map<string, number>();
  private lastDiskContents = new Map<string, string>();
  private diskFlushTimers = new Map<string, NodeJS.Timeout>();
  private historyBaselineContents = new Map<string, string>();
  private historyTimers = new Map<string, NodeJS.Timeout>();
  private lastAuthorByNote = new Map<string, Pick<UserProfile, 'id' | 'displayName' | 'avatarColor'>>();
  private locksByNote = new Map<string, TextSelectionLock[]>();

  private tunnelStatus: SyncSessionState['tunnelStatus'] = 'off';
  private tunnelUrl: string | null = null;
  private tunnelError: string | null = null;

  constructor(vaultService: VaultService, userDataDir: string, callbacks: HostCallbacks) {
    this.vaultService = vaultService;
    this.cloudflared = new CloudflaredService(userDataDir);
    this.callbacks = callbacks;
  }

  isHosting(): boolean {
    return this.wss !== null;
  }

  private getLanIpv4Addresses(): string[] {
    const ifaces = os.networkInterfaces();
    const addresses: string[] = [];
    for (const entries of Object.values(ifaces)) {
      if (!entries) continue;
      for (const entry of entries) {
        if (entry.family === 'IPv4' && !entry.internal) {
          addresses.push(entry.address);
        }
      }
    }
    if (addresses.length === 0) addresses.push('127.0.0.1');
    return addresses;
  }

  private buildLocksRecord(): Record<string, TextSelectionLock[]> {
    const rec: Record<string, TextSelectionLock[]> = {};
    for (const [notePath, locks] of this.locksByNote.entries()) {
      if (locks.length > 0) {
        rec[notePath] = locks;
      }
    }
    return rec;
  }

  getState(localProfile: UserProfile | null): SyncSessionState {
    const config = this.vaultService.getConfig();
    const ownership = config?.ownership;
    const isValidOwnership = verifyVaultOwnership(ownership);
    const hasVault = this.vaultService.getVaultPath() !== null;
    const isMaster = Boolean(
      hasVault &&
        localProfile &&
        ownership &&
        isValidOwnership &&
        ownership.ownerProfileId === localProfile.id
    );
    const needsOwnershipClaim = Boolean(hasVault && (!ownership || !isValidOwnership) && !config?.syncedOrigin);
    const syncPrefs = config?.syncPrefs ?? DEFAULT_SYNC_PREFERENCES;

    const lanIps = this.getLanIpv4Addresses();
    const lanUrls = this.port ? lanIps.map((ip) => `ws://${ip}:${this.port}`) : [];
    const primaryLanWs = lanUrls[0] ?? (this.port ? `ws://127.0.0.1:${this.port}` : null);

    const lanShareUrl =
      this.isHosting() && this.ownership && this.sessionToken && this.secretKeyBase64 && primaryLanWs
        ? buildSyncShareUrl({
            wsUrl: primaryLanWs,
            vaultId: this.ownership.vaultId,
            vaultName: config?.name ?? 'Osmium Vault',
            sessionToken: this.sessionToken,
            secretKeyBase64: this.secretKeyBase64,
            minAppVersion: MIN_SYNC_APP_VERSION,
          })
        : null;

    const tunnelShareUrl =
      this.isHosting() && this.ownership && this.sessionToken && this.secretKeyBase64 && this.tunnelUrl
        ? buildSyncShareUrl({
            wsUrl: this.tunnelUrl,
            vaultId: this.ownership.vaultId,
            vaultName: config?.name ?? 'Osmium Vault',
            sessionToken: this.sessionToken,
            secretKeyBase64: this.secretKeyBase64,
            minAppVersion: MIN_SYNC_APP_VERSION,
          })
        : null;

    const peerList: SyncPeerInfo[] = [];
    if (this.isHosting() && this.masterProfile) {
      peerList.push({
        profile: this.masterProfile,
        role: 'owner',
        connectedAt: Date.now(),
      });
      for (const peer of this.peers.values()) {
        peerList.push({
          profile: peer.profile,
          role: 'editor',
          connectedAt: peer.connectedAt,
          activeNotePath: peer.activeNotePath,
        });
      }
    }

    return {
      mode: this.isHosting() ? 'hosting' : 'idle',
      role: this.isHosting() ? 'master' : 'none',
      sessionId: this.sessionId,
      vaultId: ownership?.vaultId ?? config?.syncedOrigin?.vaultId ?? null,
      vaultName: config?.name ?? null,
      port: this.port,
      lanUrls,
      tunnelUrl: this.tunnelUrl,
      tunnelStatus: this.tunnelStatus,
      tunnelError: this.tunnelError,
      shareUrl: tunnelShareUrl ?? lanShareUrl,
      lanShareUrl,
      tunnelShareUrl,
      minAppVersion: MIN_SYNC_APP_VERSION,
      peers: peerList,
      locksByNote: this.buildLocksRecord(),
      syncPrefs,
      isMasterOfVault: isMaster,
      needsOwnershipClaim,
      vaultOwnerName: ownership?.ownerDisplayName ?? config?.syncedOrigin?.ownerName ?? null,
      errorMessage: null,
    };
  }

  private emitState(): void {
    this.callbacks.onStateChanged(this.getState(this.masterProfile));
  }

  async start(
    masterProfile: UserProfile,
    options?: { enableTunnel?: boolean; port?: number }
  ): Promise<SyncSessionState> {
    if (this.isHosting()) {
      return this.getState(masterProfile);
    }
    const vaultPath = this.vaultService.getVaultPath();
    const config = this.vaultService.getConfig();
    if (!vaultPath || !config) {
      throw new Error('Open a vault before starting a Sync Session.');
    }
    if (!config.ownership || !verifyVaultOwnership(config.ownership)) {
      throw new Error('Vault ownership has not been claimed yet. Claim Vault Ownership first.');
    }
    if (config.ownership.ownerProfileId !== masterProfile.id) {
      throw new Error(
        `Only the Vault Master (${config.ownership.ownerDisplayName}) can host a Sync Session for this vault.`
      );
    }

    const secrets = generateSessionSecrets();
    this.sessionId = secrets.sessionId;
    this.sessionToken = secrets.sessionToken;
    this.secretKeyBase64 = secrets.secretKeyBase64;
    this.ownership = config.ownership;
    this.masterProfile = masterProfile;
    this.tunnelStatus = 'off';
    this.tunnelUrl = null;
    this.tunnelError = null;

    this.server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          app: 'Osmium',
          syncProtocol: SYNC_PROTOCOL_VERSION,
          minAppVersion: MIN_SYNC_APP_VERSION,
          vaultName: config.name,
        })
      );
    });

    // Cap frame size so a malicious peer can't exhaust memory with one giant frame.
    this.wss = new WebSocketServer({ server: this.server, maxPayload: SYNC_MAX_FRAME_BYTES });
    this.wss.on('connection', (ws) => this.handleConnection(ws));

    const bindPort = options?.port ?? 0;
    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(bindPort, '0.0.0.0', () => {
        const addr = this.server!.address();
        this.port = typeof addr === 'object' && addr ? addr.port : bindPort;
        resolve();
      });
    });

    this.emitState();
    this.callbacks.syncLog?.startSession({
      vaultRoot: vaultPath,
      role: 'master',
      sessionId: this.sessionId,
      actorName: masterProfile.displayName,
      actorId: masterProfile.id,
      detail: `Hosting vault "${config.name}" on port ${this.port}`,
    });

    // Warm up Master's virtualized in-memory doc store so all notes exist canonically
    const syncPrefs = config.syncPrefs ?? DEFAULT_SYNC_PREFERENCES;
    const snap = this.vaultService.getSnapshot();
    for (const entry of snap.entries) {
      if (
        (entry.kind === 'markdown' || entry.kind === 'canvas') &&
        !isPathExcluded(entry.path, syncPrefs.excludePatterns)
      ) {
        await this.ensureYDoc(entry.path);
      }
    }

    this.callbacks.onToast?.(`Sync Session Started (SSS) on port ${this.port}`);

    if (options?.enableTunnel) {
      void this.enableTunnel();
    }

    return this.getState(masterProfile);
  }

  async enableTunnel(): Promise<SyncSessionState> {
    if (!this.isHosting() || !this.port || !this.masterProfile) {
      throw new Error('Sync session is not active.');
    }
    this.tunnelError = null;
    this.tunnelStatus = 'starting';
    this.emitState();
    try {
      const wssUrl = await this.cloudflared.start(this.port, (phase) => {
        this.tunnelStatus = phase;
        this.emitState();
      });
      this.tunnelUrl = wssUrl;
      this.tunnelStatus = 'active';
      this.callbacks.syncLog?.log('TUNNEL_UP', {
        role: 'master',
        actorName: this.masterProfile.displayName,
        detail: wssUrl,
      });
      this.emitState();
    } catch (err) {
      this.tunnelStatus = 'error';
      this.tunnelUrl = null;
      this.tunnelError = err instanceof Error ? err.message : 'Failed to start Cloudflare tunnel';
      this.callbacks.syncLog?.log('TUNNEL_ERR', {
        role: 'master',
        actorName: this.masterProfile.displayName,
        detail: this.tunnelError,
      });
      this.emitState();
    }
    return this.getState(this.masterProfile);
  }

  async disableTunnel(): Promise<SyncSessionState> {
    await this.cloudflared.stop();
    this.tunnelUrl = null;
    this.tunnelStatus = 'off';
    this.tunnelError = null;
    this.emitState();
    return this.getState(this.masterProfile);
  }

  async stop(): Promise<void> {
    const wasHosting = this.isHosting();
    const endedBy = this.masterProfile?.displayName ?? 'Vault Master';
    // Flush pending revisions & disk writes cleanly
    for (const notePath of Array.from(this.historyTimers.keys())) {
      await this.flushRevisionForNote(notePath);
    }
    for (const [notePath, timer] of this.diskFlushTimers.entries()) {
      clearTimeout(timer);
      this.diskFlushTimers.delete(notePath);
      await this.flushDocToDisk(notePath);
    }

    if (wasHosting) {
      this.callbacks.syncLog?.log('SESSION_STOP', {
        role: 'master',
        actorName: endedBy,
        detail: `Session ended (${this.peers.size} peer(s) notified)`,
      });
      this.broadcast({
        type: 'session-ended',
        reason: 'Host stopped sync session',
        endedBy,
      });
      await this.callbacks.syncLog?.flush();
    }

    await this.cloudflared.stop();
    this.tunnelUrl = null;
    this.tunnelStatus = 'off';
    this.tunnelError = null;

    for (const peer of this.peers.values()) {
      try {
        peer.ws.close(1000, 'Host stopped sync session');
      } catch {
        // ignore
      }
    }
    this.peers.clear();
    this.locksByNote.clear();
    this.yDocs.clear();
    this.noteRevs.clear();
    this.lastDiskContents.clear();
    this.historyBaselineContents.clear();
    this.lastAuthorByNote.clear();

    if (this.wss) {
      await new Promise<void>((resolve) => this.wss!.close(() => resolve()));
      this.wss = null;
    }
    if (this.server) {
      await new Promise<void>((resolve) => this.server!.close(() => resolve()));
      this.server = null;
    }

    this.port = null;
    this.sessionId = null;
    this.sessionToken = null;
    this.secretKeyBase64 = null;
    this.ownership = null;
    const prevMaster = this.masterProfile;
    this.masterProfile = null;
    this.callbacks.onStateChanged(this.getState(prevMaster));
    if (wasHosting) {
      this.callbacks.onToast?.('Sync Session Stopped');
    }
  }

  private sendEncrypted(ws: WebSocket, msg: SyncWireMessage): void {
    if (ws.readyState !== WebSocket.OPEN || !this.secretKeyBase64) return;
    const frame: EncryptedSyncEnvelope = {
      kind: 'enc',
      payload: encryptEnvelope(msg, this.secretKeyBase64),
    };
    ws.send(JSON.stringify(frame));
  }

  private broadcast(msg: SyncWireMessage, excludePeerId?: string): void {
    for (const [peerId, peer] of this.peers.entries()) {
      if (excludePeerId && peerId === excludePeerId) continue;
      this.sendEncrypted(peer.ws, msg);
    }
  }

  private handleConnection(ws: WebSocket): void {
    let authedPeer: ConnectedPeer | null = null;

    const authTimeout = setTimeout(() => {
      if (!authedPeer) {
        try {
          ws.close(4001, 'Handshake timeout');
        } catch {
          // ignore
        }
      }
    }, 10_000);

    ws.on('message', async (raw) => {
      try {
        const text = typeof raw === 'string' ? raw : raw.toString('utf-8');
        const parsed = JSON.parse(text) as PlainHelloFrame | EncryptedSyncEnvelope;

        if (!authedPeer) {
          if (parsed.kind !== 'hello') {
            ws.close(4002, 'Expected hello');
            return;
          }
          clearTimeout(authTimeout);
          if (
            compareSemver(parsed.appVersion || '0.0.0', MIN_SYNC_APP_VERSION) < 0 ||
            parsed.protocolVersion !== SYNC_PROTOCOL_VERSION
          ) {
            const errFrame: PlainHelloErrorFrame = {
              kind: 'upgrade-required',
              minAppVersion: MIN_SYNC_APP_VERSION,
              message: `Your Osmium version (${parsed.appVersion}) is older than required (${MIN_SYNC_APP_VERSION}). Please update Osmium to collaborate.`,
            };
            ws.send(JSON.stringify(errFrame));
            ws.close(4003, 'Upgrade required');
            return;
          }
          if (!this.sessionToken || !tokensEqual(parsed.token, this.sessionToken)) {
            const errFrame: PlainHelloErrorFrame = {
              kind: 'auth-error',
              message: 'Invalid or expired sync invite token.',
            };
            ws.send(JSON.stringify(errFrame));
            ws.close(4004, 'Unauthorized');
            return;
          }

          const peerId = `${parsed.profile.id}-${crypto.randomBytes(3).toString('hex')}`;
          authedPeer = {
            id: peerId,
            ws,
            profile: parsed.profile,
            connectedAt: Date.now(),
            activeNotePath: null,
          };
          this.peers.set(peerId, authedPeer);

          const config = this.vaultService.getConfig();
          const syncPrefs = config?.syncPrefs ?? DEFAULT_SYNC_PREFERENCES;
          const manifest = await this.vaultService.computeSyncManifest(syncPrefs);
          const sharedTheme = syncPrefs.syncPreferences
            ? await this.callbacks.getThemeSettings?.()
            : undefined;

          this.sendEncrypted(ws, {
            type: 'welcome',
            sessionId: this.sessionId!,
            vaultId: this.ownership!.vaultId,
            vaultName: config?.name ?? 'Shared Vault',
            ownership: this.ownership!,
            syncPrefs,
            sharedGraph: syncPrefs.syncPreferences ? config?.graph : undefined,
            sharedTheme,
            peers: this.getState(this.masterProfile).peers,
            locksByNote: this.buildLocksRecord(),
            manifest,
          });

          this.broadcast({ type: 'peers-update', peers: this.getState(this.masterProfile).peers }, peerId);
          this.callbacks.syncLog?.log('HELLO_AUTH', {
            role: 'editor',
            actorId: parsed.profile.id,
            actorName: parsed.profile.displayName,
            detail: `Peer connected (client v${parsed.appVersion})`,
          });
          this.emitState();
          this.callbacks.onToast?.(`${parsed.profile.displayName} joined sync session`);
          return;
        }

        if (parsed.kind !== 'enc' || !this.secretKeyBase64) return;
        const msg = decryptEnvelope<SyncWireMessage>(parsed.payload, this.secretKeyBase64);
        await this.handlePeerMessage(authedPeer, msg);
      } catch (err) {
        if (authedPeer) {
          this.sendEncrypted(ws, {
            type: 'error',
            message: err instanceof Error ? err.message : 'Sync message error',
          });
        }
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (!authedPeer) return;
      const closedPeer = authedPeer;
      this.peers.delete(closedPeer.id);

      // Session-scoped locks held by disconnected peer auto-release
      for (const [notePath, locks] of this.locksByNote.entries()) {
        const remaining = locks.filter((l) => l.ownerProfileId !== closedPeer.profile.id);
        if (remaining.length !== locks.length) {
          this.locksByNote.set(notePath, remaining);
          this.broadcast({ type: 'locks-update', notePath, locks: remaining });
        }
      }

      this.broadcast({ type: 'peers-update', peers: this.getState(this.masterProfile).peers });
      this.callbacks.syncLog?.log('WS_CLOSE', {
        role: 'editor',
        actorId: closedPeer.profile.id,
        actorName: closedPeer.profile.displayName,
        detail: 'Peer disconnected',
      });
      this.emitState();
      this.callbacks.onToast?.(`${closedPeer.profile.displayName} left sync session`);
    });
  }

  private async ensureYDoc(relPath: string): Promise<Y.Doc> {
    const norm = normalizeVaultPath(relPath);
    const existing = this.yDocs.get(norm);
    if (existing) return existing;

    const doc = new Y.Doc();
    let content = '';
    try {
      content = await this.vaultService.readFile(norm);
    } catch {
      content = '';
    }
    doc.transact(() => {
      doc.getText('content').insert(0, content);
    }, 'init');

    this.yDocs.set(norm, doc);
    this.lastDiskContents.set(norm, content);
    this.historyBaselineContents.set(norm, content);
    return doc;
  }

  private resolveLocksForNote(notePath: string, doc: Y.Doc): TextSelectionLock[] {
    const norm = normalizeVaultPath(notePath);
    const locks = this.locksByNote.get(norm) ?? [];
    if (locks.length === 0) return [];
    const text = doc.getText('content').toString();
    const updated: TextSelectionLock[] = [];
    for (const lock of locks) {
      const startRel = Y.decodeRelativePosition(Buffer.from(lock.startRelBase64, 'base64'));
      const endRel = Y.decodeRelativePosition(Buffer.from(lock.endRelBase64, 'base64'));
      const startAbs = Y.createAbsolutePositionFromRelativePosition(startRel, doc);
      const endAbs = Y.createAbsolutePositionFromRelativePosition(endRel, doc);
      if (!startAbs || !endAbs) continue;
      const from = Math.min(startAbs.index, endAbs.index);
      const to = Math.max(startAbs.index, endAbs.index);
      if (from === to) continue;
      updated.push({
        ...lock,
        resolvedFrom: from,
        resolvedTo: to,
        snippetPreview: text.slice(from, to).slice(0, 60),
      });
    }
    this.locksByNote.set(norm, updated);
    return updated;
  }

  private validateIncomingUpdateAgainstLocks(
    notePath: string,
    doc: Y.Doc,
    updateBytes: Uint8Array,
    actorProfileId: string
  ): { ok: true } | { ok: false; blockingLock: TextSelectionLock } {
    if (this.masterProfile && actorProfileId === this.masterProfile.id) {
      return { ok: true };
    }
    const locks = this.resolveLocksForNote(notePath, doc);
    const foreignLocks = locks.filter((l) => l.ownerProfileId !== actorProfileId);
    if (foreignLocks.length === 0) return { ok: true };

    const beforeText = doc.getText('content').toString();
    const scratch = new Y.Doc();
    Y.applyUpdate(scratch, Y.encodeStateAsUpdate(doc));
    Y.applyUpdate(scratch, updateBytes);
    const afterText = scratch.getText('content').toString();

    for (const lock of foreignLocks) {
      const lockedBefore = beforeText.slice(lock.resolvedFrom, lock.resolvedTo);
      const startRel = Y.decodeRelativePosition(Buffer.from(lock.startRelBase64, 'base64'));
      const endRel = Y.decodeRelativePosition(Buffer.from(lock.endRelBase64, 'base64'));
      const sAbs = Y.createAbsolutePositionFromRelativePosition(startRel, scratch);
      const eAbs = Y.createAbsolutePositionFromRelativePosition(endRel, scratch);
      if (!sAbs || !eAbs) {
        return { ok: false, blockingLock: lock };
      }
      const nextFrom = Math.min(sAbs.index, eAbs.index);
      const nextTo = Math.max(sAbs.index, eAbs.index);
      const lockedAfter = afterText.slice(nextFrom, nextTo);
      if (lockedAfter !== lockedBefore) {
        return { ok: false, blockingLock: lock };
      }
    }
    return { ok: true };
  }

  private scheduleDiskFlushAndHistory(
    notePath: string,
    author: Pick<UserProfile, 'id' | 'displayName' | 'avatarColor'>
  ): void {
    const norm = normalizeVaultPath(notePath);
    this.lastAuthorByNote.set(norm, author);

    const existingDisk = this.diskFlushTimers.get(norm);
    if (existingDisk) clearTimeout(existingDisk);
    this.diskFlushTimers.set(
      norm,
      setTimeout(() => {
        this.diskFlushTimers.delete(norm);
        void this.flushDocToDisk(norm);
      }, 280)
    );

    const existingHist = this.historyTimers.get(norm);
    if (existingHist) clearTimeout(existingHist);
    this.historyTimers.set(
      norm,
      setTimeout(() => {
        this.historyTimers.delete(norm);
        void this.flushRevisionForNote(norm);
      }, 6000)
    );
  }

  private async flushDocToDisk(notePath: string): Promise<void> {
    const doc = this.yDocs.get(notePath);
    if (!doc) return;
    const nextText = doc.getText('content').toString();
    if (this.lastDiskContents.get(notePath) === nextText) return;
    this.lastDiskContents.set(notePath, nextText);
    try {
      await this.vaultService.writeFile(notePath, nextText);
      this.vaultService.emitSnapshotRefresh([
        { eventType: 'change', path: notePath, external: false },
      ]);
    } catch {
      // Ignore if file deleted concurrently
    }
  }

  private async flushRevisionForNote(notePath: string): Promise<void> {
    const timer = this.historyTimers.get(notePath);
    if (timer) {
      clearTimeout(timer);
      this.historyTimers.delete(notePath);
    }
    const vaultRoot = this.vaultService.getVaultPath();
    const doc = this.yDocs.get(notePath);
    if (!vaultRoot || !doc) return;
    const prev = this.historyBaselineContents.get(notePath) ?? '';
    const next = doc.getText('content').toString();
    if (prev === next) return;
    const author = this.lastAuthorByNote.get(notePath) ??
      this.masterProfile ?? { id: 'system', displayName: 'Master', avatarColor: '#5E9EA0' };
    await recordNoteRevision({
      vaultRoot,
      notePath,
      author,
      previousContent: prev,
      nextContent: next,
    });
    this.historyBaselineContents.set(notePath, next);
  }

  private async handlePeerMessage(peer: ConnectedPeer, msg: SyncWireMessage): Promise<void> {
    const syncPrefs = this.vaultService.getConfig()?.syncPrefs ?? DEFAULT_SYNC_PREFERENCES;

    if (msg.type === 'manifest-req') {
      const manifest = await this.vaultService.computeSyncManifest(syncPrefs);
      this.sendEncrypted(peer.ws, { type: 'rpc-result', requestId: msg.requestId, ok: true, data: manifest });
      return;
    }

    if (msg.type === 'asset-req') {
      for (const reqPath of msg.paths) {
        if (isPathExcluded(reqPath, syncPrefs.excludePatterns)) continue;
        try {
          const buf = await this.vaultService.readBinaryFile(reqPath);
          const norm = normalizeVaultPath(reqPath);
          const kind = norm.endsWith('.md') ? 'markdown' : norm.endsWith('.canvas') ? 'canvas' : 'attachment';
          this.sendEncrypted(peer.ws, {
            type: 'asset-data',
            requestId: msg.requestId,
            path: norm,
            kind,
            contentBase64: buf.toString('base64'),
          });
        } catch {
          // Skip missing file
        }
      }
      this.sendEncrypted(peer.ws, { type: 'asset-done', requestId: msg.requestId });
      return;
    }

    if (msg.type === 'y-join-note') {
      const norm = normalizeVaultPath(msg.notePath);
      peer.activeNotePath = norm;
      const doc = await this.ensureYDoc(norm);
      const stateUpdate = Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64');
      const text = doc.getText('content').toString();
      const rev = this.noteRevs.get(norm) ?? 0;
      const locks = this.resolveLocksForNote(norm, doc);
      this.callbacks.syncLog?.log('NOTE_JOIN', {
        role: 'editor',
        actorId: peer.profile.id,
        actorName: peer.profile.displayName,
        notePath: norm,
        rev,
        afterLen: text.length,
      });
      this.sendEncrypted(peer.ws, {
        type: 'y-state',
        requestId: msg.requestId,
        notePath: norm,
        updateBase64: stateUpdate,
        text,
        rev,
        locks,
      });
      this.emitState();
      return;
    }

    if (msg.type === 'y-update') {
      const norm = normalizeVaultPath(msg.notePath);
      if (isPathExcluded(norm, syncPrefs.excludePatterns)) return;
      const doc = await this.ensureYDoc(norm);
      const updateBytes = Buffer.from(msg.updateBase64, 'base64');
      const check = this.validateIncomingUpdateAgainstLocks(norm, doc, updateBytes, peer.profile.id);
      if (!check.ok) {
        // Reject mutation touching a foreign lock and resync peer to canonical Master state
        const canonical = Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64');
        const canonText = doc.getText('content').toString();
        const rev = this.noteRevs.get(norm) ?? 0;
        const locks = this.resolveLocksForNote(norm, doc);
        this.callbacks.syncLog?.log('LOCK_REJECT', {
          role: 'editor',
          actorId: peer.profile.id,
          actorName: peer.profile.displayName,
          notePath: norm,
          detail: `Blocked edit inside lock owned by ${check.blockingLock.ownerName}`,
        });
        this.sendEncrypted(peer.ws, {
          type: 'error',
          message: `Cannot edit text locked by ${check.blockingLock.ownerName}`,
        });
        this.sendEncrypted(peer.ws, {
          type: 'y-state',
          notePath: norm,
          updateBase64: canonical,
          text: canonText,
          rev,
          locks,
        });
        return;
      }

      const beforeLen = doc.getText('content').length;
      Y.applyUpdate(doc, updateBytes, peer.profile.id);
      const afterText = doc.getText('content').toString();
      const afterLen = afterText.length;
      const rev = (this.noteRevs.get(norm) ?? 0) + 1;
      this.noteRevs.set(norm, rev);

      const nextLocks = this.resolveLocksForNote(norm, doc);
      this.scheduleDiskFlushAndHistory(norm, peer.profile);

      this.callbacks.syncLog?.log('Y_UPDATE_RX', {
        role: 'editor',
        actorId: peer.profile.id,
        actorName: peer.profile.displayName,
        notePath: norm,
        rev,
        beforeLen,
        afterLen,
        bytes: updateBytes.length,
        summary: `${afterLen >= beforeLen ? '+' : ''}${afterLen - beforeLen} chars`,
      });
      this.callbacks.syncLog?.log('EDIT_APPLIED', {
        role: 'editor',
        actorId: peer.profile.id,
        actorName: peer.profile.displayName,
        notePath: norm,
        rev,
        beforeLen,
        afterLen,
      });

      // Broadcast delta + canonical text/rev to all other peers and update Master's renderer
      this.callbacks.onDocUpdateForRenderer({ notePath: norm, updateBase64: msg.updateBase64 });
      this.callbacks.onNoteTextUpdated?.({
        notePath: norm,
        text: afterText,
        rev,
        authorName: peer.profile.displayName,
      });
      this.broadcast(
        {
          type: 'y-update',
          notePath: norm,
          updateBase64: msg.updateBase64,
          fullText: afterText,
          rev,
          authorProfileId: peer.profile.id,
          authorName: peer.profile.displayName,
          authorColor: peer.profile.avatarColor,
        },
        peer.id
      );
      if (nextLocks.length > 0) {
        this.broadcast({ type: 'locks-update', notePath: norm, locks: nextLocks });
        this.emitState();
      }
      return;
    }

    if (msg.type === 'y-awareness') {
      this.callbacks.onAwarenessForRenderer({
        notePath: msg.notePath,
        awarenessBase64: msg.awarenessBase64,
      });
      this.broadcast(msg, peer.id);
      return;
    }

    if (msg.type === 'lock-req') {
      try {
        const lock = await this.lockSelection(msg.notePath, msg.from, msg.to, peer.profile);
        this.sendEncrypted(peer.ws, { type: 'rpc-result', requestId: msg.requestId, ok: true, data: lock });
      } catch (err) {
        this.sendEncrypted(peer.ws, {
          type: 'rpc-result',
          requestId: msg.requestId,
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to lock selection',
        });
      }
      return;
    }

    if (msg.type === 'lock-release') {
      try {
        await this.unlockSelection(msg.notePath, msg.lockId, peer.profile);
        this.sendEncrypted(peer.ws, { type: 'rpc-result', requestId: msg.requestId, ok: true, data: null });
      } catch (err) {
        this.sendEncrypted(peer.ws, {
          type: 'rpc-result',
          requestId: msg.requestId,
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to unlock selection',
        });
      }
      return;
    }

    if (msg.type === 'history-list') {
      const list = await this.getNoteHistory(msg.notePath);
      this.sendEncrypted(peer.ws, { type: 'rpc-result', requestId: msg.requestId, ok: true, data: list });
      return;
    }

    if (msg.type === 'history-diff') {
      const detail = await this.getRevisionDiff(msg.notePath, msg.revisionId);
      this.sendEncrypted(peer.ws, { type: 'rpc-result', requestId: msg.requestId, ok: true, data: detail });
      return;
    }

    if (msg.type === 'history-restore') {
      try {
        const restoredContent = await this.restoreRevision(msg.notePath, msg.revisionId, peer.profile);
        this.sendEncrypted(peer.ws, {
          type: 'rpc-result',
          requestId: msg.requestId,
          ok: true,
          data: { restoredContent },
        });
      } catch (err) {
        this.sendEncrypted(peer.ws, {
          type: 'rpc-result',
          requestId: msg.requestId,
          ok: false,
          error: err instanceof Error ? err.message : 'Restore failed',
        });
      }
      return;
    }

    if (msg.type === 'file-op') {
      try {
        await this.applyPeerFileOp(peer, msg);
        if (msg.requestId) {
          this.sendEncrypted(peer.ws, { type: 'rpc-result', requestId: msg.requestId, ok: true, data: null });
        }
      } catch (err) {
        if (msg.requestId) {
          this.sendEncrypted(peer.ws, {
            type: 'rpc-result',
            requestId: msg.requestId,
            ok: false,
            error: err instanceof Error ? err.message : 'File operation failed',
          });
        }
      }
    }
  }

  private async applyPeerFileOp(
    peer: ConnectedPeer,
    msg: Extract<SyncWireMessage, { type: 'file-op' }>
  ): Promise<void> {
    const syncPrefs = this.vaultService.getConfig()?.syncPrefs ?? DEFAULT_SYNC_PREFERENCES;
    if (isPathExcluded(msg.path, syncPrefs.excludePatterns)) {
      throw new Error('This path is excluded by Vault Master sync preferences.');
    }

    if (msg.op === 'deleteEntry') {
      const locks = this.locksByNote.get(normalizeVaultPath(msg.path)) ?? [];
      if (locks.some((l) => l.ownerProfileId !== peer.profile.id)) {
        throw new Error('Cannot delete a note containing active locks owned by another collaborator.');
      }
    }

    // Cross-platform SSS guard: prevent Linux/macOS case collisions against Windows NTFS peers
    const checkCaseCollision = (targetRel: string) => {
      const normTarget = normalizeVaultPath(targetRel);
      const lowerTarget = normTarget.toLowerCase();
      const entries = this.vaultService.getSnapshot().entries;
      const conflict = entries.find(
        (e) => e.path.toLowerCase() === lowerTarget && e.path !== normTarget
      );
      if (conflict) {
        throw new Error(
          `Path "${normTarget}" conflicts case-insensitively with existing "${conflict.path}" for cross-platform SSS compatibility.`
        );
      }
    };

    if (msg.op === 'createNote' || msg.op === 'createFolder' || msg.op === 'createCanvas' || msg.op === 'createKanban' || msg.op === 'writeFile') {
      checkCaseCollision(msg.path);
    } else if (msg.op === 'renameEntry' && msg.newPath) {
      checkCaseCollision(msg.newPath);
    } else if (msg.op === 'moveEntry' && msg.targetFolder !== undefined) {
      const base = normalizeVaultPath(msg.path).split('/').pop() || '';
      const dest = msg.targetFolder ? `${normalizeVaultPath(msg.targetFolder).replace(/\/$/, '')}/${base}` : base;
      checkCaseCollision(dest);
    }

    if (msg.op === 'createNote') {
      const content = msg.contentBase64 ? Buffer.from(msg.contentBase64, 'base64').toString('utf-8') : undefined;
      await this.vaultService.writeFile(msg.path, content ?? '');
    } else if (msg.op === 'createFolder') {
      await this.vaultService.ensureFolderDirect(msg.path);
    } else if (msg.op === 'createCanvas' || msg.op === 'createKanban') {
      const content = msg.contentBase64 ? Buffer.from(msg.contentBase64, 'base64').toString('utf-8') : '{}';
      await this.vaultService.writeFile(msg.path, content);
    } else if (msg.op === 'writeFile' && msg.contentBase64) {
      await this.vaultService.writeBinaryFile(msg.path, Buffer.from(msg.contentBase64, 'base64'));
    } else if (msg.op === 'renameEntry' && msg.newPath) {
      await this.vaultService.renameEntry(msg.path, msg.newPath, msg.updateLinks ?? true);
      this.migrateNoteDocPath(msg.path, msg.newPath);
    } else if (msg.op === 'moveEntry' && msg.targetFolder !== undefined) {
      await this.vaultService.moveEntry(msg.path, msg.targetFolder, msg.updateLinks ?? true);
    } else if (msg.op === 'deleteEntry') {
      await this.vaultService.deleteEntry(msg.path);
      this.yDocs.delete(normalizeVaultPath(msg.path));
      this.locksByNote.delete(normalizeVaultPath(msg.path));
    }

    this.vaultService.emitSnapshotRefresh([
      { eventType: msg.op === 'deleteEntry' ? 'unlink' : 'change', path: msg.path, external: false },
    ]);
    this.broadcast({ ...msg, authorName: peer.profile.displayName }, peer.id);
    this.emitState();
  }

  private migrateNoteDocPath(oldPath: string, newPath: string): void {
    const oldNorm = normalizeVaultPath(oldPath);
    const newNorm = normalizeVaultPath(newPath);
    const doc = this.yDocs.get(oldNorm);
    if (doc) {
      this.yDocs.delete(oldNorm);
      this.yDocs.set(newNorm, doc);
    }
    const locks = this.locksByNote.get(oldNorm);
    if (locks) {
      this.locksByNote.delete(oldNorm);
      this.locksByNote.set(
        newNorm,
        locks.map((l) => ({ ...l, notePath: newNorm }))
      );
    }
  }

  // ---- Master Zero-Latency Local API ----

  async getMasterNoteYState(
    notePath: string
  ): Promise<{ stateUpdateBase64: string; text: string; rev: number; locks: TextSelectionLock[] }> {
    const norm = normalizeVaultPath(notePath);
    const doc = await this.ensureYDoc(norm);
    const text = doc.getText('content').toString();
    const rev = this.noteRevs.get(norm) ?? 0;
    this.callbacks.syncLog?.log('NOTE_JOIN', {
      role: 'master',
      actorId: this.masterProfile?.id,
      actorName: this.masterProfile?.displayName,
      notePath: norm,
      rev,
      afterLen: text.length,
    });
    return {
      stateUpdateBase64: Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64'),
      text,
      rev,
      locks: this.resolveLocksForNote(norm, doc),
    };
  }

  async applyMasterYUpdate(notePath: string, updateBase64: string): Promise<void> {
    if (!this.isHosting() || !this.masterProfile) return;
    const norm = normalizeVaultPath(notePath);
    const syncPrefs = this.vaultService.getConfig()?.syncPrefs ?? DEFAULT_SYNC_PREFERENCES;
    if (isPathExcluded(norm, syncPrefs.excludePatterns)) return;

    const doc = await this.ensureYDoc(norm);
    const beforeLen = doc.getText('content').length;
    const updateBytes = Buffer.from(updateBase64, 'base64');
    Y.applyUpdate(doc, updateBytes, this.masterProfile.id);
    const afterText = doc.getText('content').toString();
    const afterLen = afterText.length;
    const rev = (this.noteRevs.get(norm) ?? 0) + 1;
    this.noteRevs.set(norm, rev);

    const nextLocks = this.resolveLocksForNote(norm, doc);
    this.scheduleDiskFlushAndHistory(norm, this.masterProfile);

    this.callbacks.syncLog?.log('Y_UPDATE_LOCAL', {
      role: 'master',
      actorId: this.masterProfile.id,
      actorName: this.masterProfile.displayName,
      notePath: norm,
      rev,
      beforeLen,
      afterLen,
      bytes: updateBytes.length,
      summary: `${afterLen >= beforeLen ? '+' : ''}${afterLen - beforeLen} chars -> broadcast to ${this.peers.size} peer(s)`,
    });
    this.callbacks.onNoteTextUpdated?.({
      notePath: norm,
      text: afterText,
      rev,
      authorName: this.masterProfile.displayName,
    });

    this.broadcast({
      type: 'y-update',
      notePath: norm,
      updateBase64,
      fullText: afterText,
      rev,
      authorProfileId: this.masterProfile.id,
      authorName: this.masterProfile.displayName,
      authorColor: this.masterProfile.avatarColor,
    });
    if (nextLocks.length > 0) {
      this.broadcast({ type: 'locks-update', notePath: norm, locks: nextLocks });
    }
  }

  sendMasterAwareness(notePath: string, awarenessBase64: string): void {
    if (!this.isHosting()) return;
    this.broadcast({ type: 'y-awareness', notePath: normalizeVaultPath(notePath), awarenessBase64 });
  }

  async notifyMasterFileOp(
    op: Extract<SyncWireMessage, { type: 'file-op' }>['op'],
    relPath: string,
    extra?: { newPath?: string; targetFolder?: string; updateLinks?: boolean }
  ): Promise<void> {
    if (!this.isHosting()) return;
    const norm = normalizeVaultPath(relPath);
    const syncPrefs = this.vaultService.getConfig()?.syncPrefs ?? DEFAULT_SYNC_PREFERENCES;
    if (isPathExcluded(norm, syncPrefs.excludePatterns)) return;

    let contentBase64: string | undefined;
    if (op === 'createNote' || op === 'createCanvas' || op === 'createKanban' || op === 'writeFile') {
      try {
        const buf = await this.vaultService.readBinaryFile(norm);
        contentBase64 = buf.toString('base64');
      } catch {
        // ignore
      }
      if (op === 'writeFile' && (norm.endsWith('.md') || norm.endsWith('.canvas'))) {
        // Keep Y.Doc aligned if modified externally
        const doc = this.yDocs.get(norm);
        if (doc && contentBase64) {
          const text = Buffer.from(contentBase64, 'base64').toString('utf-8');
          const ytext = doc.getText('content');
          if (ytext.toString() !== text) {
            const sv = Y.encodeStateVector(doc);
            doc.transact(() => {
              ytext.delete(0, ytext.length);
              ytext.insert(0, text);
            }, this.masterProfile?.id);
            const delta = Buffer.from(Y.encodeStateAsUpdate(doc, sv)).toString('base64');
            this.broadcast({
              type: 'y-update',
              notePath: norm,
              updateBase64: delta,
              authorProfileId: this.masterProfile?.id,
              authorName: this.masterProfile?.displayName,
              authorColor: this.masterProfile?.avatarColor,
            });
            this.callbacks.onDocUpdateForRenderer({ notePath: norm, updateBase64: delta });
          }
        }
      }
    }

    if (op === 'renameEntry' && extra?.newPath) {
      this.migrateNoteDocPath(norm, extra.newPath);
    } else if (op === 'deleteEntry') {
      this.yDocs.delete(norm);
      this.locksByNote.delete(norm);
    }

    this.broadcast({
      type: 'file-op',
      op,
      path: norm,
      newPath: extra?.newPath,
      targetFolder: extra?.targetFolder,
      updateLinks: extra?.updateLinks,
      contentBase64,
      authorName: this.masterProfile?.displayName,
    });
  }

  async lockSelection(
    notePath: string,
    from: number,
    to: number,
    actor?: UserProfile
  ): Promise<TextSelectionLock> {
    const locker = actor ?? this.masterProfile;
    if (!locker) throw new Error('Profile required to lock selection');
    const norm = normalizeVaultPath(notePath);
    const min = Math.min(from, to);
    const max = Math.max(from, to);
    if (min === max) throw new Error('Select at least one character to lock.');

    const doc = await this.ensureYDoc(norm);
    const ytext = doc.getText('content');
    const clampedFrom = Math.max(0, Math.min(min, ytext.length));
    const clampedTo = Math.max(clampedFrom, Math.min(max, ytext.length));
    if (clampedFrom === clampedTo) {
      throw new Error('Selection range is empty.');
    }

    const existing = this.resolveLocksForNote(norm, doc);
    for (const item of existing) {
      if (
        item.ownerProfileId !== locker.id &&
        locker.id !== this.masterProfile?.id &&
        clampedFrom < item.resolvedTo &&
        clampedTo > item.resolvedFrom
      ) {
        throw new Error(`Selection overlaps text locked by ${item.ownerName}`);
      }
    }

    const startRel = Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(ytext, clampedFrom));
    const endRel = Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(ytext, clampedTo));
    const lock: TextSelectionLock = {
      lockId: crypto.randomUUID(),
      notePath: norm,
      startRelBase64: Buffer.from(startRel).toString('base64'),
      endRelBase64: Buffer.from(endRel).toString('base64'),
      resolvedFrom: clampedFrom,
      resolvedTo: clampedTo,
      snippetPreview: ytext.toString().slice(clampedFrom, clampedTo).slice(0, 60),
      ownerProfileId: locker.id,
      ownerName: locker.displayName,
      ownerColor: locker.avatarColor,
      createdAt: Date.now(),
    };

    const nextLocks = [...existing, lock];
    this.locksByNote.set(norm, nextLocks);
    this.broadcast({ type: 'locks-update', notePath: norm, locks: nextLocks });
    this.emitState();
    return lock;
  }

  async unlockSelection(notePath: string, lockId: string, actor?: UserProfile): Promise<void> {
    const requester = actor ?? this.masterProfile;
    if (!requester) throw new Error('Profile required');
    const norm = normalizeVaultPath(notePath);
    const existing = this.locksByNote.get(norm) ?? [];
    const target = existing.find((l) => l.lockId === lockId);
    if (!target) return;

    const isMaster = requester.id === this.masterProfile?.id;
    if (!isMaster && target.ownerProfileId !== requester.id) {
      throw new Error(`Only ${target.ownerName} or the Vault Master can unlock this selection.`);
    }

    const nextLocks = existing.filter((l) => l.lockId !== lockId);
    this.locksByNote.set(norm, nextLocks);
    this.broadcast({ type: 'locks-update', notePath: norm, locks: nextLocks });
    this.emitState();
  }

  async getNoteHistory(notePath: string): Promise<NoteRevisionMeta[]> {
    const root = this.vaultService.getVaultPath();
    if (!root) return [];
    await this.flushRevisionForNote(normalizeVaultPath(notePath));
    return listNoteRevisions(root, normalizeVaultPath(notePath));
  }

  async getRevisionDiff(notePath: string, revisionId: string): Promise<NoteRevisionDetail> {
    const root = this.vaultService.getVaultPath();
    if (!root) throw new Error('No vault open');
    const norm = normalizeVaultPath(notePath);
    const current = await this.vaultService.readFile(norm).catch(() => '');
    return getNoteRevisionDetail(root, norm, revisionId, current);
  }

  async restoreRevision(notePath: string, revisionId: string, actor?: UserProfile): Promise<string> {
    const root = this.vaultService.getVaultPath();
    if (!root) throw new Error('No vault open');
    const norm = normalizeVaultPath(notePath);
    const targetContent = await getRevisionContent(root, norm, revisionId);
    const doc = await this.ensureYDoc(norm);
    const beforeContent = doc.getText('content').toString();
    const sv = Y.encodeStateVector(doc);
    doc.transact(() => {
      const ytext = doc.getText('content');
      ytext.delete(0, ytext.length);
      ytext.insert(0, targetContent);
    }, actor?.id ?? this.masterProfile?.id);

    const delta = Buffer.from(Y.encodeStateAsUpdate(doc, sv)).toString('base64');
    await this.vaultService.writeFile(norm, targetContent);
    this.lastDiskContents.set(norm, targetContent);

    const who = actor ?? this.masterProfile ?? { id: 'master', displayName: 'Master', avatarColor: '#5E9EA0' };
    await recordNoteRevision({
      vaultRoot: root,
      notePath: norm,
      author: who,
      previousContent: beforeContent,
      nextContent: targetContent,
      isRestore: true,
    });
    this.historyBaselineContents.set(norm, targetContent);

    this.callbacks.onDocUpdateForRenderer({ notePath: norm, updateBase64: delta });
    this.broadcast({
      type: 'y-update',
      notePath: norm,
      updateBase64: delta,
      authorProfileId: who.id,
      authorName: who.displayName,
      authorColor: who.avatarColor,
    });
    this.vaultService.emitSnapshotRefresh([{ eventType: 'change', path: norm, external: false }]);
    return targetContent;
  }

  broadcastPreferencesUpdate(syncPrefs: SyncPreferences, graph?: GraphSettings, theme?: ThemeSettings): void {
    if (!this.isHosting()) return;
    this.broadcast({
      type: 'prefs-update',
      syncPrefs,
      sharedGraph: syncPrefs.syncPreferences ? graph : undefined,
      sharedTheme: syncPrefs.syncPreferences ? theme : undefined,
    });
    this.emitState();
  }
}
