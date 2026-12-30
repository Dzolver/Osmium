import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeTreeHash,
  isSafeZipEntryName,
  LIVE_PATCH_PUBLIC_KEY_PEM,
  signPatchPayload,
  verifyPatchPayload,
} from '../src/main/livePatchSignature';

function keypair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    pub: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    priv: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}

function makeTree(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osm-tree-'));
  fs.mkdirSync(path.join(dir, 'dist', 'assets'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'dist-electron'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'dist', 'index.html'), '<html></html>');
  fs.writeFileSync(path.join(dir, 'dist', 'assets', 'a.js'), 'console.log(1)');
  fs.writeFileSync(path.join(dir, 'dist-electron', 'app-main.js'), 'module.exports = 1;');
  fs.writeFileSync(path.join(dir, 'manifest.json'), '{}');
  return dir;
}

describe('signed live patches', () => {
  it('embeds a valid Ed25519 public key', () => {
    const key = crypto.createPublicKey(LIVE_PATCH_PUBLIC_KEY_PEM);
    expect(key.asymmetricKeyType).toBe('ed25519');
  });

  it('accepts a correctly signed payload and rejects any tampering', () => {
    const { pub, priv } = keypair();
    const payload = { version: '0.8.1', file: 'live-patch-0.8.1.zip', sha256: 'ab'.repeat(32), treeHash: 'cd'.repeat(32) };
    const sig = signPatchPayload(payload, priv);
    expect(verifyPatchPayload(payload, sig, pub)).toBe(true);
    expect(verifyPatchPayload({ ...payload, version: '9.9.9' }, sig, pub)).toBe(false);
    expect(verifyPatchPayload({ ...payload, sha256: 'ef'.repeat(32) }, sig, pub)).toBe(false);
    expect(verifyPatchPayload({ ...payload, treeHash: '00'.repeat(32) }, sig, pub)).toBe(false);
    expect(verifyPatchPayload(payload, undefined, pub)).toBe(false);
    expect(verifyPatchPayload(payload, sig, keypair().pub)).toBe(false);
    // Signed with a random key ≠ the embedded Nebulore release key.
    expect(verifyPatchPayload(payload, sig)).toBe(false);
  });

  it('tree hash changes when any shipped file is modified, added or removed', () => {
    const dir = makeTree();
    const base = computeTreeHash(dir);
    expect(computeTreeHash(dir)).toBe(base);
    fs.writeFileSync(path.join(dir, 'manifest.json'), '{"changed":true}');
    expect(computeTreeHash(dir)).toBe(base); // manifest is outside the signed tree
    fs.writeFileSync(path.join(dir, 'dist-electron', 'app-main.js'), 'evil()');
    expect(computeTreeHash(dir)).not.toBe(base);
    fs.writeFileSync(path.join(dir, 'dist-electron', 'app-main.js'), 'module.exports = 1;');
    expect(computeTreeHash(dir)).toBe(base);
    fs.writeFileSync(path.join(dir, 'dist', 'extra.js'), '');
    expect(computeTreeHash(dir)).not.toBe(base);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('flags zip-slip entry names', () => {
    expect(isSafeZipEntryName('dist/index.html')).toBe(true);
    expect(isSafeZipEntryName('dist-electron/app-main.js')).toBe(true);
    expect(isSafeZipEntryName('../evil.js')).toBe(false);
    expect(isSafeZipEntryName('dist/../../evil.js')).toBe(false);
    expect(isSafeZipEntryName('..\\evil.js')).toBe(false);
    expect(isSafeZipEntryName('/etc/passwd')).toBe(false);
    expect(isSafeZipEntryName('C:/Windows/evil.dll')).toBe(false);
  });
});
