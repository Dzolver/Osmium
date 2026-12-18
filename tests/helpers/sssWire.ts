/**
 * Test helpers that speak the SSS v2 wire protocol directly, so tests can play a well-behaved or
 * misbehaving collaborator (or host) without the real client.
 */
import { WebSocket } from 'ws';
import {
  clientProof,
  connectionKey,
  generateProfileCredentials,
  hostProof,
  randomNonce,
  SecureChannel,
  signIdentity,
  verifyClientProof,
} from '../../src/main/services/syncCrypto';
import { SYNC_PROTOCOL_VERSION } from '../../src/shared/sync/syncProtocol';
import type { UserProfile } from '../../src/shared/types';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface RawGuest {
  ws: WebSocket;
  inbox: any[];
  sizes: number[];
  rawFrames: string[];
  channel: SecureChannel | null;
  profile: UserProfile;
  privateKey: string;
  send: (m: object) => void;
  waitFor: (pred: (m: any) => boolean, ms?: number) => Promise<any>;
  rpc: (m: Record<string, unknown>) => Promise<any>;
  closed: Promise<{ code: number; reason: string }>;
}

/**
 * Connect and run the handshake. By default waits for the welcome; `waitForWelcome: false` returns
 * as soon as the handshake is sent (for approval and refusal tests).
 */
export async function rawGuest(
  url: string,
  key: string,
  opts: {
    name?: string;
    creds?: { profile: UserProfile; privateKey: string };
    waitForWelcome?: boolean;
    /** Override what we send, to misbehave. */
    tamper?: { profile?: Partial<UserProfile>; signWith?: string; wrongKey?: string };
    cleanups?: Array<() => Promise<unknown>>;
  } = {}
): Promise<RawGuest> {
  const creds =
    opts.creds ??
    generateProfileCredentials({
      displayName: opts.name ?? 'Raw',
      handle: opts.name ?? 'raw',
      avatarColor: '#333333',
    });
  const profile: UserProfile = { ...creds.profile, ...(opts.tamper?.profile ?? {}) };
  const ws = new WebSocket(url);
  const inbox: any[] = [];
  const sizes: number[] = [];
  const rawFrames: string[] = [];
  const clientNonce = randomNonce();
  const g: RawGuest = {
    ws,
    inbox,
    sizes,
    rawFrames,
    channel: null,
    profile,
    privateKey: creds.privateKey,
    send: (m) => ws.send(JSON.stringify(g.channel!.seal(m))),
    waitFor: async (pred, ms = 1500) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        const hit = inbox.find(pred);
        if (hit) return hit;
        await sleep(15);
      }
      return null;
    },
    rpc: async (m) => {
      const requestId = `r${Math.random().toString(36).slice(2)}`;
      g.send({ ...m, requestId });
      return g.waitFor(
        (x) => x.requestId === requestId && (x.type === 'rpc-result' || x.type === 'y-state')
      );
    },
    closed: new Promise((resolve) =>
      ws.on('close', (code, reason) => resolve({ code, reason: reason.toString() }))
    ),
  };
  ws.on('message', (raw) => {
    const t = raw.toString();
    sizes.push(t.length);
    rawFrames.push(t);
    const f = JSON.parse(t);
    if (f.kind === 'challenge') {
      const k = opts.tamper?.wrongKey ?? key;
      g.channel = new SecureChannel(connectionKey(k, clientNonce, f.serverNonce), 'c2h', 'h2c');
      ws.send(
        JSON.stringify({
          kind: 'auth',
          clientProof: clientProof(k, clientNonce, f.serverNonce, profile),
          signature: signIdentity(
            opts.tamper?.signWith ?? creds.privateKey,
            clientNonce,
            f.serverNonce,
            profile
          ),
        })
      );
      return;
    }
    if (f.kind === 'enc' && g.channel) inbox.push(g.channel.open(f));
    else inbox.push(f);
  });
  await new Promise((r) => ws.on('open', r));
  ws.send(
    JSON.stringify({
      kind: 'hello',
      appVersion: '0.12.0',
      protocolVersion: SYNC_PROTOCOL_VERSION,
      clientNonce,
      profile,
    })
  );
  opts.cleanups?.push(async () => ws.close());
  if (opts.waitForWelcome !== false) {
    const welcome = await g.waitFor((m) => m.type === 'welcome', 3000);
    if (!welcome) throw new Error(`No welcome: ${JSON.stringify(inbox)}`);
  }
  return g;
}

/** Host side of the handshake for a fake host: returns a channel once the guest authenticated. */
export function fakeHostHandshake(
  ws: WebSocket,
  key: string,
  onReady: (channel: SecureChannel, profile: UserProfile) => void,
  onMessage: (channel: SecureChannel, msg: any) => void
): void {
  let clientNonce = '';
  let serverNonce = '';
  let profile: UserProfile | null = null;
  let channel: SecureChannel | null = null;
  ws.on('message', (raw) => {
    const f = JSON.parse(raw.toString());
    if (f.kind === 'hello') {
      clientNonce = f.clientNonce;
      profile = f.profile;
      serverNonce = randomNonce();
      ws.send(
        JSON.stringify({
          kind: 'challenge',
          serverNonce,
          hostProof: hostProof(key, clientNonce, serverNonce),
        })
      );
    } else if (f.kind === 'auth') {
      if (!verifyClientProof(key, clientNonce, serverNonce, profile!, f.clientProof)) return;
      channel = new SecureChannel(connectionKey(key, clientNonce, serverNonce), 'h2c', 'c2h');
      onReady(channel, profile!);
    } else if (f.kind === 'enc' && channel) {
      onMessage(channel, channel.open(f));
    }
  });
}
