/**
 * Centralised Electron hardening for Nebulore.
 * See docs/SECURITY-MODEL.md for the threat model these controls address.
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  app,
  dialog,
  ipcMain,
  safeStorage,
  session,
  shell,
  type BrowserWindow,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron';

/** Renderer origins allowed to talk to the privileged IPC API. */
function trustedRendererUrlPrefixes(): string[] {
  const appRoot = process.env.OSMIUM_APP_ROOT || path.resolve(__dirname, '..');
  const prefixes = [pathToFileURL(path.join(appRoot, 'dist')).toString() + '/'];
  const dev = process.env.VITE_DEV_SERVER_URL;
  if (dev && !app.isPackaged) prefixes.push(dev.endsWith('/') ? dev : `${dev}/`);
  return prefixes;
}

/** Normalise file:// URLs so drive-letter case / percent-encoding differences can't cause mismatches. */
function normalizeAppUrl(raw: string): string {
  let u = raw.split('#')[0].split('?')[0];
  try {
    u = decodeURI(u);
  } catch {
    // keep as-is
  }
  u = u.replace(/\\/g, '/');
  return process.platform === 'win32' || process.platform === 'darwin' ? u.toLowerCase() : u;
}

export function isAppUrl(url: string): boolean {
  const target = normalizeAppUrl(url);
  return trustedRendererUrlPrefixes().some((p) => {
    const prefix = normalizeAppUrl(p);
    return target === prefix.slice(0, -1) || target.startsWith(prefix);
  });
}

export function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame;
  if (!frame) return false;
  // Only the top-level app document — never a sub-frame (none should exist, CSP frame-src 'none').
  if (frame.parent) return false;
  return isAppUrl(frame.url);
}

const internalHandlers = new Map<string, (event: IpcMainInvokeEvent, ...args: any[]) => any>();

/**
 * Invoke a privileged handler from the main process itself (used by the MCP bridge so Claude's
 * operations run through exactly the same code — including sync propagation — as the UI's).
 */
export async function invokeInternal<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
  const fn = internalHandlers.get(channel);
  if (!fn) throw new Error(`No handler for ${channel}`);
  return (await fn({ senderFrame: null } as unknown as IpcMainInvokeEvent, ...args)) as T;
}

/** Applied to every result sent back to the window (not to internal calls). */
let ipcResultTransform: ((value: unknown) => unknown) | null = null;

/** Turn results into what the window should receive (e.g. vault snapshots as deltas). */
export function setIpcResultTransform(fn: (value: unknown) => unknown): void {
  ipcResultTransform = fn;
}

export function secureHandle(
  channel: string,
  listener: (event: IpcMainInvokeEvent, ...args: any[]) => any
): void {
  internalHandlers.set(channel, listener);
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedSender(event)) {
      throw new Error(`Blocked IPC "${channel}" from untrusted frame`);
    }
    const result = listener(event, ...args);
    const t = ipcResultTransform;
    if (!t) return result;
    // Transform as the reply is sent, so replies reach the window in the order they're made.
    return result && typeof (result as Promise<unknown>).then === 'function'
      ? (result as Promise<unknown>).then((v) => t(v))
      : t(result);
  });
}

export function isSafeExternalUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:';
  } catch {
    return false;
  }
}

/** Blocks navigation away from the app, popups, <webview>, and unexpected permission prompts. */
export function installWebContentsGuards(): void {
  app.on('web-contents-created', (_e, contents: WebContents) => {
    contents.setWindowOpenHandler(({ url }) => {
      if (isSafeExternalUrl(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
    contents.on('will-navigate', (event, url) => {
      if (!isAppUrl(url)) {
        event.preventDefault();
        if (isSafeExternalUrl(url)) void shell.openExternal(url);
      }
    });
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });

  app.whenReady().then(() => {
    const ses = session.defaultSession;
    // Microphone (offline dictation) and clipboard writes are the only capabilities Nebulore uses.
    const allowed = new Set(['media', 'clipboard-sanitized-write']);
    ses.setPermissionRequestHandler((_wc, permission, callback, details) => {
      if (permission === 'media') {
        const types = (details as { mediaTypes?: string[] }).mediaTypes ?? [];
        callback(types.every((t) => t === 'audio'));
        return;
      }
      callback(allowed.has(permission));
    });
    ses.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));
  });
}

/**
 * Changing the update feed means "download and RUN code from this location". The renderer can
 * request it, but only an explicit click in a native dialog (unreachable from page script) applies it.
 */
export async function confirmUpdateFeedChange(
  win: BrowserWindow | null,
  nextFeed: string
): Promise<boolean> {
  const trimmed = nextFeed.trim();
  if (!trimmed) return true; // Resetting to the official GitHub feed is always allowed.
  if (!/^https:\/\/[^\s]+$/i.test(trimmed)) {
    return false; // Only https:// sources (a GitHub repository or a folder with live-patch.json).
  }
  const opts = {
    type: 'warning' as const,
    buttons: ['Cancel', 'Use this update source'],
    defaultId: 0,
    cancelId: 0,
    title: 'Change update source?',
    message: 'Change where Nebulore downloads updates from?',
    detail:
      `New source:\n${trimmed}\n\nUpdates are programs that run on this computer. Only continue if you ` +
      `trust this source. Nebulore will still refuse any update that isn't signed by the official ` +
      `Nebulore release key.`,
  };
  const res = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
  return res.response === 1;
}

// ---- Secrets at rest (OS keychain / DPAPI via Electron safeStorage) ----

const ENC_PREFIX = 'enc:v1:';

export function protectSecret(plain: string | undefined): string | undefined {
  if (!plain) return plain;
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return ENC_PREFIX + safeStorage.encryptString(plain).toString('base64');
    }
  } catch {
    // fall through: keep plaintext rather than lose the user's identity key
  }
  return plain;
}

export function unprotectSecret(stored: string | undefined): string | undefined {
  if (!stored || !stored.startsWith(ENC_PREFIX)) return stored;
  try {
    return safeStorage.decryptString(Buffer.from(stored.slice(ENC_PREFIX.length), 'base64'));
  } catch {
    return undefined;
  }
}
