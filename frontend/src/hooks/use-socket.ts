'use client';

import { useEffect, useSyncExternalStore, useCallback, useRef } from 'react';
import { io, type Socket } from 'socket.io-client';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/store/auth.store';
import { QUERY_KEYS } from '@/constants/config';
import { APP_CONFIG } from '@/constants/config';
import { toastNotificationOnce } from '@/lib/notification-toast';
import { forceLogout, type SessionEndReason } from '@/lib/force-logout';

let globalSocket: Socket | null = null;
export type SocketStatus = 'disconnected' | 'connecting' | 'connected';
let socketState: SocketStatus = 'disconnected';
const listeners = new Set<() => void>();

/**
 * Bumped to make the connecting effect run again: a first connection that got
 * no ticket, retried on a timer (retryFirstConnect) or from the live-updates
 * pill's Refresh (reconnectSocket). Nothing else ever re-ran that effect, so a
 * page that loaded while the server could not issue a ticket (a restart, a
 * blip) stayed without live updates until it was reloaded.
 */
let connectAttempt = 0;
let firstConnectRetry: ReturnType<typeof setTimeout> | null = null;
let firstConnectFailures = 0;
/** While a socket exists: open it again now, with a fresh ticket */
let reconnectNow: (() => Promise<void>) | null = null;

function getAttemptSnapshot(): number {
  return connectAttempt;
}

function getServerAttemptSnapshot(): number {
  return 0;
}

function clearFirstConnectRetry(): void {
  if (firstConnectRetry) clearTimeout(firstConnectRetry);
  firstConnectRetry = null;
}

/** Run the connecting effect again after `delayMs`. */
function retryFirstConnect(delayMs: number): void {
  clearFirstConnectRetry();
  firstConnectRetry = setTimeout(() => {
    firstConnectRetry = null;
    connectAttempt += 1;
    notifyListeners();
  }, delayMs);
}

/**
 * Bring live updates back now: the Refresh on the live-updates pill.
 *
 * That button re-read the conversation list and the open thread and nothing
 * else, so the connection it offered to fix stayed down, the pill stayed up and
 * the click looked like it did nothing. With a socket this reopens it straight
 * away with a fresh ticket, skipping whatever backoff it is in; without one (the
 * first connection never got a ticket) it tries again now.
 */
