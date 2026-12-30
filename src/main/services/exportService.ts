/** Prints exports to PDF and reads the fonts they need (0.32). */
import { app, BrowserWindow, session, type Session } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { FONT_CATALOG } from '../../shared/fonts';

const MAX_HTML = 400 * 1024 * 1024;
const PRINT_TIMEOUT = 5 * 60_000;
let printSession: Session | null = null;
/** The one page that may be loaded for printing. */
let allowed = '';

/** A session of its own that keeps nothing and can't reach the network or any other file. */
function isolated(): Session {
  if (printSession) return printSession;
  printSession = session.fromPartition('osmium-print', { cache: false });
  printSession.webRequest.onBeforeRequest((details, reply) => reply({ cancel: !(details.url.startsWith('data:') || (allowed !== '' && details.url === allowed)) }));
  printSession.setPermissionRequestHandler((_wc, _p, reply) => reply(false));
  printSession.setPermissionCheckHandler(() => false);
  return printSession;
}

/** Pages left behind when Nebulore was closed in the middle of printing. */
let swept = false;
async function sweep(): Promise<void> {
  if (swept) return;
  swept = true;
  const dir = app.getPath('temp');
  const old = (await fs.readdir(dir).catch(() => [])).filter((f) => /^osmium-print-[\da-f-]{36}\.html$/.test(f));
  await Promise.all(old.map((f) => fs.rm(path.join(dir, f), { force: true }).catch(() => undefined)));
}

let queue: Promise<unknown> = Promise.resolve();
/** What is waiting or being printed, by the name the window gave it. */
const running = new Map<string, () => void>();
export function stopPrinting(name: unknown): void {
  if (typeof name === 'string') running.get(name)?.();
}

/** Prints a page of our own making. Scripts are off, and the page's policy allows only what is inside it. */
export function printPdf(html: unknown, name?: unknown): Promise<Uint8Array> {
  if (typeof html !== 'string' || !/^<!doctype html>/i.test(html)) throw new Error('Nothing to print.');
  if (html.length > MAX_HTML) throw new Error('This is too large for one PDF. Export fewer notes at a time.');
  let stop = () => undefined as void;
  const stopped = new Promise<never>((_r, fail) => (stop = () => fail(new Error('Stopped.'))));
  let over = false;
  stopped.catch(() => (over = true));
  const key = typeof name === 'string' ? name.slice(0, 64) : randomUUID();
  running.set(key, stop);
  const work = queue.then(async () => {
    if (over) return stopped;
    await sweep();
    const file = path.join(app.getPath('temp'), `osmium-print-${randomUUID()}.html`);
    await fs.writeFile(file, html, { encoding: 'utf-8', mode: 0o600 });
    const win = new BrowserWindow({
      show: false,
      width: 900,
      height: 1200,
      webPreferences: { session: isolated(), javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, spellcheck: false },
    });
    let timer: NodeJS.Timeout | undefined;
    try {
      const { pathToFileURL } = await import('node:url');
      allowed = pathToFileURL(file).toString();
      const late = new Promise<never>((_r, fail) => {
        timer = setTimeout(() => fail(new Error('Making the PDF took too long. Export fewer notes at a time.')), PRINT_TIMEOUT);
      });
      return await Promise.race([
        late,
        stopped,
        (async () => {
          await win.loadURL(allowed);
          return new Uint8Array(await win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, generateDocumentOutline: true, generateTaggedPDF: true }));
        })(),
      ]);
    } finally {
      clearTimeout(timer);
      allowed = '';
      win.destroy();
      await fs.rm(file, { force: true }).catch(() => undefined);
    }
  });
  queue = work.catch(() => undefined).finally(() => running.delete(key));
  return work;
}

/** `@font-face` rules for bundled fonts, with the font files inside. Other fonts are left to the reader's computer. */
export async function fontCss(assets: string, names: unknown): Promise<string> {
  const wanted = new Set((Array.isArray(names) ? names : []).filter((n): n is string => FONT_CATALOG.some((f) => f.family === n)));
  if (!wanted.size) return '';
  const files = (await fs.readdir(assets).catch(() => [])).filter((f) => f.endsWith('.css'));
  const out = new Set<string>();
  for (const f of files) {
    const css = await fs.readFile(path.join(assets, f), 'utf-8');
    for (const [rule] of css.matchAll(/@font-face\s*\{[^}]*\}/g)) {
      const family = /font-family:\s*["']?([^;"'}]+)/.exec(rule)?.[1].trim();
      const file = /url\(["']?(?:\.\/)?([\w.-]+\.woff2)["']?\)/.exec(rule)?.[1];
      if (!family || !wanted.has(family) || !file) continue;
      const bytes = await fs.readFile(path.join(assets, file)).catch(() => null);
      if (!bytes) continue;
      const keep = (key: string) => new RegExp(`${key}:[^;}]+`).exec(rule)?.[0] ?? '';
      out.add(`@font-face{font-family:'${family}';${[keep('font-style'), keep('font-weight'), keep('unicode-range')].filter(Boolean).join(';')};src:url(data:font/woff2;base64,${bytes.toString('base64')}) format('woff2')}`);
    }
  }
  return [...out].join('\n');
}
