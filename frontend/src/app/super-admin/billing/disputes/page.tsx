'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Gavel,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import Card from '@/components/ui/Card';
import Spinner from '@/components/ui/Spinner';
import BillingNav from '@/components/super-admin/billing/BillingNav';
import AdminFilterBar from '@/components/super-admin/billing/AdminFilterBar';
import EmptyState from '@/components/super-admin/billing/EmptyState';
import MetricCard from '@/components/super-admin/billing/MetricCard';
import Pagination from '@/components/super-admin/billing/Pagination';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { useUrlNumber, useUrlPageSize, useUrlParam } from '@/hooks/use-url-state';
import {
  superAdminBillingService,
  type AdminDispute,
} from '@/services/super-admin-billing.service';
import { formatPaise } from '@/types/billing';

// Admins reach this page when granted 'billing.disputes.view'. The role gate must admit
// ADMIN or DashboardLayout redirects them to '/' before the permission
// gate ever runs.
const ROLE = ['ADMIN', 'SUPER_ADMIN'];

type DisputeStatus = AdminDispute['status'];

const TONE: Record<DisputeStatus, string> = {
  OPEN: 'bg-red-100 text-red-900',
  UNDER_REVIEW: 'bg-yellow-100 text-yellow-900',
  WON: 'bg-green-100 text-green-900',
  LOST: 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
  ACCEPTED: 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
};

const STATUS_LABELS: Record<DisputeStatus, string> = {
  OPEN: 'Open',
  UNDER_REVIEW: 'Under review',
  WON: 'Won',
  LOST: 'Lost',
  ACCEPTED: 'Accepted',
};
const STATUSES = Object.keys(STATUS_LABELS) as DisputeStatus[];

/** Still waiting on an answer, so Razorpay's deadline applies */
const UNRESOLVED = new Set<DisputeStatus>(['OPEN', 'UNDER_REVIEW']);

const PAGE_SIZE = 50;

