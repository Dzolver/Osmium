import { isMapPath } from '../../shared/map/mapTypes';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import * as Y from 'yjs';
import { WebSocketServer, WebSocket } from 'ws';
import { DEFAULT_SYNC_PREFERENCES, normalizeVaultPath } from '../../shared/constants';
import {
  buildSyncShareUrl,
  compareSemver,
  MIN_SYNC_APP_VERSION,
  SYNC_PROTOCOL_VERSION,
} from '../../shared/sync/syncProtocol';
import {
  isEditableTextPath,
  isLiveTextPath,
  isSameOrInside,
  replacePathPrefix,
  shareableSyncFolder,
  shareableSyncPath,
} from '../../shared/sync/syncPaths';
import type {
  GraphSettings,
  NoteRevisionDetail,
  NoteRevisionMeta,
  SyncAccess,
  SyncJoinRequest,
  SyncPeerInfo,
  SyncPendingChange,
  SyncPreferences,
  SyncSessionState,
  TextSelectionLock,
  FileKind,
  ThemeSettings,
  UserProfile,
  VaultOwnership,
} from '../../shared/types';
import { CloudflaredService } from './cloudflaredService';
import {
  connectionKey,
  generateSessionSecrets,
  hostProof,
  randomNonce,
  SecureChannel,
  verifyClientProof,
  verifyIdentity,
  verifyVaultOwnership,
} from './syncCrypto';
import {
  getNoteRevisionDetail,
  getRevisionContent,
  listNoteRevisions,
  recordNoteRevision,
} from './syncHistoryService';
import type {
  EncryptedSyncEnvelope,
  PlainAuthFrame,
  PlainChallengeFrame,
  PlainHelloErrorFrame,
  PlainHelloFrame,
  SyncWireMessage,
} from './syncMessages';
import { SyncPendingStore } from './syncPendingStore';
import { normalizeCalendar } from '../../shared/chronology/chronology';
import { splitStrataLayout, type StrataLayoutFile } from '../../shared/strata/strataLayoutFile';
import { checkSheetBytes, SheetFiles } from './sheetFiles';
import type { VaultService } from './vaultService';
import type { SyncLogService } from './syncLogService';

interface ConnectedPeer {
  id: string;
  ws: WebSocket;
  profile: UserProfile;
  connectedAt: number;
  activeNotePath: string | null;
  /** Per-connection key and frame numbers (protocol v2). */
  channel: SecureChannel;
  access: SyncAccess;
  fingerprint: string;
  appVersion: string;
  /** Simple token bucket so one collaborator can't flood the host. */
  bucketTokens: number;
  bucketAt: number;
}

interface PendingJoin {
  requestId: string;
  peer: ConnectedPeer;
  at: number;
  timer: NodeJS.Timeout;
}

/** Messages a view-only collaborator may not send. */
const WRITE_MESSAGES = new Set([
  'y-update',
  'file-op',
  'lock-req',
  'lock-release',
  'history-restore',
  'chronology-request',
]);
const RATE_PER_SECOND = 300;
const RATE_BURST = 600;
const JOIN_WAIT_MS = 3 * 60_000;

/** Short, readable fingerprint of a profile key (shown when approving a join). */
export function keyFingerprint(publicKey: string): string {
  const hex = crypto
    .createHash('sha256')
    .update(publicKey)
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();
  return hex.match(/.{4}/g)!.join('-');
}

function isValidProfile(p: unknown): p is UserProfile {
  if (!p || typeof p !== 'object') return false;
  const o = p as Record<string, unknown>;
  const str = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max;
  return (
    str(o.id, 128) &&
    str(o.displayName, 120) &&
    typeof o.handle === 'string' &&
    (o.handle as string).length <= 120 &&
    str(o.avatarColor, 32) &&
    typeof o.initials === 'string' &&
    (o.initials as string).length <= 8 &&
    str(o.publicKey, 200)
  );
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
  /** The vault config changed because of the session (e.g. an approved calendar change). */
  onVaultConfigChanged?: () => void;
  getThemeSettings?: () => Promise<ThemeSettings | undefined>;
  syncLog?: SyncLogService;
}

/** Upper bound for a single encrypted sync frame. Attachments travel whole, so keep this generous. */
export const SYNC_MAX_FRAME_BYTES = 256 * 1024 * 1024;
/** Anything other than a file write must fit in this (a very large paste still does). */
export const SYNC_MAX_MESSAGE_BYTES = 8 * 1024 * 1024;
/** Cursor/presence payloads are tiny; anything bigger is dropped. */
export const SYNC_MAX_AWARENESS_BYTES = 64 * 1024;

type FileOpMessage = Extract<SyncWireMessage, { type: 'file-op' }>;

function basenameOf(p: string): string {
  const i = p.lastIndexOf('/');
  return i === -1 ? p : p.slice(i + 1);
}

function joinPath(folder: string, name: string): string {
  return folder ? `${folder}/${name}` : name;
}

/** Smallest single replacement turning `before` into `after` (keeps CRDT history tidy). */
function textDiff(
  before: string,
  after: string
): { at: number; remove: number; insert: string } | null {
  if (before === after) return null;
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before.charCodeAt(start) === after.charCodeAt(start)) start++;
  let endB = before.length;
  let endA = after.length;
  while (
    endB > start &&
    endA > start &&
    before.charCodeAt(endB - 1) === after.charCodeAt(endA - 1)
  ) {
    endB--;
    endA--;
  }
  return { at: start, remove: endB - start, insert: after.slice(start, endA) };
}

export class SyncHostService {
  private vaultService: VaultService;
  private sheets: SheetFiles;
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
  private lastAuthorByNote = new Map<
    string,
    Pick<UserProfile, 'id' | 'displayName' | 'avatarColor'>
  >();
  private locksByNote = new Map<string, TextSelectionLock[]>();

  /**
   * The session vault. Every map above is keyed by *session* path: what collaborators see.
   * `sessionToReal` maps a session path to its real vault path when a collaborator renamed or moved
   * it (held for approval), or to null when it only exists in the session (collaborator-created).
   * Paths with no entry (and no mapped ancestor) are the same in both.
   */
  private sessionToReal = new Map<string, string | null>();
  /** Pending delete id -> the session path collaborators can no longer reach. */
  private heldDeletes = new Map<string, string>();
  private pendingStore: SyncPendingStore;
  private lastPendingToastAt = 0;

  // Session controls (0.12)
  private requireApproval = true;
  private inviteExpiresAt: number | null = null;
  private pendingJoins = new Map<string, PendingJoin>();
  /** profile id -> public key first seen this session (no one else can take that id). */
  private knownKeys = new Map<string, string>();
  /** Keys the Master let in this session, with their access (reconnects skip the prompt). */
  private approvedKeys = new Map<string, SyncAccess>();
  /** Keys the Master removed and blocked for the rest of this session. */
  private blockedKeys = new Set<string>();

  private tunnelStatus: SyncSessionState['tunnelStatus'] = 'off';
  private tunnelUrl: string | null = null;
  private tunnelError: string | null = null;

