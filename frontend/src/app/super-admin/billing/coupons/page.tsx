'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus, Archive, TicketPercent, BarChart3, Edit3, ExternalLink } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import Tooltip from '@/components/ui/Tooltip';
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
  const [error, setError] = useState<string | null>(null);
  // Search, filter, sort and page live in the address (the search after a
  // 350ms pause), so a reload or coming back finds the list as it was left
  const [search, setSearch, debounced] = useUrlSearch('q', { delay: 350 });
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

  // Bumped after an archive, so the list loads again
  const [reload, setReload] = useState(0);
  const q = debounced.trim();
  // Loading until the list for THIS search, filter, sort and page arrives
  const request = JSON.stringify([q, status, page, limit, sort, reload]);
  const [loaded, setLoaded] = useState<string | null>(null);
  const loading = loaded !== request;
  // One clock for the whole render: "ends this week" is decided against it
  const [now] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    superAdminBillingService
      .listCouponsAdmin({
        status: (status || undefined) as CouponStatus | undefined,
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
        if (active) setError((err as Error).message ?? 'Failed to load coupons');
      })
      .finally(() => {
        if (active) setLoaded(request);
      });
    return () => {
      active = false;
    };
  }, [request, q, status, page, limit, sort]);

  const WEEK = 7 * 24 * 60 * 60 * 1000;
  const activeCount = items.filter((c) => c.status === 'ACTIVE').length;
  const redemptions = items.reduce((sum, c) => sum + c.redemptionsCount, 0);
  const endingSoon = items.filter(
    (c) =>
      c.status === 'ACTIVE' &&
      c.endsAt !== null &&
      new Date(c.endsAt).getTime() >= now &&
      new Date(c.endsAt).getTime() - now <= WEEK,
  ).length;
  const filtered = Boolean(q || status);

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
      setReload((n) => n + 1);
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
      cell: (c) => (
        <Link
          href={`/super-admin/billing/coupons/${c.id}`}
          className="text-[var(--text)] hover:text-blue-600 hover:underline"
        >
          {c.code}
        </Link>
      ),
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
      cell: (c) => (
        <div className="flex items-center gap-2">
          <Tooltip content="Open">
            <Link
              href={`/super-admin/billing/coupons/${c.id}`}
              className="text-xs text-blue-600 hover:underline"
              aria-label="Open"
            >
              <ExternalLink className="h-4 w-4" />
            </Link>
          </Tooltip>
          <Tooltip content="Edit">
            <Link
              href={`/super-admin/billing/coupons/${c.id}/edit`}
              className="text-primary text-xs hover:underline"
              aria-label="Edit"
            >
              <Edit3 className="h-4 w-4" />
            </Link>
          </Tooltip>
          {c.status !== 'ARCHIVED' && (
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
          )}
        </div>
      ),
    },
  ];

  return (
    <DashboardLayout requiredRole={ROLE} requiredPermission="billing.coupons.view">
      <div className="space-y-6">
        <BillingNav active="coupons" />
        <PageHeader
          variant="admin"
          icon={TicketPercent}
          title="Coupons"
          description={
            'Discount codes customers apply at checkout: their value, scope, window and how often each has been used.'
          }
          actions={
            <>
              <Link href="/super-admin/billing/coupons/analytics">
                <Button variant="outline" leftIcon={<BarChart3 className="h-4 w-4" />}>
                  Analytics
                </Button>
              </Link>
              <Link href="/super-admin/billing/coupons/new">
                <Button variant="primary">
                  <Plus className="mr-2 h-4 w-4" /> Create coupon
                </Button>
              </Link>
            </>
          }
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Coupons"
            value={total.toLocaleString('en-IN')}
            subtitle={filtered ? 'Matching the filters' : 'All coupons'}
          />
          <MetricCard
            label="Active (this page)"
            value={activeCount}
            subtitle="Customers can use them now"
            intent="positive"
          />
          <MetricCard
            label="Redemptions (this page)"
            value={redemptions.toLocaleString('en-IN')}
            subtitle="Times these codes were used"
          />
          <MetricCard
            label="Ending this week (this page)"
            value={endingSoon}
            subtitle="Active, and their window closes in 7 days"
            intent={endingSoon > 0 ? 'warning' : 'default'}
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
              placeholder: 'Search code or name',
            }}
            filters={[
              {
                key: 'status',
                label: 'Status',
                value: status,
                options: [
                  { value: '', label: 'All' },
                  { value: 'ACTIVE', label: 'Active' },
                  { value: 'PAUSED', label: 'Paused' },
                  { value: 'EXPIRED', label: 'Expired' },
                  { value: 'ARCHIVED', label: 'Archived' },
                ],
                onChange: (v) => {
                  setStatus(v as CouponStatus | '');
                  setPage(1);
                },
              },
            ]}
          />

          <div className="mt-4">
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
                      icon={TicketPercent}
                      title={filtered ? 'No coupons match these filters.' : 'No coupons yet'}
                      description={filtered ? 'Try clearing the search or the status.' : undefined}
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
