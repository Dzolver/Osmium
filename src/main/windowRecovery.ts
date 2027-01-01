/** Brings the window back when its page or the graphics process stops (0.41), instead of leaving it black. */
import { app, dialog, type BrowserWindow } from 'electron';
import { appendFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { mayRestart } from './restartRule';

/** Only kinds and times, on this computer: no names of files or vaults. */
async function note(line: string): Promise<void> {
  try {
    const file = path.join(app.getPath('userData'), 'crashes.log');
    const text = `${new Date().toISOString()} ${app.getVersion()} ${line}\n`;
    const size = await stat(file).then((s) => s.size, () => 0);
    await (size > 64_000 ? writeFile(file, text) : appendFile(file, text));
  } catch {
    // The log is a convenience.
  }
}

export function recoverWindow(win: BrowserWindow): void {
  const stops: number[] = [];
  const page = win.webContents;
  page.on('render-process-gone', (_e, d) => {
    if (d.reason === 'clean-exit' || win.isDestroyed()) return;
    void note(`page ${d.reason} ${d.exitCode}`);
    const now = Date.now();
    const again = mayRestart(stops, now);
    stops.push(now);
    if (again) return void setTimeout(() => !win.isDestroyed() && page.reload(), 200);
    void dialog
      .showMessageBox(win, { type: 'warning', message: 'Nebulore keeps stopping', detail: 'Your files are on your computer and were saved as you worked. Start the window again, or close Nebulore.', buttons: ['Start again', 'Close Nebulore'], defaultId: 0, cancelId: 0 })
      .then(({ response }) => {
        stops.length = 0;
        if (win.isDestroyed()) return;
        if (response === 1) win.destroy();
        else page.reload();
      });
  });
  const graphics = (_e: unknown, d: { type: string; reason: string; exitCode: number }) => {
    if (d.type !== 'GPU' || d.reason === 'clean-exit') return;
    void note(`graphics ${d.reason} ${d.exitCode}`);
    // The new graphics process only gets what changes from now on, so everything is drawn once more.
    setTimeout(() => !win.isDestroyed() && page.invalidate(), 800);
  };
  app.on('child-process-gone', graphics);
  win.on('closed', () => app.off('child-process-gone', graphics));
}
