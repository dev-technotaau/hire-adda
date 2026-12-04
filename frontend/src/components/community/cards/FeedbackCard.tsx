'use client';

import { useEffect, useRef, useState } from 'react';
import { showToast } from '@/components/ui/Toast';
import { communityApi } from '@/lib/community/api';
import { isPlain } from '@/lib/community/feed-state';
import { cn } from '@/lib/utils';
import { FeedbackArt } from './art';
import CardFrame, { CardText } from './CardFrame';
import type { CardProps } from './cards';

/**
 * How useful someone finds the feed, in one tap. The answers are on the
 * staff's Insights page, without who gave them.
 */

const ANSWERS = [
  { rating: 1, face: '😞', name: 'Not useful' },
  { rating: 2, face: '🙂', name: 'Somewhat useful' },
  { rating: 3, face: '😍', name: 'Very useful' },
] as const;

export default function FeedbackCard({ facts, onHide, onDone }: CardProps) {
  const [state, setState] = useState<'ask' | 'sending' | 'thanks'>('ask');
  const thanks = useRef<HTMLDivElement>(null);
  // Set straight away: a second tap can come before the card is drawn again
  const answered = useRef(false);

  // The buttons have gone, so take keyboards and screen readers to what's there now
  useEffect(() => {
    if (state === 'thanks') thanks.current?.focus({ preventScroll: true });
  }, [state]);

  const answer = async (rating: 1 | 2 | 3) => {
    if (answered.current) return;
    answered.current = true;
    setState('sending');
    try {
      await communityApi.feedback(rating, facts.feed !== null && !isPlain(facts.feed.filters));
      setState('thanks');
      onDone?.();
    } catch (err) {
      answered.current = false;
      setState('ask');
      showToast.error(
        'Couldn’t send your answer',
        err instanceof Error ? err.message : 'Please try again.',
      );
    }
  };

  return (
    <CardFrame
      name="feedback"
      art={FeedbackArt}
      label="A quick question"
      title={state === 'thanks' ? 'Thank you!' : 'How useful is this feed?'}
      onHide={onHide}
    >
      {state === 'thanks' ? (
        <div ref={thanks} tabIndex={-1} className="rounded-md outline-none">
          <CardText>Your answer helps us choose what to post.</CardText>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2 @2xs:grid-cols-3">
          {ANSWERS.map(({ rating, face, name }) => (
            <button
              key={rating}
              type="button"
              onClick={() => void answer(rating)}
              aria-disabled={state === 'sending' || undefined}
              data-track-cta={`community_feedback_${rating}`}
              className={cn(
                'flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-xl border border-[var(--card-label)] bg-white px-1.5 py-2 text-center text-xs font-semibold text-[var(--card-heading)] transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--card-focus)] motion-reduce:transition-none @2xs:flex-col @2xs:gap-1',
                state === 'sending' && 'opacity-70',
              )}
            >
              <span aria-hidden="true" className="text-2xl leading-none">
                {face}
              </span>
              <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
            </button>
          ))}
        </div>
      )}
    </CardFrame>
  );
}
