'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Download, ExternalLink, FileText, Receipt } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Spinner from '@/components/ui/Spinner';
import BillingNav from '@/components/super-admin/billing/BillingNav';
import StatusBadge from '@/components/super-admin/billing/StatusBadge';
import EmptyState from '@/components/super-admin/billing/EmptyState';
import Pagination from '@/components/super-admin/billing/Pagination';
import AdminFilterBar from '@/components/super-admin/billing/AdminFilterBar';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import {
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { superAdminBillingService } from '@/services/super-admin-billing.service';
import { formatPaise } from '@/types/billing';
import type { OrderStatus } from '@/types/order';

const STATUS_OPTIONS: Array<{ label: string; value: OrderStatus | '' }> = [
  { label: 'All statuses', value: '' },
  { label: 'Created', value: 'CREATED' },
  { label: 'Attempted', value: 'ATTEMPTED' },
  { label: 'Paid', value: 'PAID' },
  { label: 'Failed', value: 'FAILED' },
  { label: 'Cancelled', value: 'CANCELLED' },
  { label: 'Expired', value: 'EXPIRED' },
  { label: 'Refund pending', value: 'REFUND_PENDING' },
  { label: 'Refunded', value: 'REFUNDED' },
  { label: 'Partially refunded', value: 'PARTIALLY_REFUNDED' },
  { label: 'Disputed', value: 'DISPUTED' },
  { label: 'Fraud flagged', value: 'FRAUD_FLAGGED' },
];
const STATUS_VALUES = STATUS_OPTIONS.map((o) => o.value);

const PAGE_SIZE = 50;

interface AdminOrderRow {
  id: string;
  receiptNumber: string | null;
  razorpayOrderId: string | null;
  status: OrderStatus;
  totalPaise: number;
  currency: string;
  fraudScore: number | null;
  createdAt: string;
  paidAt: string | null;
  plan?: { code?: string; name?: string };
  user?: { id: string; email?: string; firstName?: string | null; lastName?: string | null };
}

export default function SuperAdminOrdersPage() {
  const [items, setItems] = useState<AdminOrderRow[]>([]);
  const [total, setTotal] = useState(0);
  // Search, filter, sort and page live in the address (the search after a
  // 350ms pause), so a reload or coming back finds the list as it was left
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', PAGE_SIZE);
  const [status, setStatus] = useUrlParam<OrderStatus | ''>('status', '', STATUS_VALUES);
  const [search, setSearch, debounced] = useUrlSearch('q', { delay: 350 });
  const [sort, setSort] = useUrlServerSort();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);
    superAdminBillingService
      .listOrders({
        page,
        limit: pageSize,
        status: status || undefined,
        search: debounced.trim() || undefined,
        ...sortParams(sort),
      })
      .then((res) => {
        if (!active) return;
        setItems(res.items as unknown as AdminOrderRow[]);
        setTotal(res.total);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load orders');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, pageSize, status, debounced, sort]);

  const exportCsv = useMemo(() => {
    const rows = [
      [
        'Receipt',
        'Razorpay ID',
        'User Email',
        'Plan',
        'Status',
        'Total',
        'Currency',
        'Created',
        'Paid',
      ],
      ...items.map((o) => [
        o.receiptNumber ?? o.id.slice(-8),
        o.razorpayOrderId ?? '',
        o.user?.email ?? '',
        o.plan?.name ?? '',
        o.status,
        (o.totalPaise / 100).toFixed(2),
        o.currency,
        o.createdAt,
        o.paidAt ?? '',
      ]),
    ];
    return rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  }, [items]);

  const downloadCsv = () => {
    const blob = new Blob([exportCsv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `orders-page-${page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const th = 'py-2.5 pr-3';
  const columns: DataTableColumn<AdminOrderRow>[] = [
    {
      id: 'receipt',
      header: 'Receipt',
      sortKey: 'receiptNumber',
      value: (o) => o.receiptNumber ?? o.id.slice(-8),
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 font-mono text-xs',
      cell: (o) => (
        <Link
          href={`/super-admin/billing/orders/${o.id}`}
          className="text-[var(--text)] hover:text-blue-600 hover:underline"
        >
          {o.receiptNumber ?? o.id.slice(-8)}
        </Link>
      ),
    },
    {
      id: 'razorpayOrderId',
      header: 'Razorpay ID',
      defaultHidden: true,
      value: (o) => o.razorpayOrderId,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 font-mono text-xs text-[var(--text-secondary)]',
      cell: (o) => o.razorpayOrderId ?? '—',
    },
    {
      id: 'user',
      header: 'User',
      sortKey: 'userEmail',
      value: (o) => o.user?.email,
      headerClassName: th,
      cellClassName: th,
      cell: (o) => (
        <>
          <p className="truncate text-[var(--text)]">{o.user?.email ?? '—'}</p>
          {(o.user?.firstName || o.user?.lastName) && (
            <p className="text-xs text-[var(--text-secondary)]">
              {`${o.user.firstName ?? ''} ${o.user.lastName ?? ''}`.trim()}
            </p>
          )}
        </>
      ),
    },
    {
      id: 'plan',
      header: 'Plan',
      sortKey: 'plan',
      value: (o) => o.plan?.name,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-[var(--text)]',
      cell: (o) => o.plan?.name ?? '—',
    },
    {
      id: 'amount',
      header: 'Amount',
      type: 'number',
      sortKey: 'totalPaise',
      value: (o) => o.totalPaise,
      headerClassName: 'py-2.5 pr-3 text-right',
      cellClassName: 'py-2.5 pr-3 text-right font-semibold text-[var(--text)]',
      cell: (o) => formatPaise(o.totalPaise, o.currency),
    },
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      sortKey: 'status',
      value: (o) => o.status,
      headerClassName: th,
      cellClassName: th,
      cell: (o) => <StatusBadge status={o.status} pretty />,
    },
    {
      id: 'fraud',
      header: 'Fraud',
      type: 'number',
      sortKey: 'fraudScore',
      value: (o) => o.fraudScore ?? 0,
      headerClassName: th,
      cellClassName: th,
      cell: (o) =>
        (o.fraudScore ?? 0) > 0 ? (
          <StatusBadge
            status={`Score ${o.fraudScore}`}
            tone={(o.fraudScore ?? 0) >= 5 ? 'danger' : 'warning'}
          />
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
    {
      id: 'created',
      header: 'Created',
      type: 'date',
      sortKey: 'createdAt',
      value: (o) => o.createdAt,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs text-[var(--text-secondary)]',
      cell: (o) => new Date(o.createdAt).toLocaleString('en-IN'),
    },
    {
      id: 'paid',
      header: 'Paid',
      type: 'date',
      sortKey: 'paidAt',
      defaultHidden: true,
      value: (o) => o.paidAt,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs text-[var(--text-secondary)]',
      cell: (o) => (o.paidAt ? new Date(o.paidAt).toLocaleString('en-IN') : '—'),
    },
    {
      id: 'view',
      header: '',
      label: 'View',
      pin: 'end',
      headerClassName: th,
      cellClassName: th,
      cell: (o) => (
        <Link
          href={`/super-admin/billing/orders/${o.id}`}
          className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
        >
          View <ExternalLink size={12} />
        </Link>
      ),
    },
  ];

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission="billing.orders.view"
    >
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
        <BillingNav active="orders" />

        <header className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text)] sm:text-3xl">Orders</h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Every Razorpay order placed on Hire Adda — search by receipt, Razorpay ID, or user
              email.
            </p>
          </div>
          <button
            type="button"
            onClick={downloadCsv}
            disabled={items.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-sm font-medium text-[var(--text)] hover:bg-[var(--bg-secondary)] disabled:opacity-40"
          >
            <Download size={14} /> Export CSV (page)
          </button>
        </header>

        <Card padding="md">
          <AdminFilterBar
            search={{
              value: search,
              onChange: (v) => {
                setSearch(v);
                setPage(1);
              },
              placeholder: 'Search receipt / Razorpay ID / user email',
            }}
            filters={[
              {
                key: 'status',
                label: 'Status',
                value: status,
                options: STATUS_OPTIONS.map((o) => ({ label: o.label, value: o.value })),
                onChange: (v) => {
                  setStatus(v as OrderStatus | '');
                  setPage(1);
                },
              },
            ]}
          />

          <div className="mt-4">
            <DataTable
              id="sa-billing-orders"
              mode="server"
              data={items}
              columns={columns}
              rowKey={(o) => o.id}
              serverSort={{
                value: sort,
                onChange: (next) => {
                  setSort(next);
                  setPage(1);
                },
              }}
              // The page's own "Export CSV (page)" button stays the export here
              exportCsv={false}
              tableClassName="w-full min-w-[900px] text-sm"
              headRowClassName="border-b border-[var(--border)] text-left text-xs tracking-wide text-[var(--text-secondary)] uppercase"
              rowClassName="border-b border-[var(--border)] last:border-0 hover:bg-[var(--bg-secondary)]"
              bodyState={
                loading ? (
                  <div className="py-12 text-center">
                    <Spinner />
                  </div>
                ) : error ? (
                  <div className="py-8 text-center text-sm text-red-600">{error}</div>
                ) : items.length === 0 ? (
                  <div className="py-2">
                    <EmptyState
                      title="No orders match your filters"
                      description="Try clearing search or status filter."
                      icon={Receipt}
                    />
                  </div>
                ) : null
              }
            />
          </div>

          {!loading && !error && items.length > 0 ? (
            <div className="mt-3">
              <Pagination
                page={page}
                pageSize={pageSize}
                onPageSizeChange={(size) => {
                  setPageSize(size);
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
