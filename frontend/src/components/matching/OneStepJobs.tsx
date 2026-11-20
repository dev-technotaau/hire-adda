'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Building2, Footprints, MapPin } from 'lucide-react';
import Card from '@/components/ui/Card';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Pagination from '@/components/ui/Pagination';
import MatchBadge, { matchTone } from '@/components/matching/MatchBadge';
import PremiumTeaser from '@/components/matching/PremiumTeaser';
import { useEntitlements } from '@/hooks/use-entitlements';
import { recommendationService } from '@/services/recommendation.service';
import { QUERY_KEYS } from '@/constants/config';
import { FEATURE_KEYS } from '@/types/entitlement';
import { matchLabelFor, profileHref } from '@/lib/match-links';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 20;

/**
 * "One step away" (Candidate Premium, 20 Nov 2026): open jobs the candidate
 * fits a little that one change to their profile, if it's true, would make
 * a good match, each with that change and the score it would reach. Anyone
 * else sees what it is and the way to it.
 */
export default function OneStepJobs() {
  const { hasFeature, isLoading: entitlementsLoading } = useEntitlements();
  const premium = hasFeature(FEATURE_KEYS.CANDIDATE_ONE_STEP_JOBS);
  const [page, setPage] = useState(1);
  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.RECOMMENDATIONS.ONE_STEP(page, PAGE_SIZE),
    queryFn: () => recommendationService.getOneStepJobs(page, PAGE_SIZE),
    enabled: premium,
  });

  if (entitlementsLoading || (premium && isLoading)) {
    return (
      <div className="grid gap-4 lg:grid-cols-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i}>
            <Skeleton variant="rect" height={140} />
          </Card>
        ))}
      </div>
    );
  }
  if (!premium) {
    return (
      <PremiumTeaser
        feature={FEATURE_KEYS.CANDIDATE_ONE_STEP_JOBS}
        title="Jobs one step away"
        text="Jobs you fit a little that one change to your profile, if it’s true, would make a good match, each with that change and the score it would reach."
      />
    );
  }

  const feed = data?.data;
  const jobs = feed?.items ?? [];
  if (!jobs.length) {
    return (
      <Card>
        <EmptyState
          icon={Footprints}
          title="Nothing one step away right now"
          description="As new jobs come in, the ones a single change would make a good match show here."
        />
      </Card>
    );
  }
  const total = feed?.total ?? jobs.length;
  const totalPages = feed?.totalPages ?? 1;

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--text-muted)]">
        {total} job{total === 1 ? '' : 's'} one step from a good match, the highest they’d reach
        first
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        {jobs.map((job) => {
          const step = job.step;
          return (
            <Card key={job.id}>
              {/* The badge drops below the title on narrow phones, never crushing it */}
              <div className="flex flex-wrap items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-tertiary)]">
                  <Building2 className="h-5 w-5 text-[var(--text-muted)]" aria-hidden />
                </div>
                <div className="min-w-0 flex-1 basis-40">
                  <Link
                    href={`/candidate/jobs/${job.id}`}
                    className="hover:text-primary line-clamp-2 font-semibold text-[var(--text)] transition-colors"
                  >
                    {job.title}
                  </Link>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-[var(--text-secondary)]">
                    <span>{job.company?.companyName ?? 'Confidential company'}</span>
                    {job.location && (
                      <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
                        <MapPin className="h-3 w-3" aria-hidden /> {job.location}
                      </span>
                    )}
                  </p>
                </div>
                {job.match && (
                  <MatchBadge
                    score={job.match.score}
                    label={job.match.label}
                    reasons={job.match.reasons}
                    gaps={job.match.gaps}
                    className="ml-auto"
                  />
                )}
              </div>
              {step && (
                <div className="bg-primary/5 mt-3 rounded-lg p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-[var(--text)]">{step.title}</p>
                    {step.projected !== null && job.match && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold">
                        <span
                          className={cn(
                            'rounded-full px-1.5 py-0.5',
                            matchTone(matchLabelFor(job.match.score)),
                          )}
                        >
                          {job.match.score}%
                        </span>
                        <ArrowRight className="h-3 w-3 text-[var(--text-muted)]" aria-hidden />
                        <span
                          className={cn(
                            'rounded-full px-1.5 py-0.5',
                            matchTone(matchLabelFor(step.projected)),
                          )}
                        >
                          {step.projected}%
                        </span>
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">{step.detail}</p>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium">
                    <Link href={profileHref(step.section)} className="text-primary hover:underline">
                      Update profile
                    </Link>
                    <Link
                      href={`/candidate/jobs/${job.id}`}
                      className="text-primary hover:underline"
                    >
                      See the job’s Match Coach
                    </Link>
                  </div>
                </div>
              )}
            </Card>
          );
        })}
      </div>
      {totalPages > 1 && (
        <Pagination
          currentPage={page}
          totalPages={totalPages}
          onPageChange={setPage}
          totalItems={total}
          pageSize={PAGE_SIZE}
        />
      )}
    </div>
  );
}
