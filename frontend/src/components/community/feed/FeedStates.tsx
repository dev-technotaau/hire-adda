'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import { CloudOff, Coffee, Inbox, RotateCcw, WifiOff, X } from 'lucide-react';
import LostRobot from '@/components/mascot/LostRobot';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import type { CommunityView } from '@/lib/community/types';
import { cn } from '@/lib/utils';
import type { FilterChip } from './filter-names';

/** The feed when there are no posts to show yet, or none at all (docs/community-feed/PLAN.md 5.12). */

const BOX = 'rounded-xl border border-[var(--border)] bg-white shadow-sm';

const Grey = ({ className }: { className: string }) => (
  <div className={cn('animate-shimmer rounded', className)} />
);

/** A grey card in the shape of a post */
export function PostSkeleton({ view = 'full' }: { view?: CommunityView }) {
  return (
    <div className={cn(BOX, 'overflow-hidden')} aria-hidden="true">
      {view === 'grid' && <Grey className="aspect-[4/3] w-full rounded-none" />}
      <div className="space-y-4 p-4">
        <div className="flex items-center gap-3">
          <Grey
            className={cn('shrink-0 rounded-full', view === 'full' ? 'h-11 w-11' : 'h-8 w-8')}
          />
          <div className="flex-1 space-y-2">
            <Grey className="h-3.5 w-32 max-w-full" />
            <Grey className="h-3 w-24 max-w-full" />
          </div>
        </div>
        <div className="space-y-2.5">
          <Grey className="h-5 w-4/5" />
          <Grey className="h-3.5 w-full" />
          <Grey className="h-3.5 w-11/12" />
          {view === 'full' && <Grey className="h-3.5 w-2/3" />}
        </div>
        {view === 'full' && (
          <div className="grid grid-cols-2 gap-3">
            <Grey className="h-10" />
            <Grey className="h-10" />
          </div>
        )}
        <div className="flex gap-2 border-t border-[var(--border)] pt-3">
          <Grey className="h-8 w-20" />
          <Grey className="h-8 w-24" />
          <Grey className="ml-auto h-8 w-16" />
        </div>
      </div>
    </div>
  );
}

export function FeedLoading({ view }: { view: CommunityView }) {
  return (
    <div role="status">
      <span className="sr-only">Loading posts</span>
      <div
        className={cn(
          view === 'grid' ? 'grid grid-cols-1 gap-4 @[36rem]:grid-cols-2' : 'space-y-4',
        )}
      >
        {Array.from({ length: view === 'full' ? 3 : 6 }, (_, i) => (
          <PostSkeleton key={i} view={view} />
        ))}
      </div>
    </div>
  );
}

/** No posts match: each filter can be taken off, to see more */
export function NothingMatches({
  q,
  chips,
  closed,
  onClearSearch,
  onRemove,
  onClear,
  onIncludeClosed,
}: {
  q: string;
  chips: FilterChip[];
  /** How many closed posts do match, when they're left out */
  closed: number;
  onClearSearch: () => void;
  onRemove: (chip: FilterChip) => void;
  onClear: () => void;
  onIncludeClosed: () => void;
}) {
  const remove = (key: string, text: string, run: () => void) => (
    <li key={key} className="max-w-full">
      <Button
        size="sm"
        variant="outline"
        className="h-auto min-h-11 max-w-full py-1.5 text-left sm:pointer-fine:min-h-9"
        rightIcon={<X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
        onClick={run}
      >
        <span className="min-w-0 [overflow-wrap:anywhere]">
          <span className="sr-only">Take off </span>
          {text}
        </span>
      </Button>
    </li>
  );
  return (
    <div className={BOX}>
      <EmptyState
        art={<LostRobot size="list" className="mb-2" />}
        title="No posts match"
        description="Take something off to see more, or try other words."
        action={
          <div className="space-y-4">
            <ul className="flex flex-wrap justify-center gap-2">
              {q && remove('q', `“${q}”`, onClearSearch)}
              {chips.map((chip) =>
                remove(`${chip.key}-${chip.value}`, chip.text, () => onRemove(chip)),
              )}
            </ul>
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={onClear}>Show all posts</Button>
              {closed > 0 && (
                <Button variant="outline" onClick={onIncludeClosed}>
                  Include {closed.toLocaleString('en-IN')} closed {closed === 1 ? 'post' : 'posts'}
                </Button>
              )}
            </div>
          </div>
        }
      />
    </div>
  );
}

export function NothingYet() {
  return (
    <div className={BOX}>
      <EmptyState
        icon={Inbox}
        title="No posts yet"
        description="New posts appear here as soon as they’re shared. You don’t need to reload the page."
      />
    </div>
  );
}

/** The posts couldn't be loaded: nothing is said about whether there are any. */
export function CouldNotLoad({
  message,
  offline,
  busy,
  onRetry,
}: {
  message: string;
  offline: boolean;
  busy: boolean;
  onRetry: () => void;
}) {
  return (
    <div className={BOX} role="alert">
      <EmptyState
        icon={offline ? WifiOff : CloudOff}
        title={offline ? 'You’re offline' : 'The posts couldn’t be loaded'}
        description={offline ? 'Check your connection, then try again.' : message}
        action={
          <Button
            isLoading={busy}
            leftIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
            onClick={onRetry}
          >
            Try again
          </Button>
        }
      />
    </div>
  );
}

/** The feed is switched off (D17), with the message from Settings */
export function FeedOff({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <section className="under-public-header bg-gradient-to-b from-[var(--bg-secondary)] to-[var(--bg)] px-4 sm:px-6">
      <div className="mx-auto flex min-h-[55dvh] max-w-xl flex-col items-center justify-center py-16 text-center">
        <div className="bg-primary-light mb-5 flex h-16 w-16 items-center justify-center rounded-full">
          <Coffee className="text-primary h-8 w-8" aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-bold text-[var(--text)]">Community Feed</h1>
        <p className="mt-2 [overflow-wrap:anywhere] text-[var(--text-secondary)]">{message}</p>
        {children && <div className="mt-6 flex flex-wrap justify-center gap-3">{children}</div>}
      </div>
    </section>
  );
}

const onConnection = (listener: () => void) => {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
};

/** Whether the device has a connection, as far as it knows */
export const useOffline = (): boolean =>
  useSyncExternalStore(
    onConnection,
    () => !navigator.onLine,
    () => false,
  );

/** Shown above posts that are already on the page */
export function OfflineNote() {
  return (
    <p
      role="status"
      className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"
    >
      <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      You’re offline. These posts may have changed, and their buttons need a connection.
    </p>
  );
}
