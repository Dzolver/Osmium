import fsSync from 'node:fs';
import path from 'node:path';
import Module from 'node:module';
import { app } from 'electron';

export function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

const bundledRoot = path.resolve(__dirname, '..');
const bundledNodeModules = path.join(bundledRoot, 'node_modules');
if (fsSync.existsSync(bundledNodeModules)) {
  const modAny = Module as unknown as { globalPaths?: string[] };
  if (Array.isArray(modAny.globalPaths) && !modAny.globalPaths.includes(bundledNodeModules)) {
    modAny.globalPaths.push(bundledNodeModules);
  }
}

const livePatchDir = path.join(app.getPath('userData'), 'live-patch');
const manifestPath = path.join(livePatchDir, 'manifest.json');
const liveMainPath = path.join(livePatchDir, 'dist-electron', 'app-main.js');
const liveIndexPath = path.join(livePatchDir, 'dist', 'index.html');

let loadedLivePatch = false;

try {
  if (
    fsSync.existsSync(manifestPath) &&
    fsSync.existsSync(liveMainPath) &&
    fsSync.existsSync(liveIndexPath)
  ) {
    const manifest = JSON.parse(fsSync.readFileSync(manifestPath, 'utf-8')) as {
      version?: string;
    };
    if (manifest.version && compareSemver(manifest.version, app.getVersion()) > 0) {
      process.env.OSMIUM_APP_ROOT = livePatchDir;
      process.env.OSMIUM_APP_VERSION = manifest.version;
      process.env.OSMIUM_BUNDLED_ROOT = bundledRoot;
      require(liveMainPath);
      loadedLivePatch = true;
    }
  }
} catch {
  loadedLivePatch = false;
}

if (!loadedLivePatch) {
  process.env.OSMIUM_APP_ROOT = bundledRoot;
  process.env.OSMIUM_APP_VERSION = app.getVersion();
  process.env.OSMIUM_BUNDLED_ROOT = bundledRoot;
  require(path.join(__dirname, 'app-main.js'));
}
