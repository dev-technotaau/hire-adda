'use client';

import { useEffect, useRef } from 'react';
import { communityApi } from '@/lib/community/api';

/** How often an open page checks (docs/community-feed/PLAN.md 5.9) */
const EVERY_MS = 20_000;

/**
 * While the tab is in view, check every 20 seconds whether posts have come
 * since the ones on the page. It asks as soon as the page opens or comes
 * back into view, too. Nothing is asked for while it's hidden, and a check
 * that fails is just tried again at the next one.
 */
export function useNewPosts(
  /** When the posts on the page were loaded, in milliseconds; null: they haven't been */
  since: number | null,
  /** How many there are now (the API stops counting at 51) */
  onFound: (count: number) => void,
): void {
  const found = useRef(onFound);
  useEffect(() => {
    found.current = onFound;
  });

  useEffect(() => {
    if (since === null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running: AbortController | null = null;

    const stop = () => {
      clearTimeout(timer);
      timer = undefined;
      running?.abort();
      running = null;
    };
    const check = async () => {
      const mine = new AbortController();
      running = mine;
      try {
        const { count } = await communityApi.newSince(since, mine.signal);
        if (!mine.signal.aborted && count > 0) found.current(count);
      } catch {
        // No connection, or the feed was switched off: the next check finds out
      }
      if (!mine.signal.aborted) timer = setTimeout(() => void check(), EVERY_MS);
    };
    const onVisible = () => {
      stop();
      if (document.visibilityState === 'visible') void check();
    };

    onVisible();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      stop();
    };
  }, [since]);
}
