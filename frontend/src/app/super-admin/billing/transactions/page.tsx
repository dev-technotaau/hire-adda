'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, XCircle, Clock, RefreshCw, Receipt, ExternalLink } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import Card from '@/components/ui/Card';
import Spinner from '@/components/ui/Spinner';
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
  type AdminPaymentRow,
  type PaymentStatus,
  type PaymentMethod,
} from '@/services/super-admin-billing.service';
import { formatPaise } from '@/types/billing';

// Admins reach this page when granted 'billing.transactions.view'. The role gate must admit
// ADMIN or DashboardLayout redirects them to '/' before the permission
// gate ever runs.
const ROLE = ['ADMIN', 'SUPER_ADMIN'];

const STATUS_TONE: Record<PaymentStatus, string> = {
  CREATED: 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
  AUTHORIZED: 'bg-yellow-100 text-yellow-900',
  CAPTURED: 'bg-green-100 text-green-900',
  FAILED: 'bg-red-100 text-red-900',
  REFUNDED: 'bg-blue-100 text-blue-900',
  PARTIALLY_REFUNDED: 'bg-blue-100 text-blue-900',
};

const METHODS: PaymentMethod[] = [
  'CARD',
  'UPI',
  'NETBANKING',
  'WALLET',
  'EMI',
  'PAYLATER',
  'BANK_TRANSFER',
  'INTERNATIONAL',
  'UNKNOWN',
];
const STATUSES: PaymentStatus[] = [
  'CREATED',
  'AUTHORIZED',
  'CAPTURED',
  'FAILED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
];

