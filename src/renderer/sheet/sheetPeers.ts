/** One person changes a sheet at a time in a live session: who that is, sent through the presence channel. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { UserProfile } from '../../shared/types';

export interface SheetPeer {
  id: string;
  name: string;
  editing: boolean;
}
const GONE_AFTER = 12_000;

export function encodeSheetPeer(p: SheetPeer): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify({ sheet: 1, ...p }))));
}
/** Comes from other people's computers: take only what fits. */
export function decodeSheetPeer(base64: string): SheetPeer | null {
  try {
    if (base64.length > 2000) return null;
    const d = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)))) as Record<string, unknown>;
    if (d.sheet !== 1 || typeof d.id !== 'string' || !d.id || d.id.length > 80) return null;
    return { id: d.id, name: typeof d.name === 'string' && d.name.trim() ? d.name.slice(0, 40) : 'Someone', editing: d.editing === true };
  } catch {
    return null;
  }
}

/** `editor`: the other person who is changing the sheet now. `claim(true)` while this person is. */
export function useSheetPeers(path: string, live: boolean, profile: UserProfile | null) {
  const [editor, setEditor] = useState<SheetPeer | null>(null);
  const own = useRef(crypto.randomUUID());
  const mine = useRef(false);
  const name = useRef('');
  name.current = profile?.displayName.slice(0, 40) ?? 'Someone';

  const send = useCallback(() => {
    if (!live) return;
    void window.osmium.sendSyncAwareness(path, encodeSheetPeer({ id: own.current, name: name.current, editing: mine.current })).catch(() => {});
  }, [path, live]);

  useEffect(() => {
    setEditor(null);
    if (!live) return;
    const seen = new Map<string, SheetPeer & { at: number }>();
    const pick = () => {
      for (const [id, p] of seen) if (Date.now() - p.at > GONE_AFTER) seen.delete(id);
      // Both began in the same moment: the smaller id goes on.
      const other = [...seen.values()].filter((p) => p.editing && (!mine.current || p.id < own.current)).sort((a, b) => (a.id < b.id ? -1 : 1))[0];
      if (other) mine.current = false;
      setEditor((now) => (now?.id === other?.id && now?.name === other?.name ? now : (other ?? null)));
    };
    const off = window.osmium.onSyncAwareness(({ notePath, awarenessBase64 }) => {
      if (notePath !== path) return;
      const p = decodeSheetPeer(awarenessBase64);
      if (!p || p.id === own.current) return;
      const known = seen.has(p.id);
      seen.set(p.id, { ...p, at: Date.now() });
      if (!known) send();
      pick();
    });
    const beat = setInterval(() => {
      send();
      pick();
    }, 4000);
    send();
    return () => {
      off();
      clearInterval(beat);
      mine.current = false;
      send();
    };
  }, [path, live, send]);

  const claim = useCallback(
    (on: boolean) => {
      if (mine.current === on) return;
      mine.current = on;
      send();
    },
    [send]
  );
  return { editor, claim };
}
