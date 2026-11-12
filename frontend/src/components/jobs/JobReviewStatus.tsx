'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Clock, Pencil, Undo2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { showToast } from '@/components/ui/Toast';
import { jobService } from '@/services/job.service';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { INTEGRITY_STATUS_KEY } from '@/components/company-integrity/IntegrityBanner';
import { NAV_COUNTERS_KEY } from '@/hooks/use-nav-counters';
import { daysLabel } from '@/lib/job-form';
import { formatDate, formatRelativeDate } from '@/lib/utils';
import type { Job } from '@/types/job';
import type { ApiError } from '@/types/api';

/**
 * Where a job stands with our team, for the employer's job page and edit
 * form. Review (backend services/job-review.service.ts): waiting (with a way
 * to take it back), not approved (with the reason), or taken back. And a live
 * job our team took down, with the reason (admin.service, 11 Nov 2026).
 * Nothing otherwise.
 */
export default function JobReviewStatus({
  job,
  canManage,
  showEditLink = true,
}: {
  job: Pick<Job, 'id' | 'status' | 'review' | 'closedReason' | 'closedNote' | 'closedAt'>;
  canManage: boolean;
  /** Off on the edit form itself */
  showEditLink?: boolean;
}) {
  const queryClient = useQueryClient();
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const review = job.review;

  const withdraw = useMutation({
    mutationFn: () => jobService.withdrawJobReview(job.id),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.JOBS.DETAIL(job.id) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.JOBS.MY_JOBS });
      queryClient.invalidateQueries({ queryKey: INTEGRITY_STATUS_KEY });
      queryClient.invalidateQueries({ queryKey: NAV_COUNTERS_KEY });
      showToast.success(
        res.data?.creditReturned
          ? 'Taken back from review: it is a draft again, and its job credit is back on your plan'
          : 'Taken back from review: it is a draft again',
      );
      setConfirmWithdraw(false);
    },
    onError: (err) => {
      showToast.error((err as unknown as ApiError).message || "It couldn't be taken back");
    },
  });

  if (job.status === 'PENDING_REVIEW') {
    const live = review?.liveDays
      ? `It stays live for ${daysLabel(review.liveDays)} from then`
      : 'It stays live for as long as your plan allows from then';
    const close = review?.deadlineDays
      ? `, and applications close after ${daysLabel(review.deadlineDays)}`
      : '';
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--info)]/30 bg-[var(--info-light)] p-4 text-sm sm:flex-row sm:items-start">
        <Clock className="text-primary mt-0.5 h-5 w-5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1 text-[var(--text)]">
          <p className="font-semibold">Waiting for our team&apos;s review</p>
          <p className="mt-1 text-[var(--text-secondary)]">
            {review ? `Sent ${formatRelativeDate(review.submittedAt)}. ` : ''}
            It goes live as soon as it&apos;s approved. {live}
            {close}. You can still edit it while it waits; we&apos;ll tell you as soon as it&apos;s
            decided.
          </p>
        </div>
        {canManage && (
          <Button
            size="sm"
            variant="outline"
            className="shrink-0 self-start"
            leftIcon={<Undo2 className="h-4 w-4" />}
            onClick={() => setConfirmWithdraw(true)}
            tooltip="Make it a draft again and get its job credit back"
          >
            Take back from review
          </Button>
        )}
        <Modal
          isOpen={confirmWithdraw}
          onClose={() => setConfirmWithdraw(false)}
          title="Take this job back from review?"
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <Button variant="outline" onClick={() => setConfirmWithdraw(false)}>
                Keep it in review
              </Button>
              <Button
                variant="destructive"
                isLoading={withdraw.isPending}
                onClick={() => withdraw.mutate()}
              >
                Take it back
              </Button>
            </div>
          }
        >
          <p className="text-sm text-[var(--text-secondary)]">
            It becomes a draft and our team stops reviewing it.
            {review?.creditSpent ? ' The job credit it used goes back on your plan.' : ''} You can
            send it again from Edit whenever it&apos;s ready.
          </p>
        </Modal>
      </div>
    );
  }

  if (job.status === 'DRAFT' && review?.decision === 'REJECTED') {
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--error)]/30 bg-[var(--error-light)] p-4 text-sm sm:flex-row sm:items-start">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--error)]" aria-hidden />
        <div className="min-w-0 flex-1 text-[var(--text)]">
          <p className="font-semibold">
            Not approved by our team
            {review.decidedAt ? ` on ${formatDate(review.decidedAt)}` : ''}
          </p>
          {review.note && (
            <p className="mt-1 break-words text-[var(--text-secondary)]">
              <span className="font-medium text-[var(--text)]">Why: </span>
              {review.note}
            </p>
          )}
          <p className="mt-1 text-[var(--text-secondary)]">
            It is a draft again.
            {review.creditSpent ? ' The job credit it used is back on your plan.' : ''} Fix what our
            team pointed out and send it again.
          </p>
        </div>
        {canManage && showEditLink && (
          <Link href={ROUTES.EMPLOYER.JOB_EDIT(job.id)} className="shrink-0 self-start">
            <Button size="sm" leftIcon={<Pencil className="h-4 w-4" />}>
              Edit and send again
            </Button>
          </Link>
        )}
      </div>
    );
  }

  // Taken down while it was live: the employer can't reopen a closed job, so
  // the way back is a copy (Clone on the job's page)
  if (job.status === 'CLOSED' && job.closedReason === 'CLOSED_BY_ADMIN' && job.closedNote) {
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--error)]/30 bg-[var(--error-light)] p-4 text-sm sm:flex-row sm:items-start">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--error)]" aria-hidden />
        <div className="min-w-0 flex-1 text-[var(--text)]">
          <p className="font-semibold">
            Taken down by our team{job.closedAt ? ` on ${formatDate(job.closedAt)}` : ''}
          </p>
          <p className="mt-1 break-words text-[var(--text-secondary)]">
            <span className="font-medium text-[var(--text)]">Why: </span>
            {job.closedNote}
          </p>
          <p className="mt-1 text-[var(--text-secondary)]">
            Candidates can no longer find it or apply. To post it again, use Clone on this
            job&apos;s page: it makes a draft copy you can fix and post. If you think this was a
            mistake, contact support.
          </p>
        </div>
      </div>
    );
  }

  if (job.status === 'DRAFT' && review?.decision === 'WITHDRAWN') {
    return (
      <p className="rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-3 text-sm text-[var(--text-secondary)]">
        You took this job back from review. Send it again from Edit whenever it&apos;s ready.
      </p>
    );
  }

  return null;
}
