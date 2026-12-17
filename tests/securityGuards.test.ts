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
  it('accepts only the Osmium page, tolerating spaces/encoding in the install path', async () => {
    process.env.OSMIUM_APP_ROOT = '/home/Byungchan Lee/Osmium/resources/app.asar';
    const { isAppUrl, isTrustedSender, isSafeExternalUrl } = await import('../src/main/security');
    expect(isAppUrl('file:///home/Byungchan%20Lee/Osmium/resources/app.asar/dist/index.html')).toBe(true);
    expect(isAppUrl('file:///home/Byungchan Lee/Osmium/resources/app.asar/dist/index.html#x')).toBe(true);
    expect(isAppUrl('file:///home/Byungchan%20Lee/Osmium/resources/app.asar/dist-evil/index.html')).toBe(false);
    expect(isAppUrl('file:///home/Byungchan%20Lee/Vault/note.html')).toBe(false);
    expect(isAppUrl('https://evil.example/dist/index.html')).toBe(false);

    const frame = (url: string, parent: unknown = null) => ({ senderFrame: { url, parent } }) as any;
    expect(isTrustedSender(frame('file:///home/Byungchan%20Lee/Osmium/resources/app.asar/dist/index.html'))).toBe(true);
    expect(isTrustedSender(frame('file:///home/Byungchan%20Lee/Osmium/resources/app.asar/dist/index.html', {}))).toBe(false);
    expect(isTrustedSender({ senderFrame: null } as any)).toBe(false);

    expect(isSafeExternalUrl('https://example.com')).toBe(true);
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeExternalUrl('file:///C:/Windows/System32/calc.exe')).toBe(false);
  });
});