export default function SuperAdminDisputes() {
  const [items, setItems] = useState<AdminDispute[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // The filter and page live in the address (?status=, ?page=, ?size=), so a
  // reload or coming back finds the list as it was left
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', PAGE_SIZE);
  const [status, setStatus] = useUrlParam<DisputeStatus | ''>('status', '', ['', ...STATUSES]);
  // Loading until the list for THIS page and filter arrives
  const request = `${page}:${limit}:${status}`;
  const [loaded, setLoaded] = useState<string | null>(null);
  const loading = loaded !== request;
  // One clock for the whole render: "overdue" is decided against it
  const [now] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    superAdminBillingService
      .listDisputesAdmin({ page, limit, ...(status && { status }) })
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setTotal(res.total);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load disputes');
      })
      .finally(() => {
        if (active) setLoaded(request);
      });
    return () => {
      active = false;
    };
  }, [request, page, limit, status]);

  const isOverdue = (d: AdminDispute) =>
    UNRESOLVED.has(d.status) && d.dueByAt !== null && new Date(d.dueByAt).getTime() < now;
  const unresolved = items.filter((d) => UNRESOLVED.has(d.status));
  const overdue = items.filter(isOverdue).length;
  const atStake = unresolved.reduce((sum, d) => sum + d.amountPaise, 0);

  const th = 'py-2.5 pr-3';
  const columns: DataTableColumn<AdminDispute>[] = [
    {
      id: 'dispute',
      header: 'Dispute',
      value: (d) => d.razorpayDisputeId,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3',
      cell: (d) => (
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/super-admin/billing/disputes/${d.id}`}
            className="font-mono text-xs text-[var(--text)] hover:text-blue-600 hover:underline"
          >
            {d.razorpayDisputeId}
          </Link>
          {isOverdue(d) && (
            <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-900">
              <AlertCircle className="h-3 w-3" aria-hidden="true" /> overdue
            </span>
          )}
        </div>
      ),
    },
    {
      id: 'payment',
      header: 'Payment',
      value: (d) => d.paymentId,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 font-mono text-xs',
      cell: (d) => (
        <Link
          href={`/super-admin/billing/transactions/${d.paymentId}`}
          className="text-[var(--text-secondary)] hover:text-blue-600 hover:underline"
        >
          {d.paymentId}
        </Link>
      ),
    },
    {
      id: 'amount',
      header: 'Amount',
      type: 'number',
      value: (d) => d.amountPaise / 100,
      headerClassName: 'py-2.5 pr-3 text-right',
      cellClassName: 'py-2.5 pr-3 text-right font-semibold text-[var(--text)]',
      cell: (d) => formatPaise(d.amountPaise),
    },
    {
      id: 'reason',
      header: 'Reason',
      value: (d) => [d.reasonCode, d.reasonDescription].filter(Boolean).join(' · ') || null,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3',
      cell: (d) => (
        <div className="max-w-md min-w-[12rem]">
          <p className="text-xs text-[var(--text-muted)]">{d.reasonCode ?? 'no reason code'}</p>
          {d.reasonDescription && (
            <p className="mt-0.5 text-sm text-[var(--text)]">{d.reasonDescription}</p>
          )}
        </div>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      value: (d) => STATUS_LABELS[d.status],
      headerClassName: th,
      cellClassName: th,
      cell: (d) => (
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${TONE[d.status]}`}
        >
          {d.status === 'WON' ? (
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          ) : d.status === 'LOST' || d.status === 'ACCEPTED' ? (
            <XCircle className="h-3 w-3" aria-hidden="true" />
          ) : (
            <AlertCircle className="h-3 w-3" aria-hidden="true" />
          )}
          {d.status.replace(/_/g, ' ').toLowerCase()}
        </span>
      ),
    },
    {
      id: 'due',
      header: 'Respond by',
      type: 'date',
      value: (d) => d.dueByAt,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs whitespace-nowrap text-[var(--text-muted)]',
      cell: (d) =>
        d.dueByAt ? (
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3 w-3" aria-hidden="true" />
            {new Date(d.dueByAt).toLocaleString('en-IN')}
          </span>
        ) : (
          '—'
        ),
    },
    {
      id: 'opened',
      header: 'Opened',
      type: 'date',
      defaultHidden: true,
      value: (d) => d.createdAt,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs whitespace-nowrap text-[var(--text-muted)]',
      cell: (d) => new Date(d.createdAt).toLocaleString('en-IN'),
    },
    {
      id: 'view',
      header: '',
      label: 'View',
      pin: 'end',
      headerClassName: th,
      cellClassName: th,
      cell: (d) => (
        <Link
          href={`/super-admin/billing/disputes/${d.id}`}
          className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
        >
          View <ExternalLink size={12} aria-hidden="true" />
        </Link>
      ),
    },
  ];

  return (
    <DashboardLayout requiredRole={ROLE} requiredPermission="billing.disputes.view">
      <div className="space-y-6">
        <BillingNav active="disputes" />
        <PageHeader
          variant="admin"
          icon={Gavel}
          title="Disputes"
          description="Chargebacks customers raised with their bank through Razorpay: the payment, amount, reason and the date a response is due."
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Disputes"
            value={total.toLocaleString('en-IN')}
            subtitle={status ? STATUS_LABELS[status] : 'All statuses'}
          />
          <MetricCard
            label="Awaiting an answer (this page)"
            value={unresolved.length}
            subtitle="Open or under review"
            intent={unresolved.length > 0 ? 'warning' : 'default'}
          />
          <MetricCard
            label="Overdue (this page)"
            value={overdue}
            subtitle="Past Razorpay's deadline"
            intent={overdue > 0 ? 'negative' : 'default'}
          />
          <MetricCard
            label="At stake (this page)"
            value={formatPaise(atStake)}
            subtitle="Amount still in dispute"
          />
        </div>

        <Card padding="md">
          <AdminFilterBar
            filters={[
              {
                key: 'status',
                label: 'Status',
                value: status,
                options: [
                  { label: 'All statuses', value: '' },
                  ...STATUSES.map((s) => ({ label: STATUS_LABELS[s], value: s })),
                ],
                onChange: (v) => {
                  setStatus(v as DisputeStatus | '');
                  setPage(1);
                },
              },
            ]}
          />

          <div className="mt-4">
            <DataTable
              id="sa-billing-disputes"
              mode="server"
              data={items}
              columns={columns}
              rowKey={(d) => d.id}
              exportCsv="disputes"
              tableClassName="w-full min-w-[900px] text-sm"
              headRowClassName="border-b border-[var(--border)] text-left text-xs tracking-wide text-[var(--text-secondary)] uppercase"
              rowClassName="border-b border-[var(--border)] last:border-0 align-top hover:bg-[var(--bg-secondary)]"
              bodyState={
                loading && items.length === 0 ? (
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
                      icon={status ? Gavel : ShieldCheck}
                      title={
                        status
                          ? `No ${STATUS_LABELS[status].toLowerCase()} disputes`
                          : 'No disputes — keep it that way.'
                      }
                      description={
                        status ? 'Try another status, or show every dispute.' : undefined
                      }
                    />
                  </div>
                ) : null
              }
            />
          </div>

          {!error && items.length > 0 ? (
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
