'use client';

import { useEffect, useRef } from 'react';
import { countEvent } from '@/lib/community/api';
import { firstViewToday } from '@/lib/community/visitor';

/** Seen this long before it counts */
const SEEN_MS = 1_000;
const STEPS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];

/**
 * Count a post as viewed once half of it has been on screen for a second
 * (docs/community-feed/PLAN.md 7.6), once a day in each browser. A post
 * taller than the screen counts when it fills half the screen.
 */
export function useView<T extends HTMLElement>(id: string, enabled: boolean) {
  const ref = useRef<T>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled || typeof IntersectionObserver === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let seen = false;

    const stop = () => {
      clearTimeout(timer);
      timer = undefined;
    };
    const update = () => {
      if (!seen || document.visibilityState !== 'visible') return stop();
      timer ??= setTimeout(() => {
        observer.disconnect();
        document.removeEventListener('visibilitychange', update);
        if (firstViewToday(id)) countEvent(id, 'view');
      }, SEEN_MS);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        seen =
          entry.intersectionRatio >= 0.5 ||
          entry.intersectionRect.height >= window.innerHeight * 0.5;
        update();
      },
      { threshold: STEPS },
    );
    observer.observe(el);
    // A tab in the background isn't being read
    document.addEventListener('visibilitychange', update);
    return () => {
      stop();
      observer.disconnect();
      document.removeEventListener('visibilitychange', update);
    };
  }, [id, enabled]);

  return ref;
}
