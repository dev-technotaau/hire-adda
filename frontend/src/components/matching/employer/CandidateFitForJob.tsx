'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Select from '@/components/ui/Select';
import ApplicantBreakdownCard from '@/components/matching/employer/ApplicantBreakdownCard';
import { jobService } from '@/services/job.service';
import { QUERY_KEYS } from '@/constants/config';

/**
 * A candidate's fit for one of the company's live jobs, on their profile
 * (the employer plans, 20 Nov 2026): the breakdown against the job picked,
 * the one they came from (`?forJob=`) first. The backend says what the plan
 * gets (Standard, Premium, CV Pro and Enterprise: the whole breakdown; the
 * rest: the match with its top reasons). Nothing without a live job.
 */
export default function CandidateFitForJob({
  candidateId,
  initialJobId,
}: {
  /** Profile or user id */
  candidateId: string;
  /** The job they came from */
  initialJobId?: string | null;
}) {
  const { data } = useQuery({
    queryKey: [...QUERY_KEYS.JOBS.MY_JOBS, 'fit-picker', 'OPEN'],
    queryFn: () => jobService.getMyJobs(1, 50, 'OPEN'),
    staleTime: 5 * 60 * 1000,
  });
  const jobs = data?.data?.items ?? [];
  const [picked, setPicked] = useState<string | null>(null);
  const jobId =
    picked ??
    (initialJobId && jobs.some((j) => j.id === initialJobId) ? initialJobId : jobs[0]?.id);
  if (!jobs.length || !jobId) return null;

  return (
    <div className="space-y-2">
      {jobs.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-[var(--text-secondary)]">Fit for</span>
          <div className="w-72 max-w-full">
            <Select
              size="sm"
              searchable={jobs.length > 8}
              clearable={false}
              options={jobs.map((j) => ({ value: j.id, label: j.title }))}
              value={jobId}
              onChange={(value) => setPicked(value || null)}
            />
          </div>
        </div>
      )}
      <ApplicantBreakdownCard
        candidateId={candidateId}
        jobId={jobId}
        title={
          jobs.length > 1
            ? 'How they fit the job'
            : `How they fit ${jobs.find((j) => j.id === jobId)?.title ?? 'your job'}`
        }
      />
    </div>
  );
}
