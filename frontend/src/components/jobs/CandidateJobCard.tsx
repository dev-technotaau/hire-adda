'use client';

/**
 * CandidateJobCard — full-list job card for the authenticated candidate
 * surface. Extracted verbatim from /candidate/jobs/page.tsx so it can be
 * reused outside the search page (saved jobs, recommendations, etc.)
 * without copy-pasting the same 350-line block.
 *
 * The visual + interaction surface MUST stay byte-equivalent to the
 * original — any divergence is a regression. If you find yourself
 * adjusting markup here, also adjust the public PublicJobCard so the
 * candidate / public surfaces stay visually aligned.
 */

import JobEligibilityMarks from '@/components/jobs/JobEligibilityMarks';
import StageFitNote, { type StageCandidate } from '@/components/jobs/StageFitNote';
import Link from 'next/link';
import Image from 'next/image';
import {
  MapPin,
  Briefcase,
  Building2,
  Clock,
  Bookmark,
  BookmarkCheck,
  ShieldCheck,
  Users,
  Navigation,
  Flame,
  Zap,
  ExternalLink,
  Send,
  GitCompareArrows,
  CheckCircle,
  Globe,
  Footprints,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Tag from '@/components/ui/Tag';
import Tooltip from '@/components/ui/Tooltip';
import SearchHighlight, { MarkedText } from '@/components/ui/SearchHighlight';
import OtherLocations from '@/components/jobs/OtherLocations';
import { markedValues, snippetParts, valueMatches } from '@/lib/search-highlight';
import { isOptimisableImageHost } from '@/lib/image-host';
import RatingBadge from '@/components/reviews/RatingBadge';
import MatchBadge from '@/components/matching/MatchBadge';
import {
  cn,
  formatRelativeDate,
  formatSalaryRange,
  isPostedWithin,
  truncate,
  jobPostedAt,
} from '@/lib/utils';
import { htmlToText } from '@/lib/html-text';
import { distanceLabel, distanceTitle, formatSalaryAsLPA, haversineKm } from '@/utils/format';
import { JOB_TYPE_LABELS, WORK_MODE_LABELS, FUNCTIONAL_AREA_LABELS } from '@/constants/enums';
import { ROUTES } from '@/constants/routes';
import {
  experienceText,
  isExternalJob,
  jobTypeKnown,
  sourceLogoOf,
  type ApplySurface,
} from '@/lib/external-jobs';
import SourceLogo from '@/components/jobs/SourceLogo';
import type { Job } from '@/types/job';
import { salaryHidden } from '@/lib/job-stats';
import ExternalApplyLink from '@/components/jobs/ExternalApplyLink';
import JobShareButton from '@/components/jobs/JobShareButton';
import type { JobShareSurface } from '@/lib/job-share';
import {
  CompanyLogoFilter,
  CompanyNameFilter,
  jobCompanyRef,
} from '@/components/jobs/CompanyFilterTrigger';
import type { JobSearchCompanyRef } from '@/services/public-jobs.service';
import BenefitChips from '@/components/benefits/BenefitChips';
import { usePreferredBenefits } from '@/components/benefits/use-preferred-benefits';
import { jobCardBenefitItems } from '@/lib/benefits-catalog';

export interface CandidateJobCardProps {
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
  onQuickApply?: () => void;
  isApplying?: boolean;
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

export default function CandidateJobCard({
  job,
  searchKeyword,
  isSaved,
  isApplied,
  appliedOnSite,
  applySurface = 'card',
  shareSurface,
  onSave,
  isSaving,
  onQuickApply,
  isApplying,
  candidateSkills,
  stageCandidate,
  userLat,
  userLng,
  isComparing,
  onToggleCompare,
  onCompanyFilter,
}: CandidateJobCardProps) {
  // Up to 3 of what it offers (D5), the candidate's own benefits first (D12)
  const preferredBenefits = usePreferredBenefits();
  const offerItems = jobCardBenefitItems(job);
  // The company its logo and name can filter the listing to
  const companyRef = onCompanyFilter ? jobCompanyRef(job) : null;
  const showLPA = (job.currency || 'INR').toUpperCase() === 'INR' && job.salaryType === 'ANNUAL';
  const distanceKm =
    userLat && userLng && job.latitude && job.longitude
      ? haversineKm(userLat, userLng, job.latitude, job.longitude)
      : undefined;
  const isNew = isPostedWithin(jobPostedAt(job), 24);
  const isHot =
    (job.urgencyLevel === 'URGENT' || job.urgencyLevel === 'IMMEDIATE') &&
    isPostedWithin(jobPostedAt(job), 72);
  // A job from another source is applied to on the employer's site.
  const external = isExternalJob(job);
  const canQuickApply =
    !external &&
    job.applyMethod === 'IN_PLATFORM' &&
    (!job.screeningQuestions || job.screeningQuestions.length === 0);

  const skillMatchCount =
    candidateSkills?.size && job.skillsRequired?.length
      ? job.skillsRequired.filter((s) => candidateSkills.has(s.toLowerCase())).length
      : 0;
  const skillMatchPct = job.skillsRequired?.length
    ? Math.round((skillMatchCount / job.skillsRequired.length) * 100)
    : 0;

  // What the search matched: its marks, a passage of the description, and
  // the matching skills shown first (so a match isn't hidden in "+3")
  const marks = job._highlight;
  const passage = snippetParts(marks?.descriptionText);
  const markedSkills = markedValues(marks?.['skills.text']);
  const skillMatches = (skill: string) =>
    Boolean(candidateSkills?.has(skill.toLowerCase())) ||
    valueMatches(skill, markedSkills, searchKeyword);
  const shownSkills = [
    ...(job.skillsRequired ?? []).filter(skillMatches),
    ...(job.skillsRequired ?? []).filter((s) => !skillMatches(s)),
  ];

  return (
    // @container: the card lays itself out by its own width, not the
    // screen's, so in a narrow column (a sidebar layout on a tablet) it
    // stacks like on a phone instead of pinching the title beside the
    // salary and Apply column.
    <Card className="hover:border-primary/20 @container transition-all hover:shadow-sm">
      <div className="flex flex-col gap-4 @lg:flex-row @lg:items-start @lg:justify-between">
        {/* In a card under 240px wide (a 280px screen, or nested in another
            card) the logo sits above the title, which then has the whole width */}
        <div className="flex min-w-0 flex-1 gap-4 @max-[15rem]:flex-col @max-[15rem]:gap-3">
          <CompanyLogoFilter
            company={companyRef}
            onFilter={onCompanyFilter}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-tertiary)]"
          >
            {job.isConfidential ? (
              <Briefcase className="h-6 w-6 text-[var(--text-muted)]" />
            ) : job.company?.logo ? (
              <Image
                src={job.company.logo}
                alt={job.company.companyName}
                width={40}
                height={40}
                sizes="40px"
                loading="lazy"
                unoptimized={!isOptimisableImageHost(job.company.logo)}
                className="h-10 w-10 rounded-lg object-contain"
              />
            ) : (
              <Building2 className="h-6 w-6 text-[var(--text-muted)]" />
            )}
          </CompanyLogoFilter>
          <div className="min-w-0 flex-1">
            {/* The badges never shrink (squeezed beside a long title they
                broke letter by letter, and pinched the title to a sliver);
                in a narrow card they wrap under the title instead */}
            <div className="flex items-center gap-x-2 gap-y-1 @max-lg:flex-wrap">
              <Tooltip content={`View details for ${job.title}`}>
                <Link
                  href={ROUTES.CANDIDATE.JOB_DETAIL(job.id)}
                  className="hover:text-primary text-base font-semibold text-[var(--text)] transition-colors"
                >
                  <SearchHighlight text={job.title} marked={marks?.title} query={searchKeyword} />
                </Link>
              </Tooltip>
              {isNew && (
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-emerald-700">
                  <Zap className="h-2.5 w-2.5" />
                  New
                </span>
              )}
              {isHot && (
                <span className="bg-secondary-50 text-secondary-dark inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap">
                  <Flame className="h-2.5 w-2.5" />
                  Hot
                </span>
              )}
              {/* How well it fits their profile (shown from Good up) */}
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
            {/* A Premium search's "one step away": the step, and the match it reaches */}
            {job.oneStep && (
              <p className="text-primary mt-1 flex flex-wrap items-center gap-1 text-xs font-medium">
                <Footprints className="h-3 w-3 shrink-0" aria-hidden />
                <span>{job.oneStep.title}</span>
                {job.oneStep.projected !== null && job.match && (
                  <span className="text-[var(--text-muted)]">
                    ({job.match.score}% → {job.oneStep.projected}%)
                  </span>
                )}
              </p>
            )}
            {/* Not a paragraph: the badges in it are blocks, and the browser would close it early */}
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-[var(--text-secondary)]">
              {job.isConfidential ? (
                <span className="text-[var(--text-muted)]">Confidential Company</span>
              ) : (
                <>
                  {job.clientCompanyName ? (
                    <>
                      <SearchHighlight
                        text={job.clientCompanyName}
                        marked={marks?.clientCompanyName}
                        query={searchKeyword}
                      />{' '}
                      <span className="text-xs text-[var(--text-muted)]">
                        via {/* The client is only a name: the company is the one posting */}
                        <CompanyNameFilter company={companyRef} onFilter={onCompanyFilter}>
                          {job.company?.companyName}
                        </CompanyNameFilter>
                      </span>
                    </>
                  ) : (
                    <CompanyNameFilter company={companyRef} onFilter={onCompanyFilter}>
                      <SearchHighlight
                        text={job.company?.companyName || ''}
                        marked={marks?.companyName}
                        query={searchKeyword}
                      />
                    </CompanyNameFilter>
                  )}
                  {external ? (
                    // Where it comes from, not whether we verified a company
                    // that never signed up.
                    <>
                      <Tooltip content="Listed from another site; you apply on the employer's site">
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                          <Globe className="h-3 w-3" />
                          {job.sourceLabel ||
                            job.external?.attribution?.cardLabel ||
                            'External job'}
                        </span>
                      </Tooltip>
                      <SourceLogo logo={sourceLogoOf(job)} />
                    </>
                  ) : job.company?.isVerified ? (
                    <Tooltip content="This company has been verified via GST registration">
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--success-light)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--success-dark)]">
                        <ShieldCheck className="h-3 w-3" />
                        GST Verified
                      </span>
                    </Tooltip>
                  ) : (
                    <Tooltip content="This company has not been verified">
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                        Not Verified
                      </span>
                    </Tooltip>
                  )}
                  {((job.company as { totalReviews?: number })?.totalReviews ?? 0) > 0 && (
                    // The company's reviews: not opening this result (search insights)
                    <span data-result-ignore>
                      <RatingBadge
                        rating={(job.company as { averageRating?: number })?.averageRating ?? 0}
                        count={(job.company as { totalReviews?: number })?.totalReviews ?? 0}
                        size="xs"
                        href={
                          (job.company as { slug?: string | null })?.slug
                            ? `/companies/${encodeURIComponent((job.company as { slug?: string | null })!.slug!)}/reviews`
                            : undefined
                        }
                      />
                    </span>
                  )}
                </>
              )}
            </div>

            {/* Meta row */}
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
              <span className="flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" />{' '}
                <SearchHighlight
                  text={job.location}
                  marked={marks?.location}
                  query={searchKeyword}
                />
                {job.additionalLocations.length > 0 && (
                  <span>+{job.additionalLocations.length}</span>
                )}
              </span>
              <span className="flex items-center gap-1">
                <Briefcase className="h-3.5 w-3.5" /> {experienceText(job)}
              </span>
              <span className="flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" /> {formatRelativeDate(jobPostedAt(job))}
              </span>
              {/* Applicants apply elsewhere for an external job: no count. */}
              {!external && typeof job._applicationCount === 'number' && (
                <span className="flex items-center gap-1">
                  <Users className="h-3.5 w-3.5" />
                  {job._applicationCount > 50
                    ? '50+ applicants'
                    : job._applicationCount < 10
                      ? '< 10 applicants'
                      : `${job._applicationCount} applicants`}
                </span>
              )}
              {distanceKm != null && (
                <Tooltip content={distanceTitle(job.locationApproximate)} inline>
                  <span
                    className={cn(
                      'flex items-center gap-1',
                      distanceKm < 10
                        ? 'text-emerald-700'
                        : distanceKm < 30
                          ? 'text-amber-700'
                          : '',
                    )}
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    {distanceLabel(distanceKm, job.locationApproximate)}
                  </span>
                </Tooltip>
              )}
            </div>

            {/* The same role in other cities: an addition, each still its own result */}
            <OtherLocations
              data={job.otherLocations}
              hrefFor={(item) => ROUTES.CANDIDATE.JOB_DETAIL(item.id)}
            />

            {/* Description snippet: where the search matched it, else its start */}
            {passage ? (
              <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[var(--text-muted)]">
                <MarkedText parts={passage} />
              </p>
            ) : (
              (job.summary?.trim() || job.description) && (
                <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[var(--text-muted)]">
                  {truncate(job.summary?.trim() || htmlToText(job.description), 200)}
                </p>
              )
            )}

            {/* Badges */}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {job.type && jobTypeKnown(job) && (
                <Badge variant="info" size="sm">
                  {JOB_TYPE_LABELS[job.type] || job.type}
                </Badge>
              )}
              {job.workMode && (
                <Badge variant="neutral" size="sm">
                  {WORK_MODE_LABELS[job.workMode] || job.workMode}
                </Badge>
              )}
              {job.urgencyLevel === 'URGENT' && (
                <Badge variant="warning" size="sm">
                  Urgent
                </Badge>
              )}
              {job.urgencyLevel === 'IMMEDIATE' && (
                <Badge variant="error" size="sm">
                  Immediate
                </Badge>
              )}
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
              {job.functionalArea && (
                <Badge variant="neutral" size="sm">
                  {FUNCTIONAL_AREA_LABELS[job.functionalArea]}
                </Badge>
              )}
            </div>

            {/* The job's level against theirs (STAGE-FEATURES E1, F1) */}
            <StageFitNote job={job} candidate={stageCandidate} />
            {/* What it states about who may apply (STAGE-FEATURES H2, H3) */}
            <JobEligibilityMarks job={job} />

            {/* Skills */}
            {(job.skillsRequired?.length ?? 0) > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1">
                {skillMatchCount > 0 && (
                  <span
                    className={cn(
                      'mr-1 inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold',
                      skillMatchPct >= 70
                        ? 'bg-emerald-50 text-emerald-700'
                        : skillMatchPct >= 40
                          ? 'bg-amber-50 text-amber-700'
                          : 'bg-slate-100 text-slate-600',
                    )}
                  >
                    {skillMatchCount}/{job.skillsRequired.length} skills match ({skillMatchPct}%)
                  </span>
                )}
                {shownSkills.slice(0, 6).map((skill) => (
                  <Tag
                    key={skill}
                    label={skill}
                    size="sm"
                    variant={skillMatches(skill) ? 'success' : 'primary'}
                  />
                ))}
                {shownSkills.length > 6 && <Tag label={`+${shownSkills.length - 6}`} size="sm" />}
              </div>
            )}

            {/* What it offers: up to 3 (D5), their own first (D12) */}
            <BenefitChips
              items={offerItems}
              max={3}
              preferred={preferredBenefits}
              className="mt-2"
            />
          </div>
        </div>

        {/* Right column: salary + actions */}
        <div className="flex shrink-0 flex-wrap items-center gap-3 @max-lg:justify-between @lg:flex-col @lg:items-end @lg:gap-2">
          <div className="text-right">
            <p className="text-sm font-semibold text-[var(--text)]">
              {salaryHidden(job)
                ? 'Not Disclosed'
                : showLPA
                  ? formatSalaryAsLPA(job.salaryMin, job.salaryMax)
                  : formatSalaryRange(job.salaryMin, job.salaryMax, job.currency)}
            </p>
            {job.salaryType && !showLPA && !salaryHidden(job) && (
              <span className="text-xs text-[var(--text-muted)]">
                {job.salaryType === 'ANNUAL' ? '/yr' : job.salaryType === 'MONTHLY' ? '/mo' : '/hr'}
              </span>
            )}
            {job.salaryNegotiable && (
              <span className="text-success block text-[10px]">Negotiable</span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {/* Applied indicator / Quick Apply */}
            {isApplied ? (
              <Tooltip content="View your application">
                <Link
                  href={ROUTES.CANDIDATE.APPLICATIONS}
                  className="text-success flex items-center gap-1 rounded-lg bg-[var(--success)]/10 px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--success)]/20"
                >
                  <CheckCircle className="h-3 w-3" />
                  Applied
                </Link>
              </Tooltip>
            ) : canQuickApply && onQuickApply ? (
              <Button
                size="sm"
                onClick={onQuickApply}
                data-result-open
                isLoading={isApplying}
                className="text-xs"
                tooltip="Apply instantly without screening questions"
              >
                <Send className="mr-1 h-3 w-3" />
                Quick Apply
              </Button>
            ) : null}

            {/* A job from another source: through /go/job to the employer's site */}
            {external &&
              (appliedOnSite ? (
                <Tooltip content="You told us you applied on the employer's site">
                  <Link
                    href={`${ROUTES.CANDIDATE.APPLICATIONS}?tab=elsewhere`}
                    className="text-success flex items-center gap-1 rounded-lg bg-[var(--success)]/10 px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--success)]/20"
                  >
                    <CheckCircle className="h-3 w-3" />
                    Applied on site
                  </Link>
                </Tooltip>
              ) : (
                <Tooltip content="Apply on the employer's site">
                  <ExternalApplyLink
                    jobId={job.id}
                    surface={applySurface}
                    source={job.sourceLabel}
                    className="bg-primary/10 text-primary hover:bg-primary/20 flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Apply
                  </ExternalApplyLink>
                </Tooltip>
              ))}

            {/* External apply indicator */}
            {!external && !isApplied && job.applyMethod === 'EXTERNAL_URL' && (
              <Tooltip content="Apply on external website">
                <Link
                  href={ROUTES.CANDIDATE.JOB_DETAIL(job.id)}
                  className="bg-primary/10 text-primary hover:bg-primary/20 flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors"
                >
                  <ExternalLink className="h-3 w-3" />
                  Apply
                </Link>
              </Tooltip>
            )}

            {/* Compare button */}
            {onToggleCompare && (
              <Tooltip content={isComparing ? 'Remove from comparison' : 'Add to comparison'}>
                <button
                  onClick={onToggleCompare}
                  className={cn(
                    'cursor-pointer rounded-lg p-2 transition-colors',
                    isComparing
                      ? 'text-primary bg-primary/10'
                      : 'hover:text-primary text-[var(--text-muted)] hover:bg-[var(--bg-secondary)]',
                  )}
                  aria-label={isComparing ? 'Remove from comparison' : 'Add to comparison'}
                >
                  <GitCompareArrows className="h-5 w-5" />
                </button>
              </Tooltip>
            )}

            {/* Share button (lib/job-share.ts) */}
            <JobShareButton
              job={job}
              surface={
                shareSurface ??
                (applySurface === 'recommendation' ? 'RECOMMENDATIONS' : 'CANDIDATE_JOB_CARD')
              }
            />

            {/* Save button */}
            <Tooltip content={isSaved ? 'Unsave job' : 'Save job'}>
              <button
                onClick={onSave}
                disabled={isSaving}
                className={cn(
                  'cursor-pointer rounded-lg p-2 transition-colors disabled:opacity-50',
                  isSaved
                    ? 'text-primary bg-primary/10'
                    : 'hover:text-primary text-[var(--text-muted)] hover:bg-[var(--bg-secondary)]',
                )}
                aria-label={isSaved ? 'Unsave job' : 'Save job'}
              >
                {isSaved ? <BookmarkCheck className="h-5 w-5" /> : <Bookmark className="h-5 w-5" />}
              </button>
            </Tooltip>
          </div>
        </div>
      </div>
    </Card>
  );
}
