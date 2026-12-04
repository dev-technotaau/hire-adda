'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, RefreshCw, RotateCcw } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import Select from '@/components/ui/Select';
import BillingNav from '@/components/super-admin/billing/BillingNav';
import AdminFilterBar from '@/components/super-admin/billing/AdminFilterBar';
import EmptyState from '@/components/super-admin/billing/EmptyState';
import MetricCard from '@/components/super-admin/billing/MetricCard';
import Pagination from '@/components/super-admin/billing/Pagination';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import {
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import {
  superAdminBillingService,
  type AdminRefundRow,
} from '@/services/super-admin-billing.service';
import { showToast } from '@/components/ui/Toast';
import { formatPaise } from '@/types/billing';

// Admins reach this page when granted 'billing.refunds.view'. The role gate must admit
// ADMIN or DashboardLayout redirects them to '/' before the permission
// gate ever runs.
const ROLE = ['ADMIN', 'SUPER_ADMIN'];

const REASONS = [
  'USER_REQUESTED',
  'ADMIN_INITIATED',
  'FRAUD',
  'DUPLICATE',
  'CHARGEBACK',
  'ERROR_CORRECTION',
  'GOODWILL',
];
const STATUS_TONE: Record<AdminRefundRow['status'], string> = {
  PENDING: 'bg-yellow-100 text-yellow-900',
  PROCESSED: 'bg-green-100 text-green-900',
  FAILED: 'bg-red-100 text-red-900',
  CANCELLED: 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
};

export default function SuperAdminRefunds() {
  const [items, setItems] = useState<AdminRefundRow[]>([]);
  // Search, filter, sort and page live in the address (the search after a
  // 350ms pause), so a reload or coming back finds the list as it was left
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 100);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // Status filter — the backend has always accepted `status`; the UI never
  // sent it, so PENDING refunds could not be isolated.
  const [status, setStatus] = useUrlParam<AdminRefundRow['status'] | ''>('status', '', [
    '',
    'PENDING',
    'PROCESSED',
    'FAILED',
    'CANCELLED',
  ]);
  const [search, setSearch, debounced] = useUrlSearch('q', { delay: 350 });
  const [sort, setSort] = useUrlServerSort();
  const [showInitiate, setShowInitiate] = useState(false);
  const [initiating, setInitiating] = useState(false);
  const [form, setForm] = useState({
    razorpayPaymentId: '',
    amountPaiseStr: '',
    reason: 'USER_REQUESTED',
    notes: '',
    speed: 'normal' as 'normal' | 'optimum',
    bypassWindow: false,
  });

  // Bumped after a refund is initiated, so the list loads again
  const [reload, setReload] = useState(0);
  const q = debounced.trim();
  // Loading until the list for THIS search, filter, sort and page arrives;
  // the last list stays on screen meanwhile
  const request = JSON.stringify([status, q, page, limit, sort, reload]);
  const [loaded, setLoaded] = useState<string | null>(null);
  const loading = loaded !== request;

  useEffect(() => {
    let active = true;
    superAdminBillingService
      .listRefundsAdmin({
        status: status || undefined,
        search: q || undefined,
        page,
        limit,
        ...sortParams(sort),
      })
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setTotal(res.total ?? 0);
        setError(null);
      })
      .catch((err) => {
        if (active) setError((err as Error).message ?? 'Failed to load refunds');
      })
      .finally(() => {
        if (active) setLoaded(request);
      });
    return () => {
      active = false;
    };
  }, [request, status, q, page, limit, sort]);

  const filtered = Boolean(q || status);
  const refunded = items
    .filter((r) => r.status === 'PROCESSED')
    .reduce((sum, r) => sum + r.amountPaise, 0);
  const pending = items.filter((r) => r.status === 'PENDING').length;
  const failed = items.filter((r) => r.status === 'FAILED').length;

  const columns: DataTableColumn<AdminRefundRow>[] = [
    {
      id: 'refund',
      header: 'Refund id',
      sortKey: 'razorpayRefundId',
      value: (r) => r.razorpayRefundId,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 font-mono text-xs',
      cell: (r) => (
        // The refund detail page was only reachable from order / settlement /
        // user pages: link it from the list too
        <Link
          href={`/super-admin/billing/refunds/${r.id}`}
          className="text-primary hover:underline"
        >
          {r.razorpayRefundId}
        </Link>
      ),
    },
    {
      id: 'payment',
      header: 'Payment',
      sortKey: 'payment',
      value: (r) => r.payment?.razorpayPaymentId ?? r.paymentId,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 font-mono text-xs',
      cell: (r) => (
        <Link
          href={`/super-admin/billing/transactions/${r.paymentId}`}
          className="text-[var(--text-secondary)] hover:text-blue-600 hover:underline"
        >
          {r.payment?.razorpayPaymentId ?? r.paymentId}
        </Link>
      ),
    },
    {
      id: 'order',
      header: 'Order',
      defaultHidden: true,
      value: (r) => r.order?.receiptNumber,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 font-mono text-xs',
      cell: (r) =>
        r.order?.receiptNumber ? (
          <Link
            href={`/super-admin/billing/orders/${r.orderId}`}
            className="text-[var(--text-secondary)] hover:text-blue-600 hover:underline"
          >
            {r.order.receiptNumber}
          </Link>
        ) : (
          '—'
        ),
    },
    {
      id: 'reason',
      header: 'Reason',
      type: 'enum',
      sortKey: 'reason',
      value: (r) => r.reason.replace(/_/g, ' ').toLowerCase(),
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 text-xs',
      cell: (r) => r.reason.replace(/_/g, ' ').toLowerCase(),
    },
    {
      id: 'amount',
      header: 'Amount',
      type: 'number',
      sortKey: 'amountPaise',
      value: (r) => r.amountPaise / 100,
      headerClassName: 'py-2 text-right',
      cellClassName: 'py-2.5 text-right font-semibold',
      cell: (r) => formatPaise(r.amountPaise),
    },
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      sortKey: 'status',
      value: (r) => r.status.toLowerCase(),
      headerClassName: 'py-2',
      cellClassName: 'py-2.5',
      cell: (r) => (
        <span
          className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_TONE[r.status]}`}
        >
          {r.status.toLowerCase()}
        </span>
      ),
    },
    {
      id: 'notes',
      header: 'Notes',
      defaultHidden: true,
      value: (r) => r.notes,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 text-xs text-[var(--text-secondary)]',
      cell: (r) => r.notes ?? '—',
    },
    {
      id: 'created',
      header: 'Created',
      type: 'date',
      sortKey: 'createdAt',
      value: (r) => r.createdAt,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 text-xs text-[var(--text-muted)]',
      cell: (r) => new Date(r.createdAt).toLocaleString('en-IN'),
    },
    {
      id: 'view',
      header: '',
      label: 'View',
      pin: 'end',
      headerClassName: 'py-2',
      cellClassName: 'py-2.5',
      cell: (r) => (
        <Link
          href={`/super-admin/billing/refunds/${r.id}`}
          className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
        >
          View <ExternalLink size={12} aria-hidden="true" />
        </Link>
      ),
    },
  ];

  async function initiate() {
    setInitiating(true);
    try {
      await superAdminBillingService.initiateRefund({
        razorpayPaymentId: form.razorpayPaymentId.trim() || undefined,
        amountPaise: form.amountPaiseStr ? parseInt(form.amountPaiseStr, 10) : undefined,
        reason: form.reason,
        notes: form.notes || undefined,
        speed: form.speed,
        bypassWindow: form.bypassWindow,
      });
      setShowInitiate(false);
      setForm({
        razorpayPaymentId: '',
        amountPaiseStr: '',
        reason: 'USER_REQUESTED',
        notes: '',
        speed: 'normal',
        bypassWindow: false,
      });
      setReload((n) => n + 1);
    } catch (err) {
      showToast.error((err as Error).message ?? 'Refund initiation failed');
    } finally {
      setInitiating(false);
    }
  }

  return (
    <DashboardLayout requiredRole={ROLE} requiredPermission="billing.refunds.view">
      <div className="space-y-6">
        <BillingNav active="refunds" />
        <PageHeader
          variant="admin"
          icon={RotateCcw}
          title="Refunds"
          description={
            <>
              Money already sent back. Customer-raised requests awaiting a decision live in the
              refund request queue.
            </>
          }
          actions={
            <>
              <Link href="/super-admin/billing/refund-requests">
                <Button variant="outline">Refund requests</Button>
              </Link>
              <Button variant="primary" onClick={() => setShowInitiate(true)}>
                <RefreshCw className="mr-2 h-4 w-4" /> Initiate refund
              </Button>
            </>
          }
        />

        {showInitiate && (
          <Card padding="lg">
            <h2 className="mb-4 text-lg font-semibold text-[var(--text)]">Initiate refund</h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="text-xs text-[var(--text-muted)]">Razorpay payment id</label>
                <input
                  type="text"
                  value={form.razorpayPaymentId}
                  onChange={(e) => setForm({ ...form, razorpayPaymentId: e.target.value })}
                  placeholder="pay_XXXXXXXXXXXX"
                  className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs text-[var(--text-muted)]">
                  Amount (paise) — leave empty for full
                </label>
                <input
                  type="number"
                  value={form.amountPaiseStr}
                  onChange={(e) => setForm({ ...form, amountPaiseStr: e.target.value })}
                  placeholder="49900 = ₹499"
                  className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs text-[var(--text-muted)]">Reason</label>
                <Select
                  value={form.reason}
                  onChange={(val) => setForm({ ...form, reason: val })}
                  options={REASONS.map((r) => ({
                    value: r,
                    label: r.replace(/_/g, ' ').toLowerCase(),
                  }))}
                  clearable={false}
                  className="mt-1 w-full"
                />
              </div>
              <div>
                <label className="text-xs text-[var(--text-muted)]">Speed</label>
                <Select
                  value={form.speed}
                  onChange={(val) => setForm({ ...form, speed: val as 'normal' | 'optimum' })}
                  options={[
                    { value: 'normal', label: 'normal (3-5 days, free)' },
                    { value: 'optimum', label: 'optimum (instant, fees apply)' },
                  ]}
                  clearable={false}
                  className="mt-1 w-full"
                />
              </div>
              <div className="md:col-span-2">
                <label className="text-xs text-[var(--text-muted)]">Notes</label>
                <textarea
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  rows={2}
                  className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-sm md:col-span-2">
                <input
                  type="checkbox"
                  checked={form.bypassWindow}
                  onChange={(e) => setForm({ ...form, bypassWindow: e.target.checked })}
                />
                <span>Bypass refund window (super-admin only)</span>
              </label>
            </div>
            <div className="mt-4 flex gap-2">
              <Button
                variant="primary"
                onClick={() => void initiate()}
                isLoading={initiating}
                disabled={!form.razorpayPaymentId.trim()}
              >
                Initiate
              </Button>
              <Button variant="outline" onClick={() => setShowInitiate(false)}>
                Cancel
              </Button>
            </div>
          </Card>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Refunds"
            value={total.toLocaleString('en-IN')}
            subtitle={filtered ? 'Matching the filters' : 'All refunds'}
          />
          <MetricCard
            label="Refunded (this page)"
            value={formatPaise(refunded)}
            subtitle="Processed, back with the customer"
          />
          <MetricCard
            label="Pending (this page)"
            value={pending}
            subtitle="Sent to Razorpay, not processed yet"
            intent={pending > 0 ? 'warning' : 'default'}
          />
          <MetricCard
            label="Failed (this page)"
            value={failed}
            subtitle="Open one to retry or follow up"
            intent={failed > 0 ? 'negative' : 'default'}
          />
        </div>

        <Card padding="md">
          <AdminFilterBar
            search={{
              value: search,
              onChange: (v) => {
                setSearch(v);
                setPage(1);
              },
              placeholder: 'Search refund, payment or receipt',
            }}
            filters={[
              {
                key: 'status',
                label: 'Status',
                value: status,
                options: [
                  { value: '', label: 'All statuses' },
                  { value: 'PENDING', label: 'Pending' },
                  { value: 'PROCESSED', label: 'Processed' },
                  { value: 'FAILED', label: 'Failed' },
                  { value: 'CANCELLED', label: 'Cancelled' },
                ],
                onChange: (v) => {
                  setStatus(v as AdminRefundRow['status'] | '');
                  setPage(1);
                },
              },
            ]}
          />

          <div className="mt-4">
            <DataTable
              id="sa-billing-refunds"
              mode="server"
              data={items}
              columns={columns}
              rowKey={(r) => r.id}
              serverSort={{
                value: sort,
                onChange: (next) => {
                  setSort(next);
                  setPage(1);
                },
              }}
              exportCsv="refunds"
              headClassName="border-b border-[var(--border)] text-left text-xs text-[var(--text-muted)] uppercase"
              rowClassName="border-b border-[var(--border)] last:border-0 hover:bg-[var(--bg-secondary)]"
              bodyState={
                loading && loaded === null ? (
                  <div className="py-12 text-center">
                    <Spinner />
                  </div>
                ) : error ? (
                  <div className="text-error py-8 text-center text-sm" role="alert">
                    {error}
                  </div>
                ) : !loading && items.length === 0 ? (
                  <div className="py-2">
                    <EmptyState
                      icon={RotateCcw}
                      title={filtered ? 'No refunds match the search.' : 'No refunds yet.'}
                      description={filtered ? 'Try clearing the search or the status.' : undefined}
                    />
                  </div>
                ) : null
              }
            />
          </div>

          {!error && total > 0 ? (
            <div className={loading ? 'mt-4 opacity-60' : 'mt-4'}>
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
          ) : null}
        </Card>
      </div>
    </DashboardLayout>
  );
}
