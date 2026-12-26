/** Who else is on the board: pointers and selections, sent through the live session's presence channel. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { UserProfile } from '../../../shared/types';

export interface BoardPeer {
  id: string;
  name: string;
  color: string;
  /** On the board, or null when the pointer has left it. */
  x: number | null;
  y: number | null;
  selected: string[];
  seen: number;
}

const EVERY = 70;
const GONE_AFTER = 12_000;

export function encodePresence(p: Omit<BoardPeer, 'seen'>): string {
  const bytes = new TextEncoder().encode(JSON.stringify({ board: 1, ...p }));
  return btoa(String.fromCharCode(...bytes));
}

/** Presence comes from other people's computers: take only what fits. */
export function decodePresence(base64: string): Omit<BoardPeer, 'seen'> | null {
  try {
    if (base64.length > 8000) return null;
    const d = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)))) as Record<string, unknown>;
    if (d.board !== 1 || typeof d.id !== 'string' || !d.id || d.id.length > 80) return null;
    const at = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e7 ? v : null);
    return {
      id: d.id,
      name: typeof d.name === 'string' ? d.name.slice(0, 40) : '',
      color: typeof d.color === 'string' && /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : '#8e8e93',
      x: at(d.x),
      y: at(d.y),
      selected: Array.isArray(d.selected) ? d.selected.filter((s): s is string => typeof s === 'string' && s.length < 200).slice(0, 40) : [],
    };
  } catch {
    return null;
  }
}

export function useBoardPeers(path: string, live: boolean, profile: UserProfile | null, selected: ReadonlySet<string>) {
  const [peers, setPeers] = useState<BoardPeer[]>([]);
  const me = useRef<{ x: number | null; y: number | null }>({ x: null, y: null });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // One id per open board, so the same person in two windows shows twice.
  const own = useRef(crypto.randomUUID());
  const now = useRef({ path, live, profile, selected });
  now.current = { path, live, profile, selected };

  const send = useCallback(() => {
    if (timer.current || !now.current.live) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      const { path: p, live: on, profile: who, selected: sel } = now.current;
      if (!on) return;
      const data = encodePresence({
        id: own.current, name: who?.displayName.slice(0, 40) ?? 'Someone', color: who?.avatarColor ?? '#8e8e93', ...me.current, selected: [...sel].slice(0, 40),
      });
      void window.osmium.sendSyncAwareness(p, data).catch(() => {});
    }, EVERY);
  }, []);

  useEffect(() => {
    setPeers([]);
    if (!live) return;
    const off = window.osmium.onSyncAwareness(({ notePath, awarenessBase64 }) => {
      if (notePath !== path) return;
      const p = decodePresence(awarenessBase64);
      if (!p || p.id === own.current) return;
      setPeers((all) => [...all.filter((a) => a.id !== p.id), { ...p, seen: Date.now() }].slice(-40));
    });
    const clean = setInterval(() => {
      send();
      setPeers((all) => (all.some((a) => Date.now() - a.seen > GONE_AFTER) ? all.filter((a) => Date.now() - a.seen <= GONE_AFTER) : all));
    }, 5000);
    send();
    return () => {
      off();
      clearInterval(clean);
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      void window.osmium
        .sendSyncAwareness(path, encodePresence({ id: own.current, name: '', color: '#8e8e93', x: null, y: null, selected: [] }))
        .catch(() => {});
    };
  }, [path, live, send]);

  useEffect(() => send(), [selected, send]);

  const move = useCallback(
    (x: number | null, y: number | null) => {
      me.current = { x: x === null ? null : Math.round(x), y: y === null ? null : Math.round(y) };
      send();
    },
    [send]
  );
  return { peers, move };
}
