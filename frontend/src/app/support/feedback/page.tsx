'use client';

/**
 * /support/feedback?n=<ticket>&t=<token>&r=<rating> — where the buttons in
 * the resolution survey email land. The chosen rating is preselected, but
 * nothing is saved until the person presses Submit: mail scanners open
 * every link in a message, and they must not be able to rate a ticket.
 */

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import PublicLayout from '@/components/layout/PublicLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Textarea from '@/components/ui/Textarea';
import Spinner from '@/components/ui/Spinner';
import { showToast } from '@/components/ui/Toast';
import SatisfactionPicker from '@/components/support/SatisfactionPicker';
import { ticketService } from '@/services/ticket.service';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import type { TicketSatisfaction } from '@/types/ticket';
import type { ApiError } from '@/types/api';

const RATINGS: TicketSatisfaction[] = ['SATISFIED', 'NEUTRAL', 'NOT_SATISFIED'];

function Feedback() {
  const search = useSearchParams();
  const ticketNumber = (search.get('n') || '').toUpperCase();
  const token = search.get('t') || '';
  const preset = search.get('r') as TicketSatisfaction | null;
  const [rating, setRating] = useState<TicketSatisfaction | null>(
    preset && RATINGS.includes(preset) ? preset : null,
  );
  const [comment, setComment] = useState('');
  const [saved, setSaved] = useState(false);

  const valid = /^TKT-\d{6,}$/.test(ticketNumber) && token.length === 32;
  const { data, isLoading, error } = useQuery({
    queryKey: QUERY_KEYS.TICKETS.PUBLIC(ticketNumber),
    queryFn: () => ticketService.getPublicTicket(ticketNumber, token),
    enabled: valid,
    retry: false,
  });
  const ticket = data?.data;

  const save = useMutation({
    mutationFn: () => ticketService.ratePublicTicket(ticketNumber, token, rating!, comment, true),
    onSuccess: () => setSaved(true),
    onError: (e) =>
      showToast.error((e as unknown as ApiError)?.message || "Your feedback couldn't be saved"),
  });

  if (!valid || error) {
    return (
      <Card className="mx-auto max-w-lg text-center">
        <h1 className="text-xl font-semibold text-[var(--text)]">This link isn&apos;t valid</h1>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          Use the buttons in the most recent email about your ticket, or tell us how it went from
          the contact page.
        </p>
        <Link
          href={ROUTES.PUBLIC.CONTACT}
          className="text-primary mt-4 inline-block text-sm hover:underline"
        >
          Contact support
        </Link>
      </Card>
    );
  }
  if (isLoading || !ticket) {
    return (
      <div className="flex justify-center py-20">
        <Spinner size="lg" />
      </div>
    );
  }

  if (saved) {
    return (
      <Card className="mx-auto max-w-lg text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-[var(--success)]" />
        <h1 className="mt-3 text-xl font-semibold text-[var(--text)]">Thank you</h1>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          {rating === 'NOT_SATISFIED'
            ? "We're sorry it isn't sorted. We've reopened your ticket and a senior member of the team will be in touch."
            : 'Your feedback helps us do better for everyone who writes in.'}
        </p>
      </Card>
    );
  }

  return (
    <Card className="mx-auto max-w-lg space-y-4">
      <div>
        <p className="font-mono text-xs text-[var(--text-muted)]">{ticket.ticketNumber}</p>
        <h1 className="mt-1 text-xl font-semibold text-[var(--text)]">How did we do?</h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">{ticket.subject}</p>
      </div>
      {!ticket.canRate ? (
        <p className="text-sm text-[var(--text-secondary)]">
          This ticket is open again, so there&apos;s nothing to rate yet. We&apos;ll ask once
          it&apos;s resolved.
        </p>
      ) : (
        <>
          <SatisfactionPicker
            value={rating}
            onChange={setRating}
            size="lg"
            disabled={save.isPending}
          />
          <Textarea
            label="Anything to add? (optional)"
            rows={3}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={1000}
            placeholder={
              rating === 'NOT_SATISFIED'
                ? "What's still not right?"
                : 'What went well, or what could be better?'
            }
          />
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-[var(--text-muted)]">
              {rating === 'NOT_SATISFIED' ? 'Submitting reopens your ticket.' : ' '}
            </p>
            <Button onClick={() => save.mutate()} isLoading={save.isPending} disabled={!rating}>
              Submit feedback
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}

export default function FeedbackPage() {
  return (
    <PublicLayout>
      <div className="under-public-header bg-[var(--bg-secondary)]">
        <div className="px-4 py-12 sm:px-6 lg:px-8">
          <Suspense
            fallback={
              <div className="flex justify-center py-20">
                <Spinner size="lg" />
              </div>
            }
          >
            <Feedback />
          </Suspense>
        </div>
      </div>
    </PublicLayout>
  );
}
