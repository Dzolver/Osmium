/** Stamp packs for maps (0.30): downloaded from Osmium's releases and checked against the list in this version. */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { findPack, STAMP_PACK_SOURCE, STAMP_PACKS, STARTER_PACK, type StampPack } from '../../shared/map/stamps';
import type { MapPackState } from '../../shared/types';

export type Fetch = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>;

export class MapPacks {
  private busy = new Map<string, AbortController>();
  private errors = new Map<string, string>();

  constructor(private readonly dir: () => string, private readonly fetchFn: Fetch, private readonly onChange: (packs: MapPackState[]) => void) {}

  private fileOf(p: StampPack): string {
    return path.join(this.dir(), p.file);
  }

  async list(): Promise<MapPackState[]> {
    return Promise.all(
      STAMP_PACKS.map(async (p) => ({
        id: p.id,
        installed: p === STARTER_PACK || (await fs.stat(this.fileOf(p)).catch(() => null))?.size === p.bytes,
        busy: this.busy.has(p.id),
        error: this.errors.get(p.id),
      }))
    );
  }
  private changed(): void {
    void this.list().then(this.onChange);
  }

  async download(id: unknown): Promise<void> {
    const p = findPack(id);
    if (!p || p === STARTER_PACK || this.busy.has(p.id)) return;
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 60_000);
    this.busy.set(p.id, stop);
    this.errors.delete(p.id);
    this.changed();
    try {
      const res = await this.fetchFn(`${STAMP_PACK_SOURCE}${p.file}`, { signal: stop.signal });
      if (!res.ok || !res.body) throw new Error(res.status === 404 ? 'This pack isn’t available for download yet.' : `Download failed (${res.status}).`);
      const parts: Uint8Array[] = [];
      let got = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        got += value.length;
        if (got > p.bytes) break;
        parts.push(value);
      }
      const data = Buffer.concat(parts);
      if (got !== p.bytes || !matches(data, p)) throw new Error('The downloaded file isn’t the one this version of Osmium expects, so it wasn’t used.');
      await fs.mkdir(this.dir(), { recursive: true });
      const tmp = `${this.fileOf(p)}.part`;
      await fs.writeFile(tmp, data);
      await fs.rename(tmp, this.fileOf(p));
    } catch (err) {
      this.errors.set(p.id, stop.signal.aborted ? 'The download took too long. Check your connection and try again.' : plainError(err));
    } finally {
      clearTimeout(timer);
      this.busy.delete(p.id);
      this.changed();
    }
  }

  async remove(id: unknown): Promise<void> {
    const p = findPack(id);
    if (!p || p === STARTER_PACK) return;
    await fs.rm(this.fileOf(p), { force: true });
    this.changed();
  }

  /** The picture of a downloaded pack, or null when it isn't here or was changed. */
  async read(id: unknown): Promise<Uint8Array | null> {
    const p = findPack(id);
    if (!p || p === STARTER_PACK) return null;
    const data = await fs.readFile(this.fileOf(p)).catch(() => null);
    return data && matches(data, p) ? new Uint8Array(data) : null;
  }
}

/** Network errors in words; they start with net:: or say "fetch failed". */
function plainError(err: unknown): string {
  const text = err instanceof Error ? err.message : '';
  return !text || /net::|fetch failed|ENOTFOUND|ECONN/i.test(text) ? 'GitHub can’t be reached right now. Check your connection and try again.' : text;
}

const matches = (data: Buffer, p: StampPack) => data.length === p.bytes && crypto.createHash('sha256').update(data).digest('hex') === p.sha256;
