'use client';

import { useState, type CSSProperties, type ReactNode } from 'react';
import { Flag, Forward, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { showToast } from '@/components/ui/Toast';
import { react, useLive } from '@/lib/community/live';
import type { CommunityPost, NotUsefulReason } from '@/lib/community/types';
import { cn } from '@/lib/utils';
import { useCommunityUi, wasCancelled } from './CommunityUi';
import RollingNumber from './RollingNumber';

/**
 * Useful, Not useful and Share (docs/community-feed/PLAN.md 5.6). Nobody
 * needs to sign in: each browser gets one choice, and can change it or take
 * it back. After Not useful, people can say why.
 */

export const REASONS: Array<{ value: NotUsefulReason; label: string }> = [
  { value: 'EXPIRED', label: 'It has expired' },
  { value: 'WRONG_DETAILS', label: 'Wrong details' },
  { value: 'NO_REPLY', label: 'No reply' },
  { value: 'LOOKS_FAKE', label: 'Looks fake' },
];

const DOTS = [0, 60, 120, 180, 240, 300];

/** The small burst around the Useful thumb */
function Burst() {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0">
      {DOTS.map((angle) => (
        <span
          key={angle}
          style={{ '--angle': `${angle}deg` } as CSSProperties}
          className="community-burst absolute top-1/2 left-1/2 -mt-0.5 -ml-0.5 h-1 w-1 rounded-full bg-amber-500"
        />
      ))}
    </span>
  );
}

function Action({
  label,
  name,
  icon,
  count,
  pressed,
  on,
  compact,
  disabled,
  onClick,
}: {
  label: string;
  /** For screen readers, with the count */
  name: string;
  icon: ReactNode;
  count: number | null | undefined;
  pressed?: boolean;
  /** Its colours while it's chosen */
  on?: string;
  compact: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      aria-disabled={disabled || undefined}
      aria-pressed={pressed}
      aria-label={name}
      className={cn(
        'focus-visible:ring-primary/50 inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
        compact ? 'px-2 sm:pointer-fine:min-h-9' : 'flex-1 px-2',
        pressed ? on : 'text-[var(--text-secondary)]',
        disabled ? 'cursor-default' : 'hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]',
      )}
    >
      {icon}
      {!compact && <span className="hidden @[21rem]:inline">{label}</span>}
      {count !== null && count !== undefined && count > 0 && <RollingNumber value={count} />}
    </button>
  );
}

const people = (n: number | null | undefined): string =>
  n ? `, ${n.toLocaleString('en-IN')}` : '';

