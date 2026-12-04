'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  BadgeCheck,
  Briefcase,
  CheckCircle,
  Clock,
  ExternalLink,
  Eye,
  MapPin,
  Search,
  XCircle,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import Avatar from '@/components/ui/Avatar';
import Badge from '@/components/ui/Badge';
import Tag from '@/components/ui/Tag';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Textarea from '@/components/ui/Textarea';
import Pagination from '@/components/ui/Pagination';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import EmployerTypeTags from '@/components/employer/EmployerTypeTags';
import { adminService } from '@/services/admin.service';
import { usePermissions } from '@/hooks/use-permissions';
import { NAV_COUNTERS_KEY } from '@/hooks/use-nav-counters';
import { useUrlNumber, useUrlPageSize, useUrlSearch } from '@/hooks/use-url-state';
import { PERM } from '@/constants/permissions';
import { JOB_TYPE_LABELS, WORK_MODE_LABELS } from '@/constants/enums';
import { daysLabel } from '@/lib/job-form';
import { formatDate, formatRelativeDate, formatSalaryRange } from '@/lib/utils';
import type { JobReviewQueueItem } from '@/types/job-review';
import type { ApiError } from '@/types/api';
import BenefitChips from '@/components/benefits/BenefitChips';

/** Reasons staff often give; picking one fills the box, which can still be edited. */
const QUICK_REASONS = [
  'The description is too short or unclear. Say what the job involves and who you are looking for.',
  "The salary doesn't look realistic, or doesn't match the description.",
  'It asks candidates to pay a fee or a deposit, which is not allowed.',
  "It sends candidates to an outside site we couldn't verify.",
  'It looks like a copy of another job you have posted.',
];

const QUEUE_KEY = ['admin', 'jobs', 'review-queue'] as const;

/** The clock the waiting times read, once per mount (not during render). */
const clockNow = () => Date.now();

/** How long it has waited: "3 hours", "2 days". */
function waitingFor(since: string, now: number): string {
  const hours = Math.max(0, Math.floor((now - new Date(since).getTime()) / 3_600_000));
  if (hours < 1) return 'under an hour';
  if (hours < 48) return `${hours} hour${hours === 1 ? '' : 's'}`;
  return daysLabel(Math.floor(hours / 24));
}

/**
 * Jobs from companies that aren't verified, waiting for our team before
 * they go live (backend services/job-review.service.ts), longest-waiting
 * first. Approving puts a job live for the days the employer asked; sending
 * it back makes it a draft, tells the employer why, and returns its credit.
 * The Jobs page's "Waiting for review" tab (super-admin and admin).
 */
