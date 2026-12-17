import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { app, net } from 'electron';
import { autoUpdater } from 'electron-updater';
import { expandUpdateFeedUrls } from '../../shared/updateFeed';
import type { UpdaterStatus } from '../../shared/types';
import {
  computeTreeHash,
  isSafeZipEntryName,
  verifyPatchPayload,
} from '../livePatchSignature';

/**
 * Installers older than this lack the signed-live-patch bootstrap. When running on one, skip
 * live patches and steer the user to the full (electron-updater) installer instead.
 */
export const MIN_SECURE_INSTALLER_VERSION = '0.8.0';

export interface LivePatchManifest {
  version: string;
  file: string;
  sha256: string;
  treeHash?: string;
  signature?: string;
  releaseDate?: string;
}

export function isInstallerSecure(): boolean {
  return compareSemver(app.getVersion(), MIN_SECURE_INSTALLER_VERSION) >= 0;
}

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

export function getRunningAppVersion(): string {
  return process.env.OSMIUM_APP_VERSION || app.getVersion();
}

export class UpdaterService {
  private status: UpdaterStatus;
  private onStatusChange?: (status: UpdaterStatus) => void;
  private initialized = false;
  private intervalId: NodeJS.Timeout | null = null;
  private localServer: http.Server | null = null;
  private localServerDir: string | null = null;
  private localServerUrl: string | null = null;
  private configuredFeed: string = '';
  private livePatchReady = false;
  private lastRejection: string | null = null;

  getLastRejection(): string | null {
    return this.lastRejection;
  }

  constructor(onStatusChange?: (status: UpdaterStatus) => void) {
    this.onStatusChange = onStatusChange;
    this.status = {
      state: 'idle',
      currentVersion: getRunningAppVersion(),
    };
  }

  setConfiguredFeed(feedOrDir: string): void {
    this.configuredFeed = feedOrDir.trim();
  }

  private setStatus(partial: Partial<UpdaterStatus>): UpdaterStatus {
    this.status = {
      ...this.status,
      ...partial,
      currentVersion: getRunningAppVersion(),
    };
    this.onStatusChange?.(this.status);
    return this.status;
  }

  init(): void {
    if (this.initialized) return;
    this.initialized = true;

    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('checking-for-update', () => {
      this.setStatus({ state: 'checking', message: 'Checking for updates...' });
    });

    autoUpdater.on('update-available', (info) => {
      this.setStatus({
        state: 'available',
        availableVersion: info.version,
        progress: 0,
        message: `Update v${info.version} found. Downloading...`,
      });
    });

    autoUpdater.on('download-progress', (progressObj) => {
      this.setStatus({
        state: 'downloading',
        progress: Math.round(progressObj.percent),
        message: `Downloading update (${Math.round(progressObj.percent)}%)...`,
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      this.setStatus({
        state: 'downloaded',
        availableVersion: info.version,
        progress: 100,
        message: `Update v${info.version} ready. Restart to apply.`,
      });
    });

    autoUpdater.on('update-not-available', () => {
      if (!this.livePatchReady) {
        this.setStatus({ state: 'up-to-date', message: 'Up to date' });
      }
    });

    autoUpdater.on('error', () => {
      if (!this.livePatchReady) {
        this.setStatus({ state: 'up-to-date', message: 'Up to date (local)' });
      }
    });

    this.intervalId = setInterval(() => {
      void this.checkForUpdates();
    }, 30 * 60 * 1000);
  }

  private async closeLocalServer(): Promise<void> {
    if (this.localServer) {
      await new Promise<void>((resolve) => {
        this.localServer!.close(() => resolve());
      });
      this.localServer = null;
      this.localServerDir = null;
      this.localServerUrl = null;
    }
  }

  private async ensureLocalFeedServer(dirPath: string): Promise<string | null> {
    const resolved = path.resolve(dirPath);
    const hasManifest =
      fsSync.existsSync(path.join(resolved, 'live-patch.json')) ||
      fsSync.existsSync(path.join(resolved, 'latest.yml'));
    if (!hasManifest) return null;

    if (this.localServer && this.localServerDir === resolved && this.localServerUrl) {
      return this.localServerUrl;
    }
    await this.closeLocalServer();

    const server = http.createServer(async (req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        const relName = decodeURIComponent(path.basename(reqUrl.pathname));
        const filePath = path.join(resolved, relName);
        if (!filePath.startsWith(resolved) || !fsSync.existsSync(filePath)) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const stat = await fs.stat(filePath);
        res.writeHead(200, {
          'Content-Length': stat.size,
          'Content-Type': relName.endsWith('.json')
            ? 'application/json'
            : relName.endsWith('.yml')
              ? 'text/yaml'
              : 'application/octet-stream',
        });
        fsSync.createReadStream(filePath).pipe(res);
      } catch {
        res.writeHead(500);
        res.end('Error');
      }
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });

    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      server.close();
      return null;
    }

    this.localServer = server;
    this.localServerDir = resolved;
    this.localServerUrl = `http://127.0.0.1:${addr.port}`;
    return this.localServerUrl;
  }

