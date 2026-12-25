'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Banknote, Download, Plus, Minus } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import Card from '@/components/ui/Card';
import Spinner from '@/components/ui/Spinner';
import EmptyState from '@/components/super-admin/billing/EmptyState';
import Pagination from '@/components/super-admin/billing/Pagination';
import AdminFilterBar from '@/components/super-admin/billing/AdminFilterBar';
import MetricCard from '@/components/super-admin/billing/MetricCard';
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

const PAGE_SIZE = 100;

const TYPE_OPTIONS = [
  { label: 'All entries', value: '' },
  { label: 'Order charge', value: 'ORDER_CHARGE' },
  { label: 'Refund', value: 'REFUND' },
  { label: 'Coupon discount', value: 'COUPON_DISCOUNT' },
  { label: 'Carry forward', value: 'CARRY_FORWARD' },
  { label: 'Manual credit', value: 'MANUAL_CREDIT' },
  { label: 'Manual debit', value: 'MANUAL_DEBIT' },
  { label: 'Tax', value: 'TAX' },
  { label: 'Adjustment', value: 'ADJUSTMENT' },
];

interface LedgerRow {
  id: string;
  /** Null once the account is deleted: the entry stays */
  userId: string | null;
  type: string;
  amountPaise: number;
  currency: string;
  refType: string | null;
  refId: string | null;
  narration: string | null;
  createdAt: string;
  user?: { email: string } | null;
}

/** Whose entry it is, in words */
const whose = (l: LedgerRow) => l.user?.email ?? l.userId ?? 'Deleted account';

const NEGATIVE_TYPES = new Set(['REFUND', 'COUPON_DISCOUNT', 'MANUAL_DEBIT']);

