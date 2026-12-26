'use client';

/**
 * Public-surface JobCard.
 *
 * Visual parity with the private candidate JobCard (logo, title,
 * company, badges, skills, salary, save/apply CTAs). Apply and Save go
 * through `usePublicJobActions`: guests sign in first, and the candidate's
 * own job page finishes what they started; a candidate saves right here.
 *
 * The card links to `/jobs/{slug}` (public detail URL) instead of the
 * private `/candidate/jobs/{id}` so search engines crawl the canonical
 * SEO URL.
 */

import type { ReactNode } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { isOptimisableImageHost } from '@/lib/image-host';
import {
  Briefcase,
  Building2,
  MapPin,
  Clock,
  Bookmark,
  ShieldCheck,
  Zap,
  Flame,
  Users,
  Send,
  ExternalLink,
  Globe,
  Navigation,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Tag from '@/components/ui/Tag';
import Tooltip from '@/components/ui/Tooltip';
import SearchHighlight, { MarkedText } from '@/components/ui/SearchHighlight';
import OtherLocations, { type OtherLocationsData } from '@/components/jobs/OtherLocations';
import {
  markedValues,
  snippetParts,
  valueMatches,
  type SearchHighlights,
} from '@/lib/search-highlight';
import { JOB_TYPE_LABELS, WORK_MODE_LABELS, FUNCTIONAL_AREA_LABELS } from '@/constants/enums';
import { distanceLabel, distanceTitle, formatSalaryAsLPA, haversineKm } from '@/utils/format';
import { formatRelativeDate, formatSalaryRange, truncate, cn, jobPostedAt } from '@/lib/utils';
import { useClock } from '@/hooks/use-clock';
import { htmlToText } from '@/lib/html-text';
import {
  experienceText,
  isExternalJob,
  jobTypeKnown,
  sourceLogoOf,
  type ApplySurface,
} from '@/lib/external-jobs';
import type { SourceLogoInfo } from '@/types/job';
import SourceLogo from '@/components/jobs/SourceLogo';
import { analytics } from '@/lib/analytics/track';
import { usePublicJobActions } from '@/hooks/use-public-job-actions';
import RatingBadge from '@/components/reviews/RatingBadge';
import ExternalApplyLink from '@/components/jobs/ExternalApplyLink';
import JobShareButton from '@/components/jobs/JobShareButton';
import type { JobShareSurface } from '@/lib/job-share';
import {
  CompanyLogoFilter,
  jobCompanyHref,
  jobCompanyRef,
} from '@/components/jobs/CompanyFilterTrigger';
import type { JobSearchCompanyRef } from '@/services/public-jobs.service';
import MatchBadge from '@/components/matching/MatchBadge';
import type { MatchSummary } from '@/types/match';
import BenefitChips from '@/components/benefits/BenefitChips';
import { usePreferredBenefits } from '@/components/benefits/use-preferred-benefits';
import { jobCardBenefitItems, type BenefitItem } from '@/lib/benefits-catalog';
import { useAuth } from '@/hooks/use-auth';

/**
 * The public JobCard accepts a relaxed Job shape — server-side
 * sanitisation strips contact fields, so we don't try to render them.
 */
export interface PublicJobCardData {
  id: string;
  slug?: string | null;
  title: string;
  description?: string;
  /** Plain text, at most 600 characters (28 Nov 2026): the card's snippet when there's one */
  summary?: string | null;
  /** What it offers (lib/benefits-catalog.ts): the search's keys, or the job's own list */
  benefitKeys?: string[];
  benefitItems?: BenefitItem[] | null;
  jobPerks?: string[];
  accommodationProvided?: boolean | null;
  relocationAssistance?: boolean | null;
  companyBenefitItems?: BenefitItem[];
  location: string;
  additionalLocations?: string[];
  experienceMin: number;
  experienceMax?: number | null;
  salaryMin?: number | string | null;
  salaryMax?: number | string | null;
  salaryDisclosed?: boolean;
  salaryNotDisclosed?: boolean;
  salaryNegotiable?: boolean;
  salaryType?: 'ANNUAL' | 'MONTHLY' | 'HOURLY' | string | null;
  currency?: string | null;
  type?: string | null;
  workMode?: string | null;
  urgencyLevel?: string | null;
  isFeatured?: boolean | null;
  isPwdFriendly?: boolean | null;
  visaSponsorshipAvailable?: boolean | null;
  isConfidential?: boolean | null;
  functionalArea?: string | null;
  skillsRequired?: string[];
  applyMethod?: string | null;
  externalApplyUrl?: string | null;
  /** When the job went live; older payloads may not carry it. */
  publishedAt?: string | null;
  createdAt: string;
  /** Its company's id (search results; none on a confidential job) */
  companyId?: string | null;
  clientCompanyName?: string | null;
  _applicationCount?: number;
  /** EXTERNAL: a job from another source, applied to on the employer's site. */
  origin?: 'NATIVE' | 'EXTERNAL' | null;
  /** NOINDEX: an external job search engines may not index yet (left out of list markup) */
  seoMode?: string | null;
  /** An external job's source chip ("Company site", "via …"). */
  sourceLabel?: string | null;
  /** The logo the source's licence requires on every advert (Adzuna's label) */
  sourceLogo?: SourceLogoInfo | null;
  /** Posted at the source for an external job, else when it went live. */
  postedAt?: string | null;
  experienceKnown?: boolean;
  jobTypeKnown?: boolean;
  /** What the search marked in this job (title, company, skills, a passage) */
  _highlight?: SearchHighlights;
  /** The same role from the same company in other cities (the job search) */
  otherLocations?: OtherLocationsData | null;
  /** Its point on the map (the job search); a city centre when approximate */
  latitude?: number | null;
  longitude?: number | null;
  locationApproximate?: boolean;
  company?: {
    id?: string;
    slug?: string | null;
    companyName?: string;
    logo?: string | null;
    isVerified?: boolean | null;
    /** UNCLAIMED: a company page the external jobs engine created. */
    claimStatus?: string | null;
    averageRating?: number;
    totalReviews?: number;
    /** Its page is public (the job search says so since 5 Dec 2026): the card links its name */
    publicSearchable?: boolean | null;
  } | null;
}

interface Props {
  job: PublicJobCardData;
  searchKeyword?: string;
  /**
   * Forces the guest CTA variant ("Sign in to apply", etc.). Leave
   * undefined to auto-detect from the live auth state (the auth store) —
   * the right choice for server-rendered pages that double as
   * in-app surfaces (company detail, public job listing) so logged-in
   * users see the action-label variant instead of "Sign in to apply".
   */
  isGuest?: boolean;
  /** Where an external job's apply click comes from (the /go/job surface) */
  applySurface?: ApplySurface;
  /** Where its share button is, for job shares (by default from `applySurface`) */
  shareSurface?: JobShareSurface;
  /** "Near me": the point the visitor searched from, for "x km" on the card */
  userLat?: number;
  userLng?: number;
  /**
   * The job listing's Company filter: the company's logo shows only its jobs
   * (its name links to its page since 5 Dec 2026). Left out elsewhere, where
   * the logo is plain.
   */
  onCompanyFilter?: (company: JobSearchCompanyRef) => void;
  /**
   * Link the company's name to its page (when it has a public one). False on
   * the company's own page, where it would only lead back to it.
   */
  linkCompany?: boolean;
  /** A signed-in candidate's match on it ("86% match"), when known */
  match?: MatchSummary;
}

/** Posted within so many hours of `now` (none while the page hydrates: lib use-clock) */
function isPostedWithin(postedAt: string, hours: number, now: number | null): boolean {
  const d = new Date(postedAt);
  if (now === null || Number.isNaN(d.getTime())) return false;
  return now - d.getTime() <= hours * 60 * 60 * 1000;
}

function jobDetailHref(job: PublicJobCardData): string {
  return job.slug ? `/jobs/${job.slug}` : `/jobs/${job.id}`;
}

export default function PublicJobCard({
  job,
  searchKeyword,
  isGuest,
  applySurface = 'card',
  shareSurface,
  userLat,
  userLng,
  onCompanyFilter,
  match,
  linkCompany = true,
}: Props) {
  // The company its logo can filter the listing to
  const companyRef = onCompanyFilter ? jobCompanyRef(job) : null;
  // Its name: a link to the company's page, when it has a public one (5 Dec 2026)
  const companyHref = linkCompany ? jobCompanyHref(job) : null;
  const companyName = (inside: ReactNode) =>
    companyHref ? (
      <Link
        href={companyHref}
        // Not opening this result (search insights)
        data-result-ignore
        className="hover:text-primary min-w-0 underline-offset-2 transition-colors hover:underline"
      >
        {inside}
      </Link>
    ) : (
      inside
    );
  const distanceKm =
    userLat !== undefined &&
    userLng !== undefined &&
    typeof job.latitude === 'number' &&
    typeof job.longitude === 'number'
      ? haversineKm(userLat, userLng, job.latitude, job.longitude)
      : null;
  const { isAuthenticated, apply, toggleSave, isSaved, isSaving } = usePublicJobActions();
  // Resolved guest flag — explicit prop wins, otherwise derive from
  // live auth state. Means callers can keep passing `isGuest` for
  // legacy/test reasons but server components don't have to.
  const guest = isGuest ?? !isAuthenticated;
  // Up to 3 of what it offers (D5), a signed-in candidate's own first (D12)
  const { user } = useAuth();
  const preferredBenefits = usePreferredBenefits(!guest && user?.role === 'CANDIDATE');
  const offerItems = jobCardBenefitItems(job);

  const showLPA = (job.currency || 'INR').toUpperCase() === 'INR' && job.salaryType === 'ANNUAL';
  const external = isExternalJob(job);
  const posted = jobPostedAt(job);
  // The badges by the clock: after the page hydrates (its server render has none)
  const now = useClock();
  const isNew = isPostedWithin(posted, 24, now);
  const isHot =
    (job.urgencyLevel === 'URGENT' || job.urgencyLevel === 'IMMEDIATE') &&
    isPostedWithin(posted, 72, now);
  const canQuickApply = !external && job.applyMethod === 'IN_PLATFORM';

  const handleApply = () => {
    if (!guest) {
      analytics.track({
        name: 'job_apply_click',
        props: { jobId: job.id, origin: 'NATIVE', surface: 'card' },
      });
    }
    apply(job.id);
  };
  const saved = isSaved(job.id);
  const saveLabel = guest ? 'Sign in to save' : saved ? 'Remove from your saved jobs' : 'Save job';

  // What the search matched: its marks, a passage of the description, and
  // the matching skills shown first (so a match isn't hidden in "+3")
  const marks = job._highlight;
  const passage = snippetParts(marks?.descriptionText);
  const markedSkills = markedValues(marks?.['skills.text']);
  const skillMatches = (skill: string) => valueMatches(skill, markedSkills, searchKeyword);
  const skills = job.skillsRequired ?? [];
  const shownSkills = [...skills.filter(skillMatches), ...skills.filter((s) => !skillMatches(s))];

  const salaryNumMin =
    typeof job.salaryMin === 'string' ? Number(job.salaryMin) : (job.salaryMin ?? null);
  const salaryNumMax =
    typeof job.salaryMax === 'string' ? Number(job.salaryMax) : (job.salaryMax ?? null);

  return (
    // @container: the card lays itself out by its own width, not the
    // screen's. In the three-column /jobs at 1024px it is only ~350px wide
    // and stacks like on a phone, instead of pinching the title to ~110px
    // beside the salary and Apply column.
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
                // Beside the company's name: the name says it (lib/image-alt.ts)
                alt=""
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
                  href={jobDetailHref(job)}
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
              {match && (
                <MatchBadge
                  score={match.score}
                  label={match.label}
                  reasons={match.reasons}
                  gaps={match.gaps}
                  size="xs"
                />
              )}
            </div>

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
                        {companyName(job.company?.companyName)}
                      </span>
                    </>
                  ) : (
                    companyName(
                      <SearchHighlight
                        text={job.company?.companyName ?? ''}
                        marked={marks?.companyName}
                        query={searchKeyword}
                      />,
                    )
                  )}
                  {external ? (
                    // A job from another source: say where it comes from, not
                    // whether we verified a company that never signed up.
                    <>
                      <Tooltip content="Listed from another site; you apply on the employer's site">
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                          <Globe className="h-3 w-3" />
                          {job.sourceLabel || 'External job'}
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
                  {(job.company?.totalReviews ?? 0) > 0 && (
                    // The company's reviews: not opening this result (search insights)
                    <span data-result-ignore>
                      <RatingBadge
                        rating={job.company?.averageRating ?? 0}
                        count={job.company?.totalReviews ?? 0}
                        size="xs"
                        href={
                          job.company?.slug
                            ? `/companies/${encodeURIComponent(job.company.slug)}/reviews`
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
                {(job.additionalLocations?.length ?? 0) > 0 && (
                  <span>+{job.additionalLocations!.length}</span>
                )}
              </span>
              <span className="flex items-center gap-1">
                <Briefcase className="h-3.5 w-3.5" /> {experienceText(job)}
              </span>
              <span className="flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" />{' '}
                {/* The server's page can be a minute older than the browser's clock */}
                <time dateTime={posted} suppressHydrationWarning>
                  {formatRelativeDate(posted)}
                </time>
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
              {/* "Near me": how far, from where the visitor searched */}
              {distanceKm !== null && (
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
              hrefFor={(item) => (item.slug ? `/jobs/${item.slug}` : `/jobs/${item.id}`)}
            />

            {/* Description snippet: where the search matched it, else its start */}
            {passage ? (
              <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[var(--text-muted)]">
                <MarkedText parts={passage} />
              </p>
            ) : (
              (job.summary?.trim() || job.description) && (
                <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[var(--text-muted)]">
                  {truncate(job.summary?.trim() || htmlToText(job.description ?? ''), 200)}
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
                  {FUNCTIONAL_AREA_LABELS[job.functionalArea] || job.functionalArea}
                </Badge>
              )}
            </div>

            {/* Skills */}
            {shownSkills.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1">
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

            {/* What it offers: up to 3 (D5), the candidate's own first (D12) */}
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
              {job.salaryNotDisclosed
                ? 'Not disclosed'
                : showLPA
                  ? formatSalaryAsLPA(salaryNumMin, salaryNumMax)
                  : formatSalaryRange(salaryNumMin, salaryNumMax, job.currency ?? 'INR')}
            </p>
            {job.salaryType && !showLPA && !job.salaryNotDisclosed && (
              <span className="text-xs text-[var(--text-muted)]">
                {job.salaryType === 'ANNUAL' ? '/yr' : job.salaryType === 'MONTHLY' ? '/mo' : '/hr'}
              </span>
            )}
            {job.salaryNegotiable && (
              <span className="text-success block text-[10px]">Negotiable</span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {canQuickApply && (
              <Button
                size="sm"
                onClick={handleApply}
                data-result-open
                className="text-xs"
                tooltip={guest ? 'Sign in to apply' : 'Apply to this job'}
              >
                <Send className="mr-1 h-3 w-3" />
                {guest ? 'Sign in to apply' : 'Quick Apply'}
              </Button>
            )}

            {external && (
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
            )}

            {!external && job.applyMethod === 'EXTERNAL_URL' && (
              <Tooltip content="View details + apply on external website">
                <Link
                  href={jobDetailHref(job)}
                  className="bg-primary/10 text-primary hover:bg-primary/20 flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors"
                >
                  <ExternalLink className="h-3 w-3" />
                  Apply
                  {/* Says which job to search engines and screen readers (5 Dec 2026) */}
                  <span className="sr-only"> for {job.title}</span>
                </Link>
              </Tooltip>
            )}

            {/* Anyone can share, signed in or not (lib/job-share.ts) */}
            <JobShareButton
              job={job}
              surface={
                shareSurface ??
                (applySurface === 'company_page'
                  ? 'COMPANY_PAGE'
                  : applySurface === 'recommendation'
                    ? 'RECOMMENDATIONS'
                    : 'JOB_CARD')
              }
            />

            <Tooltip content={saveLabel}>
              <button
                type="button"
                onClick={() => toggleSave(job.id)}
                disabled={isSaving(job.id)}
                className={cn(
                  'cursor-pointer rounded-lg p-2 transition-colors',
                  'hover:text-primary hover:bg-[var(--bg-secondary)]',
                  saved ? 'text-primary' : 'text-[var(--text-muted)]',
                )}
                aria-label={saveLabel}
                aria-pressed={guest ? undefined : saved}
              >
                <Bookmark className={cn('h-5 w-5', saved && 'fill-current')} />
              </button>
            </Tooltip>
          </div>
        </div>
      </div>
    </Card>
  );
}
