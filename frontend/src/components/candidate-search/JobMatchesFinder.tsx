'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Briefcase, ChevronRight, Database, KeyRound, Users } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import JobMatchedCandidates from '@/components/jobs/JobMatchedCandidates';
import CloseFitsPanel from '@/components/matching/employer/CloseFitsPanel';
import { useEntitlements } from '@/hooks/use-entitlements';
import { useTeamContext } from '@/hooks/use-team-context';
import { useRecommendedCandidates } from '@/hooks/use-recommendations';
import { useUrlParam } from '@/hooks/use-url-state';
import { jobService } from '@/services/job.service';
import { ROUTES } from '@/constants/routes';
import { QUERY_KEYS } from '@/constants/config';

/** Live jobs the picker offers, newest first */
const LIVE_JOBS = 100;

/**
 * Find Candidates for a job-posting plan without the CV database (22 Nov
 * 2026). Free, Standard and Premium don't search the CV database, but every
 * live job has the candidates who match it (GET /recommendations/candidates/
 * :jobId: the company's own open jobs only, up to 30, leaving out the job's
 * applicants and anyone who blocked the company), and Standard's and
 * Premium's CV unlocks are spent on them. Those lived only on each job's
 * page, so an employer who came here met an upgrade wall and the unlocks
 * went unspent (none in production by 19 Nov). Here they pick a live job and
 * get its matches with the job page's own cards, unlocks and close fits; the
 * CV Database offer stays below (PlanGate). The picked job is the CV search's
 * own "Best fit for" parameter (rankForJob), so one link opens the right job
 * on either plan.
 *
 * On Find Candidates the page owns that parameter (28 Nov 2026): it mirrors
 * its filters into the address and doesn't read the address back, so a pick
 * written to the address here was put back at once and the job couldn't be
 * switched. The page passes its own value and setter; the address is the
 * fallback anywhere else.
 */
