'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Crown,
  Target,
  MapPin,
  Briefcase,
  DollarSign,
  Clock,
  X,
  ExternalLink,
  Building2,
  RefreshCw,
  CheckCircle,
  Globe,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  UserRoundPen,
  History,
  BellRing,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button, { buttonVariants } from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Badge from '@/components/ui/Badge';
import Dropdown from '@/components/ui/Dropdown';
import { showToast } from '@/components/ui/Toast';
import { useEntitlements } from '@/hooks/use-entitlements';
import { useUrlNumber, useUrlPageSize, useUrlParam } from '@/hooks/use-url-state';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import { PremiumPriceLine } from '@/components/billing/plan-terms/PremiumOffer';
import Pagination from '@/components/ui/Pagination';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Tooltip from '@/components/ui/Tooltip';
import RatingBadge from '@/components/reviews/RatingBadge';
import { MatchRing } from '@/components/matching/MatchBadge';
import MatchDetails from '@/components/matching/MatchDetails';
import {
  recommendationService,
  type RecommendationFeed,
  type RecommendationFeedFilters,
} from '@/services/recommendation.service';
import { useAppliedJobIds } from '@/hooks/use-jobs';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import type { Job } from '@/types/job';
import type { DismissReason } from '@/types/match';
import { jobPostedAt } from '@/lib/utils';
import { experienceText, isExternalJob, jobTypeKnown, sourceLogoOf } from '@/lib/external-jobs';
import SourceLogo from '@/components/jobs/SourceLogo';
import ExternalApplyLink from '@/components/jobs/ExternalApplyLink';
import JobShareButton from '@/components/jobs/JobShareButton';
import OneStepJobs from '@/components/matching/OneStepJobs';
import SkillGapsCard from '@/components/matching/SkillGapsCard';
import MatchPrioritiesCard from '@/components/matching/MatchPrioritiesCard';
import { cn } from '@/lib/utils';
import { FEATURE_KEYS } from '@/types/entitlement';

const workModeOptions = [
  { value: '', label: 'All Modes' },
  { value: 'REMOTE', label: 'Remote' },
  { value: 'ON_SITE', label: 'On-site' },
  { value: 'HYBRID', label: 'Hybrid' },
];

const typeOptions = [
  { value: '', label: 'All Types' },
  { value: 'FULL_TIME', label: 'Full Time' },
  { value: 'PART_TIME', label: 'Part Time' },
  { value: 'CONTRACT', label: 'Contract' },
  { value: 'INTERNSHIP', label: 'Internship' },
  { value: 'FREELANCE', label: 'Freelance' },
];

const experienceOptions = [
  { value: '', label: 'All Levels' },
  { value: 'FRESHER', label: 'Fresher' },
  { value: 'ENTRY', label: 'Entry Level' },
  { value: 'MID', label: 'Mid Level' },
  { value: 'SENIOR', label: 'Senior' },
  { value: 'LEAD', label: 'Lead' },
  { value: 'EXECUTIVE', label: 'Executive' },
];

const postedOptions = [
  { value: '', label: 'Any time' },
  { value: '1', label: 'Last 24 hours' },
  { value: '3', label: 'Last 3 days' },
  { value: '7', label: 'Last 7 days' },
  { value: '14', label: 'Last 14 days' },
  { value: '30', label: 'Last 30 days' },
];

/** The lowest match shown: the server's own floor (45) when none is picked */
const minMatchOptions = [
  { value: '', label: 'Fair and better (45%+)' },
  { value: '55', label: 'Good and better (55%+)' },
  { value: '70', label: 'Strong and better (70%+)' },
  { value: '85', label: 'Excellent only (85%+)' },
];

const sortOptions = [
  { value: 'match', label: 'Best match' },
  { value: 'newest', label: 'Newest' },
  { value: 'salary', label: 'Highest pay' },
];

/** What the page shows: their matches, or jobs one profile step away (Candidate Premium) */
const VIEWS = [
  { value: 'matches', label: 'Your matches' },
  { value: 'one-step', label: 'One step away' },
];

