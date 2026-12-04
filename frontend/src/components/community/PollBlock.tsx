'use client';

import { useId, useState } from 'react';
import { BarChart3, Check } from 'lucide-react';
import Button from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import { dateTimeLabel } from '@/lib/community/india-time';
import { useLive, vote } from '@/lib/community/live';
import type { CommunityPost, PostPoll } from '@/lib/community/types';
import { cn } from '@/lib/utils';
import { useCommunityUi, wasCancelled } from './CommunityUi';

/**
 * A post's poll (docs/community-feed/PLAN.md 5.6). Nobody needs to sign in:
 * each browser votes once, and can change its vote until the poll ends.
 * Staff choose when the results show.
 */

const votesLabel = (n: number): string =>
  `${n.toLocaleString('en-IN')} ${n === 1 ? 'person has' : 'people have'} voted`;

export default function PollBlock({ post, poll }: { post: CommunityPost; poll: PostPoll }) {
  const { inert, settings, attempt } = useCommunityUi();
  const live = useLive(post.id, !inert)?.poll ?? null;
  const group = useId();
  const [changing, setChanging] = useState(false);
  const [ticked, setTicked] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const ended = poll.closed || live?.closed === true;
  const open = !ended && settings.reactions.polls;
  const mine = live?.mine ?? null;
  const results = live?.results ?? null;
  const choosing = open && (mine === null || changing);
  const chosen = ticked ?? mine ?? [];

  const send = async (options: string[], key: string) => {
    if (inert || busy) return;
    setBusy(key);
    try {
      await attempt((check) => vote(post.id, options, check));
      setChanging(false);
      setTicked(null);
    } catch (err) {
      if (!wasCancelled(err)) showToast.error((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const share = (key: string): number =>
    results && results.voters > 0
      ? Math.round(((results.votes[key] ?? 0) / results.voters) * 100)
      : 0;

  return (
    <div
      role="group"
      aria-labelledby={`${group}-question`}
      className="rounded-xl border border-[var(--border)] p-3 sm:p-4"
    >
      <p
        id={`${group}-question`}
        dir="auto"
        className="flex gap-2 text-base font-semibold [overflow-wrap:anywhere] text-[var(--text)]"
      >
        <BarChart3 className="text-primary mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        {poll.question || 'Poll'}
      </p>
      {choosing && poll.multiple && (
        <p className="mt-1 text-sm text-[var(--text-secondary)]">Choose one or more.</p>
      )}

      <ul className="mt-3 space-y-2">
        {poll.options.map((option) => {
          const isMine = mine?.includes(option.key) ?? false;
          const percent = share(option.key);
          const count = results?.votes[option.key] ?? 0;
          const inside = (
            <>
              {results && (
                <span
                  aria-hidden="true"
                  style={{ width: `${percent}%` }}
                  className={cn(
                    'absolute inset-y-0 left-0 transition-[width] duration-500 motion-reduce:transition-none',
                    isMine ? 'bg-blue-200' : 'bg-slate-200',
                  )}
                />
              )}
              <span
                dir="auto"
                className={cn(
                  'relative min-w-0 flex-1 text-left text-sm [overflow-wrap:anywhere] text-[var(--text)]',
                  isMine && 'font-semibold',
                )}
              >
                {option.text || 'Option'}
              </span>
              {isMine && (
                <>
                  <Check className="relative h-4 w-4 shrink-0 text-blue-900" aria-hidden="true" />
                  <span className="sr-only">(your vote)</span>
                </>
              )}
              {results && (
                <span className="relative shrink-0 text-sm font-semibold text-[var(--text)] tabular-nums">
                  {percent}%<span className="sr-only">, {votesLabel(count)} for this</span>
                </span>
              )}
            </>
          );
          const box =
            'relative flex min-h-11 w-full items-center gap-2.5 overflow-hidden rounded-lg border px-3 py-2';

          if (!choosing) {
            return (
              <li key={option.key} className={cn(box, 'border-[var(--border)]')}>
                {inside}
              </li>
            );
          }
          if (poll.multiple) {
            return (
              <li key={option.key}>
                <label
                  className={cn(
                    box,
                    'has-[:focus-visible]:ring-primary/50 border-slate-400 has-[:focus-visible]:ring-2',
                    inert ? 'cursor-default' : 'cursor-pointer hover:border-slate-600',
                  )}
                >
                  <input
                    type="checkbox"
                    className="accent-primary relative z-10 h-4 w-4 shrink-0"
                    checked={chosen.includes(option.key)}
                    disabled={inert || busy !== null}
                    onChange={(e) =>
                      setTicked(
                        e.target.checked
                          ? [...chosen, option.key]
                          : chosen.filter((key) => key !== option.key),
                      )
                    }
                  />
                  {inside}
                </label>
              </li>
            );
          }
          return (
            <li key={option.key}>
              <button
                type="button"
                aria-disabled={inert || busy !== null || undefined}
                onClick={() => void send([option.key], option.key)}
                className={cn(
                  box,
                  'focus-visible:ring-primary/50 border-slate-400 focus-visible:ring-2 focus-visible:outline-none',
                  inert ? 'cursor-default' : 'hover:border-primary hover:bg-blue-50',
                  busy === option.key && 'border-primary bg-blue-50',
                )}
              >
                <span className="sr-only">Vote for </span>
                {inside}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-[var(--text-secondary)]">
        {choosing && poll.multiple && (
          <Button
            size="sm"
            className="min-h-11 sm:pointer-fine:min-h-8"
            isLoading={busy === 'all'}
            disabled={inert || chosen.length === 0}
            onClick={() => void send(chosen, 'all')}
          >
            {mine ? 'Save my vote' : 'Vote'}
          </Button>
        )}
        <span aria-live="polite">
          {results
            ? votesLabel(results.voters)
            : mine
              ? 'Thanks for voting.'
              : choosing && poll.results === 'AFTER_VOTE'
                ? 'You’ll see the results after you vote.'
                : ''}
        </span>
        {!results && poll.results === 'AFTER_END' && !ended && (
          <span>Results show when the poll ends.</span>
        )}
        {ended ? (
          <span>This poll has ended.</span>
        ) : !open ? (
          <span>Voting is off at the moment.</span>
        ) : (
          poll.closesAt && <span>Ends {dateTimeLabel(poll.closesAt)}</span>
        )}
        {open && mine && (
          <button
            type="button"
            onClick={() => {
              setChanging(!changing);
              setTicked(null);
            }}
            className="text-primary inline-flex min-h-11 items-center font-semibold hover:underline sm:pointer-fine:min-h-8"
          >
            {changing ? 'Keep my vote' : 'Change my vote'}
          </button>
        )}
      </div>
    </div>
  );
}