  private async resolveCandidateFeeds(): Promise<{
    httpFeeds: string[];
    githubRepo: { owner: string; repo: string } | null;
  }> {
    const candidate = (process.env.OSMIUM_UPDATE_URL || this.configuredFeed || '').trim();
    const localFeeds: string[] = [];

    if (candidate && !/^https?:\/\//i.test(candidate)) {
      const localUrl = await this.ensureLocalFeedServer(candidate);
      if (localUrl) localFeeds.push(localUrl);
      return { httpFeeds: localFeeds, githubRepo: null };
    }

    const exeUpdates = path.join(path.dirname(app.getPath('exe')), 'updates');
    const userUpdates = path.join(app.getPath('userData'), 'updates');
    if (!candidate) {
      for (const dir of [exeUpdates, userUpdates]) {
        const localUrl = await this.ensureLocalFeedServer(dir);
        if (localUrl) localFeeds.push(localUrl);
      }
    }

    const expanded = expandUpdateFeedUrls(candidate);
    return {
      httpFeeds: [...localFeeds, ...expanded.httpPatchUrls],
      githubRepo: expanded.githubRepo,
    };
  }

  /**
   * Checks for a lightweight in-place Live Patch (live-patch.json + zip) so the app
   * updates dist/ and dist-electron/ seamlessly without running any installer again.
   */
  async tryApplyLivePatch(feedUrl: string): Promise<boolean> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6500);
      const manifestResp = await net.fetch(`${feedUrl.replace(/\/$/, '')}/live-patch.json`, {
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!manifestResp.ok) return false;
      const manifest = (await manifestResp.json()) as LivePatchManifest;
      if (!manifest?.version || !manifest?.file) return false;

      if (compareSemver(manifest.version, getRunningAppVersion()) <= 0) {
        return false;
      }

      // SECURITY: authenticate BEFORE downloading/extracting anything. Unsigned or forged
      // manifests are ignored entirely.
      if (!verifyPatchPayload(manifest, manifest.signature)) {
        this.lastRejection = `Live patch v${manifest.version} rejected: missing or invalid signature.`;
        return false;
      }
      if (!/^[\w.\-]+\.zip$/.test(manifest.file)) return false;

      this.setStatus({
        state: 'downloading',
        availableVersion: manifest.version,
        progress: 25,
        message: `Downloading update v${manifest.version}...`,
      });

      const zipResp = await net.fetch(
        `${feedUrl.replace(/\/$/, '')}/${encodeURIComponent(manifest.file)}`
      );
      if (!zipResp.ok) return false;

      const zipBuf = Buffer.from(await zipResp.arrayBuffer());
      const actualHash = crypto.createHash('sha256').update(zipBuf).digest('hex');
      if (actualHash.toLowerCase() !== manifest.sha256.toLowerCase()) {
        this.lastRejection = `Live patch v${manifest.version} rejected: checksum mismatch.`;
        return false;
      }

      this.setStatus({
        state: 'downloading',
        availableVersion: manifest.version,
        progress: 70,
        message: `Extracting update v${manifest.version}...`,
      });

      const userData = app.getPath('userData');
      const stagingDir = path.join(userData, 'live-patch-staging');
      const liveDir = path.join(userData, 'live-patch');

      await fs.rm(stagingDir, { recursive: true, force: true });
      await fs.mkdir(stagingDir, { recursive: true });

      const zip = new AdmZip(zipBuf);
      for (const entry of zip.getEntries()) {
        if (!isSafeZipEntryName(entry.entryName)) {
          await fs.rm(stagingDir, { recursive: true, force: true });
          this.lastRejection = `Live patch v${manifest.version} rejected: unsafe archive entry.`;
          return false;
        }
      }
      zip.extractAllTo(stagingDir, true);

      if (computeTreeHash(stagingDir) !== manifest.treeHash!.toLowerCase()) {
        await fs.rm(stagingDir, { recursive: true, force: true });
        this.lastRejection = `Live patch v${manifest.version} rejected: contents differ from signed manifest.`;
        return false;
      }

      await fs.writeFile(
        path.join(stagingDir, 'manifest.json'),
        JSON.stringify(
          {
            version: manifest.version,
            payload: {
              version: manifest.version,
              file: manifest.file,
              sha256: manifest.sha256,
              treeHash: manifest.treeHash,
            },
            signature: manifest.signature,
            appliedAt: Date.now(),
          },
          null,
          2
        ),
        'utf-8'
      );

      await fs.rm(liveDir, { recursive: true, force: true });
      await fs.rename(stagingDir, liveDir);

      this.livePatchReady = true;
      this.setStatus({
        state: 'downloaded',
        availableVersion: manifest.version,
        progress: 100,
        message: `Update v${manifest.version} ready! Click Restart (no reinstall needed).`,
      });
      return true;
    } catch {
      return false;
    }
  }

  dispose(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    void this.closeLocalServer();
  }

  async checkForUpdates(): Promise<UpdaterStatus> {
    this.init();
    this.setStatus({ state: 'checking', message: 'Checking for updates...' });

    const { httpFeeds, githubRepo } = await this.resolveCandidateFeeds();
    // Pre-0.8 installers can't verify signed patches at boot, so they must move to a full
    // installer first; only then are live patches used again.
    const livePatchFeeds = isInstallerSecure() ? httpFeeds : [];
    for (const feedUrl of livePatchFeeds) {
      const appliedLive = await this.tryApplyLivePatch(feedUrl);
      if (appliedLive) {
        return this.status;
      }
    }

    if (githubRepo) {
      autoUpdater.setFeedURL({
        provider: 'github',
        owner: githubRepo.owner,
        repo: githubRepo.repo,
      });
    } else if (httpFeeds.length > 0) {
      autoUpdater.setFeedURL({ provider: 'generic', url: httpFeeds[0] });
    }

    if (!app.isPackaged) {
      await new Promise((resolve) => setTimeout(resolve, 450));
      return this.setStatus({ state: 'up-to-date', message: 'Up to date' });
    }

    try {
      const checkPromise = autoUpdater.checkForUpdates().then((res) => {
        if (
          !res ||
          !res.updateInfo ||
          compareSemver(res.updateInfo.version, getRunningAppVersion()) <= 0
        ) {
          return this.setStatus({ state: 'up-to-date', message: 'Up to date' });
        }
        return this.status;
      });

      const timeoutPromise = new Promise<UpdaterStatus>((resolve) => {
        setTimeout(() => {
          if (this.status.state === 'checking') {
            resolve(this.setStatus({ state: 'up-to-date', message: 'Up to date' }));
          } else {
            resolve(this.status);
          }
        }, 3000);
      });

      return await Promise.race([checkPromise, timeoutPromise]);
    } catch {
      return this.setStatus({ state: 'up-to-date', message: 'Up to date' });
    }
  }

  installUpdateNow(): void {
    if (this.livePatchReady) {
      app.relaunch();
      app.exit(0);
      return;
    }
    if (this.status.state === 'downloaded') {
      autoUpdater.quitAndInstall(true, true);
    }
  }
}
