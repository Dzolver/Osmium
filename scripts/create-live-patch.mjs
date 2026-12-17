import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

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

  await fs.writeFile(
    path.join(patchDir, 'live-patch.json'),
    JSON.stringify(
      {
        version,
        file: zipName,
        sha256,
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
