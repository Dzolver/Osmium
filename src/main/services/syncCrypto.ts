import crypto from 'node:crypto';
import type { UserProfile, VaultOwnership } from '../../shared/types';
import { computeProfileInitials } from '../../shared/sync/syncProtocol';

export function generateProfileCredentials(params: {
  displayName: string;
  handle: string;
  avatarColor: string;
  existingId?: string;
}): { profile: UserProfile; privateKey: string } {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'der' },
  });
  const id = params.existingId || crypto.randomUUID();
  const profile: UserProfile = {
    id,
    displayName: params.displayName.trim(),
    handle: params.handle.trim(),
    avatarColor: params.avatarColor,
    initials: computeProfileInitials(params.displayName),
    publicKey: Buffer.from(publicKey).toString('base64url'),
  };
  return {
    profile,
    privateKey: Buffer.from(privateKey).toString('base64url'),
  };
}

export function createSignedOwnership(params: {
  vaultId?: string;
  profile: UserProfile;
  privateKey: string;
}): VaultOwnership {
  const vaultId = params.vaultId || crypto.randomUUID();
  const claimedAt = Date.now();
  const payload = `${vaultId}:${params.profile.id}:${claimedAt}`;
  const keyObj = crypto.createPrivateKey({
    key: Buffer.from(params.privateKey, 'base64url'),
    format: 'der',
    type: 'pkcs8',
  });
  const sig = crypto.sign(null, Buffer.from(payload, 'utf-8'), keyObj).toString('base64url');
  return {
    vaultId,
    ownerProfileId: params.profile.id,
    ownerDisplayName: params.profile.displayName,
    ownerHandle: params.profile.handle,
    ownerPublicKey: params.profile.publicKey,
    claimedAt,
    signature: sig,
  };
}

export function verifyVaultOwnership(ownership: VaultOwnership | undefined): boolean {
  if (
    !ownership ||
    !ownership.vaultId ||
    !ownership.ownerProfileId ||
    !ownership.ownerPublicKey ||
    !ownership.signature
  ) {
    return false;
  }
  try {
    const payload = `${ownership.vaultId}:${ownership.ownerProfileId}:${ownership.claimedAt}`;
    const keyObj = crypto.createPublicKey({
      key: Buffer.from(ownership.ownerPublicKey, 'base64url'),
      format: 'der',
      type: 'spki',
    });
    return crypto.verify(
      null,
      Buffer.from(payload, 'utf-8'),
      keyObj,
      Buffer.from(ownership.signature, 'base64url')
    );
  } catch {
    return false;
  }
}

export function generateSessionSecrets(): {
  sessionId: string;
  sessionToken: string;
  secretKeyBase64: string;
} {
  return {
    sessionId: crypto.randomUUID(),
    sessionToken: crypto.randomBytes(18).toString('base64url'),
    secretKeyBase64: crypto.randomBytes(32).toString('base64url'),
  };
}

export function encryptEnvelope(payload: unknown, secretKeyBase64: string): string {
  const key = Buffer.from(secretKeyBase64, 'base64url');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf-8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64');
}

export function decryptEnvelope<T = unknown>(rawFrame: string, secretKeyBase64: string): T {
  const raw = Buffer.from(rawFrame, 'base64');
  if (raw.length < 28) {
    throw new Error('Malformed encrypted sync frame');
  }
  const key = Buffer.from(secretKeyBase64, 'base64url');
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const ciphertext = raw.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString('utf-8')) as T;
}

