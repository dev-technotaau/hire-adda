'use client';

import { useSyncExternalStore } from 'react';
import Tooltip from '@/components/ui/Tooltip';
import { exactTime, timeAgo } from '@/lib/community/india-time';

/** The time, kept up to date once a minute for every "5 min ago" on the page */
let minute = 0;
let clock: ReturnType<typeof setInterval> | undefined;
const watchers = new Set<() => void>();

const thisMinute = () => Math.floor(Date.now() / 60_000);

function watch(watcher: () => void): () => void {
  watchers.add(watcher);
  clock ??= setInterval(() => {
    minute = thisMinute();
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

const read = () => (minute ||= thisMinute());

/** How long ago something was. Hover or focus shows the exact time, in India time. */
export default function TimeAgo({ at, before = '' }: { at: string; before?: string }) {
  useSyncExternalStore(watch, read, read);
  return (
    <Tooltip content={exactTime(at)} inline>
      <time
        dateTime={at}
        tabIndex={0}
        // The server's page can be a minute older than the browser's clock
        suppressHydrationWarning
        className="focus-visible:ring-primary/40 rounded-sm focus-visible:ring-2 focus-visible:outline-none"
      >
        {before}
        {timeAgo(at)}
      </time>
    </Tooltip>
  );
}
