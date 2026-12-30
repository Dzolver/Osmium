/** Collaborators older than this are refused. 0.12 brings protocol v2 (signed identity, no token on the wire). */
export const MIN_SYNC_APP_VERSION = '0.12.0';
/** v2 (0.12): challenge-response handshake, per-connection keys, numbered frames. */
export const SYNC_PROTOCOL_VERSION = 2;

export interface ParsedSyncInvite {
  wsUrl: string;
  vaultId: string;
  vaultName: string;
  sessionToken: string;
  secretKeyBase64: string;
  minAppVersion: string;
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

export function computeProfileInitials(displayName: string): string {
  const parts = displayName
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'NBL';
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function buildSyncShareUrl(params: ParsedSyncInvite): string {
  const url = new URL('osmium://sync');
  url.searchParams.set('v', String(SYNC_PROTOCOL_VERSION));
  url.searchParams.set('min', params.minAppVersion);
  url.searchParams.set('vault', params.vaultId);
  url.searchParams.set('name', params.vaultName);
  url.searchParams.set('ws', params.wsUrl);
  url.searchParams.set('token', params.sessionToken);
  url.searchParams.set('key', params.secretKeyBase64);
  return url.toString();
}

export function parseSyncShareUrl(rawInput: string): ParsedSyncInvite | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  try {
    const normalized = trimmed.startsWith('osmium://')
      ? trimmed
      : trimmed.startsWith('sync?')
        ? `osmium://${trimmed}`
        : trimmed;
    const url = new URL(normalized);
    if (url.protocol !== 'osmium:' || url.hostname !== 'sync') {
      return null;
    }
    const wsUrl = url.searchParams.get('ws') || '';
    const vaultId = url.searchParams.get('vault') || '';
    const vaultName = url.searchParams.get('name') || 'Shared Vault';
    const sessionToken = url.searchParams.get('token') || '';
    const secretKeyBase64 = url.searchParams.get('key') || '';
    const minAppVersion = url.searchParams.get('min') || MIN_SYNC_APP_VERSION;
    if (!wsUrl || !vaultId || !sessionToken || !secretKeyBase64) {
      return null;
    }
    const parsedWs = new URL(wsUrl);
    if (parsedWs.protocol !== 'ws:' && parsedWs.protocol !== 'wss:') {
      return null;
    }
    return {
      wsUrl,
      vaultId,
      vaultName,
      sessionToken,
      secretKeyBase64,
      minAppVersion,
    };
  } catch {
    return null;
  }
}

function globToRegex(glob: string): RegExp {
  const escaped = glob
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '___DOUBLE_STAR___')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/___DOUBLE_STAR___/g, '.*');
  return new RegExp(`^${escaped}(?:/.*)?$`, 'i');
}

export function isPathExcluded(
  relPath: string,
  excludePatterns: string[] | undefined
): boolean {
  if (!excludePatterns || excludePatterns.length === 0) return false;
  const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!norm) return false;
  for (const rawPattern of excludePatterns) {
    const pattern = rawPattern.trim();
    if (!pattern) continue;
    const re = globToRegex(pattern);
    if (re.test(norm)) return true;
    // Also match basename if pattern has no slash (e.g. "*.tmp" or "secret.md")
    if (!pattern.includes('/')) {
      const base = norm.split('/').pop() || norm;
      if (globToRegex(pattern).test(base)) return true;
    }
  }
  return false;
}

export function checkRangesOverlap(aFrom: number, aTo: number, bFrom: number, bTo: number): boolean {
  const minA = Math.min(aFrom, aTo);
  const maxA = Math.max(aFrom, aTo);
  const minB = Math.min(bFrom, bTo);
  const maxB = Math.max(bFrom, bTo);
  if (minA === maxA) {
    // Cursor insertion inside strict interior or start/end of lock: block if strictly inside [minB, maxB]
    return minA > minB && minA < maxB;
  }
  return minA < maxB && maxA > minB;
}
