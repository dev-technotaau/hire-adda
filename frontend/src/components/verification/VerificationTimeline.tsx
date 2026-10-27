'use client';

import { formatDate } from '@/lib/utils';
import { EVENT_LABELS, eventVariant } from '@/lib/verification';
import type { VerificationEvent } from '@/types/verification';

const DOT: Record<string, string> = {
  success: 'bg-[var(--success)]',
  error: 'bg-[var(--error)]',
  warning: 'bg-[var(--warning)]',
  neutral: 'bg-[var(--text-muted)]',
};

function actorName(actor: VerificationEvent['actor']): string | null {
  if (!actor) return null;
  return [actor.firstName, actor.lastName].filter(Boolean).join(' ').trim() || actor.email;
}

/**
 * A request's history, oldest first. Reviewers get every step with who took
 * it; the requester's list only carries the steps meant for them.
 */
export default function VerificationTimeline({
  events,
  showActors = false,
}: {
  events: VerificationEvent[];
  showActors?: boolean;
}) {
  if (events.length === 0) {
    return <p className="text-sm text-[var(--text-muted)]">No history recorded yet.</p>;
  }
  return (
    <ol className="space-y-3">
      {events.map((e) => {
        const who = showActors
          ? (actorName(e.actor) ??
            (e.type === 'EMPLOYER_CONFIRMED' || e.type === 'EMPLOYER_DENIED'
              ? 'previous employer'
              : null))
          : null;
        const automatic = showActors && !who;
        return (
          <li key={e.id} className="flex gap-3">
            <span
              aria-hidden
              className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${DOT[eventVariant(e.type)]}`}
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-[var(--text)]">
                {EVENT_LABELS[e.type] ?? e.type}
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                {formatDate(e.createdAt, 'MMM dd, yyyy, h:mm a')}
                {who ? ` · ${who}` : automatic ? ' · automatic' : ''}
              </p>
              {e.comments && (
                <p className="mt-1 rounded-md bg-[var(--bg-secondary)] px-2.5 py-1.5 text-sm whitespace-pre-line text-[var(--text-secondary)]">
                  {e.comments}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
