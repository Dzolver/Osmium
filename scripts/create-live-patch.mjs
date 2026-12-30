import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

/**
 * Loads the Ed25519 patch-signing private key WITHOUT ever writing it anywhere:
 *   1. OSMIUM_PATCH_SIGNING_KEY       (PEM contents; used by the GitHub Actions release job)
 *   2. OSMIUM_PATCH_SIGNING_KEY_FILE  (path to PEM)
 *   3. .secrets/osmium-patch-signing.key (local default; .secrets/ is git-ignored)
 * Unsigned patches are still produced for local testing but every client will REFUSE them.
 */
async function loadSigningKey() {
  if (process.env.OSMIUM_PATCH_SIGNING_KEY) return process.env.OSMIUM_PATCH_SIGNING_KEY;
  const file =
    process.env.OSMIUM_PATCH_SIGNING_KEY_FILE ||
    path.join(rootDir, '.secrets', 'osmium-patch-signing.key');
  try {
    return await fs.readFile(file, 'utf-8');
  } catch {
    return null;
  }
}

async function loadSignatureHelpers() {
  // Re-use the exact canonicalisation + tree hashing compiled into the app (no drift).
  const esbuild = (await import('esbuild')).default;
  const out = path.join(os.tmpdir(), `osmium-sig-${process.pid}.cjs`);
  await esbuild.build({
    entryPoints: [path.join(rootDir, 'src/main/livePatchSignature.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: out,
    logLevel: 'silent',
  });
  const mod = createRequire(import.meta.url)(out);
  await fs.rm(out, { force: true });
  return mod;
}

async function buildLivePatch() {
  const pkg = JSON.parse(await fs.readFile(path.join(rootDir, 'package.json'), 'utf-8'));
  const version = pkg.version;
  const patchDir = path.join(rootDir, 'release', `patch-${version}`);
  await fs.mkdir(patchDir, { recursive: true });

  const stageDir = path.join(os.tmpdir(), `osmium-live-patch-${version}`);
  await fs.rm(stageDir, { recursive: true, force: true });
  await fs.mkdir(stageDir, { recursive: true });

  await fs.cp(path.join(rootDir, 'dist'), path.join(stageDir, 'dist'), { recursive: true });
  await fs.cp(path.join(rootDir, 'dist-electron'), path.join(stageDir, 'dist-electron'), {
    recursive: true,
  });
  await fs.writeFile(
    path.join(stageDir, 'manifest.json'),
    JSON.stringify({ version, builtAt: Date.now() }, null, 2),
    'utf-8'
  );

  const zipName = `live-patch-${version}.zip`;
  const zipPath = path.join(patchDir, zipName);
  await fs.rm(zipPath, { force: true });

  const zip = new AdmZip();
  zip.addLocalFolder(stageDir);
  zip.writeZip(zipPath);

  const zipBuf = await fs.readFile(zipPath);
  const sha256 = crypto.createHash('sha256').update(zipBuf).digest('hex');

  const sig = await loadSignatureHelpers();
  const treeHash = sig.computeTreeHash(stageDir);
  const payload = { version, file: zipName, sha256, treeHash };
  const keyPem = await loadSigningKey();
  let signature;
  if (keyPem) {
    signature = sig.signPatchPayload(payload, keyPem);
    if (!sig.verifyPatchPayload(payload, signature)) {
      throw new Error(
        'Signing key does not match LIVE_PATCH_PUBLIC_KEY_PEM in src/main/livePatchSignature.ts — refusing to publish.'
      );
    }
  } else {
    console.warn(
      '\n⚠  No patch-signing key found (OSMIUM_PATCH_SIGNING_KEY / .secrets/osmium-patch-signing.key).\n' +
        '   The live patch was built UNSIGNED and every Nebulore >= 0.8.0 client will reject it.\n'
    );
  }

  await fs.writeFile(
    path.join(patchDir, 'live-patch.json'),
    JSON.stringify(
      {
        ...payload,
        ...(signature ? { signature } : {}),
        // Oldest installed app this patch works on (bump when native modules or Electron change).
        // Older installs are offered the full installer instead. Read by Nebulore 0.10.0+.
        ...(pkg.osmium?.minInstallerVersion ? { minInstallerVersion: pkg.osmium.minInstallerVersion } : {}),
        releaseDate: new Date().toISOString(),
      },
      null,
      2
    ),
    'utf-8'
  );

  // Also stage latest lightweight live-patch into repo updates/ folder for GitHub raw auto-updating
  const repoUpdatesDir = path.join(rootDir, 'updates');
  await fs.mkdir(repoUpdatesDir, { recursive: true });
  const existingEntries = await fs.readdir(repoUpdatesDir);
  for (const name of existingEntries) {
    if (/^live-patch-.*\.zip$/i.test(name)) {
      await fs.rm(path.join(repoUpdatesDir, name), { force: true });
    }
  }
  await fs.copyFile(zipPath, path.join(repoUpdatesDir, zipName));
  await fs.copyFile(path.join(patchDir, 'live-patch.json'), path.join(repoUpdatesDir, 'live-patch.json'));

  await fs.rm(stageDir, { recursive: true, force: true });
  console.log(`Built in-place live patch ${zipPath} (${(zipBuf.length / 1024 / 1024).toFixed(2)} MB)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  buildLivePatch().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
