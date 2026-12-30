/**
 * osmium-mcp-shim — stdio ⇄ Nebulore bridge for MCP clients (Claude Desktop, Claude Code, …).
 *
 * The MCP client launches this script with `node`. It:
 *   1. reads ~/.osmium/mcp-endpoint.json (written by Nebulore when the Claude plugin is enabled),
 *   2. launches Nebulore if it isn't running (and the endpoint file says where it lives),
 *   3. connects to Nebulore's private local pipe/socket and authenticates with the token,
 *   4. relays newline-delimited JSON-RPC between stdio and Nebulore untouched.
 * If Nebulore can't be reached it answers MCP itself with a single `osmium_status` tool that
 * explains what to do, instead of failing silently.
 *
 * Dependency-free on purpose (node built-ins only) — it's bundled into a .mcpb and copied to
 * ~/.osmium, and must run on whatever Node the MCP client ships.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const SHIM_VERSION = '1.0.0';
const endpointPath =
  process.env.OSMIUM_MCP_ENDPOINT || path.join(os.homedir(), '.osmium', 'mcp-endpoint.json');
const LAUNCH_WAIT_MS = Number(process.env.OSMIUM_MCP_LAUNCH_WAIT_MS || 45_000);

interface Endpoint {
  pipe: string;
  token: string;
  exePath?: string;
  exeArgs?: string[];
  appVersion?: string;
}

function log(msg: string): void {
  // stderr is shown in the MCP client's logs; stdout is reserved for protocol traffic.
  process.stderr.write(`[osmium-mcp-shim] ${msg}\n`);
}

function readEndpoint(): Endpoint | null {
  try {
    const raw = JSON.parse(fs.readFileSync(endpointPath, 'utf-8')) as Partial<Endpoint>;
    if (typeof raw.pipe === 'string' && typeof raw.token === 'string') return raw as Endpoint;
  } catch {
    // missing or unreadable
  }
  return null;
}

/** Remembers the Nebulore executable even after the endpoint file is removed on quit. */
function readLauncher(): { exePath: string; exeArgs: string[] } | null {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(path.dirname(endpointPath), 'mcp-launcher.json'), 'utf-8'));
    if (typeof raw.exePath === 'string' && fs.existsSync(raw.exePath)) {
      return { exePath: raw.exePath, exeArgs: Array.isArray(raw.exeArgs) ? raw.exeArgs : [] };
    }
  } catch {
    // none
  }
  return null;
}

function tryConnect(ep: Endpoint): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const sock = net.connect(ep.pipe);
    let buf = '';
    const timer = setTimeout(() => {
      sock.destroy();
      reject(new Error('Timed out authenticating with Nebulore'));
    }, 8_000);
    sock.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    sock.once('connect', () => {
      sock.write(
        `${JSON.stringify({ type: 'osmium-mcp-hello', token: ep.token, client: `osmium-mcp-shim/${SHIM_VERSION}` })}\n`
      );
    });
    const onData = (chunk: Buffer) => {
      buf += chunk.toString('utf-8');
      const nl = buf.indexOf('\n');
      if (nl === -1) return;
      sock.off('data', onData);
      clearTimeout(timer);
      const line = buf.slice(0, nl);
      const rest = buf.slice(nl + 1);
      try {
        const msg = JSON.parse(line);
        if (msg.type === 'osmium-mcp-ready') {
          sock.pause();
          if (rest) sock.unshift(Buffer.from(rest, 'utf-8'));
          resolve(sock);
          return;
        }
        reject(new Error(msg.message || 'Nebulore refused the connection'));
      } catch {
        reject(new Error('Unexpected handshake from Nebulore'));
      }
      sock.destroy();
    };
    sock.on('data', onData);
  });
}

async function connectWithLaunch(): Promise<net.Socket> {
  const first = readEndpoint();
  if (first) {
    try {
      return await tryConnect(first);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ECONNREFUSED' && code !== 'EPIPE') throw err;
    }
  }
  const launcher = first?.exePath ? { exePath: first.exePath, exeArgs: first.exeArgs ?? [] } : readLauncher();
  if (!launcher || process.env.OSMIUM_MCP_NO_LAUNCH === '1') {
    throw new Error('Nebulore is not running, or the Claude plugin is turned off in Nebulore (Settings → Plugins).');
  }
  log(`Starting Nebulore: ${launcher.exePath}`);
  const child = spawn(launcher.exePath, launcher.exeArgs, { detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();
  const deadline = Date.now() + LAUNCH_WAIT_MS;
  let lastErr: unknown = null;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 750));
    const ep = readEndpoint();
    if (!ep) continue;
    try {
      return await tryConnect(ep);
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(
    `Nebulore started but its Claude bridge didn't come up${lastErr ? ` (${(lastErr as Error).message})` : ''}. ` +
      'Make sure the Claude plugin is enabled in Nebulore → Settings → Plugins.'
  );
}

/** Minimal MCP server used only when Nebulore is unreachable, so Claude can tell the user why. */
function serveOfflineStatus(reason: string): void {
  let buf = '';
  const send = (obj: unknown) => process.stdout.write(`${JSON.stringify(obj)}\n`);
  process.stdin.setEncoding('utf-8');
  process.stdin.on('data', (chunk: string) => {
    buf += chunk;
    let nl: number;
    while ((nl = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      let msg: { id?: unknown; method?: string; params?: { protocolVersion?: string } };
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (msg.id === undefined) continue; // notification
      switch (msg.method) {
        case 'initialize':
          send({
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              protocolVersion: msg.params?.protocolVersion ?? '2025-06-18',
              capabilities: { tools: {} },
              serverInfo: { name: 'osmium', version: SHIM_VERSION },
              instructions: `Nebulore is not reachable: ${reason}`,
            },
          });
          break;
        case 'ping':
          send({ jsonrpc: '2.0', id: msg.id, result: {} });
          break;
        case 'tools/list':
          send({
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              tools: [
                {
                  name: 'osmium_status',
                  description: 'Explains why Nebulore tools are unavailable right now.',
                  inputSchema: { type: 'object', properties: {} },
                },
              ],
            },
          });
          break;
        case 'tools/call':
          send({
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: `Nebulore is not reachable: ${reason}\nAsk the user to open Nebulore and turn on Settings → Plugins → Claude, then reconnect this server.`,
                },
              ],
            },
          });
          break;
        default:
          send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not available while Nebulore is offline' } });
      }
    }
  });
}

async function main(): Promise<void> {
  let sock: net.Socket;
  try {
    sock = await connectWithLaunch();
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    log(reason);
    serveOfflineStatus(reason);
    return;
  }
  log('Connected to Nebulore.');
  sock.on('error', (err) => {
    log(`Connection error: ${err.message}`);
    process.exit(1);
  });
  sock.on('close', () => process.exit(0));
  process.stdin.on('end', () => sock.end());
  process.stdin.pipe(sock);
  sock.pipe(process.stdout);
  sock.resume();
}

void main();
