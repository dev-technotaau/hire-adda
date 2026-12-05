'use client';

import { useSyncExternalStore } from 'react';

/**
 * The time, to the minute, for what a card shows by it (5 Dec 2026): a "New"
 * badge, "Hot", a review's "Latest". Null while the page renders on the
 * server and while it hydrates, so the browser's first render is the
 * server's: the two clocks differ by seconds, or by hours on a wrong clock,
 * and a badge one has and the other hasn't breaks the hydration (React
 * #418). Then the browser's own time, kept up to date once a minute for
 * every card on the page.
 */
let minute = 0;
let clock: ReturnType<typeof setInterval> | undefined;
const watchers = new Set<() => void>();

const thisMinute = () => Math.floor(Date.now() / 60_000);

function watch(watcher: () => void): () => void {
  watchers.add(watcher);
  clock ??= setInterval(() => {
    const now = thisMinute();
    if (now === minute) return;
    minute = now;
    watchers.forEach((w) => w());
  }, 30_000);
  return () => {
    watchers.delete(watcher);
    if (watchers.size === 0) {
      clearInterval(clock);
      clock = undefined;
    }
  };
}

const read = () => (minute ||= thisMinute()) * 60_000;
const onServer = () => null;

/** Now, to the minute; null on the server and while hydrating */
export function useClock(): number | null {
  return useSyncExternalStore(watch, read, onServer);
}
