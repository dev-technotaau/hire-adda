'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus, Archive } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Spinner from '@/components/ui/Spinner';
import Tooltip from '@/components/ui/Tooltip';
import BillingNav from '@/components/super-admin/billing/BillingNav';
import Pagination from '@/components/ui/Pagination';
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
  type AdminCoupon,
  type CouponStatus,
} from '@/services/super-admin-billing.service';
import { confirmDialog } from '@/components/ui/dialog-service';
import { showToast } from '@/components/ui/Toast';
import { formatPaise } from '@/types/billing';

// Admins reach this page when granted 'billing.coupons.view'. The role gate must admit
// ADMIN or DashboardLayout redirects them to '/' before the permission
// gate ever runs.
const ROLE = ['ADMIN', 'SUPER_ADMIN'];

const TONE: Record<CouponStatus, string> = {
  ACTIVE: 'bg-green-100 text-green-900',
  PAUSED: 'bg-yellow-100 text-yellow-900',
  EXPIRED: 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
  ARCHIVED: 'bg-red-100 text-red-900',
};

export default function SuperAdminCoupons() {
  const [items, setItems] = useState<AdminCoupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Search, filter, sort and page live in the address, so a reload or coming
  // back finds the list as it was left
  const [search, setSearch] = useUrlSearch('q');
  const [status, setStatus] = useUrlParam<CouponStatus | ''>('status', '', [
    '',
    'ACTIVE',
    'PAUSED',
    'EXPIRED',
    'ARCHIVED',
  ]);
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 50);
  const [total, setTotal] = useState(0);
  const [sort, setSort] = useUrlServerSort();

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await superAdminBillingService.listCouponsAdmin({
        status: (status || undefined) as CouponStatus | undefined,
        search: search.trim() || undefined,
        page,
        limit,
        ...sortParams(sort),
      });
      setItems(res.items);
      setTotal(res.total ?? 0);
    } catch (err) {
      setError((err as Error).message ?? 'Failed to load coupons');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, [search, status, page, limit, sort]);

  const totalPages = Math.ceil(total / limit);

  async function archive(id: string) {
    if (
      !(await confirmDialog({
        title: 'Archive coupon',
        message: 'Archive this coupon? Existing redemptions stay intact.',
        confirmLabel: 'Archive',
        variant: 'danger',
      }))
    )
      return;
    try {
      await superAdminBillingService.archiveCouponAdmin(id);
      await load();
    } catch (err) {
      showToast.error((err as Error).message ?? 'Archive failed');
    }
  }

  const day = (iso: string | null, blank: string) =>
    iso ? new Date(iso).toLocaleDateString('en-IN') : blank;
  const columns: DataTableColumn<AdminCoupon>[] = [
    {
      id: 'code',
      header: 'Code',
      sortKey: 'code',
      value: (c) => c.code,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 font-mono text-xs',
      cell: (c) => c.code,
    },
    {
      id: 'name',
      header: 'Name',
      sortKey: 'name',
      value: (c) => c.name,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5',
      cell: (c) => c.name,
    },
    {
      id: 'type',
      header: 'Type',
      type: 'enum',
      sortKey: 'type',
      value: (c) => c.type.toLowerCase(),
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 text-xs',
      cell: (c) => c.type.toLowerCase(),
    },
    {
      id: 'value',
      header: 'Value',
      exportValue: (c) =>
        c.type === 'PERCENT'
          ? `${c.valuePercent}%`
          : c.type === 'FLAT'
            ? (c.valuePaise ?? 0) / 100
            : c.type === 'TRIAL_EXTEND'
              ? `+${c.trialExtendDays}d trial`
              : c.type.toLowerCase(),
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 text-xs',
      cell: (c) =>
        c.type === 'PERCENT'
          ? `${c.valuePercent}%${c.maxDiscountPaise ? ` (cap ${formatPaise(c.maxDiscountPaise)})` : ''}`
          : c.type === 'FLAT'
            ? formatPaise(c.valuePaise ?? 0)
            : c.type === 'TRIAL_EXTEND'
              ? `+${c.trialExtendDays}d trial`
              : c.type.toLowerCase(),
    },
    {
      id: 'used',
      header: 'Used / Cap',
      type: 'number',
      sortKey: 'redemptionsCount',
      value: (c) => c.redemptionsCount,
      exportValue: (c) =>
        `${c.redemptionsCount}${c.maxRedemptions !== null ? ` / ${c.maxRedemptions}` : ''}`,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 text-xs',
      cell: (c) => (
        <>
          {c.redemptionsCount}
          {c.maxRedemptions !== null ? ` / ${c.maxRedemptions}` : ''}
        </>
      ),
    },
    {
      id: 'window',
      header: 'Window',
      type: 'date',
      sortKey: 'startsAt',
      value: (c) => c.startsAt,
      exportValue: (c) => `${day(c.startsAt, '—')} → ${day(c.endsAt, '∞')}`,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 text-xs text-[var(--text-muted)]',
      cell: (c) => (
        <>
          {day(c.startsAt, '—')}
          {' → '}
          {day(c.endsAt, '∞')}
        </>
      ),
    },
    {
      id: 'ends',
      header: 'Ends',
      type: 'date',
      sortKey: 'endsAt',
      defaultHidden: true,
      value: (c) => c.endsAt,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 text-xs text-[var(--text-muted)]',
      cell: (c) => day(c.endsAt, '∞'),
    },
    {
      id: 'scope',
      header: 'Scope',
      defaultHidden: true,
      value: (c) => c.scope.replace(/_/g, ' ').toLowerCase(),
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 text-xs',
      cell: (c) => c.scope.replace(/_/g, ' ').toLowerCase(),
    },
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      sortKey: 'status',
      value: (c) => c.status.toLowerCase(),
      headerClassName: 'py-2',
      cellClassName: 'py-2.5',
      cell: (c) => (
        <span
          className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${TONE[c.status]}`}
        >
          {c.status.toLowerCase()}
        </span>
      ),
    },
    {
      id: 'created',
      header: 'Created',
      type: 'date',
      sortKey: 'createdAt',
      defaultHidden: true,
      value: (c) => c.createdAt,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 text-xs text-[var(--text-muted)]',
      cell: (c) => day(c.createdAt, '—'),
    },
    {
      id: 'actions',
      header: 'Actions',
      pin: 'end',
      headerClassName: 'py-2',
      cellClassName: 'py-2.5',
      cell: (c) =>
        c.status !== 'ARCHIVED' && (
          <Tooltip content="Archive">
            <button
              type="button"
              onClick={() => void archive(c.id)}
              className="text-xs text-red-700 hover:underline"
              aria-label="Archive"
            >
              <Archive className="h-4 w-4" />
            </button>
          </Tooltip>
        ),
    },
  ];

  return (
    <DashboardLayout requiredRole={ROLE} requiredPermission="billing.coupons.view">
      <div className="mx-auto max-w-7xl px-6 py-8">
        <BillingNav active="coupons" />
        <div className="mt-6 mb-4 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-bold text-[var(--text)]">Coupons</h1>
          <Link href="/super-admin/billing/coupons/new">
            <Button variant="primary">
              <Plus className="mr-2 h-4 w-4" /> Create coupon
            </Button>
          </Link>
        </div>

        <Card padding="md" className="mb-4">
          <div className="flex flex-wrap gap-3">
            <div className="min-w-[180px] flex-1">
              <label className="text-xs text-[var(--text-muted)]">Search code/name</label>
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="coupon-status" className="text-xs text-[var(--text-muted)]">
                Status
              </label>
              <Select
                id="coupon-status"
                value={status}
                onChange={(val) => {
                  setStatus(val as CouponStatus | '');
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'All' },
                  { value: 'ACTIVE', label: 'Active' },
                  { value: 'PAUSED', label: 'Paused' },
                  { value: 'EXPIRED', label: 'Expired' },
                  { value: 'ARCHIVED', label: 'Archived' },
                ]}
                clearable={false}
                className="mt-1 w-44"
              />
            </div>
          </div>
        </Card>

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
              id="sa-billing-coupons"
              mode="server"
              data={items}
              columns={columns}
              rowKey={(c) => c.id}
              serverSort={{
                value: sort,
                onChange: (next) => {
                  setSort(next);
                  setPage(1);
                },
              }}
              exportCsv="coupons"
              headClassName="border-b border-[var(--border)] text-left text-xs text-[var(--text-muted)] uppercase"
              rowClassName="border-b border-[var(--border)] last:border-0"
              emptyText="No coupons match these filters."
            />
            {total > 0 && (
              <div className="mt-4 border-t border-[var(--border)] pt-4">
                <Pagination
                  currentPage={page}
                  totalPages={totalPages}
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
