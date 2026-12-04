'use client';

/**
 * Super-admin refund REQUEST queue.
 *
 * The sibling `/refunds` page lists money that has already left — refunds
 * initiated by an admin or by the Razorpay dashboard. This page is the step
 * before that: customer-raised requests that are waiting on a human decision.
 * Nothing here has touched Razorpay yet, which is exactly why approving is a
 * deliberate, audited action with a confirmation panel rather than one click.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, Clock, ExternalLink, XCircle, Undo2 } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Spinner from '@/components/ui/Spinner';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import BillingNav from '@/components/super-admin/billing/BillingNav';
import AdminFilterBar from '@/components/super-admin/billing/AdminFilterBar';
import EmptyState from '@/components/super-admin/billing/EmptyState';
import MetricCard from '@/components/super-admin/billing/MetricCard';
import Pagination from '@/components/super-admin/billing/Pagination';
import { useUrlNumber, useUrlPageSize, useUrlParam } from '@/hooks/use-url-state';
import Can from '@/components/common/Can';
import { showToast } from '@/components/ui/Toast';
import { PERM } from '@/constants/permissions';
import { superAdminBillingService } from '@/services/super-admin-billing.service';
import { formatPaise } from '@/types/billing';
import { ROUTES } from '@/constants/routes';
import {
  REFUND_REQUEST_STATUS_LABEL,
  type AdminRefundRequestRow,
  type RefundRequestStatus,
} from '@/types/refund';
import type { ApiError } from '@/types/api';

// Admins reach this page when granted 'billing.refunds.view'. The role gate must admit
// ADMIN or DashboardLayout redirects them to '/' before the permission
// gate ever runs.
const ROLE = ['ADMIN', 'SUPER_ADMIN'];

const STATUS_META: Record<
  RefundRequestStatus,
  { variant: 'success' | 'warning' | 'error' | 'neutral'; icon: typeof Clock }
> = {
  PENDING: { variant: 'warning', icon: Clock },
  APPROVED: { variant: 'success', icon: CheckCircle2 },
  REJECTED: { variant: 'error', icon: XCircle },
  CANCELLED: { variant: 'neutral', icon: XCircle },
};

const STATUS_OPTIONS = [
  { value: 'PENDING', label: 'Pending review' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Declined' },
  { value: 'CANCELLED', label: 'Withdrawn' },
];
/** '' is "All statuses" (an empty ?status=); no key is the default, pending. */
const STATUS_VALUES: Array<RefundRequestStatus | ''> = [
  '',
  ...STATUS_OPTIONS.map((o) => o.value as RefundRequestStatus),
];

function fullName(u: { firstName: string | null; lastName: string | null; email: string }): string {
  const name = [u.firstName, u.lastName].filter(Boolean).join(' ').trim();
  return name || u.email;
}

function fmt(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('en-IN');
}

/**
 * How far an Assisted Hiring order's work got. The refund policy excludes a
 * fully delivered shortlist, and a full refund cancels the request.
 */
function AssistedWork({
  request: r,
}: {
  request: NonNullable<AdminRefundRequestRow['order']['assistedHiringRequest']>;
}) {
  const delivered = r._count.matchedProfiles;
  // Promised on the offer, every role together (a request from before roles: 5)
  const promised = r.roles?.length ? r.roles.reduce((n, x) => n + x.profilesCommitted, 0) : null;
  return (
    <p className="text-sm text-[var(--text-secondary)]">
      Assisted Hiring{' '}
      <Link
        href={ROUTES.SUPER_ADMIN.ASSISTED_HIRING_DETAIL(r.id)}
        className="text-primary font-medium hover:underline"
      >
        {r.reference ?? 'request'}
      </Link>
      {' · '}
      {r.status.toLowerCase().replace(/_/g, ' ')}
      {' · '}
      {delivered > 0 ? (
        <span className="font-medium text-amber-700">
          {delivered}
          {promised ? ` of ${promised} promised` : ''} profile{delivered === 1 ? '' : 's'} delivered
          {r.deliveryCount > 1 ? ` in ${r.deliveryCount} batches` : ''}
          {r.deliveredAt ? `, last ${fmt(r.deliveredAt)}` : ''}
        </span>
      ) : (
        'nothing delivered yet'
      )}
    </p>
  );
}

/** Per-row review state, so two rows can be open at once without interfering. */
interface ReviewDraft {
  notes: string;
  amountRupeesStr: string;
  speed: 'normal' | 'optimum';
  bypassWindow: boolean;
}

