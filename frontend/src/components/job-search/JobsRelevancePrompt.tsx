'use client';

/**
 * "How relevant do you find these jobs?" between the cards of the public job
 * listing (12 Nov 2026): not useful, neutral or very useful, one tap. The
 * answer rates the search on screen (search insights FEEDBACK, read in the
 * super admin's Search insights → Relevance feedback); `onAnswer` sends it.
 *
 * Asked once a visit: after an answer or a "no thanks" it stays away for the
 * rest of the session (sessionStorage). The listing renders it after its
 * results arrive (never on the server), so reading sessionStorage while
 * rendering is safe here.
 */

import { useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import type { RelevanceRating } from '@/lib/search-analytics';

const ASKED_KEY = 'ha_jobs_relevance_asked';

const OPTIONS: Array<{ rating: RelevanceRating; emoji: string; label: string }> = [
  { rating: 1, emoji: '😞', label: 'Not useful' },
  { rating: 2, emoji: '😐', label: 'Neutral' },
  { rating: 3, emoji: '😍', label: 'Very useful' },
];

function alreadyAsked(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(ASKED_KEY) !== null;
  } catch {
    return false;
  }
}

function remember(outcome: 'answered' | 'dismissed') {
  try {
    window.sessionStorage.setItem(ASKED_KEY, outcome);
  } catch {
    // Storage off: asked again on the next page
  }
}

export default function JobsRelevancePrompt({
  onAnswer,
}: {
  onAnswer: (rating: RelevanceRating) => void;
}) {
  const [phase, setPhase] = useState<'ask' | 'thanks' | 'hidden'>(() =>
    alreadyAsked() ? 'hidden' : 'ask',
  );
  if (phase === 'hidden') return null;

  const answer = (rating: RelevanceRating) => {
    onAnswer(rating);
    remember('answered');
    setPhase('thanks');
  };
  const dismiss = () => {
    remember('dismissed');
    setPhase('hidden');
  };

  return (
    <div
      role="region"
      aria-label="Rate these job results"
      className="border-secondary/25 from-secondary-50 to-primary-50 @container relative overflow-hidden rounded-2xl border bg-gradient-to-br via-white p-4 pr-10 sm:p-5 sm:pr-11"
    >
      <div
        aria-hidden="true"
        className="bg-secondary/15 pointer-events-none absolute -top-14 -left-10 h-36 w-36 rounded-full blur-3xl"
      />
      {phase === 'ask' && (
        <Tooltip content="Don't ask me" className="absolute top-2 right-2">
          <button
            type="button"
            onClick={dismiss}
            aria-label="Don't ask me about these results"
            className="rounded-full p-1.5 text-[var(--text-muted)] transition-colors hover:bg-white hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </Tooltip>
      )}

      {phase === 'ask' ? (
        <div className="relative flex flex-col gap-3 @xl:flex-row @xl:items-center @xl:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-bold text-[var(--text)] @lg:text-base">
              How relevant do you find these jobs?
            </p>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)] @lg:text-sm">
              One tap helps us show you better matches.
            </p>
          </div>
          <div
            role="group"
            aria-label="How relevant these jobs are"
            className="grid shrink-0 grid-cols-3 gap-2"
          >
            {OPTIONS.map((option) => (
              <button
                key={option.rating}
                type="button"
                onClick={() => answer(option.rating)}
                className="group hover:border-secondary/60 flex min-w-0 flex-col items-center gap-1 rounded-xl border border-[var(--border)] bg-white px-2 py-2 text-[11px] font-semibold text-[var(--text-secondary)] shadow-sm transition-all hover:-translate-y-0.5 hover:text-[var(--text)] hover:shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--secondary)] motion-reduce:transition-none motion-reduce:hover:translate-y-0 @xl:w-24 @xl:text-xs"
                data-track-cta={`jobs_relevance_${option.rating}`}
              >
                <span
                  aria-hidden="true"
                  className="text-2xl leading-none transition-transform group-hover:scale-110 motion-reduce:transition-none"
                >
                  {option.emoji}
                </span>
                <span className="max-w-full text-center">{option.label}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div role="status" className="animate-scale-in relative flex items-center gap-3">
          <CheckCircle2 className="h-6 w-6 shrink-0 text-[var(--success)]" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm font-bold text-[var(--text)]">Thanks for telling us!</p>
            <p className="text-xs text-[var(--text-secondary)]">
              Every answer helps us make job matches better.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
