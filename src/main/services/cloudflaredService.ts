import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

function getCloudflaredDownloadUrl(): string {
  if (process.platform === 'win32') {
    return process.arch === 'arm64'
      ? 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe'
      : 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe';
  }
  if (process.platform === 'darwin') {
    return process.arch === 'arm64'
      ? 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-arm64.tgz'
      : 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-amd64.tgz';
  }
  return process.arch === 'arm64'
    ? 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64'
    : 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64';
}

export class CloudflaredService {
  private child: ChildProcess | null = null;
  private activeUrl: string | null = null;
  private binDir: string;

  constructor(userDataDir: string) {
    this.binDir = path.join(userDataDir, 'bin');
  }

  getTunnelUrl(): string | null {
    return this.activeUrl;
  }

  private async resolveBinary(): Promise<string | null> {
    const exeName = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
    const localBin = path.join(this.binDir, exeName);
    if (fsSync.existsSync(localBin)) {
      return localBin;
    }
    try {
      const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
      const { stdout } = await execFileAsync(cmd, ['cloudflared']);
      const firstLine = stdout.split(/\r?\n/).find((l) => l.trim().length > 0);
      if (firstLine && fsSync.existsSync(firstLine.trim())) {
        return firstLine.trim();
      }
    } catch {
      // Not on PATH
    }
    return null;
  }

  private async ensureBinary(onStatus?: (phase: 'downloading-binary' | 'starting') => void): Promise<string> {
    const existing = await this.resolveBinary();
    if (existing) return existing;

    if (process.platform !== 'win32' && process.platform !== 'linux') {
      throw new Error('Automatic cloudflared download is only supported on Windows and Linux.');
    }

    onStatus?.('downloading-binary');
    await fs.mkdir(this.binDir, { recursive: true });
    const exeName = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
    const dest = path.join(this.binDir, exeName);
    const tmpDest = `${dest}.download`;

    let fetcher: typeof fetch = fetch;
    if (process.versions?.electron) {
      const electron = await import('electron');
      if (electron.net?.fetch) fetcher = electron.net.fetch as unknown as typeof fetch;
    }
    const resp = await fetcher(getCloudflaredDownloadUrl(), { redirect: 'follow' });
    if (!resp.ok) {
      throw new Error(`Failed to download cloudflared (${resp.status} ${resp.statusText})`);
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    await fs.writeFile(tmpDest, buf);
    if (process.platform !== 'win32') {
      await fs.chmod(tmpDest, 0o755);
    }
    await fs.rename(tmpDest, dest);
    return dest;
  }

  async start(
    localPort: number,
    onStatus?: (phase: 'downloading-binary' | 'starting') => void
  ): Promise<string> {
    await this.stop();
    const binPath = await this.ensureBinary(onStatus);
    onStatus?.('starting');

    return new Promise<string>((resolve, reject) => {
      let settled = false;
      const child = spawn(
        binPath,
        ['tunnel', '--url', `http://127.0.0.1:${localPort}`, '--no-autoupdate'],
        {
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        }
      );
      this.child = child;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          void this.stop();
          reject(new Error('Timed out waiting for Cloudflare Quick Tunnel URL.'));
        }
      }, 25_000);

      const handleOutput = (chunk: Buffer) => {
        const text = chunk.toString('utf-8');
        const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
        if (match && !settled) {
          settled = true;
          clearTimeout(timer);
          const wssUrl = match[0].replace(/^https:/i, 'wss:');
          this.activeUrl = wssUrl;
          resolve(wssUrl);
        }
      };

      child.stdout?.on('data', handleOutput);
      child.stderr?.on('data', handleOutput);

      child.on('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      });

      child.on('exit', (code) => {
        this.activeUrl = null;
        if (this.child === child) this.child = null;
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error(`cloudflared exited unexpectedly with code ${code ?? 'unknown'}`));
        }
      });
    });
  }

  async stop(): Promise<void> {
    this.activeUrl = null;
    if (this.child) {
      const child = this.child;
      this.child = null;
      try {
        child.kill();
      } catch {
        // Ignore already-exited
      }
    }
  }
}