export function sha256Buffer(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

// -------------------------------------------------------------------------------------------------
// SSS protocol v2 (0.12): nothing secret crosses the wire in the clear, both sides prove they hold
// the invite key, collaborators prove their identity with their profile key, and every connection
// gets its own key with numbered frames, so captured frames can't be replayed or reused.
// -------------------------------------------------------------------------------------------------

const V2 = 'osmium-sss-v2';

function hkdf(secret: Buffer, salt: Buffer, info: string, length = 32): Buffer {
  return Buffer.from(crypto.hkdfSync('sha256', secret, salt, Buffer.from(info, 'utf-8'), length));
}

export function randomNonce(): string {
  return crypto.randomBytes(32).toString('base64url');
}

/** Field order is fixed so both sides hash the same bytes. */
export function profileDigest(profile: UserProfile): string {
  const fields = [
    profile.id,
    profile.displayName,
    profile.handle,
    profile.avatarColor,
    profile.initials,
    profile.publicKey,
  ];
  return crypto.createHash('sha256').update(JSON.stringify(fields)).digest('base64url');
}

function authKey(secretKeyBase64: string): Buffer {
  return hkdf(Buffer.from(secretKeyBase64, 'base64url'), Buffer.alloc(0), `${V2} auth`);
}

function mac(key: Buffer, parts: string[]): string {
  return crypto.createHmac('sha256', key).update(parts.join('|')).digest('base64url');
}

function macEquals(a: unknown, b: string): boolean {
  if (typeof a !== 'string') return false;
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

/** Host's answer to a hello: proves the host holds the invite key without revealing it. */
export function hostProof(
  secretKeyBase64: string,
  clientNonce: string,
  serverNonce: string
): string {
  return mac(authKey(secretKeyBase64), ['host', clientNonce, serverNonce]);
}

export function verifyHostProof(
  secretKeyBase64: string,
  clientNonce: string,
  serverNonce: string,
  proof: unknown
): boolean {
  return macEquals(proof, hostProof(secretKeyBase64, clientNonce, serverNonce));
}

/** Collaborator's proof of the invite key, bound to its profile. */
export function clientProof(
  secretKeyBase64: string,
  clientNonce: string,
  serverNonce: string,
  profile: UserProfile
): string {
  return mac(authKey(secretKeyBase64), [
    'client',
    clientNonce,
    serverNonce,
    profileDigest(profile),
  ]);
}

export function verifyClientProof(
  secretKeyBase64: string,
  clientNonce: string,
  serverNonce: string,
  profile: UserProfile,
  proof: unknown
): boolean {
  return macEquals(proof, clientProof(secretKeyBase64, clientNonce, serverNonce, profile));
}

function identityPayload(clientNonce: string, serverNonce: string, profile: UserProfile): Buffer {
  return Buffer.from(
    [V2, 'identity', clientNonce, serverNonce, profileDigest(profile)].join('|'),
    'utf-8'
  );
}

/** Signature with the collaborator's own Ed25519 profile key (proves who they are). */
export function signIdentity(
  privateKeyBase64: string,
  clientNonce: string,
  serverNonce: string,
  profile: UserProfile
): string {
  const keyObj = crypto.createPrivateKey({
    key: Buffer.from(privateKeyBase64, 'base64url'),
    format: 'der',
    type: 'pkcs8',
  });
  return crypto
    .sign(null, identityPayload(clientNonce, serverNonce, profile), keyObj)
    .toString('base64url');
}

export function verifyIdentity(
  clientNonce: string,
  serverNonce: string,
  profile: UserProfile,
  signature: unknown
): boolean {
  if (typeof signature !== 'string' || typeof profile?.publicKey !== 'string') return false;
  try {
    const keyObj = crypto.createPublicKey({
      key: Buffer.from(profile.publicKey, 'base64url'),
      format: 'der',
      type: 'spki',
    });
    return crypto.verify(
      null,
      identityPayload(clientNonce, serverNonce, profile),
      keyObj,
      Buffer.from(signature, 'base64url')
    );
  } catch {
    return false;
  }
}

/** Per-connection key: a fresh one for every connection, from both nonces. */
export function connectionKey(
  secretKeyBase64: string,
  clientNonce: string,
  serverNonce: string
): Buffer {
  return hkdf(
    Buffer.from(secretKeyBase64, 'base64url'),
    Buffer.from(`${clientNonce}.${serverNonce}`, 'utf-8'),
    `${V2} connection`
  );
}

export interface SequencedFrame {
  kind: 'enc';
  seq: number;
  payload: string;
}

/**
 * One encrypted connection. Each direction numbers its frames from 1; the number is authenticated
 * (AES-GCM additional data), and a frame is accepted only if it is exactly the next one. A replayed,
 * dropped-and-reinserted or reordered frame is refused.
 */
export class SecureChannel {
  private sendSeq = 0;
  private recvSeq = 0;
  constructor(
    private key: Buffer,
    private sendDir: 'h2c' | 'c2h',
    private recvDir: 'h2c' | 'c2h'
  ) {}

  seal(payload: unknown): SequencedFrame {
    const seq = ++this.sendSeq;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(`${V2}|${this.sendDir}|${seq}`));
    const encrypted = Buffer.concat([
      cipher.update(Buffer.from(JSON.stringify(payload), 'utf-8')),
      cipher.final(),
    ]);
    return {
      kind: 'enc',
      seq,
      payload: Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64'),
    };
  }

  open<T = unknown>(frame: { seq?: unknown; payload?: unknown }): T {
    const seq = frame.seq;
    if (typeof seq !== 'number' || seq !== this.recvSeq + 1) {
      throw new Error('Out-of-order or replayed sync frame');
    }
    if (typeof frame.payload !== 'string') throw new Error('Malformed encrypted sync frame');
    const raw = Buffer.from(frame.payload, 'base64');
    if (raw.length < 28) throw new Error('Malformed encrypted sync frame');
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, raw.subarray(0, 12));
    decipher.setAAD(Buffer.from(`${V2}|${this.recvDir}|${seq}`));
    decipher.setAuthTag(raw.subarray(12, 28));
    const plain = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
    this.recvSeq = seq;
    return JSON.parse(plain.toString('utf-8')) as T;
  }
}
