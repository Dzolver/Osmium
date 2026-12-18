import type {
  FileKind,
  GraphSettings,
  SyncAccess,
  VaultChronologySettings,
  NoteRevisionDetail,
  NoteRevisionMeta,
  SyncPreferences,
  SyncPeerInfo,
  TextSelectionLock,
  ThemeSettings,
  UserProfile,
  VaultOwnership,
} from '../../shared/types';

export interface SyncManifestFile {
  path: string;
  kind: FileKind;
  sha256: string;
  size: number;
  modifiedAt: number;
}

/**
 * Protocol v2 handshake (0.12). Plain frames only carry nonces, proofs and the public profile:
 *   collaborator -> host   hello      { clientNonce, profile }
 *   host -> collaborator   challenge  { serverNonce, hostProof }        (host proves the invite key)
 *   collaborator -> host   auth       { clientProof, signature }        (invite key + profile key)
 *   host -> collaborator   welcome / join-pending / join-denied, encrypted with the connection key
 */
export interface PlainHelloFrame {
  kind: 'hello';
  appVersion: string;
  protocolVersion: number;
  clientNonce: string;
  profile: UserProfile;
  /** v1 only; ignored and never sent by 0.12+. */
  token?: string;
}

export interface PlainChallengeFrame {
  kind: 'challenge';
  serverNonce: string;
  hostProof: string;
}

export interface PlainAuthFrame {
  kind: 'auth';
  clientProof: string;
  signature: string;
}

export interface PlainHelloErrorFrame {
  kind: 'upgrade-required' | 'auth-error';
  minAppVersion?: string;
  message: string;
}

export interface EncryptedSyncEnvelope {
  kind: 'enc';
  /** Frame number in this direction, authenticated with the payload. */
  seq: number;
  payload: string; // AES-256-GCM base64 payload
}

export type SyncWireMessage =
  | {
      type: 'welcome';
      sessionId: string;
      vaultId: string;
      vaultName: string;
      ownership: VaultOwnership;
      syncPrefs: SyncPreferences;
      sharedGraph?: GraphSettings;
      sharedTheme?: ThemeSettings;
      peers: SyncPeerInfo[];
      locksByNote: Record<string, TextSelectionLock[]>;
      manifest: SyncManifestFile[];
      /** What this collaborator may do (0.12+). */
      access?: SyncAccess;
      /** The world's calendar (vault config is never sent as a file). */
      chronology?: VaultChronologySettings;
    }
  /** The host asks the Vault Master before letting this collaborator in. */
  | { type: 'join-pending'; message: string }
  | { type: 'join-denied'; message: string }
  /** Removed by the Vault Master. */
  | { type: 'kicked'; message: string }
  /** The Vault Master changed what this collaborator may do. */
  | { type: 'access-update'; access: SyncAccess }
  /** Host -> collaborators: the calendar changed. */
  | { type: 'chronology-update'; chronology: VaultChronologySettings }
  /** Host -> collaborators: the Strata city layout, in parts (0.13). Guests use the host's layout. */
  | { type: 'strata-layout'; signature: string; part: number; parts: number; positions: Record<string, [number, number]> }
  /** Collaborator -> host: please change the calendar (held for the Master's approval). */
  | { type: 'chronology-request'; requestId: string; calendar: { monthsPerYear: number; daysPerMonth: number }; conflicts: number }
  | { type: 'manifest-req'; requestId: string }
  | { type: 'asset-req'; requestId: string; paths: string[] }
  | {
      type: 'asset-data';
      requestId: string;
      path: string;
      kind: FileKind;
      contentBase64: string;
    }
  | { type: 'asset-done'; requestId: string }
  | { type: 'y-join-note'; requestId?: string; notePath: string; /** Refresh only; don't mark the note as open. */ background?: boolean }
  /** Collaborator asks for anything it is missing (Yjs sync step); the host replies with a y-update. */
  | { type: 'y-sync'; notePath: string; stateVectorBase64: string }
  | { type: 'y-state'; requestId?: string; notePath: string; updateBase64: string; text: string; rev: number; locks: TextSelectionLock[] }
  | { type: 'y-update'; notePath: string; updateBase64: string; fullText?: string; rev?: number; authorProfileId?: string; authorName?: string; authorColor?: string }
  | { type: 'y-awareness'; notePath: string; clientId?: string; awarenessBase64: string }
  | { type: 'peers-update'; peers: SyncPeerInfo[] }
  | { type: 'locks-update'; notePath: string; locks: TextSelectionLock[] }
  | { type: 'session-ended'; reason: string; endedBy: string }
  | {
      type: 'file-op';
      requestId?: string;
      op: 'createNote' | 'createFolder' | 'createCanvas' | 'createKanban' | 'renameEntry' | 'moveEntry' | 'deleteEntry' | 'writeFile';
      path: string;
      newPath?: string;
      targetFolder?: string;
      updateLinks?: boolean;
      contentBase64?: string;
      authorName?: string;
    }
  | {
      type: 'prefs-update';
      syncPrefs: SyncPreferences;
      sharedGraph?: GraphSettings;
      sharedTheme?: ThemeSettings;
    }
  | { type: 'lock-req'; requestId: string; notePath: string; from: number; to: number }
  | { type: 'lock-release'; requestId: string; notePath: string; lockId: string }
  | { type: 'history-list'; requestId: string; notePath: string }
  | { type: 'history-diff'; requestId: string; notePath: string; revisionId: string }
  | { type: 'history-restore'; requestId: string; notePath: string; revisionId: string }
  | {
      type: 'rpc-result';
      requestId: string;
      ok: boolean;
      data?:
        | NoteRevisionMeta[]
        | NoteRevisionDetail
        | TextSelectionLock
        | SyncManifestFile[]
        | { restoredContent: string }
        | null;
      error?: string;
    }
  | { type: 'error'; message: string }
  | { type: 'toast'; message: string };
