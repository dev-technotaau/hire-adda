'use client';

/**
 * Public job-detail view — rendered at /jobs/{slug-with-shortid}.
 *
 * Renders all the public-safe job information (sanitised by the
 * backend). Apply and Save go through usePublicJobActions: guests sign in
 * first, and the candidate's own job page finishes what they started.
 *
 * A job from another source (`job.external`) shows where it comes from,
 * applies on the employer's site through /go/job/{id}, and says so when
 * it's out of search for now or its company hasn't joined Hire Adda
 * (external-jobs-free-routes-scope.md §3.8, task 1.10).
 *
 * Everything the posting form asks shows here, as on the signed-in
 * candidate's job page (12 Nov 2026): the client hired for, other cities,
 * shift, PwD / visa / diversity badges, a negotiable salary, preferred skills
 * with a star, the job's facts, perks, the interview process and a walk-in's
 * when and where (PublicJobFacts.tsx). Contacts stay off (the sanitiser).
 */

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { logoAlt } from '@/lib/image-alt';
import { isOptimisableImageHost } from '@/lib/image-host';
import {
  Briefcase,
  MapPin,
  Clock,
  Building2,
  ShieldCheck,
  Send,
  Bookmark,
  Share2,
  ExternalLink,
  Check,
  ChevronRight,
  Flag,
  Globe,
  AlertTriangle,
  UserPlus,
  Users,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import Button, { buttonVariants } from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Tooltip from '@/components/ui/Tooltip';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import PublicJobCard from './PublicJobCard';
import RatingBadge from '@/components/reviews/RatingBadge';
import HiringTeamCard from '@/components/jobs/HiringTeamCard';
import ReportJobModal from '@/components/jobs/ReportJobModal';
import JobSafetyNotice from '@/components/jobs/JobSafetyNotice';
import { useActionTrigger } from '@/hooks/use-action-trigger';
import { usePublicJobActions } from '@/hooks/use-public-job-actions';
import { resolveApplyAction, WALK_IN_DETAILS_ID } from '@/lib/job-apply';
import { experienceText, jobTypeKnown, sourceLogoOf } from '@/lib/external-jobs';
import SourceLogo from '@/components/jobs/SourceLogo';
import {
  FUNCTIONAL_AREA_LABELS,
  JOB_TYPE_LABELS,
  SHIFT_TYPE_LABELS,
  WORK_MODE_LABELS,
} from '@/constants/enums';
import { cn, formatRelativeDate, formatSalaryRange, jobPostedAt } from '@/lib/utils';
import { startJobShare } from '@/lib/job-share';
import { analytics } from '@/lib/analytics/track';
import { formatSalaryAsLPA } from '@/utils/format';
import { applicantsLabel, openingsLabel, salaryHidden } from '@/lib/job-stats';
import type { PublicJobDetailResult } from '@/services/public-jobs.service';
import ExternalApplyLink from '@/components/jobs/ExternalApplyLink';
import { JobFactsCard, JobSkillsCard, WalkInCard } from './PublicJobFacts';
import JobBenefitsSection, { jobHasOffer } from '@/components/benefits/JobBenefitsSection';
import { useAuth } from '@/hooks/use-auth';
import { usePreferredBenefits } from '@/components/benefits/use-preferred-benefits';
import { htmlHasWords } from '@/lib/html-words';
import type { JobPageLinks } from '@/lib/job-landings';

interface Props {
  data: PublicJobDetailResult;
  /**
   * The landing pages the job is on, labelled on the server (5 Dec 2026,
   * lib/job-landings jobPageLinks): its place's and role's pages in its
   * breadcrumbs, its location line's link, and pages to browse after its
   * similar jobs. Job pages linked none of them before.
   */
  links?: JobPageLinks;
}

export default function PublicJobDetailView({ data, links }: Props) {
  const { isAuthenticated, asCandidate, apply, toggleSave, setSaved, isSaved, isSaving } =
    usePublicJobActions();
  const { job, related } = data;
  const applyAction = resolveApplyAction(job, 'detail');
  const external = job.external ?? null;
  const attribution = external?.attribution ?? null;
  const typeKnown = jobTypeKnown(job);
  const experienceKnown = external?.experienceKnown ?? true;
  // The company's page, unless it's hidden (its owner's choice, or a review):
  // then the company is named without a link to a page that isn't there
  const companySlug = job.company?.publicSearchable === false ? null : job.company?.slug;
  const companyHref =
    job.company?.publicSearchable === false
      ? null
      : companySlug
        ? `/companies/${companySlug}`
        : `/company/${job.company?.id ?? ''}`;
  const [reportOpen, setReportOpen] = useState(false);

  // One job_view per job page, with where the job comes from.
  const viewed = useRef<string | null>(null);
  useEffect(() => {
    if (viewed.current === job.id) return;
    viewed.current = job.id;
    analytics.track({
      name: 'job_view',
      props: {
        jobId: job.id,
        title: job.title,
        companyName: job.company?.companyName,
        origin: external ? 'EXTERNAL' : 'NATIVE',
        source: attribution?.sourceName,
      },
    });
  }, [job.id, job.title, job.company?.companyName, external, attribution?.sourceName]);

  const showLPA = (job.currency || 'INR').toUpperCase() === 'INR' && job.salaryType === 'ANNUAL';
  // The header's openings and applicants (a band, never the exact number)
  const openings = openingsLabel(job.numberOfOpenings);
  const applicants = applicantsLabel(job.applicantsBand);
  const salaryNumMin =
    typeof job.salaryMin === 'string' ? Number(job.salaryMin) : (job.salaryMin ?? null);
  const salaryNumMax =
    typeof job.salaryMax === 'string' ? Number(job.salaryMax) : (job.salaryMax ?? null);
  const salaryIsHidden = salaryHidden(job);
  // An agency's job for a client (a confidential job names neither)
  const forClient = Boolean(job.clientCompanyName && !job.isConfidential);
  // The other cities the job is in (the header's location is the first)
  const otherLocations = (job.additionalLocations ?? []).filter((l) => l && l !== job.location);
  const diversityTags = job.diversityTags ?? [];
  // The benefits that matter to a signed-in candidate (D12): marked on the offer
  const { user } = useAuth();
  const preferredBenefits = usePreferredBenefits(isAuthenticated && user?.role === 'CANDIDATE');

  const onApply = () => {
    analytics.track({
      name: 'job_apply_click',
      props: { jobId: job.id, origin: 'NATIVE', surface: 'detail' },
    });
    // The candidate's own job page, where the apply form is (after signing in)
    apply(job.id);
  };
  const onSave = () => toggleSave(job.id);
  const saved = isSaved(job.id);
  // Signing in from a page opened before 22 Dec 2026 comes back here
  useActionTrigger('apply', () => apply(job.id));
  useActionTrigger('save', () => {
    if (asCandidate('save', job.id)) void setSaved(job.id, true);
  });
  // A walk-in with its venue published: the when and where are on this page
  // (the contact is for signed-in candidates), so the button goes there
  const onWalkInDetails = () => {
    analytics.track({
      name: 'job_apply_click',
      props: { jobId: job.id, origin: 'NATIVE', surface: 'detail' },
    });
    document
      .getElementById(WALK_IN_DETAILS_ID)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="under-public-header bg-[var(--bg)]">
      <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {/* Beside the rail: the main column, then the scam card and disclaimer
            under it (the rail spans both rows; the second takes any height
            the rail adds). On a phone: main column, rail, scam card. */}
        <div className="grid gap-6 lg:grid-cols-[1fr_320px] lg:grid-rows-[auto_1fr]">
          {/* Main column */}
          <div className="min-w-0 space-y-6 lg:col-start-1 lg:row-start-1">
            {external?.softHidden && (
              <div
                role="status"
                className="flex items-start gap-3 rounded-xl border border-[var(--warning)]/30 bg-[var(--warning-light)] p-4 text-sm text-[var(--text)]"
              >
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--warning-dark)]" />
                <p>
                  <span className="font-semibold">Temporarily unavailable.</span> This job is out of
                  search while we check it. It may have closed: check the employer&apos;s site
                  before you apply.
                </p>
              </div>
            )}
            <Card padding="lg">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                {/* Below 360px the logo sits above the title, which then has the
                    card's whole width (beside it, a 280px screen left the title
                    ~120px, too narrow for a word like "Cybersecurity") */}
                <div className="flex min-w-0 flex-1 gap-4 max-[360px]:flex-col max-[360px]:gap-3">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[var(--bg-tertiary)]">
                    {job.company?.logo ? (
                      <Image
                        src={job.company.logo}
                        alt={logoAlt(job.company.companyName)}
                        width={48}
                        height={48}
                        sizes="48px"
                        priority
                        unoptimized={!isOptimisableImageHost(job.company.logo)}
                        className="h-12 w-12 rounded-xl object-contain"
                      />
                    ) : (
                      <Building2 className="h-8 w-8 text-[var(--text-muted)]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h1 className="text-2xl font-bold text-[var(--text)] sm:text-3xl">
                      {job.title}
                    </h1>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[var(--text-secondary)]">
                      {/* Confidential postings arrive with the employer masked by the API, so there is no profile to link; nor when the company hid its page. */}
                      {/* An agency hiring for a client: the client by name, then the
                          agency posting it (the one with a page) */}
                      {forClient && (
                        <span className="font-medium text-[var(--text)]">
                          {job.clientCompanyName}
                        </span>
                      )}
                      <span className={forClient ? 'text-xs text-[var(--text-muted)]' : undefined}>
                        {forClient && 'via '}
                        {job.isConfidential || !companyHref ? (
                          <span className="font-medium">{job.company?.companyName}</span>
                        ) : (
                          <Link href={companyHref} className="hover:text-primary font-medium">
                            {job.company?.companyName}
                          </Link>
                        )}
                      </span>
                      {job.company?.isVerified && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--success-light)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--success-dark)]">
                          <ShieldCheck className="h-3 w-3" />
                          GST Verified
                        </span>
                      )}
                      {((job.company as { totalReviews?: number })?.totalReviews ?? 0) > 0 && (
                        <RatingBadge
                          rating={(job.company as { averageRating?: number })?.averageRating ?? 0}
                          count={(job.company as { totalReviews?: number })?.totalReviews ?? 0}
                          size="xs"
                          href={
                            companySlug
                              ? `/companies/${encodeURIComponent(companySlug)}/reviews`
                              : undefined
                          }
                        />
                      )}
                    </p>
                    {attribution && (
                      <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                        <Globe className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                        {attribution.linkUrl ? (
                          <a
                            href={attribution.linkUrl}
                            target="_blank"
                            rel={`${attribution.rel} noopener`}
                            className="hover:text-primary hover:underline"
                          >
                            {attribution.detailLine}
                          </a>
                        ) : (
                          <span>{attribution.detailLine}</span>
                        )}
                        {/* The logo the source's licence requires, at its minimum size. */}
                        <SourceLogo logo={sourceLogoOf({ external: { attribution } })} />
                      </p>
                    )}
                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
                      <span className="flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />{' '}
                        {links?.placeHref ? (
                          // Its place's jobs (the page of the place its location names)
                          <Link
                            href={links.placeHref}
                            className="hover:text-primary hover:underline"
                          >
                            {job.location}
                          </Link>
                        ) : (
                          job.location
                        )}
                      </span>
                      {otherLocations.length > 0 && (
                        <span className="min-w-0 break-words">
                          Also in {otherLocations.join(', ')}
                        </span>
                      )}
                      <span className="flex items-center gap-1">
                        <Briefcase className="h-3.5 w-3.5" /> {experienceText(job)}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" /> Posted{' '}
                        {/* The server's page can be a minute older than the browser's clock */}
                        <time dateTime={jobPostedAt(job)} suppressHydrationWarning>
                          {formatRelativeDate(jobPostedAt(job))}
                        </time>
                      </span>
                      {openings && (
                        <span className="flex items-center gap-1">
                          <UserPlus className="h-3.5 w-3.5" /> {openings}
                        </span>
                      )}
                      {applicants && (
                        <Tooltip content="People who applied on Hire Adda, rounded down">
                          <span className="flex items-center gap-1">
                            <Users className="h-3.5 w-3.5" /> {applicants}
                          </span>
                        </Tooltip>
                      )}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {job.type && typeKnown && (
                        <Badge variant="info" size="sm">
                          {JOB_TYPE_LABELS[job.type] || job.type}
                        </Badge>
                      )}
                      {job.workMode && (
                        <Badge variant="neutral" size="sm">
                          {WORK_MODE_LABELS[job.workMode] || job.workMode}
                        </Badge>
                      )}
                      {job.shiftType && (
                        <Badge variant="neutral" size="sm">
                          {SHIFT_TYPE_LABELS[job.shiftType] || job.shiftType}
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
                          PwD friendly
                        </Badge>
                      )}
                      {job.visaSponsorshipAvailable && (
                        <Badge variant="info" size="sm">
                          Visa sponsorship
                        </Badge>
                      )}
                      {job.functionalArea &&
                        (links?.factHrefs.functionalArea ? (
                          // Its category's page (5 Dec 2026)
                          <Link
                            href={links.factHrefs.functionalArea}
                            className="rounded-full transition-opacity hover:opacity-80"
                          >
                            <Badge variant="neutral" size="sm">
                              {FUNCTIONAL_AREA_LABELS[job.functionalArea] || job.functionalArea}
                            </Badge>
                          </Link>
                        ) : (
                          <Badge variant="neutral" size="sm">
                            {FUNCTIONAL_AREA_LABELS[job.functionalArea] || job.functionalArea}
                          </Badge>
                        ))}
                    </div>
                    {diversityTags.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {diversityTags.map((tag) => (
                          <Badge key={tag} variant="accent" size="sm">
                            {tag}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex flex-col items-stretch gap-2 sm:items-end">
                  <p className="text-right text-base font-bold text-[var(--text)] sm:text-lg">
                    {salaryIsHidden
                      ? 'Not disclosed'
                      : showLPA
                        ? formatSalaryAsLPA(salaryNumMin, salaryNumMax)
                        : formatSalaryRange(salaryNumMin, salaryNumMax, job.currency ?? 'INR')}
                    {job.salaryNegotiable && !salaryIsHidden && (
                      <span className="text-success block text-xs font-medium">Negotiable</span>
                    )}
                  </p>
                  {applyAction.kind === 'source' ? (
                    // Through /go/job: it logs the click and checks the job is still open.
                    <ExternalApplyLink
                      jobId={job.id}
                      surface="detail"
                      source={attribution?.sourceName}
                      className={buttonVariants({ variant: 'primary', size: 'md' })}
                    >
                      <ExternalLink className="h-4 w-4 shrink-0" />
                      {applyAction.label}
                    </ExternalApplyLink>
                  ) : applyAction.kind === 'external' ? (
                    <Button
                      variant="primary"
                      size="md"
                      leftIcon={<ExternalLink className="h-4 w-4" />}
                      onClick={() => {
                        if (!asCandidate('apply', job.id)) return;
                        window.open(applyAction.url, '_blank', 'noopener,noreferrer');
                      }}
                    >
                      Apply on company site
                    </Button>
                  ) : applyAction.kind === 'walk_in' && applyAction.hasDetails ? (
                    <Button
                      variant="primary"
                      size="md"
                      leftIcon={<MapPin className="h-4 w-4" />}
                      onClick={onWalkInDetails}
                    >
                      Walk-in details
                    </Button>
                  ) : (
                    // An email address, and a walk-in with no venue yet, are for
                    // signed-in candidates: the candidate job page shows them
                    // (?action=apply picks the right one).
                    <Button
                      variant="primary"
                      size="md"
                      leftIcon={<Send className="h-4 w-4" />}
                      onClick={onApply}
                    >
                      {applyAction.kind === 'in_platform' ? 'Apply now' : 'How to apply'}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="md"
                    leftIcon={<Bookmark className={cn('h-4 w-4', saved && 'fill-current')} />}
                    onClick={onSave}
                    disabled={isSaving(job.id)}
                    aria-pressed={isAuthenticated ? saved : undefined}
                  >
                    {saved ? 'Saved' : 'Save job'}
                  </Button>
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={<Share2 className="h-3.5 w-3.5" />}
                      // A followed link of its own (lib/job-share.ts); a job
                      // with no public page still shares this page, as before
                      onClick={() => startJobShare(job, 'JOB_PAGE', { allowPageLink: true })}
                    >
                      Share
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={<Flag className="h-3.5 w-3.5" />}
                      onClick={() => setReportOpen(true)}
                    >
                      Report
                    </Button>
                  </div>
                </div>
              </div>
            </Card>

            {/* AEO + Speakable answer paragraph — voice assistants and AI
                search engines extract this region as the direct answer
                to "what is <job title> at <company>". Reuses fields
                already rendered, no new data fetch. Kept as plain prose
                for crawler legibility; mirrors values in the card above. */}
            <p
              data-speakable="true"
              className="-mt-3 text-sm leading-relaxed text-[var(--text-secondary)]"
            >
              {`${job.title} at ${job.company?.companyName ?? 'a verified employer'}`}
              {job.location ? ` based in ${job.location}` : ''}
              {experienceKnown && job.experienceMin != null
                ? `. Requires ${job.experienceMin}${
                    job.experienceMax && job.experienceMax !== job.experienceMin
                      ? `–${job.experienceMax}`
                      : '+'
                  } years of experience`
                : ''}
              {job.type && typeKnown
                ? `, ${(JOB_TYPE_LABELS[job.type] || job.type).toLowerCase()}`
                : ''}
              {job.workMode
                ? ` (${(WORK_MODE_LABELS[job.workMode] || job.workMode).toLowerCase()})`
                : ''}
              {external
                ? `. Listed from ${attribution?.sourceName ?? 'another site'}; you apply on ${
                    attribution?.destinationHost ?? "the employer's site"
                  }.`
                : '. Apply on Hire Adda — verified employer, fast hiring, no scams.'}
            </p>

            {/* Job description: the summary first (28 Nov 2026) */}
            <Card padding="lg">
              <h2 className="mb-3 text-lg font-bold text-[var(--text)]">Job description</h2>
              {job.summary?.trim() && (
                <p className="mb-4 text-base leading-relaxed whitespace-pre-line text-[var(--text)]">
                  {job.summary}
                </p>
              )}
              {job.description && (
                <div
                  className="prose prose-sm max-w-none text-[var(--text-secondary)]"
                  dangerouslySetInnerHTML={{ __html: job.description }}
                />
              )}
              {job.keyResponsibilities && (
                <div className="mt-5">
                  <h3 className="mb-2 text-sm font-bold tracking-wider text-[var(--text)] uppercase">
                    Key responsibilities
                  </h3>
                  <div
                    className="prose prose-sm max-w-none text-[var(--text-secondary)]"
                    dangerouslySetInnerHTML={{ __html: job.keyResponsibilities }}
                  />
                </div>
              )}
              {htmlHasWords(job.keyTechnicalSkills) && (
                <div className="mt-5">
                  <h3 className="mb-2 text-sm font-bold tracking-wider text-[var(--text)] uppercase">
                    Key technical skills
                  </h3>
                  <div
                    className="prose prose-sm max-w-none text-[var(--text-secondary)]"
                    dangerouslySetInnerHTML={{ __html: job.keyTechnicalSkills ?? '' }}
                  />
                </div>
              )}
              {htmlHasWords(job.preferredSkillsText) && (
                <div className="mt-5">
                  <h3 className="mb-2 text-sm font-bold tracking-wider text-[var(--text)] uppercase">
                    Preferred skills
                  </h3>
                  <div
                    className="prose prose-sm max-w-none text-[var(--text-secondary)]"
                    dangerouslySetInnerHTML={{ __html: job.preferredSkillsText ?? '' }}
                  />
                </div>
              )}
              {job.requirements && (
                <div className="mt-5">
                  <h3 className="mb-2 text-sm font-bold tracking-wider text-[var(--text)] uppercase">
                    Requirements
                  </h3>
                  <div
                    className="prose prose-sm max-w-none text-[var(--text-secondary)]"
                    dangerouslySetInnerHTML={{ __html: job.requirements }}
                  />
                </div>
              )}
              {job.interviewProcess && (
                <div className="mt-5">
                  <h3 className="mb-2 text-sm font-bold tracking-wider text-[var(--text)] uppercase">
                    Interview process
                  </h3>
                  <p className="text-sm whitespace-pre-wrap text-[var(--text-secondary)]">
                    {job.interviewProcess}
                  </p>
                </div>
              )}
            </Card>

            {/* Benefits & perks: the job's own, then "Also at {Company}" (never on
                a confidential or client job), then its text (28 Nov 2026) */}
            {jobHasOffer(job, job.benefits) && (
              <Card padding="lg">
                <h2 className="mb-4 text-lg font-bold text-[var(--text)]">Benefits & perks</h2>
                <JobBenefitsSection
                  title={null}
                  job={job}
                  extraHtml={job.benefits}
                  companyName={job.company?.companyName}
                  companyHref={
                    job.company?.slug && job.company.publicSearchable !== false
                      ? `/companies/${job.company.slug}?tab=benefits`
                      : null
                  }
                  preferred={preferredBenefits}
                />
              </Card>
            )}

            {/* A walk-in's when and where ("Walk-in details" scrolls here) */}
            <WalkInCard job={job} />

            {/* Skills: must have, preferred (starred), certifications, languages */}
            <JobSkillsCard job={job} />

            {/* The job's facts: role, education, dates, requirements and extras */}
            <JobFactsCard job={job} factHrefs={links?.factHrefs} />
          </div>

          {/* Right rail */}
          <aside className="space-y-6 lg:col-start-2 lg:row-start-1 lg:row-end-3">
            {/* Guest-only onboarding card. Logged-in users already have
                the top-of-page Apply button + dashboard chrome around
                them, so this duplicate "sign up free" CTA is noise. */}
            {!isAuthenticated && (
              <Card padding="lg">
                <div className="flex items-start gap-3">
                  <div className="bg-primary-light text-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
                    {external ? (
                      <Bookmark className="h-5 w-5" aria-hidden />
                    ) : (
                      <Send className="h-5 w-5" aria-hidden />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-base font-bold text-[var(--text)]">
                      {external ? 'Save this job for later' : 'Apply in one click'}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">Free for candidates</p>
                  </div>
                </div>
                <ul className="mt-4 space-y-2">
                  {(external
                    ? [
                        'Keep it in your saved jobs',
                        'Track where you’ve applied',
                        'Get alerts for new jobs like this one',
                      ]
                    : [
                        'Apply with the profile and resume you’ve saved',
                        'Save jobs and track every application',
                        'Get alerts for new jobs like this one',
                      ]
                  ).map((benefit) => (
                    <li
                      key={benefit}
                      className="flex items-start gap-2 text-sm text-[var(--text-secondary)]"
                    >
                      <Check className="text-success mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                      <span>{benefit}</span>
                    </li>
                  ))}
                </ul>
                <Button
                  variant="primary"
                  size="md"
                  fullWidth
                  className="mt-4"
                  leftIcon={
                    external ? (
                      <Bookmark className="h-4 w-4" aria-hidden />
                    ) : (
                      <Send className="h-4 w-4" aria-hidden />
                    )
                  }
                  onClick={external ? onSave : onApply}
                >
                  {external ? 'Sign in to save' : 'Sign in to apply'}
                </Button>
                <p className="mt-2 text-center text-xs text-[var(--text-muted)]">
                  New to Hire Adda? You can sign up free on the next page.
                </p>
              </Card>
            )}

            {/* Hiring team + Call / WhatsApp HR. Renders nothing when the job
                offers neither; confidential jobs never carry either. */}
            <HiringTeamCard
              jobId={job.id}
              jobTitle={job.title}
              hiringTeam={job.hiringTeam}
              directHrContact={job.directHrContact}
              padding="lg"
            />

            {/* Company snippet */}
            {job.company && !job.isConfidential && (
              <Card padding="lg">
                <h3 className="mb-3 text-xs font-bold tracking-wider text-[var(--text-muted)] uppercase">
                  About the company
                </h3>
                <div className="flex items-start gap-3">
                  {job.company.logo ? (
                    <Image
                      src={job.company.logo}
                      // The page's logo again, beside the name (lib/image-alt.ts)
                      alt=""
                      width={48}
                      height={48}
                      sizes="48px"
                      loading="lazy"
                      unoptimized={!isOptimisableImageHost(job.company.logo)}
                      className="h-12 w-12 rounded-lg object-contain"
                    />
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-[var(--bg-tertiary)]">
                      <Building2 className="h-6 w-6 text-[var(--text-muted)]" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--text)]">{job.company.companyName}</p>
                    {((job.company as { totalReviews?: number }).totalReviews ?? 0) > 0 && (
                      <span className="mt-1 inline-flex">
                        <RatingBadge
                          rating={(job.company as { averageRating?: number }).averageRating ?? 0}
                          count={(job.company as { totalReviews?: number }).totalReviews ?? 0}
                          size="xs"
                          href={
                            companySlug
                              ? `/companies/${encodeURIComponent(companySlug)}/reviews`
                              : undefined
                          }
                        />
                      </span>
                    )}
                    {job.company.industry && (
                      <p className="text-xs text-[var(--text-muted)]">{job.company.industry}</p>
                    )}
                    {job.company.companySize && (
                      <p className="text-xs text-[var(--text-muted)]">
                        {job.company.companySize} employees
                      </p>
                    )}
                  </div>
                </div>
                {external?.unclaimedCompany && (
                  <p className="mt-3 rounded-lg bg-[var(--bg-secondary)] p-2.5 text-xs text-[var(--text-secondary)]">
                    {job.company.companyName} hasn&apos;t joined Hire Adda. Its jobs come from{' '}
                    {attribution?.sourceName ?? 'public sources'}, and you apply on its own site.
                  </p>
                )}
                {companyHref && (
                  <Link
                    href={companyHref}
                    className="text-primary mt-3 inline-flex items-center gap-1 text-sm hover:underline"
                  >
                    View full company profile
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Link>
                )}
              </Card>
            )}
          </aside>

          {/* Job scams, then the disclaimer: after all of the job's cards
              (5 Dec 2026) */}
          <div className="min-w-0 lg:col-start-1 lg:row-start-2">
            <JobSafetyNotice padding="lg" onReport={() => setReportOpen(true)} />
          </div>
        </div>

        {/* Related jobs */}
        {related.length > 0 && (
          <div className="mt-10">
            <h2 className="mb-4 text-xl font-bold text-[var(--text)]">Similar jobs</h2>
            <ul className="space-y-3">
              {related.map((j) => (
                <li key={j.id}>
                  <PublicJobCard job={j} isGuest={!isAuthenticated} shareSurface="SIMILAR_JOBS" />
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* The landing pages the job is on: its role's, its place's, its
            company's (5 Dec 2026), as a landing page lists its neighbours */}
        {(links?.groups.length ?? 0) > 0 && (
          <nav aria-label="Browse more jobs" className="mt-10 space-y-6">
            {links?.groups.map((group) => (
              <div key={group.heading}>
                <h2 className="text-lg font-semibold text-[var(--text)]">{group.heading}</h2>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {group.links.map((item) => (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        className="inline-flex rounded-full border border-[var(--border)] px-3 py-1 text-sm text-[var(--text-secondary)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)] focus-visible:border-[var(--primary)] focus-visible:text-[var(--primary)]"
                      >
                        {item.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        )}
      </section>

      {/* Breadcrumbs — bottom-of-content placement matches Contact /
          Company-detail for visual consistency. JSON-LD BreadcrumbList
          is emitted by the parent page route via `breadcrumbSchema()`
          in its jsonLd graph, so `withSchema={false}` here. */}
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs
            items={[
              { name: 'Jobs', href: '/jobs' },
              ...(links?.trail ?? []).map((crumb) => ({ name: crumb.name, href: crumb.href })),
              { name: job.title },
            ]}
            withSchema={false}
          />
        </div>
      </div>

      <ReportJobModal
        jobId={job.id}
        jobTitle={job.title}
        isOpen={reportOpen}
        onClose={() => setReportOpen(false)}
      />
    </div>
  );
}
