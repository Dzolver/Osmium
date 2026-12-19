/**
 * window.osmium: the preload bridge, with vault snapshots rebuilt from the deltas the main process
 * sends (shared/snapshotDelta.ts). Every result and event is decoded in the order it arrives, so the
 * rest of the app gets complete snapshots exactly as before. Imported first in main.tsx.
 */
import type { OsmiumAPI } from '../shared/ipc';
import { isSnapshotWire, SnapshotDecoder, type SnapshotWire } from '../shared/snapshotDelta';
import type { VaultSnapshot } from '../shared/types';

const raw = window.osmiumBridge;
const decoder = new SnapshotDecoder();
/** Decodes run one after another, in arrival order. */
let queue: Promise<unknown> = Promise.resolve();

function decodeWire(w: SnapshotWire): Promise<VaultSnapshot> {
  const run = queue.then(async () => {
    const s = decoder.apply(w);
    if (s) return s;
    // Out of step (a gap, or this window reloaded): start over with a full snapshot.
    const full = (await raw.resyncSnapshot()) as unknown;
    if (isSnapshotWire(full)) {
      const again = decoder.apply(full);
      if (again) return again;
    }
    throw new Error('Could not load the vault. Try reopening it.');
  });
  queue = run.catch(() => undefined);
  return run;
}

function needsDecode(v: unknown): boolean {
  return isSnapshotWire(v) || Boolean(v && typeof v === 'object' && isSnapshotWire((v as { snapshot?: unknown }).snapshot));
}

async function decodeValue(v: unknown): Promise<unknown> {
  if (isSnapshotWire(v)) return decodeWire(v);
  const w = (v as { snapshot: SnapshotWire }).snapshot;
  return { ...(v as object), snapshot: await decodeWire(w) };
}

const api: Record<string, unknown> = {};
for (const key of Object.keys(raw) as Array<keyof OsmiumAPI>) {
  const fn = raw[key] as unknown;
  if (typeof fn !== 'function') {
    api[key] = fn;
    continue;
  }
  if (/^on[A-Z]/.test(key)) {
    // Event subscriptions: decode payloads that carry a snapshot, pass the rest straight through.
    api[key] = (callback: (...args: unknown[]) => void, ...rest: unknown[]) =>
      (fn as (...a: unknown[]) => unknown)((...args: unknown[]) => {
        if (args.length && needsDecode(args[0])) {
          void decodeValue(args[0]).then((d) => callback(d, ...args.slice(1)), (err) => console.error(err));
        } else {
          callback(...args);
        }
      }, ...rest);
  } else {
    api[key] = (...args: unknown[]) => {
      const r = (fn as (...a: unknown[]) => unknown)(...args);
      if (r && typeof (r as Promise<unknown>).then === 'function') {
        return (r as Promise<unknown>).then((v) => (needsDecode(v) ? decodeValue(v) : v));
      }
      return r;
    };
  }
}

window.osmium = api as unknown as OsmiumAPI;