export default function JobMatchesFinder({
  upgradeHref,
  pickedJobId,
  onPickJob,
}: {
  upgradeHref: string;
  /** The job picked, from the page's own filters (its `rankForJob`) */
  pickedJobId?: string;
  /** Picks a job through the page's filters */
  onPickJob?: (jobId: string) => void;
}) {
  const { hasFeature, remaining, allocated } = useEntitlements();
  const team = useTeamContext();
  const [urlPicked, setUrlPicked] = useUrlParam('rankForJob', '');
  const picked = pickedJobId ?? urlPicked;
  const setPicked = onPickJob ?? setUrlPicked;

  // The CV plans have the whole search instead. Job matches need a job plan,
  // and seeing them the team's candidate-search and job permissions.
  const show =
    !hasFeature('feature.cv_db_access') &&
    hasFeature('feature.job_post') &&
    team.can('candidates.search') &&
    team.can('jobs.view');

  const { data: jobsData, isLoading: jobsLoading } = useQuery({
    queryKey: [...QUERY_KEYS.JOBS.MY_JOBS, 1, LIVE_JOBS, 'OPEN'],
    queryFn: () => jobService.getMyJobs(1, LIVE_JOBS, 'OPEN'),
    enabled: show,
    staleTime: 60_000,
  });
  const jobs = jobsData?.data?.items ?? [];
  const liveTotal = jobsData?.data?.total ?? jobs.length;
  // The picked job while it's live, else the newest live one
  const jobId = jobs.some((job) => job.id === picked) ? picked : (jobs[0]?.id ?? '');

  const {
    data: matchesData,
    isLoading: matchesLoading,
    isError: matchesFailed,
    isSuccess: matchesLoaded,
    refetch: refetchMatches,
  } = useRecommendedCandidates(show ? jobId : '');
  const candidates = matchesData?.data ?? [];

  if (!show) return null;

  const unlimited = hasFeature('feature.cv_unlock_unlimited');
  const unlocks = allocated('CV_UNLOCK');
  const left = remaining('CV_UNLOCK');
  const counter = unlimited
    ? 'Contacts included in your plan'
    : unlocks > 0
      ? `${left} of ${unlocks} CV unlock${unlocks === 1 ? '' : 's'} left`
      : 'No CV unlocks on your plan';
  // The job page's list keeps an empty panel only for a plan with unlocks
  const emptyWithoutUnlocks =
    matchesLoaded && candidates.length === 0 && !unlimited && unlocks <= 0;

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-start gap-3">
          <div className="bg-primary/10 text-primary flex h-10 w-10 flex-none items-center justify-center rounded-lg">
            <Users className="h-5 w-5" aria-hidden />
          </div>
          <div className="min-w-0 flex-1 basis-56">
            <h1 className="text-xl font-bold text-[var(--text)] sm:text-2xl">
              Candidates for your jobs
            </h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Your plan finds the people who match each of your live jobs, best fit first. Searching
              the whole CV database needs a CV Database plan.
            </p>
          </div>
          <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--bg-tertiary)] px-3 py-1 text-xs font-semibold whitespace-nowrap text-[var(--text-secondary)]">
            <KeyRound className="h-3.5 w-3.5" aria-hidden />
            {counter}
          </span>
        </div>

        {jobsLoading ? (
          <div className="mt-4">
            <Skeleton variant="rect" height={64} />
          </div>
        ) : jobs.length === 0 ? (
          <EmptyState
            icon={Briefcase}
            title="No live jobs right now"
            description="Post a job, or reopen one, to see the candidates who match it here."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {team.can('jobs.manage') && (
                  <Link href={ROUTES.EMPLOYER.POST_JOB}>
                    <Button size="sm">Post a Job</Button>
                  </Link>
                )}
                <Link href={ROUTES.EMPLOYER.MY_JOBS}>
                  <Button variant="outline" size="sm">
                    Your Jobs
                  </Button>
                </Link>
              </div>
            }
            className="mt-4 rounded-lg border border-dashed border-[var(--border)] py-8"
          />
        ) : (
          <div className="mt-4 flex flex-wrap items-end gap-x-4 gap-y-2">
            <div className="min-w-0 flex-1 basis-64">
              <Select
                label="Show candidates for"
                options={jobs.map((job) => ({
                  value: job.id,
                  label: job.location ? `${job.title} · ${job.location}` : job.title,
                }))}
                value={jobId}
                onChange={(value) => setPicked(value)}
                searchable={jobs.length > 8}
              />
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pb-2.5 text-sm font-medium">
              <Link
                href={ROUTES.EMPLOYER.JOB_DETAIL(jobId)}
                className="text-primary inline-flex items-center gap-0.5 hover:underline"
              >
                Open this job <ChevronRight className="h-4 w-4" aria-hidden />
              </Link>
              {liveTotal > jobs.length && (
                <Link
                  href={`${ROUTES.EMPLOYER.MY_JOBS}?tab=OPEN`}
                  className="text-primary hover:underline"
                >
                  All {liveTotal} live jobs
                </Link>
              )}
            </div>
          </div>
        )}

        {/* The whole database is the CV plans' (the offer below says more) */}
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-dashed border-[var(--border)] px-3 py-2.5">
          <Database className="text-primary h-4 w-4 shrink-0" aria-hidden />
          <p className="min-w-0 flex-1 basis-48 text-sm text-[var(--text-secondary)]">
            Search everyone on Hire Adda by skill, title or place with CV Lite or CV Pro.
          </p>
          <Link href={upgradeHref} className="ml-auto shrink-0">
            <Button variant="outline" size="sm">
              See CV plans
            </Button>
          </Link>
        </div>
      </Card>

      {jobId && matchesLoading && (
        <Card>
          <Skeleton variant="rect" height={160} />
        </Card>
      )}
      {jobId && matchesFailed && (
        <Card>
          <EmptyState
            icon={Users}
            title="Couldn't load this job's matches"
            description="Please try again in a moment."
            action={
              <Button variant="outline" size="sm" onClick={() => void refetchMatches()}>
                Try again
              </Button>
            }
            className="py-8"
          />
        </Card>
      )}
      {jobId &&
        matchesLoaded &&
        (emptyWithoutUnlocks ? (
          <Card>
            <EmptyState
              icon={Users}
              title="No candidates match this job yet"
              description="People who fit it show up here as they join Hire Adda."
              className="py-8"
            />
          </Card>
        ) : (
          <JobMatchedCandidates
            jobId={jobId}
            candidates={candidates}
            live
            loaded
            searchHref={upgradeHref}
          />
        ))}
      {/* People one change to the job from a good match (locked, a count, without the plan) */}
      {jobId && <CloseFitsPanel jobId={jobId} />}
    </div>
  );
}
