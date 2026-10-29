'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, XCircle, Clock, RefreshCw } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Spinner from '@/components/ui/Spinner';
import Select from '@/components/ui/Select';
import Pagination from '@/components/ui/Pagination';
import BillingNav from '@/components/super-admin/billing/BillingNav';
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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Search, filters, sort and page live in the address, so a reload or coming
  // back finds the list as it was left
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 50);
  const [status, setStatus] = useUrlParam<PaymentStatus | ''>('status', '', ['', ...STATUSES]);
  const [method, setMethod] = useUrlParam<PaymentMethod | ''>('method', '', ['', ...METHODS]);
  const [search, setSearch] = useUrlSearch('q');
  const [sort, setSort] = useUrlServerSort();

  useEffect(() => {
    let active = true;
    superAdminBillingService
      .listTransactions({
        page,
        limit,
        status: (status || undefined) as PaymentStatus | undefined,
        method: (method || undefined) as PaymentMethod | undefined,
        search: search.trim() || undefined,
        ...sortParams(sort),
      })
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err?.message ?? 'Failed to load transactions');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, limit, status, method, search, sort]);

  const columns: DataTableColumn<AdminPaymentRow>[] = [
    {
      id: 'payment',
      header: 'Payment',
      sortKey: 'razorpayPaymentId',
      value: (p) => p.razorpayPaymentId,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 font-mono text-xs',
      cell: (p) => p.razorpayPaymentId,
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
  ];

  return (
    <DashboardLayout requiredRole={ROLE} requiredPermission="billing.transactions.view">
      <div className="mx-auto max-w-7xl px-6 py-8">
        <BillingNav active="transactions" />
        <h1 className="mt-6 mb-4 text-3xl font-bold text-[var(--text)]">Transactions</h1>

        <Card padding="md">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[180px] flex-1">
              <label className="text-xs text-[var(--text-muted)]">Search</label>
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Razorpay payment id or order receipt"
                className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs text-[var(--text-muted)]">Status</label>
              <Select
                value={status}
                onChange={(val) => {
                  setStatus(val as PaymentStatus | '');
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'All' },
                  ...STATUSES.map((s) => ({ value: s, label: s.toLowerCase() })),
                ]}
                clearable={false}
                size="sm"
                className="mt-1 w-44"
              />
            </div>
            <div>
              <label className="text-xs text-[var(--text-muted)]">Method</label>
              <Select
                value={method}
                onChange={(val) => {
                  setMethod(val as PaymentMethod | '');
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'All' },
                  ...METHODS.map((m) => ({ value: m, label: m.toLowerCase() })),
                ]}
                clearable={false}
                size="sm"
                className="mt-1 w-44"
              />
            </div>
          </div>
        </Card>

        {loading && (
          <Card padding="lg" className="mt-4 flex items-center justify-center">
            <Spinner />
          </Card>
        )}
        {error && (
          <Card padding="lg" className="mt-4">
            <p className="text-sm text-[var(--error)]">{error}</p>
          </Card>
        )}
        {!loading && !error && data && (
          <Card padding="md" className="mt-4">
            <DataTable
              id="sa-billing-transactions"
              mode="server"
              data={data.items}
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
              headClassName="border-b border-[var(--border)] text-left text-xs text-[var(--text-muted)] uppercase"
              rowClassName="border-b border-[var(--border)] last:border-0"
              emptyText="No transactions match these filters."
            />
            <Pagination
              currentPage={page}
              totalPages={Math.ceil(data.total / limit)}
              onPageChange={setPage}
              totalItems={data.total}
              pageSize={limit}
              onPageSizeChange={(s) => {
                setLimit(s);
                setPage(1);
              }}
              className="mt-4"
            />
          </Card>
        )}
      </div>
    </DashboardLayout>
  );
}
