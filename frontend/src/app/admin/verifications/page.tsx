'use client';

import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ShieldCheck,
  CheckCircle,
  XCircle,
  Clock,
  AlertCircle,
  Mail,
  AlertTriangle,
  CalendarClock,
  Lock,
  BadgeCheck,
  Eye,
  Search,
  Ban,
  PencilLine,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import DatePicker from '@/components/ui/DatePicker';
import Select from '@/components/ui/Select';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Modal from '@/components/ui/Modal';
import Textarea from '@/components/ui/Textarea';
import Pagination from '@/components/ui/Pagination';
import Tooltip from '@/components/ui/Tooltip';
import Avatar from '@/components/ui/Avatar';
import { showToast } from '@/components/ui/Toast';
import VerificationDocumentButton from '@/components/verification/VerificationDocumentButton';
import VerificationDetailModal from '@/components/verification/VerificationDetailModal';
import GstRecheckPanel from '@/components/verification/GstRecheckPanel';
import EmployerTypeTags, { employerTypeText } from '@/components/employer/EmployerTypeTags';
import IntegrityApprovalOptions, {
  type IntegrityApproval,
} from '@/components/verification/IntegrityApprovalOptions';
import { REGISTRY_FLAG_CODES } from '@/types/company-integrity';
import { verificationService } from '@/services/verification.service';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import { QUERY_KEYS, PAGINATION } from '@/constants/config';
import {
  useUrlFlag,
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { formatDate } from '@/lib/utils';
import { STATUS_META, displayStatus, slaState } from '@/lib/verification';
import type {
  VerificationRequest,
  VerificationStatus,
  VerificationFilters,
  VerificationStats,
} from '@/types/verification';
import type { ApiError } from '@/types/api';

const typeLabels: Record<string, string> = {
  GST: 'GST',
  EMPLOYMENT: 'Employment',
  IDENTITY: 'Identity',
};

const statusFilterOptions = [
  { value: '', label: 'All Status' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'REQUESTED_CHANGES', label: 'Changes Requested' },
  { value: 'REVOKED', label: 'Revoked' },
];

const typeFilterOptions = [
  { value: '', label: 'All Types' },
  { value: 'GST', label: 'GST' },
  { value: 'EMPLOYMENT', label: 'Employment' },
  { value: 'IDENTITY', label: 'Identity' },
];

const subjectFilterOptions = [
  { value: '', label: 'Candidates & employers' },
  { value: 'EMPLOYER', label: 'Employers' },
  { value: 'CANDIDATE', label: 'Candidates' },
];
const STATUS_FILTER_VALUES = statusFilterOptions.map((o) => o.value);
const TYPE_FILTER_VALUES = typeFilterOptions.map((o) => o.value);
const SUBJECT_FILTER_VALUES = subjectFilterOptions.map((o) => o.value);

/** Reading this aloud for a reviewer: what approving does. */
function approvalEffect(v: VerificationRequest | null): string | null {
  if (!v) return null;
  if (v.user?.role === 'EMPLOYER' && (v.type === 'GST' || v.type === 'IDENTITY')) {
    return v.type === 'GST'
      ? "Approving gives the company the Verified badge and saves this GSTIN as the company's."
      : 'Approving gives the company the Verified badge.';
  }
  if (v.user?.role === 'EMPLOYER' && v.type === 'EMPLOYMENT') {
    return 'Employment verification is for candidates, so this request cannot be approved. Reject it and ask for GST or identity verification.';
  }
  return null;
}

const avatarOf = (v: VerificationRequest) =>
  v.user?.avatar || v.user?.candidateProfile?.profileImage || v.user?.companyProfile?.logo || null;

export default function AdminVerificationsPage() {
  const { can, isSuperAdmin } = usePermissions();
  // Either subject's approve key enables the decision UI; the server then
  // resolves the exact subject from the request being reviewed.
  const canDecide =
    can(PERM.VERIFICATIONS_CANDIDATE_APPROVE) || can(PERM.VERIFICATIONS_EMPLOYER_APPROVE);
  const canRevoke = (role: string | undefined) =>
    role === 'EMPLOYER'
      ? can(PERM.VERIFICATIONS_EMPLOYER_REVOKE)
      : can(PERM.VERIFICATIONS_CANDIDATE_REVOKE);
  const queryClient = useQueryClient();
  // The list's search, filters, sort and page are kept in the address, so a
  // reload or coming back finds it as it was left
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', PAGINATION.USERS_PER_PAGE);
  const [statusFilter, setStatusFilter] = useUrlParam('status', '', STATUS_FILTER_VALUES);
  const [typeFilter, setTypeFilter] = useUrlParam('type', '', TYPE_FILTER_VALUES);
  const [subjectFilter, setSubjectFilter] = useUrlParam('subject', '', SUBJECT_FILTER_VALUES);
  const [overdueOnly, setOverdueOnly] = useUrlFlag('overdue');
  const [searchInput, setSearchInput, searchTerm] = useUrlSearch('q', { resetKeys: ['page'] });
  const search = searchTerm.trim();
  const [sort, setSort] = useUrlServerSort();

  // Details (also opened from a notification's ?request= link)
  const [detailId, setDetailId] = useState<string | null>(null);

  // Review modal
  const [reviewTarget, setReviewTarget] = useState<VerificationRequest | null>(null);
  const [reviewAction, setReviewAction] = useState<VerificationStatus>('APPROVED');
  const [reviewComments, setReviewComments] = useState('');
  // Company integrity choices for an employer's approval (held company, merges)
  const [integrityApproval, setIntegrityApproval] = useState<IntegrityApproval | null>(null);
  // The API refused the approval over a GST registry red flag (its message)
  const [registryFlag, setRegistryFlag] = useState<string | null>(null);

  // Revoke modal
  const [revokeTarget, setRevokeTarget] = useState<VerificationRequest | null>(null);
  const [revokeReason, setRevokeReason] = useState('');

  // Escalate modal
  const [escalateTarget, setEscalateTarget] = useState<VerificationRequest | null>(null);
  const [escalateReason, setEscalateReason] = useState('');

  // Employment contact modal
  const [contactTarget, setContactTarget] = useState<VerificationRequest | null>(null);
  const [contactForm, setContactForm] = useState({
    contactName: '',
    contactEmail: '',
    companyName: '',
    candidateName: '',
    employmentPeriod: '',
    role: '',
  });

  // SLA modal
  const [slaTarget, setSlaTarget] = useState<VerificationRequest | null>(null);
  const [slaDeadline, setSlaDeadline] = useState('');

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const id = params.get('request');
      if (id) setDetailId(id);
      // The SLA-breach alert's ?overdue=true is read by useUrlFlag above
    } catch {
      /* no query string */
    }
  }, []);

  const filters: VerificationFilters = {
    page,
    limit: pageSize,
    ...(statusFilter && { status: statusFilter as VerificationFilters['status'] }),
    ...(typeFilter && { type: typeFilter as VerificationFilters['type'] }),
    ...(subjectFilter && { subject: subjectFilter as VerificationFilters['subject'] }),
    ...(search && { search }),
    ...(overdueOnly && { overdue: 'true' as const }),
    ...sortParams(sort),
  };

  const {
    data,
    isLoading,
    isError,
    error: queryError,
  } = useQuery({
    queryKey: QUERY_KEYS.VERIFICATIONS.ALL(filters as Record<string, unknown>),
    queryFn: () => verificationService.getAllVerifications(filters),
  });

  const { data: statsData } = useQuery({
    queryKey: QUERY_KEYS.VERIFICATIONS.STATS,
    queryFn: () => verificationService.getVerificationStats(),
  });

  const verifications = data?.data?.items || [];
  const pagination = data?.data;
  const rawStats = statsData?.data as Partial<VerificationStats> | undefined;

  // The server sends flat counts (and `byStatus`); older responses only had `byStatus`
  const stats = rawStats
    ? {
        pending: rawStats.pending ?? rawStats.byStatus?.PENDING ?? 0,
        approved: rawStats.approved ?? rawStats.byStatus?.APPROVED ?? 0,
        rejected: rawStats.rejected ?? rawStats.byStatus?.REJECTED ?? 0,
        requestedChanges: rawStats.requestedChanges ?? rawStats.byStatus?.REQUESTED_CHANGES ?? 0,
        revoked: rawStats.revoked ?? 0,
        overdue: rawStats.overdue ?? 0,
        total:
          rawStats.total ??
          Object.values(rawStats.byStatus ?? {}).reduce((a, b) => a + (b as number), 0),
      }
    : undefined;

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['verifications'] });

  const reviewMutation = useMutation({
    mutationFn: () =>
      verificationService.reviewVerification(reviewTarget!.id, {
        status: reviewAction,
        comments: reviewComments.trim() || undefined,
        ...(integrityChoices
          ? {
              integrityConfirmed: integrityChoices.integrityConfirmed,
              mergeUnclaimedIds: integrityChoices.mergeUnclaimedIds,
              ...(integrityChoices.registryOverride
                ? {
                    registryOverride: true,
                    registryOverrideNote: integrityChoices.registryOverrideNote,
                  }
                : {}),
            }
          : {}),
      }),
    onSuccess: () => {
      showToast.success('Verification reviewed successfully');
      invalidate();
      setReviewTarget(null);
      setReviewComments('');
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      // The registry answered against it just now: show the override
      if (error.code && REGISTRY_FLAG_CODES.includes(error.code)) {
        setRegistryFlag(error.message);
        invalidate();
      }
      showToast.error(error.message || 'Failed to review verification');
    },
  });

  const revokeMutation = useMutation({
    mutationFn: () => verificationService.revokeVerification(revokeTarget!.id, revokeReason.trim()),
    onSuccess: () => {
      showToast.success('Verification revoked');
      invalidate();
      setRevokeTarget(null);
      setRevokeReason('');
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to revoke verification');
    },
  });

  const escalateMutation = useMutation({
    mutationFn: () =>
      verificationService.escalateVerification(escalateTarget!.id, { reason: escalateReason }),
    onSuccess: () => {
      showToast.success('Verification escalated');
      invalidate();
      setEscalateTarget(null);
      setEscalateReason('');
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to escalate');
    },
  });

  const contactMutation = useMutation({
    mutationFn: () => verificationService.sendEmploymentContact(contactTarget!.id, contactForm),
    onSuccess: () => {
      showToast.success('Employment verification email sent');
      invalidate();
      setContactTarget(null);
      setContactForm({
        contactName: '',
        contactEmail: '',
        companyName: '',
        candidateName: '',
        employmentPeriod: '',
        role: '',
      });
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to send verification email');
    },
  });

  const slaMutation = useMutation({
    mutationFn: () => verificationService.setSlaDeadline(slaTarget!.id, slaDeadline),
    onSuccess: () => {
      showToast.success('SLA deadline set');
      invalidate();
      setSlaTarget(null);
      setSlaDeadline('');
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to set SLA');
    },
  });

  const openContactModal = (v: VerificationRequest) => {
    const data = (v.data ?? {}) as Record<string, unknown>;
    const str = (key: string) => (typeof data[key] === 'string' ? (data[key] as string) : '');
    const period = [str('startDate'), str('endDate')].filter(Boolean).join(' – ');
    setContactTarget(v);
    setContactForm({
      contactName: '',
      contactEmail: str('hrEmail'),
      companyName: str('companyName') || v.user?.companyProfile?.companyName || '',
      candidateName: [v.user?.firstName, v.user?.lastName].filter(Boolean).join(' ') || '',
      employmentPeriod: period,
      role: str('designation'),
    });
  };

  /** An open approval chain approves level by level, not from this dialog */
  const chainOpen = (v: VerificationRequest | null) =>
    (v?.approvalChain ?? []).some((step) => !step.approvedAt);

  const openReview = (v: VerificationRequest) => {
    setDetailId(null);
    setRegistryFlag(null);
    setReviewTarget(v);
    setReviewAction(
      chainOpen(v)
        ? 'REQUESTED_CHANGES'
        : v.user?.role === 'EMPLOYER' && v.type === 'EMPLOYMENT'
          ? 'REJECTED'
          : 'APPROVED',
    );
    setReviewComments('');
  };

  const openRevoke = (v: VerificationRequest) => {
    setDetailId(null);
    setRevokeTarget(v);
    setRevokeReason('');
  };

  const commentRequired = reviewAction !== 'APPROVED';
  // The integrity choices apply to an employer's approval only (and are the
  // current request's: a candidate's request never shows them)
  const integrityChoices =
    reviewAction === 'APPROVED' && reviewTarget?.user?.role === 'EMPLOYER'
      ? integrityApproval
      : null;
  const effect = approvalEffect(reviewTarget);

  const statCards = stats
    ? [
        {
          label: 'Pending',
          value: stats.pending,
          icon: Clock,
          color: 'text-[var(--warning)]',
          apply: () => {
            setStatusFilter('PENDING');
            setOverdueOnly(false);
          },
        },
        {
          label: 'Overdue',
          value: stats.overdue,
          icon: AlertTriangle,
          color: 'text-[var(--error)]',
          apply: () => {
            setStatusFilter('');
            setOverdueOnly(true);
          },
        },
        {
          label: 'Changes requested',
          value: stats.requestedChanges,
          icon: AlertCircle,
          color: 'text-[var(--info)]',
          apply: () => {
            setStatusFilter('REQUESTED_CHANGES');
            setOverdueOnly(false);
          },
        },
        {
          label: 'Approved',
          value: stats.approved,
          icon: CheckCircle,
          color: 'text-[var(--success)]',
          apply: () => {
            setStatusFilter('APPROVED');
            setOverdueOnly(false);
          },
        },
        {
          label: 'Rejected',
          value: stats.rejected,
          icon: XCircle,
          color: 'text-[var(--error)]',
          apply: () => {
            setStatusFilter('REJECTED');
            setOverdueOnly(false);
          },
        },
        {
          label: 'Revoked',
          value: stats.revoked,
          icon: Ban,
          color: 'text-[var(--text-muted)]',
          apply: () => {
            setStatusFilter('REVOKED');
            setOverdueOnly(false);
          },
        },
      ]
    : [];

  const th = 'px-4 py-3 text-left font-medium text-[var(--text-secondary)]';
  const columns: DataTableColumn<VerificationRequest>[] = [
    {
      id: 'user',
      header: 'User',
      sortKey: 'user',
      value: (v) => `${v.user?.firstName ?? ''} ${v.user?.lastName ?? ''}`.trim() || null,
      exportValue: (v) =>
        [
          `${v.user?.firstName ?? ''} ${v.user?.lastName ?? ''}`.trim(),
          v.user?.email,
          v.user?.role === 'EMPLOYER' ? v.user.companyProfile?.companyName : null,
        ]
          .filter(Boolean)
          .join(' · '),
      headerClassName: th,
      cellClassName: 'px-4 py-3',
      cell: (v) => {
        const company = v.user?.role === 'EMPLOYER' ? v.user.companyProfile : null;
        return (
          <div className="flex items-center gap-3">
            <Avatar
              src={avatarOf(v)}
              firstName={v.user?.firstName}
              lastName={v.user?.lastName}
              size="sm"
            />
            <div className="min-w-0">
              <p className="font-medium text-[var(--text)]">
                {v.user?.firstName} {v.user?.lastName}
              </p>
              <p className="text-xs text-[var(--text-muted)]">{v.user?.email}</p>
              {company?.companyName && (
                <p className="flex items-center gap-1 text-xs text-[var(--text-muted)]">
                  {company.companyName}
                  {company.isVerified && (
                    <Tooltip content="Verified company">
                      <span aria-label="Verified company">
                        <BadgeCheck className="h-3.5 w-3.5 text-[var(--primary)]" />
                      </span>
                    </Tooltip>
                  )}
                </p>
              )}
            </div>
          </div>
        );
      },
    },
    {
      // What the employer said in onboarding (or later in Settings): a company
      // or an individual, hiring for itself or for clients. Read live from the
      // company profile, so a change in Settings shows here at once.
      id: 'employerType',
      header: 'Employer type',
      value: (v) =>
        v.user?.role === 'EMPLOYER' && v.user.companyProfile
          ? employerTypeText(v.user.companyProfile.accountType, v.user.companyProfile.hiringType)
          : null,
      headerClassName: th,
      cellClassName: 'px-4 py-3',
      cell: (v) => {
        const company = v.user?.role === 'EMPLOYER' ? v.user.companyProfile : null;
        return company ? (
          <EmployerTypeTags accountType={company.accountType} hiringType={company.hiringType} />
        ) : (
          <span className="text-[var(--text-muted)]">—</span>
        );
      },
    },
    {
      id: 'type',
      header: 'Type',
      type: 'enum',
      sortKey: 'type',
      value: (v) => typeLabels[v.type] || v.type,
      headerClassName: th,
      cellClassName: 'px-4 py-3',
      cell: (v) => (
        <Badge variant="neutral" size="sm">
          {typeLabels[v.type] || v.type}
        </Badge>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      sortKey: 'status',
      value: (v) => STATUS_META[displayStatus(v)].label,
      headerClassName: th,
      cellClassName: 'px-4 py-3',
      cell: (v) => {
        const status = displayStatus(v);
        return (
          <>
            <Badge variant={STATUS_META[status].variant} size="sm">
              {STATUS_META[status].label}
            </Badge>
            {v.status === 'PENDING' && (v.approvalChain?.length ?? 0) > 0 && (
              <Tooltip content="Approved level by level by an approval chain">
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Chain: level{' '}
                  {Math.min(
                    (v.approvalChain ?? []).filter((s) => s.approvedAt).length + 1,
                    v.approvalChain!.length,
                  )}
                  /{v.approvalChain!.length}
                </p>
              </Tooltip>
            )}
          </>
        );
      },
    },
    {
      id: 'priority',
      header: 'Priority',
      type: 'enum',
      sortKey: 'priority',
      value: (v) => v.priority ?? 'NORMAL',
      headerClassName: th,
      cellClassName: 'px-4 py-3',
      cell: (v) => (
        <div className="flex items-center gap-1.5">
          <Badge
            variant={
              v.priority === 'URGENT' ? 'error' : v.priority === 'HIGH' ? 'warning' : 'neutral'
            }
            size="sm"
          >
            {v.priority ?? 'NORMAL'}
          </Badge>
          {v.autoEscalated && (
            <Tooltip content="Auto-escalated due to SLA breach">
              <span aria-label="Auto-escalated due to SLA breach">
                <AlertTriangle className="h-3.5 w-3.5 text-[var(--error)]" />
              </span>
            </Tooltip>
          )}
        </div>
      ),
    },
    {
      id: 'sla',
      header: 'SLA',
      sortKey: 'sla',
      sortDescFirst: false,
      value: (v) => slaState(v)?.label,
      headerClassName: th,
      cellClassName: 'px-4 py-3',
      cell: (v) => {
        const sla = slaState(v);
        return sla ? (
          <Tooltip content={sla.tooltip}>
            <span className="inline-flex items-center gap-1.5">
              <CalendarClock className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              <Badge variant={sla.variant} size="sm">
                {sla.label}
              </Badge>
            </span>
          </Tooltip>
        ) : (
          <Tooltip content="This request has no review deadline">
            <span className="text-[var(--text-muted)]">—</span>
          </Tooltip>
        );
      },
    },
    {
      id: 'submitted',
      header: 'Submitted',
      type: 'date',
      sortKey: 'createdAt',
      value: (v) => v.createdAt,
      headerClassName: th,
      cellClassName: 'px-4 py-3 text-[var(--text-muted)]',
      cell: (v) => formatDate(v.createdAt),
    },
    {
      id: 'reviewed',
      header: 'Reviewed',
      type: 'date',
      sortKey: 'reviewedAt',
      defaultHidden: true,
      value: (v) => v.reviewedAt,
      headerClassName: th,
      cellClassName: 'px-4 py-3 text-[var(--text-muted)]',
      cell: (v) => (v.reviewedAt ? formatDate(v.reviewedAt) : '—'),
    },
    {
      id: 'document',
      header: 'Document',
      value: (v) =>
        v.hasDocument && !v.documentRedacted ? 'Yes' : v.documentRedacted ? 'Restricted' : 'None',
      headerClassName: th,
      cellClassName: 'px-4 py-3',
      cell: (v) =>
        v.hasDocument && !v.documentRedacted ? (
          <VerificationDocumentButton requestId={v.id} label="View" variant="link" />
        ) : v.documentRedacted ? (
          <Tooltip content="A document was submitted, but viewing identity evidence requires the Documents permission.">
            <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
              <Lock className="h-3 w-3" /> Restricted
            </span>
          </Tooltip>
        ) : (
          <span className="text-[var(--text-muted)]">None</span>
        ),
    },
    {
      id: 'actions',
      header: 'Actions',
      pin: 'end',
      headerClassName: 'px-4 py-3 text-right font-medium text-[var(--text-secondary)]',
      cellClassName: 'px-4 py-3 text-right',
      cell: (v) => {
        const status = displayStatus(v);
        return (
          <div className="flex items-center justify-end gap-2">
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<Eye className="h-3.5 w-3.5" />}
              tooltip="Everything about this request: checks, history, documents"
              onClick={() => setDetailId(v.id)}
            >
              Details
            </Button>
            {/* A Read Only Auditor holds verifications.*.view but
                neither approve key — without this they were
                offered a decision control on identity documents
                that could only ever 403. */}
            {v.status === 'PENDING' && canDecide && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  tooltip="Review this verification request"
                  onClick={() => openReview(v)}
                >
                  Review
                </Button>
                {v.type === 'EMPLOYMENT' && v.user?.role !== 'EMPLOYER' && (
                  <Button
                    size="sm"
                    variant="outline"
                    tooltip="Contact previous employer for verification"
                    leftIcon={<Mail className="h-3.5 w-3.5" />}
                    onClick={() => openContactModal(v)}
                  >
                    Contact
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  tooltip="Escalate for higher-level review"
                  onClick={() => setEscalateTarget(v)}
                >
                  Escalate
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  tooltip="Set SLA deadline for this verification"
                  leftIcon={<CalendarClock className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setSlaTarget(v);
                    setSlaDeadline(
                      v.slaDeadline ? new Date(v.slaDeadline).toISOString().slice(0, 16) : '',
                    );
                  }}
                >
                  SLA
                </Button>
              </>
            )}
            {v.status === 'REQUESTED_CHANGES' && canDecide && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<PencilLine className="h-3.5 w-3.5" />}
                tooltip="Decide without waiting for the user's update"
                onClick={() => openReview(v)}
              >
                Re-review
              </Button>
            )}
            {status === 'APPROVED' && canRevoke(v.user?.role) && (
              <Button
                size="sm"
                variant="ghost"
                leftIcon={<Ban className="h-3.5 w-3.5" />}
                tooltip="Withdraw this approval"
                onClick={() => openRevoke(v)}
              >
                Revoke
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredAnyPermission={[PERM.VERIFICATIONS_CANDIDATE_VIEW, PERM.VERIFICATIONS_EMPLOYER_VIEW]}
    >
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">Verification Management</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Review and manage employer and candidate verification requests.
            {stats ? ` ${stats.total} request(s) in all.` : ''}
          </p>
        </div>

        {/* Super admins: verified companies whose GSTIN needs a look (shown while any do) */}
        {isSuperAdmin && <GstRecheckPanel />}

        {/* Stats */}
        {stats && (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
            {statCards.map((stat) => (
              <button
                key={stat.label}
                type="button"
                onClick={() => {
                  stat.apply();
                  setPage(1);
                }}
                className="cursor-pointer text-left"
                aria-label={`Show ${stat.label.toLowerCase()} requests`}
              >
                <Card>
                  <div className="flex items-center gap-3">
                    <stat.icon className={`h-8 w-8 ${stat.color}`} />
                    <div>
                      <p className="text-2xl font-bold text-[var(--text)]">{stat.value}</p>
                      <p className="text-sm text-[var(--text-muted)]">{stat.label}</p>
                    </div>
                  </div>
                </Card>
              </button>
            ))}
          </div>
        )}

        {/* Filters */}
        <Card>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
            <div className="w-full lg:flex-1">
              <Input
                type="search"
                label="Search"
                placeholder="Name, email, company or GSTIN"
                value={searchInput}
                leftIcon={<Search className="h-4 w-4" />}
                onChange={(e) => setSearchInput(e.target.value)}
              />
            </div>
            <div className="w-full lg:w-48">
              <Select
                label="Status"
                options={statusFilterOptions}
                value={statusFilter}
                onChange={(val) => {
                  setStatusFilter(val);
                  setPage(1);
                }}
              />
            </div>
            <div className="w-full lg:w-40">
              <Select
                label="Type"
                options={typeFilterOptions}
                value={typeFilter}
                onChange={(val) => {
                  setTypeFilter(val);
                  setPage(1);
                }}
              />
            </div>
            <div className="w-full lg:w-52">
              <Select
                label="Who"
                options={subjectFilterOptions}
                value={subjectFilter}
                onChange={(val) => {
                  setSubjectFilter(val);
                  setPage(1);
                }}
              />
            </div>
            <label className="flex h-10 cursor-pointer items-center gap-2 text-sm text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={overdueOnly}
                onChange={(e) => {
                  setOverdueOnly(e.target.checked);
                  setPage(1);
                }}
                className="h-4 w-4 rounded border-[var(--border)]"
              />
              Overdue only
            </label>
          </div>
        </Card>

        {/* Verifications Table */}
        <Card padding="sm">
          {isError ? (
            <div className="flex flex-col items-center justify-center gap-2 p-8 text-center">
              <AlertCircle className="h-8 w-8 text-[var(--error)]" />
              <p className="text-sm font-medium text-[var(--error)]">
                Failed to load verifications
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                {(queryError as unknown as ApiError)?.message ||
                  (queryError as unknown as Error)?.message ||
                  'An unexpected error occurred'}
              </p>
            </div>
          ) : isLoading ? (
            <div className="space-y-3 p-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} variant="rect" height={60} />
              ))}
            </div>
          ) : verifications.length > 0 ? (
            <DataTable
              id="admin-verifications"
              mode="server"
              data={verifications}
              columns={columns}
              rowKey={(v) => v.id}
              serverSort={{
                value: sort,
                onChange: (next) => {
                  setSort(next);
                  setPage(1);
                },
              }}
              exportCsv="verifications"
              headRowClassName="border-b border-[var(--border)]"
              bodyClassName="divide-y divide-[var(--border)]"
              rowClassName="transition-colors hover:bg-[var(--bg-secondary)]"
            />
          ) : (
            <EmptyState
              icon={ShieldCheck}
              title="No verification requests"
              description="No verification requests match your filters."
            />
          )}
        </Card>

        {pagination && (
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

        <VerificationDetailModal
          requestId={detailId}
          onClose={() => setDetailId(null)}
          onSelect={setDetailId}
          canDecide={canDecide}
          canRevoke={canRevoke}
          onReview={openReview}
          onRevoke={openRevoke}
        />

        {/* Review Modal */}
        <Modal
          isOpen={!!reviewTarget}
          onClose={() => {
            setReviewTarget(null);
            setReviewComments('');
          }}
          title="Review Verification"
          size="md"
          footer={
            <div className="flex justify-end gap-3">
              <Button
                variant="outline"
                tooltip="Cancel review"
                onClick={() => {
                  setReviewTarget(null);
                  setReviewComments('');
                }}
              >
                Cancel
              </Button>
              <Button
                variant={reviewAction === 'REJECTED' ? 'destructive' : 'primary'}
                tooltip="Submit verification decision"
                onClick={() => reviewMutation.mutate()}
                isLoading={reviewMutation.isPending}
                disabled={
                  (commentRequired && reviewComments.trim().length < 3) ||
                  Boolean(
                    integrityChoices?.blocked ||
                    integrityChoices?.needsConfirmation ||
                    integrityChoices?.needsRegistryOverride,
                  )
                }
              >
                {reviewAction === 'APPROVED'
                  ? 'Approve'
                  : reviewAction === 'REJECTED'
                    ? 'Reject'
                    : 'Request changes'}
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="rounded-lg bg-[var(--bg-secondary)] p-3">
              <p className="text-sm text-[var(--text-secondary)]">
                <span className="font-medium">User:</span> {reviewTarget?.user?.email}
              </p>
              <p className="text-sm text-[var(--text-secondary)]">
                <span className="font-medium">Type:</span>{' '}
                {reviewTarget?.type && typeLabels[reviewTarget.type]}
              </p>
              {reviewTarget?.user?.role === 'EMPLOYER' && reviewTarget.user.companyProfile && (
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm text-[var(--text-secondary)]">
                  <span className="font-medium">Employer:</span>
                  <EmployerTypeTags
                    accountType={reviewTarget.user.companyProfile.accountType}
                    hiringType={reviewTarget.user.companyProfile.hiringType}
                  />
                </div>
              )}
              {typeof reviewTarget?.data?.gstNumber === 'string' && (
                <p className="text-sm text-[var(--text-secondary)]">
                  <span className="font-medium">GSTIN:</span> {reviewTarget.data.gstNumber}
                </p>
              )}
            </div>
            {chainOpen(reviewTarget) ? (
              <p className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--info)]" />
                This request has an approval chain, so it is approved level by level from its
                Details. You can still reject it or ask for changes here.
              </p>
            ) : (
              effect && (
                <p className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
                  <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
                  {effect}
                </p>
              )
            )}
            {reviewTarget && (
              <Button
                size="sm"
                variant="link"
                onClick={() => {
                  const id = reviewTarget.id;
                  setReviewTarget(null);
                  setDetailId(id);
                }}
              >
                See the checks and history first
              </Button>
            )}
            <Select
              label="Decision"
              options={[
                ...(chainOpen(reviewTarget) ? [] : [{ value: 'APPROVED', label: 'Approve' }]),
                { value: 'REJECTED', label: 'Reject' },
                { value: 'REQUESTED_CHANGES', label: 'Request Changes' },
              ]}
              value={reviewAction}
              onChange={(val) => setReviewAction(val as VerificationStatus)}
            />
            {reviewTarget &&
              reviewAction === 'APPROVED' &&
              reviewTarget.user?.role === 'EMPLOYER' && (
                <IntegrityApprovalOptions
                  key={reviewTarget.id}
                  requestId={reviewTarget.id}
                  serverRegistryFlag={registryFlag}
                  onChange={setIntegrityApproval}
                />
              )}
            <Textarea
              label={commentRequired ? 'Comments for the user (required)' : 'Comments (optional)'}
              placeholder={
                reviewAction === 'REQUESTED_CHANGES'
                  ? 'Say exactly what to change or send, e.g. "Upload all pages of the GST certificate"'
                  : reviewAction === 'REJECTED'
                    ? 'Say why, so the user knows what to do next'
                    : 'Add comments for the user...'
              }
              value={reviewComments}
              onChange={(e) => setReviewComments(e.target.value)}
              rows={3}
              maxLength={2000}
            />
          </div>
        </Modal>

        {/* Revoke Modal */}
        <Modal
          isOpen={!!revokeTarget}
          onClose={() => {
            setRevokeTarget(null);
            setRevokeReason('');
          }}
          title="Revoke Verification"
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <Button
                variant="outline"
                tooltip="Keep the verification"
                onClick={() => {
                  setRevokeTarget(null);
                  setRevokeReason('');
                }}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                tooltip="Withdraw this approval"
                onClick={() => revokeMutation.mutate()}
                isLoading={revokeMutation.isPending}
                disabled={revokeReason.trim().length < 5}
              >
                Revoke
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <p className="text-sm text-[var(--text-secondary)]">
              {revokeTarget?.user?.role === 'EMPLOYER' &&
              (revokeTarget.type === 'GST' || revokeTarget.type === 'IDENTITY')
                ? "This takes the company's Verified badge off its page and jobs. The employer is told why and can apply again."
                : 'The user is told why and can apply again.'}
            </p>
            <Textarea
              label="Reason (sent to the user)"
              placeholder="e.g. The GST registration was cancelled on the GST portal."
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              rows={3}
              maxLength={2000}
              required
            />
          </div>
        </Modal>

        {/* Escalate Modal */}
        <Modal
          isOpen={!!escalateTarget}
          onClose={() => {
            setEscalateTarget(null);
            setEscalateReason('');
          }}
          title="Escalate Verification"
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <Button
                variant="outline"
                tooltip="Cancel escalation"
                onClick={() => {
                  setEscalateTarget(null);
                  setEscalateReason('');
                }}
              >
                Cancel
              </Button>
              <Button
                tooltip="Confirm escalation"
                onClick={() => escalateMutation.mutate()}
                isLoading={escalateMutation.isPending}
                disabled={!escalateReason.trim()}
              >
                Escalate
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <p className="text-sm text-[var(--text-secondary)]">
              Escalate this verification request for higher-level review.
            </p>
            <Textarea
              label="Reason"
              placeholder="Explain why this needs escalation..."
              value={escalateReason}
              onChange={(e) => setEscalateReason(e.target.value)}
              rows={3}
              required
            />
          </div>
        </Modal>

        {/* Employment Contact Modal */}
        <Modal
          isOpen={!!contactTarget}
          onClose={() => setContactTarget(null)}
          title="Contact Previous Employer"
          size="md"
          footer={
            <div className="flex justify-end gap-3">
              <Button
                variant="outline"
                tooltip="Cancel employer contact"
                onClick={() => setContactTarget(null)}
              >
                Cancel
              </Button>
              <Button
                tooltip="Send verification email to employer"
                onClick={() => contactMutation.mutate()}
                isLoading={contactMutation.isPending}
                disabled={
                  !contactForm.contactName ||
                  !contactForm.contactEmail ||
                  !contactForm.companyName ||
                  !contactForm.candidateName ||
                  !contactForm.employmentPeriod ||
                  !contactForm.role
                }
                leftIcon={<Mail className="h-4 w-4" />}
              >
                Send Email
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <p className="text-sm text-[var(--text-secondary)]">
              An email will be sent to the previous employer to confirm or deny the candidate&apos;s
              employment history. The link in it works for 14 days. Their reply doesn&apos;t decide
              the request: it comes back to you to approve or reject.
            </p>
            <p className="flex items-start gap-1.5 rounded-md bg-[var(--warning-light)] p-2.5 text-xs text-[var(--warning-dark)]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              The address below is the one the candidate gave, so it may be one they control. Prefer
              the company&apos;s own HR address, on its website&apos;s domain; a personal mailbox
              (gmail, yahoo…) is flagged in the checks, and the candidate&apos;s own or a throwaway
              address is refused.
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="Contact Name"
                placeholder="HR Manager name..."
                value={contactForm.contactName}
                onChange={(e) => setContactForm((f) => ({ ...f, contactName: e.target.value }))}
                required
              />
              <Input
                label="Contact Email"
                type="email"
                placeholder="hr@company.com"
                value={contactForm.contactEmail}
                onChange={(e) => setContactForm((f) => ({ ...f, contactEmail: e.target.value }))}
                required
              />
              <Input
                label="Company Name"
                placeholder="Previous employer..."
                value={contactForm.companyName}
                onChange={(e) => setContactForm((f) => ({ ...f, companyName: e.target.value }))}
                required
              />
              <Input
                label="Candidate Name"
                value={contactForm.candidateName}
                onChange={(e) => setContactForm((f) => ({ ...f, candidateName: e.target.value }))}
                required
              />
              <Input
                label="Role/Designation"
                placeholder="Software Engineer..."
                value={contactForm.role}
                onChange={(e) => setContactForm((f) => ({ ...f, role: e.target.value }))}
                required
              />
              <Input
                label="Employment Period"
                placeholder="Jan 2022 - Dec 2024"
                value={contactForm.employmentPeriod}
                onChange={(e) =>
                  setContactForm((f) => ({ ...f, employmentPeriod: e.target.value }))
                }
                required
              />
            </div>
          </div>
        </Modal>

        {/* SLA Modal */}
        <Modal
          isOpen={!!slaTarget}
          onClose={() => {
            setSlaTarget(null);
            setSlaDeadline('');
          }}
          title="Set SLA Deadline"
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <Button
                variant="outline"
                tooltip="Cancel SLA configuration"
                onClick={() => {
                  setSlaTarget(null);
                  setSlaDeadline('');
                }}
              >
                Cancel
              </Button>
              <Button
                tooltip="Confirm SLA deadline"
                onClick={() => slaMutation.mutate()}
                isLoading={slaMutation.isPending}
                disabled={!slaDeadline}
                leftIcon={<CalendarClock className="h-4 w-4" />}
              >
                Set Deadline
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <p className="text-sm text-[var(--text-secondary)]">
              Every request gets a deadline when it is submitted (2 days for GST and identity, 5 for
              employment). Change it here; if it passes, the request is auto-escalated to URGENT.
            </p>
            <div className="rounded-lg bg-[var(--bg-secondary)] p-3">
              <p className="text-sm text-[var(--text-secondary)]">
                <span className="font-medium">User:</span> {slaTarget?.user?.email}
              </p>
              <p className="text-sm text-[var(--text-secondary)]">
                <span className="font-medium">Type:</span>{' '}
                {slaTarget?.type && typeLabels[slaTarget.type]}
              </p>
              {slaTarget?.slaDeadline && (
                <p className="text-sm text-[var(--text-secondary)]">
                  <span className="font-medium">Current deadline:</span>{' '}
                  {formatDate(slaTarget.slaDeadline, 'MMM dd, yyyy, h:mm a')}
                </p>
              )}
            </div>
            <DatePicker
              label="Deadline"
              mode="datetime"
              value={slaDeadline}
              onChange={(v) => setSlaDeadline(v)}
              required
              minDate={new Date()}
            />
          </div>
        </Modal>
      </div>
    </DashboardLayout>
  );
}
