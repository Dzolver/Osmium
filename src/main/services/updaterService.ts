import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { app, net, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import { GITHUB_REPO_NAME, GITHUB_REPO_OWNER } from '../../shared/constants';
import {
  chooseUpdateMethod,
  compareVersions,
  isTrustedReleaseUrl,
  parseGitHubRelease,
  type ReleaseInfo,
  type UpdateMethod,
} from '../../shared/releaseCheck';
import { parseGitHubRepoUrl } from '../../shared/updateFeed';
import type { UpdaterStatus } from '../../shared/types';
import { computeTreeHash, isSafeZipEntryName, verifyPatchPayload } from '../livePatchSignature';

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
  /**
   * Oldest installed app (shell) this patch works on, e.g. when a release added a native module.
   * Older installs take the full installer instead. Honoured from 0.10.0 on.
   */
  minInstallerVersion?: string;
}

export function isInstallerSecure(): boolean {
  return compareSemver(app.getVersion(), MIN_SECURE_INSTALLER_VERSION) >= 0;
}

export function compareSemver(a: string, b: string): number {
  return compareVersions(a, b);
}

export function getRunningAppVersion(): string {
  return process.env.OSMIUM_APP_VERSION || app.getVersion();
}

const CHECK_TIMEOUT_MS = 12_000;
const BACKGROUND_CHECK_MS = 6 * 60 * 60 * 1000;
const MAX_PATCH_BYTES = 200 * 1024 * 1024;

async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = CHECK_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await net.fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * "Check for updates": asks GitHub for the latest release of the Nebulore repository, shows what's
 * new, and on request downloads and installs it inside the app — a signed live patch (no
 * reinstall) when the release has one, otherwise the full installer through electron-updater.
 * Nothing is downloaded until the user clicks Update.
 */
export class UpdaterService {
  private status: UpdaterStatus;
  private onStatusChange?: (status: UpdaterStatus) => void;
  private initialized = false;
  private intervalId: NodeJS.Timeout | null = null;
  private configuredFeed = '';
  private livePatchReady = false;
  private lastRejection: string | null = null;
  private release: ReleaseInfo | null = null;
  private method: UpdateMethod | null = null;
  private busy: Promise<UpdaterStatus> | null = null;

  constructor(onStatusChange?: (status: UpdaterStatus) => void) {
    this.onStatusChange = onStatusChange;
    this.status = { state: 'idle', currentVersion: getRunningAppVersion() };
  }

  getLastRejection(): string | null {
    return this.lastRejection;
  }

  getStatus(): UpdaterStatus {
    return this.status;
  }

  /** Optional custom source from Settings: another GitHub repo, or an https folder with live-patch.json. */
  setConfiguredFeed(feed: string): void {
    this.configuredFeed = feed.trim();
  }

  private repo(): { owner: string; repo: string } {
    if (this.configuredFeed && /^https:\/\//i.test(this.configuredFeed)) {
      const gh = parseGitHubRepoUrl(this.configuredFeed);
      if (gh) return gh;
    }
    return { owner: GITHUB_REPO_OWNER, repo: GITHUB_REPO_NAME };
  }