/** Why a job isn't for them: later recommendations sink jobs like it */
const DISMISS_REASONS: Array<{ reason: DismissReason; label: string }> = [
  { reason: 'ROLE', label: 'Not the role I want' },
  { reason: 'LOCATION', label: 'Wrong location' },
  { reason: 'SALARY', label: 'Pay is too low' },
  { reason: 'SENIORITY', label: 'Wrong seniority' },
  { reason: 'COMPANY', label: 'Not this company' },
  { reason: 'OTHER', label: 'Something else' },
];

const valuesOf = (options: Array<{ value: string }>) => options.map((o) => o.value);

function formatSalary(n: number): string {
  if (n >= 100000) return `${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `${(n / 1000).toFixed(0)}K`;
  return n.toString();
}

/**
 * The candidate's recommended jobs (19 Nov 2026): every open job that fits
 * their profile and preferences, scored by the match engine (the same score
 * on every page), best first. Filters narrow all the matches, not a first
 * page of them; each card says why it matches and what doesn't fit; turning
 * a job down can say why, and similar jobs sink after.
 */
export default function RecommendationsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  // Filters and page live in the address, so coming back from a job keeps them
  const [workMode, setWorkMode] = useUrlParam('workMode', '', valuesOf(workModeOptions));
  const [type, setType] = useUrlParam('type', '', valuesOf(typeOptions));
  const [experienceLevel, setExperienceLevel] = useUrlParam(
    'experience',
    '',
    valuesOf(experienceOptions),
  );
  const [location, setLocation] = useUrlParam('location', '');
  const [postedWithin, setPostedWithin] = useUrlParam('posted', '', valuesOf(postedOptions));
  const [minMatch, setMinMatch] = useUrlParam('min', '', valuesOf(minMatchOptions));
  const [sort, setSort] = useUrlParam('sort', 'match', valuesOf(sortOptions));
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', 20);
  // Their matches, or jobs one profile step away (Candidate Premium)
  const [view, setView] = useUrlParam('view', 'matches', valuesOf(VIEWS));
  const { hasFeature } = useEntitlements();
  const instantAlerts = hasFeature(FEATURE_KEYS.CANDIDATE_PRIORITY_ALERTS);
  // Cards whose "Why this match" is open
  const [open, setOpen] = useState<Record<string, boolean>>({});

  // Track applied jobs
  const { applied: appliedJobIds, appliedElsewhere } = useAppliedJobIds();

  const filters: RecommendationFeedFilters = {
    ...(workMode && { workMode }),
    ...(type && { type }),
    ...(experienceLevel && { experienceLevel }),
    ...(location && { location }),
    ...(postedWithin && { postedWithin }),
    ...(minMatch && { minMatch }),
    ...(sort !== 'match' && { sort: sort as RecommendationFeedFilters['sort'] }),
    page: String(page),
    limit: String(pageSize),
  };
  const feedKey = QUERY_KEYS.RECOMMENDATIONS.FEED(filters as Record<string, unknown>);
  const filtered = Boolean(
    workMode || type || experienceLevel || location || postedWithin || minMatch,
  );

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: feedKey,
    queryFn: () => recommendationService.getRecommendationFeed(filters),
  });

  const feedData = data?.data;
  const jobs: Job[] = feedData?.items ?? [];
  const totalPages = feedData?.totalPages || 1;
  const meta = feedData?.meta;
  const places = meta?.basis?.places ?? [];
  const locationOptions = [
    { value: '', label: 'Any location' },
    ...[...new Set([...places, ...(location ? [location] : [])])].map((p) => ({
      value: p,
      label: p,
    })),
  ];

  const dismissMutation = useMutation({
    mutationFn: ({ jobId, reason }: { jobId: string; reason?: DismissReason }) =>
      recommendationService.dismissRecommendation(jobId, reason),
    onMutate: async ({ jobId }) => {
      // Gone at once; back if the server refuses
      await queryClient.cancelQueries({ queryKey: feedKey });
      const prevData = queryClient.getQueryData<RecommendationFeed>(feedKey);
      queryClient.setQueryData<RecommendationFeed>(feedKey, (old) => {
        if (!old?.data) return old;
        return {
          ...old,
          data: {
            ...old.data,
            items: (old.data.items ?? []).filter((j) => j.id !== jobId),
            total: Math.max(0, (old.data.total ?? 1) - 1),
          },
        };
      });
      return { prevData };
    },
    onSuccess: (_res, { reason }) => {
      if (reason) showToast.success("Got it. We'll show fewer jobs like this.");
      // The other filter sets' lists are made again without it
      queryClient.invalidateQueries({ queryKey: ['recommendations', 'feed'], refetchType: 'none' });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.RECOMMENDATIONS.JOBS });
    },
    onError: (_err, _vars, context) => {
      if (context?.prevData) queryClient.setQueryData(feedKey, context.prevData);
      showToast.error("Couldn't hide that job. Please try again.");
    },
  });

  const handleRefresh = () => {
    setPage(1);
    refetch();
  };

  const clearFilters = () => {
    setWorkMode('');
    setType('');
    setExperienceLevel('');
    setLocation('');
    setPostedWithin('');
    setMinMatch('');
    setPage(1);
  };

  const onFilter = (set: (v: string) => void) => (value: string) => {
    set(value);
    setPage(1);
  };

  return (
    <DashboardLayout requiredRole={['CANDIDATE']}>
      <CandidatePremiumBanner />
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-[var(--text)]">Recommended Jobs</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Ranked by how well each job fits your profile and preferences.
            </p>
            {instantAlerts && (
              <p className="mt-1 inline-flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                <BellRing className="text-primary h-3.5 w-3.5" aria-hidden />
                Instant alerts are on: jobs that fit you 70% or more reach you right away.
              </p>
            )}
            {meta?.basis && (meta.basis.roles.length > 0 || meta.basis.places.length > 0) && (
              <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                Based on{' '}
                <span className="text-[var(--text-secondary)]">
                  {[
                    meta.basis.roles.join(', '),
                    meta.basis.skills ? `${meta.basis.skills} skills` : '',
                    meta.basis.places.join(', '),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>{' '}
                ·{' '}
                <Link href={ROUTES.CANDIDATE.PROFILE} className="text-primary hover:underline">
                  Edit
                </Link>
              </p>
            )}
          </div>
          <Button
            variant="outline"
            onClick={handleRefresh}
            tooltip="Refresh recommendations"
            isLoading={isFetching && !isLoading}
          >
            <RefreshCw className="mr-1.5 h-4 w-4" />
            Refresh
          </Button>
        </div>

        {/* What the profile could add */}
        {meta && meta.profileGaps.length > 0 && (
          <Card className="border-primary/20 bg-primary-50/20">
            <div className="flex items-start gap-3">
              <div className="bg-primary/10 text-primary flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                <UserRoundPen className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[var(--text)]">Sharpen your matches</p>
                <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--text-secondary)]">
                  {meta.profileGaps.map((g) => (
                    <li key={g.key}>
                      <Link
                        href={ROUTES.CANDIDATE.PROFILE}
                        className="text-primary hover:underline"
                      >
                        {g.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </Card>
        )}

        {/* Their matches, or jobs one profile step away (Candidate Premium) */}
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="What to show">
          {VIEWS.map((v) => (
            <button
              key={v.value}
              type="button"
              role="tab"
              aria-selected={view === v.value}
              onClick={() => {
                setView(v.value);
                setPage(1);
              }}
              className={cn(
                'rounded-full border px-4 py-1.5 text-sm font-medium transition-colors',
                view === v.value
                  ? 'border-primary bg-primary text-white'
                  : 'hover:border-primary/40 border-[var(--border)] text-[var(--text-secondary)]',
              )}
            >
              {v.label}
            </button>
          ))}
        </div>

        {view === 'one-step' ? (
          <OneStepJobs />
        ) : (
          <>
            {/* What matters most to them, and what their target role asks (Candidate Premium) */}
            <div className="grid gap-4 lg:grid-cols-2">
              <MatchPrioritiesCard />
              <SkillGapsCard />
            </div>

            {/* Filters */}
            <Card>
              <div className="mb-3 flex items-center gap-2 text-sm font-medium text-[var(--text-secondary)]">
                <SlidersHorizontal className="h-4 w-4" /> Filter and sort
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Select
                  label="Work Mode"
                  options={workModeOptions}
                  value={workMode}
                  onChange={onFilter(setWorkMode)}
                />
                <Select
                  label="Job Type"
                  options={typeOptions}
                  value={type}
                  onChange={onFilter(setType)}
                />
                <Select
                  label="Experience"
                  options={experienceOptions}
                  value={experienceLevel}
                  onChange={onFilter(setExperienceLevel)}
                />
                <Select
                  label="Location"
                  options={locationOptions}
                  value={location}
                  onChange={onFilter(setLocation)}
                />
                <Select
                  label="Posted"
                  options={postedOptions}
                  value={postedWithin}
                  onChange={onFilter(setPostedWithin)}
                />
                <Select
                  label="Match"
                  options={minMatchOptions}
                  value={minMatch}
                  onChange={onFilter(setMinMatch)}
                />
                <Select
                  label="Sort by"
                  options={sortOptions}
                  value={sort}
                  onChange={onFilter(setSort)}
                />
                {filtered && (
                  <div className="flex items-end">
                    <Button variant="ghost" onClick={clearFilters} tooltip="Show every match again">
                      Clear filters
                    </Button>
                  </div>
                )}
              </div>
            </Card>

            {/* Job Cards */}
            {isLoading ? (
              <div className="grid gap-4 lg:grid-cols-2">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Card key={i}>
                    <Skeleton variant="rect" height={180} />
                  </Card>
                ))}
              </div>
            ) : jobs.length === 0 ? (
              <Card>
                {filtered ? (
                  <EmptyState
                    icon={Target}
                    title="No matches with these filters"
                    description="Loosen a filter or two to see more of the jobs that fit you."
                    action={
                      <Button onClick={clearFilters} tooltip="Show every match again">
                        Clear filters
                      </Button>
                    }
                  />
                ) : (
                  <EmptyState
                    icon={Target}
                    title="No matches yet"
                    description={
                      meta?.profileGaps.length
                        ? `${meta.profileGaps[0].label} to get jobs that fit you. New jobs are matched as they're posted.`
                        : 'New jobs are matched to your profile as they’re posted. Check back soon.'
                    }
                    action={
                      <Button
                        onClick={() => router.push(ROUTES.CANDIDATE.PROFILE)}
                        tooltip="Go to profile settings"
                      >
                        Update Profile
                      </Button>
                    }
                  />
                )}
              </Card>
            ) : (
              <>
                <p className="text-sm text-[var(--text-muted)]">
                  {feedData?.total ?? jobs.length} matching job
                  {(feedData?.total ?? 0) === 1 ? '' : 's'}
                  {sort === 'match' ? ', best match first' : ''}
                </p>
                <div className="grid gap-4 lg:grid-cols-2">
                  {jobs.map((job) => {
                    const match = job.match;
                    const expanded = !!open[job.id];
                    return (
                      <Card key={job.id} className="relative">
                        {/* Not interested, with why */}
                        <div className="absolute top-3 right-3">
                          <Dropdown
                            align="right"
                            trigger={
                              <Tooltip content="Not interested">
                                {/* A real button: focusable, and Enter opens the menu (the click reaches it) */}
                                <button
                                  type="button"
                                  aria-label="Not interested"
                                  className="flex cursor-pointer rounded-full p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              </Tooltip>
                            }
                            items={DISMISS_REASONS.map(({ reason, label }) => ({
                              label,
                              onClick: () => dismissMutation.mutate({ jobId: job.id, reason }),
                            }))}
                          />
                        </div>

                        <div className="space-y-3 pr-8">
                          {/* Title + Company */}
                          <div className="flex items-start gap-3">
                            <div className="min-w-0 flex-1">
                              <Link
                                href={ROUTES.CANDIDATE.JOB_DETAIL(job.id)}
                                className="hover:text-primary text-base font-semibold text-[var(--text)]"
                              >
                                {job.title}
                              </Link>
                              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm text-[var(--text-secondary)]">
                                <Building2 className="h-3.5 w-3.5" />
                                <span>
                                  {job.isConfidential
                                    ? 'Confidential Company'
                                    : job.company?.companyName || 'Company'}
                                </span>
                                {isExternalJob(job) && job.external?.attribution && (
                                  <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                                    <Globe className="h-3 w-3" />{' '}
                                    {job.external.attribution.cardLabel}
                                  </span>
                                )}
                                {isExternalJob(job) && <SourceLogo logo={sourceLogoOf(job)} />}
                                {!job.isConfidential &&
                                  ((job.company as { totalReviews?: number })?.totalReviews ?? 0) >
                                    0 && (
                                    <RatingBadge
                                      rating={
                                        (job.company as { averageRating?: number })
                                          ?.averageRating ?? 0
                                      }
                                      count={
                                        (job.company as { totalReviews?: number })?.totalReviews ??
                                        0
                                      }
                                      size="xs"
                                      href={
                                        (job.company as { slug?: string | null })?.slug
                                          ? `/companies/${encodeURIComponent((job.company as { slug?: string | null }).slug!)}/reviews`
                                          : undefined
                                      }
                                    />
                                  )}
                              </p>
                            </div>
                            {match && <MatchRing score={match.score} label={match.label} />}
                          </div>

                          {/* Why it's here beyond its fit: their searches, follows, saves */}
                          {job.because && (
                            <p className="text-primary flex items-center gap-1 text-xs font-medium">
                              <History className="h-3.5 w-3.5 shrink-0" aria-hidden />
                              {job.because}
                            </p>
                          )}

                          {/* Meta info */}
                          <div className="flex flex-wrap gap-3 text-xs text-[var(--text-muted)]">
                            {job.location && (
                              <span className="flex items-center gap-1">
                                <MapPin className="h-3 w-3" /> {job.location}
                              </span>
                            )}
                            {job.type && jobTypeKnown(job) && (
                              <span className="flex items-center gap-1">
                                <Briefcase className="h-3 w-3" /> {job.type.replace('_', ' ')}
                              </span>
                            )}
                            {job.workMode && (
                              <Badge variant="info" size="sm">
                                {job.workMode}
                              </Badge>
                            )}
                            {job.experienceMin != null && <span>{experienceText(job)}</span>}
                            {(job.salaryMin || job.salaryMax) && (
                              <span className="flex items-center gap-1">
                                <DollarSign className="h-3 w-3" />
                                {(job.currency || 'INR').toUpperCase() === 'INR' &&
                                job.salaryType === 'ANNUAL'
                                  ? `${job.salaryMin ? formatSalary(job.salaryMin) : ''}${job.salaryMin && job.salaryMax ? ' - ' : ''}${job.salaryMax ? formatSalary(job.salaryMax) : ''} LPA`
                                  : `${job.salaryMin ? formatSalary(job.salaryMin) : ''}${job.salaryMin && job.salaryMax ? ' - ' : ''}${job.salaryMax ? formatSalary(job.salaryMax) : ''}`}
                                {job.salaryNegotiable && (
                                  <span className="text-success">(Negotiable)</span>
                                )}
                              </span>
                            )}
                            {job.createdAt && (
                              <span className="flex items-center gap-1">
                                <Clock className="h-3 w-3" />
                                {new Date(jobPostedAt(job)).toLocaleDateString()}
                              </span>
                            )}
                          </div>
                          {/* Enterprise badges */}
                          {(job.isFeatured ||
                            job.isPwdFriendly ||
                            job.visaSponsorshipAvailable) && (
                            <div className="flex flex-wrap gap-1.5">
                              {job.isFeatured && (
                                <Badge variant="secondary" size="sm">
                                  Featured
                                </Badge>
                              )}
                              {job.isPwdFriendly && (
                                <Badge variant="success" size="sm">
                                  PwD Friendly
                                </Badge>
                              )}
                              {job.visaSponsorshipAvailable && (
                                <Badge variant="info" size="sm">
                                  Visa Sponsorship
                                </Badge>
                              )}
                            </div>
                          )}

                          {/* Why it matches: the top reasons, the rest on request */}
                          {match &&
                            (expanded ? (
                              <MatchDetails match={match} />
                            ) : (
                              <MatchDetails
                                match={{ ...match, gaps: [], missingSkills: [] }}
                                compact
                              />
                            ))}
                          {match &&
                            (match.gaps.length > 0 ||
                              match.missingSkills.length > 0 ||
                              match.reasons.length > 3) && (
                              <button
                                type="button"
                                onClick={() =>
                                  setOpen((prev) => ({ ...prev, [job.id]: !expanded }))
                                }
                                className="text-primary inline-flex cursor-pointer items-center gap-0.5 text-xs font-medium hover:underline"
                                aria-expanded={expanded}
                              >
                                {expanded ? (
                                  <>
                                    Less <ChevronUp className="h-3.5 w-3.5" />
                                  </>
                                ) : (
                                  <>
                                    Why this match, and what doesn&apos;t fit{' '}
                                    <ChevronDown className="h-3.5 w-3.5" />
                                  </>
                                )}
                              </button>
                            )}

                          {/* Actions */}
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {isExternalJob(job) ? (
                              appliedElsewhere.has(job.id) ? (
                                <Tooltip content="You told us you applied on the employer's site">
                                  <Link
                                    href={`${ROUTES.CANDIDATE.APPLICATIONS}?tab=elsewhere`}
                                    className="text-success flex items-center gap-1 rounded-lg bg-[var(--success)]/10 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--success)]/20"
                                  >
                                    <CheckCircle className="h-3.5 w-3.5" /> Applied on site
                                  </Link>
                                </Tooltip>
                              ) : (
                                <ExternalApplyLink
                                  jobId={job.id}
                                  surface="recommendation"
                                  source={job.external?.attribution?.sourceName}
                                  className={buttonVariants({ size: 'sm' })}
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                  Apply on employer&apos;s site
                                </ExternalApplyLink>
                              )
                            ) : appliedJobIds.has(job.id) ? (
                              <Tooltip content="View your application">
                                <Link
                                  href={ROUTES.CANDIDATE.APPLICATIONS}
                                  className="text-success flex items-center gap-1 rounded-lg bg-[var(--success)]/10 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--success)]/20"
                                >
                                  <CheckCircle className="h-3.5 w-3.5" /> Applied
                                </Link>
                              </Tooltip>
                            ) : (
                              <Button
                                size="sm"
                                onClick={() => router.push(ROUTES.CANDIDATE.JOB_DETAIL(job.id))}
                                tooltip="View job details and apply"
                              >
                                <ExternalLink className="mr-1 h-3.5 w-3.5" />
                                View & Apply
                              </Button>
                            )}
                            <JobShareButton
                              job={job}
                              surface="RECOMMENDATIONS"
                              variant="button"
                              buttonVariant="ghost"
                            />
                          </div>
                        </div>
                      </Card>
                    );
                  })}
                </div>

                {/* Pagination */}
                {totalPages >= 1 && (
                  <Pagination
                    currentPage={page}
                    totalPages={totalPages}
                    onPageChange={(p) => {
                      setPage(p);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    totalItems={feedData?.total}
                    pageSize={pageSize}
                    onPageSizeChange={(s) => {
                      setPageSize(s);
                      setPage(1);
                    }}
                  />
                )}
              </>
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}

/**
 * Inline upsell banner — only renders if the candidate is NOT on a Premium plan.
 * Premium grants priority placement, the Premium Resume Builder, verified badge, etc.
 */
function CandidatePremiumBanner() {
  const { hasFeature } = useEntitlements();
  const upgrade = useUpgradeModal();
  if (hasFeature('feature.candidate_top_visibility')) return null;
  return (
    <>
      <div className="mb-4 rounded-xl border border-[var(--border)] bg-gradient-to-r from-blue-50 to-indigo-50 p-4 dark:from-blue-950/20 dark:to-indigo-950/20">
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
              <Crown size={18} />
            </div>
            <div>
              <h3 className="font-semibold text-[var(--text)]">
                Get to the top — 7 days Profile Boost
              </h3>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Boosted profiles get 4× more recruiter views. Includes the Match Coach on every job,
                instant alerts for strong matches, your own priorities in every list, Verified
                badge, the Premium Resume Builder, top search visibility, recruiter contact when
                shortlisted, Call or WhatsApp HR and priority WhatsApp support.
              </p>
              <PremiumPriceLine className="mt-2" />
            </div>
          </div>
          <button
            type="button"
            onClick={() => upgrade.open({ feature: 'feature.candidate_profile_boost' })}
            className="flex-shrink-0 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700"
          >
            Boost my profile →
          </button>
        </div>
      </div>
      {upgrade.modal}
    </>
  );
}
