'use client';

import { useSyncExternalStore } from 'react';

/**
 * Whether decorative motion may run: false on the server and for anyone whose
 * device asks for reduced motion. For illustrations that move a little (the
 * auth and pricing pages' visual cards).
 */
const MOTION_QUERY = '(prefers-reduced-motion: no-preference)';

function subscribe(onChange: () => void) {
  const mq = window.matchMedia(MOTION_QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

export function useMotionOk(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(MOTION_QUERY).matches,
    () => false,
  );
}
