'use client';

import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import BillingNav from '@/components/super-admin/billing/BillingNav';
import Pagination from '@/components/ui/Pagination';
import {
  DataTable,
  TableSearch,
  sortParams,
  type DataTableColumn,
} from '@/components/ui/data-table';
import {
  useUrlNumber,
  useUrlPageSize,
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

const TONE: Record<AdminSettlement['status'], string> = {
  SCHEDULED: 'bg-yellow-100 text-yellow-900',
  PROCESSED: 'bg-green-100 text-green-900',
  FAILED: 'bg-red-100 text-red-900',
};

export default function SuperAdminSettlements() {
  const [items, setItems] = useState<AdminSettlement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  // Search, sort and page live in the address (the search after a 350ms
  // pause), so a reload or coming back finds the list as it was left
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 100);
  const [total, setTotal] = useState(0);
  const [search, setSearch, debounced] = useUrlSearch('q', { delay: 350 });
  const [sort, setSort] = useUrlServerSort();

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await superAdminBillingService.listSettlementsAdmin({
        page,
        limit,
        search: debounced.trim() || undefined,
        ...sortParams(sort),
      });
      setItems(res.items);
      setTotal(res.total ?? 0);
    } catch (err) {
      setError((err as Error).message ?? 'Failed to load settlements');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, limit, debounced, sort]);

  async function sync() {
    setSyncing(true);
    try {
      await superAdminBillingService.syncSettlements();
      await load();
    } catch (err) {
      showToast.error((err as Error).message ?? 'Sync failed');
    } finally {
      setSyncing(false);
    }
  }

  const totalNet = items.reduce((s, x) => s + x.netPaise, 0);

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
      cell: (s) => s.razorpaySettlementId,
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
  ];

  return (
    <DashboardLayout requiredRole={ROLE} requiredPermission="billing.settlements.view">
      <div className="mx-auto max-w-7xl px-6 py-8">
        <BillingNav active="settlements" />
        <div className="mt-6 mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold text-[var(--text)]">Settlements</h1>
            <p className="text-sm text-[var(--text-muted)]">
              Net (this page): <strong>{formatPaise(totalNet)}</strong>
            </p>
          </div>
          <Button variant="outline" onClick={() => void sync()} isLoading={syncing}>
            <RefreshCw className="mr-2 h-4 w-4" /> Sync from Razorpay
          </Button>
        </div>

        {loading && (
          <Card padding="lg" className="flex items-center justify-center">
            <Spinner />
          </Card>
        )}
        {error && (
          <Card padding="lg">
            <p className="text-sm text-[var(--error)]">{error}</p>
          </Card>
        )}
        {!loading && !error && (
          <Card padding="md">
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
              toolbarStart={
                <TableSearch
                  value={search}
                  onChange={(v) => {
                    setSearch(v);
                    setPage(1);
                  }}
                  placeholder="Search Razorpay id or UTR"
                />
              }
              exportCsv="settlements"
              headClassName="border-b border-[var(--border)] text-left text-xs text-[var(--text-muted)] uppercase"
              rowClassName="border-b border-[var(--border)] last:border-0"
              footerRowClassName={items.length > 1 ? 'border-t border-[var(--border)]' : 'hidden'}
              emptyText={
                debounced.trim()
                  ? 'No settlements match the search.'
                  : 'No settlements yet — they appear T+2/T+3 after Razorpay payouts.'
              }
            />
            {total > 0 && (
              <div className="mt-4 border-t border-[var(--border)] pt-4">
                <Pagination
                  currentPage={page}
                  totalPages={Math.max(1, Math.ceil(total / limit))}
                  onPageChange={setPage}
                  totalItems={total}
                  pageSize={limit}
                  onPageSizeChange={(s) => {
                    setLimit(s);
                    setPage(1);
                  }}
                />
              </div>
            )}
          </Card>
        )}
      </div>
    </DashboardLayout>
  );
}
