/**
 * Live-patch authenticity (Ed25519).
 *
 * A live patch replaces Nebulore's main-process JavaScript, so it is equivalent to running
 * arbitrary code on every user's machine. The sha256 in live-patch.json only proves the zip
 * wasn't corrupted in transit — it comes from the same server as the zip, so anyone who can
 * write to the update feed could forge both. This module adds real authenticity:
 *
 *   - The release pipeline signs a canonical payload {version, file, sha256, treeHash} with
 *     the offline Nebulore patch-signing private key (never committed; see .secrets/README.txt).
 *   - The matching PUBLIC key below is compiled into the installer's bootstrap.
 *   - The updater refuses to stage a patch whose signature doesn't verify, and the bootstrap
 *     re-verifies the signature AND re-hashes every extracted file before require()-ing it,
 *     so a tampered or legacy-unsigned patch in userData is ignored.
 *
 * Keep this file dependency-free (node built-ins only): it is bundled into bootstrap.js.
 */
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import path from 'node:path';

/** Public half of the Nebulore patch-signing key (SPKI PEM). Rotating it requires a new installer. */
export const LIVE_PATCH_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA7XVKE4V3IYTaD4GqukXqpkCmSZBnxz6BMAWIrP9yn3Y=
-----END PUBLIC KEY-----
`;

export interface SignedPatchPayload {
  version: string;
  file: string;
  sha256: string;
  /** Digest over every file under dist/ and dist-electron/ in the patch (see computeTreeHash). */
  treeHash: string;
}

/** Deterministic byte string that is signed / verified. Field order is fixed on purpose. */
export function canonicalPatchPayload(p: SignedPatchPayload): Buffer {
  return Buffer.from(
    `osmium-live-patch-v1\nversion=${p.version}\nfile=${p.file}\nsha256=${p.sha256.toLowerCase()}\ntreeHash=${p.treeHash.toLowerCase()}\n`,
    'utf-8'
  );
}

export function signPatchPayload(p: SignedPatchPayload, privateKeyPem: string): string {
  const key = crypto.createPrivateKey(privateKeyPem);
  return crypto.sign(null, canonicalPatchPayload(p), key).toString('base64');
}

export function verifyPatchPayload(
  p: Partial<SignedPatchPayload> | null | undefined,
  signatureBase64: string | undefined,
  publicKeyPem: string = LIVE_PATCH_PUBLIC_KEY_PEM
): boolean {
  if (!p || !signatureBase64) return false;
  if (
    typeof p.version !== 'string' ||
    typeof p.file !== 'string' ||
    typeof p.sha256 !== 'string' ||
    typeof p.treeHash !== 'string'
  ) {
    return false;
  }
  try {
    const key = crypto.createPublicKey(publicKeyPem);
    return crypto.verify(
      null,
      canonicalPatchPayload(p as SignedPatchPayload),
      key,
      Buffer.from(signatureBase64, 'base64')
    );
  } catch {
    return false;
  }
}

const TREE_ROOTS = ['dist', 'dist-electron'];

function walk(dir: string, base: string, out: string[]): void {
  for (const ent of fsSync.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    if (ent.isSymbolicLink()) {
      // Symlinks could point outside the patch; treat their presence as part of the digest.
      out.push(`${path.relative(base, abs).split(path.sep).join('/')}\0symlink`);
    } else if (ent.isDirectory()) {
      walk(abs, base, out);
    } else if (ent.isFile()) {
      out.push(path.relative(base, abs).split(path.sep).join('/'));
    }
  }
}

/**
 * Hash of every file under dist/ and dist-electron/ (sorted path + per-file sha256).
 * Any added, removed, renamed or modified file changes the digest.
 */
export function computeTreeHash(rootDir: string): string {
  const files: string[] = [];
  for (const r of TREE_ROOTS) {
    const abs = path.join(rootDir, r);
    if (fsSync.existsSync(abs)) walk(abs, rootDir, files);
  }
  files.sort();
  const outer = crypto.createHash('sha256');
  for (const rel of files) {
    if (rel.endsWith('\0symlink')) {
      outer.update(`${rel}\n`);
      continue;
    }
    const inner = crypto
      .createHash('sha256')
      .update(fsSync.readFileSync(path.join(rootDir, ...rel.split('/'))))
      .digest('hex');
    outer.update(`${rel}\0${inner}\n`);
  }
  return outer.digest('hex');
}

/** Rejects zip entries that would escape the extraction directory (zip-slip) or are absolute. */
export function isSafeZipEntryName(name: string): boolean {
  if (!name || name.includes('\0')) return false;
  const norm = name.replace(/\\/g, '/');
  if (norm.startsWith('/') || /^[a-zA-Z]:/.test(norm)) return false;
  return !norm.split('/').some((seg) => seg === '..');
}