  constructor(vaultService: VaultService, userDataDir: string, callbacks: HostCallbacks) {
    this.vaultService = vaultService;
    this.sheets = new SheetFiles(vaultService);
    this.cloudflared = new CloudflaredService(userDataDir);
    this.callbacks = callbacks;
    this.pendingStore = new SyncPendingStore(userDataDir);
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

  /** Locks keyed by real path, for the host's own window. */
  private buildLocksRecordForHost(): Record<string, TextSelectionLock[]> {
    const rec: Record<string, TextSelectionLock[]> = {};
    for (const [sessionPath, locks] of this.locksByNote.entries()) {
      const real = this.toReal(sessionPath);
      if (locks.length > 0 && real) rec[real] = locks.map((l) => ({ ...l, notePath: real }));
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
    const needsOwnershipClaim = Boolean(
      hasVault && (!ownership || !isValidOwnership) && !config?.syncedOrigin
    );
    const syncPrefs = config?.syncPrefs ?? DEFAULT_SYNC_PREFERENCES;

    const lanIps = this.getLanIpv4Addresses();
    const lanUrls = this.port ? lanIps.map((ip) => `ws://${ip}:${this.port}`) : [];
    const primaryLanWs = lanUrls[0] ?? (this.port ? `ws://127.0.0.1:${this.port}` : null);

    const lanShareUrl =
      this.isHosting() &&
      this.ownership &&
      this.sessionToken &&
      this.secretKeyBase64 &&
      primaryLanWs
        ? buildSyncShareUrl({
            wsUrl: primaryLanWs,
            vaultId: this.ownership.vaultId,
            vaultName: config?.name ?? 'Nebulore Vault',
            sessionToken: this.sessionToken,
            secretKeyBase64: this.secretKeyBase64,
            minAppVersion: MIN_SYNC_APP_VERSION,
          })
        : null;

    const tunnelShareUrl =
      this.isHosting() &&
      this.ownership &&
      this.sessionToken &&
      this.secretKeyBase64 &&
      this.tunnelUrl
        ? buildSyncShareUrl({
            wsUrl: this.tunnelUrl,
            vaultId: this.ownership.vaultId,
            vaultName: config?.name ?? 'Nebulore Vault',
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
          role: peer.access === 'view' ? 'viewer' : 'editor',
          connectedAt: peer.connectedAt,
          activeNotePath: peer.activeNotePath,
          peerId: peer.id,
          fingerprint: peer.fingerprint,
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
      locksByNote: this.buildLocksRecordForHost(),
      syncPrefs,
      isMasterOfVault: isMaster,
      pendingChanges:
        isMaster && ownership && this.pendingStore.getVaultId() === ownership.vaultId
          ? this.pendingStore.list()
          : undefined,
      joinRequests: this.isHosting()
        ? Array.from(this.pendingJoins.values()).map((j): SyncJoinRequest => ({
            requestId: j.requestId,
            profile: j.peer.profile,
            fingerprint: j.peer.fingerprint,
            at: j.at,
            appVersion: j.peer.appVersion,
          }))
        : undefined,
      requireApproval: this.requireApproval,
      inviteExpiresAt: this.inviteExpiresAt,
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
    options?: {
      enableTunnel?: boolean;
      port?: number;
      /** Ask the Master before anyone joins (default on). */
      requireApproval?: boolean;
      /** Invite link lifetime in minutes; 0 or absent = until the session stops. */
      inviteMinutes?: number;
    }
  ): Promise<SyncSessionState> {
    if (this.isHosting()) {
      return this.getState(masterProfile);
    }
    const vaultPath = this.vaultService.getVaultPath();
    const config = this.vaultService.getConfig();
    if (!vaultPath || !config) {
      throw new Error('Open a vault before starting a live session.');
    }
    if (!config.ownership || !verifyVaultOwnership(config.ownership)) {
      throw new Error('Vault ownership has not been claimed yet. Claim Vault Ownership first.');
    }
    if (config.ownership.ownerProfileId !== masterProfile.id) {
      throw new Error(
        `Only the owner (${config.ownership.ownerDisplayName}) can host a live session for this vault.`
      );
    }

    // Changes held from an earlier session (e.g. after a crash) stay part of the session vault.
    await this.pendingStore.load(config.ownership.vaultId);
    this.rebuildSessionFromStore();

    this.requireApproval = options?.requireApproval ?? true;
    this.inviteExpiresAt = options?.inviteMinutes
      ? Date.now() + options.inviteMinutes * 60_000
      : null;
    this.knownKeys.clear();
    this.approvedKeys.clear();
    this.blockedKeys.clear();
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
          app: 'Nebulore',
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
        (entry.kind === 'markdown' || entry.kind === 'canvas' || entry.kind === 'map') &&
        shareableSyncPath(entry.path, syncPrefs.excludePatterns)
      ) {
        const sessionPath = this.toSession(normalizeVaultPath(entry.path));
        if (await this.sessionEntryKind(sessionPath)) await this.ensureYDoc(sessionPath);
      }
    }

    this.callbacks.onToast?.(`Live session started on port ${this.port}`);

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
    const endedBy = this.masterProfile?.displayName ?? 'the owner';
    // Flush pending revisions & disk writes cleanly
    for (const notePath of Array.from(this.historyTimers.keys())) {
      await this.flushRevisionForNote(notePath);
    }
    for (const [notePath, timer] of this.diskFlushTimers.entries()) {
      clearTimeout(timer);
      this.diskFlushTimers.delete(notePath);
      await this.flushDocToDisk(notePath);
    }
    await this.pendingStore.flush();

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
    for (const join of this.pendingJoins.values()) {
      clearTimeout(join.timer);
      try {
        join.peer.ws.close(1000, 'Host stopped sync session');
      } catch {
        // ignore
      }
    }
    this.pendingJoins.clear();
    this.knownKeys.clear();
    this.approvedKeys.clear();
    this.blockedKeys.clear();
    this.inviteExpiresAt = null;
    this.peers.clear();
    this.locksByNote.clear();
    this.yDocs.clear();
    this.noteRevs.clear();
    this.lastDiskContents.clear();
    this.historyBaselineContents.clear();
    this.lastAuthorByNote.clear();
    this.sessionToReal.clear();
    this.heldDeletes.clear();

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
      this.callbacks.onToast?.('The live session ended');
    }
  }

  private sendEncrypted(peer: ConnectedPeer, msg: SyncWireMessage): void {
    if (peer.ws.readyState !== WebSocket.OPEN) return;
    const frame: EncryptedSyncEnvelope = peer.channel.seal(msg);
    peer.ws.send(JSON.stringify(frame));
  }

  private broadcast(msg: SyncWireMessage, excludePeerId?: string): void {
    for (const [peerId, peer] of this.peers.entries()) {
      if (excludePeerId && peerId === excludePeerId) continue;
      this.sendEncrypted(peer, msg);
    }
  }

  private handleConnection(ws: WebSocket): void {
    // Handshake state for this socket (protocol v2; see syncMessages.ts).
    let stage: 'hello' | 'auth' | 'pending' | 'ready' | 'closed' = 'hello';
    let clientNonce = '';
    let serverNonce = '';
    let handshakeKey = '';
    let helloProfile: UserProfile | null = null;
    let helloVersion = '';
    let peer: ConnectedPeer | null = null;

    const refuse = (frame: PlainHelloErrorFrame, code: number, reason: string) => {
      stage = 'closed';
      try {
        ws.send(JSON.stringify(frame));
        ws.close(code, reason);
      } catch {
        // ignore
      }
    };

    const authTimeout = setTimeout(() => {
      if (stage === 'hello' || stage === 'auth') {
        stage = 'closed';
        try {
          ws.close(4001, 'Handshake timeout');
        } catch {
          // ignore
        }
      }
    }, 10_000);

    ws.on('message', async (raw) => {
      if (stage === 'closed') return;
      try {
        const text = typeof raw === 'string' ? raw : raw.toString('utf-8');
        if ((stage === 'hello' || stage === 'auth') && text.length > 64 * 1024) {
          refuse({ kind: 'auth-error', message: 'Handshake too large.' }, 4002, 'Bad handshake');
          return;
        }
        const parsed = JSON.parse(text) as
          PlainHelloFrame | PlainAuthFrame | EncryptedSyncEnvelope | { kind?: unknown };

        if (stage === 'hello') {
          const hello = parsed as PlainHelloFrame;
          if (hello.kind !== 'hello') {
            refuse({ kind: 'auth-error', message: 'Expected hello.' }, 4002, 'Expected hello');
            return;
          }
          if (
            compareSemver(String(hello.appVersion || '0.0.0'), MIN_SYNC_APP_VERSION) < 0 ||
            hello.protocolVersion !== SYNC_PROTOCOL_VERSION
          ) {
            refuse(
              {
                kind: 'upgrade-required',
                minAppVersion: MIN_SYNC_APP_VERSION,
                message: `Your Nebulore version (${String(hello.appVersion)}) is older than required (${MIN_SYNC_APP_VERSION}). Please update Nebulore to collaborate.`,
              },
              4003,
              'Upgrade required'
            );
            return;
          }
          if (!this.secretKeyBase64) {
            refuse({ kind: 'auth-error', message: 'This session has ended.' }, 4004, 'No session');
            return;
          }
          if (this.inviteExpiresAt && Date.now() > this.inviteExpiresAt) {
            refuse(
              {
                kind: 'auth-error',
                message: 'This invite link has expired. Ask the owner for a new one.',
              },
              4004,
              'Invite expired'
            );
            return;
          }
          if (
            !isValidProfile(hello.profile) ||
            typeof hello.clientNonce !== 'string' ||
            hello.clientNonce.length !== 43
          ) {
            refuse({ kind: 'auth-error', message: 'Malformed hello.' }, 4002, 'Bad hello');
            return;
          }
          helloProfile = hello.profile;
          helloVersion = String(hello.appVersion);
          clientNonce = hello.clientNonce;
          serverNonce = randomNonce();
          // Pin the key for this handshake, so rotating the invite mid-handshake can't mix keys.
          handshakeKey = this.secretKeyBase64;
          const challenge: PlainChallengeFrame = {
            kind: 'challenge',
            serverNonce,
            hostProof: hostProof(handshakeKey, clientNonce, serverNonce),
          };
          ws.send(JSON.stringify(challenge));
          stage = 'auth';
          return;
        }

        if (stage === 'auth') {
          clearTimeout(authTimeout);
          const auth = parsed as PlainAuthFrame;
          const profile = helloProfile!;
          if (
            auth.kind !== 'auth' ||
            !verifyClientProof(handshakeKey, clientNonce, serverNonce, profile, auth.clientProof)
          ) {
            refuse(
              { kind: 'auth-error', message: 'Invalid or expired sync invite.' },
              4004,
              'Unauthorized'
            );
            return;
          }
          if (!verifyIdentity(clientNonce, serverNonce, profile, auth.signature)) {
            refuse(
              { kind: 'auth-error', message: 'Your Nebulore profile could not be verified.' },
              4005,
              'Bad identity'
            );
            return;
          }
          // Identity binding: the Master's identity can't be borrowed, and a profile id belongs
          // to the first key that used it in this session.
          if (
            this.masterProfile &&
            (profile.id === this.masterProfile.id ||
              profile.publicKey === this.masterProfile.publicKey)
          ) {
            refuse(
              { kind: 'auth-error', message: 'This profile belongs to the owner.' },
              4005,
              'Bad identity'
            );
            return;
          }
          const known = this.knownKeys.get(profile.id);
          if (known && known !== profile.publicKey) {
            refuse(
              {
                kind: 'auth-error',
                message: 'Another collaborator already uses this profile in this session.',
              },
              4005,
              'Bad identity'
            );
            return;
          }
          if (this.blockedKeys.has(profile.publicKey)) {
            refuse(
              { kind: 'auth-error', message: 'The owner removed you from this session.' },
              4007,
              'Blocked'
            );
            return;
          }
          this.knownKeys.set(profile.id, profile.publicKey);

          peer = {
            id: `${profile.id}-${crypto.randomBytes(3).toString('hex')}`,
            ws,
            profile,
            connectedAt: Date.now(),
            activeNotePath: null,
            channel: new SecureChannel(
              connectionKey(handshakeKey, clientNonce, serverNonce),
              'h2c',
              'c2h'
            ),
            access: 'edit',
            fingerprint: keyFingerprint(profile.publicKey),
            appVersion: helloVersion,
            bucketTokens: RATE_BURST,
            bucketAt: Date.now(),
          };

          const remembered = this.approvedKeys.get(profile.publicKey);
          if (this.requireApproval && !remembered) {
            stage = 'pending';
            const requestId = crypto.randomBytes(9).toString('base64url');
            const waiting = peer;
            this.pendingJoins.set(requestId, {
              requestId,
              peer: waiting,
              at: Date.now(),
              timer: setTimeout(
                () => this.denyJoin(requestId, 'The owner did not answer in time.'),
                JOIN_WAIT_MS
              ),
            });
            this.sendEncrypted(waiting, {
              type: 'join-pending',
              message: 'Waiting for the owner to let you in…',
            });
            this.callbacks.syncLog?.log('HELLO_AUTH', {
              role: 'editor',
              actorId: profile.id,
              actorName: profile.displayName,
              detail: `Waiting for approval (key ${waiting.fingerprint}, client v${helloVersion})`,
            });
            this.callbacks.onToast?.(
              `${profile.displayName} wants to join — answer in the live session window`
            );
            this.emitState();
            return;
          }
          peer.access = remembered ?? 'edit';
          stage = 'ready';
          await this.admit(peer);
          return;
        }

        if (!peer) return;
        if (stage === 'pending' && this.peers.get(peer.id) === peer) stage = 'ready'; // approved

        // Flood protection: a burst allowance that refills steadily; running dry ends the connection.
        const now = Date.now();
        peer.bucketTokens = Math.min(
          RATE_BURST,
          peer.bucketTokens + ((now - peer.bucketAt) / 1000) * RATE_PER_SECOND
        );
        peer.bucketAt = now;
        if (peer.bucketTokens < 1) {
          stage = 'closed';
          this.callbacks.syncLog?.log('WS_CLOSE', {
            role: 'editor',
            actorId: peer.profile.id,
            actorName: peer.profile.displayName,
            detail: 'Disconnected: too many messages',
          });
          ws.close(4008, 'Too many messages');
          return;
        }
        peer.bucketTokens -= 1;

        const frame = parsed as EncryptedSyncEnvelope;
        if (frame.kind !== 'enc') return;
        let msg: SyncWireMessage;
        try {
          msg = peer.channel.open<SyncWireMessage>(frame);
        } catch {
          // A replayed, reordered or forged frame: the stream can't be trusted any more.
          stage = 'closed';
          ws.close(4006, 'Bad frame');
          return;
        }
        // Before admission frames are checked (so numbering stays in step) but never acted on.
        if (stage === 'pending') return;
        if (!msg || typeof msg !== 'object' || typeof (msg as { type?: unknown }).type !== 'string')
          return;
        if (
          text.length > SYNC_MAX_MESSAGE_BYTES &&
          !(msg.type === 'file-op' && msg.op === 'writeFile')
        ) {
          throw new Error('Message too large.');
        }
        await this.handlePeerMessage(peer, msg);
      } catch (err) {
        if (peer && stage === 'ready') {
          this.sendEncrypted(peer, {
            type: 'error',
            message: err instanceof Error ? err.message : 'Sync message error',
          });
        } else if (stage === 'hello' || stage === 'auth') {
          refuse({ kind: 'auth-error', message: 'Malformed handshake.' }, 4002, 'Bad handshake');
        }
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      const wasStage = stage;
      stage = 'closed';
      if (!peer) return;
      if (wasStage === 'pending') {
        for (const [id, join] of this.pendingJoins) {
          if (join.peer === peer) {
            clearTimeout(join.timer);
            this.pendingJoins.delete(id);
          }
        }
        this.emitState();
        return;
      }
      const closedPeer = peer;
      if (!this.peers.has(closedPeer.id)) return;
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

  /** Let an authenticated collaborator into the session. */
  private async admit(peer: ConnectedPeer): Promise<void> {
    this.peers.set(peer.id, peer);
    this.approvedKeys.set(peer.profile.publicKey, peer.access);
    const config = this.vaultService.getConfig();
    const syncPrefs = config?.syncPrefs ?? DEFAULT_SYNC_PREFERENCES;
    const manifest = await this.sessionManifest(syncPrefs);
    const sharedTheme = syncPrefs.syncPreferences
      ? await this.callbacks.getThemeSettings?.()
      : undefined;
    this.sendEncrypted(peer, {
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
      access: peer.access,
      chronology: config?.chronology,
    });
    this.broadcast(
      { type: 'peers-update', peers: this.getState(this.masterProfile).peers },
      peer.id
    );
    void this.broadcastStrataLayout(null, peer.id);
    this.callbacks.syncLog?.log('HELLO_AUTH', {
      role: peer.access === 'view' ? 'viewer' : 'editor',
      actorId: peer.profile.id,
      actorName: peer.profile.displayName,
      detail: `Peer joined (${peer.access === 'view' ? 'view only' : 'can edit'}, key ${peer.fingerprint}, client v${peer.appVersion})`,
    });
    this.emitState();
    this.callbacks.onToast?.(`${peer.profile.displayName} joined sync session`);
  }

  // ---------------------------------------------------------------------------------------------
  // Session controls (Vault Master)
  // ---------------------------------------------------------------------------------------------

  async approveJoin(requestId: string, access: SyncAccess): Promise<void> {
    const join = this.pendingJoins.get(requestId);
    if (!join) throw new Error('That join request is no longer waiting.');
    clearTimeout(join.timer);
    this.pendingJoins.delete(requestId);
    if (join.peer.ws.readyState !== WebSocket.OPEN) {
      this.emitState();
      return;
    }
    join.peer.access = access === 'view' ? 'view' : 'edit';
    await this.admit(join.peer);
  }

  denyJoin(requestId: string, message = 'The owner declined your request to join.'): void {
    const join = this.pendingJoins.get(requestId);
    if (!join) return;
    clearTimeout(join.timer);
    this.pendingJoins.delete(requestId);
    this.sendEncrypted(join.peer, { type: 'join-denied', message });
    try {
      join.peer.ws.close(4009, 'Join denied');
    } catch {
      // ignore
    }
    this.callbacks.syncLog?.log('WS_CLOSE', {
      role: 'editor',
      actorId: join.peer.profile.id,
      actorName: join.peer.profile.displayName,
      detail: `Join denied: ${message}`,
    });
    this.emitState();
  }

  /** Remove a collaborator; with `block`, their profile key can't rejoin this session. */
  kickPeer(peerId: string, block = false): void {
    const peer = this.peers.get(peerId);
    if (!peer) throw new Error('That collaborator is no longer connected.');
    this.approvedKeys.delete(peer.profile.publicKey);
    if (block) this.blockedKeys.add(peer.profile.publicKey);
    this.sendEncrypted(peer, {
      type: 'kicked',
      message: block
        ? 'The owner removed you from this session.'
        : 'The owner removed you from this session. You can ask to join again.',
    });
    this.callbacks.syncLog?.log('WS_CLOSE', {
      role: 'master',
      actorName: this.masterProfile?.displayName,
      detail: `Removed ${peer.profile.displayName}${block ? ' and blocked their key' : ''}`,
    });
    try {
      peer.ws.close(4010, 'Removed by host');
    } catch {
      // ignore
    }
  }

  setPeerAccess(peerId: string, access: SyncAccess): void {
    const peer = this.peers.get(peerId);
    if (!peer) throw new Error('That collaborator is no longer connected.');
    peer.access = access === 'view' ? 'view' : 'edit';
    this.approvedKeys.set(peer.profile.publicKey, peer.access);
    if (peer.access === 'view') {
      // Their locks no longer make sense once they can't edit.
      for (const [notePath, locks] of this.locksByNote.entries()) {
        const remaining = locks.filter((l) => l.ownerProfileId !== peer.profile.id);
        if (remaining.length !== locks.length) {
          this.locksByNote.set(notePath, remaining);
          this.broadcast({ type: 'locks-update', notePath, locks: remaining });
        }
      }
    }
    this.sendEncrypted(peer, { type: 'access-update', access: peer.access });
    this.broadcast({ type: 'peers-update', peers: this.getState(this.masterProfile).peers });
    this.emitState();
  }

  setRequireApproval(on: boolean): void {
    this.requireApproval = on;
    this.emitState();
  }

  /**
   * Replace the invite link. People already in the session stay connected (their connection has
   * its own key); the old link stops working for new joins.
   */
  rotateInvite(inviteMinutes?: number): SyncSessionState {
    if (!this.isHosting()) throw new Error('Sync session is not active.');
    const secrets = generateSessionSecrets();
    this.sessionToken = secrets.sessionToken;
    this.secretKeyBase64 = secrets.secretKeyBase64;
    if (inviteMinutes !== undefined) {
      this.inviteExpiresAt = inviteMinutes > 0 ? Date.now() + inviteMinutes * 60_000 : null;
    }
    this.callbacks.syncLog?.log('TUNNEL_UP', {
      role: 'master',
      actorName: this.masterProfile?.displayName,
      detail: 'Invite link replaced',
    });
    this.emitState();
    return this.getState(this.masterProfile);
  }

  setInviteExpiry(inviteMinutes: number): SyncSessionState {
    this.inviteExpiresAt = inviteMinutes > 0 ? Date.now() + inviteMinutes * 60_000 : null;
    this.emitState();
    return this.getState(this.masterProfile);
  }

  // ---------------------------------------------------------------------------------------------
  // Session vault: path mapping
  // ---------------------------------------------------------------------------------------------

  private prefs(): SyncPreferences {
    return this.vaultService.getConfig()?.syncPrefs ?? DEFAULT_SYNC_PREFERENCES;
  }

  /** Session path -> real vault path, or null when it only exists in the session. */
  private toReal(sessionPath: string): string | null {
    let best: string | null = null;
    for (const s of this.sessionToReal.keys()) {
      if (isSameOrInside(sessionPath, s) && (best === null || s.length > best.length)) best = s;
    }
    if (best === null) return sessionPath;
    const real = this.sessionToReal.get(best);
    if (real === null || real === undefined) return null;
    return replacePathPrefix(sessionPath, best, real);
  }

  /** Real vault path -> the path collaborators see for it. */
  private toSession(realPath: string): string {
    let bestS: string | null = null;
    let bestR = '';
    for (const [s, r] of this.sessionToReal) {
      if (r !== null && isSameOrInside(realPath, r) && r.length > bestR.length) {
        bestS = s;
        bestR = r;
      }
    }
    return bestS === null ? realPath : replacePathPrefix(realPath, bestR, bestS);
  }

  private isHeldDeleted(sessionPath: string): boolean {
    for (const d of this.heldDeletes.values()) {
      if (isSameOrInside(sessionPath, d)) return true;
    }
    return false;
  }

  /** What a session path is, as collaborators see it (null = not in the session). */
  private async sessionEntryKind(sessionPath: string): Promise<'file' | 'folder' | null> {
    if (this.isHeldDeleted(sessionPath)) return null;
    const real = this.toReal(sessionPath);
    if (real === null) {
      const created = this.pendingStore.findCreate(sessionPath);
      if (!created) return null;
      return created.entryKind === 'folder' ? 'folder' : 'file';
    }
    // The old name of something a collaborator renamed is no longer part of the session.
    if (this.toSession(real) !== sessionPath) return null;
    try {
      const st = await fs.stat(this.vaultService.resolveSafePath(real));
      return st.isDirectory() ? 'folder' : 'file';
    } catch {
      return null;
    }
  }

  /** The gate every collaborator-supplied path passes. Throws for anything not shared. */
  private gate(input: unknown): string {
    const clean = shareableSyncPath(input, this.prefs().excludePatterns);
    if (!clean) throw new Error('That path is not shared in this session.');
    return clean;
  }

  private gateFolder(input: unknown): string {
    const clean = shareableSyncFolder(input, this.prefs().excludePatterns);
    if (clean === null) throw new Error('That folder is not shared in this session.');
    return clean;
  }

  /** Path to report to the host's own window, or null for session-only notes it doesn't show. */
  private rendererPath(sessionPath: string): string | null {
    return this.toReal(sessionPath);
  }

  private rebuildSessionFromStore(): void {
    this.sessionToReal.clear();
    this.heldDeletes.clear();
    for (const item of this.pendingStore.list()) {
      if (item.kind === 'create') {
        this.sessionToReal.set(item.path, null);
      } else if ((item.kind === 'rename' || item.kind === 'move') && item.newPath) {
        this.sessionToReal.set(item.newPath, item.path);
      } else if (item.kind === 'delete') {
        this.heldDeletes.set(item.id, this.toSession(item.path));
      }
    }
  }

  /** The vault as collaborators see it: the real vault plus every held change. */
  private async sessionManifest(
    prefs: SyncPreferences
  ): Promise<
    Array<{ path: string; kind: FileKind; sha256: string; size: number; modifiedAt: number }>
  > {
    const real = await this.vaultService.computeSyncManifest(prefs);
    const out: Array<{
      path: string;
      kind: FileKind;
      sha256: string;
      size: number;
      modifiedAt: number;
    }> = [];
    for (const entry of real) {
      const clean = shareableSyncPath(entry.path, prefs.excludePatterns);
      if (!clean) continue;
      const sessionPath = this.toSession(clean);
      if (this.isHeldDeleted(sessionPath)) continue;
      out.push({ ...entry, path: sessionPath });
    }
    const sha = (buf: Buffer) => crypto.createHash('sha256').update(buf).digest('hex');
    for (const item of this.pendingStore.list()) {
      if (item.kind === 'create') {
        if (item.entryKind === 'folder') {
          out.push({ path: item.path, kind: 'folder', sha256: '', size: 0, modifiedAt: item.at });
          continue;
        }
        const buf =
          item.entryKind === 'file'
            ? await this.pendingStore.readBlob(item.id).catch(() => Buffer.alloc(0))
            : Buffer.from(this.liveTextOf(item.path), 'utf-8');
        const kind: FileKind =
          item.entryKind === 'note'
            ? 'markdown'
            : item.entryKind === 'canvas'
              ? isMapPath(item.path) ? 'map' : 'canvas'
              : item.entryKind === 'kanban'
                ? 'kanban'
                : 'attachment';
        out.push({
          path: item.path,
          kind,
          sha256: sha(buf),
          size: buf.length,
          modifiedAt: item.at,
        });
      } else if (item.kind === 'write') {
        const buf = await this.pendingStore.readBlob(item.id).catch(() => null);
        if (!buf) continue;
        const existing = out.find((e) => e.path === item.path);
        if (existing) {
          existing.sha256 = sha(buf);
          existing.size = buf.length;
        }
      }
    }
    return out;
  }

  /** Current text of a session-only text file (live doc if loaded, else the stored copy). */
  private liveTextOf(sessionPath: string): string {
    const doc = this.yDocs.get(sessionPath);
    if (doc) return doc.getText('content').toString();
    return this.pendingStore.getText(sessionPath) ?? '';
  }

  /** Bytes a collaborator may download for a session path, or null when it can't be served. */
  private async readSessionFile(sessionPath: string): Promise<Buffer | null> {
    if ((await this.sessionEntryKind(sessionPath)) !== 'file') return null;
    const created = this.pendingStore.findCreate(sessionPath);
    if (created) {
      return created.entryKind === 'file'
        ? this.pendingStore.readBlob(created.id).catch(() => null)
        : Buffer.from(this.liveTextOf(sessionPath), 'utf-8');
    }
    const write = this.pendingStore.findWrite(sessionPath);
    if (write) return this.pendingStore.readBlob(write.id).catch(() => null);
    const real = this.toReal(sessionPath);
    if (!real) return null;
    const prefs = this.prefs();
    if (!isEditableTextPath(real)) {
      if (!prefs.syncAttachments) return null;
      const st = await fs.stat(this.vaultService.resolveSafePath(real)).catch(() => null);
      if (!st || st.size > (prefs.maxAttachmentSizeMb || 25) * 1024 * 1024) return null;
    }
    return this.vaultService.readBinaryFile(real).catch(() => null);
  }

  private async ensureYDoc(sessionPath: string): Promise<Y.Doc> {
    const norm = normalizeVaultPath(sessionPath);
    const existing = this.yDocs.get(norm);
    if (existing) return existing;

    const doc = new Y.Doc();
    let content = '';
    const real = this.toReal(norm);
    if (real === null) {
      content = this.pendingStore.getText(norm) ?? '';
    } else {
      try {
        content = await this.vaultService.readFile(real);
      } catch {
        content = '';
      }
    }
    doc.transact(() => {
      doc.getText('content').insert(0, content);
    }, 'init');

    this.yDocs.set(norm, doc);
    this.lastDiskContents.set(norm, content);
    this.historyBaselineContents.set(norm, content);
    return doc;
  }

  /** Flush any queued disk/history writes for docs inside `prefix` right now. */
  private async flushTimersInside(prefix: string): Promise<void> {
    for (const [p, timer] of Array.from(this.diskFlushTimers.entries())) {
      if (!isSameOrInside(p, prefix)) continue;
      clearTimeout(timer);
      this.diskFlushTimers.delete(p);
      await this.flushDocToDisk(p);
    }
    for (const p of Array.from(this.historyTimers.keys())) {
      if (isSameOrInside(p, prefix)) await this.flushRevisionForNote(p);
    }
  }

  /** Move everything the session keeps for `from` (a file or a folder) to `to`. */
  private async migratePrefix(from: string, to: string): Promise<void> {
    if (from === to) return;
    await this.flushTimersInside(from);
    const moveKeys = <V>(map: Map<string, V>, fix?: (v: V, next: string) => V) => {
      for (const [k, v] of Array.from(map.entries())) {
        if (!isSameOrInside(k, from)) continue;
        const next = replacePathPrefix(k, from, to);
        map.delete(k);
        map.set(next, fix ? fix(v, next) : v);
      }
    };
    moveKeys(this.yDocs);
    moveKeys(this.noteRevs);
    moveKeys(this.lastDiskContents);
    moveKeys(this.historyBaselineContents);
    moveKeys(this.lastAuthorByNote);
    moveKeys(this.locksByNote, (locks, next) => locks.map((l) => ({ ...l, notePath: next })));
    moveKeys(this.sessionToReal);
  }

  /** Forget everything the session keeps for `prefix` (a file or a folder). */
  private dropPrefix(prefix: string): void {
    for (const map of [
      this.yDocs,
      this.noteRevs,
      this.lastDiskContents,
      this.historyBaselineContents,
      this.lastAuthorByNote,
      this.locksByNote,
      this.sessionToReal,
    ] as Array<Map<string, unknown>>) {
      for (const k of Array.from(map.keys())) {
        if (isSameOrInside(k, prefix)) map.delete(k);
      }
    }
    for (const [k, timer] of Array.from(this.diskFlushTimers.entries())) {
      if (isSameOrInside(k, prefix)) {
        clearTimeout(timer);
        this.diskFlushTimers.delete(k);
      }
    }
    for (const [k, timer] of Array.from(this.historyTimers.entries())) {
      if (isSameOrInside(k, prefix)) {
        clearTimeout(timer);
        this.historyTimers.delete(k);
      }
    }
  }

  /**
   * Replace a live doc's text as `actor`, then send the change to everyone (the author included,
   * so their copy converges) and to the host's window.
   */
  private async replaceDocText(
    sessionPath: string,
    text: string,
    actor: Pick<UserProfile, 'id' | 'displayName' | 'avatarColor'>
  ): Promise<void> {
    const doc = await this.ensureYDoc(sessionPath);
    const ytext = doc.getText('content');
    const diff = textDiff(ytext.toString(), text);
    if (!diff) return;
    const sv = Y.encodeStateVector(doc);
    doc.transact(() => {
      if (diff.remove > 0) ytext.delete(diff.at, diff.remove);
      if (diff.insert) ytext.insert(diff.at, diff.insert);
    }, actor.id);
    const delta = Buffer.from(Y.encodeStateAsUpdate(doc, sv)).toString('base64');
    const rev = (this.noteRevs.get(sessionPath) ?? 0) + 1;
    this.noteRevs.set(sessionPath, rev);
    this.scheduleDiskFlushAndHistory(sessionPath, actor);
    const rp = this.rendererPath(sessionPath);
    if (rp) {
      this.callbacks.onDocUpdateForRenderer({ notePath: rp, updateBase64: delta });
      this.callbacks.onNoteTextUpdated?.({
        notePath: rp,
        text,
        rev,
        authorName: actor.displayName,
      });
    }
    this.broadcast({
      type: 'y-update',
      notePath: sessionPath,
      updateBase64: delta,
      rev,
      authorProfileId: actor.id,
      authorName: actor.displayName,
      authorColor: actor.avatarColor,
    });
  }

  /** After the real vault changed under us (e.g. links rewritten by a rename), update live docs. */
  private async reconcileDocsWithDisk(): Promise<void> {
    const who = this.masterProfile ?? {
      id: 'master',
      displayName: 'Master',
      avatarColor: '#5E9EA0',
    };
    for (const [sessionPath, doc] of Array.from(this.yDocs.entries())) {
      const real = this.toReal(sessionPath);
      if (!real) continue;
      let disk: string;
      try {
        disk = await this.vaultService.readFile(real);
      } catch {
        continue;
      }
      if (disk === this.lastDiskContents.get(sessionPath)) continue;
      this.lastDiskContents.set(sessionPath, disk);
      if (disk === doc.getText('content').toString()) continue;
      await this.replaceDocText(sessionPath, disk, who);
    }
  }

  private notePending(peer: ConnectedPeer, what: string): void {
    const now = Date.now();
    if (now - this.lastPendingToastAt > 5000) {
      this.lastPendingToastAt = now;
      this.callbacks.onToast?.(
        `${peer.profile.displayName} ${what} — waiting for your approval in the live session window`
      );
    }
    this.emitState();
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

  private async flushDocToDisk(sessionPath: string): Promise<void> {
    const doc = this.yDocs.get(sessionPath);
    if (!doc) return;
    const nextText = doc.getText('content').toString();
    if (this.lastDiskContents.get(sessionPath) === nextText) return;
    this.lastDiskContents.set(sessionPath, nextText);
    const real = this.toReal(sessionPath);
    if (real === null) {
      // Collaborator-created note: keep it in the held store, never in the real vault.
      this.pendingStore.setText(sessionPath, nextText);
      return;
    }
    try {
      await this.vaultService.writeFile(real, nextText);
      this.vaultService.emitSnapshotRefresh([{ eventType: 'change', path: real, external: false }]);
    } catch {
      // Ignore if file deleted concurrently
    }
  }

  private async flushRevisionForNote(sessionPath: string): Promise<void> {
    const timer = this.historyTimers.get(sessionPath);
    if (timer) {
      clearTimeout(timer);
      this.historyTimers.delete(sessionPath);
    }
    const vaultRoot = this.vaultService.getVaultPath();
    const doc = this.yDocs.get(sessionPath);
    if (!vaultRoot || !doc) return;
    const real = this.toReal(sessionPath);
    if (!real) return; // History starts once a held note is approved.
    const prev = this.historyBaselineContents.get(sessionPath) ?? '';
    const next = doc.getText('content').toString();
    if (prev === next) return;
    const author = this.lastAuthorByNote.get(sessionPath) ??
      this.masterProfile ?? { id: 'system', displayName: 'Master', avatarColor: '#5E9EA0' };
    await recordNoteRevision({
      vaultRoot,
      notePath: real,
      author,
      previousContent: prev,
      nextContent: next,
    });
    this.historyBaselineContents.set(sessionPath, next);
  }

  private rpcError(
    peer: ConnectedPeer,
    requestId: string | undefined,
    err: unknown,
    fallback: string
  ): void {
    if (!requestId) {
      this.sendEncrypted(peer, {
        type: 'error',
        message: err instanceof Error ? err.message : fallback,
      });
      return;
    }
    this.sendEncrypted(peer, {
      type: 'rpc-result',
      requestId,
      ok: false,
      error: err instanceof Error ? err.message : fallback,
    });
  }

  /** A note collaborators may open/edit live: shared, in the session, and a text document. */
  private async gateLiveNote(input: unknown): Promise<string> {
    const p = this.gate(input);
    if (!isLiveTextPath(p) || (await this.sessionEntryKind(p)) !== 'file') {
      throw new Error('That note is not part of this session.');
    }
    return p;
  }

  private async handlePeerMessage(peer: ConnectedPeer, msg: SyncWireMessage): Promise<void> {
    const syncPrefs = this.prefs();

    if (peer.access === 'view' && WRITE_MESSAGES.has(msg.type)) {
      const requestId = (msg as { requestId?: string }).requestId;
      if (msg.type === 'y-update') {
        // Undo their local change by resending the host's version of the note.
        const clean = shareableSyncPath(msg.notePath, syncPrefs.excludePatterns);
        if (clean && (await this.sessionEntryKind(clean)) === 'file') {
          const doc = await this.ensureYDoc(clean);
          this.sendEncrypted(peer, {
            type: 'y-state',
            notePath: clean,
            updateBase64: Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64'),
            text: doc.getText('content').toString(),
            rev: this.noteRevs.get(clean) ?? 0,
            locks: this.resolveLocksForNote(clean, doc),
          });
        }
      }
      this.rpcError(
        peer,
        requestId,
        new Error('You can view this session but not edit it.'),
        'View only'
      );
      return;
    }

    if (msg.type === 'manifest-req') {
      const manifest = await this.sessionManifest(syncPrefs);
      this.sendEncrypted(peer, {
        type: 'rpc-result',
        requestId: msg.requestId,
        ok: true,
        data: manifest,
      });
      return;
    }

    if (msg.type === 'asset-req') {
      const paths = Array.isArray(msg.paths) ? msg.paths.slice(0, 20000) : [];
      for (const reqPath of paths) {
        const clean = shareableSyncPath(reqPath, syncPrefs.excludePatterns);
        if (!clean) continue;
        const buf = await this.readSessionFile(clean);
        if (!buf) continue;
        const kind = clean.endsWith('.md')
          ? 'markdown'
          : clean.endsWith('.canvas')
            ? 'canvas'
            : isMapPath(clean)
            ? 'map'
            : 'attachment';
        this.sendEncrypted(peer, {
          type: 'asset-data',
          requestId: msg.requestId,
          path: clean,
          kind,
          contentBase64: buf.toString('base64'),
        });
      }
      this.sendEncrypted(peer, { type: 'asset-done', requestId: msg.requestId });
      return;
    }

    if (msg.type === 'y-join-note') {
      let norm: string;
      try {
        norm = await this.gateLiveNote(msg.notePath);
      } catch (err) {
        this.rpcError(peer, msg.requestId, err, 'Cannot open note');
        return;
      }
      if (!msg.background) peer.activeNotePath = norm;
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
      this.sendEncrypted(peer, {
        type: 'y-state',
        requestId: msg.requestId,
        notePath: norm,
        updateBase64: stateUpdate,
        text,
        rev,
        locks,
      });
      if (!msg.background) this.emitState();
      return;
    }

    if (msg.type === 'y-sync') {
      let norm: string;
      try {
        norm = await this.gateLiveNote(msg.notePath);
      } catch {
        return;
      }
      const doc = await this.ensureYDoc(norm);
      const missing = Y.encodeStateAsUpdate(
        doc,
        Buffer.from(String(msg.stateVectorBase64 ?? ''), 'base64')
      );
      // An empty Yjs update is two zero bytes: nothing to send.
      if (missing.length > 2) {
        this.sendEncrypted(peer, {
          type: 'y-update',
          notePath: norm,
          updateBase64: Buffer.from(missing).toString('base64'),
          rev: this.noteRevs.get(norm) ?? 0,
        });
      }
      return;
    }

    if (msg.type === 'y-update') {
      let norm: string;
      try {
        norm = await this.gateLiveNote(msg.notePath);
      } catch (err) {
        this.rpcError(peer, undefined, err, 'Edit rejected');
        return;
      }
      const doc = await this.ensureYDoc(norm);
      const updateBytes = Buffer.from(msg.updateBase64, 'base64');
      const check = this.validateIncomingUpdateAgainstLocks(
        norm,
        doc,
        updateBytes,
        peer.profile.id
      );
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
        this.sendEncrypted(peer, {
          type: 'error',
          message: `Cannot edit text locked by ${check.blockingLock.ownerName}`,
        });
        this.sendEncrypted(peer, {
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

      // Send only the delta: collaborators already hold the rest of the note.
      const rp = this.rendererPath(norm);
      if (rp) {
        this.callbacks.onDocUpdateForRenderer({ notePath: rp, updateBase64: msg.updateBase64 });
        this.callbacks.onNoteTextUpdated?.({
          notePath: rp,
          text: afterText,
          rev,
          authorName: peer.profile.displayName,
        });
      }
      this.broadcast(
        {
          type: 'y-update',
          notePath: norm,
          updateBase64: msg.updateBase64,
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
      const clean = shareableSyncPath(msg.notePath, syncPrefs.excludePatterns);
      if (
        !clean ||
        typeof msg.awarenessBase64 !== 'string' ||
        msg.awarenessBase64.length > SYNC_MAX_AWARENESS_BYTES
      ) {
        return;
      }
      const rp = this.rendererPath(clean);
      if (rp)
        this.callbacks.onAwarenessForRenderer({
          notePath: rp,
          awarenessBase64: msg.awarenessBase64,
        });
      this.broadcast(
        { type: 'y-awareness', notePath: clean, awarenessBase64: msg.awarenessBase64 },
        peer.id
      );
      return;
    }

    if (msg.type === 'lock-req') {
      try {
        const notePath = await this.gateLiveNote(msg.notePath);
        const lock = await this.lockSelection(notePath, msg.from, msg.to, peer.profile);
        this.sendEncrypted(peer, {
          type: 'rpc-result',
          requestId: msg.requestId,
          ok: true,
          data: lock,
        });
      } catch (err) {
        this.rpcError(peer, msg.requestId, err, 'Failed to lock selection');
      }
      return;
    }

    if (msg.type === 'lock-release') {
      try {
        const notePath = this.gate(msg.notePath);
        await this.unlockSelection(notePath, msg.lockId, peer.profile);
        this.sendEncrypted(peer, {
          type: 'rpc-result',
          requestId: msg.requestId,
          ok: true,
          data: null,
        });
      } catch (err) {
        this.rpcError(peer, msg.requestId, err, 'Failed to unlock selection');
      }
      return;
    }

    if (
      msg.type === 'history-list' ||
      msg.type === 'history-diff' ||
      msg.type === 'history-restore'
    ) {
      try {
        const sessionPath = await this.gateLiveNote(msg.notePath);
        const real = this.toReal(sessionPath);
        if (msg.type === 'history-list') {
          const list = real ? await this.historyForReal(real, sessionPath) : [];
          this.sendEncrypted(peer, {
            type: 'rpc-result',
            requestId: msg.requestId,
            ok: true,
            data: list,
          });
        } else if (!real) {
          throw new Error('This note has no history until the owner approves it.');
        } else if (msg.type === 'history-diff') {
          const detail = await this.revisionDiffForReal(real, sessionPath, msg.revisionId);
          this.sendEncrypted(peer, {
            type: 'rpc-result',
            requestId: msg.requestId,
            ok: true,
            data: detail,
          });
        } else {
          const restoredContent = await this.restoreForSession(
            sessionPath,
            real,
            msg.revisionId,
            peer.profile
          );
          this.sendEncrypted(peer, {
            type: 'rpc-result',
            requestId: msg.requestId,
            ok: true,
            data: { restoredContent },
          });
        }
      } catch (err) {
        this.rpcError(peer, msg.requestId, err, 'History request failed');
      }
      return;
    }

    if (msg.type === 'chronology-request') {
      // Vault settings never travel as files; a calendar change waits for the Master.
      const calendar = normalizeCalendar(msg.calendar);
      for (const old of this.pendingStore.list().filter((i) => i.kind === 'calendar')) {
        await this.pendingStore.remove(old.id);
      }
      this.pendingStore.add({
        id: this.pendingStore.newId(),
        kind: 'calendar',
        path: '',
        calendar,
        conflicts: Math.max(0, Math.min(1_000_000, Number(msg.conflicts) || 0)),
        authorName: peer.profile.displayName,
        authorId: peer.profile.id,
        at: Date.now(),
      });
      this.sendEncrypted(peer, {
        type: 'rpc-result',
        requestId: msg.requestId,
        ok: true,
        data: null,
      });
      this.notePending(peer, `proposed a ${calendar.monthsPerYear}-month calendar`);
      return;
    }

    if (msg.type === 'file-op') {
      try {
        await this.applyPeerFileOp(peer, msg);
        if (msg.requestId) {
          this.sendEncrypted(peer, {
            type: 'rpc-result',
            requestId: msg.requestId,
            ok: true,
            data: null,
          });
        }
      } catch (err) {
        if (msg.requestId) this.rpcError(peer, msg.requestId, err, 'File operation failed');
      }
    }
  }

  private checkCaseCollision(sessionPath: string): void {
    const lowerTarget = sessionPath.toLowerCase();
    const entries = this.vaultService
      .getSnapshot()
      .entries.map((e) => this.toSession(normalizeVaultPath(e.path)));
    const created = this.pendingStore
      .list()
      .filter((i) => i.kind === 'create')
      .map((i) => i.path);
    const conflict = [...entries, ...created].find(
      (p) => p.toLowerCase() === lowerTarget && p !== sessionPath
    );
    if (conflict) {
      throw new Error(
        `Path "${sessionPath}" conflicts case-insensitively with existing "${conflict}" for cross-platform SSS compatibility.`
      );
    }
  }

  private maxFileBytes(): number {
    return (this.prefs().maxAttachmentSizeMb || 25) * 1024 * 1024;
  }

  /**
   * Collaborator file operations land in the session vault only. Text edits to files that already
   * exist go live; everything else is held for the Vault Master (see SyncPendingStore).
   */
  private async applyPeerFileOp(peer: ConnectedPeer, msg: FileOpMessage): Promise<void> {
    const p = this.gate(msg.path);
    // Case clashes first: on case-insensitive disks (Windows, macOS) they'd otherwise look like
    // "already exists", which hides the real problem from the collaborator.
    if (
      msg.op === 'createNote' ||
      msg.op === 'createCanvas' ||
      msg.op === 'createKanban' ||
      msg.op === 'createFolder' ||
      msg.op === 'writeFile'
    ) {
      this.checkCaseCollision(p);
    }
    const kind = await this.sessionEntryKind(p);
    const author = {
      authorName: peer.profile.displayName,
      authorId: peer.profile.id,
      at: Date.now(),
    };
    const forward = (extra: Partial<FileOpMessage>) =>
      this.broadcast(
        { ...msg, requestId: undefined, ...extra, path: p, authorName: peer.profile.displayName },
        peer.id
      );
    const decode = () =>
      typeof msg.contentBase64 === 'string' ? Buffer.from(msg.contentBase64, 'base64') : null;
    const refuseHeldDelete = (target: string) => {
      if (this.isHeldDeleted(target)) {
        throw new Error(`"${target}" is waiting for the owner to approve its deletion.`);
      }
    };

    if (msg.op === 'createNote' || msg.op === 'createCanvas' || msg.op === 'createKanban') {
      if (kind) throw new Error(`"${p}" already exists.`);
      refuseHeldDelete(p);
      this.checkCaseCollision(p);
      const buf = decode();
      const text = buf ? buf.toString('utf-8') : msg.op === 'createNote' ? '' : '{}';
      if (Buffer.byteLength(text) > SYNC_MAX_MESSAGE_BYTES)
        throw new Error('That file is too large.');
      this.sessionToReal.set(p, null);
      this.pendingStore.setText(p, text);
      this.pendingStore.add({
        id: this.pendingStore.newId(),
        kind: 'create',
        entryKind:
          msg.op === 'createNote' ? 'note' : msg.op === 'createCanvas' ? 'canvas' : 'kanban',
        path: p,
        bytes: Buffer.byteLength(text),
        ...author,
      });
      this.yDocs.delete(p);
      forward({ contentBase64: Buffer.from(text, 'utf-8').toString('base64') });
      this.notePending(peer, `created "${basenameOf(p)}"`);
      return;
    }

    if (msg.op === 'createFolder') {
      if (kind === 'folder') return;
      if (kind) throw new Error(`"${p}" already exists.`);
      refuseHeldDelete(p);
      this.checkCaseCollision(p);
      this.sessionToReal.set(p, null);
      this.pendingStore.add({
        id: this.pendingStore.newId(),
        kind: 'create',
        entryKind: 'folder',
        path: p,
        ...author,
      });
      forward({});
      this.notePending(peer, `created folder "${basenameOf(p)}"`);
      return;
    }

    if (msg.op === 'writeFile') {
      const data = decode();
      if (!data) throw new Error('Nothing to write.');
      if (kind === 'folder') throw new Error(`"${p}" is a folder.`);
      const created = this.pendingStore.findCreate(p);
      const real = this.toReal(p);

      // 0. Cells of a sheet that already exists: live like text, with the Vault Master's version backed up first.
      // Files that can carry macros, and files another app holds, go the careful way below.
      if (kind === 'file' && real !== null && !created && !this.pendingStore.findWrite(p) && /\.(xlsx|csv|tsv)$/i.test(real) && data.length <= this.maxFileBytes()) {
        checkSheetBytes(real, new Uint8Array(data));
        if (await this.sheets.replaceWithBackup(real, data)) {
          this.vaultService.emitSnapshotRefresh([{ eventType: 'change', path: real, external: false }]);
          forward({});
          return;
        }
      }

      // 1. Text edit to a file that already exists (or a held note): live.
      if (kind === 'file' && isEditableTextPath(p) && (!created || created.entryKind !== 'file')) {
        if (data.length > SYNC_MAX_MESSAGE_BYTES) throw new Error('That file is too large.');
        const text = data.toString('utf-8');
        if (isLiveTextPath(p)) {
          await this.replaceDocText(p, text, peer.profile);
        } else if (real === null) {
          this.pendingStore.setText(p, text);
          forward({});
        } else {
          await this.vaultService.writeFile(real, text);
          this.vaultService.emitSnapshotRefresh([
            { eventType: 'change', path: real, external: false },
          ]);
          forward({});
        }
        return;
      }

      // 2. Everything else (images and other files): held.
      if (data.length > this.maxFileBytes()) {
        throw new Error(
          `That file is larger than the ${this.prefs().maxAttachmentSizeMb || 25} MB sync limit.`
        );
      }
      if (created && created.entryKind === 'file') {
        await this.pendingStore.writeBlob(created.id, data);
        this.pendingStore.update(created.id, { bytes: data.length });
      } else if (!kind) {
        refuseHeldDelete(p);
        this.checkCaseCollision(p);
        const id = this.pendingStore.newId();
        await this.pendingStore.writeBlob(id, data);
        this.sessionToReal.set(p, null);
        this.pendingStore.add({
          id,
          kind: 'create',
          entryKind: 'file',
          path: p,
          bytes: data.length,
          ...author,
        });
      } else {
        const existing = this.pendingStore.findWrite(p);
        const id = existing?.id ?? this.pendingStore.newId();
        await this.pendingStore.writeBlob(id, data);
        if (existing) this.pendingStore.update(id, { bytes: data.length, ...author });
        else this.pendingStore.add({ id, kind: 'write', path: p, bytes: data.length, ...author });
      }
      forward({});
      this.notePending(peer, `added "${basenameOf(p)}"`);
      return;
    }

    if (msg.op === 'renameEntry' || msg.op === 'moveEntry') {
      if (!kind) throw new Error(`"${p}" does not exist.`);
      const dest =
        msg.op === 'renameEntry'
          ? this.gate(msg.newPath)
          : joinPath(this.gateFolder(msg.targetFolder ?? ''), basenameOf(p));
      if (dest === p) return;
      if (isSameOrInside(dest, p)) throw new Error('Cannot move a folder into itself.');
      this.checkCaseCollision(dest);
      if (await this.sessionEntryKind(dest)) throw new Error(`"${dest}" already exists.`);
      refuseHeldDelete(dest);
      const real = this.toReal(p);

      await this.migratePrefix(p, dest);
      this.pendingStore.movePrefix(p, dest);
      if (real !== null) {
        const opKind = msg.op === 'renameEntry' ? 'rename' : 'move';
        const existing = this.pendingStore
          .list()
          .find((i) => (i.kind === 'rename' || i.kind === 'move') && i.newPath === dest);
        if (existing) {
          if (existing.path === dest) {
            // Renamed back to where it started: nothing left to approve.
            await this.pendingStore.remove(existing.id);
            this.sessionToReal.delete(dest);
          } else {
            this.pendingStore.update(existing.id, { kind: opKind, ...author });
          }
        } else {
          this.sessionToReal.set(dest, real);
          this.pendingStore.add({
            id: this.pendingStore.newId(),
            kind: opKind,
            path: real,
            newPath: dest,
            updateLinks: msg.updateLinks ?? true,
            ...author,
          });
        }
      }
      forward(
        msg.op === 'renameEntry'
          ? { newPath: dest }
          : { targetFolder: dest.includes('/') ? dest.slice(0, dest.lastIndexOf('/')) : '' }
      );
      if (real !== null)
        this.notePending(
          peer,
          `${msg.op === 'renameEntry' ? 'renamed' : 'moved'} "${basenameOf(real)}"`
        );
      else this.emitState();
      return;
    }

    if (msg.op === 'deleteEntry') {
      if (!kind) return;
      for (const [notePath, locks] of this.locksByNote.entries()) {
        if (
          isSameOrInside(notePath, p) &&
          locks.some((l) => l.ownerProfileId !== peer.profile.id)
        ) {
          throw new Error(
            'Cannot delete a note containing active locks owned by another collaborator.'
          );
        }
      }
      const real = this.toReal(p);
      const realRootOfDeleted = real;
      for (const item of this.pendingStore.list()) {
        if ((item.kind === 'create' || item.kind === 'write') && isSameOrInside(item.path, p)) {
          await this.pendingStore.remove(item.id);
        } else if (
          (item.kind === 'rename' || item.kind === 'move') &&
          item.newPath &&
          isSameOrInside(item.newPath, p)
        ) {
          await this.pendingStore.remove(item.id);
          // Something moved in from elsewhere goes with the folder: delete its real original too.
          if (!realRootOfDeleted || !isSameOrInside(item.path, realRootOfDeleted)) {
            const id = this.pendingStore.newId();
            this.pendingStore.add({ id, kind: 'delete', path: item.path, ...author });
            this.heldDeletes.set(id, item.newPath);
          }
        }
      }
      this.dropPrefix(p);
      if (real !== null) {
        const id = this.pendingStore.newId();
        this.pendingStore.add({ id, kind: 'delete', path: real, ...author });
        this.heldDeletes.set(id, p);
      }
      forward({});
      if (real !== null) this.notePending(peer, `deleted "${basenameOf(p)}"`);
      else this.emitState();
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Host (Vault Master) API. The host's window works with real vault paths.
  // ---------------------------------------------------------------------------------------------

  async getMasterNoteYState(
    notePath: string
  ): Promise<{ stateUpdateBase64: string; text: string; rev: number; locks: TextSelectionLock[] }> {
    const real = normalizeVaultPath(notePath);
    const norm = this.toSession(real);
    const doc = await this.ensureYDoc(norm);
    const text = doc.getText('content').toString();
    const rev = this.noteRevs.get(norm) ?? 0;
    this.callbacks.syncLog?.log('NOTE_JOIN', {
      role: 'master',
      actorId: this.masterProfile?.id,
      actorName: this.masterProfile?.displayName,
      notePath: real,
      rev,
      afterLen: text.length,
    });
    return {
      stateUpdateBase64: Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64'),
      text,
      rev,
      locks: this.resolveLocksForNote(norm, doc).map((l) => ({ ...l, notePath: real })),
    };
  }

  async applyMasterYUpdate(notePath: string, updateBase64: string): Promise<void> {
    if (!this.isHosting() || !this.masterProfile) return;
    const real = normalizeVaultPath(notePath);
    const norm = this.toSession(real);
    const shared = shareableSyncPath(real, this.prefs().excludePatterns) !== null;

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
      notePath: real,
      rev,
      beforeLen,
      afterLen,
      bytes: updateBytes.length,
      summary: `${afterLen >= beforeLen ? '+' : ''}${afterLen - beforeLen} chars -> broadcast to ${this.peers.size} peer(s)`,
    });
    this.callbacks.onNoteTextUpdated?.({
      notePath: real,
      text: afterText,
      rev,
      authorName: this.masterProfile.displayName,
    });

    // Excluded or hidden notes stay private to the host, and so do notes a collaborator deleted.
    if (!shared || this.isHeldDeleted(norm)) return;
    this.broadcast({
      type: 'y-update',
      notePath: norm,
      updateBase64,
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
    const real = normalizeVaultPath(notePath);
    if (!shareableSyncPath(real, this.prefs().excludePatterns)) return;
    this.broadcast({ type: 'y-awareness', notePath: this.toSession(real), awarenessBase64 });
  }

  /** The host changed its real vault: mirror it into the session for collaborators. */
  async notifyMasterFileOp(
    op: FileOpMessage['op'],
    relPath: string,
    extra?: { newPath?: string; targetFolder?: string; updateLinks?: boolean }
  ): Promise<void> {
    if (!this.isHosting()) return;
    const real = normalizeVaultPath(relPath);
    const prefs = this.prefs();
    const sharedFrom = shareableSyncPath(real, prefs.excludePatterns);
    const realTo = extra?.newPath ? normalizeVaultPath(extra.newPath) : null;
    const sharedTo = realTo ? shareableSyncPath(realTo, prefs.excludePatterns) : null;
    const norm = this.toSession(real);

    if (op === 'renameEntry' && realTo) {
      const sessionTo = this.toSession(realTo);
      if (sharedFrom && sharedTo) {
        await this.migratePrefix(norm, sessionTo);
        // Link rewrites from the rename changed other notes on disk.
        await this.reconcileDocsWithDisk();
        this.broadcast({
          type: 'file-op',
          op,
          path: norm,
          newPath: sessionTo,
          updateLinks: extra?.updateLinks,
          authorName: this.masterProfile?.displayName,
        });
      } else if (sharedFrom && !sharedTo) {
        this.dropPrefix(norm);
        this.broadcast({
          type: 'file-op',
          op: 'deleteEntry',
          path: norm,
          authorName: this.masterProfile?.displayName,
        });
      }
      // Moved into the shared area from a private one: collaborators get it on next manifest.
      return;
    }
    if (op === 'moveEntry' && extra?.targetFolder !== undefined) {
      const folder = normalizeVaultPath(extra.targetFolder).replace(/\/$/, '');
      const realDest = joinPath(folder, basenameOf(real));
      await this.notifyMasterFileOp('renameEntry', real, {
        newPath: realDest,
        updateLinks: extra.updateLinks,
      });
      return;
    }
    if (!sharedFrom) return;

    if (op === 'deleteEntry') {
      this.dropPrefix(norm);
      this.broadcast({
        type: 'file-op',
        op,
        path: norm,
        authorName: this.masterProfile?.displayName,
      });
      return;
    }

    let contentBase64: string | undefined;
    if (
      op === 'createNote' ||
      op === 'createCanvas' ||
      op === 'createKanban' ||
      op === 'writeFile'
    ) {
      try {
        const buf = await this.vaultService.readBinaryFile(real);
        contentBase64 = buf.toString('base64');
      } catch {
        // file vanished
      }
      if (op === 'writeFile' && isLiveTextPath(real) && contentBase64 && this.masterProfile) {
        const doc = this.yDocs.get(norm);
        if (doc) {
          // Live notes travel as a Yjs delta, not as a whole file.
          const text = Buffer.from(contentBase64, 'base64').toString('utf-8');
          this.lastDiskContents.set(norm, text);
          await this.replaceDocText(norm, text, this.masterProfile);
          return;
        }
      }
    }

    this.broadcast({
      type: 'file-op',
      op,
      path: norm,
      targetFolder: extra?.targetFolder,
      updateLinks: extra?.updateLinks,
      contentBase64,
      authorName: this.masterProfile?.displayName,
    });
  }

  /** Host-facing lock (real path) or a collaborator's (session path, `actor` set). */
  async lockSelection(
    notePath: string,
    from: number,
    to: number,
    actor?: UserProfile
  ): Promise<TextSelectionLock> {
    const sessionPath = actor
      ? normalizeVaultPath(notePath)
      : this.toSession(normalizeVaultPath(notePath));
    const lock = await this.lockSelectionInSession(sessionPath, from, to, actor);
    return actor ? lock : { ...lock, notePath: normalizeVaultPath(notePath) };
  }

  private async lockSelectionInSession(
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

    const startRel = Y.encodeRelativePosition(
      Y.createRelativePositionFromTypeIndex(ytext, clampedFrom)
    );
    const endRel = Y.encodeRelativePosition(
      Y.createRelativePositionFromTypeIndex(ytext, clampedTo)
    );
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
    const norm = actor
      ? normalizeVaultPath(notePath)
      : this.toSession(normalizeVaultPath(notePath));
    const existing = this.locksByNote.get(norm) ?? [];
    const target = existing.find((l) => l.lockId === lockId);
    if (!target) return;

    const isMaster = requester.id === this.masterProfile?.id;
    if (!isMaster && target.ownerProfileId !== requester.id) {
      throw new Error(`Only ${target.ownerName} or the owner can unlock this selection.`);
    }

    const nextLocks = existing.filter((l) => l.lockId !== lockId);
    this.locksByNote.set(norm, nextLocks);
    this.broadcast({ type: 'locks-update', notePath: norm, locks: nextLocks });
    this.emitState();
  }

  private async historyForReal(real: string, sessionPath: string): Promise<NoteRevisionMeta[]> {
    const root = this.vaultService.getVaultPath();
    if (!root) return [];
    await this.flushRevisionForNote(sessionPath);
    return listNoteRevisions(root, real);
  }

  private async revisionDiffForReal(
    real: string,
    sessionPath: string,
    revisionId: string
  ): Promise<NoteRevisionDetail> {
    const root = this.vaultService.getVaultPath();
    if (!root) throw new Error('No vault open');
    const doc = this.yDocs.get(sessionPath);
    const current = doc
      ? doc.getText('content').toString()
      : await this.vaultService.readFile(real).catch(() => '');
    return getNoteRevisionDetail(root, real, revisionId, current);
  }

  async getNoteHistory(notePath: string): Promise<NoteRevisionMeta[]> {
    const real = normalizeVaultPath(notePath);
    return this.historyForReal(real, this.toSession(real));
  }

  async getRevisionDiff(notePath: string, revisionId: string): Promise<NoteRevisionDetail> {
    const real = normalizeVaultPath(notePath);
    return this.revisionDiffForReal(real, this.toSession(real), revisionId);
  }

  async restoreRevision(
    notePath: string,
    revisionId: string,
    actor?: UserProfile
  ): Promise<string> {
    const real = normalizeVaultPath(notePath);
    return this.restoreForSession(this.toSession(real), real, revisionId, actor);
  }

  private async restoreForSession(
    sessionPath: string,
    real: string,
    revisionId: string,
    actor?: UserProfile
  ): Promise<string> {
    const root = this.vaultService.getVaultPath();
    if (!root) throw new Error('No vault open');
    const targetContent = await getRevisionContent(root, real, revisionId);
    const doc = await this.ensureYDoc(sessionPath);
    const beforeContent = doc.getText('content').toString();
    const who = actor ??
      this.masterProfile ?? { id: 'master', displayName: 'Master', avatarColor: '#5E9EA0' };

    await this.replaceDocText(sessionPath, targetContent, who);
    const pending = this.diskFlushTimers.get(sessionPath);
    if (pending) {
      clearTimeout(pending);
      this.diskFlushTimers.delete(sessionPath);
    }
    await this.vaultService.writeFile(real, targetContent);
    this.lastDiskContents.set(sessionPath, targetContent);

    await recordNoteRevision({
      vaultRoot: root,
      notePath: real,
      author: who,
      previousContent: beforeContent,
      nextContent: targetContent,
      isRestore: true,
    });
    this.historyBaselineContents.set(sessionPath, targetContent);
    this.vaultService.emitSnapshotRefresh([{ eventType: 'change', path: real, external: false }]);
    return targetContent;
  }

  broadcastPreferencesUpdate(
    syncPrefs: SyncPreferences,
    graph?: GraphSettings,
    theme?: ThemeSettings
  ): void {
    if (!this.isHosting()) return;
    this.broadcast({
      type: 'prefs-update',
      syncPrefs,
      sharedGraph: syncPrefs.syncPreferences ? graph : undefined,
      sharedTheme: syncPrefs.syncPreferences ? theme : undefined,
    });
    this.emitState();
  }

  // ---------------------------------------------------------------------------------------------
  // Review of held changes (works during a session and after it, e.g. after a crash)
  // ---------------------------------------------------------------------------------------------

  /** Load held changes for the open vault so the host can review them. */
  async loadPendingForCurrentVault(): Promise<SyncPendingChange[]> {
    const vaultId = this.vaultService.getConfig()?.ownership?.vaultId;
    if (!vaultId) return [];
    await this.pendingStore.load(vaultId);
    return this.pendingStore.list();
  }

  private assertCanReview(): void {
    const config = this.vaultService.getConfig();
    if (!config?.ownership || !verifyVaultOwnership(config.ownership)) {
      throw new Error('Only the owner can review collaborator changes.');
    }
    if (this.pendingStore.getVaultId() !== config.ownership.vaultId) {
      throw new Error('Held changes belong to a different vault.');
    }
  }

  async previewPendingChange(
    id: string
  ): Promise<{ text?: string; dataBase64?: string; bytes?: number }> {
    this.assertCanReview();
    const item = this.pendingStore.get(id);
    if (!item) throw new Error('That change is no longer pending.');
    if (item.kind === 'create' && item.entryKind !== 'file' && item.entryKind !== 'folder') {
      const text = this.liveTextOf(item.path);
      return { text: text.slice(0, 20000), bytes: Buffer.byteLength(text) };
    }
    if (item.kind === 'write' || (item.kind === 'create' && item.entryKind === 'file')) {
      const buf = await this.pendingStore.readBlob(item.id);
      // Previews are for images; anything big just reports its size.
      return {
        dataBase64: buf.length <= 8 * 1024 * 1024 ? buf.toString('base64') : undefined,
        bytes: buf.length,
      };
    }
    return {};
  }

  async approvePendingChange(id: string): Promise<SyncPendingChange[]> {
    this.assertCanReview();
    const item = this.pendingStore.get(id);
    if (!item) return this.pendingStore.list();
    const live = this.isHosting();
    if (
      live &&
      item.kind === 'create' &&
      item.entryKind !== 'file' &&
      item.entryKind !== 'folder'
    ) {
      await this.flushTimersInside(item.path);
      this.pendingStore.setText(item.path, this.liveTextOf(item.path));
    }
    await this.pendingStore.apply(id, this.vaultService);
    if (live) await this.afterApprove(item);
    else if (item.kind === 'calendar') this.callbacks.onVaultConfigChanged?.();
    this.vaultService.emitSnapshotRefresh([
      {
        eventType: item.kind === 'delete' ? 'unlink' : 'change',
        path: item.newPath ?? item.path,
        external: false,
      },
    ]);
    this.callbacks.syncLog?.log('CHANGE_APPROVED', {
      role: 'master',
      actorName: this.masterProfile?.displayName,
      detail: `${item.kind} ${item.path}${item.newPath ? ` -> ${item.newPath}` : ''} by ${item.authorName}`,
    });
    this.emitState();
    return this.pendingStore.list();
  }

  private async afterApprove(item: SyncPendingChange): Promise<void> {
    if (item.kind === 'create') {
      this.sessionToReal.delete(item.path);
      const doc = this.yDocs.get(item.path);
      if (doc) {
        const text = doc.getText('content').toString();
        this.lastDiskContents.set(item.path, text);
        this.historyBaselineContents.set(item.path, text);
      }
    } else if ((item.kind === 'rename' || item.kind === 'move') && item.newPath) {
      this.sessionToReal.delete(item.newPath);
      for (const [s, r] of Array.from(this.sessionToReal.entries())) {
        if (r !== null && isSameOrInside(r, item.path)) {
          this.sessionToReal.set(s, replacePathPrefix(r, item.path, item.newPath));
        }
      }
      await this.reconcileDocsWithDisk();
    } else if (item.kind === 'delete') {
      const sessionPath = this.heldDeletes.get(item.id);
      this.heldDeletes.delete(item.id);
      if (sessionPath) this.dropPrefix(sessionPath);
    } else if (item.kind === 'calendar') {
      this.broadcastChronology();
      this.callbacks.onVaultConfigChanged?.();
    }
  }

  /** Send the city layout to everyone, or to one newly admitted collaborator. */
  async broadcastStrataLayout(layoutIn?: StrataLayoutFile | null, onlyPeerId?: string): Promise<void> {
    if (!this.isHosting()) return;
    const layout = layoutIn ?? (await this.vaultService.readStrataLayout().catch(() => null));
    if (!layout) return;
    const parts = splitStrataLayout(layout);
    parts.forEach((positions, part) => {
      const msg: SyncWireMessage = { type: 'strata-layout', signature: layout.signature, part, parts: parts.length, positions };
      if (onlyPeerId) {
        const peer = this.peers.get(onlyPeerId);
        if (peer) this.sendEncrypted(peer, msg);
      } else this.broadcast(msg);
    });
  }

  /** Send the current calendar to everyone (after the Master changes or approves it). */
  broadcastChronology(): void {
    const chronology = this.vaultService.getConfig()?.chronology;
    if (!this.isHosting() || !chronology) return;
    this.broadcast({ type: 'chronology-update', chronology });
  }

  async rejectPendingChange(id: string): Promise<SyncPendingChange[]> {
    this.assertCanReview();
    const item = this.pendingStore.get(id);
    if (!item) return this.pendingStore.list();
    // Anything built on top of this change goes with it, newest first.
    const dependents = this.pendingStore.dependentsOf(id).reverse();
    for (const dep of [...dependents, item]) {
      if (this.isHosting()) await this.revertInSession(dep);
      else await this.pendingStore.remove(dep.id);
      this.callbacks.syncLog?.log('CHANGE_REJECTED', {
        role: 'master',
        actorName: this.masterProfile?.displayName,
        detail: `${dep.kind} ${dep.path}${dep.newPath ? ` -> ${dep.newPath}` : ''} by ${dep.authorName}`,
      });
    }
    this.emitState();
    return this.pendingStore.list();
  }

  async resolveAllPending(
    decision: 'approve' | 'reject'
  ): Promise<{ remaining: SyncPendingChange[]; errors: string[] }> {
    this.assertCanReview();
    const errors: string[] = [];
    if (decision === 'reject') {
      for (const item of this.pendingStore.list().reverse()) {
        if (this.pendingStore.get(item.id)) await this.rejectPendingChange(item.id);
      }
    } else {
      for (const item of this.pendingStore.list()) {
        if (!this.pendingStore.get(item.id)) continue;
        try {
          await this.approvePendingChange(item.id);
        } catch (err) {
          errors.push(err instanceof Error ? err.message : String(err));
        }
      }
    }
    return { remaining: this.pendingStore.list(), errors };
  }

  /** Undo a held change in the session and tell every collaborator to undo it too. */
  private async revertInSession(item: SyncPendingChange): Promise<void> {
    const by = this.masterProfile?.displayName;
    if (item.kind === 'calendar') {
      // Nothing changed for anyone yet; just drop the request.
      await this.pendingStore.remove(item.id);
      return;
    }
    if (item.kind === 'create') {
      this.dropPrefix(item.path);
      await this.pendingStore.remove(item.id);
      this.broadcast({ type: 'file-op', op: 'deleteEntry', path: item.path, authorName: by });
      return;
    }
    if (item.kind === 'write') {
      await this.pendingStore.remove(item.id);
      const real = this.toReal(item.path);
      const buf = real ? await this.vaultService.readBinaryFile(real).catch(() => null) : null;
      if (buf) {
        this.broadcast({
          type: 'file-op',
          op: 'writeFile',
          path: item.path,
          contentBase64: buf.toString('base64'),
          authorName: by,
        });
      } else {
        this.broadcast({ type: 'file-op', op: 'deleteEntry', path: item.path, authorName: by });
      }
      return;
    }
    if ((item.kind === 'rename' || item.kind === 'move') && item.newPath) {
      const from = item.newPath;
      this.sessionToReal.delete(from);
      const back = this.toSession(item.path);
      await this.pendingStore.remove(item.id);
      await this.migratePrefix(from, back);
      this.pendingStore.movePrefix(from, back);
      this.broadcast({
        type: 'file-op',
        op: 'renameEntry',
        path: from,
        newPath: back,
        updateLinks: item.updateLinks ?? true,
        authorName: by,
      });
      return;
    }
    if (item.kind === 'delete') {
      this.heldDeletes.delete(item.id);
      await this.pendingStore.remove(item.id);
      await this.restoreForCollaborators(item.path);
    }
  }

  /** Send a real file or folder back to collaborators (used when a delete is rejected). */
  private async restoreForCollaborators(realRoot: string): Promise<void> {
    const prefs = this.prefs();
    const by = this.masterProfile?.displayName;
    const entries = this.vaultService
      .getSnapshot()
      .entries.filter((e) => isSameOrInside(normalizeVaultPath(e.path), realRoot))
      .sort((a, b) => a.path.length - b.path.length);
    for (const entry of entries) {
      const real = normalizeVaultPath(entry.path);
      if (!shareableSyncPath(real, prefs.excludePatterns)) continue;
      const sessionPath = this.toSession(real);
      if (entry.kind === 'folder') {
        this.broadcast({ type: 'file-op', op: 'createFolder', path: sessionPath, authorName: by });
        continue;
      }
      const buf = await this.readSessionFile(sessionPath);
      if (!buf) continue;
      this.broadcast({
        type: 'file-op',
        op: 'writeFile',
        path: sessionPath,
        contentBase64: buf.toString('base64'),
        authorName: by,
      });
    }
  }
}
