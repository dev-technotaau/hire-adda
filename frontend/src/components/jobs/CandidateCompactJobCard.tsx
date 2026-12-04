'use client';

/**
 * CandidateCompactJobCard — condensed list-row variant for the
 * authenticated candidate surface. Extracted verbatim from
 * /candidate/jobs/page.tsx so the markup is reusable on saved/applied
 * pages without copy-pasting the same 200-line block.
 *
 * The visual + interaction surface MUST stay byte-equivalent to the
 * original (CompactJobCard in candidate/jobs/page.tsx) — any divergence
 * is a regression.
 */

import JobEligibilityMarks from '@/components/jobs/JobEligibilityMarks';
import StageFitNote, { type StageCandidate } from '@/components/jobs/StageFitNote';
import Link from 'next/link';
import Image from 'next/image';
import {
  MapPin,
  Briefcase,
  Building2,
  Bookmark,
  BookmarkCheck,
  Navigation,
  GitCompareArrows,
  CheckCircle,
  ExternalLink,
  Globe,
} from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import SearchHighlight from '@/components/ui/SearchHighlight';
import { markedValues, valueMatches } from '@/lib/search-highlight';
import RatingBadge from '@/components/reviews/RatingBadge';
import { isOptimisableImageHost } from '@/lib/image-host';
import {
  cn,
  formatRelativeDate,
  formatSalaryRange,
  isPostedWithin,
  jobPostedAt,
} from '@/lib/utils';
import { distanceLabel, distanceTitle, formatSalaryAsLPA, haversineKm } from '@/utils/format';
import { ROUTES } from '@/constants/routes';
import { isExternalJob, sourceLogoOf, type ApplySurface } from '@/lib/external-jobs';
import SourceLogo from '@/components/jobs/SourceLogo';
import type { Job } from '@/types/job';
import { salaryHidden } from '@/lib/job-stats';
import ExternalApplyLink from '@/components/jobs/ExternalApplyLink';
import JobShareButton from '@/components/jobs/JobShareButton';
import MatchBadge from '@/components/matching/MatchBadge';
import type { JobShareSurface } from '@/lib/job-share';
import {
  CompanyLogoFilter,
  CompanyNameFilter,
  jobCompanyRef,
} from '@/components/jobs/CompanyFilterTrigger';
import type { JobSearchCompanyRef } from '@/services/public-jobs.service';
import { usePreferredBenefits } from '@/components/benefits/use-preferred-benefits';
import { jobCardBenefitItems } from '@/lib/benefits-catalog';
import BenefitChips from '@/components/benefits/BenefitChips';

export interface CandidateCompactJobCardProps {
  job: Job;
  searchKeyword?: string;
  isSaved: boolean;
  isApplied?: boolean;
  /** An external job the candidate said they applied to on the employer's site */
  appliedOnSite?: boolean;
  /** Where an external job's apply click comes from (the /go/job surface) */
  applySurface?: ApplySurface;
  /** Where its share button is, for job shares (by default from `applySurface`) */
  shareSurface?: JobShareSurface;
  onSave: () => void;
  isSaving: boolean;
  candidateSkills?: Set<string>;
  /** The candidate's years and stage: a note when the job is far above or below them */
  stageCandidate?: StageCandidate | null;
  userLat?: number;
  userLng?: number;
  isComparing?: boolean;
  onToggleCompare?: () => void;
  /**
   * The job listing's Company filter: the company's logo and name show only
   * its jobs. Left out elsewhere, where they are plain.
   */
  onCompanyFilter?: (company: JobSearchCompanyRef) => void;
}

