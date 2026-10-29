'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, Repeat } from 'lucide-react';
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
import { subscriptionStatusLabel } from '@/types/subscription';

const STATUS_OPTIONS = [
  { label: 'All statuses', value: '' },
  { label: 'Awaiting payment', value: 'CREATED' },
  { label: 'Authenticated', value: 'AUTHENTICATED' },
  { label: 'Active', value: 'ACTIVE' },
  { label: 'Paused', value: 'PAUSED' },
  { label: 'Halted', value: 'HALTED' },
  { label: 'Cancelled', value: 'CANCELLED' },
  { label: 'Pending cancel', value: 'PENDING_CANCEL' },
  { label: 'Completed', value: 'COMPLETED' },
  { label: 'Checkout expired', value: 'EXPIRED' },
];

const PAGE_SIZE = 50;

interface AdminSubscriptionRow {
  id: string;
  razorpaySubscriptionId: string | null;
  status: string;
  autoRenew: boolean;
  cancelAtCycleEnd: boolean;
  totalCount: number | null;
  paidCount: number;
  remainingCount: number | null;
  nextChargeAt: string | null;
  currentEnd: string | null;
  createdAt: string;
  plan?: { code?: string; name?: string };
  user?: { id: string; email?: string; firstName?: string | null; lastName?: string | null };
  mandate?: {
    id: string;
    status: string;
    method: string;
    cardLast4: string | null;
    vpa: string | null;
  } | null;
  planSnapshot?: { basePricePaise?: number; currency?: string } | null;
}

