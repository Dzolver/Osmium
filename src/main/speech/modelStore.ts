/**
 * Downloads and checks speech models (0.15). Plain Node, so the app and scripts/fetch-speech.mjs
 * share it. Only the files listed in shared/speechModels.ts are written, under their own names, and
 * a model folder appears only once every file has the expected size and SHA-256.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import unbzip2 from 'unbzip2-stream';
import { SPEECH_MODEL_SOURCE, VAD_FILE, type SpeechModel, type SpeechModelFile } from '../../shared/speechModels';

export type Fetch = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>;

/** Quick check before use: right names and sizes (contents were checked when they were written). */
export async function modelInstalled(dir: string, model: SpeechModel): Promise<boolean> {
  for (const f of model.files) {
    const s = await fsp.stat(path.join(dir, f.name)).catch(() => null);
    if (!s?.isFile() || s.size !== f.bytes) return false;
  }
  return true;
}

/** Writes one file while checking it. */
class CheckedFile {
  private hash = crypto.createHash('sha256');
  private written = 0;
  private fd: number;
  constructor(dir: string, private readonly want: SpeechModelFile) {
    this.fd = fs.openSync(path.join(dir, want.name), 'w');
  }
  write(chunk: Uint8Array): void {
    this.written += chunk.length;
    if (this.written > this.want.bytes) throw new Error(`${this.want.name} is larger than expected`);
    this.hash.update(chunk);
    fs.writeSync(this.fd, chunk);
  }
  finish(): void {
    this.close();
    if (this.written !== this.want.bytes || this.hash.digest('hex') !== this.want.sha256)
      throw new Error(`${this.want.name} doesn't match the expected file, so it wasn't used`);
  }
  close(): void {
    if (this.fd >= 0) fs.closeSync(this.fd);
    this.fd = -1;
  }
}

/** Reads a tar stream and keeps only the wanted files. Names in the archive never become paths. */
export class TarPicker {
  private pending: Buffer = Buffer.alloc(0);
  private left = 0;
  private padding = 0;
  private current: CheckedFile | null = null;
  readonly found = new Set<string>();

  constructor(private readonly dir: string, private readonly folder: string, private readonly files: readonly SpeechModelFile[]) {}

  push(data: Buffer): void {
    let buf = this.pending.length ? Buffer.concat([this.pending, data]) : data;
    for (;;) {
      if (this.left > 0) {
        const part = buf.subarray(0, this.left);
        this.current?.write(part);
        this.left -= part.length;
        buf = buf.subarray(part.length);
        if (this.left > 0) break;
        this.current?.finish();
        this.current = null;
      }
      if (this.padding > 0) {
        const skip = Math.min(this.padding, buf.length);
        this.padding -= skip;
        buf = buf.subarray(skip);
        if (this.padding > 0) break;
      }
      if (buf.length < 512) break;
      this.header(buf.subarray(0, 512));
      buf = buf.subarray(512);
    }
    this.pending = Buffer.from(buf);
  }

  private header(h: Buffer): void {
    if (h.every((b) => b === 0)) return;
    const text = (from: number, len: number) => h.toString('utf8', from, from + len).replace(/\0.*$/s, '');
    const size = parseInt(text(124, 12).trim() || '0', 8);
    if (!Number.isFinite(size) || size < 0) throw new Error('The downloaded archive is damaged');
    const name = text(0, 100).replace(/^\.\//, '');
    const type = text(156, 1);
    this.left = size;
    this.padding = (512 - (size % 512)) % 512;
    const want = type === '' || type === '0' ? this.files.find((f) => name === `${this.folder}/${f.name}`) : undefined;
    if (want && !this.found.has(want.name)) {
      if (size !== want.bytes) throw new Error(`${want.name} has an unexpected size, so it wasn't used`);
      this.current = new CheckedFile(this.dir, want);
      this.found.add(want.name);
    }
  }

  end(): void {
    if (this.left > 0 || this.found.size !== this.files.length) throw new Error('The download is incomplete');
  }
  abort(): void {
    this.current?.close();
  }
}

async function open(fetchFn: Fetch, url: string, signal?: AbortSignal): Promise<Response> {
  const res = await fetchFn(url, { signal });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
  return res;
}

export async function downloadModel(
  model: SpeechModel,
  dir: string,
  opts: { fetch: Fetch; signal?: AbortSignal; onProgress?: (share: number) => void }
): Promise<void> {
  const tmp = `${dir}.part`;
  await fsp.rm(tmp, { recursive: true, force: true });
  await fsp.mkdir(tmp, { recursive: true });
  const tar = new TarPicker(tmp, model.archive, model.files);
  try {
    const res = await open(opts.fetch, `${SPEECH_MODEL_SOURCE}${model.archive}.tar.bz2`, opts.signal);
    const bz = unbzip2();
    let failed: Error | null = null;
    const finished = new Promise<void>((resolve, reject) => {
      const fail = (e: unknown) => {
        failed = e instanceof Error ? e : new Error(String(e));
        reject(failed);
      };
      bz.on('data', (d: Buffer) => {
        if (failed) return;
        try {
          tar.push(d);
        } catch (e) {
          fail(e);
        }
      });
      bz.on('error', fail);
      bz.on('end', () => resolve());
    });
    finished.catch(() => undefined);
    let got = 0;
    const reader = res.body!.getReader();
    for (;;) {
      if (failed) throw failed;
      const { done, value } = await reader.read();
      if (done) break;
      got += value.length;
      if (got > model.downloadBytes * 1.5) throw new Error('The download is larger than expected');
      bz.write(Buffer.from(value));
      opts.onProgress?.(Math.min(0.99, got / model.downloadBytes));
    }
    bz.end();
    await finished;
    tar.end();
    await fsp.rm(dir, { recursive: true, force: true });
    await fsp.rename(tmp, dir);
  } catch (err) {
    tar.abort();
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  }
}

export async function downloadVad(dir: string, fetchFn: Fetch): Promise<void> {
  const target = path.join(dir, VAD_FILE.name);
  const s = await fsp.stat(target).catch(() => null);
  if (s?.size === VAD_FILE.bytes) return;
  await fsp.mkdir(dir, { recursive: true });
  const data = Buffer.from(await (await open(fetchFn, VAD_FILE.url)).arrayBuffer());
  if (data.length !== VAD_FILE.bytes || crypto.createHash('sha256').update(data).digest('hex') !== VAD_FILE.sha256)
    throw new Error(`${VAD_FILE.name} doesn't match the expected file`);
  await fsp.writeFile(target, data);
}