export function reconnectSocket(): void {
  if (globalSocket) {
    if (!globalSocket.connected) void reconnectNow?.();
    return;
  }
  clearFirstConnectRetry();
  firstConnectFailures = 0;
  // A first attempt is already under way
  if (socketState !== 'disconnected') return;
  connectAttempt += 1;
  notifyListeners();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function getSnapshot() {
  return globalSocket;
}

/**
 * Connection status, as an observable snapshot.
 *
 * `socketState` was module-private and the transition handlers mutated it
 * without notifying, so nothing could render it — during an outage the operator
 * could not tell a quiet morning from twenty minutes of dead push while the
 * conversation list kept polling underneath.
 */
function getStatusSnapshot(): SocketStatus {
  return socketState;
}

function getServerStatusSnapshot(): SocketStatus {
  return 'disconnected';
}

function getServerSnapshot() {
  return null;
}

function notifyListeners() {
  listeners.forEach((cb) => cb());
}

/**
 * The socket token from the BFF (it reads the httpOnly cookie server-side), or
 * WHY there isn't one.
 *
 * This used to collapse every failure to `null`, and the `connect_error` handler
 * read that as "session is gone" and tore the socket down for good. But the BFF
 * answers 401 only when the access cookie is actually missing; a backend restart
 * or a network blip comes back 502 — transient, and precisely when the socket
 * should be retrying rather than being destroyed.
 */
type TokenResult = { token: string; status: 200 } | { token: null; status: number };

async function fetchSocketToken(): Promise<TokenResult> {
  try {
    const res = await fetch('/api/auth/socket-token', { credentials: 'include' });
    if (!res.ok) return { token: null, status: res.status };
    const data = await res.json();
    return data.socketToken
      ? { token: data.socketToken as string, status: 200 }
      : { token: null, status: 502 };
  } catch {
    // Could not reach even our own origin: offline, not logged out.
    return { token: null, status: 0 };
  }
}

/** Only these mean the session is genuinely over. Everything else is transient. */
function isSessionDead(status: number): boolean {
  return status === 401 || status === 403;
}

export function useSocket() {
  const queryClient = useQueryClient();
  const socket = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const status = useSyncExternalStore(subscribe, getStatusSnapshot, getServerStatusSnapshot);
  // Re-runs the effect below when a first connection is tried again
  const attempt = useSyncExternalStore(subscribe, getAttemptSnapshot, getServerAttemptSnapshot);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const tokenRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) {
      clearFirstConnectRetry();
      firstConnectFailures = 0;
      reconnectNow = null;
      if (globalSocket) {
        globalSocket.disconnect();
        globalSocket = null;
        socketState = 'disconnected';
        tokenRef.current = null;
        notifyListeners();
      }
      return;
    }

    // Synchronous claim: socketState is set to 'connecting' BEFORE the
    // async token fetch so a second useSocket() mount that fires while
    // the first is still awaiting the token sees the in-progress state
    // and bails. Without this lock, multiple components calling
    // useSocket simultaneously each saw `globalSocket === null` and
    // `socketState === 'disconnected'`, raced past the guard, awaited
    // their own token fetch, then each created a Socket.IO client and
    // attached its own `'notification'` listener. The result was
    // multiple sockets in the same `user:${userId}` room, each firing
    // a toast for the same backend emit → duplicate notification
    // toasts on every server-side push.
    if (globalSocket || socketState !== 'disconnected') {
      return;
    }
    socketState = 'connecting';
    notifyListeners();

    let cancelled = false;

    (async () => {
      const result = await fetchSocketToken();
      if (cancelled) {
        // The cleanup below released the lock. Either a newer attempt holds it
        // now, or the component that claimed it went away while others that
        // want the socket stay mounted: their effects bailed on the lock and
        // will not run again by themselves, so ask them to.
        if (!globalSocket && getStatusSnapshot() === 'disconnected' && listeners.size > 0) {
          retryFirstConnect(0);
        }
        return;
      }
      const token = result.token;
      if (!token) {
        // Release the lock so the next attempt can run.
        if (!globalSocket) socketState = 'disconnected';
        notifyListeners();
        // A session that is over stays off: signing in again starts it. Any
        // other failure (a restart, a blip, offline) is tried again, 2 s
        // doubling to 30 s, instead of leaving live updates off until a reload.
        if (!isSessionDead(result.status)) {
          retryFirstConnect(Math.min(30_000, 2_000 * 2 ** Math.min(firstConnectFailures, 4)));
          firstConnectFailures += 1;
        }
        return;
      }
      firstConnectFailures = 0;
      // Defence-in-depth: another effect could have completed during
      // our await (shouldn't, given the synchronous lock above, but
      // cheap to verify) — bail rather than duplicating.
      if (globalSocket) return;

      tokenRef.current = token;

      const newSocket = io(APP_CONFIG.socketUrl, {
        auth: { token },
        transports: ['websocket', 'polling'],
        reconnection: true,
        // Retry forever (was 5 → the socket died permanently after a brief
        // outage, leaving the inbox silently stale until a page reload). Backoff
        // is capped + jittered so reconnect storms don't hammer the edge.
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000,
        randomizationFactor: 0.5,
      });

      /**
       * Reopen a connection the SERVER refused.
       *
       * Socket.IO retries a failed network connection by itself, but a refusal
       * (the server's "Invalid or expired token") destroys the socket and it
       * never tries again. The ticket lasts 2 minutes, so after any drop later
       * than that (a backend restart, a network blip, a laptop waking) the
       * reconnect presented an expired ticket, was refused, and live updates
       * stayed off in that tab until a reload. Spaced out (1 s doubling to
       * 30 s) so a server that keeps refusing is not hammered; logging out
       * clears `globalSocket`, which cancels a pending reopen.
       */
      let refusals = 0;
      let reopenTimer: ReturnType<typeof setTimeout> | null = null;
      const reopenIfRefused = () => {
        if (newSocket.active || reopenTimer) return;
        const delay = Math.min(30_000, 1_000 * 2 ** Math.min(refusals, 5));
        refusals += 1;
        reopenTimer = setTimeout(() => {
          reopenTimer = null;
          if (globalSocket === newSocket && !newSocket.active) newSocket.connect();
        }, delay);
      };

      newSocket.on('connect', () => {
        refusals = 0;
        socketState = 'connected';
        notifyListeners();
      });

      newSocket.on('disconnect', (reason) => {
        socketState = 'disconnected';
        notifyListeners();
        // The server closed it on purpose, and Socket.IO does not come back
        // from that by itself. A session that really ended has its reopen
        // refused, and the refusal tears the socket down for good.
        if (reason === 'io server disconnect') reopenIfRefused();
      });

      let reopening = false;
      reconnectNow = async () => {
        if (reopening) return;
        reopening = true;
        socketState = 'connecting';
        notifyListeners();
        const fresh = await fetchSocketToken().finally(() => {
          reopening = false;
        });
        if (globalSocket !== newSocket) return;
        if (newSocket.connected) {
          // It came back by itself meanwhile: keep the ticket for the next drop
          if (fresh.token) newSocket.auth = { token: fresh.token };
          socketState = 'connected';
          notifyListeners();
          return;
        }
        if (!fresh.token) {
          if (isSessionDead(fresh.status)) {
            newSocket.disconnect();
            globalSocket = null;
            reconnectNow = null;
            tokenRef.current = null;
          }
          // Otherwise Socket.IO goes on retrying on its own backoff
          socketState = 'disconnected';
          notifyListeners();
          return;
        }
        tokenRef.current = fresh.token;
        newSocket.auth = { token: fresh.token };
        refusals = 0;
        if (reopenTimer) {
          clearTimeout(reopenTimer);
          reopenTimer = null;
        }
        // Out of whatever backoff it is in, and straight into a new attempt
        newSocket.disconnect().connect();
      };

      newSocket.on('connect_error', async () => {
        socketState = 'disconnected';
        notifyListeners();
        // The ticket is short-lived, so a reconnect needs a fresh one.
        const result = await fetchSocketToken();
        if (result.token && newSocket) {
          tokenRef.current = result.token;
          newSocket.auth = { token: result.token };
          reopenIfRefused();
          return;
        }
        // No ticket. WHY decides what happens next, and collapsing the two was
        // the bug: any failure used to destroy the socket, so a single backend
        // restart left the operator with a polling conversation list above a
        // thread pane that never updated again for the rest of the session —
        // unrecoverable on-page, because the effect only re-runs when
        // `isAuthenticated` flips and a 502 never flips it.
        if (newSocket && isSessionDead(result.status)) {
          newSocket.disconnect();
          globalSocket = null;
          reconnectNow = null;
          tokenRef.current = null;
          notifyListeners();
          return;
        }
        // Transient (502 / offline / 0). A network failure is retried by
        // Socket.IO forever on capped, jittered backoff; a refusal is not, so it
        // is reopened here. Either way the next attempt refetches the ticket
        // through this same handler.
        reopenIfRefused();
      });

      newSocket.on('notification', (data: { title: string; message: string }) => {
        toastNotificationOnce(data.title, data.message);
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.NOTIFICATIONS.UNREAD_COUNT });
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.NOTIFICATIONS.LIST });
      });

      // Someone else dealt with work these notifications asked for: they were
      // marked read (backend services/staff-work-items.ts). Quietly reload.
      newSocket.on('notifications:changed', () => {
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.NOTIFICATIONS.UNREAD_COUNT });
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.NOTIFICATIONS.LIST });
      });

      newSocket.on('application_update', () => {
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.JOBS.APPLIED });
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.JOBS.LIST });
      });

      // The server ended this session (revoked, or the account was suspended,
      // deactivated or deleted): sign this browser out now, not on its next request.
      newSocket.on('auth:session-ended', (data?: { reason?: SessionEndReason }) => {
        void forceLogout(data?.reason ?? 'revoked');
      });

      globalSocket = newSocket;
      notifyListeners();
    })();

    return () => {
      cancelled = true;
      // If we claimed the lock but never created the socket (token
      // fetch failed or component unmounted before completion), release
      // it so the next mount can try again.
      if (!globalSocket && socketState === 'connecting') {
        socketState = 'disconnected';
      }
      // Don't disconnect existing sockets on unmount — keep alive for app lifecycle
    };
  }, [isAuthenticated, queryClient, attempt]);

  const emit = useCallback((event: string, data?: unknown) => {
    globalSocket?.emit(event, data);
  }, []);

  return { socket, emit, status };
}
