import { describe, expect, it } from 'vitest';
import {
  buildSyncShareUrl,
  checkRangesOverlap,
  compareSemver,
  computeProfileInitials,
  isPathExcluded,
  parseSyncShareUrl,
} from '../src/shared/sync/syncProtocol';
import { computeLineDiff } from '../src/shared/sync/syncDiff';
import {
  createSignedOwnership,
  decryptEnvelope,
  encryptEnvelope,
  generateProfileCredentials,
  generateSessionSecrets,
  verifyVaultOwnership,
} from '../src/main/services/syncCrypto';

describe('Sync Protocol, Identity & Cryptography', () => {
  it('generates Ed25519 profiles and verifies signed vault ownership', () => {
    const alice = generateProfileCredentials({
      displayName: 'Erica Xu',
      handle: 'erica@osmium.dev',
      avatarColor: '#5E9EA0',
    });
    expect(alice.profile.initials).toBe('EX');
    expect(computeProfileInitials('Liam')).toBe('LI');

    const ownership = createSignedOwnership({
      profile: alice.profile,
      privateKey: alice.privateKey,
    });
    expect(verifyVaultOwnership(ownership)).toBe(true);

    // Tampering fails verification
    expect(verifyVaultOwnership({ ...ownership, ownerProfileId: 'forged-id' })).toBe(false);
  });

  it('roundtrips osmium://sync share URLs and gates minimum versions', () => {
    const secrets = generateSessionSecrets();
    const url = buildSyncShareUrl({
      wsUrl: 'ws://192.168.1.40:51234',
      vaultId: 'vault-abc',
      vaultName: 'Aethelgard Archive',
      sessionToken: secrets.sessionToken,
      secretKeyBase64: secrets.secretKeyBase64,
      minAppVersion: '0.2.0',
    });

    const parsed = parseSyncShareUrl(url);
    expect(parsed).not.toBeNull();
    expect(parsed?.vaultId).toBe('vault-abc');
    expect(parsed?.vaultName).toBe('Aethelgard Archive');
    expect(parsed?.wsUrl).toBe('ws://192.168.1.40:51234');
    expect(parsed?.sessionToken).toBe(secrets.sessionToken);
    expect(parsed?.secretKeyBase64).toBe(secrets.secretKeyBase64);

    expect(compareSemver('0.1.5', '0.2.0')).toBe(-1);
    expect(compareSemver('0.2.0', '0.2.0')).toBe(0);
    expect(compareSemver('0.2.1', '0.2.0')).toBe(1);
  });

  it('encrypts and decrypts frames via AES-256-GCM and rejects tampering', () => {
    const { secretKeyBase64 } = generateSessionSecrets();
    const frame = encryptEnvelope({ type: 'toast', message: 'hello sync' }, secretKeyBase64);
    const decoded = decryptEnvelope<{ type: string; message: string }>(frame, secretKeyBase64);
    expect(decoded.message).toBe('hello sync');

    const wrongKey = generateSessionSecrets().secretKeyBase64;
    expect(() => decryptEnvelope(frame, wrongKey)).toThrow();
  });

  it('evaluates fine-grained path exclusions, range overlaps, and line diffs', () => {
    expect(isPathExcluded('Private/Secrets.md', ['Private/**'])).toBe(true);
    expect(isPathExcluded('Notes/Public.md', ['Private/**'])).toBe(false);
    expect(isPathExcluded('Drafts/scratch.tmp', ['*.tmp'])).toBe(true);

    expect(checkRangesOverlap(5, 5, 2, 10)).toBe(true);
    expect(checkRangesOverlap(2, 2, 2, 10)).toBe(false);
    expect(checkRangesOverlap(10, 10, 2, 10)).toBe(false);
    expect(checkRangesOverlap(0, 4, 2, 10)).toBe(true);

    const diff = computeLineDiff('alpha\nbeta\ngamma', 'alpha\nbeta revised\ngamma\ndelta');
    expect(diff.linesAdded).toBe(2);
    expect(diff.linesRemoved).toBe(1);
    expect(diff.deltaSummary).toBe('+2 / -1 lines');
  });
});
