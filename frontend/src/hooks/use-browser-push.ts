'use client';

import { useCallback, useState, useSyncExternalStore } from 'react';
import { useAuthStore } from '@/store/auth.store';
import { pushService, type BrowserPushState } from '@/services/push.service';

/**
 * Browser notifications on this device: where they stand, and `enable()` to
 * call from a click (it asks the browser, then subscribes). Re-read when the
 * window gets focus: the person may have changed it in the browser's site
 * settings.
 */

const listeners = new Set<() => void>();

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  window.addEventListener('focus', onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('focus', onChange);
  };
}

const readState = (): BrowserPushState => pushService.state();
// The server has no browser to ask
const readServerState = (): BrowserPushState => 'unsupported';

export function useBrowserPush() {
  const userId = useAuthStore((s) => s.user?.id);
  const state = useSyncExternalStore(subscribe, readState, readServerState);
  const [busy, setBusy] = useState(false);

  const enable = useCallback(async (): Promise<BrowserPushState> => {
    if (!userId) return pushService.state();
    setBusy(true);
    try {
      return await pushService.enable(userId);
    } finally {
      setBusy(false);
      for (const listener of listeners) listener();
    }
  }, [userId]);

  return { state, busy, enable };
}

/** iPhone and iPad allow web notifications only for a site added to the Home Screen */
export function isAppleMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return (
    /iPhone|iPad|iPod/.test(ua) ||
    // iPadOS reports itself as a Mac, one with a touch screen
    (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  );
}
