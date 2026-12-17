import fs from 'node:fs/promises';
import path from 'node:path';
import type { SyncLogEntry, SyncLogEventType, SyncLogSnapshot } from '../../shared/types';

function formatStamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(
    d.getMinutes()
  )}${p(d.getSeconds())}`;
}

export function formatSyncLogLine(entry: SyncLogEntry): string {
  const ts = new Date(entry.timestamp).toISOString();
  const actor = entry.actorName ? ` [${entry.actorName}${entry.role ? `:${entry.role}` : ''}]` : '';
  const note = entry.notePath ? ` note="${entry.notePath}"` : '';
  const rev = entry.rev !== undefined ? ` rev=${entry.rev}` : '';
  const lens =
    entry.beforeLen !== undefined && entry.afterLen !== undefined
      ? ` len=${entry.beforeLen}->${entry.afterLen}`
      : '';
  const bytes = entry.bytes !== undefined ? ` bytes=${entry.bytes}` : '';
  const summary = entry.summary ? ` | ${entry.summary}` : '';
  const detail = entry.detail ? ` — ${entry.detail}` : '';
  return `[${ts}] ${entry.event}${actor}${note}${rev}${lens}${bytes}${summary}${detail}`;
}

export class SyncLogService {
  private userDataDir: string;
  private vaultRoot: string | null = null;
  private archivePath: string | null = null;
  private entries: SyncLogEntry[] = [];
  private writeChain: Promise<void> = Promise.resolve();

  constructor(userDataDir: string) {
    this.userDataDir = userDataDir;
  }

  private getUserDataLogPath(): string {
    return path.join(this.userDataDir, 'logs', 'sync-last-session.log');
  }

  private getVaultLogsDir(root: string): string {
    return path.join(root, '.osmium', 'sync-logs');
  }

  private getVaultLastLogPath(root: string): string {
    return path.join(this.getVaultLogsDir(root), 'last-session.log');
  }

  private enqueueWrite(task: () => Promise<void>): void {
    this.writeChain = this.writeChain.then(task).catch(() => {});
  }

  startSession(params: {
    vaultRoot?: string | null;
    role: 'master' | 'collaborator';
    sessionId?: string | null;
    actorName: string;
    actorId?: string;
    detail?: string;
  }): void {
    this.entries = [];
    this.vaultRoot = params.vaultRoot ?? null;
    const stamp = formatStamp();
    this.archivePath = this.vaultRoot
      ? path.join(this.getVaultLogsDir(this.vaultRoot), `session-${stamp}.log`)
      : null;

    const headerEntry: SyncLogEntry = {
      timestamp: Date.now(),
      event: 'SESSION_START',
      role: params.role,
      actorId: params.actorId,
      actorName: params.actorName,
      detail: params.detail || `Session ${params.sessionId ?? 'pending'} started`,
    };
    this.entries.push(headerEntry);
    const initialLine = formatSyncLogLine(headerEntry) + '\n';

    this.enqueueWrite(async () => {
      const userLog = this.getUserDataLogPath();
      await fs.mkdir(path.dirname(userLog), { recursive: true });
      await fs.writeFile(userLog, initialLine, 'utf-8');

      if (this.vaultRoot) {
        const lastLog = this.getVaultLastLogPath(this.vaultRoot);
        await fs.mkdir(path.dirname(lastLog), { recursive: true });
        await fs.writeFile(lastLog, initialLine, 'utf-8');
        if (this.archivePath) {
          await fs.writeFile(this.archivePath, initialLine, 'utf-8');
        }
      }
    });
  }

  attachVaultRoot(vaultRoot: string): void {
    this.vaultRoot = vaultRoot;
    if (!this.archivePath) {
      this.archivePath = path.join(
        this.getVaultLogsDir(vaultRoot),
        `session-${formatStamp()}.log`
      );
    }
    const snapshotText =
      this.entries.map(formatSyncLogLine).join('\n') + (this.entries.length ? '\n' : '');
    const archiveTarget = this.archivePath;
    this.enqueueWrite(async () => {
      const lastLog = this.getVaultLastLogPath(vaultRoot);
      await fs.mkdir(path.dirname(lastLog), { recursive: true });
      await fs.writeFile(lastLog, snapshotText, 'utf-8');
      if (archiveTarget) {
        await fs.writeFile(archiveTarget, snapshotText, 'utf-8');
      }
    });
  }

  log(
    event: SyncLogEventType,
    fields?: Omit<SyncLogEntry, 'timestamp' | 'event'>
  ): void {
    const entry: SyncLogEntry = {
      timestamp: Date.now(),
      event,
      ...fields,
    };
    this.entries.push(entry);
    if (this.entries.length > 2000) {
      this.entries = this.entries.slice(-1500);
    }
    const line = formatSyncLogLine(entry) + '\n';
    const rootSnapshot = this.vaultRoot;
    const archiveTarget = this.archivePath;

    this.enqueueWrite(async () => {
      const userLog = this.getUserDataLogPath();
      await fs.mkdir(path.dirname(userLog), { recursive: true });
      await fs.appendFile(userLog, line, 'utf-8');

      if (rootSnapshot) {
        const lastLog = this.getVaultLastLogPath(rootSnapshot);
        await fs.mkdir(path.dirname(lastLog), { recursive: true });
        await fs.appendFile(lastLog, line, 'utf-8');
        if (archiveTarget) {
          await fs.appendFile(archiveTarget, line, 'utf-8');
        }
      }
    });
  }

  async flush(): Promise<void> {
    await this.writeChain;
  }

  async getLastSessionLog(explicitVaultRoot?: string | null): Promise<SyncLogSnapshot> {
    await this.flush();
    const targetRoot = explicitVaultRoot || this.vaultRoot;
    const candidates = [
      targetRoot ? this.getVaultLastLogPath(targetRoot) : null,
      this.getUserDataLogPath(),
    ].filter((p): p is string => Boolean(p));

    for (const filePath of candidates) {
      try {
        const text = await fs.readFile(filePath, 'utf-8');
        return {
          logPath: filePath,
          logsDir: path.dirname(filePath),
          text,
          lineCount: text ? text.trimEnd().split('\n').length : 0,
        };
      } catch {
        // try next
      }
    }

    const fallbackText =
      this.entries.length > 0 ? this.entries.map(formatSyncLogLine).join('\n') : '';
    const fallbackPath = targetRoot ? this.getVaultLastLogPath(targetRoot) : this.getUserDataLogPath();
    return {
      logPath: fallbackPath,
      logsDir: path.dirname(fallbackPath),
      text: fallbackText,
      lineCount: fallbackText ? fallbackText.trimEnd().split('\n').length : 0,
    };
  }

  getLogsDirectory(explicitVaultRoot?: string | null): string {
    const root = explicitVaultRoot || this.vaultRoot;
    return root ? this.getVaultLogsDir(root) : path.dirname(this.getUserDataLogPath());
  }
}
