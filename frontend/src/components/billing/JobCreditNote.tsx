'use client';

import { Lock } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useEntitlements } from '@/hooks/use-entitlements';
import type { ApiError } from '@/types/api';

/**
 * A job credit pays for one period of a job being live: the plan's job
 * validity from when it was paid (9 Nov 2026, backend services/job-credit.ts).
 * Posting spends one. Putting a job live again (publishing or scheduling a
 * copy, reopening one) is free inside its paid period and spends a new credit
 * outside it.
 */

/**
 * Whether the job's paid period is running: paid for, and not past its end,
 * now or at `at` (a scheduled publish time).
 */
export function jobPaidPeriodRunning(
  job: { jobCreditAt?: string | null; paidUntil?: string | null },
  at?: Date,
): boolean {
  if (!job.jobCreditAt) return false;
  return !job.paidUntil || new Date(job.paidUntil).getTime() > (at ?? new Date()).getTime();
}

/** The server's "no job credit available" for putting a job live. */
export function isOutOfJobCredits(err: unknown): boolean {
  return (err as ApiError | undefined)?.code === 'JOB_CREDIT_REQUIRED';
}

/**
 * On a draft not yet paid for (a copy): what publishing it takes. `action`
 * 'review': a company that isn't verified sends it to our team instead
 * (backend job-review.service.ts), and the credit comes back if it isn't
 * approved.
 */
export function JobCreditNote({
  onBuy,
  action = 'schedule',
}: {
  onBuy: () => void;
  action?: 'schedule' | 'review';
}) {
  const { remaining } = useEntitlements();
  const left = remaining('JOB_POST');
  const box = 'flex items-start gap-2 rounded-lg border p-3 text-xs';
  const doing =
    action === 'review' ? 'Sending it to our team for review' : 'Scheduling it to publish';

  if (left <= 0) {
    return (
      <div className={`${box} border-red-200 bg-red-50 text-red-900`}>
        <Lock className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden />
        <div className="flex-1">
          <p>
            This copy hasn&apos;t been paid for. {doing} uses 1 job credit, and you have none left.
          </p>
          <Button variant="primary" size="sm" className="mt-2" onClick={onBuy}>
            Buy a job plan
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className={`${box} border-amber-200 bg-amber-50 text-amber-900`}>
      <Lock className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden />
      <p>
        This copy hasn&apos;t been paid for. {doing} uses 1 job credit ({left} left) when you save.
        {action === 'review'
          ? " Its live time counts from the approval, and the credit comes back if it isn't approved."
          : ' Its live time counts from the publish date.'}
      </p>
    </div>
  );
}
