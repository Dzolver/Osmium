import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { isPackaged: true, on: vi.fn(), whenReady: () => new Promise(() => undefined) },
  dialog: {},
  ipcMain: { handle: vi.fn() },
  safeStorage: { isEncryptionAvailable: () => false },
  session: {},
  shell: { openExternal: vi.fn() },
}));

describe('renderer origin checks', () => {
  it('accepts only the Nebulore page, tolerating spaces/encoding/drive-letter case in the install path', async () => {
    // A real, platform-native install path containing a space (like "C:\Users\Byungchan Lee\...").
    const appRoot = path.join(os.tmpdir(), 'Byungchan Lee', 'Nebulore', 'resources', 'app.asar');
    process.env.OSMIUM_APP_ROOT = appRoot;
    const { isAppUrl, isTrustedSender, isSafeExternalUrl } = await import('../src/main/security');

    const pageUrl = pathToFileURL(path.join(appRoot, 'dist', 'index.html')).toString();
    expect(pageUrl).toContain('%20'); // Chromium-style encoding of the space
    expect(isAppUrl(pageUrl)).toBe(true);
    expect(isAppUrl(decodeURI(pageUrl))).toBe(true); // unencoded space
    expect(isAppUrl(`${pageUrl}#/note`)).toBe(true);
    if (process.platform === 'win32') {
      // Chromium and Node may disagree on drive-letter / path casing on Windows.
      expect(isAppUrl(pageUrl.replace(/^file:\/\/\/([A-Za-z]):/, (_m, d: string) => `file:///${d === d.toUpperCase() ? d.toLowerCase() : d.toUpperCase()}:`))).toBe(true);
    }

    const sibling = pathToFileURL(path.join(appRoot, 'dist-evil', 'index.html')).toString();
    expect(isAppUrl(sibling)).toBe(false);
    expect(isAppUrl(pathToFileURL(path.join(os.tmpdir(), 'Vault', 'note.html')).toString())).toBe(false);
    expect(isAppUrl('https://evil.example/dist/index.html')).toBe(false);

    const frame = (url: string, parent: unknown = null) => ({ senderFrame: { url, parent } }) as any;
    expect(isTrustedSender(frame(pageUrl))).toBe(true);
    expect(isTrustedSender(frame(pageUrl, {}))).toBe(false); // sub-frames are never trusted
    expect(isTrustedSender({ senderFrame: null } as any)).toBe(false);

    expect(isSafeExternalUrl('https://example.com')).toBe(true);
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeExternalUrl('file:///C:/Windows/System32/calc.exe')).toBe(false);
  });
});
