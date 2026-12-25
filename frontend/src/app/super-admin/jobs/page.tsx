'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Briefcase,
  Search,
  Building2,
  Eye,
  Share2,
  Calendar,
  CheckCircle,
  Flag,
  AlertCircle,
  Users,
  Trash2,
  DollarSign,
  Zap,
  Star,
  Pencil,
  Globe,
  ExternalLink,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import DatePicker from '@/components/ui/DatePicker';
import Select from '@/components/ui/Select';
import Pagination from '@/components/ui/Pagination';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Modal from '@/components/ui/Modal';
import Textarea from '@/components/ui/Textarea';
import JobModerationActions from '@/components/admin/JobModerationActions';
import { MODERATION_REASON_MAX, MODERATION_REASON_MIN } from '@/lib/job-moderation';
import Tooltip from '@/components/ui/Tooltip';
import Tabs from '@/components/ui/Tabs';
import { showToast } from '@/components/ui/Toast';
import JobReviewQueue from '@/components/admin/JobReviewQueue';
import { useNavCounters } from '@/hooks/use-nav-counters';
import { adminService } from '@/services/admin.service';
import { xjService } from '@/services/super-admin-external-jobs.service';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { PAGINATION, QUERY_KEYS } from '@/constants/config';
import { JOB_STATUS_LABELS } from '@/constants/enums';
import {
  useUrlDate,
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
} from '@/hooks/use-url-state';
import { formatDate, jobPostedAt } from '@/lib/utils';
import { jobVisits, STAFF_JOB_VISITS_HELP } from '@/lib/job-visits';
import type { ApiError } from '@/types/api';

type BadgeVariant = 'success' | 'warning' | 'error' | 'info' | 'neutral';

const statusOptions = [
  { value: '', label: 'All Statuses' },
  { value: 'OPEN', label: 'Open' },
  { value: 'CLOSED', label: 'Closed' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'EXPIRED', label: 'Expired' },
  // Jobs from companies that aren't verified, before they go live
  { value: 'PENDING_REVIEW', label: 'In review' },
];

/** The page's tabs: every job, and the ones waiting for review (job-review.service.ts) */
const PAGE_TABS = ['all', 'review'] as const;

const originOptions = [
  { value: '', label: 'All sources' },
  { value: 'NATIVE', label: 'Posted on Hire Adda' },
  { value: 'EXTERNAL', label: 'External jobs' },
];

const urgencyOptions = [
  { value: '', label: 'All Urgency' },
  { value: 'NORMAL', label: 'Normal' },
  { value: 'URGENT', label: 'Urgent' },
  { value: 'IMMEDIATE', label: 'Immediate' },
];

const featuredOptions = [
  { value: '', label: 'All Jobs' },
  { value: 'true', label: 'Featured Only' },
  { value: 'false', label: 'Non-Featured' },
];

const confidentialOptions = [
  { value: '', label: 'All Jobs' },
  { value: 'true', label: 'Confidential Only' },
  { value: 'false', label: 'Public Only' },
];
/** The values a filter menu offers: the address may only pick one of these. */
const valuesOf = (options: Array<{ value: string }>) => options.map((o) => o.value);

const getStatusBadgeVariant = (status: string): BadgeVariant => {
  switch (status) {
    case 'OPEN':
      return 'success';
    case 'CLOSED':
      return 'neutral';
    case 'DRAFT':
      return 'warning';
    case 'EXPIRED':
      return 'error';
    case 'PENDING_REVIEW':
      return 'info';
    default:
      return 'neutral';
  }
};

/* eslint-disable @typescript-eslint/no-explicit-any */

