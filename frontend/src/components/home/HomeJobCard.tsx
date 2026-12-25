'use client';

/**
 * HomeJobCard — a polished, enterprise-grade job card used ONLY by the homepage
 * "Latest Jobs" section. It reuses the EXACT same behaviour as the shared
 * PublicJobCard (apply/save via usePublicJobActions, salary computation,
 * new/hot/quick-apply flags, detail href) — only the LAYOUT is redesigned into
 * a clean vertical card that stays readable in the narrow 3-column homepage
 * grid (the shared card's horizontal split wrapped badly there). The shared
 * PublicJobCard is left untouched for every other surface.
 */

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
  Send,
  Globe,
  ExternalLink,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import { JOB_TYPE_LABELS, WORK_MODE_LABELS } from '@/constants/enums';
import { formatSalaryAsLPA } from '@/utils/format';
import { cn, formatRelativeDate, formatSalaryRange, truncate, jobPostedAt } from '@/lib/utils';
import { useClock } from '@/hooks/use-clock';
import { htmlToText } from '@/lib/html-text';
import { usePublicJobActions } from '@/hooks/use-public-job-actions';
import { analytics } from '@/lib/analytics/track';
import { experienceText, isExternalJob, jobTypeKnown, sourceLogoOf } from '@/lib/external-jobs';
import SourceLogo from '@/components/jobs/SourceLogo';
import type { PublicJobCardData } from '@/components/job-search/PublicJobCard';
import { jobCompanyHref } from '@/components/jobs/CompanyFilterTrigger';
import ExternalApplyLink from '@/components/jobs/ExternalApplyLink';
import JobShareButton from '@/components/jobs/JobShareButton';
import BenefitChips from '@/components/benefits/BenefitChips';
import { jobCardBenefitItems } from '@/lib/benefits-catalog';

interface Props {
  job: PublicJobCardData;
  isGuest?: boolean;
}

// Copied verbatim from PublicJobCard so behaviour is identical.
/** Posted within so many hours of `now` (none while the page hydrates: lib use-clock) */
function isPostedWithin(postedAt: string, hours: number, now: number | null): boolean {
  const d = new Date(postedAt);
  if (now === null || Number.isNaN(d.getTime())) return false;
  return now - d.getTime() <= hours * 60 * 60 * 1000;
}
function jobDetailHref(job: PublicJobCardData): string {
  return job.slug ? `/jobs/${job.slug}` : `/jobs/${job.id}`;
}

