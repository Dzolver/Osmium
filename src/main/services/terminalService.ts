/**
 * Built-in terminal sessions (node-pty), always starting in the open vault's folder.
 *
 * Security notes:
 *  - Only the Nebulore window can create/drive terminals (IPC goes through secureHandle).
 *  - The working directory is decided here (the open vault), never by the renderer.
 *  - Terminals are NOT reachable from the Claude (MCP) plugin.
 */
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IPty } from 'node-pty';

export interface TerminalInfo {
  id: string;
  shell: string;
  cwd: string;
  title: string;
}

type Send = (channel: string, payload: unknown) => void;

const MAX_SESSIONS = 8;
const MAX_WRITE = 64 * 1024;

function onPath(exe: string): boolean {
  const dirs = (process.env.PATH || '').split(path.delimiter);
  return dirs.some((d) => d && fsSync.existsSync(path.join(d, exe)));
}

export function defaultShell(): { file: string; args: string[]; title: string } {
  if (process.platform === 'win32') {
    if (onPath('pwsh.exe')) return { file: 'pwsh.exe', args: ['-NoLogo'], title: 'PowerShell' };
    return { file: 'powershell.exe', args: ['-NoLogo'], title: 'PowerShell' };
  }
  const shell = process.env.SHELL && fsSync.existsSync(process.env.SHELL) ? process.env.SHELL : '/bin/bash';
  return { file: shell, args: ['-l'], title: path.basename(shell) };
}

export class TerminalService {
  private sessions = new Map<string, IPty>();
  private pending = new Map<string, string>();
  private flushTimer: NodeJS.Timeout | null = null;
  private pty: typeof import('node-pty') | null = null;

  constructor(private readonly send: Send) {}

  private loadPty(): typeof import('node-pty') {
    if (!this.pty) {
      // Loaded lazily so a missing native module never prevents Nebulore from starting.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      this.pty = require('node-pty') as typeof import('node-pty');
    }
    return this.pty;
  }

  /** Coalesce output into ~60 fps batches so heavy output doesn't flood IPC. */
  private queue(id: string, data: string) {
    this.pending.set(id, (this.pending.get(id) ?? '') + data);
    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        for (const [sid, chunk] of this.pending) this.send('osmium:terminalData', { id: sid, data: chunk });
        this.pending.clear();
      }, 16);
    }
  }

  create(vaultPath: string | null, cols: number, rows: number): TerminalInfo {
    if (this.sessions.size >= MAX_SESSIONS) {
      throw new Error(`Too many terminals open (max ${MAX_SESSIONS}). Close one first.`);
    }
    const cwd =
      vaultPath && fsSync.existsSync(vaultPath) && fsSync.statSync(vaultPath).isDirectory() ? vaultPath : os.homedir();
    const { file, args, title } = defaultShell();
    const pty = this.loadPty();
    const term = pty.spawn(file, args, {
      name: 'xterm-256color',
      cols: clampInt(cols, 20, 500, 100),
      rows: clampInt(rows, 5, 300, 24),
      cwd,
      env: { ...process.env, TERM_PROGRAM: 'Nebulore', COLORTERM: 'truecolor' } as Record<string, string>,
      ...(process.platform === 'win32' ? { useConpty: true } : {}),
    });
    const id = crypto.randomUUID();
    this.sessions.set(id, term);
    term.onData((data) => this.queue(id, data));
    term.onExit(({ exitCode }) => {
      this.sessions.delete(id);
      this.send('osmium:terminalExit', { id, exitCode });
    });
    return { id, shell: file, cwd, title };
  }

  write(id: string, data: string) {
    if (typeof data !== 'string') return;
    this.sessions.get(id)?.write(data.length > MAX_WRITE ? data.slice(0, MAX_WRITE) : data);
  }

  resize(id: string, cols: number, rows: number) {
    try {
      this.sessions.get(id)?.resize(clampInt(cols, 20, 500, 100), clampInt(rows, 5, 300, 24));
    } catch {
      // resizing an exiting pty can throw; ignore
    }
  }

  kill(id: string) {
    const t = this.sessions.get(id);
    if (!t) return;
    this.sessions.delete(id);
    try {
      t.kill();
    } catch {
      // already gone
    }
  }

  killAll() {
    for (const id of [...this.sessions.keys()]) this.kill(id);
  }
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : fallback;
  return Math.min(max, Math.max(min, n));
}
