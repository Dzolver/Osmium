import {
  GITHUB_RAW_UPDATES_URL,
  GITHUB_RELEASES_DOWNLOAD_URL,
  GITHUB_REPO_NAME,
  GITHUB_REPO_OWNER,
} from './constants';

export interface ExpandedUpdateFeeds {
  httpPatchUrls: string[];
  githubRepo: { owner: string; repo: string } | null;
}

export function parseGitHubRepoUrl(rawUrl: string): { owner: string; repo: string } | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.hostname.toLowerCase() !== 'github.com') return null;
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length < 2) return null;
    const owner = segments[0];
    const repo = segments[1].replace(/\.git$/i, '');
    if (!owner || !repo) return null;
    // Do not treat explicit releases/download asset URLs as repo root
    if (segments.includes('releases') && segments.includes('download')) {
      return null;
    }
    return { owner, repo };
  } catch {
    return null;
  }
}

export function expandUpdateFeedUrls(configuredFeed: string): ExpandedUpdateFeeds {
  const trimmed = configuredFeed.trim();
  if (!trimmed) {
    return {
      httpPatchUrls: [GITHUB_RELEASES_DOWNLOAD_URL, GITHUB_RAW_UPDATES_URL],
      githubRepo: { owner: GITHUB_REPO_OWNER, repo: GITHUB_REPO_NAME },
    };
  }

  if (/^https?:\/\//i.test(trimmed)) {
    const gh = parseGitHubRepoUrl(trimmed);
    if (gh) {
      return {
        httpPatchUrls: [
          `https://github.com/${gh.owner}/${gh.repo}/releases/latest/download`,
          `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/main/updates`,
        ],
        githubRepo: gh,
      };
    }
    return {
      httpPatchUrls: [trimmed.replace(/\/$/, '')],
      githubRepo: null,
    };
  }

  // Local folder path will be handled separately by UpdaterService local HTTP server
  return {
    httpPatchUrls: [],
    githubRepo: null,
  };
}
