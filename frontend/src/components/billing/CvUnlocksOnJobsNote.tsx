'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, KeyRound, MapPin } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { useEntitlements } from '@/hooks/use-entitlements';
import { useTeamContext } from '@/hooks/use-team-context';
import { jobService } from '@/services/job.service';
import { ROUTES } from '@/constants/routes';
import { QUERY_KEYS } from '@/constants/config';

/** Live jobs listed before "All live jobs" */
const SHOWN = 5;

/**
 * Find Candidates without a CV Database plan, for a plan whose CV unlocks are
 * spent on job matches (Standard, Premium; 19 Nov 2026). Those plans don't
 * search the CV database: each live job's page lists the candidates who match
 * it ("Candidates matching this job"), and the unlocks open their contacts.
 * The search page offered only the CV Database upgrade, so nothing said where
 * the unlocks go. Shown above that offer, with links to the live jobs.
 */
export default function CvUnlocksOnJobsNote() {
  const { hasFeature, remaining } = useEntitlements();
  const team = useTeamContext();
  const left = remaining('CV_UNLOCK');
  // Job matches need a job-posting plan, and unlocking them contact access
  // (the unlock's own gate: CV database access or contact access)
  const spendsOnMatches =
    !hasFeature('feature.cv_db_access') &&
    hasFeature('feature.job_post') &&
    hasFeature('feature.contact_details') &&
    left > 0;
  const canSeeJobs = team.can('jobs.view');

  const { data, isSuccess } = useQuery({
    queryKey: [...QUERY_KEYS.JOBS.MY_JOBS, 1, SHOWN, 'OPEN'],
    queryFn: () => jobService.getMyJobs(1, SHOWN, 'OPEN'),
    enabled: spendsOnMatches && canSeeJobs,
    staleTime: 60_000,
  });

  if (!spendsOnMatches) return null;

  const jobs = data?.data?.items ?? [];
  const total = data?.data?.total ?? jobs.length;
  const unlocks = `${left} CV unlock${left === 1 ? '' : 's'}`;

  return (
    <Card className="border-primary/20 bg-primary-50/20">
      <div className="flex items-start gap-3">
        <div className="bg-primary/10 text-primary flex h-10 w-10 flex-none items-center justify-center rounded-lg">
          <KeyRound className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-[var(--text)]">
            Your plan has {unlocks} for candidates who match your jobs
          </h2>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Each live job&apos;s page lists the candidates who match it, under &ldquo;Candidates
            matching this job&rdquo;. Unlocking one&apos;s contact details there uses 1 CV unlock.
            Searching the whole CV database needs a CV Database plan.
          </p>

          {canSeeJobs && isSuccess && jobs.length > 0 && (
            <div className="mt-3">
              <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg)]">
                {jobs.map((job) => (
                  <li key={job.id}>
                    <Link
                      href={ROUTES.EMPLOYER.JOB_DETAIL(job.id)}
                      className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-[var(--bg-tertiary)]"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-[var(--text)]">
                          {job.title}
                        </span>
                        {job.location && (
                          <span className="flex min-w-0 items-center gap-1 text-xs text-[var(--text-muted)]">
                            <MapPin className="h-3 w-3 flex-none" />
                            <span className="truncate">{job.location}</span>
                          </span>
                        )}
                      </span>
                      <span className="text-primary inline-flex flex-none items-center gap-0.5 text-xs font-medium">
                        See matches <ChevronRight className="h-3.5 w-3.5" />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              {total > jobs.length && (
                <Link
                  href={`${ROUTES.EMPLOYER.MY_JOBS}?tab=OPEN`}
                  className="text-primary mt-2 inline-block text-sm font-medium hover:underline"
                >
                  All {total} live jobs
                </Link>
              )}
            </div>
          )}

          {canSeeJobs && isSuccess && jobs.length === 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <p className="text-sm text-[var(--text-muted)]">
                You have no live jobs right now. A job&apos;s page lists its matches once it&apos;s
                live.
              </p>
              {team.can('jobs.manage') && (
                <Link href={ROUTES.EMPLOYER.POST_JOB}>
                  <Button variant="outline" size="sm">
                    Post a Job
                  </Button>
                </Link>
              )}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
