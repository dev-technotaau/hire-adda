'use client';

import { useCallback, useSyncExternalStore } from 'react';

/**
 * Whether a media query matches now. It's false on the server and for the
 * first paint, so use it for what can be added after, not for the layout.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mq = window.matchMedia(query);
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}
