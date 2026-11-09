'use client';

import Link from 'next/link';
import { Clock, ShieldCheck } from 'lucide-react';
import Button from '@/components/ui/Button';
import { ROUTES } from '@/constants/routes';
import { useTeamContext } from '@/hooks/use-team-context';
import { useJobReviewMode } from '@/hooks/use-job-review-mode';

/**
 * For an employer whose company isn't verified (backend
 * services/job-review.service.ts): its jobs wait for our team before they go
 * live and can't be scheduled, and verifying the company ends both. Shown on
 * the job forms, My Jobs, a job's page and the dashboard; nothing for a
 * verified company.
 */
export default function JobReviewBanner({ className }: { className?: string }) {
  const team = useTeamContext();
  const { needsReview, jobsInReview, verificationPending } = useJobReviewMode();
  if (!needsReview) return null;

  // On a team, verifying is the owner's (or a seat with the permission)
  const canVerify = team.can('company.verification');
  const waiting =
    jobsInReview > 0
      ? ` ${jobsInReview === 1 ? '1 of your jobs is' : `${jobsInReview} of your jobs are`} waiting for review now.`
      : '';

  return (
    <div
      className={`flex flex-col gap-3 rounded-xl border border-[var(--warning)]/30 bg-[var(--warning-light)] p-4 text-sm sm:flex-row sm:items-start ${className ?? ''}`}
    >
      {verificationPending ? (
        <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[var(--warning-dark)]" aria-hidden />
      ) : (
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[var(--warning-dark)]" aria-hidden />
      )}
      <div className="min-w-0 flex-1 text-[var(--text)]">
        <p className="font-semibold">
          {verificationPending
            ? 'Your company verification is with our team'
            : 'Verify your company and your jobs go live instantly'}
        </p>
        <p className="mt-1 text-[var(--text-secondary)]">
          {verificationPending
            ? `Until it's approved, our team checks each job before it goes live, and jobs can't be scheduled. Once your company is verified, your jobs go live as soon as you post them, and any job waiting for review goes live straight away.${waiting}`
            : `Your company isn't verified yet, so our team checks each job before it goes live, and jobs can't be scheduled. Verify it with your GST registration, or with your ID if you're an individual or a proprietor, and your jobs go live as soon as you post them, with no review.${waiting}`}
          {!canVerify && !verificationPending && <> Ask your company&apos;s owner to verify it.</>}
        </p>
      </div>
      {canVerify && (
        <Link href={ROUTES.EMPLOYER.VERIFICATION} className="shrink-0 self-start">
          <Button
            size="sm"
            variant={verificationPending ? 'outline' : 'primary'}
            leftIcon={<ShieldCheck className="h-4 w-4" />}
            tooltip={
              verificationPending
                ? 'See where your verification is'
                : 'Verify your company: its jobs then go live without review'
            }
          >
            {verificationPending ? 'View verification' : 'Verify your company'}
          </Button>
        </Link>
      )}
    </div>
  );
}
