'use client';

import { useMemo, useState, type DragEvent, type KeyboardEvent } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Modal from '@/components/ui/Modal';
import Skeleton from '@/components/ui/Skeleton';
import { showToast } from '@/components/ui/Toast';
import { PERM } from '@/constants/permissions';
import { NAV_COUNTERS_KEY } from '@/hooks/use-nav-counters';
import { usePermissions } from '@/hooks/use-permissions';
import { useUrlParam } from '@/hooks/use-url-state';
import { errorMessage } from '@/lib/api';
import { postNumber } from '@/lib/community/format';
import {
  dateTimeLabel,
  dayLabel,
  exactTime,
  indiaDay,
  longDay,
  timeLabel,
} from '@/lib/community/india-time';
import { cn } from '@/lib/utils';
import { communityAdmin } from '@/services/community-admin.service';
import type { ScheduledPost } from '@/types/community-admin';
import { COMMUNITY_KEYS } from '../keys';
import { posts as postsLabel } from '../lists/ListDialogs';
import { usePostActions } from '../lists/use-post-actions';
import ScheduleDialog, { timeProblem } from '../ScheduleDialog';
import { monthDays, monthLabel, monthOf, onDay, readMonth, shiftMonth, WEEKDAYS } from './month';
import ScheduledPostDialog from './ScheduledPostDialog';

/**
 * Scheduled posts by day (docs/community-feed/PLAN.md 6.6): a month on
 * wider screens, and a list of days on phones. Dragging a post to another
 * day keeps its time of day. Every post also opens, with a button to change
 * its time, so none of it needs a mouse. All of it is in India time.
 */

/** How many of a day's posts show in the month */
const SHOWN = 4;

type Found = { posts: ScheduledPost[]; more: boolean };

const PROBLEM = { FAILED: 'Failed', MISSED: 'Missed' } as const;

function Entry({
  post,
  className,
  canMove,
  moving,
  onOpen,
  onDrag,
}: {
  post: ScheduledPost;
  className?: string;
  canMove: boolean;
  moving: boolean;
  onOpen: () => void;
  /** Dragging starts with it, and ends with null */
  onDrag: (post: ScheduledPost | null) => void;
}) {
  const problem = post.scheduleProblem;
  return (
    <li className={className}>
      {/* Firefox can't drag a button, so this is one in every other way */}
      <div
        role="button"
        tabIndex={0}
        draggable={canMove}
        aria-label={`${timeLabel(post.scheduledAt)}, ${postNumber(post.number)}: ${post.headline}${
          problem ? `. ${PROBLEM[problem]}` : ''
        }`}
        onClick={onOpen}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          onOpen();
        }}
        onDragStart={(e: DragEvent) => {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', post.id);
          onDrag(post);
        }}
        onDragEnd={() => onDrag(null)}
        className={cn(
          'focus-visible:ring-primary/50 flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 text-sm focus-visible:ring-2 focus-visible:outline-none md:min-h-0 md:flex-col md:items-start md:gap-0 md:py-1 md:text-xs xl:flex-row xl:items-baseline xl:gap-1.5',
          problem
            ? 'border-red-200 bg-red-50 text-red-950 hover:bg-red-100'
            : 'border-blue-200 bg-blue-50 text-blue-950 hover:bg-blue-100',
          canMove && 'md:cursor-grab md:active:cursor-grabbing',
          moving && 'opacity-40',
        )}
      >
        <span className="inline-flex shrink-0 items-center gap-1 font-semibold tabular-nums">
          {problem && <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
          {timeLabel(post.scheduledAt)}
        </span>
        <span dir="auto" className="w-full min-w-0 truncate">
          {post.headline}
        </span>
      </div>
    </li>
  );
}