export default function SuperAdminTransactions() {
  const [data, setData] = useState<{
    items: AdminPaymentRow[];
    total: number;
    page: number;
    limit: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Search, filters, sort and page live in the address (the search after a
  // 350ms pause), so a reload or coming back finds the list as it was left
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 50);
  const [status, setStatus] = useUrlParam<PaymentStatus | ''>('status', '', ['', ...STATUSES]);
  const [method, setMethod] = useUrlParam<PaymentMethod | ''>('method', '', ['', ...METHODS]);
  const [search, setSearch, debounced] = useUrlSearch('q', { delay: 350 });
  const [sort, setSort] = useUrlServerSort();
  const q = debounced.trim();
  // Loading until the list for THIS search, filters, sort and page arrives;
  // the last list stays on screen meanwhile
  const request = JSON.stringify([page, limit, status, method, q, sort]);
  const [loaded, setLoaded] = useState<string | null>(null);
  const loading = loaded !== request;

  useEffect(() => {
    let active = true;
    superAdminBillingService
      .listTransactions({
        page,
        limit,
        status: (status || undefined) as PaymentStatus | undefined,
        method: (method || undefined) as PaymentMethod | undefined,
        search: q || undefined,
        ...sortParams(sort),
      })
      .then((res) => {
        if (!active) return;
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err?.message ?? 'Failed to load transactions');
      })
      .finally(() => {
        if (active) setLoaded(request);
      });
    return () => {
      active = false;
    };
  }, [request, page, limit, status, method, q, sort]);

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const filtered = Boolean(q || status || method);
  // Totals for the rows on screen (rupee rows; a payment in another currency
  // is counted, not added)
  const captured = items
    .filter((p) => p.currency === 'INR')
    .reduce((sum, p) => sum + (p.capturedPaise ?? 0), 0);
  const failed = items.filter((p) => p.status === 'FAILED').length;
  const refunded = items.filter(
    (p) => p.status === 'REFUNDED' || p.status === 'PARTIALLY_REFUNDED',
  ).length;

  const columns: DataTableColumn<AdminPaymentRow>[] = [
    {
      id: 'payment',
      header: 'Payment',
      sortKey: 'razorpayPaymentId',
      value: (p) => p.razorpayPaymentId,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 font-mono text-xs',
      cell: (p) => (
        <Link
          href={`/super-admin/billing/transactions/${p.id}`}
          className="text-[var(--text)] hover:text-blue-600 hover:underline"
        >
          {p.razorpayPaymentId}
        </Link>
      ),
    },
    {
      id: 'order',
      header: 'Order',
      sortKey: 'receipt',
      value: (p) => p.order?.receiptNumber,
      exportValue: (p) =>
        [p.order?.receiptNumber, p.order?.plan?.code].filter(Boolean).join(' ') || null,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 text-xs',
      cell: (p) => (
        <>
          {p.order?.receiptNumber ?? '—'}
          {p.order?.plan && (
            <span className="ml-2 text-[var(--text-muted)]">{p.order.plan.code}</span>
          )}
        </>
      ),
    },
    {
      id: 'user',
      header: 'User',
      sortKey: 'userEmail',
      value: (p) => p.user?.email,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 text-xs',
      cell: (p) => p.user?.email ?? '—',
    },
    {
      id: 'method',
      header: 'Method',
      type: 'enum',
      sortKey: 'method',
      value: (p) => p.method.toLowerCase(),
      headerClassName: 'py-2',
      cellClassName: 'py-2.5',
      cell: (p) => (
        <>
          {p.method.toLowerCase()}
          {p.cardLast4 && (
            <span className="ml-1 text-xs text-[var(--text-muted)]">••{p.cardLast4}</span>
          )}
          {p.vpa && <span className="ml-1 text-xs text-[var(--text-muted)]">{p.vpa}</span>}
        </>
      ),
    },
    {
      id: 'amount',
      header: 'Amount',
      type: 'number',
      sortKey: 'amountPaise',
      value: (p) => p.amountPaise / 100,
      headerClassName: 'py-2 text-right',
      cellClassName: 'py-2.5 text-right font-semibold',
      cell: (p) => formatPaise(p.amountPaise, p.currency),
    },
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      sortKey: 'status',
      value: (p) => p.status.toLowerCase(),
      headerClassName: 'py-2',
      cellClassName: 'py-2.5',
      cell: (p) => (
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_TONE[p.status]}`}
        >
          {p.status === 'CAPTURED' ? (
            <CheckCircle2 className="h-3 w-3" />
          ) : p.status === 'FAILED' ? (
            <XCircle className="h-3 w-3" />
          ) : p.status === 'REFUNDED' ? (
            <RefreshCw className="h-3 w-3" />
          ) : (
            <Clock className="h-3 w-3" />
          )}
          {p.status.toLowerCase()}
        </span>
      ),
    },
    {
      id: 'created',
      header: 'Created',
      type: 'date',
      sortKey: 'createdAt',
      value: (p) => p.createdAt,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 text-xs text-[var(--text-muted)]',
      cell: (p) => new Date(p.createdAt).toLocaleString('en-IN'),
    },
    {
      id: 'captured',
      header: 'Captured',
      type: 'date',
      sortKey: 'capturedAt',
      defaultHidden: true,
      value: (p) => p.capturedAt,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 text-xs text-[var(--text-muted)]',
      cell: (p) => (p.capturedAt ? new Date(p.capturedAt).toLocaleString('en-IN') : '—'),
    },
    {
      id: 'error',
      header: 'Error',
      defaultHidden: true,
      value: (p) => p.errorDescription ?? p.errorCode,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 text-xs text-red-600',
      cell: (p) => p.errorDescription ?? p.errorCode ?? '—',
    },
    {
      id: 'view',
      header: '',
      label: 'View',
      pin: 'end',
      headerClassName: 'py-2',
      cellClassName: 'py-2.5',
      cell: (p) => (
        <Link
          href={`/super-admin/billing/transactions/${p.id}`}
          className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
        >
          View <ExternalLink size={12} aria-hidden="true" />
        </Link>
      ),
    },
  ];

  return (
    <DashboardLayout requiredRole={ROLE} requiredPermission="billing.transactions.view">
      <div className="space-y-6">
        <BillingNav active="transactions" />
        <PageHeader
          variant="admin"
          icon={Receipt}
          title="Transactions"
          description="Every payment Razorpay recorded on Hire Adda: amount, method and status, the order it paid for, and why a failed one failed."
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Payments"
            value={total.toLocaleString('en-IN')}
            subtitle={filtered ? 'Matching the filters' : 'All payments'}
          />
          <MetricCard
            label="Captured (this page)"
            value={formatPaise(captured)}
            subtitle="Money taken, in rupees"
            intent="positive"
          />
          <MetricCard
            label="Failed (this page)"
            value={failed}
            subtitle="Open one to see why"
            intent={failed > 0 ? 'negative' : 'default'}
          />
          <MetricCard label="Refunded (this page)" value={refunded} subtitle="In full or in part" />
        </div>

        <Card padding="md">
          <AdminFilterBar
            search={{
              value: search,
              onChange: (v) => {
                setSearch(v);
                setPage(1);
              },
              placeholder: 'Razorpay payment id or order receipt',
            }}
            filters={[
              {
                key: 'status',
                label: 'Status',
                value: status,
                options: [
                  { value: '', label: 'All' },
                  ...STATUSES.map((s) => ({ value: s, label: s.toLowerCase() })),
                ],
                onChange: (v) => {
                  setStatus(v as PaymentStatus | '');
                  setPage(1);
                },
              },
              {
                key: 'method',
                label: 'Method',
                value: method,
                options: [
                  { value: '', label: 'All' },
                  ...METHODS.map((m) => ({ value: m, label: m.toLowerCase() })),
                ],
                onChange: (v) => {
                  setMethod(v as PaymentMethod | '');
                  setPage(1);
                },
              },
            ]}
          />

          <div className="mt-4">
            <DataTable
              id="sa-billing-transactions"
              mode="server"
              data={items}
              columns={columns}
              rowKey={(p) => p.id}
              serverSort={{
                value: sort,
                onChange: (next) => {
                  setSort(next);
                  setPage(1);
                },
              }}
              exportCsv="transactions"
              tableClassName="w-full min-w-[960px] text-sm"
              headClassName="border-b border-[var(--border)] text-left text-xs text-[var(--text-muted)] uppercase"
              rowClassName="border-b border-[var(--border)] last:border-0 hover:bg-[var(--bg-secondary)]"
              bodyState={
                loading && !data ? (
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
                      icon={Receipt}
                      title={
                        filtered ? 'No transactions match these filters.' : 'No transactions yet'
                      }
                      description={filtered ? 'Try clearing the search or a filter.' : undefined}
                    />
                  </div>
                ) : null
              }
            />
          </div>

          {!error && total > 0 ? (
            <div className={loading ? 'mt-3 opacity-60' : 'mt-3'}>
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