export default function CandidateCompactJobCard({
  job,
  searchKeyword,
  isSaved,
  isApplied,
  appliedOnSite,
  applySurface = 'card',
  shareSurface,
  onSave,
  isSaving,
  candidateSkills,
  stageCandidate,
  userLat,
  userLng,
  isComparing,
  onToggleCompare,
  onCompanyFilter,
}: CandidateCompactJobCardProps) {
  // Up to 3 of what it offers (D5), the candidate's own benefits first (D12)
  const preferredBenefits = usePreferredBenefits();
  const offerItems = jobCardBenefitItems(job);
  // The company its logo and name can filter the listing to
  const companyRef = onCompanyFilter ? jobCompanyRef(job) : null;
  const companyText = job.isConfidential
    ? 'Confidential'
    : job.clientCompanyName
      ? `${job.clientCompanyName} via ${job.company?.companyName}`
      : job.company?.companyName;
  const showLPA = (job.currency || 'INR').toUpperCase() === 'INR' && job.salaryType === 'ANNUAL';
  const isNew = isPostedWithin(jobPostedAt(job), 24);
  // A job from another source is applied to on the employer's site.
  const external = isExternalJob(job);
  const distanceKm =
    userLat && userLng && job.latitude && job.longitude
      ? haversineKm(userLat, userLng, job.latitude, job.longitude)
      : undefined;

  const skillMatchCount =
    candidateSkills?.size && job.skillsRequired?.length
      ? job.skillsRequired.filter((s) => candidateSkills.has(s.toLowerCase())).length
      : 0;
  const skillMatchPct = job.skillsRequired?.length
    ? Math.round((skillMatchCount / job.skillsRequired.length) * 100)
    : 0;

  // Skills the profile has or the search matched, first (not hidden in "+3")
  const markedSkills = markedValues(job._highlight?.['skills.text']);
  const skillMatches = (skill: string) =>
    Boolean(candidateSkills?.has(skill.toLowerCase())) ||
    valueMatches(skill, markedSkills, searchKeyword);
  const shownSkills = [
    ...(job.skillsRequired ?? []).filter(skillMatches),
    ...(job.skillsRequired ?? []).filter((s) => !skillMatches(s)),
  ];

  return (
    <div className="group hover:border-primary/20 flex items-center gap-3 rounded-xl border border-[var(--border)] bg-white px-4 py-3 transition-all hover:shadow-sm">
      {/* Logo */}
      <CompanyLogoFilter
        company={companyRef}
        onFilter={onCompanyFilter}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-tertiary)]"
        wrapperClassName="shrink-0"
      >
        {job.isConfidential ? (
          <Briefcase className="h-5 w-5 text-[var(--text-muted)]" />
        ) : job.company?.logo ? (
          <Image
            src={job.company.logo}
            alt={job.company.companyName}
            width={32}
            height={32}
            sizes="32px"
            loading="lazy"
            unoptimized={!isOptimisableImageHost(job.company.logo)}
            className="h-8 w-8 rounded-md object-contain"
          />
        ) : (
          <Building2 className="h-5 w-5 text-[var(--text-muted)]" />
        )}
      </CompanyLogoFilter>

      {/* Main info */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <Tooltip content={`View details for ${job.title}`}>
            <Link
              href={ROUTES.CANDIDATE.JOB_DETAIL(job.id)}
              className="hover:text-primary truncate text-sm font-semibold text-[var(--text)] transition-colors"
            >
              <SearchHighlight
                text={job.title}
                marked={job._highlight?.title}
                query={searchKeyword}
              />
            </Link>
          </Tooltip>
          {isNew && (
            <span className="inline-flex shrink-0 items-center rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
              New
            </span>
          )}
          {job.match && job.match.score >= 55 && (
            <MatchBadge
              size="xs"
              score={job.match.score}
              label={job.match.label}
              reasons={job.match.reasons}
              gaps={job.match.gaps}
            />
          )}
        </div>
        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
          {companyRef ? (
            // One line: the button itself truncates (it shows the company posting the job)
            <CompanyNameFilter company={companyRef} onFilter={onCompanyFilter} className="truncate">
              {companyText}
            </CompanyNameFilter>
          ) : (
            <span className="truncate">{companyText}</span>
          )}
          {external && (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
              <Globe className="h-2.5 w-2.5" />
              {job.sourceLabel || job.external?.attribution?.cardLabel || 'External job'}
            </span>
          )}
          {external && <SourceLogo logo={sourceLogoOf(job)} />}
          {((job.company as { totalReviews?: number })?.totalReviews ?? 0) > 0 && (
            <RatingBadge
              rating={(job.company as { averageRating?: number })?.averageRating ?? 0}
              count={(job.company as { totalReviews?: number })?.totalReviews ?? 0}
              size="xs"
              showCount={false}
              href={
                (job.company as { slug?: string | null })?.slug
                  ? `/companies/${encodeURIComponent((job.company as { slug?: string | null })!.slug!)}/reviews`
                  : undefined
              }
            />
          )}
          <span className="shrink-0">|</span>
          <span className="flex shrink-0 items-center gap-0.5">
            <MapPin className="h-3 w-3" />
            <SearchHighlight
              text={job.location}
              marked={job._highlight?.location}
              query={searchKeyword}
            />
          </span>
          <span className="shrink-0">|</span>
          <span className="shrink-0">
            {salaryHidden(job)
              ? 'Not Disclosed'
              : showLPA
                ? formatSalaryAsLPA(job.salaryMin, job.salaryMax)
                : formatSalaryRange(job.salaryMin, job.salaryMax, job.currency)}
          </span>
          <span className="shrink-0">|</span>
          <span className="shrink-0">{formatRelativeDate(jobPostedAt(job))}</span>
          {distanceKm != null && (
            <>
              <span className="shrink-0">|</span>
              <Tooltip content={distanceTitle(job.locationApproximate)} inline className="shrink-0">
                <span
                  className={cn(
                    'flex items-center gap-0.5',
                    distanceKm < 10 ? 'text-emerald-700' : distanceKm < 30 ? 'text-amber-700' : '',
                  )}
                >
                  <Navigation className="h-3 w-3" />
                  {distanceLabel(distanceKm, job.locationApproximate)}
                </span>
              </Tooltip>
            </>
          )}
        </div>
        {/* The job's level against theirs (STAGE-FEATURES E1, F1) */}
        <StageFitNote job={job} candidate={stageCandidate} />
        {/* What it states about who may apply (STAGE-FEATURES H2, H3) */}
        <JobEligibilityMarks job={job} />
        {/* Skills row */}
        {(job.skillsRequired?.length ?? 0) > 0 && (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            {skillMatchCount > 0 && (
              <span
                className={cn(
                  'mr-0.5 inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold',
                  skillMatchPct >= 70
                    ? 'bg-emerald-50 text-emerald-700'
                    : skillMatchPct >= 40
                      ? 'bg-amber-50 text-amber-700'
                      : 'bg-slate-100 text-slate-600',
                )}
              >
                {skillMatchPct}%
              </span>
            )}
            {shownSkills.slice(0, 4).map((skill) => {
              const isMatch = skillMatches(skill);
              return (
                <span
                  key={skill}
                  className={cn(
                    'rounded px-1.5 py-0.5 text-[10px]',
                    isMatch
                      ? 'bg-emerald-50 font-medium text-emerald-700'
                      : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)]',
                  )}
                >
                  {skill}
                </span>
              );
            })}
            {job.skillsRequired.length > 4 && (
              <span className="text-[10px] text-[var(--text-muted)]">
                +{job.skillsRequired.length - 4}
              </span>
            )}
          </div>
        )}
        <BenefitChips items={offerItems} max={3} preferred={preferredBenefits} className="mt-1" />
      </div>

      {/* Actions */}
      <div className="flex shrink-0 items-center gap-1.5">
        {(isApplied || (external && appliedOnSite)) && (
          <span className="text-success flex items-center gap-1 rounded-lg bg-[var(--success)]/10 px-2 py-1 text-[10px] font-medium">
            <CheckCircle className="h-3 w-3" />
            {isApplied ? 'Applied' : 'Applied on site'}
          </span>
        )}
        {external && !appliedOnSite && (
          <Tooltip content="Apply on the employer's site">
            <ExternalApplyLink
              jobId={job.id}
              surface={applySurface}
              source={job.sourceLabel}
              aria-label={`Apply for ${job.title} on the employer's site`}
              className="hover:text-primary rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)]"
            >
              <ExternalLink className="h-4 w-4" />
            </ExternalApplyLink>
          </Tooltip>
        )}
        <Tooltip content="View job details">
          <Link
            href={ROUTES.CANDIDATE.JOB_DETAIL(job.id)}
            className="bg-primary/10 text-primary hover:bg-primary/20 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors"
          >
            View
          </Link>
        </Tooltip>
        {onToggleCompare && (
          <Tooltip content={isComparing ? 'Remove from comparison' : 'Compare'}>
            <button
              onClick={onToggleCompare}
              className={cn(
                'cursor-pointer rounded-lg p-1.5 transition-colors',
                isComparing
                  ? 'text-primary bg-primary/10'
                  : 'hover:text-primary text-[var(--text-muted)] hover:bg-[var(--bg-secondary)]',
              )}
              aria-label={isComparing ? 'Remove from comparison' : 'Add to comparison'}
            >
              <GitCompareArrows className="h-4 w-4" />
            </button>
          </Tooltip>
        )}
        <JobShareButton
          job={job}
          surface={
            shareSurface ??
            (applySurface === 'recommendation' ? 'RECOMMENDATIONS' : 'CANDIDATE_JOB_CARD')
          }
          iconClassName="h-4 w-4"
          className="p-1.5"
        />
        <Tooltip content={isSaved ? 'Unsave' : 'Save'}>
          <button
            onClick={onSave}
            disabled={isSaving}
            className={cn(
              'cursor-pointer rounded-lg p-1.5 transition-colors disabled:opacity-50',
              isSaved
                ? 'text-primary bg-primary/10'
                : 'hover:text-primary text-[var(--text-muted)] hover:bg-[var(--bg-secondary)]',
            )}
            aria-label={isSaved ? 'Unsave job' : 'Save job'}
          >
            {isSaved ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
          </button>
        </Tooltip>
      </div>
    </div>
  );
}
