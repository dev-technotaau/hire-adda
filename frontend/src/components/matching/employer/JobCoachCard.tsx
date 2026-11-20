'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Gauge } from 'lucide-react';
import Card from '@/components/ui/Card';
import Skeleton from '@/components/ui/Skeleton';
import JobCoachPanel from '@/components/matching/employer/JobCoachPanel';
import { recommendationService } from '@/services/recommendation.service';
import { QUERY_KEYS } from '@/constants/config';
import type { JobDraftCoachFields } from '@/types/match';

function CoachSkeleton() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-4 w-3/4" />
      <div className="grid grid-cols-3 gap-2">
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
      </div>
      <Skeleton className="h-20 w-full" />
    </div>
  );
}

/**
 * The job coach on a job's page (the employer job plans, 20 Nov 2026): what
 * limits the job and the changes that would reach more people. The backend
 * says what the plan gets.
 */
export default function JobCoachCard({ jobId, className }: { jobId: string; className?: string }) {
  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.RECOMMENDATIONS.EMPLOYER_COACH(jobId),
    queryFn: () => recommendationService.getEmployerJobCoach(jobId),
    staleTime: 2 * 60 * 1000,
    retry: false,
  });
  const body = data?.data;
  if (!isLoading && !body) return null;
  return (
    <Card className={className}>
      <div className="mb-3 flex items-center gap-2">
        <Gauge className="text-primary h-5 w-5" aria-hidden />
        <h3 className="text-base font-semibold text-[var(--text)]">Job coach</h3>
      </div>
      {isLoading || !body ? <CoachSkeleton /> : <JobCoachPanel data={body} />}
    </Card>
  );
}

/** The fields as they stand, once they've stopped changing for a moment. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  const key = JSON.stringify(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(JSON.parse(key) as T), ms);
    return () => clearTimeout(t);
  }, [key, ms]);
  return settled;
}

/**
 * The job coach while a job is written (the post and edit forms): read again
 * a moment after the matching fields stop changing. Nothing before the job
 * has a title.
 */
export function DraftJobCoach({
  fields,
  className,
}: {
  fields: JobDraftCoachFields;
  className?: string;
}) {
  const settled = useSettled(fields, 1500);
  const ready = (settled.title ?? '').trim().length >= 2;
  const { data, isFetching } = useQuery({
    queryKey: QUERY_KEYS.RECOMMENDATIONS.EMPLOYER_DRAFT_COACH(
      settled as unknown as Record<string, unknown>,
    ),
    queryFn: () => recommendationService.getDraftJobCoach(settled),
    enabled: ready,
    staleTime: 5 * 60 * 1000,
    placeholderData: (previous) => previous,
    retry: false,
  });
  const body = data?.data;
  return (
    <Card className={className}>
      <div className="mb-2 flex items-center gap-2">
        <Gauge className="text-primary h-5 w-5" aria-hidden />
        <h3 className="text-sm font-semibold text-[var(--text)]">Job coach</h3>
        {isFetching && <span className="text-xs text-[var(--text-muted)]">Reading…</span>}
      </div>
      {!ready ? (
        <p className="text-xs text-[var(--text-muted)]">
          Add a title and what the job asks to see who it reaches and what limits it.
        </p>
      ) : body ? (
        <JobCoachPanel data={body} draft />
      ) : (
        <CoachSkeleton />
      )}
    </Card>
  );
}