export default function ScheduleCalendar() {
  const client = useQueryClient();
  const { can } = usePermissions();
  const canMove = can(PERM.COMMUNITY_POSTS_PUBLISH);
  const [param, setParam] = useUrlParam('month', '');
  const [today] = useState(() => indiaDay());
  const month = readMonth(param, today);
  const days = useMemo(() => monthDays(month), [month]);
  const from = days[0];
  const to = days[days.length - 1];

  const key = [...COMMUNITY_KEYS.calendar, from, to];
  const { data, isLoading, isPlaceholderData, error, refetch } = useQuery<Found>({
    queryKey: key,
    queryFn: () => communityAdmin.calendar(from, to),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });

  const byDay = useMemo(() => {
    const found = new Map<string, ScheduledPost[]>();
    for (const post of data?.posts ?? []) {
      const day = indiaDay(post.scheduledAt);
      found.set(day, [...(found.get(day) ?? []), post]);
    }
    return found;
  }, [data]);

  const [dragging, setDragging] = useState<ScheduledPost | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [openedPost, setOpenedPost] = useState<ScheduledPost | null>(null);
  const [openedDay, setOpenedDay] = useState<string | null>(null);
  const [timing, setTiming] = useState<{ post: ScheduledPost; at: string } | null>(null);

  const editor = useQuery({
    queryKey: COMMUNITY_KEYS.editor,
    queryFn: communityAdmin.editor,
    staleTime: 60_000,
  });
  const actions = usePostActions({
    setup: editor.data?.setup ?? null,
    publishers: editor.data?.publishers ?? [],
  });

  const refresh = () => {
    for (const queryKey of [
      COMMUNITY_KEYS.calendar,
      COMMUNITY_KEYS.lists,
      COMMUNITY_KEYS.options,
      NAV_COUNTERS_KEY,
    ]) {
      void client.invalidateQueries({ queryKey });
    }
  };

  /** Where a post shows before the API has answered, and after */
  const show = (id: string, at: string) =>
    client.setQueryData<Found>(
      key,
      (now) =>
        now && {
          ...now,
          posts: now.posts
            .map((p) =>
              p.id === id
                ? { ...p, scheduledAt: at, scheduleProblem: null, scheduleNote: null }
                : p,
            )
            .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt) || a.number - b.number),
        },
    );

  const setTime = async (post: ScheduledPost, at: string) => {
    // A check that's still loading must not put it back
    await client.cancelQueries({ queryKey: COMMUNITY_KEYS.calendar });
    show(post.id, at);
    try {
      await communityAdmin.reschedule(post.id, at);
    } finally {
      refresh();
    }
  };

  const drop = async (post: ScheduledPost, day: string) => {
    const before = post.scheduledAt;
    if (indiaDay(before) === day) return;
    const at = onDay(before, day);
    const problem = timeProblem(at);
    if (problem) {
      showToast.error(`${postNumber(post.number)} can’t go out ${dateTimeLabel(at)}`, {
        description: problem,
        // The day is right; only the time of day has passed
        ...(day === today
          ? {
              action: { label: 'Choose a time', onClick: () => setTiming({ post, at }) },
            }
          : {}),
      });
      return;
    }
    try {
      await setTime(post, at);
      showToast.success(`${postNumber(post.number)} will go out ${dateTimeLabel(at)}`, {
        action: {
          label: 'Undo',
          onClick: () => {
            if (timeProblem(before)) {
              showToast.error('Its earlier time has passed. Choose another one.');
              return;
            }
            setTime({ ...post, scheduledAt: at }, before).then(
              () => showToast.success(`${postNumber(post.number)} is back at its earlier time`),
              (err: unknown) => showToast.error(errorMessage(err, 'It couldn’t be undone.')),
            );
          },
        },
      });
    } catch (err) {
      showToast.error(errorMessage(err, 'Its time couldn’t be changed. Please try again.'));
    }
  };

  const go = (next: string) => setParam(next === monthOf(today) ? '' : next);
  const total = days
    .filter((day) => monthOf(day) === month)
    .reduce((sum, day) => sum + (byDay.get(day)?.length ?? 0), 0);

  const entry = (post: ScheduledPost, className?: string) => (
    <Entry
      key={post.id}
      post={post}
      className={className}
      canMove={canMove}
      moving={dragging?.id === post.id}
      onOpen={() => setOpenedPost(post)}
      onDrag={(now) => {
        setDragging(now);
        if (!now) setOver(null);
      }}
    />
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 aria-live="polite" className="mr-auto text-lg font-semibold text-[var(--text)]">
          {monthLabel(month)}
          {data && !isPlaceholderData && (
            <span className="ml-2 text-sm font-normal text-[var(--text-secondary)]">
              {postsLabel(total)}
            </span>
          )}
        </h2>
        <Button
          variant="outline"
          size="icon"
          className="rounded-lg bg-white"
          aria-label={`Show ${monthLabel(shiftMonth(month, -1))}`}
          onClick={() => go(shiftMonth(month, -1))}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </Button>
        <Button
          variant="outline"
          className="bg-white"
          disabled={month === monthOf(today)}
          onClick={() => go(monthOf(today))}
        >
          This month
        </Button>
        <Button
          variant="outline"
          size="icon"
          className="rounded-lg bg-white"
          aria-label={`Show ${monthLabel(shiftMonth(month, 1))}`}
          onClick={() => go(shiftMonth(month, 1))}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
      <p className="text-sm text-[var(--text-secondary)]">
        Times are in India time.
        {canMove && (
          <>
            <span className="hidden md:inline">
              {' '}
              Drag a post to another day, or open it to change its time.
            </span>
            <span className="md:hidden"> Open a post to change its time.</span>
          </>
        )}
      </p>
      {data?.more && (
        <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">
          Only the first {postsLabel(data.posts.length)} of these weeks are shown. The list has all
          of them.
        </p>
      )}

      {isLoading ? (
        <div role="status">
          <span className="sr-only">Loading the calendar</span>
          <Skeleton variant="rect" height={480} />
        </div>
      ) : !data ? (
        <Card>
          <div role="alert" className="space-y-3 text-sm text-[var(--text-secondary)]">
            <p>{errorMessage(error, 'The calendar couldn’t be loaded.')}</p>
            <Button
              variant="outline"
              leftIcon={<RotateCcw className="h-4 w-4" />}
              onClick={() => void refetch()}
            >
              Try again
            </Button>
          </div>
        </Card>
      ) : (
        <div
          aria-busy={isPlaceholderData}
          className={cn('transition-opacity', isPlaceholderData && 'opacity-60')}
        >
          {total === 0 && (
            <p className="rounded-xl border border-[var(--border)] bg-white px-4 py-8 text-center text-sm text-[var(--text-secondary)] md:hidden">
              No posts are scheduled for {monthLabel(month)}.
            </p>
          )}
          <div
            aria-hidden="true"
            className="hidden grid-cols-7 rounded-t-xl border border-b-0 border-[var(--border)] bg-white text-center text-xs font-semibold text-[var(--text-secondary)] md:grid"
          >
            {WEEKDAYS.map((name) => (
              <span key={name} className="py-2">
                {name.slice(0, 3)}
              </span>
            ))}
          </div>
          <ol className="space-y-3 md:grid md:grid-cols-7 md:gap-px md:space-y-0 md:overflow-hidden md:rounded-b-xl md:border md:border-[var(--border)] md:bg-[var(--border)]">
            {days.map((day) => {
              const due = byDay.get(day) ?? [];
              const outside = monthOf(day) !== month;
              return (
                <li
                  key={day}
                  onDragOver={(e) => {
                    if (!dragging) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (over !== day) setOver(day);
                  }}
                  onDrop={(e) => {
                    if (!dragging) return;
                    e.preventDefault();
                    const post = dragging;
                    setDragging(null);
                    setOver(null);
                    void drop(post, day);
                  }}
                  className={cn(
                    'min-w-0 space-y-1.5 rounded-xl border border-[var(--border)] p-3 md:min-h-28 md:rounded-none md:border-0 md:p-1.5',
                    outside ? 'bg-[var(--bg-secondary)]' : 'bg-white',
                    // On phones, only the month's days that have posts
                    (outside || due.length === 0) && 'hidden md:block',
                    over === day && 'md:ring-primary md:ring-2 md:ring-inset',
                  )}
                >
                  <h3 className="text-sm font-semibold md:text-xs">
                    <span className="text-[var(--text)] md:hidden">
                      {day === today ? `Today, ${dayLabel(day)}` : dayLabel(day)}
                    </span>
                    <span className="sr-only">
                      {longDay(day)}
                      {day === today ? ' (today)' : ''}: {postsLabel(due.length)}
                    </span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'hidden h-6 min-w-6 items-center justify-center rounded-full px-1 tabular-nums md:inline-flex',
                        day === today
                          ? 'bg-primary text-white'
                          : outside
                            ? 'text-[var(--text-secondary)]'
                            : 'text-[var(--text)]',
                      )}
                    >
                      {Number(day.slice(8))}
                    </span>
                  </h3>
                  {due.length > 0 && (
                    <ul className="space-y-1.5 md:space-y-1">
                      {due.map((post, i) => entry(post, i >= SHOWN ? 'md:hidden' : undefined))}
                    </ul>
                  )}
                  {due.length > SHOWN && (
                    <button
                      type="button"
                      onClick={() => setOpenedDay(day)}
                      className="text-primary focus-visible:ring-primary/50 hidden min-h-6 w-full rounded-sm text-left text-xs font-semibold hover:underline focus-visible:ring-2 focus-visible:outline-none md:block"
                    >
                      {due.length - SHOWN} more
                      <span className="sr-only"> on {longDay(day)}</span>
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {openedDay && (
        <Modal isOpen onClose={() => setOpenedDay(null)} title={longDay(openedDay)}>
          <ul className="space-y-1.5">
            {(byDay.get(openedDay) ?? []).map((post) => (
              <Entry
                key={post.id}
                post={post}
                canMove={false}
                moving={false}
                onOpen={() => {
                  setOpenedDay(null);
                  setOpenedPost(post);
                }}
                onDrag={() => undefined}
              />
            ))}
          </ul>
        </Modal>
      )}
      {openedPost && (
        <ScheduledPostDialog
          id={openedPost.id}
          number={openedPost.number}
          actions={{
            ...actions,
            start: (action, target) => {
              setOpenedPost(null);
              actions.start(action, target);
            },
          }}
          onClose={() => setOpenedPost(null)}
        />
      )}
      {timing && (
        <ScheduleDialog
          title={`Change ${postNumber(timing.post.number)}’s time`}
          confirmLabel="Change time"
          initial={timing.at}
          postingFrom={editor.data?.setup.scheduling.from}
          onConfirm={async (at) => {
            await setTime(timing.post, at);
            showToast.success(`${postNumber(timing.post.number)} given a new time`, {
              description: `It will go out on ${exactTime(at)}.`,
            });
            setTiming(null);
          }}
          onClose={() => setTiming(null)}
        />
      )}
      {actions.dialogs}
    </div>
  );
}