export default function SuperAdminJobsPage() {
  const queryClient = useQueryClient();
  // "All jobs" (the list below, as it always was) or "Waiting for review":
  // jobs from companies that aren't verified, before they go live
  const [tab, setTab] = useUrlParam<(typeof PAGE_TABS)[number]>('tab', 'all', PAGE_TABS);
  const { data: navCounts } = useNavCounters();
  const waitingForReview = navCounts?.counts.jobsToReview;
  // The list's search, filters and page live in the address, so a reload or
  // coming back from a job finds it as it was left
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', PAGINATION.DEFAULT_LIMIT);
  const [keyword, setKeyword] = useUrlSearch('q');
  const [statusFilter, setStatusFilter] = useUrlParam('status', '', valuesOf(statusOptions));
  const [dateFrom, setDateFrom] = useUrlDate('from');
  const [dateTo, setDateTo] = useUrlDate('to');

  // Advanced filters
  const [urgencyFilter, setUrgencyFilter] = useUrlParam('urgency', '', valuesOf(urgencyOptions));
  const [featuredFilter, setFeaturedFilter] = useUrlParam(
    'featured',
    '',
    valuesOf(featuredOptions),
  );
  const [confidentialFilter, setConfidentialFilter] = useUrlParam(
    'confidential',
    '',
    valuesOf(confidentialOptions),
  );
  // Where jobs come from: posted here, or an external jobs source.
  const [originFilter, setOriginFilter] = useUrlParam('origin', '', valuesOf(originOptions));
  const [sourceFilter, setSourceFilter] = useUrlParam('source', '');
  const { can } = usePermissions();
  const canSeeSources = can(PERM.EXTERNAL_JOBS_SOURCES_VIEW);
  const { data: sources } = useQuery({
    queryKey: ['xj', 'sources', 'job-filter'],
    queryFn: () => xjService.sources(),
    enabled: canSeeSources && originFilter === 'EXTERNAL',
    staleTime: 5 * 60 * 1000,
  });

  // Bulk operations
  const [selectedJobs, setSelectedJobs] = useState<Set<string>>(new Set());
  // Each selected job's status when it was ticked (selection carries across
  // pages): Bulk Approve acts only on jobs waiting for review
  const selectedStatus = useRef(new Map<string, string>());
  const [showBulkActions, setShowBulkActions] = useState(false);

  // Modals
  const [flagTarget, setFlagTarget] = useState<any>(null);
  const [flagReason, setFlagReason] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [showBulkApproveModal, setShowBulkApproveModal] = useState(false);
  // Bulk reject, take down, reopen and flag (one reason for all where asked)
  const [bulkJobAction, setBulkJobAction] = useState<
    null | 'reject' | 'takeDown' | 'reopen' | 'flag'
  >(null);
  const [bulkJobReason, setBulkJobReason] = useState('');

  const filters: Record<string, string | number | undefined> = {
    keyword: keyword || undefined,
    status: statusFilter || undefined,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    urgencyLevel: urgencyFilter || undefined,
    isFeatured: featuredFilter || undefined,
    isConfidential: confidentialFilter || undefined,
    origin: originFilter || undefined,
    sourceId: (originFilter === 'EXTERNAL' && sourceFilter) || undefined,
    page,
    limit: pageSize,
  };

  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.ADMIN.JOBS(filters),
    queryFn: () => adminService.getJobs(filters),
  });

  const jobs = data?.data?.items || [];
  const pagination = data?.data;

  const refreshJobs = () => queryClient.invalidateQueries({ queryKey: ['admin', 'jobs'] as const });

  const flagMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      adminService.flagJob(id, { reason }),
    onSuccess: () => {
      showToast.success('Job flagged successfully');
      queryClient.invalidateQueries({ queryKey: ['admin', 'jobs'] as const });
      setFlagTarget(null);
      setFlagReason('');
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to flag job');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => adminService.deleteAdminJob(id),
    onSuccess: () => {
      showToast.success('Job deleted successfully');
      queryClient.invalidateQueries({ queryKey: ['admin', 'jobs'] as const });
      setDeleteTarget(null);
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to delete job');
    },
  });

  const bulkApproveMutation = useMutation({
    mutationFn: async (jobIds: string[]) => {
      // Approve jobs sequentially to ensure proper tracking. One refused (a
      // held or restricted company's, say) doesn't stop the rest.
      const refused: string[] = [];
      for (const jobId of jobIds) {
        try {
          await adminService.moderateJob(jobId, { status: 'OPEN' });
        } catch (err) {
          refused.push((err as unknown as ApiError).message || 'Refused');
        }
      }
      return { approved: jobIds.length - refused.length, refused };
    },
    onSuccess: ({ approved, refused }) => {
      if (approved > 0) {
        showToast.success(`Approved ${approved} job${approved !== 1 ? 's' : ''}`);
      }
      if (refused.length > 0) {
        showToast.error(
          `${refused.length} job${refused.length !== 1 ? 's' : ''} not approved: ${refused[0]}`,
        );
      }
      queryClient.invalidateQueries({ queryKey: ['admin', 'jobs'] as const });
      setShowBulkApproveModal(false);
      setSelectedJobs(new Set());
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to bulk approve jobs');
    },
  });

  // One job at a time, as the row's button would; one refused doesn't stop the rest
  const bulkJobMutation = useMutation({
    mutationFn: async ({
      action,
      ids,
      reason,
    }: {
      action: 'reject' | 'takeDown' | 'reopen' | 'flag';
      ids: string[];
      reason: string;
    }) => {
      const refused: string[] = [];
      for (const id of ids) {
        try {
          if (action === 'flag') await adminService.flagJob(id, { reason });
          else if (action === 'reopen') await adminService.moderateJob(id, { status: 'OPEN' });
          // Rejecting a review and taking a live job down both close it with the reason
          else await adminService.moderateJob(id, { status: 'CLOSED', reason });
        } catch (err) {
          refused.push((err as unknown as ApiError).message || 'Refused');
        }
      }
      return { action, done: ids.length - refused.length, refused };
    },
    onSuccess: ({ action, done, refused }) => {
      const verb = {
        reject: 'sent back to their employers',
        takeDown: 'taken down',
        reopen: 'reopened',
        flag: 'flagged',
      }[action];
      if (done > 0) showToast.success(`${done} job${done !== 1 ? 's' : ''} ${verb}`);
      if (refused.length > 0) {
        showToast.error(
          `${refused.length} job${refused.length !== 1 ? 's' : ''} not done: ${refused[0]}`,
        );
      }
      refreshJobs();
      setBulkJobAction(null);
      setBulkJobReason('');
      setSelectedJobs(new Set());
    },
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: async (jobIds: string[]) => {
      // Delete jobs sequentially to ensure proper tracking
      for (const jobId of jobIds) {
        await adminService.deleteAdminJob(jobId);
      }
    },
    onSuccess: () => {
      showToast.success(
        `Successfully deleted ${selectedJobs.size} job${selectedJobs.size !== 1 ? 's' : ''}`,
      );
      queryClient.invalidateQueries({ queryKey: ['admin', 'jobs'] as const });
      setShowBulkDeleteModal(false);
      setSelectedJobs(new Set());
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to bulk delete jobs');
    },
  });

  const handleFlag = () => {
    if (!flagTarget || !flagReason.trim()) return;
    flagMutation.mutate({ id: flagTarget.id, reason: flagReason });
  };

  const toggleJobSelection = (job: { id: string; status: string }) => {
    selectedStatus.current.set(job.id, job.status);
    setSelectedJobs((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(job.id)) {
        newSet.delete(job.id);
      } else {
        newSet.add(job.id);
      }
      return newSet;
    });
  };

  const toggleSelectAll = () => {
    if (selectedJobs.size === jobs.length && jobs.length > 0) {
      setSelectedJobs(new Set());
    } else {
      for (const j of jobs) selectedStatus.current.set(j.id, j.status);
      setSelectedJobs(new Set(jobs.map((j: any) => j.id)));
    }
  };

  // Each bulk action acts on the selected jobs in its state, as the row's
  // buttons do (lib/job-moderation): approve or reject the review queue, take
  // down or flag live jobs, reopen ended ones. The rest are left as they are.
  const selectedWhere = (statuses: readonly string[]) =>
    Array.from(selectedJobs).filter((id) =>
      statuses.includes(selectedStatus.current.get(id) ?? ''),
    );
  const selectedInReview = selectedWhere(['PENDING_REVIEW']);
  const selectedLive = selectedWhere(['OPEN', 'PAUSED']);
  const selectedEnded = selectedWhere(['CLOSED', 'EXPIRED']);
  const bulkJobIds = {
    reject: selectedInReview,
    takeDown: selectedLive,
    flag: selectedLive,
    reopen: selectedEnded,
  } as const;
  const bulkJobTarget = bulkJobAction ? bulkJobIds[bulkJobAction] : [];
  // Reject and take down: the employer reads the reason (the API wants 5 or
  // more). A flag's reason is for staff and needs only something.
  const bulkJobReasonMin =
    bulkJobAction === 'flag' ? 1 : bulkJobAction === 'reopen' ? 0 : MODERATION_REASON_MIN;
  const bulkJobReady = bulkJobTarget.length > 0 && bulkJobReason.trim().length >= bulkJobReasonMin;
  const closeBulkJob = () => {
    setBulkJobAction(null);
    setBulkJobReason('');
  };
  const jobsWord = (n: number) => `${n} job${n !== 1 ? 's' : ''}`;

  const handleBulkApprove = () => {
    if (selectedInReview.length === 0) return;
    bulkApproveMutation.mutate(selectedInReview);
  };

  const handleBulkDelete = () => {
    if (selectedJobs.size === 0) return;
    bulkDeleteMutation.mutate(Array.from(selectedJobs));
  };

  return (
    <DashboardLayout requiredRole={['ADMIN', 'SUPER_ADMIN']} requiredPermission="jobs.listing.view">
      <div className="space-y-6">
        {/* Header */}
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">Job Management (Super Admin)</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Advanced job moderation with bulk operations and analytics.
          </p>
        </div>

        <Tabs
          tabs={[
            { key: 'all', label: 'All jobs' },
            {
              key: 'review',
              label: waitingForReview
                ? `Waiting for review (${waitingForReview > 99 ? '99+' : waitingForReview})`
                : 'Waiting for review',
            },
          ]}
          activeTab={tab}
          onChange={(key) => setTab(key as (typeof PAGE_TABS)[number])}
        />

        {tab === 'review' && (
          <JobReviewQueue
            jobHref={(jobId) => `/super-admin/jobs/${jobId}`}
            userHref={ROUTES.SUPER_ADMIN.USER_DETAIL}
          />
        )}

        {tab === 'all' && (
          <>
            {/* Bulk Actions Bar */}
            {selectedJobs.size > 0 && (
              <Card className="border-primary">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-[var(--text)]">
                    {selectedJobs.size} job{selectedJobs.size !== 1 ? 's' : ''} selected
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setShowBulkApproveModal(true)}
                      disabled={selectedInReview.length === 0}
                      tooltip={
                        selectedInReview.length === 0
                          ? 'None of the selected jobs is waiting for review'
                          : 'Approve the selected jobs waiting for review'
                      }
                    >
                      Approve in review ({selectedInReview.length})
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<XCircle className="h-3.5 w-3.5" />}
                      onClick={() => setBulkJobAction('reject')}
                      disabled={selectedInReview.length === 0}
                      tooltip={
                        selectedInReview.length === 0
                          ? 'None of the selected jobs is waiting for review'
                          : 'Send the selected jobs waiting for review back to their employers, with your reason'
                      }
                    >
                      Reject in review ({selectedInReview.length})
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<XCircle className="h-3.5 w-3.5" />}
                      onClick={() => setBulkJobAction('takeDown')}
                      disabled={selectedLive.length === 0}
                      tooltip={
                        selectedLive.length === 0
                          ? 'None of the selected jobs is live'
                          : 'Take the selected live jobs down: employers are told your reason'
                      }
                    >
                      Take down live ({selectedLive.length})
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<Flag className="h-3.5 w-3.5" />}
                      onClick={() => setBulkJobAction('flag')}
                      disabled={selectedLive.length === 0}
                      tooltip={
                        selectedLive.length === 0
                          ? 'None of the selected jobs is live'
                          : 'Flag the selected live jobs for review: they are hidden until staff act'
                      }
                    >
                      Flag live ({selectedLive.length})
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                      onClick={() => setBulkJobAction('reopen')}
                      disabled={selectedEnded.length === 0}
                      tooltip={
                        selectedEnded.length === 0
                          ? 'None of the selected jobs is closed or expired'
                          : 'Put the selected closed or expired jobs live again'
                      }
                    >
                      Reopen ended ({selectedEnded.length})
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => setShowBulkDeleteModal(true)}
                      tooltip="Delete all selected jobs"
                    >
                      Bulk Delete
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setSelectedJobs(new Set())}
                      tooltip="Deselect all jobs"
                    >
                      Clear Selection
                    </Button>
                  </div>
                </div>
              </Card>
            )}

            {/* Analytics Widgets */}
            {!isLoading && jobs.length > 0 && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {/* Total Jobs */}
                <Card>
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--info-light)]">
                      <Briefcase className="text-primary h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-[var(--text)]">
                        {pagination?.total || 0}
                      </p>
                      <p className="text-xs text-[var(--text-muted)]">Total Jobs</p>
                    </div>
                  </div>
                </Card>

                {/* Featured Jobs */}
                <Card>
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--warning-light)]">
                      <Star className="h-5 w-5 text-yellow-600" />
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-[var(--text)]">
                        {jobs.filter((j: any) => j.isFeatured).length}
                      </p>
                      <p className="text-xs text-[var(--text-muted)]">Featured</p>
                    </div>
                  </div>
                </Card>

                {/* Urgent Jobs */}
                <Card>
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--error-light)]">
                      <Zap className="h-5 w-5 text-[var(--error-dark)]" />
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-[var(--text)]">
                        {
                          jobs.filter(
                            (j: any) =>
                              j.urgencyLevel === 'URGENT' || j.urgencyLevel === 'IMMEDIATE',
                          ).length
                        }
                      </p>
                      <p className="text-xs text-[var(--text-muted)]">Urgent</p>
                    </div>
                  </div>
                </Card>

                {/* Avg Salary */}
                <Card>
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--success-light)]">
                      <DollarSign className="h-5 w-5 text-[var(--success-dark)]" />
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-[var(--text)]">
                        {(() => {
                          const salaries = jobs
                            .filter(
                              (j: any) => j.salaryMax && j.salaryDisclosed && j.currency === 'INR',
                            )
                            .map((j: any) => j.salaryMax);
                          if (salaries.length === 0) return '—';
                          const avg =
                            salaries.reduce((a: number, b: number) => a + b, 0) / salaries.length;
                          return `₹${(avg / 100000).toFixed(1)}L`;
                        })()}
                      </p>
                      <p className="text-xs text-[var(--text-muted)]">Avg Salary</p>
                    </div>
                  </div>
                </Card>
              </div>
            )}

            {/* Filters */}
            <Card>
              <div className="space-y-4">
                {/* Basic Filters Row */}
                <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <Input
                      type="search"
                      placeholder="Search jobs by title or company..."
                      value={keyword}
                      onChange={(e) => {
                        setKeyword(e.target.value);
                        setPage(1);
                      }}
                      leftIcon={<Search className="h-4 w-4" />}
                    />
                  </div>
                  <div className="w-full sm:w-40">
                    <Select
                      label="Status"
                      options={statusOptions}
                      value={statusFilter}
                      onChange={(val) => {
                        setStatusFilter(val);
                        setPage(1);
                      }}
                    />
                  </div>
                  <div className="w-full sm:w-48">
                    <Select
                      label="Source"
                      options={originOptions}
                      value={originFilter}
                      onChange={(val) => {
                        setOriginFilter(val);
                        setSourceFilter('');
                        setPage(1);
                      }}
                    />
                  </div>
                  {originFilter === 'EXTERNAL' && canSeeSources && (
                    <div className="w-full sm:w-56">
                      <Select
                        label="External source"
                        options={[
                          { value: '', label: 'Every source' },
                          ...(sources ?? []).map((s) => ({ value: s.id, label: s.displayName })),
                        ]}
                        value={sourceFilter}
                        onChange={(val) => {
                          setSourceFilter(val);
                          setPage(1);
                        }}
                        searchable
                      />
                    </div>
                  )}
                  <div className="w-full sm:w-40">
                    <DatePicker
                      label="From"
                      value={dateFrom}
                      onChange={(val) => {
                        setDateFrom(val);
                        setPage(1);
                      }}
                    />
                  </div>
                  <div className="w-full sm:w-40">
                    <DatePicker
                      label="To"
                      value={dateTo}
                      onChange={(val) => {
                        setDateTo(val);
                        setPage(1);
                      }}
                    />
                  </div>
                </div>

                {/* Advanced Filters Row */}
                <div className="flex flex-col gap-4 border-t border-[var(--border)] pt-4 sm:flex-row sm:items-end">
                  <p className="text-sm font-medium text-[var(--text)]">Advanced Filters:</p>
                  <div className="w-full sm:w-40">
                    <Select
                      label="Urgency"
                      options={urgencyOptions}
                      value={urgencyFilter}
                      onChange={(val) => {
                        setUrgencyFilter(val);
                        setPage(1);
                      }}
                    />
                  </div>
                  <div className="w-full sm:w-40">
                    <Select
                      label="Featured"
                      options={featuredOptions}
                      value={featuredFilter}
                      onChange={(val) => {
                        setFeaturedFilter(val);
                        setPage(1);
                      }}
                    />
                  </div>
                  <div className="w-full sm:w-40">
                    <Select
                      label="Confidential"
                      options={confidentialOptions}
                      value={confidentialFilter}
                      onChange={(val) => {
                        setConfidentialFilter(val);
                        setPage(1);
                      }}
                    />
                  </div>
                  {(urgencyFilter || featuredFilter || confidentialFilter) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setUrgencyFilter('');
                        setFeaturedFilter('');
                        setConfidentialFilter('');
                        setPage(1);
                      }}
                      tooltip="Reset advanced filters"
                    >
                      Clear Advanced
                    </Button>
                  )}
                </div>
              </div>
            </Card>

            {/* Job Cards */}
            <div className="space-y-4">
              {isLoading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <Card key={i}>
                    <Skeleton variant="card" />
                  </Card>
                ))
              ) : jobs.length > 0 ? (
                jobs.map((job: any) => (
                  <Card key={job.id} className="transition-shadow hover:shadow-sm">
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                      {/* Checkbox for bulk selection */}
                      <div className="flex items-start">
                        <input
                          type="checkbox"
                          checked={selectedJobs.has(job.id)}
                          onChange={() => toggleJobSelection(job)}
                          className="text-primary focus:ring-primary mt-1 h-4 w-4 rounded border-[var(--border)] focus:ring-2"
                        />
                      </div>
                      {/* Job Info */}
                      <div className="flex min-w-0 flex-1 gap-3">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-tertiary)]">
                          {job.company?.logo ? (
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
                          <h3 className="flex flex-wrap items-center gap-2 font-medium text-[var(--text)]">
                            <span className="truncate">{job.title}</span>
                            {job.origin === 'EXTERNAL' && (
                              <Tooltip
                                content={`From ${job.source?.displayName ?? 'an external source'}: edited from External Jobs`}
                              >
                                <span>
                                  <Badge variant="info" size="sm">
                                    <Globe className="mr-0.5 h-3 w-3" />
                                    {job.source?.displayName ?? 'External'}
                                  </Badge>
                                </span>
                              </Tooltip>
                            )}
                          </h3>
                          <p className="text-sm text-[var(--text-muted)]">
                            {job.company?.companyName || 'Unknown Company'}
                            {job.company?.isVerified ? (
                              <Tooltip content="GST Verified" inline>
                                <span className="ml-1 inline-block">
                                  <CheckCircle className="text-success h-3.5 w-3.5" />
                                </span>
                              </Tooltip>
                            ) : (
                              <Tooltip content="Not Verified" inline>
                                <span className="ml-1 text-[10px] text-[var(--text-muted)]">
                                  (Not Verified)
                                </span>
                              </Tooltip>
                            )}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
                            <span className="flex items-center gap-1">
                              <Calendar className="h-3 w-3" />
                              Posted {formatDate(jobPostedAt(job))}
                            </span>
                            <Tooltip content={STAFF_JOB_VISITS_HELP} inline>
                              <span className="flex items-center gap-1">
                                <Eye className="h-3 w-3" />
                                {jobVisits(job.views)}
                              </span>
                            </Tooltip>
                            <span className="flex items-center gap-1">
                              <Share2 className="h-3 w-3" />
                              {job.shareCount ?? 0}{' '}
                              {(job.shareCount ?? 0) === 1 ? 'share' : 'shares'}
                            </span>
                            {job.origin === 'EXTERNAL' ? (
                              <>
                                {job.externalLink?.sourceUrl && (
                                  <a
                                    href={job.externalLink.sourceUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-primary flex items-center gap-1 hover:underline"
                                  >
                                    <ExternalLink className="h-3 w-3" /> At its source
                                  </a>
                                )}
                                {job.externalLink?.id && canSeeSources && (
                                  <Link
                                    href={ROUTES.SUPER_ADMIN.XJ_RECORD(job.externalLink.id)}
                                    className="text-primary hover:underline"
                                  >
                                    Warehouse record
                                  </Link>
                                )}
                              </>
                            ) : (
                              <span className="flex items-center gap-1">
                                <Users className="h-3 w-3" />
                                {job._applicationCount ?? 0} applications
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Status + Actions */}
                      <div className="flex shrink-0 flex-wrap items-center gap-3">
                        <Badge variant={getStatusBadgeVariant(job.status)}>
                          {JOB_STATUS_LABELS[job.status] || job.status}
                        </Badge>
                        <div className="flex flex-wrap items-center gap-2">
                          <Tooltip content="View job details">
                            <Link href={`/super-admin/jobs/${job.id}`}>
                              <Button
                                variant="outline"
                                size="sm"
                                leftIcon={<Eye className="h-3.5 w-3.5" />}
                                tooltip="View job details"
                              >
                                View
                              </Button>
                            </Link>
                          </Tooltip>
                          <Tooltip
                            content={
                              job.origin === 'EXTERNAL'
                                ? 'Edit it in its warehouse record, where edits are locked against syncs'
                                : 'Edit this job'
                            }
                          >
                            <Link
                              href={
                                job.origin === 'EXTERNAL' && job.externalLink?.id
                                  ? ROUTES.SUPER_ADMIN.XJ_RECORD(job.externalLink.id)
                                  : `/super-admin/jobs/${job.id}/edit`
                              }
                            >
                              <Button
                                variant="outline"
                                size="sm"
                                leftIcon={<Pencil className="h-3.5 w-3.5" />}
                                tooltip="Edit this job"
                              >
                                Edit
                              </Button>
                            </Link>
                          </Tooltip>
                          {/* The moderation that fits its state: approve or
                              reject in review, take down live, reopen ended */}
                          <JobModerationActions job={job} compact onChanged={refreshJobs} />
                          <Button
                            variant="ghost"
                            size="sm"
                            leftIcon={<Flag className="h-3.5 w-3.5" />}
                            onClick={() => setFlagTarget(job)}
                            className="text-warning"
                            tooltip="Flag this job for review"
                          >
                            Flag
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                            onClick={() => setDeleteTarget(job)}
                            className="text-error"
                            tooltip="Delete this job permanently"
                          >
                            Delete
                          </Button>
                        </div>
                      </div>
                    </div>
                  </Card>
                ))
              ) : (
                <EmptyState
                  icon={Briefcase}
                  title="No jobs found"
                  description="There are no jobs matching your filters."
                />
              )}
            </div>

            {/* Pagination */}
            {pagination && pagination.totalPages > 0 && (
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
          </>
        )}

        {/* Flag Modal */}
        <Modal
          isOpen={!!flagTarget}
          onClose={() => {
            setFlagTarget(null);
            setFlagReason('');
          }}
          title="Flag Job"
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <Button
                variant="outline"
                onClick={() => {
                  setFlagTarget(null);
                  setFlagReason('');
                }}
                tooltip="Cancel flagging"
              >
                Cancel
              </Button>
              <Button
                onClick={handleFlag}
                isLoading={flagMutation.isPending}
                disabled={!flagReason.trim()}
                tooltip="Confirm flagging this job"
              >
                Flag Job
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <Flag className="text-warning h-5 w-5 shrink-0" />
              <p className="text-sm text-[var(--text-secondary)]">
                Flag <span className="font-medium text-[var(--text)]">{flagTarget?.title}</span> for
                review. Provide a reason below.
              </p>
            </div>
            <Input
              label="Reason"
              placeholder="Why are you flagging this job?"
              value={flagReason}
              onChange={(e) => setFlagReason(e.target.value)}
              required
            />
          </div>
        </Modal>

        {/* Delete Confirmation Modal */}
        <Modal
          isOpen={!!deleteTarget}
          onClose={() => setDeleteTarget(null)}
          title="Delete Job"
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <Button
                variant="outline"
                onClick={() => setDeleteTarget(null)}
                tooltip="Cancel deletion"
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
                isLoading={deleteMutation.isPending}
                tooltip="Permanently delete this job"
              >
                Delete
              </Button>
            </div>
          }
        >
          <div className="flex items-start gap-3">
            <Trash2 className="text-error h-5 w-5 shrink-0" />
            <p className="text-sm text-[var(--text-secondary)]">
              Are you sure you want to permanently delete{' '}
              <span className="font-medium text-[var(--text)]">{deleteTarget?.title}</span>? This
              action cannot be undone.
            </p>
          </div>
        </Modal>

        {/* Bulk Approve Modal */}
        <Modal
          isOpen={showBulkApproveModal}
          onClose={() => setShowBulkApproveModal(false)}
          title="Bulk Approve Jobs"
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <Button
                variant="outline"
                onClick={() => setShowBulkApproveModal(false)}
                tooltip="Cancel bulk approval"
              >
                Cancel
              </Button>
              <Button
                onClick={handleBulkApprove}
                isLoading={bulkApproveMutation.isPending}
                disabled={selectedInReview.length === 0}
                tooltip="Confirm approving the jobs waiting for review"
              >
                Approve {selectedInReview.length} Job{selectedInReview.length !== 1 ? 's' : ''}
              </Button>
            </div>
          }
        >
          <div className="flex items-start gap-3">
            <CheckCircle className="text-success h-5 w-5 shrink-0" />
            <p className="text-sm text-[var(--text-secondary)]">
              Approve {selectedInReview.length} selected job
              {selectedInReview.length !== 1 ? 's' : ''} waiting for review? They go live and their
              employers are told.
              {selectedJobs.size > selectedInReview.length &&
                ` The other ${selectedJobs.size - selectedInReview.length} selected aren't waiting for review and are left as they are.`}
            </p>
          </div>
        </Modal>

        {/* Bulk Reject / Take down / Flag / Reopen Modal */}
        <Modal
          isOpen={bulkJobAction !== null}
          onClose={closeBulkJob}
          title={
            bulkJobAction === 'reject'
              ? 'Reject jobs waiting for review'
              : bulkJobAction === 'takeDown'
                ? 'Take down live jobs'
                : bulkJobAction === 'flag'
                  ? 'Flag live jobs'
                  : 'Reopen ended jobs'
          }
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <Button variant="outline" onClick={closeBulkJob}>
                Cancel
              </Button>
              <Button
                variant={
                  bulkJobAction === 'reject' || bulkJobAction === 'takeDown'
                    ? 'destructive'
                    : 'primary'
                }
                onClick={() =>
                  bulkJobAction &&
                  bulkJobMutation.mutate({
                    action: bulkJobAction,
                    ids: bulkJobTarget,
                    reason: bulkJobReason.trim(),
                  })
                }
                isLoading={bulkJobMutation.isPending}
                disabled={!bulkJobReady}
              >
                {bulkJobAction === 'reject'
                  ? 'Reject'
                  : bulkJobAction === 'takeDown'
                    ? 'Take down'
                    : bulkJobAction === 'flag'
                      ? 'Flag'
                      : 'Reopen'}{' '}
                {jobsWord(bulkJobTarget.length)}
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              {bulkJobAction === 'reopen' ? (
                <RotateCcw className="text-success h-5 w-5 shrink-0" />
              ) : bulkJobAction === 'flag' ? (
                <Flag className="text-warning h-5 w-5 shrink-0" />
              ) : (
                <AlertCircle className="text-error h-5 w-5 shrink-0" />
              )}
              <p className="text-sm text-[var(--text-secondary)]">
                {bulkJobAction === 'reject'
                  ? `${jobsWord(bulkJobTarget.length)} waiting for review go back to their employers as drafts. Each employer sees your reason, and can edit the job and send it again.`
                  : bulkJobAction === 'takeDown'
                    ? `${jobsWord(bulkJobTarget.length)} live come down. A native job is closed and its employer is told your reason by email and on their job page; an external job is hidden for good, the reason saved on its warehouse record.`
                    : bulkJobAction === 'flag'
                      ? `${jobsWord(bulkJobTarget.length)} live are flagged for review: a native job goes back to draft, an external one is hidden. Employers aren't sent the reason; use Take down when they should be told.`
                      : `${jobsWord(bulkJobTarget.length)} closed or expired go live again. A native job whose paid time has ended gets new listing time without a job credit; an external job's warehouse record is published again.`}
                {selectedJobs.size > bulkJobTarget.length &&
                  ` The other ${selectedJobs.size - bulkJobTarget.length} selected aren't in that state and are left as they are.`}
              </p>
            </div>
            {bulkJobAction && bulkJobAction !== 'reopen' && (
              <Textarea
                label="Reason"
                rows={3}
                placeholder={
                  bulkJobAction === 'reject'
                    ? 'What should the employers change?'
                    : bulkJobAction === 'takeDown'
                      ? 'Why are these jobs coming down?'
                      : 'Why are you flagging these jobs?'
                }
                value={bulkJobReason}
                onChange={(e) => setBulkJobReason(e.target.value)}
                maxLength={MODERATION_REASON_MAX}
                showCount
                helperText={
                  bulkJobAction === 'flag'
                    ? 'Kept in the audit log, the same for every job.'
                    : `Every employer sees this same reason. At least ${MODERATION_REASON_MIN} characters.`
                }
                required
              />
            )}
          </div>
        </Modal>

        {/* Bulk Delete Modal */}
        <Modal
          isOpen={showBulkDeleteModal}
          onClose={() => setShowBulkDeleteModal(false)}
          title="Bulk Delete Jobs"
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <Button
                variant="outline"
                onClick={() => setShowBulkDeleteModal(false)}
                tooltip="Cancel bulk deletion"
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={handleBulkDelete}
                tooltip="Permanently delete selected jobs"
              >
                Delete {selectedJobs.size} Job{selectedJobs.size !== 1 ? 's' : ''}
              </Button>
            </div>
          }
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="text-error h-5 w-5 shrink-0" />
            <p className="text-sm text-[var(--text-secondary)]">
              Are you sure you want to permanently delete {selectedJobs.size} selected job
              {selectedJobs.size !== 1 ? 's' : ''}? This action cannot be undone.
            </p>
          </div>
        </Modal>
      </div>
    </DashboardLayout>
  );
}
