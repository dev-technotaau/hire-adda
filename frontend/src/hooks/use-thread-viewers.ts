'use client';

import { useEffect, useState } from 'react';
import type { Socket } from 'socket.io-client';

/** A colleague who has the conversation open (the server resolves the name). */
export interface ThreadViewer {
  id: string;
  name: string;
}

/** How long a "replying" mark lasts without a fresh one (the server keeps it 8 s) */
const REPLYING_FOR_MS = 9_000;

/**
 * Who else has this conversation open, and which of them is typing a reply.
 *
 * Two agents could open the same thread and each type a reply with no sign of
 * the other, so the customer received the same answer twice in different words —
 * or two different answers. Nothing in the product said a colleague was already
 * there. (From the WhatsApp Cloud Module, which names operators by label; Hire
 * Adda's presence is kept by user id and the server sends each viewer's name.)
 *
 * Its own hook rather than another block inside the inbox page: that component
 * is large enough that the React Compiler stops optimising it when it grows, and
 * the presence state has no reason to live there. It also keeps the heartbeat
 * next to the state it refreshes.
 */
export function useThreadViewers(
  socket: Socket | null,
  conversationId: string | null,
  /** The signed-in user's id, so they are excluded from their own warning. */
  selfId: string | undefined,
  emit: (event: string, payload: unknown) => void,
): { viewers: ThreadViewer[]; replying: ThreadViewer[] } {
  /**
   * Scoped BY conversation in the state itself: a thread switch then needs no
   * reset step to forget, so the previous thread's viewers cannot render over
   * the new one while its first frame is in flight.
   */
  const [viewers, setViewers] = useState<{ convId: string | null; list: ThreadViewer[] }>({
    convId: null,
    list: [],
  });
  /** Who of them is typing a reply; each mark lapses within seconds on the server */
  const [replying, setReplying] = useState<{ convId: string | null; list: ThreadViewer[] }>({
    convId: null,
    list: [],
  });

  useEffect(() => {
    if (!socket) return;
    const valid = (list?: ThreadViewer[]) =>
      (list ?? []).filter(
        (v): v is ThreadViewer => !!v && typeof v.id === 'string' && typeof v.name === 'string',
      );
    const onViewers = (p: {
      conversationId: string;
      viewers?: ThreadViewer[];
      replying?: ThreadViewer[];
    }) => {
      setViewers({ convId: p.conversationId, list: valid(p.viewers) });
      setReplying({ convId: p.conversationId, list: valid(p.replying) });
    };
    socket.on('wa:viewers', onViewers);
    return () => {
      socket.off('wa:viewers', onViewers);
    };
  }, [socket]);

  useEffect(() => {
    if (!conversationId) return;
    /**
     * Keep the server entry alive.
     *
     * It expires on its own so a closed laptop cannot be reported as a live
     * colleague; a tab that IS still open has to keep saying so. Well inside the
     * server's window, because a missed beat would flicker this agent out of
     * their colleagues' viewer list and straight back in.
     */
    const beat = window.setInterval(() => emit('wa:viewing', conversationId), 20_000);
    return () => window.clearInterval(beat);
  }, [conversationId, emit]);

  // A colleague who stopped typing drops out a few seconds later even when no
  // presence update follows: nothing else would clear the mark here. A newer
  // update replaces the state object, so a stale timer clears nothing.
  useEffect(() => {
    if (replying.list.length === 0) return;
    const timer = window.setTimeout(
      () => setReplying((cur) => (cur === replying ? { ...cur, list: [] } : cur)),
      REPLYING_FOR_MS,
    );
    return () => window.clearTimeout(timer);
  }, [replying]);

  if (viewers.convId !== conversationId) return { viewers: [], replying: [] };
  return {
    viewers: viewers.list.filter((v) => v.id !== selfId),
    replying:
      replying.convId === conversationId ? replying.list.filter((v) => v.id !== selfId) : [],
  };
}
