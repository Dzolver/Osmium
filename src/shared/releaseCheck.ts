/**
 * Pure helpers for "Check for updates": reading a GitHub release, deciding how this install can
 * update to it, and pulling readable highlights out of the release notes. No Electron imports, so
 * this is unit-tested directly.
 */

export interface ReleaseInfo {
  tag: string;
  version: string;
  name: string;
  url: string;
  publishedAt?: string;
  assets: string[];
  highlights: string[];
}

/** How an update gets installed. */
export type UpdateMethod = 'patch' | 'installer' | 'manual';

export interface InstallContext {
  platform: NodeJS.Platform | string;
  /** Running from an AppImage (electron-updater can replace it in place). */
  isAppImage: boolean;
  /** The Windows portable .exe (can't update itself). */
  isPortable: boolean;
  /** The installed shell is new enough to verify signed live patches. */
  installerSecure: boolean;
  /** The Mac app carries an Apple Developer ID signature (needed to replace itself). */
  macSigned?: boolean;
  /** Version of the installed app shell (not counting live patches). */
  installerVersion: string;
}

export function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va !== vb) return va > vb ? 1 : -1;
  }
  return 0;
}

const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)$/;

/** Parse the GitHub REST "latest release" response. Returns null for drafts/prereleases/garbage. */
export function parseGitHubRelease(json: unknown): ReleaseInfo | null {
  if (!json || typeof json !== 'object') return null;
  const r = json as Record<string, unknown>;
  if (r.draft === true || r.prerelease === true) return null;
  const tag = typeof r.tag_name === 'string' ? r.tag_name.trim() : '';
  if (!SEMVER.test(tag)) return null;
  const assets = Array.isArray(r.assets)
    ? r.assets
        .map((a) => (a && typeof a === 'object' && typeof (a as { name?: unknown }).name === 'string' ? (a as { name: string }).name : ''))
        .filter(Boolean)
    : [];
  return {
    tag,
    version: tag.replace(/^v/i, ''),
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 120) : `Nebulore ${tag}`,
    url: typeof r.html_url === 'string' ? r.html_url : '',
    publishedAt: typeof r.published_at === 'string' ? r.published_at : undefined,
    assets,
    highlights: extractHighlights(typeof r.body === 'string' ? r.body : ''),
  };
}

/**
 * Bullet points from the "What's new" section of Nebulore's release notes, as plain text
 * ("Title — description"). Markdown, links and HTML are stripped; at most 8 items of 280 chars.
 */
export function extractHighlights(body: string): string[] {
  const lines = body.replace(/\r/g, '').split('\n');
  let inSection = false;
  const out: string[] = [];
  for (const line of lines) {
    if (/^#{1,3}\s/.test(line)) {
      inSection = /what.?s new/i.test(line);
      continue;
    }
    if (!inSection) continue;
    const m = /^\s*[-*]\s+(.*)$/.exec(line);
    if (!m) continue;
    const text = m[1]
      .replace(/<[^>]*>/g, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\*\*|__|(?<![\w])[*_](?=\S)|(?<=\S)[*_](?![\w])/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) out.push(text.length > 280 ? `${text.slice(0, 277)}…` : text);
    if (out.length >= 8) break;
  }
  return out;
}

/** The update-metadata file electron-updater needs for this platform. */
export function installerMetadataFor(platform: string): string | null {
  if (platform === 'win32') return 'latest.yml';
  if (platform === 'darwin') return 'latest-mac.yml';
  if (platform === 'linux') return 'latest-linux.yml';
  return null;
}

/**
 * Decide how this install can update to `release`:
 *  - patch: a signed live patch is attached and this install can verify it (fast, no reinstall)
 *  - installer: download the full installer in the app (Windows setup, AppImage)
 *  - manual: open the release page (Mac, portable exe, .deb, or no build for this platform yet).
 *    macOS only lets an app replace itself when it is signed with an Apple Developer ID, which
 *    Nebulore isn't, so a Mac update is downloaded and dragged into Applications.
 * `minInstallerVersion` comes from the release's live-patch.json when known.
 */
export function chooseUpdateMethod(
  release: Pick<ReleaseInfo, 'assets'>,
  ctx: InstallContext,
  minInstallerVersion?: string
): UpdateMethod {
  const hasPatch = release.assets.includes('live-patch.json');
  const patchFits = !minInstallerVersion || compareVersions(ctx.installerVersion, minInstallerVersion) >= 0;
  if (hasPatch && ctx.installerSecure && patchFits) return 'patch';

  const meta = installerMetadataFor(ctx.platform);
  const canSelfInstall =
    (ctx.platform === 'win32' && !ctx.isPortable) ||
    (ctx.platform === 'darwin' && ctx.macSigned === true) ||
    (ctx.platform === 'linux' && ctx.isAppImage);
  if (meta && canSelfInstall && release.assets.includes(meta)) return 'installer';
  return 'manual';
}

/** Only ever open release pages of the configured repository. */
export function isTrustedReleaseUrl(url: string, owner: string, repo: string): boolean {
  try {
    const u = new URL(url);
    return (
      u.protocol === 'https:' &&
      u.hostname === 'github.com' &&
      u.pathname.toLowerCase().startsWith(`/${owner}/${repo}/releases`.toLowerCase())
    );
  } catch {
    return false;
  }
}
