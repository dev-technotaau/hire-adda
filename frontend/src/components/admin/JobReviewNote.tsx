'use client';

import { AlertTriangle, Clock } from 'lucide-react';
import { daysLabel } from '@/lib/job-form';
import { formatDate, formatRelativeDate } from '@/lib/utils';
import type { Job } from '@/types/job';

/**
 * A job's review before going live, for staff on its page (backend
 * services/job-review.service.ts): waiting, with what approving does, or the
 * reason it was sent back. The page's own Approve and Reject buttons decide
 * it as a review; nothing for a job that never went to review.
 */
export default function JobReviewNote({
  job,
}: {
  job: Pick<Job, 'status' | 'review'> & { company?: { companyName?: string } | null };
}) {
  const review = job.review;

  if (job.status === 'PENDING_REVIEW') {
    return (
      <div className="flex gap-3 rounded-xl border border-[var(--info)]/30 bg-[var(--info-light)] p-4 text-sm">
        <Clock className="text-primary mt-0.5 h-5 w-5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1 text-[var(--text)]">
          <p className="font-semibold">Waiting for review</p>
          <p className="mt-1 text-[var(--text-secondary)]">
            {job.company?.companyName ?? 'The company'} isn&apos;t verified, so this job goes live
            only when someone approves it.{' '}
            {review ? `It was sent ${formatRelativeDate(review.submittedAt)}. ` : ''}
            Approve puts it live
            {review?.liveDays ? ` for ${daysLabel(review.liveDays)}` : ''}
            {review?.deadlineDays
              ? `, with applications closing after ${daysLabel(review.deadlineDays)}`
              : ''}
            ; Reject sends it back to the employer as a draft with your reason
            {review?.creditSpent ? ' and returns their job credit' : ''}.
          </p>
        </div>
      </div>
    );
  }

  if (job.status === 'DRAFT' && review?.decision === 'REJECTED') {
    return (
      <div className="flex gap-3 rounded-xl border border-[var(--error)]/30 bg-[var(--error-light)] p-4 text-sm">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--error)]" aria-hidden />
        <div className="min-w-0 flex-1 text-[var(--text)]">
          <p className="font-semibold">
            Sent back to the employer{review.decidedAt ? ` on ${formatDate(review.decidedAt)}` : ''}
          </p>
          {review.note && (
            <p className="mt-1 break-words text-[var(--text-secondary)]">Why: {review.note}</p>
          )}
        </div>
      </div>
    );
  }

  return null;
}