export default function ReactionBar({
  post,
  compact = false,
}: {
  post: CommunityPost;
  /** Icons and counts only: compact and grid cards */
  compact?: boolean;
}) {
  const { settings, inert, share, report, attempt } = useCommunityUi();
  const { useful, notUseful, share: canShare } = settings.reactions;
  const live = useLive(post.id, !inert);
  // Each press plays its animation again
  const [played, setPlayed] = useState({ useful: 0, notUseful: 0, share: 0 });
  const [asking, setAsking] = useState(false);
  const [said, setSaid] = useState('');

  if (!useful && !notUseful && !canShare) return null;

  const mine = live?.reaction ?? null;

  const choose = async (
    value: 'USEFUL' | 'NOT_USEFUL' | null,
    reason: NotUsefulReason | null = null,
  ) => {
    try {
      await attempt((check) => react(post.id, value, reason, check));
      setSaid(
        value === 'USEFUL'
          ? 'Marked as useful'
          : value === 'NOT_USEFUL'
            ? reason
              ? 'Thanks for telling us'
              : 'Marked as not useful'
            : 'Your choice has been removed',
      );
    } catch (err) {
      setAsking(false);
      if (!wasCancelled(err)) showToast.error((err as Error).message);
    }
  };

  return (
    <div className={cn('border-t border-[var(--border)]', compact ? 'px-2' : 'px-2 sm:px-3')}>
      <div className={cn('flex items-center gap-1 py-1', compact && 'flex-wrap')}>
        {useful && (
          <Action
            label="Useful"
            name={`Useful${people(live?.useful)}`}
            count={live?.useful}
            pressed={mine === 'USEFUL'}
            on="bg-emerald-50 text-emerald-800"
            compact={compact}
            disabled={inert}
            onClick={() => {
              setAsking(false);
              if (mine !== 'USEFUL') setPlayed((p) => ({ ...p, useful: p.useful + 1 }));
              void choose(mine === 'USEFUL' ? null : 'USEFUL');
            }}
            icon={
              <span className="relative inline-flex">
                <ThumbsUp
                  key={played.useful}
                  aria-hidden="true"
                  className={cn(
                    'h-5 w-5 shrink-0',
                    played.useful > 0 && 'community-pop',
                    mine === 'USEFUL' && 'fill-emerald-200',
                  )}
                />
                {played.useful > 0 && <Burst key={`burst-${played.useful}`} />}
              </span>
            }
          />
        )}
        {notUseful && (
          <Action
            label="Not useful"
            name={`Not useful${people(live?.notUseful)}`}
            count={live?.notUseful}
            pressed={mine === 'NOT_USEFUL'}
            on="bg-amber-50 text-amber-900"
            compact={compact}
            disabled={inert}
            onClick={() => {
              const chosen = mine === 'NOT_USEFUL';
              if (!chosen) setPlayed((p) => ({ ...p, notUseful: p.notUseful + 1 }));
              setAsking(!chosen);
              void choose(chosen ? null : 'NOT_USEFUL');
            }}
            icon={
              <ThumbsDown
                key={played.notUseful}
                aria-hidden="true"
                className={cn(
                  'h-5 w-5 shrink-0',
                  played.notUseful > 0 && 'community-tip',
                  mine === 'NOT_USEFUL' && 'fill-amber-200',
                )}
              />
            }
          />
        )}
        {canShare && (
          <Action
            label="Share"
            name={`Share this post${live?.shares ? `, shared ${live.shares.toLocaleString('en-IN')} times` : ''}`}
            count={live?.shares}
            compact={compact}
            disabled={inert || !post.slug}
            onClick={() => {
              setPlayed((p) => ({ ...p, share: p.share + 1 }));
              share(post);
            }}
            icon={
              <Forward
                key={played.share}
                aria-hidden="true"
                className={cn('h-5 w-5 shrink-0', played.share > 0 && 'community-fly')}
              />
            }
          />
        )}
      </div>

      {asking && (
        <div className="animate-slide-down mb-2 rounded-lg bg-[var(--bg-secondary)] p-3">
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm font-medium text-[var(--text)]">
              {live?.reason ? 'Thanks for telling us' : 'What was wrong? (optional)'}
            </p>
            <button
              type="button"
              onClick={() => setAsking(false)}
              aria-label="Close"
              className="-m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text)] sm:pointer-fine:-m-1 sm:pointer-fine:h-8 sm:pointer-fine:w-8"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {REASONS.map((r) => (
              <button
                key={r.value}
                type="button"
                aria-pressed={live?.reason === r.value}
                onClick={() => void choose('NOT_USEFUL', live?.reason === r.value ? null : r.value)}
                className={cn(
                  'focus-visible:ring-primary/50 min-h-11 rounded-full border px-3 text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none sm:pointer-fine:min-h-8',
                  live?.reason === r.value
                    ? 'border-amber-700 bg-amber-100 font-semibold text-amber-900'
                    : 'border-slate-400 bg-white text-[var(--text)] hover:border-slate-600',
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
          {live?.reason === 'LOOKS_FAKE' && (
            <button
              type="button"
              onClick={() => report(post, 'LOOKS_FAKE')}
              className="text-primary mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold hover:underline sm:pointer-fine:min-h-8"
            >
              <Flag className="h-4 w-4 shrink-0" aria-hidden="true" /> Report this post, so our team
              can check it
            </button>
          )}
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </div>
  );
}