export default function JobReviewQueue({
  jobHref,
  userHref,
}: {
  /** The staff page of one job */
  jobHref: (jobId: string) => string;
  /** The staff page of an account */
  userHref: (userId: string) => string;
}) {
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const canApprove = can(PERM.JOBS_MODERATION_APPROVE);
  const canReject = can(PERM.JOBS_MODERATION_REJECT);
  // Kept in the address next to the page's own list state
  const [page, setPage] = useUrlNumber('rpage', 1);
  const [pageSize, setPageSize] = useUrlPageSize('rsize', 20);
  const [searchInput, setSearchInput, search] = useUrlSearch('rq', { resetKeys: ['rpage'] });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [approveTarget, setApproveTarget] = useState<JobReviewQueueItem | null>(null);
  const [approveNote, setApproveNote] = useState('');
  const [rejectTarget, setRejectTarget] = useState<JobReviewQueueItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [bulkOpen, setBulkOpen] = useState(false);
  // One clock for the waiting times
  const [now] = useState(clockNow);

  const { data, isLoading } = useQuery({
    queryKey: [...QUEUE_KEY, page, pageSize, search],
    queryFn: () =>
      adminService.getJobReviewQueue({ page, limit: pageSize, q: search || undefined }),
  });
  const queue = data?.data;
  const items = queue?.items ?? [];

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['admin', 'jobs'] });
    queryClient.invalidateQueries({ queryKey: NAV_COUNTERS_KEY });
  };
  const failed = (fallback: string) => (err: unknown) =>
    showToast.error((err as unknown as ApiError).message || fallback);

  const approve = useMutation({
    mutationFn: ({ id, note }: { id: string; note?: string }) =>
      adminService.approveJobReview(id, note ? { note } : {}),
    onSuccess: () => {
      showToast.success('Approved: the job is live and the employer has been told');
      setApproveTarget(null);
      setApproveNote('');
      refresh();
    },
    onError: failed("The job couldn't be approved"),
  });

  const reject = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      adminService.rejectJobReview(id, { reason }),
    onSuccess: () => {
      showToast.success('Sent back: the employer has been told why');
      setRejectTarget(null);
      setRejectReason('');
      refresh();
    },
    onError: failed("The job couldn't be sent back"),
  });

  const bulkApprove = useMutation({
    mutationFn: async (jobIds: string[]) => {
      // One at a time; one refused (a held company's, say) doesn't stop the rest
      const refused: string[] = [];
      for (const id of jobIds) {
        try {
          await adminService.approveJobReview(id);
        } catch (err) {
          refused.push((err as unknown as ApiError).message || 'Refused');
        }
      }
      return { approved: jobIds.length - refused.length, refused };
    },
    onSuccess: ({ approved, refused }) => {
      if (approved > 0) showToast.success(`Approved ${approved} job${approved === 1 ? '' : 's'}`);
      if (refused.length > 0) {
        showToast.error(
          `${refused.length} job${refused.length === 1 ? '' : 's'} not approved: ${refused[0]}`,
        );
      }
      setBulkOpen(false);
      setSelected(new Set());
      refresh();
    },
    onError: failed('The jobs could not be approved'),
  });

  const toggle = (jobId: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(jobId)) next.delete(jobId);
      else next.add(jobId);
      return next;
    });
  const allSelected = items.length > 0 && items.every((i) => selected.has(i.job.id));

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-[var(--text-secondary)]">
            Jobs from companies that aren&apos;t verified wait here before they go live. Approving
            one puts it live for the days the employer asked; sending one back makes it a draft,
            tells the employer why and returns their job credit. A company that gets verified has
            its waiting jobs go live by themselves.
          </p>
          <div className="w-full sm:w-72">
            <Input
              type="search"
              placeholder="Search by job title or company"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              leftIcon={<Search className="h-4 w-4" />}
            />
          </div>
        </div>
        {canApprove && items.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-[var(--border)] pt-3 text-sm">
            <label className="flex items-center gap-2 text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={() =>
                  setSelected(allSelected ? new Set() : new Set(items.map((i) => i.job.id)))
                }
                className="text-primary focus:ring-primary h-4 w-4 rounded border-[var(--border)]"
                aria-label="Select every job on this page"
              />
              Select all on this page
            </label>
            {selected.size > 0 && (
              <Button
                size="sm"
                leftIcon={<CheckCircle className="h-4 w-4" />}
                onClick={() => setBulkOpen(true)}
                tooltip="Put every selected job live"
              >
                Approve {selected.size} selected
              </Button>
            )}
          </div>
        )}
      </Card>

      {isLoading ? (
        Array.from({ length: 3 }).map((_, i) => (
          <Card key={i}>
            <Skeleton variant="card" />
          </Card>
        ))
      ) : items.length === 0 ? (
        <EmptyState
          icon={CheckCircle}
          title={search ? 'No waiting job matches that' : 'Nothing waiting for review'}
          description="Jobs from companies that aren't verified wait here before going live. Verified companies' jobs go live as soon as they're posted."
        />
      ) : (
        items.map((item) => (
          <ReviewCard
            key={item.reviewId}
            item={item}
            now={now}
            selected={selected.has(item.job.id)}
            onToggle={canApprove ? () => toggle(item.job.id) : undefined}
            jobHref={jobHref}
            userHref={userHref}
            onApprove={canApprove ? () => setApproveTarget(item) : undefined}
            onReject={canReject ? () => setRejectTarget(item) : undefined}
          />
        ))
      )}

      {queue && queue.total > 0 && (
        <Pagination
          currentPage={page}
          totalPages={queue.totalPages}
          onPageChange={setPage}
          totalItems={queue.total}
          pageSize={pageSize}
          onPageSizeChange={(s) => {
            setPageSize(s);
            setPage(1);
          }}
        />
      )}

      {/* Approve */}
      <Modal
        isOpen={!!approveTarget}
        onClose={() => {
          setApproveTarget(null);
          setApproveNote('');
        }}
        title="Approve this job?"
        size="sm"
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setApproveTarget(null)}>
              Cancel
            </Button>
            <Button
              isLoading={approve.isPending}
              onClick={() =>
                approveTarget &&
                approve.mutate({ id: approveTarget.job.id, note: approveNote.trim() || undefined })
              }
              leftIcon={<CheckCircle className="h-4 w-4" />}
            >
              Approve and put live
            </Button>
          </div>
        }
      >
        {approveTarget && (
          <div className="space-y-4 text-sm text-[var(--text-secondary)]">
            <p>
              <span className="font-medium text-[var(--text)]">{approveTarget.job.title}</span> goes
              live now
              {approveTarget.liveDays
                ? ` for ${daysLabel(approveTarget.liveDays)}`
                : ' for as long as its paid time allows'}
              , candidates who match it hear about it, and {approveTarget.company.companyName} is
              told.
            </p>
            <Textarea
              label="Note (optional, for staff)"
              rows={2}
              maxLength={1000}
              placeholder="Anything worth keeping with the decision"
              value={approveNote}
              onChange={(e) => setApproveNote(e.target.value)}
            />
          </div>
        )}
      </Modal>

      {/* Send back */}
      <Modal
        isOpen={!!rejectTarget}
        onClose={() => {
          setRejectTarget(null);
          setRejectReason('');
        }}
        title="Send this job back?"
        size="md"
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setRejectTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              isLoading={reject.isPending}
              disabled={rejectReason.trim().length < 5}
              onClick={() =>
                rejectTarget &&
                reject.mutate({ id: rejectTarget.job.id, reason: rejectReason.trim() })
              }
              leftIcon={<XCircle className="h-4 w-4" />}
            >
              Send back to the employer
            </Button>
          </div>
        }
      >
        {rejectTarget && (
          <div className="space-y-4 text-sm text-[var(--text-secondary)]">
            <p>
              <span className="font-medium text-[var(--text)]">{rejectTarget.job.title}</span>{' '}
              becomes a draft again.
              {rejectTarget.creditSpent ? ' Its job credit goes back on their plan.' : ''} The
              employer sees the reason below, fixes the job and can send it again.
            </p>
            <div className="flex flex-wrap gap-2">
              {QUICK_REASONS.map((reason) => (
                <button
                  key={reason}
                  type="button"
                  onClick={() => setRejectReason(reason)}
                  className="rounded-full border border-[var(--border)] px-3 py-1 text-left text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--primary)] hover:text-[var(--text)]"
                >
                  {reason}
                </button>
              ))}
            </div>
            <Textarea
              label="Why it isn't approved"
              required
              rows={3}
              maxLength={1000}
              placeholder="Tell the employer what to change"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              helperText="The employer sees this. At least 5 characters."
            />
          </div>
        )}
      </Modal>

      {/* Approve selected */}
      <Modal
        isOpen={bulkOpen}
        onClose={() => setBulkOpen(false)}
        title={`Approve ${selected.size} job${selected.size === 1 ? '' : 's'}?`}
        size="sm"
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setBulkOpen(false)}>
              Cancel
            </Button>
            <Button
              isLoading={bulkApprove.isPending}
              onClick={() => bulkApprove.mutate([...selected])}
            >
              Approve {selected.size}
            </Button>
          </div>
        }
      >
        <p className="text-sm text-[var(--text-secondary)]">
          Each goes live now for the days its employer asked, and each employer is told.
        </p>
      </Modal>
    </div>
  );
}