const EMPTY_DRAFT: ReviewDraft = {
  notes: '',
  amountRupeesStr: '',
  speed: 'normal',
  bypassWindow: false,
};

export default function SuperAdminRefundRequests() {
  const [items, setItems] = useState<AdminRefundRequestRow[]>([]);
  const [total, setTotal] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  // The filter and page live in the address, so a reload or coming back keeps them
  const [status, setStatus] = useUrlParam<RefundRequestStatus | ''>(
    'status',
    'PENDING',
    STATUS_VALUES,
  );
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 25);
  const [error, setError] = useState<string | null>(null);

  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ReviewDraft>(EMPTY_DRAFT);
  const [submitting, setSubmitting] = useState<'APPROVE' | 'REJECT' | null>(null);

  // Bumped after a review or a retry, so the queue loads again
  const [reload, setReload] = useState(0);
  // Loading until the queue for THIS filter and page arrives; the last one
  // stays on screen meanwhile
  const request = JSON.stringify([status, page, limit, reload]);
  const [loaded, setLoaded] = useState<string | null>(null);
  const loading = loaded !== request;

  useEffect(() => {
    let active = true;
    superAdminBillingService
      .listRefundRequests({
        status: status || undefined,
        page,
        limit,
      })
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setTotal(res.total ?? 0);
        setPendingCount(res.pendingCount ?? 0);
        setError(null);
      })
      .catch((err) => {
        if (active) setError((err as Error).message ?? 'Failed to load refund requests');
      })
      .finally(() => {
        if (active) setLoaded(request);
      });
    return () => {
      active = false;
    };
  }, [request, status, page, limit]);

  const requested = items.reduce((sum, r) => sum + r.amountPaise, 0);
  const outsideWindow = items.filter((r) => r.status === 'PENDING' && !r.withinWindow).length;

  function openReview(row: AdminRefundRequestRow) {
    setOpenId(row.id);
    setDraft({
      ...EMPTY_DRAFT,
      amountRupeesStr: String(row.amountPaise / 100),
      // Pre-tick the override for out-of-window rows so the reviewer sees the
      // decision they are making rather than hitting a validation wall.
      bypassWindow: !row.withinWindow,
    });
  }

  async function review(row: AdminRefundRequestRow, action: 'APPROVE' | 'REJECT') {
    setSubmitting(action);
    try {
      const rupees = Number(draft.amountRupeesStr);
      const amountPaise =
        action === 'APPROVE' && draft.amountRupeesStr.trim() !== '' && Number.isFinite(rupees)
          ? Math.round(rupees * 100)
          : undefined;

      const res = await superAdminBillingService.reviewRefundRequest(row.id, {
        action,
        reviewNotes: draft.notes.trim() || undefined,
        amountPaise,
        speed: action === 'APPROVE' ? draft.speed : undefined,
        bypassWindow: action === 'APPROVE' ? draft.bypassWindow : undefined,
      });
      showToast.success(
        action === 'APPROVE'
          ? `Refund initiated${res.razorpayRefundId ? ` (${res.razorpayRefundId})` : ''}`
          : 'Request declined — the customer has been notified',
      );
      setOpenId(null);
      setDraft(EMPTY_DRAFT);
      setReload((n) => n + 1);
    } catch (err) {
      showToast.error((err as unknown as ApiError)?.message ?? 'Review failed');
    } finally {
      setSubmitting(null);
    }
  }

  return (
    <DashboardLayout requiredRole={ROLE} requiredPermission="billing.refunds.view">
      <div className="space-y-6">
        <BillingNav active="refund-requests" />

        <PageHeader
          variant="admin"
          icon={Undo2}
          title="Refund requests"
          description={
            <>
              Customer-raised requests awaiting a decision. Approving initiates the Razorpay refund;
              nothing moves until you do.
            </>
          }
          badge={
            pendingCount > 0 ? (
              <Badge variant="warning">
                {pendingCount} pending {pendingCount === 1 ? 'request' : 'requests'}
              </Badge>
            ) : undefined
          }
          actions={
            <>
              <Link href="/super-admin/billing/refunds">
                <Button variant="outline" size="sm">
                  Processed refunds
                </Button>
              </Link>
            </>
          }
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Pending review"
            value={pendingCount}
            subtitle="The whole queue, whatever the filter"
            intent={pendingCount > 0 ? 'warning' : 'default'}
          />
          <MetricCard
            label="Requests"
            value={total.toLocaleString('en-IN')}
            subtitle={
              status
                ? (STATUS_OPTIONS.find((o) => o.value === status)?.label ?? 'Matching the filter')
                : 'All statuses'
            }
          />
          <MetricCard
            label="Asked for (this page)"
            value={formatPaise(requested)}
            subtitle="What these customers want back"
          />
          <MetricCard
            label="Outside the window (this page)"
            value={outsideWindow}
            subtitle="Pending, and approving needs the override"
            intent={outsideWindow > 0 ? 'negative' : 'default'}
          />
        </div>

        <Card padding="md">
          <AdminFilterBar
            filters={[
              {
                key: 'status',
                label: 'Status',
                value: status,
                options: [{ value: '', label: 'All statuses' }, ...STATUS_OPTIONS],
                onChange: (v) => {
                  setStatus(v as RefundRequestStatus | '');
                  setPage(1);
                },
              },
            ]}
          />
        </Card>

        {loading && (loaded === null || error) && (
          <Card padding="lg" className="flex items-center justify-center">
            <Spinner />
          </Card>
        )}
        {error && !loading && (
          <Card padding="lg">
            <p className="text-error text-sm" role="alert">
              {error}
            </p>
            <Button variant="outline" className="mt-3" onClick={() => setReload((n) => n + 1)}>
              Retry
            </Button>
          </Card>
        )}

        {loaded !== null && !error && (
          <div className={loading ? 'opacity-60 transition-opacity' : undefined}>
            {items.length === 0 ? (
              <Card padding="sm">
                <EmptyState
                  icon={CheckCircle2}
                  title={
                    status === 'PENDING'
                      ? 'No requests waiting on review.'
                      : 'No refund requests match this filter.'
                  }
                />
              </Card>
            ) : (
              <div className="space-y-3">
                {items.map((row) => {
                  const meta = STATUS_META[row.status];
                  const Icon = meta.icon;
                  const isOpen = openId === row.id;
                  return (
                    <Card key={row.id} padding="lg">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Icon
                              className="h-4 w-4 flex-none text-[var(--text-muted)]"
                              aria-hidden="true"
                            />
                            <span className="text-lg font-bold text-[var(--text)]">
                              {formatPaise(row.amountPaise)}
                            </span>
                            <Badge variant={meta.variant}>
                              {REFUND_REQUEST_STATUS_LABEL[row.status]}
                            </Badge>
                            {!row.withinWindow && <Badge variant="error">Outside {'window'}</Badge>}
                          </div>
                          <p className="text-sm text-[var(--text)]">
                            {row.order.plan.name}{' '}
                            <span className="text-[var(--text-muted)]">
                              · order {row.order.receiptNumber} ·{' '}
                              {formatPaise(row.order.totalPaise, row.order.currency)} paid{' '}
                              {row.order.paidAt ? fmt(row.order.paidAt) : '—'}
                            </span>
                          </p>
                          {row.order.assistedHiringRequest && (
                            <AssistedWork request={row.order.assistedHiringRequest} />
                          )}
                          <p className="text-sm text-[var(--text-muted)]">
                            {fullName(row.user)} · {row.user.email} · {row.user.role}
                          </p>
                          <p className="text-sm text-[var(--text-secondary)]">
                            &ldquo;{row.userReason}&rdquo;
                          </p>
                          <p className="text-xs text-[var(--text-muted)]">
                            Raised {fmt(row.createdAt)}
                            {row.reviewedAt
                              ? ` · reviewed ${fmt(row.reviewedAt)}${
                                  row.reviewedBy ? ` by ${fullName(row.reviewedBy)}` : ''
                                }`
                              : ''}
                          </p>
                          {row.reviewNotes && (
                            <p className="text-sm text-[var(--text)]">
                              <span className="text-[var(--text-muted)]">Reviewer note: </span>
                              {row.reviewNotes}
                            </p>
                          )}
                          {row.refund &&
                            (row.refund.status === 'FAILED' ? (
                              <p className="text-xs font-medium text-red-700">
                                Refund failed · {formatPaise(row.refund.amountPaise)} — the customer
                                was told billing will follow up.{' '}
                                {row.paymentId && (
                                  <Link
                                    href={`/super-admin/billing/transactions/${row.paymentId}`}
                                    className="underline"
                                  >
                                    Retry from the payment
                                  </Link>
                                )}
                              </p>
                            ) : (
                              <p className="text-xs text-[var(--text-muted)]">
                                Refund {row.refund.status.toLowerCase()} ·{' '}
                                {formatPaise(row.refund.amountPaise)}
                                {row.refund.processedAt ? ` on ${fmt(row.refund.processedAt)}` : ''}
                              </p>
                            ))}
                        </div>

                        <div className="flex flex-none flex-col items-end gap-2">
                          <Link
                            href={`/super-admin/billing/orders/${row.orderId}`}
                            className="text-primary inline-flex items-center gap-1 text-xs"
                          >
                            View order <ExternalLink className="h-3 w-3" />
                          </Link>
                          {row.status === 'PENDING' && !isOpen && (
                            <Can any={[PERM.BILLING_REFUNDS_APPROVE, PERM.BILLING_REFUNDS_REJECT]}>
                              <Button variant="primary" size="sm" onClick={() => openReview(row)}>
                                Review
                              </Button>
                            </Can>
                          )}
                        </div>
                      </div>

                      {isOpen && row.status === 'PENDING' && (
                        <div className="mt-5 space-y-4 border-t border-[var(--border)] pt-5">
                          {!row.withinWindow && (
                            <div className="flex items-start gap-2 rounded-lg border border-yellow-300 bg-yellow-50 p-3 text-sm text-yellow-900">
                              <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" />
                              <p>
                                This request arrived after the published refund window. Approving it
                                is a goodwill decision and is recorded as such in the audit log.
                              </p>
                            </div>
                          )}

                          {/* Approval settings, for those who may approve */}
                          <Can permission={PERM.BILLING_REFUNDS_APPROVE}>
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                              <div>
                                <label className="text-xs text-[var(--text-muted)]">
                                  Approve amount (₹) — max {row.amountPaise / 100}
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  max={row.amountPaise / 100}
                                  value={draft.amountRupeesStr}
                                  onChange={(e) =>
                                    setDraft({ ...draft, amountRupeesStr: e.target.value })
                                  }
                                  className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm"
                                />
                              </div>
                              <div>
                                <label className="text-xs text-[var(--text-muted)]">
                                  Refund speed
                                </label>
                                <Select
                                  value={draft.speed}
                                  onChange={(val) =>
                                    setDraft({ ...draft, speed: val as 'normal' | 'optimum' })
                                  }
                                  options={[
                                    { value: 'normal', label: 'normal (5-7 days, free)' },
                                    { value: 'optimum', label: 'optimum (instant, fees apply)' },
                                  ]}
                                  clearable={false}
                                  className="mt-1 w-full"
                                />
                              </div>
                              <label className="flex items-end gap-2 pb-2 text-sm">
                                <input
                                  type="checkbox"
                                  checked={draft.bypassWindow}
                                  onChange={(e) =>
                                    setDraft({ ...draft, bypassWindow: e.target.checked })
                                  }
                                />
                                <span>Goodwill override (outside window)</span>
                              </label>
                            </div>
                          </Can>

                          <Textarea
                            label="Note to the customer"
                            rows={3}
                            maxLength={1000}
                            showCount
                            value={draft.notes}
                            onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                            placeholder="Shown to the customer on the decision — required in practice for a decline."
                          />

                          <div className="flex flex-wrap gap-2">
                            <Can permission={PERM.BILLING_REFUNDS_APPROVE}>
                              <Button
                                variant="primary"
                                onClick={() => void review(row, 'APPROVE')}
                                isLoading={submitting === 'APPROVE'}
                                disabled={submitting !== null}
                              >
                                Approve &amp; refund
                              </Button>
                            </Can>
                            <Can permission={PERM.BILLING_REFUNDS_REJECT}>
                              <Button
                                variant="outline"
                                onClick={() => void review(row, 'REJECT')}
                                isLoading={submitting === 'REJECT'}
                                disabled={submitting !== null}
                              >
                                Decline
                              </Button>
                            </Can>
                            <Button
                              variant="ghost"
                              onClick={() => {
                                setOpenId(null);
                                setDraft(EMPTY_DRAFT);
                              }}
                              disabled={submitting !== null}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            )}

            {total > 0 && (
              <div className="mt-4">
                <Pagination
                  page={page}
                  pageSize={limit}
                  onPageSizeChange={(size) => {
                    setLimit(size);
                    setPage(1);
                  }}
                  total={total}
                  onChange={(next) => setPage(next)}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
