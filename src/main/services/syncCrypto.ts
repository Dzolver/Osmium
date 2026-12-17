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
  if (!ownership || !ownership.vaultId || !ownership.ownerProfileId || !ownership.ownerPublicKey || !ownership.signature) {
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