export default function HomeJobCard({ job, isGuest }: Props) {
  const { isAuthenticated, apply, toggleSave, isSaved, isSaving } = usePublicJobActions();
  const guest = isGuest ?? !isAuthenticated;

  const showLPA = (job.currency || 'INR').toUpperCase() === 'INR' && job.salaryType === 'ANNUAL';
  // The company's page, when it has a public one (5 Dec 2026)
  const companyHref = jobCompanyHref(job);
  // The badges by the clock: after the page hydrates (its server render has none)
  const now = useClock();
  const isNew = isPostedWithin(jobPostedAt(job), 24, now);
  const isHot =
    (job.urgencyLevel === 'URGENT' || job.urgencyLevel === 'IMMEDIATE') &&
    isPostedWithin(jobPostedAt(job), 72, now);
  // A job from another source is applied to on the employer's site.
  const external = isExternalJob(job);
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

  const salaryNumMin =
    typeof job.salaryMin === 'string' ? Number(job.salaryMin) : (job.salaryMin ?? null);
  const salaryNumMax =
    typeof job.salaryMax === 'string' ? Number(job.salaryMax) : (job.salaryMax ?? null);
  const salaryLabel = job.salaryNotDisclosed
    ? 'Not disclosed'
    : showLPA
      ? formatSalaryAsLPA(salaryNumMin, salaryNumMax)
      : formatSalaryRange(salaryNumMin, salaryNumMax, job.currency ?? 'INR');

  const skills = job.skillsRequired ?? [];
  const href = jobDetailHref(job);

  return (
    <div className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-white p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-[var(--primary)]/40 hover:shadow-xl">
      {/* Top accent bar — wipes in on hover */}
      <span
        aria-hidden="true"
        className="bg-primary absolute inset-x-0 top-0 h-1 origin-left scale-x-0 transition-transform duration-300 group-hover:scale-x-100"
      />

      {/* Header: logo · title · company · save. Below 360px the carousel card
          left the title ~80px between the logo and the save button ("Cyberse…"),
          so there the title and company take their own full-width line under
          the logo and the save button, and the title gets two lines. */}
      <div className="flex items-start gap-3 max-[360px]:flex-wrap">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)]">
          {job.isConfidential ? (
            <Briefcase className="h-6 w-6 text-[var(--text-muted)]" />
          ) : job.company?.logo ? (
            <Image
              src={job.company.logo}
              // Beside the company's name: the name says it (lib/image-alt.ts)
              alt=""
              width={44}
              height={44}
              sizes="44px"
              loading="lazy"
              unoptimized={!isOptimisableImageHost(job.company.logo)}
              className="h-11 w-11 rounded-lg object-contain"
            />
          ) : (
            <Building2 className="h-6 w-6 text-[var(--text-muted)]" />
          )}
        </div>

        <div className="min-w-0 flex-1 max-[360px]:order-last max-[360px]:basis-full">
          <div className="flex flex-wrap items-center gap-1.5">
            <Link
              href={href}
              className="hover:text-primary line-clamp-1 font-semibold text-[var(--text)] transition-colors max-[360px]:line-clamp-2"
            >
              {job.title}
            </Link>
            {isNew && (
              <span className="inline-flex flex-none items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                <Zap className="h-2.5 w-2.5" />
                New
              </span>
            )}
            {isHot && (
              <span className="bg-secondary-50 text-secondary-dark inline-flex flex-none items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold">
                <Flame className="h-2.5 w-2.5" />
                Hot
              </span>
            )}
          </div>
          <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm text-[var(--text-secondary)]">
            {companyHref ? (
              <Link
                href={companyHref}
                className="hover:text-primary truncate underline-offset-2 transition-colors hover:underline"
              >
                {job.company?.companyName ?? ''}
              </Link>
            ) : (
              <span className="truncate">
                {job.isConfidential ? 'Confidential Company' : (job.company?.companyName ?? '')}
              </span>
            )}
            {external ? (
              <>
                <span className="inline-flex flex-none items-center gap-0.5 rounded-full bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                  <Globe className="h-3 w-3" />
                  {job.sourceLabel || 'External job'}
                </span>
                <SourceLogo logo={sourceLogoOf(job)} />
              </>
            ) : (
              !job.isConfidential &&
              job.company?.isVerified && (
                <span className="inline-flex flex-none items-center gap-0.5 rounded-full bg-[var(--success-light)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--success-dark)]">
                  <ShieldCheck className="h-3 w-3" />
                  GST
                </span>
              )
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => toggleSave(job.id)}
          disabled={isSaving(job.id)}
          aria-label={
            guest ? 'Sign in to save' : saved ? 'Remove from your saved jobs' : 'Save job'
          }
          aria-pressed={guest ? undefined : saved}
          className={cn(
            'hover:text-primary -mt-1 -mr-1 flex-none cursor-pointer rounded-lg p-2 transition-colors hover:bg-[var(--bg-secondary)] max-[360px]:ml-auto',
            saved ? 'text-primary' : 'text-[var(--text-muted)]',
          )}
        >
          <Bookmark className={cn('h-5 w-5', saved && 'fill-current')} />
        </button>
      </div>

      {/* Salary */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="bg-primary/10 text-primary inline-flex items-center rounded-lg px-2.5 py-1 text-sm font-bold">
          {salaryLabel}
        </span>
        {job.salaryNegotiable && !job.salaryNotDisclosed && (
          <span className="text-success text-[11px] font-medium">Negotiable</span>
        )}
      </div>

      {/* Meta row */}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-muted)]">
        <span className="flex items-center gap-1">
          <MapPin className="h-3.5 w-3.5" /> {job.location}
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
          <time dateTime={jobPostedAt(job)} suppressHydrationWarning>
            {formatRelativeDate(jobPostedAt(job))}
          </time>
        </span>
      </div>

      {/* The job summary (28 Nov 2026), else the description's start */}
      {(job.summary?.trim() || job.description) && (
        <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-[var(--text-muted)]">
          {truncate(job.summary?.trim() || htmlToText(job.description ?? ''), 160)}
        </p>
      )}

      {/* Tags — type · work mode · top 3 skills */}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {job.type && jobTypeKnown(job) && (
          <span className="rounded-md bg-[var(--bg-secondary)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
            {JOB_TYPE_LABELS[job.type] || job.type}
          </span>
        )}
        {job.workMode && (
          <span className="rounded-md bg-[var(--bg-secondary)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
            {WORK_MODE_LABELS[job.workMode] || job.workMode}
          </span>
        )}
        {skills.slice(0, 3).map((skill) => (
          <span
            key={skill}
            className="bg-primary/10 text-primary rounded-md px-2 py-0.5 text-[11px] font-medium"
          >
            {skill}
          </span>
        ))}
        {skills.length > 3 && (
          <span className="rounded-md bg-[var(--bg-secondary)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
            +{skills.length - 3}
          </span>
        )}
      </div>

      {/* What it offers: up to 3 (D5) */}
      <BenefitChips items={jobCardBenefitItems(job)} max={3} className="mt-2" />

      {/* Footer — apply / view (pinned to the bottom for equal-height cards),
          and share beside it (the header stays the title's) */}
      <div className="mt-auto flex items-center gap-2 border-t border-[var(--border)] pt-4">
        <div className="min-w-0 flex-1">
          {external ? (
            // Through /go/job: it logs the click and checks the job is still open.
            <ExternalApplyLink
              jobId={job.id}
              surface="card"
              source={job.sourceLabel}
              className="hover:bg-primary flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-medium text-[var(--text)] transition-colors hover:border-transparent hover:text-white"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Apply on employer&apos;s site
            </ExternalApplyLink>
          ) : canQuickApply ? (
            <Button
              size="sm"
              fullWidth
              onClick={handleApply}
              leftIcon={<Send className="h-3.5 w-3.5" />}
            >
              {guest ? 'Sign in to apply' : 'Quick Apply'}
            </Button>
          ) : (
            <Link
              href={href}
              className="hover:bg-primary flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-medium text-[var(--text)] transition-colors hover:border-transparent hover:text-white"
            >
              {job.applyMethod === 'EXTERNAL_URL' ? 'View & apply' : 'View job'}
              {/* Says which job to search engines and screen readers (5 Dec 2026) */}
              <span className="sr-only">: {job.title}</span>
            </Link>
          )}
        </div>
        <JobShareButton
          job={job}
          surface="HOME"
          className="flex-none border border-[var(--border)]"
        />
      </div>
    </div>
  );
}
