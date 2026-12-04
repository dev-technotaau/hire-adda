'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, RefreshCw, Wallet } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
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
  type AdminSettlement,
} from '@/services/super-admin-billing.service';
import { showToast } from '@/components/ui/Toast';
import { formatPaise } from '@/types/billing';

// Admins reach this page when granted 'billing.settlements.view'. The role gate must admit
// ADMIN or DashboardLayout redirects them to '/' before the permission
// gate ever runs.
const ROLE = ['ADMIN', 'SUPER_ADMIN'];

type SettlementStatus = AdminSettlement['status'];

const TONE: Record<SettlementStatus, string> = {
  SCHEDULED: 'bg-yellow-100 text-yellow-900',
  PROCESSED: 'bg-green-100 text-green-900',
  FAILED: 'bg-red-100 text-red-900',
};
const STATUSES = Object.keys(TONE) as SettlementStatus[];

export default function SuperAdminSettlements() {
  const [items, setItems] = useState<AdminSettlement[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  // Search, filter, sort and page live in the address (the search after a
  // 350ms pause), so a reload or coming back finds the list as it was left
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 100);
  const [total, setTotal] = useState(0);
  const [search, setSearch, debounced] = useUrlSearch('q', { delay: 350 });
  const [status, setStatus] = useUrlParam<SettlementStatus | ''>('status', '', ['', ...STATUSES]);
  const [sort, setSort] = useUrlServerSort();
  // Bumped after a sync, so the list loads again
  const [reload, setReload] = useState(0);
  const q = debounced.trim();
  // Loading until the list for THIS search, filter, sort and page arrives
  const request = JSON.stringify([page, limit, q, status, sort, reload]);
  const [loaded, setLoaded] = useState<string | null>(null);
  const loading = loaded !== request;

  useEffect(() => {
    let active = true;
    superAdminBillingService
      .listSettlementsAdmin({
        page,
        limit,
        search: q || undefined,
        status: status || undefined,
        ...sortParams(sort),
      })
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setTotal(res.total ?? 0);
        setError(null);
      })
      .catch((err) => {
        if (active) setError((err as Error).message ?? 'Failed to load settlements');
      })
      .finally(() => {
        if (active) setLoaded(request);
      });
    return () => {
      active = false;
    };
  }, [request, page, limit, q, status, sort]);

  async function sync() {
    setSyncing(true);
    try {
      await superAdminBillingService.syncSettlements();
      setReload((n) => n + 1);
    } catch (err) {
      showToast.error((err as Error).message ?? 'Sync failed');
    } finally {
      setSyncing(false);
    }
  }

  const sumOf = (pick: (s: AdminSettlement) => number) =>
    items.reduce((total, s) => total + pick(s), 0);
  const totalNet = sumOf((s) => s.netPaise);
  const filtered = Boolean(q || status);

  const sum = (rows: AdminSettlement[], pick: (s: AdminSettlement) => number) =>
    formatPaise(rows.reduce((total, s) => total + pick(s), 0));
  const columns: DataTableColumn<AdminSettlement>[] = [
    {
      id: 'razorpayId',
      header: 'Razorpay id',
      sortKey: 'razorpaySettlementId',
      value: (s) => s.razorpaySettlementId,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 font-mono text-xs',
      cell: (s) => (
        <Link
          href={`/super-admin/billing/settlements/${s.id}`}
          className="text-[var(--text)] hover:text-blue-600 hover:underline"
        >
          {s.razorpaySettlementId}
        </Link>
      ),
      footer: () => 'This page',
      footerClassName: 'py-2.5 text-xs text-[var(--text-muted)] uppercase',
    },
    {
      id: 'settledOn',
      header: 'Settled on',
      type: 'date',
      sortKey: 'settledOnDate',
      value: (s) => s.settledOnDate,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 text-xs',
      cell: (s) => new Date(s.settledOnDate).toLocaleDateString('en-IN'),
    },
    {
      id: 'utr',
      header: 'UTR',
      sortKey: 'utr',
      value: (s) => s.utr,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 font-mono text-xs',
      cell: (s) => s.utr ?? '—',
    },
    {
      id: 'gross',
      header: 'Gross',
      type: 'number',
      sortKey: 'amountPaise',
      value: (s) => s.amountPaise / 100,
      headerClassName: 'py-2 text-right',
      cellClassName: 'py-2.5 text-right',
      cell: (s) => formatPaise(s.amountPaise),
      footer: (rows) => sum(rows, (s) => s.amountPaise),
      footerClassName: 'py-2.5 text-right',
    },
    {
      id: 'fees',
      header: 'Fees',
      type: 'number',
      sortKey: 'feesPaise',
      value: (s) => s.feesPaise / 100,
      headerClassName: 'py-2 text-right',
      cellClassName: 'py-2.5 text-right text-[var(--text-muted)]',
      cell: (s) => formatPaise(s.feesPaise),
      footer: (rows) => sum(rows, (s) => s.feesPaise),
      footerClassName: 'py-2.5 text-right text-[var(--text-muted)]',
    },
    {
      id: 'tax',
      header: 'Tax',
      type: 'number',
      sortKey: 'taxPaise',
      value: (s) => s.taxPaise / 100,
      headerClassName: 'py-2 text-right',
      cellClassName: 'py-2.5 text-right text-[var(--text-muted)]',
      cell: (s) => formatPaise(s.taxPaise),
      footer: (rows) => sum(rows, (s) => s.taxPaise),
      footerClassName: 'py-2.5 text-right text-[var(--text-muted)]',
    },
    {
      id: 'net',
      header: 'Net',
      type: 'number',
      sortKey: 'netPaise',
      value: (s) => s.netPaise / 100,
      headerClassName: 'py-2 text-right',
      cellClassName: 'py-2.5 text-right font-semibold',
      cell: (s) => formatPaise(s.netPaise),
      footer: (rows) => sum(rows, (s) => s.netPaise),
      footerClassName: 'py-2.5 text-right font-semibold',
    },
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      sortKey: 'status',
      value: (s) => s.status.toLowerCase(),
      headerClassName: 'py-2',
      cellClassName: 'py-2.5',
      cell: (s) => (
        <span
          className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${TONE[s.status]}`}
        >
          {s.status.toLowerCase()}
        </span>
      ),
    },
    {
      id: 'view',
      header: '',
      label: 'View',
      pin: 'end',
      headerClassName: 'py-2',
      cellClassName: 'py-2.5',
      cell: (s) => (
        <Link
          href={`/super-admin/billing/settlements/${s.id}`}
          className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
        >
          View <ExternalLink size={12} aria-hidden="true" />
        </Link>
      ),
    },
  ];

  return (
    <DashboardLayout requiredRole={ROLE} requiredPermission="billing.settlements.view">
      <div className="space-y-6">
        <BillingNav active="settlements" />
        <PageHeader
          variant="admin"
          icon={Wallet}
          title="Settlements"
          description="Razorpay's payouts of collected payments to Hire Adda's bank account."
          actions={
            <Button variant="outline" onClick={() => void sync()} isLoading={syncing}>
              <RefreshCw className="mr-2 h-4 w-4" /> Sync from Razorpay
            </Button>
          }
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Settlements"
            value={total.toLocaleString('en-IN')}
            subtitle={filtered ? 'Matching the filters' : 'All payouts'}
          />
          <MetricCard
            label="Gross (this page)"
            value={formatPaise(sumOf((s) => s.amountPaise))}
            subtitle="Collected before Razorpay's cut"
          />
          <MetricCard
            label="Fees and tax (this page)"
            value={formatPaise(sumOf((s) => s.feesPaise + s.taxPaise))}
            subtitle="Razorpay's fees, and GST on them"
          />
          <MetricCard
            label="Net (this page)"
            value={formatPaise(totalNet)}
            subtitle="Paid into the bank"
            intent="positive"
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
              placeholder: 'Search Razorpay id or UTR',
            }}
            filters={[
              {
                key: 'status',
                label: 'Status',
                value: status,
                options: [
                  { value: '', label: 'All statuses' },
                  { value: 'SCHEDULED', label: 'Scheduled' },
                  { value: 'PROCESSED', label: 'Processed' },
                  { value: 'FAILED', label: 'Failed' },
                ],
                onChange: (v) => {
                  setStatus(v as SettlementStatus | '');
                  setPage(1);
                },
              },
            ]}
          />

          <div className="mt-4">
            <DataTable
              id="sa-billing-settlements"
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
              exportCsv="settlements"
              headClassName="border-b border-[var(--border)] text-left text-xs text-[var(--text-muted)] uppercase"
              rowClassName="border-b border-[var(--border)] last:border-0 hover:bg-[var(--bg-secondary)]"
              footerRowClassName={items.length > 1 ? 'border-t border-[var(--border)]' : 'hidden'}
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
                      icon={Wallet}
                      title={
                        filtered
                          ? 'No settlements match the search.'
                          : 'No settlements yet — they appear T+2/T+3 after Razorpay payouts.'
                      }
                    />
                  </div>
                ) : null
              }
            />
          </div>

          {!error && total > 0 ? (
            <div
              className={
                loading
                  ? 'mt-4 border-t border-[var(--border)] pt-4 opacity-60'
                  : 'mt-4 border-t border-[var(--border)] pt-4'
              }
            >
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
