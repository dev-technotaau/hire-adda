'use client';

import type { SessionEndReason } from '@/lib/force-logout';
import type { User } from '@/types/auth';

type AuthMessage =
  // `reason` is set when the server ended the session, so every tab can say why.
  | { type: 'logout'; reason?: SessionEndReason }
  | { type: 'login'; user: User }
  | { type: 'session_expired' };

const CHANNEL_NAME = 'ha_auth_channel';

let channel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined') return null;
  if (!channel) {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      // BroadcastChannel not supported (e.g. SSR, old browser)
      return null;
    }
  }
  return channel;
}

export function broadcastLogout(reason?: SessionEndReason) {
  getChannel()?.postMessage({ type: 'logout', reason } satisfies AuthMessage);
}

export function broadcastLogin(user: User) {
  getChannel()?.postMessage({ type: 'login', user } satisfies AuthMessage);
}

export function onAuthMessage(handler: (msg: AuthMessage) => void): () => void {
  const ch = getChannel();
  if (!ch) return () => {};

  const listener = (event: MessageEvent<AuthMessage>) => handler(event.data);
  ch.addEventListener('message', listener);
  return () => ch.removeEventListener('message', listener);
}
