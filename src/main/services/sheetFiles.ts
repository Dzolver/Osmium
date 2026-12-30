/** Reading and safely saving spreadsheet files of the vault. */
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizeVaultPath } from '../../shared/constants';
import type { SheetFile, SheetSaveResult } from '../../shared/ipc';
import { isSheetPath, isTextSheet, MAX_SHEET_BYTES } from '../../shared/sheet/model';
import type { VaultService } from './vaultService';

const KEEP = 5;
const stampOf = (data: Uint8Array) => createHash('sha256').update(data).digest('hex').slice(0, 32);
const codeOf = (err: unknown) => (err as NodeJS.ErrnoException | null)?.code ?? '';
const LOCKED = new Set(['EBUSY', 'EPERM', 'EACCES', 'ETXTBSY']);

/** The window made these bytes: check that they are what the name says. */
export function checkSheetBytes(relPath: unknown, bytes: unknown): asserts bytes is Uint8Array {
  if (typeof relPath !== 'string' || !isSheetPath(relPath)) throw new Error('Not a sheet file.');
  if (normalizeVaultPath(relPath).split('/').some((p) => p.startsWith('.'))) throw new Error('Sheets can’t be saved there.');
  if (!(bytes instanceof Uint8Array)) throw new Error('Nothing to save.');
  if (bytes.length > MAX_SHEET_BYTES) throw new Error('Sheets can be up to 60 MB.');
  if (!isTextSheet(relPath) && !(bytes[0] === 0x50 && bytes[1] === 0x4b)) throw new Error('Not a spreadsheet.');
}

export class SheetFiles {
  /** Files already backed up since Nebulore started. */
  private backedUp = new Set<string>();
  constructor(private vault: VaultService) {}

  async read(relPath: unknown): Promise<SheetFile> {
    if (typeof relPath !== 'string' || !isSheetPath(relPath)) throw new Error('Not a sheet file.');
    const abs = this.vault.resolveSafePath(relPath);
    try {
      const st = await fs.stat(abs);
      if (st.size > MAX_SHEET_BYTES) throw new Error('This file is larger than 60 MB.');
      const data = await fs.readFile(abs);
      return { bytes: new Uint8Array(data), stamp: stampOf(data) };
    } catch (err) {
      if (codeOf(err) === 'ENOENT') throw new Error('This file is no longer there.');
      if (LOCKED.has(codeOf(err))) throw new Error('Another app is using this file. Close it there and try again.');
      throw err;
    }
  }

  /** `stamp` is what the editor started from: a file changed since then is left alone. */
  async save(relPath: string, bytes: unknown, stamp: unknown): Promise<SheetSaveResult> {
    checkSheetBytes(relPath, bytes);
    const norm = normalizeVaultPath(relPath);
    const abs = this.vault.resolveSafePath(norm);
    let now: Buffer;
    try {
      now = await fs.readFile(abs);
    } catch (err) {
      return { ok: false, reason: codeOf(err) === 'ENOENT' ? 'gone' : 'locked' };
    }
    if (stampOf(now) !== stamp) return { ok: false, reason: 'changed' };
    const data = Buffer.from(bytes);
    if (data.equals(now)) return { ok: true, stamp: stampOf(now) };
    await this.backup(norm, now);
    try {
      await this.vault.writeBinaryWith(norm, data, (target) => this.replace(target, data));
    } catch (err) {
      if (LOCKED.has(codeOf(err))) return { ok: false, reason: 'locked' };
      throw err;
    }
    return { ok: true, stamp: stampOf(data) };
  }

  /** Take over a collaborator's version. False when another app holds the file. */
  async replaceWithBackup(relPath: string, data: Buffer): Promise<boolean> {
    const now = await fs.readFile(this.vault.resolveSafePath(relPath)).catch(() => null);
    return now !== null && (await this.save(relPath, new Uint8Array(data), stampOf(now))).ok;
  }

  /** Write next to nothing half-done: a full copy first, then swap it in. */
  private async replace(abs: string, data: Buffer): Promise<void> {
    const root = this.vault.getVaultPath();
    const link = await fs.lstat(abs).then((s) => s.isSymbolicLink(), () => false);
    if (!root || link) return fs.writeFile(abs, data);
    const dir = path.join(root, '.osmium', 'tmp');
    await fs.mkdir(dir, { recursive: true });
    const tmp = path.join(dir, `sheet-${process.pid}-${Date.now()}`);
    try {
      const mode = await fs.stat(abs).then((s) => s.mode & 0o777, () => undefined);
      await fs.writeFile(tmp, data, { mode });
      await fs.rename(tmp, abs);
    } catch (err) {
      await fs.rm(tmp, { force: true }).catch(() => undefined);
      // The vault folder may span two disks.
      if (codeOf(err) !== 'EXDEV') throw err;
      await fs.writeFile(abs, data);
    }
  }

  /** The file as it was before the first change of this run; the last few are kept. */
  private async backup(norm: string, data: Buffer): Promise<void> {
    const root = this.vault.getVaultPath();
    if (!root) return;
    const key = `${root}\n${norm}`;
    if (this.backedUp.has(key)) return;
    const dir = path.join(root, '.osmium', 'backups', 'sheets', norm);
    await fs.mkdir(dir, { recursive: true });
    const ext = path.extname(norm);
    const old = (await fs.readdir(dir)).filter((f) => f.endsWith(ext)).sort();
    await fs.writeFile(path.join(dir, `${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}${ext}`), data);
    for (const f of old.slice(0, Math.max(0, old.length - KEEP + 1))) await fs.rm(path.join(dir, f), { force: true }).catch(() => undefined);
    this.backedUp.add(key);
  }
}