export default function SuperAdminSubscriptionsPage() {
  const [items, setItems] = useState<AdminSubscriptionRow[]>([]);
  const [total, setTotal] = useState(0);
  // Search, filter, sort and page live in the address (the search after a
  // 350ms pause), so a reload or coming back finds the list as it was left
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', PAGE_SIZE);
  const [status, setStatus] = useUrlParam(
    'status',
    '',
    STATUS_OPTIONS.map((o) => o.value),
  );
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
      .listSubscriptions({
        page,
        limit: pageSize,
        status: status || undefined,
        // The server searches every subscription (this used to filter one page)
        search: debounced.trim() || undefined,
        ...sortParams(sort),
      })
      .then((res) => {
        if (!active) return;
        setItems(res.items as unknown as AdminSubscriptionRow[]);
        setTotal(res.total);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load subscriptions');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, pageSize, status, debounced, sort]);

  const th = 'py-2.5 pr-3';
  const day = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : '—';
  const columns: DataTableColumn<AdminSubscriptionRow>[] = [
    {
      id: 'user',
      header: 'User',
      sortKey: 'userEmail',
      value: (s) => s.user?.email,
      headerClassName: th,
      cellClassName: th,
      cell: (s) => (
        <>
          <p className="truncate text-[var(--text)]">{s.user?.email ?? '—'}</p>
          <p className="text-xs text-[var(--text-secondary)]">
            {`${s.user?.firstName ?? ''} ${s.user?.lastName ?? ''}`.trim() || '—'}
          </p>
        </>
      ),
    },
    {
      id: 'razorpaySubscriptionId',
      header: 'Razorpay ID',
      defaultHidden: true,
      value: (s) => s.razorpaySubscriptionId,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 font-mono text-xs text-[var(--text-secondary)]',
      cell: (s) => s.razorpaySubscriptionId ?? '—',
    },
    {
      id: 'plan',
      header: 'Plan',
      sortKey: 'plan',
      value: (s) => s.plan?.name,
      headerClassName: th,
      cellClassName: th,
      cell: (s) => s.plan?.name ?? '—',
    },
    {
      id: 'price',
      header: 'Price',
      type: 'number',
      value: (s) => s.planSnapshot?.basePricePaise,
      headerClassName: 'py-2.5 pr-3 text-right',
      cellClassName: 'py-2.5 pr-3 text-right font-semibold',
      cell: (s) =>
        s.planSnapshot?.basePricePaise
          ? formatPaise(s.planSnapshot.basePricePaise, s.planSnapshot.currency)
          : '—',
    },
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      sortKey: 'status',
      value: (s) => subscriptionStatusLabel(s.status),
      headerClassName: th,
      cellClassName: th,
      cell: (s) => <StatusBadge status={s.status} label={subscriptionStatusLabel(s.status)} />,
    },
    {
      id: 'autoRenew',
      header: 'Auto-renew',
      type: 'enum',
      sortKey: 'autoRenew',
      value: (s) => (s.cancelAtCycleEnd ? 'Cancel scheduled' : s.autoRenew ? 'On' : 'Off'),
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs',
      cell: (s) =>
        s.cancelAtCycleEnd ? (
          <span className="text-amber-700">Cancel scheduled</span>
        ) : s.autoRenew ? (
          <span className="text-emerald-700">On</span>
        ) : (
          <span className="text-[var(--text-secondary)]">Off</span>
        ),
    },
    {
      id: 'cycles',
      header: 'Cycles',
      type: 'number',
      sortKey: 'paidCount',
      value: (s) => s.paidCount,
      exportValue: (s) => `${s.paidCount} / ${s.totalCount ?? '∞'}`,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs text-[var(--text-secondary)]',
      cell: (s) => (
        <>
          {s.paidCount}
          {s.totalCount ? ` / ${s.totalCount}` : ' / ∞'}
        </>
      ),
    },
    {
      id: 'nextCharge',
      header: 'Next charge',
      type: 'date',
      sortKey: 'nextChargeAt',
      value: (s) => s.nextChargeAt,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs text-[var(--text-secondary)]',
      cell: (s) => day(s.nextChargeAt),
    },
    {
      id: 'currentEnd',
      header: 'Period ends',
      type: 'date',
      sortKey: 'currentEnd',
      defaultHidden: true,
      value: (s) => s.currentEnd,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs text-[var(--text-secondary)]',
      cell: (s) => day(s.currentEnd),
    },
    {
      id: 'mandate',
      header: 'Mandate',
      value: (s) => s.mandate?.status,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs',
      cell: (s) =>
        s.mandate ? (
          <span className="inline-flex items-center gap-1.5">
            <StatusBadge status={s.mandate.status} pretty />
            <span className="text-[var(--text-secondary)]">
              {s.mandate.cardLast4
                ? `····${s.mandate.cardLast4}`
                : (s.mandate.vpa ?? s.mandate.method)}
            </span>
          </span>
        ) : (
          <span className="text-[var(--text-secondary)]">—</span>
        ),
    },
    {
      id: 'created',
      header: 'Created',
      type: 'date',
      sortKey: 'createdAt',
      defaultHidden: true,
      value: (s) => s.createdAt,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs text-[var(--text-secondary)]',
      cell: (s) => day(s.createdAt),
    },
    {
      id: 'view',
      header: '',
      label: 'View',
      pin: 'end',
      headerClassName: th,
      cellClassName: th,
      cell: (s) => (
        <Link
          href={`/super-admin/billing/subscriptions/${s.id}`}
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
      requiredPermission="billing.subscriptions.view"
    >
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
        <BillingNav active="subscriptions" />

        <header>
          <h1 className="text-2xl font-bold text-[var(--text)] sm:text-3xl">Subscriptions</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            All recurring plans (Vendor Connect + auto-renew customers) with mandate health.
          </p>
        </header>

        <Card padding="md">
          <AdminFilterBar
            search={{
              value: search,
              onChange: (v) => {
                setSearch(v);
                setPage(1);
              },
              placeholder: 'Search Razorpay subscription ID or user email',
            }}
            filters={[
              {
                key: 'status',
                label: 'Status',
                value: status,
                options: STATUS_OPTIONS,
                onChange: (v) => {
                  setStatus(v);
                  setPage(1);
                },
              },
            ]}
          />

          <div className="mt-4">
            <DataTable
              id="sa-billing-subscriptions"
              mode="server"
              data={items}
              columns={columns}
              rowKey={(s) => s.id}
              serverSort={{
                value: sort,
                onChange: (next) => {
                  setSort(next);
                  setPage(1);
                },
              }}
              exportCsv="subscriptions"
              tableClassName="w-full min-w-[1000px] text-sm"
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
                    <EmptyState title="No subscriptions match your filters" icon={Repeat} />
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