  /** A custom non-GitHub https source (self-hosted live patches), if configured. */
  private customHttpFeed(): string | null {
    const f = this.configuredFeed;
    if (!f || !/^https:\/\//i.test(f) || parseGitHubRepoUrl(f)) return null;
    return f.replace(/\/$/, '');
  }

  private setStatus(next: Partial<UpdaterStatus>, replace = false): UpdaterStatus {
    this.status = {
      ...(replace ? { state: 'idle' as const } : this.status),
      ...next,
      currentVersion: getRunningAppVersion(),
    };
    this.onStatusChange?.(this.status);
    return this.status;
  }

  init(): void {
    if (this.initialized) return;
    this.initialized = true;

    // Only download when the user clicks Update.
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('download-progress', (p) => {
      if (this.method !== 'installer') return;
      this.setStatus({
        state: 'downloading',
        progress: Math.round(p.percent),
        downloadedBytes: p.transferred,
        totalBytes: p.total,
        message: `Downloading Nebulore ${this.release?.version ?? ''}…`,
      });
    });

    this.intervalId = setInterval(() => {
      // Background checks only look; they never download or interrupt.
      if (this.status.state === 'idle' || this.status.state === 'up-to-date' || this.status.state === 'error') {
        void this.checkForUpdates();
      }
    }, BACKGROUND_CHECK_MS);
  }

  dispose(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  /** Ask GitHub for the latest release and report whether it is newer. Never downloads. */
  async checkForUpdates(): Promise<UpdaterStatus> {
    this.init();
    if (this.status.state === 'downloading') return this.status;
    if (this.livePatchReady || this.status.state === 'downloaded') return this.status;
    if (this.busy) return this.busy;
    this.busy = this.doCheck().finally(() => {
      this.busy = null;
    });
    return this.busy;
  }

  private async doCheck(): Promise<UpdaterStatus> {
    this.setStatus({ state: 'checking', message: 'Checking GitHub for updates…', error: undefined });
    const custom = this.customHttpFeed();
    try {
      const release = custom ? await this.fetchCustomRelease(custom) : await this.fetchLatestRelease();
      if (!release) {
        return this.setStatus(
          { state: 'error', message: 'Couldn’t read the latest release.', error: 'No published release found.', checkedAt: Date.now() },
          true
        );
      }
      this.release = release;
      if (compareVersions(release.version, getRunningAppVersion()) <= 0) {
        this.method = null;
        return this.setStatus(
          {
            state: 'up-to-date',
            message: `You’re on the latest version.`,
            latestVersion: release.version,
            releaseUrl: release.url || undefined,
            checkedAt: Date.now(),
          },
          true
        );
      }
      const minInstaller = release.assets.includes('live-patch.json')
        ? await this.readPatchRequirement(release, custom)
        : undefined;
      this.method = chooseUpdateMethod(
        release,
        {
          platform: process.platform,
          isAppImage: Boolean(process.env.APPIMAGE),
          isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_DIR),
          installerSecure: isInstallerSecure(),
          installerVersion: app.getVersion(),
        },
        minInstaller
      );
      // In development there is no installer to replace.
      if (!app.isPackaged && this.method === 'installer') this.method = 'manual';
      return this.setStatus(
        {
          state: 'available',
          availableVersion: release.version,
          latestVersion: release.version,
          method: this.method,
          releaseName: release.name,
          releaseUrl: release.url || undefined,
          highlights: release.highlights,
          progress: undefined,
          checkedAt: Date.now(),
          message:
            this.method === 'manual'
              ? `Nebulore ${release.version} is available — download it from GitHub.`
              : `Nebulore ${release.version} is available.`,
        },
        true
      );
    } catch (err) {
      const offline = err instanceof Error && /abort|ENOTFOUND|ECONN|network|fetch|net::|ERR_/i.test(`${err.name} ${err.message}`);
      return this.setStatus(
        {
          state: 'error',
          message: offline ? 'Couldn’t reach GitHub. Check your connection and try again.' : 'Update check failed.',
          error: err instanceof Error ? err.message.slice(0, 200) : String(err),
          checkedAt: Date.now(),
        },
        true
      );
    }
  }

  private async fetchLatestRelease(): Promise<ReleaseInfo | null> {
    const { owner, repo } = this.repo();
    const res = await fetchWithTimeout(`https://api.github.com/repos/${owner}/${repo}/releases/latest`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Nebulore/${getRunningAppVersion()}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
    if (res.ok) return parseGitHubRelease(await res.json());
    if (res.status === 404) return null;
    // Rate-limited or API trouble: fall back to the public release page redirect.
    return this.fetchLatestReleaseViaRedirect(owner, repo);
  }

  /** github.com/<o>/<r>/releases/latest redirects to …/releases/tag/vX.Y.Z. */
  private async fetchLatestReleaseViaRedirect(owner: string, repo: string): Promise<ReleaseInfo | null> {
    const res = await fetchWithTimeout(`https://github.com/${owner}/${repo}/releases/latest`, {
      method: 'HEAD',
      redirect: 'follow',
    });
    const m = /\/releases\/tag\/(v?\d+\.\d+\.\d+)$/.exec(new URL(res.url).pathname);
    if (!m) return null;
    const tag = m[1];
    const base = `https://github.com/${owner}/${repo}/releases/download/${tag}`;
    const probe = async (name: string) => {
      try {
        const r = await fetchWithTimeout(`${base}/${name}`, { method: 'HEAD' }, 8000);
        return r.ok ? name : null;
      } catch {
        return null;
      }
    };
    const assets = (await Promise.all(['live-patch.json', 'latest.yml', 'latest-mac.yml', 'latest-linux.yml'].map(probe))).filter(
      (n): n is string => Boolean(n)
    );
    return {
      tag,
      version: tag.replace(/^v/i, ''),
      name: `Nebulore ${tag}`,
      url: `https://github.com/${owner}/${repo}/releases/tag/${tag}`,
      assets,
      highlights: [],
    };
  }

  /** Self-hosted source: only a live-patch.json (signed) is supported. */
  private async fetchCustomRelease(feed: string): Promise<ReleaseInfo | null> {
    const res = await fetchWithTimeout(`${feed}/live-patch.json`);
    if (!res.ok) return null;
    const manifest = (await res.json()) as LivePatchManifest;
    if (!manifest?.version || !/^\d+\.\d+\.\d+$/.test(manifest.version)) return null;
    return {
      tag: `v${manifest.version}`,
      version: manifest.version,
      name: `Nebulore ${manifest.version}`,
      url: '',
      assets: ['live-patch.json'],
      highlights: [],
    };
  }

  private patchBase(release: ReleaseInfo, custom: string | null): string {
    if (custom) return custom;
    const { owner, repo } = this.repo();
    return `https://github.com/${owner}/${repo}/releases/download/${release.tag}`;
  }

  private async readPatchRequirement(release: ReleaseInfo, custom: string | null): Promise<string | undefined> {
    try {
      const res = await fetchWithTimeout(`${this.patchBase(release, custom)}/live-patch.json`, {}, 8000);
      if (!res.ok) return undefined;
      const m = (await res.json()) as LivePatchManifest;
      return typeof m.minInstallerVersion === 'string' ? m.minInstallerVersion : undefined;
    } catch {
      return undefined;
    }
  }

  /** Download and install the update found by the last check, with progress. */
  async downloadUpdate(): Promise<UpdaterStatus> {
    this.init();
    const release = this.release;
    if (!release || this.status.state !== 'available' || !this.method) return this.status;

    if (this.method === 'manual') {
      this.openReleasePage();
      return this.status;
    }

    if (this.method === 'patch') {
      const ok = await this.applyLivePatch(this.patchBase(release, this.customHttpFeed()), release.version);
      if (ok) return this.status;
      // A patch that fails verification is never applied; fall back to the installer if possible.
      if (this.lastRejection) {
        this.method = chooseUpdateMethod(
          { assets: release.assets.filter((a) => a !== 'live-patch.json') },
          {
            platform: process.platform,
            isAppImage: Boolean(process.env.APPIMAGE),
            isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_DIR),
            installerSecure: isInstallerSecure(),
            installerVersion: app.getVersion(),
          }
        );
        if (this.method !== 'installer' || !app.isPackaged) {
          return this.setStatus({
            state: 'error',
            message: 'The update couldn’t be verified, so it wasn’t installed.',
            error: this.lastRejection,
          });
        }
      } else {
        return this.setStatus({ state: 'error', message: 'Download failed. Please try again.' });
      }
    }

    // Full installer via electron-updater (GitHub provider), downloaded in the app.
    try {
      const { owner, repo } = this.repo();
      autoUpdater.setFeedURL({ provider: 'github', owner, repo });
      this.setStatus({ state: 'downloading', progress: 0, method: 'installer', message: `Preparing Nebulore ${release.version}…` });
      const res = await autoUpdater.checkForUpdates();
      if (!res?.updateInfo || compareVersions(res.updateInfo.version, getRunningAppVersion()) <= 0) {
        return this.setStatus({ state: 'error', message: 'This update isn’t available for your system yet.' });
      }
      await autoUpdater.downloadUpdate();
      return this.setStatus({
        state: 'downloaded',
        progress: 100,
        message: `Nebulore ${release.version} is ready. Restart to finish installing.`,
      });
    } catch (err) {
      return this.setStatus({
        state: 'error',
        message: 'Download failed. Please try again.',
        error: err instanceof Error ? err.message.slice(0, 200) : String(err),
      });
    }
  }

  /** Read a response body with progress updates (and a size limit). */
  private async readWithProgress(res: Response, version: string, from: number, to: number): Promise<Buffer> {
    const total = Number(res.headers.get('content-length')) || 0;
    if (total > MAX_PATCH_BYTES) throw new Error('Update file is too large.');
    const reader = res.body?.getReader();
    if (!reader) return Buffer.from(await res.arrayBuffer());
    const chunks: Uint8Array[] = [];
    let received = 0;
    let lastPct = -1;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
      if (received > MAX_PATCH_BYTES) throw new Error('Update file is too large.');
      const pct = total ? Math.round(from + ((to - from) * received) / total) : from;
      if (pct !== lastPct) {
        lastPct = pct;
        this.setStatus({
          state: 'downloading',
          progress: pct,
          downloadedBytes: received,
          totalBytes: total || undefined,
          message: `Downloading Nebulore ${version}…`,
        });
      }
    }
    return Buffer.concat(chunks);
  }

