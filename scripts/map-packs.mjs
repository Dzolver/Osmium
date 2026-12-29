/**
 * The stamp packs for maps (0.30).
 *   node scripts/map-packs.mjs files v0.30.0   the pack files that belong to this release (none for other tags)
 *   node scripts/map-packs.mjs check           are the released files still the ones Osmium expects?
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { packs } = JSON.parse(await fs.readFile(path.join(root, 'src/shared/map/stampCatalog.json'), 'utf-8'));
const source = /STAMP_PACK_SOURCE = '([^']+)'/.exec(await fs.readFile(path.join(root, 'src/shared/map/stamps.ts'), 'utf-8'))[1];
const release = source.split('/').filter(Boolean).pop();
const downloads = packs.filter((p) => p.id !== 'starter');
const matches = (data, p) => data.length === p.bytes && crypto.createHash('sha256').update(data).digest('hex') === p.sha256;

const [what, tag] = process.argv.slice(2);
if (what === 'files') {
  if (tag !== release) process.exit(0);
  for (const p of downloads) {
    const file = path.join('stamp-packs', p.file);
    if (!matches(await fs.readFile(path.join(root, file)), p)) throw new Error(`${file} isn't the file listed in stampCatalog.json`);
    console.log(file);
  }
} else if (what === 'check') {
  let bad = 0;
  for (const p of downloads) {
    const res = await fetch(source + p.file);
    const ok = res.ok && matches(Buffer.from(await res.arrayBuffer()), p);
    if (!ok) bad++;
    console.log(`${ok ? 'ok ' : 'BAD'} ${p.file}${res.ok ? '' : ` (${res.status})`}`);
  }
  process.exit(bad ? 1 : 0);
} else {
  console.error('Usage: map-packs.mjs files <tag> | check');
  process.exit(2);
}
