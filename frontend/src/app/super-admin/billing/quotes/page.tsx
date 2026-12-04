'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  Handshake,
  MessageSquare,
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
import { QUOTE_KIND_LABELS, QUOTE_STATUS_LABELS } from '@/constants/quotes';
import { plural } from '@/constants/assisted-hiring-roles';
import { useUrlNumber, useUrlPageSize, useUrlParam, useUrlSearch } from '@/hooks/use-url-state';
import {
  superAdminBillingService,
  type AdminQuoteRow,
} from '@/services/super-admin-billing.service';

// Admins reach this page when granted 'billing.quotes.view'. The role gate must admit
// ADMIN or DashboardLayout redirects them to '/' before the permission
// gate ever runs.
const ROLE = ['ADMIN', 'SUPER_ADMIN'];
type Status = AdminQuoteRow['status'];

const TONE: Record<Status, string> = {
  NEW: 'bg-blue-100 text-blue-900',
  IN_REVIEW: 'bg-yellow-100 text-yellow-900',
  CONTACTED: 'bg-yellow-100 text-yellow-900',
  NEGOTIATING: 'bg-purple-100 text-purple-900',
  ACCEPTED: 'bg-green-100 text-green-900',
  REJECTED: 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
  CONVERTED: 'bg-green-100 text-green-900',
  WITHDRAWN: 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
};
const STATUS_VALUES = ['', ...Object.keys(TONE)] as Array<Status | ''>;
type Kind = NonNullable<AdminQuoteRow['kind']>;
const KIND_VALUES: Array<Kind | ''> = ['', 'CV_ENTERPRISE', 'ASSISTED_HIRING'];

const STATUS_OPTIONS: Array<{ value: Status | ''; label: string }> = [
  { value: '', label: 'All' },
  { value: 'NEW', label: 'New' },
  { value: 'IN_REVIEW', label: 'In review' },
  { value: 'CONTACTED', label: 'Contacted' },
  { value: 'NEGOTIATING', label: 'Negotiating' },
  { value: 'ACCEPTED', label: 'Accepted, awaiting payment' },
  { value: 'REJECTED', label: 'Rejected' },
  // Paying an accepted offer converts its quote (23 Nov 2026)
  { value: 'CONVERTED', label: 'Paid' },
  { value: 'WITHDRAWN', label: 'Withdrawn' },
];

/** What the employer asked for, in a line: roles and vacancies, or CVs, and a budget */
function needLine(q: AdminQuoteRow): string {
  const parts: string[] = [];
  if (q.kind === 'ASSISTED_HIRING' && q.rolesCount) {
    parts.push(
      `${plural(q.rolesCount, 'role')}, ${plural(q.totalVacancies ?? 0, 'vacancy', 'vacancies')}`,
    );
  } else if (q.requiredCvCount) {
    parts.push(`${q.requiredCvCount} CVs`);
  }
  if (q.budgetRange) parts.push(q.budgetRange);
  return parts.join(' · ');
}