function ReviewCard({
  item,
  now,
  selected,
  onToggle,
  jobHref,
  userHref,
  onApprove,
  onReject,
}: {
  item: JobReviewQueueItem;
  now: number;
  selected: boolean;
  onToggle?: () => void;
  jobHref: (jobId: string) => string;
  userHref: (userId: string) => string;
  onApprove?: () => void;
  onReject?: () => void;
}) {
  const { job, company } = item;
  const lastDecision = item.earlier[0];
  const salary =
    job.salaryMin || job.salaryMax
      ? formatSalaryRange(job.salaryMin, job.salaryMax, job.currency)
      : null;

  return (
    <Card className="transition-shadow hover:shadow-sm">
      <div className="flex flex-wrap gap-3 sm:flex-nowrap">
        {onToggle && (
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggle}
            className="text-primary focus:ring-primary mt-1 h-4 w-4 shrink-0 rounded border-[var(--border)]"
            aria-label={`Select ${job.title}`}
          />
        )}
        <Avatar src={company.logo} firstName={company.companyName} size="md" />

        <div className="min-w-0 flex-1 space-y-2">
          {/* The job */}
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={jobHref(job.id)}
              className="hover:text-primary font-medium text-[var(--text)] transition-colors"
            >
              {job.title}
            </Link>
            {lastDecision?.decision === 'REJECTED' && (
              <Badge variant="warning" size="sm">
                Sent again after not being approved
              </Badge>
            )}
            {job.wasLive && (
              <Badge variant="neutral" size="sm">
                Was live before
              </Badge>
            )}
            {job.isConfidential && (
              <Badge variant="warning" size="sm">
                Confidential
              </Badge>
            )}
          </div>

          {/* The company */}
          <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--text-secondary)]">
            {company.userId ? (
              <Link href={userHref(company.userId)} className="hover:text-primary font-medium">
                {company.companyName}
              </Link>
            ) : (
              <span className="font-medium">{company.companyName}</span>
            )}
            {company.isVerified ? (
              <Badge variant="success" size="sm">
                <BadgeCheck className="mr-0.5 h-3 w-3" /> Verified now
              </Badge>
            ) : (
              <Badge variant="neutral" size="sm">
                Not verified
              </Badge>
            )}
            <EmployerTypeTags accountType={company.accountType} hiringType={company.hiringType} />
            {company.integrityStatus !== 'CLEAR' && (
              <Tooltip content="Approving waits until Company Integrity clears the company">
                <span>
                  <Badge variant="error" size="sm">
                    {company.integrityStatus === 'RESTRICTED'
                      ? 'Restricted'
                      : 'Held for an identity check'}
                  </Badge>
                </span>
              </Tooltip>
            )}
            {job.clientCompanyName && (
              <span className="text-xs text-[var(--text-muted)]">
                For client: {job.clientCompanyName}
              </span>
            )}
            {company.website && (
              <a
                href={company.website}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="text-primary inline-flex items-center gap-1 text-xs hover:underline"
              >
                Website <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>

          {/* What it is */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
            <span className="flex items-center gap-1">
              <MapPin className="h-3 w-3" /> {job.location}
              {job.additionalLocations.length > 0 && ` +${job.additionalLocations.length} more`}
            </span>
            <span className="flex items-center gap-1">
              <Briefcase className="h-3 w-3" /> {JOB_TYPE_LABELS[job.type] || job.type}
              {job.workMode ? ` · ${WORK_MODE_LABELS[job.workMode] || job.workMode}` : ''}
            </span>
            <span>
              {job.experienceMin}
              {job.experienceMax != null ? `–${job.experienceMax}` : '+'} yrs experience
            </span>
            {salary && (
              <span>
                {salary}
                {job.salaryDisclosed ? '' : ' (hidden from candidates)'}
              </span>
            )}
            {job.numberOfOpenings != null && (
              <span>
                {job.numberOfOpenings} opening{job.numberOfOpenings === 1 ? '' : 's'}
              </span>
            )}
            {job.department && <span>{job.department}</span>}
            {job.role?.trim() && <span>Role: {job.role}</span>}
          </div>
          {job.skillsRequired.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {job.skillsRequired.slice(0, 8).map((skill) => (
                <Tag key={skill} label={skill} size="sm" />
              ))}
              {job.skillsRequired.length > 8 && (
                <span className="text-xs text-[var(--text-muted)]">
                  +{job.skillsRequired.length - 8}
                </span>
              )}
            </div>
          )}
          {job.summary?.trim() && (
            <p className="text-sm font-medium whitespace-pre-line text-[var(--text)]">
              {job.summary}
            </p>
          )}
          {job.descriptionPreview && (
            <p className="line-clamp-3 text-sm text-[var(--text-secondary)]">
              {job.descriptionPreview}
            </p>
          )}
          {/* What it offers, as the reviewer screens it (28 Nov 2026) */}
          {(job.benefitItems?.length ?? 0) > 0 && (
            <BenefitChips items={job.benefitItems ?? []} max={6} />
          )}
          {job.applyMethod === 'EXTERNAL_URL' && job.externalApplyUrl && (
            <p className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--warning-dark)]">
              <AlertTriangle className="h-3.5 w-3.5" /> Applications go to an outside site:
              <a
                href={job.externalApplyUrl}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="break-all underline"
              >
                {job.externalApplyUrl}
              </a>
            </p>
          )}

          {/* The review */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-secondary)]">
            <span className="flex items-center gap-1">
              <Clock className="h-3 w-3" /> Waiting {waitingFor(item.submittedAt, now)} (sent{' '}
              {formatRelativeDate(item.submittedAt)}
              {item.submittedBy
                ? ` by ${item.submittedBy.name}`
                : ': it was scheduled and came due'}
              )
            </span>
            <span>
              Live for{' '}
              {item.liveDays ? daysLabel(item.liveDays) : 'as long as its paid time allows'} once
              approved
              {item.deadlineDays
                ? `; applications close after ${daysLabel(item.deadlineDays)}`
                : ''}
            </span>
            {item.creditSpent && <span>Its job credit is returned if it isn&apos;t approved</span>}
            {company.ownerEmail && <span>Owner: {company.ownerEmail}</span>}
          </div>
          {item.earlier.length > 0 && (
            <ul className="space-y-1 text-xs text-[var(--text-muted)]">
              {item.earlier.map((e) => (
                <li key={e.id}>
                  {e.decision === 'REJECTED'
                    ? 'Not approved'
                    : e.decision === 'WITHDRAWN'
                      ? 'Taken back by the employer'
                      : 'Approved'}
                  {e.decidedAt ? ` on ${formatDate(e.decidedAt)}` : ''}
                  {e.decidedBy ? ` by ${e.decidedBy}` : ''}
                  {e.note && e.decision === 'REJECTED' ? `: ${e.note}` : ''}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex shrink-0 flex-col items-stretch gap-2 max-sm:basis-full">
          <Link href={jobHref(job.id)}>
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              leftIcon={<Eye className="h-3.5 w-3.5" />}
              tooltip="Open the whole job"
            >
              View
            </Button>
          </Link>
          {onApprove && (
            <Button
              size="sm"
              leftIcon={<CheckCircle className="h-3.5 w-3.5" />}
              onClick={onApprove}
              disabled={company.integrityStatus !== 'CLEAR'}
              tooltip={
                company.integrityStatus !== 'CLEAR'
                  ? 'Company Integrity has to clear the company first'
                  : 'Put it live for the days the employer asked'
              }
            >
              Approve
            </Button>
          )}
          {onReject && (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<XCircle className="h-3.5 w-3.5" />}
              onClick={onReject}
              className="text-error border-error/30 hover:bg-[var(--error-light)]"
              tooltip="Send it back to the employer with the reason"
            >
              Send back
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
