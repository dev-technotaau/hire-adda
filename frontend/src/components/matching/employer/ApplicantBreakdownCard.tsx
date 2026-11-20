'use client';

import { useQuery } from '@tanstack/react-query';
import { ClipboardCheck } from 'lucide-react';
import Card from '@/components/ui/Card';
import Skeleton from '@/components/ui/Skeleton';
import ApplicantBreakdownPanel from '@/components/matching/employer/ApplicantBreakdownPanel';
import { recommendationService } from '@/services/recommendation.service';
import { QUERY_KEYS } from '@/constants/config';

/**
 * An applicant's (or a candidate's) match breakdown in a card (the employer
 * job plans, 20 Nov 2026): for an application, against the job they applied
 * to; for a candidate, against the job given. The backend says what the
 * plan gets: the whole breakdown, or the match with its top reasons.
 */
export default function ApplicantBreakdownCard({
  applicationId,
  candidateId,
  jobId,
  title = 'Match breakdown',
  className,
}: {
  applicationId?: string;
  candidateId?: string;
  jobId?: string;
  title?: string;
  className?: string;
}) {
  const forApplication = Boolean(applicationId);
  const { data, isLoading } = useQuery({
    queryKey: forApplication
      ? QUERY_KEYS.RECOMMENDATIONS.EMPLOYER_APPLICATION_BREAKDOWN(applicationId as string)
      : QUERY_KEYS.RECOMMENDATIONS.EMPLOYER_CANDIDATE_BREAKDOWN(candidateId ?? '', jobId ?? ''),
    queryFn: () =>
      forApplication
        ? recommendationService.getApplicationBreakdown(applicationId as string)
        : recommendationService.getCandidateBreakdown(candidateId as string, jobId as string),
    enabled: forApplication || Boolean(candidateId && jobId),
    staleTime: 60 * 1000,
    retry: false,
  });

  if (isLoading) {
    return (
      <Card className={className}>
        <div className="space-y-2 p-1">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </Card>
    );
  }
  const body = data?.data;
  if (!body || (!body.breakdown && !body.preview)) return null;

  return (
    <Card className={className}>
      <div className="mb-3 flex items-center gap-2">
        <ClipboardCheck className="text-primary h-5 w-5" aria-hidden />
        <h3 className="text-sm font-semibold text-[var(--text)]">{title}</h3>
        {data?.meta?.job && (
          <span className="min-w-0 truncate text-xs text-[var(--text-muted)]">
            for {data.meta.job.title}
          </span>
        )}
      </div>
      <ApplicantBreakdownPanel
        breakdown={body.breakdown}
        preview={body.preview}
        appliedScore={body.appliedScore}
      />
    </Card>
  );
}