  /**
   * Download, verify and stage a signed live patch (replaces dist/ and dist-electron/ on restart,
   * no reinstall). Verification: Ed25519 signature on the manifest → sha256 of the zip → safe
   * entry names → tree hash of the extracted files. Anything that fails is discarded.
   */
  private async applyLivePatch(baseUrl: string, expectedVersion: string): Promise<boolean> {
    this.lastRejection = null;
    try {
      this.setStatus({ state: 'downloading', progress: 2, method: 'patch', message: `Downloading Nebulore ${expectedVersion}…` });
      const manifestResp = await fetchWithTimeout(`${baseUrl}/live-patch.json`);
      if (!manifestResp.ok) return false;
      const manifest = (await manifestResp.json()) as LivePatchManifest;
      if (!manifest?.version || !manifest?.file) return false;
      if (compareSemver(manifest.version, getRunningAppVersion()) <= 0) return false;

      // SECURITY: authenticate BEFORE downloading/extracting anything.
      if (!verifyPatchPayload(manifest, manifest.signature)) {
        this.lastRejection = `Live patch v${manifest.version} rejected: missing or invalid signature.`;
        return false;
      }
      if (!/^[\w.\-]+\.zip$/.test(manifest.file)) return false;

      const zipResp = await net.fetch(`${baseUrl}/${encodeURIComponent(manifest.file)}`);
      if (!zipResp.ok) return false;
      const zipBuf = await this.readWithProgress(zipResp, manifest.version, 5, 85);

      const actualHash = crypto.createHash('sha256').update(zipBuf).digest('hex');
      if (actualHash.toLowerCase() !== manifest.sha256.toLowerCase()) {
        this.lastRejection = `Live patch v${manifest.version} rejected: checksum mismatch.`;
        return false;
      }

      this.setStatus({ state: 'downloading', progress: 90, message: `Installing Nebulore ${manifest.version}…` });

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
            payload: { version: manifest.version, file: manifest.file, sha256: manifest.sha256, treeHash: manifest.treeHash },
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
        message: `Nebulore ${manifest.version} is ready. Restart to finish (no reinstall needed).`,
      });
      return true;
    } catch {
      return false;
    }
  }

  /** Open the release page in the browser (only pages of the configured repository). */
  openReleasePage(): void {
    const { owner, repo } = this.repo();
    const url = this.release?.url || `https://github.com/${owner}/${repo}/releases/latest`;
    if (isTrustedReleaseUrl(url, owner, repo)) void shell.openExternal(url);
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
