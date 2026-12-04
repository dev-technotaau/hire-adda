'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { communityAdmin } from '@/services/community-admin.service';
import type { PostContent } from '@/types/community-admin';

/** How long after the last change each is asked for again */
export const PREVIEW_MS = 500;
export const CHECK_MS = 1_500;

export const loadPreview = (content: PostContent, postId: string | null, signal: AbortSignal) =>
  communityAdmin.preview(content, postId, signal);
export const loadChecks = (content: PostContent, postId: string | null, signal: AbortSignal) =>
  communityAdmin.check(content, postId, null, signal);

/**
 * Something from the server that follows the post as it's written: its
 * preview, and its checks (docs/community-feed/PLAN.md 6.2). It's asked for
 * after a pause, and an answer for older content is dropped.
 */
export function useFollowing<T>(
  content: PostContent,
  postId: string | null,
  pauseMs: number,
  /** Keep it the same between renders */
  load: (content: PostContent, postId: string | null, signal: AbortSignal) => Promise<T>,
) {
  const [result, setResult] = useState<{ data: T | null; of: PostContent | null; failed: boolean }>(
    { data: null, of: null, failed: false },
  );
  const [tries, setTries] = useState(0);
  const asked = useRef(false);

  useEffect(() => {
    const stop = new AbortController();
    // The first one, and another try, don't wait
    const wait = asked.current ? pauseMs : 0;
    const timer = setTimeout(() => {
      asked.current = true;
      load(content, postId, stop.signal)
        .then((data) => setResult({ data, of: content, failed: false }))
        .catch(() => {
          // The last one stays up until it can be asked for again
          if (!stop.signal.aborted) setResult((old) => ({ ...old, failed: true }));
        });
    }, wait);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [content, postId, pauseMs, load, tries]);

  const retry = useCallback(() => {
    asked.current = false;
    setTries((n) => n + 1);
  }, []);

  return {
    data: result.data,
    /** It's for the post exactly as it is now */
    current: result.of === content,
    failed: result.failed,
    retry,
  };
}