export default function SuperAdminLedgerPage() {
  const [items, setItems] = useState<LedgerRow[]>([]);
  const [total, setTotal] = useState(0);
  // Search, filter, sort and page live in the address (the search after a
  // 350ms pause), so a reload or coming back finds the ledger as it was left
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', PAGE_SIZE);
  const [type, setType] = useUrlParam(
    'type',
    '',
    TYPE_OPTIONS.map((o) => o.value),
  );
  const [userId, setUserId] = useState('');
  const [search, setSearch, debounced] = useUrlSearch('q', { delay: 350 });
  const [sort, setSort] = useUrlServerSort();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const q = debounced.trim();
    setUserId(uuidRe.test(q) ? q : '');
    superAdminBillingService
      .listLedger({
        page,
        limit: pageSize,
        type: type || undefined,
        userId: uuidRe.test(q) ? q : undefined,
        // Anything else searches emails, references and narrations
        search: q && !uuidRe.test(q) ? q : undefined,
        ...sortParams(sort),
      })
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setTotal(res.total);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load ledger');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, pageSize, type, debounced, sort]);

  const totals = useMemo(() => {
    let inflow = 0;
    let outflow = 0;
    for (const l of items) {
      if (NEGATIVE_TYPES.has(l.type)) outflow += l.amountPaise;
      else inflow += l.amountPaise;
    }
    return { inflow, outflow, net: inflow - outflow };
  }, [items]);

  const downloadCsv = () => {
    const rows = [
      ['Date', 'User', 'Type', 'Amount', 'Currency', 'Ref', 'Narration'],
      ...items.map((l) => [
        l.createdAt,
        whose(l),
        l.type,
        (((NEGATIVE_TYPES.has(l.type) ? -1 : 1) * l.amountPaise) / 100).toFixed(2),
        l.currency,
        l.refType || l.refId ? `${l.refType ?? ''}/${l.refId ?? ''}` : '',
        l.narration ?? '',
      ]),
    ];
    const csv = rows
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ledger-page-${page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const th = 'py-2.5 pr-3';
  const columns: DataTableColumn<LedgerRow>[] = [
    {
      id: 'date',
      header: 'Date',
      type: 'date',
      sortKey: 'createdAt',
      value: (l) => l.createdAt,
      headerClassName: th,
      cellClassName: 'py-2 pr-3 text-xs text-[var(--text-secondary)]',
      cell: (l) => new Date(l.createdAt).toLocaleString('en-IN'),
    },
    {
      id: 'user',
      header: 'User',
      sortKey: 'userEmail',
      value: whose,
      headerClassName: th,
      cellClassName: 'py-2 pr-3 text-xs',
      cell: (l) =>
        l.userId ? (
          <Link
            href={`/super-admin/billing/users/${l.userId}`}
            className="text-blue-600 hover:underline"
          >
            {l.user?.email ?? l.userId.slice(-8)}
          </Link>
        ) : (
          <span className="text-[var(--text-muted)]">Deleted account</span>
        ),
    },
    {
      id: 'type',
      header: 'Type',
      type: 'enum',
      sortKey: 'type',
      value: (l) => l.type.replace(/_/g, ' '),
      headerClassName: th,
      cellClassName: 'py-2 pr-3 text-xs',
      cell: (l) => (
        <span className="inline-flex items-center gap-1">
          {NEGATIVE_TYPES.has(l.type) ? (
            <Minus size={10} className="text-red-600" />
          ) : (
            <Plus size={10} className="text-emerald-600" />
          )}
          {l.type.replace(/_/g, ' ')}
        </span>
      ),
    },
    {
      id: 'reference',
      header: 'Reference',
      sortKey: 'reference',
      value: (l) => (l.refType || l.refId ? `${l.refType ?? ''}/${l.refId ?? ''}` : null),
      headerClassName: th,
      cellClassName: 'py-2 pr-3 font-mono text-xs',
      cell: (l) =>
        l.refType || l.refId ? (
          <>
            {l.refType ?? '—'}/{l.refId ? l.refId.slice(-8) : '—'}
          </>
        ) : (
          '—'
        ),
    },
    {
      id: 'narration',
      header: 'Narration',
      sortKey: 'narration',
      value: (l) => l.narration,
      headerClassName: th,
      cellClassName: 'py-2 pr-3 text-xs text-[var(--text-secondary)]',
      cell: (l) => l.narration ?? '—',
    },
    {
      id: 'amount',
      header: 'Amount',
      type: 'number',
      sortKey: 'amountPaise',
      value: (l) => (NEGATIVE_TYPES.has(l.type) ? -1 : 1) * l.amountPaise,
      headerClassName: 'py-2.5 pr-3 text-right',
      cellClassName: (l) =>
        `py-2 pr-3 text-right text-sm font-medium ${
          NEGATIVE_TYPES.has(l.type) ? 'text-red-700' : 'text-emerald-700'
        }`,
      cell: (l) => (
        <>
          {NEGATIVE_TYPES.has(l.type) ? '−' : '+'}
          {formatPaise(l.amountPaise, l.currency)}
        </>
      ),
    },
  ];

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission="billing.ledger.view"
    >
      <div className="space-y-6">
        <PageHeader
          variant="admin"
          icon={Banknote}
          title="Money ledger"
          description={
            <>
              Every credit/debit at user-grain — orders, refunds, coupon discounts, manual
              adjustments, tax. Source-of-truth for finance reporting.
            </>
          }
          actions={
            <button
              type="button"
              onClick={downloadCsv}
              disabled={items.length === 0}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-sm font-medium hover:bg-[var(--bg-secondary)] disabled:opacity-40"
            >
              <Download size={14} /> Export page
            </button>
          }
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <MetricCard
            label="Inflow (this page)"
            value={formatPaise(totals.inflow)}
            intent="positive"
          />
          <MetricCard
            label="Outflow (this page)"
            value={formatPaise(totals.outflow)}
            intent="negative"
          />
          <MetricCard
            label="Net (this page)"
            value={formatPaise(totals.net)}
            intent={totals.net >= 0 ? 'positive' : 'negative'}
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
              placeholder: 'Filter by user UUID, or search email, reference or narration',
            }}
            filters={[
              {
                key: 'type',
                label: 'Type',
                value: type,
                options: TYPE_OPTIONS,
                onChange: (v) => {
                  setType(v);
                  setPage(1);
                },
              },
            ]}
          />

          <div className="mt-4">
            <DataTable
              id="sa-billing-ledger"
              mode="server"
              data={items}
              columns={columns}
              rowKey={(l) => l.id}
              serverSort={{
                value: sort,
                onChange: (next) => {
                  setSort(next);
                  setPage(1);
                },
              }}
              // The page's own "Export page" button stays the export here
              exportCsv={false}
              tableClassName="w-full min-w-[900px] text-sm"
              headRowClassName="border-b border-[var(--border)] text-left text-xs text-[var(--text-secondary)] uppercase"
              rowClassName="border-b border-[var(--border)] hover:bg-[var(--bg-secondary)]"
              bodyState={
                loading ? (
                  <div className="py-12 text-center">
                    <Spinner />
                  </div>
                ) : error ? (
                  <div className="py-8 text-center text-sm text-red-600">{error}</div>
                ) : items.length === 0 ? (
                  <div className="py-2">
                    <EmptyState title="No ledger entries match your filters" icon={Banknote} />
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
