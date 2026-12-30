/**
 * McpHost — exposes Nebulore's MCP server to local clients (Claude Desktop, Claude Code, …).
 *
 * Transport: a per-launch, randomly named local IPC endpoint (Windows named pipe / Unix domain
 * socket) — never a TCP port, so nothing is reachable from the network or from web pages.
 * Clients reach it through the tiny stdio shim (osmium-mcp-shim.js), which reads
 * ~/.osmium/mcp-endpoint.json (pipe name + 256-bit token, user-only file permissions),
 * authenticates with the token, then relays newline-delimited JSON-RPC verbatim.
 *
 * Why a random pipe name + token: on Windows, named pipes are visible to other local users and a
 * predictable name could be pre-created ("squatted") by another process to capture the shim's
 * connection. The unpredictable name lives only in a file in the user's home directory.
 *
 * Electron-free (node built-ins + MCP SDK) so it can be tested end-to-end.
 */
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { McpConnectedClient } from '../../shared/mcp';

export const MCP_AUTH_TIMEOUT_MS = 5_000;
export const MCP_MAX_AUTH_LINE = 4_096;
export const MCP_MAX_CLIENTS = 8;

export interface McpEndpointFile {
  version: 1;
  pipe: string;
  token: string;
  pid: number;
  /** Lets the shim launch Nebulore when it isn't running. */
  exePath?: string;
  exeArgs?: string[];
  appVersion: string;
  updatedAt: number;
}

export interface McpHostOptions {
  /** Directory for endpoint file, socket (non-Windows) and installed shim. Default ~/.osmium */
  stateDir?: string;
  appVersion: string;
  exePath?: string;
  exeArgs?: string[];
  /** Returns the current auth token (persisted & encrypted by the caller). */
  getToken: () => string;
  /** Build a fully configured MCP server for one client connection. */
  createServer: (client: { id: string; info: () => McpConnectedClient }) => McpServer;
  onClientsChanged?: (clients: McpConnectedClient[]) => void;
  /** Source path of the built shim to install into stateDir (optional). */
  shimSourcePath?: string;
}

export function defaultMcpStateDir(): string {
  return path.join(os.homedir(), '.osmium');
}

export function generateMcpToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

