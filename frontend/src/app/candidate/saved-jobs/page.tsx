'use client';

import Link from 'next/link';
import {
  Bookmark,
  Building2,
  MapPin,
  Briefcase,
  Clock,
  BookmarkX,
  CheckCircle,
  ExternalLink,
  Globe,
  Search,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Tag from '@/components/ui/Tag';
import Pagination from '@/components/ui/Pagination';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import { useSavedJobs, useToggleSaveJob, useAppliedJobIds } from '@/hooks/use-jobs';
import { useUrlNumber, useUrlPageSize } from '@/hooks/use-url-state';
import { ROUTES } from '@/constants/routes';
import { JOB_TYPE_LABELS, WORK_MODE_LABELS } from '@/constants/enums';
import { formatSalaryRange, formatRelativeDate, jobPostedAt } from '@/lib/utils';
import { formatSalaryAsLPA } from '@/utils/format';
import { experienceText, isExternalJob, jobTypeKnown, sourceLogoOf } from '@/lib/external-jobs';
import SourceLogo from '@/components/jobs/SourceLogo';
import { PAGINATION } from '@/constants/config';
import ExternalApplyLink from '@/components/jobs/ExternalApplyLink';
import JobShareButton from '@/components/jobs/JobShareButton';

export default function SavedJobsPage() {
  // The page lives in the address (?page=, ?size=), so coming back from a job keeps it
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', PAGINATION.JOBS_PER_PAGE);
  const { data, isLoading } = useSavedJobs(page, pageSize);
  const toggleSave = useToggleSaveJob();

  // Track applied jobs
  const { applied: appliedJobIds, appliedElsewhere } = useAppliedJobIds();

  const jobs = data?.data?.items || [];
  const pagination = data?.data;

  const handleUnsave = async (jobId: string) => {
    try {
      await toggleSave.mutateAsync(jobId);
      showToast.success('Job removed from saved');
    } catch {
      showToast.error('Failed to remove job');
    }
  };

  return (
    <DashboardLayout requiredRole={['CANDIDATE']}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">Saved Jobs</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Jobs you&apos;ve bookmarked for later
          </p>
        </div>

        <div className="space-y-3">
          {isLoading ? (
            Array.from({ length: 5 }).map((_, i) => (
              <Card key={i}>
                <Skeleton variant="card" />
              </Card>
            ))
          ) : jobs.length > 0 ? (
            jobs.map((job) => {
              const external = isExternalJob(job);
              // Closed or expired since it was saved; a paused external job
              // is out of search for now (its source went quiet).
              const closed = job.status === 'CLOSED' || job.status === 'EXPIRED';
              const paused = job.status === 'PAUSED';
              return (
                <Card
                  key={job.id}
                  className={`transition-shadow hover:shadow-sm ${closed ? 'opacity-75' : ''}`}
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex min-w-0 flex-1 gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-tertiary)]">
                        {job.isConfidential ? (
                          <Briefcase className="h-5 w-5 text-[var(--text-muted)]" />
                        ) : job.company?.logo ? (
                          <img
                            src={job.company.logo}
                            alt={job.company?.companyName || 'Company logo'}
                            className="h-9 w-9 rounded-md object-contain"
                          />
                        ) : (
                          <Building2 className="h-5 w-5 text-[var(--text-muted)]" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <Tooltip content={`View details for ${job.title}`}>
                          <Link
                            href={ROUTES.CANDIDATE.JOB_DETAIL(job.id)}
                            className="hover:text-primary font-medium text-[var(--text)] transition-colors"
                          >
                            {job.title}
                          </Link>
                        </Tooltip>
                        <p className="flex flex-wrap items-center gap-1.5 text-sm text-[var(--text-muted)]">
                          {job.isConfidential ? 'Confidential Company' : job.company?.companyName}
                          {external && job.external?.attribution && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                              <Globe className="h-3 w-3" /> {job.external.attribution.cardLabel}
                            </span>
                          )}
                          {external && <SourceLogo logo={sourceLogoOf(job)} />}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
                          <span className="flex items-center gap-1">
                            <MapPin className="h-3 w-3" /> {job.location}
                          </span>
                          <span className="flex items-center gap-1">
                            <Briefcase className="h-3 w-3" /> {experienceText(job)}
                          </span>
                          <span>
                            {(job.currency || 'INR').toUpperCase() === 'INR' &&
                            job.salaryType === 'ANNUAL'
                              ? formatSalaryAsLPA(job.salaryMin, job.salaryMax)
                              : formatSalaryRange(job.salaryMin, job.salaryMax, job.currency)}
                            {job.salaryNegotiable && (
                              <span className="ml-1 text-[var(--success)]">(Negotiable)</span>
                            )}
                          </span>
                          <span className="flex items-center gap-1">
                            <Clock className="h-3 w-3" /> {formatRelativeDate(jobPostedAt(job))}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {closed && (
                            <Badge variant="neutral" size="sm">
                              {job.status === 'EXPIRED'
                                ? 'Expired'
                                : external && job.external?.attribution?.sourceName
                                  ? `Closed at ${job.external.attribution.sourceName}`
                                  : 'Closed'}
                            </Badge>
                          )}
                          {paused && (
                            <Badge variant="warning" size="sm">
                              Temporarily unavailable
                            </Badge>
                          )}
                          {job.type && jobTypeKnown(job) && (
                            <Badge variant="info" size="sm">
                              {JOB_TYPE_LABELS[job.type]}
                            </Badge>
                          )}
                          {job.workMode && (
                            <Badge variant="neutral" size="sm">
                              {WORK_MODE_LABELS[job.workMode]}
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
                        </div>
                        {(job.skillsRequired?.length ?? 0) > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {job.skillsRequired.slice(0, 4).map((s) => (
                              <Tag key={s} label={s} size="sm" variant="primary" />
                            ))}
                            {job.skillsRequired.length > 4 && (
                              <Tag label={`+${job.skillsRequired.length - 4}`} size="sm" />
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {appliedElsewhere.has(job.id) && (
                        <Tooltip content="You told us you applied on the employer's site">
                          <Link
                            href={`${ROUTES.CANDIDATE.APPLICATIONS}?tab=elsewhere`}
                            className="flex items-center gap-1 rounded-lg bg-[var(--success)]/10 px-2.5 py-1.5 text-xs font-medium text-[var(--success)] transition-colors hover:bg-[var(--success)]/20"
                          >
                            <CheckCircle className="h-3 w-3" /> Applied on site
                          </Link>
                        </Tooltip>
                      )}
                      {closed && (
                        <Tooltip content="Open jobs like this one">
                          <Link
                            href={`${ROUTES.CANDIDATE.JOBS}?q=${encodeURIComponent(job.title)}`}
                            className="text-primary flex items-center gap-1 text-xs font-medium hover:underline"
                          >
                            <Search className="h-3 w-3" /> Similar jobs
                          </Link>
                        </Tooltip>
                      )}
                      {external && !closed && !appliedElsewhere.has(job.id) && (
                        <Tooltip content="Apply on the employer's site">
                          <ExternalApplyLink
                            jobId={job.id}
                            surface="saved"
                            source={job.external?.attribution?.sourceName}
                            className="bg-primary/10 text-primary hover:bg-primary/20 flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors"
                          >
                            <ExternalLink className="h-3 w-3" /> Apply
                          </ExternalApplyLink>
                        </Tooltip>
                      )}
                      {appliedJobIds.has(job.id) && (
                        <Tooltip content="View your application">
                          <Link
                            href={ROUTES.CANDIDATE.APPLICATIONS}
                            className="flex items-center gap-1 rounded-lg bg-[var(--success)]/10 px-2.5 py-1.5 text-xs font-medium text-[var(--success)] transition-colors hover:bg-[var(--success)]/20"
                          >
                            <CheckCircle className="h-3 w-3" /> Applied
                          </Link>
                        </Tooltip>
                      )}
                      <Link href={ROUTES.CANDIDATE.JOB_DETAIL(job.id)}>
                        <Button size="sm" tooltip="View job details">
                          View
                        </Button>
                      </Link>
                      {/* A job that has closed has no page to share */}
                      <JobShareButton job={job} surface="SAVED_JOBS" iconClassName="h-4 w-4" />
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleUnsave(job.id)}
                        disabled={toggleSave.isPending}
                        className="text-[var(--error)]"
                        tooltip="Remove from saved jobs"
                      >
                        <BookmarkX className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })
          ) : (
            <EmptyState
              icon={Bookmark}
              title="No saved jobs"
              description="Save jobs you're interested in to review them later."
              action={
                <Link href={ROUTES.CANDIDATE.JOBS}>
                  <Button size="sm" tooltip="Browse available jobs">
                    Browse Jobs
                  </Button>
                </Link>
              }
            />
          )}
        </div>

        {pagination && pagination.total > 0 && (
          <Pagination
            currentPage={page}
            totalPages={pagination.totalPages}
            onPageChange={setPage}
            totalItems={pagination.total}
            pageSize={pageSize}
            onPageSizeChange={(s) => {
              setPageSize(s);
              setPage(1);
            }}
          />
        )}
      </div>
    </DashboardLayout>
  );
}