function personName(p: { firstName: string | null; lastName: string | null; email: string }) {
  return `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim() || p.email;
}

export default function SuperAdminQuotes() {
  const [items, setItems] = useState<AdminQuoteRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  // The search, filters and page live in the address (the search after a
  // 350ms pause), so a reload or coming back from a quote keeps them
  const [status, setStatus] = useUrlParam<Status | ''>('status', '', STATUS_VALUES);
  // CV Enterprise or Assisted Hiring (27 Nov 2026)
  const [kind, setKind] = useUrlParam<Kind | ''>('kind', '', KIND_VALUES);
  // Company, contact, email, or what they hire for (27 Nov 2026)
  const [search, setSearch, debounced] = useUrlSearch('q', { delay: 350 });
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 20);
  const [total, setTotal] = useState(0);
  const q = debounced.trim();
  // Loading until the list for THIS search, filter and page arrives
  const request = `${page}:${limit}:${status}:${kind}:${q}`;
  const [loaded, setLoaded] = useState<string | null>(null);
  const loading = loaded !== request;
  // One clock for the whole render: "SLA breached" is decided against it
  const [now] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    superAdminBillingService
      .listQuotesAdmin({
        status: (status || undefined) as Status | undefined,
        kind: (kind || undefined) as Kind | undefined,
        search: q || undefined,
        page,
        limit,
      })
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setTotal(res.total ?? 0);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load quotes');
      })
      .finally(() => {
        if (active) setLoaded(request);
      });
    return () => {
      active = false;
    };
  }, [request, status, kind, q, page, limit]);

  const slaBreached = (row: AdminQuoteRow) =>
    row.status === 'NEW' && row.slaDueAt !== null && new Date(row.slaDueAt).getTime() < now;
  const newCount = items.filter((row) => row.status === 'NEW').length;
  const breached = items.filter(slaBreached).length;
  const awaitingPayment = items.filter((row) => row.status === 'ACCEPTED').length;
  const filtered = Boolean(q || status || kind);

  const th = 'py-2.5 pr-3';
  const columns: DataTableColumn<AdminQuoteRow>[] = [
    {
      id: 'company',
      header: 'Company',
      value: (row) => row.companyName,
      exportValue: (row) => row.companyName,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3',
      cell: (row) => (
        <div className="flex min-w-[12rem] items-start gap-3">
          <div
            className={`flex h-9 w-9 flex-none items-center justify-center rounded-lg ${
              slaBreached(row) ? 'bg-red-100 text-red-700' : 'bg-primary/10 text-primary'
            }`}
          >
            {row.kind === 'ASSISTED_HIRING' ? (
              <Handshake className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Building2 className="h-4 w-4" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <Link
              href={`/super-admin/billing/quotes/${row.id}`}
              className="font-semibold text-[var(--text)] hover:text-blue-600 hover:underline"
            >
              {row.companyName}
            </Link>
            <p className="text-xs text-[var(--text-muted)]">
              {QUOTE_KIND_LABELS[row.kind ?? 'CV_ENTERPRISE']}
            </p>
          </div>
        </div>
      ),
    },
    {
      id: 'kind',
      header: 'For',
      type: 'enum',
      defaultHidden: true,
      value: (row) => QUOTE_KIND_LABELS[row.kind ?? 'CV_ENTERPRISE'],
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs',
      cell: (row) => QUOTE_KIND_LABELS[row.kind ?? 'CV_ENTERPRISE'],
    },
    {
      id: 'contact',
      header: 'Contact',
      value: (row) => `${row.contactPerson} <${row.email}>`,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3',
      cell: (row) => (
        <div className="min-w-0">
          <p className="text-[var(--text)]">{row.contactPerson}</p>
          <p className="text-xs break-all text-[var(--text-muted)]">{row.email}</p>
        </div>
      ),
    },
    {
      id: 'need',
      header: 'Need',
      value: (row) => needLine(row) || null,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs text-[var(--text-secondary)]',
      cell: (row) => needLine(row) || '—',
    },
    {
      id: 'sla',
      header: 'SLA',
      type: 'date',
      value: (row) => (row.status === 'NEW' ? row.slaDueAt : null),
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs whitespace-nowrap',
      cell: (row) =>
        row.slaDueAt && row.status === 'NEW' ? (
          slaBreached(row) ? (
            <span className="inline-flex items-center gap-1 font-semibold text-red-700">
              <AlertCircle className="h-3 w-3" aria-hidden="true" />
              Breached: due {new Date(row.slaDueAt).toLocaleString('en-IN')}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
              <Clock className="h-3 w-3" aria-hidden="true" />
              Due {new Date(row.slaDueAt).toLocaleString('en-IN')}
            </span>
          )
        ) : (
          <span className="text-[var(--text-muted)]">—</span>
        ),
    },
    {
      id: 'owner',
      header: 'Owner',
      defaultHidden: true,
      value: (row) => (row.assignedTo ? personName(row.assignedTo) : null),
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs',
      cell: (row) =>
        row.assignedTo ? (
          personName(row.assignedTo)
        ) : (
          <span className="text-[var(--text-muted)]">Unassigned</span>
        ),
    },
    {
      id: 'offers',
      header: 'Offers',
      type: 'number',
      value: (row) => row.offers?.length ?? 0,
      headerClassName: 'py-2.5 pr-3 text-right',
      cellClassName: 'py-2.5 pr-3 text-right text-xs text-[var(--text-muted)]',
      cell: (row) => (row.offers && row.offers.length > 0 ? row.offers.length : '—'),
    },
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      value: (row) => QUOTE_STATUS_LABELS[row.status],
      headerClassName: th,
      cellClassName: th,
      cell: (row) => (
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${TONE[row.status]}`}
        >
          {row.status === 'ACCEPTED' || row.status === 'CONVERTED' ? (
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          ) : null}
          {QUOTE_STATUS_LABELS[row.status]}
        </span>
      ),
    },
    {
      id: 'submitted',
      header: 'Submitted',
      type: 'date',
      value: (row) => row.createdAt,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs whitespace-nowrap text-[var(--text-muted)]',
      cell: (row) => new Date(row.createdAt).toLocaleString('en-IN'),
    },
    {
      id: 'view',
      header: '',
      label: 'View',
      pin: 'end',
      headerClassName: th,
      cellClassName: th,
      cell: (row) => (
        <Link
          href={`/super-admin/billing/quotes/${row.id}`}
          className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
        >
          View <ExternalLink size={12} aria-hidden="true" />
        </Link>
      ),
    },
  ];

  return (
    <DashboardLayout requiredRole={ROLE} requiredPermission="billing.quotes.view">
      <div className="space-y-6">
        <BillingNav active="quotes" />
        <PageHeader
          variant="admin"
          icon={MessageSquare}
          title={kind ? `${QUOTE_KIND_LABELS[kind]} quotes` : 'Quotes'}
          description="Custom-plan requests from employers for CV Enterprise and Assisted Hiring. Open one to review it and send an offer."
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Quote requests"
            value={total.toLocaleString('en-IN')}
            subtitle={filtered ? 'Matching the filters' : 'All requests'}
          />
          <MetricCard
            label="New (this page)"
            value={newCount}
            subtitle="Not picked up yet"
            intent={newCount > 0 ? 'warning' : 'default'}
          />
          <MetricCard
            label="SLA breached (this page)"
            value={breached}
            subtitle="New, and past the 24-hour reply"
            intent={breached > 0 ? 'negative' : 'default'}
          />
          <MetricCard
            label="Awaiting payment (this page)"
            value={awaitingPayment}
            subtitle="Offer accepted, not paid yet"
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
              placeholder: 'Company, contact, email or role',
            }}
            filters={[
              {
                key: 'kind',
                label: 'For',
                value: kind,
                options: [
                  { value: '', label: 'Both' },
                  { value: 'CV_ENTERPRISE', label: 'CV Enterprise' },
                  { value: 'ASSISTED_HIRING', label: 'Assisted Hiring' },
                ],
                onChange: (v) => {
                  setKind(v as Kind | '');
                  setPage(1);
                },
              },
              {
                key: 'status',
                label: 'Status',
                value: status,
                options: STATUS_OPTIONS,
                onChange: (v) => {
                  setStatus(v as Status | '');
                  setPage(1);
                },
              },
            ]}
          />

          <div className="mt-4">
            <DataTable
              id="sa-billing-quotes"
              mode="server"
              data={items}
              columns={columns}
              rowKey={(row) => row.id}
              exportCsv="quotes"
              tableClassName="w-full min-w-[960px] text-sm"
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
                      icon={MessageSquare}
                      title={filtered ? 'No quote matches' : 'No quote requests yet'}
                      description={filtered ? 'Try another search or filter.' : undefined}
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