function tokenMatches(given: unknown, expected: string): boolean {
  if (typeof given !== 'string' || !expected) return false;
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export class McpHost {
  private server: net.Server | null = null;
  private pipePath: string | null = null;
  private sockets = new Set<net.Socket>();
  private clients = new Map<string, McpConnectedClient>();
  readonly stateDir: string;

  constructor(private readonly opts: McpHostOptions) {
    this.stateDir = opts.stateDir ?? defaultMcpStateDir();
  }

  get endpointFilePath(): string {
    return path.join(this.stateDir, 'mcp-endpoint.json');
  }

  get installedShimPath(): string {
    return path.join(this.stateDir, 'osmium-mcp-shim.js');
  }

  isRunning(): boolean {
    return !!this.server?.listening;
  }

  getEndpoint(): string | null {
    return this.pipePath;
  }

  getClients(): McpConnectedClient[] {
    return [...this.clients.values()];
  }

  private async ensureStateDir(): Promise<void> {
    await fs.mkdir(this.stateDir, { recursive: true, mode: 0o700 });
    if (process.platform !== 'win32') {
      await fs.chmod(this.stateDir, 0o700).catch(() => undefined);
    }
  }

  async start(): Promise<void> {
    if (this.isRunning()) return;
    await this.ensureStateDir();
    const nonce = crypto.randomBytes(12).toString('hex');
    this.pipePath =
      process.platform === 'win32'
        ? `\\\\.\\pipe\\osmium-mcp-${nonce}`
        : path.join(this.stateDir, `mcp-${nonce}.sock`);

    // Clean any stale sockets from crashed sessions.
    if (process.platform !== 'win32') {
      for (const f of await fs.readdir(this.stateDir).catch(() => [] as string[])) {
        if (/^mcp-[0-9a-f]+\.sock$/.test(f)) await fs.rm(path.join(this.stateDir, f), { force: true });
      }
    }

    const server = net.createServer((socket) => this.handleSocket(socket));
    server.maxConnections = MCP_MAX_CLIENTS;
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.pipePath!, () => {
        server.off('error', reject);
        resolve();
      });
    });
    if (process.platform !== 'win32') {
      await fs.chmod(this.pipePath, 0o600).catch(() => undefined);
    }
    this.server = server;
    await this.writeEndpointFile();
    await this.installShim();
  }

  async stop(): Promise<void> {
    for (const s of this.sockets) s.destroy();
    this.sockets.clear();
    this.clients.clear();
    this.opts.onClientsChanged?.([]);
    const srv = this.server;
    this.server = null;
    if (srv) await new Promise<void>((resolve) => srv.close(() => resolve()));
    if (this.pipePath && process.platform !== 'win32') {
      await fs.rm(this.pipePath, { force: true }).catch(() => undefined);
    }
    this.pipePath = null;
    // Leave the endpoint file but blank the pipe so shims know Nebulore's bridge is off.
    await fs.rm(this.endpointFilePath, { force: true }).catch(() => undefined);
  }

  /** Re-write endpoint file (e.g. after token rotation) and drop existing sessions. */
  async refreshCredentials(): Promise<void> {
    for (const s of this.sockets) s.destroy();
    if (this.isRunning()) await this.writeEndpointFile();
  }

  private async writeEndpointFile(): Promise<void> {
    const data: McpEndpointFile = {
      version: 1,
      pipe: this.pipePath!,
      token: this.opts.getToken(),
      pid: process.pid,
      exePath: this.opts.exePath,
      exeArgs: this.opts.exeArgs,
      appVersion: this.opts.appVersion,
      updatedAt: Date.now(),
    };
    const tmp = `${this.endpointFilePath}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), { encoding: 'utf-8', mode: 0o600 });
    await fs.rename(tmp, this.endpointFilePath);
    if (this.opts.exePath) {
      // Kept after quit (no secrets inside) so the shim can start Nebulore on demand.
      await fs.writeFile(
        path.join(this.stateDir, 'mcp-launcher.json'),
        JSON.stringify({ exePath: this.opts.exePath, exeArgs: this.opts.exeArgs ?? [] }, null, 2),
        { encoding: 'utf-8', mode: 0o600 }
      );
    }
  }

  private async installShim(): Promise<void> {
    const src = this.opts.shimSourcePath;
    if (!src || !fsSync.existsSync(src)) return;
    const next = await fs.readFile(src);
    const existing = await fs.readFile(this.installedShimPath).catch(() => null);
    if (!existing || !existing.equals(next)) {
      await fs.writeFile(this.installedShimPath, next, { mode: 0o600 });
    }
  }

  private handleSocket(socket: net.Socket): void {
    this.sockets.add(socket);
    socket.setNoDelay(true);
    let authed = false;
    let buf = Buffer.alloc(0);
    const id = crypto.randomUUID();

    const timer = setTimeout(() => {
      if (!authed) socket.destroy();
    }, MCP_AUTH_TIMEOUT_MS);

    const cleanup = () => {
      clearTimeout(timer);
      this.sockets.delete(socket);
      if (this.clients.delete(id)) this.opts.onClientsChanged?.(this.getClients());
    };
    socket.on('close', cleanup);
    socket.on('error', () => socket.destroy());

    const onData = (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      const nl = buf.indexOf(0x0a);
      if (nl === -1) {
        if (buf.length > MCP_MAX_AUTH_LINE) socket.destroy();
        return;
      }
      socket.off('data', onData);
      socket.pause();
      const line = buf.subarray(0, nl).toString('utf-8');
      const rest = buf.subarray(nl + 1);
      let hello: { type?: string; token?: unknown; client?: string } = {};
      try {
        hello = JSON.parse(line);
      } catch {
        // fall through to reject
      }
      if (hello.type !== 'osmium-mcp-hello' || !tokenMatches(hello.token, this.opts.getToken())) {
        socket.end(`${JSON.stringify({ type: 'osmium-mcp-error', message: 'Authentication failed. Re-install the Nebulore connector from Settings → Plugins.' })}\n`);
        return;
      }
      authed = true;
      clearTimeout(timer);
      socket.write(`${JSON.stringify({ type: 'osmium-mcp-ready' })}\n`);
      if (rest.length) socket.unshift(rest);

      const clientInfo: McpConnectedClient = {
        id,
        name: typeof hello.client === 'string' ? hello.client.slice(0, 80) : 'MCP client',
        connectedAt: Date.now(),
      };
      this.clients.set(id, clientInfo);
      this.opts.onClientsChanged?.(this.getClients());

      const mcp = this.opts.createServer({ id, info: () => clientInfo });
      // MCP's stdio framing is newline-delimited JSON — identical over a socket.
      const transport = new StdioServerTransport(socket, socket);
      mcp.server.oninitialized = () => {
        const v = mcp.server.getClientVersion();
        if (v) {
          clientInfo.name = v.name;
          clientInfo.version = v.version;
          this.opts.onClientsChanged?.(this.getClients());
        }
      };
      socket.once('close', () => {
        void mcp.close().catch(() => undefined);
      });
      void mcp.connect(transport).then(() => socket.resume());
    };
    socket.on('data', onData);
  }
}
