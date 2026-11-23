'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, BadgeCheck, Inbox, Search, Unplug, X, type LucideIcon } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Tabs from '@/components/ui/Tabs';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import EmptyState from '@/components/ui/EmptyState';
import Pagination from '@/components/ui/Pagination';
import DateRangeFilter from '@/components/ui/DateRangeFilter';
import Tooltip from '@/components/ui/Tooltip';
import {
  DataTable,
  sortParams,
  type DataTableColumn,
  type ServerSort,
} from '@/components/ui/data-table';
import { PERM } from '@/constants/permissions';
import {
  superAdminVendorsService,
  type SaActivityConnect,
  type SaActivityRequest,
  type SaConnectSource,
  type SaFollowUpState,
} from '@/services/super-admin-vendors.service';
import type { VendorLeadStatus } from '@/services/vendor.service';
import {
  CONNECT_SOURCES,
  CONNECT_SOURCE_LABELS,
  FOLLOW_UP_HINTS,
  FOLLOW_UP_LABELS,
  FOLLOW_UP_STATES,
  FOLLOW_UP_VARIANTS,
  REQUEST_STATUSES,
  REQUEST_STATUS_LABELS,
  REQUEST_STATUS_VARIANTS,
  connectSourceLabel,
  followUpDetail,
  personName,
} from '@/components/super-admin/vendor-activity/labels';
import {
  useUrlDate,
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';

/**
 * Vendor activity (22 Nov 2026): every hiring request employers sent vendors
 * (the vendor's inbound, the employer's outbound) and every employer a vendor
 * connected with (the vendor's outbound, the employer's inbound), searchable
 * and filterable, with where each accepted request stands in the hire
 * follow-up. Each row names both sides, so it needs `vendors.leads` as well
 * as `vendors.view` (as the API does).
 *
 * `?vendor=` (a vendor profile id) and `?company=` (an employer's company id)
 * narrow both tabs: the vendor page, an employer's Vendors tab and the
 * follow-up counts link here with them.
 */
type Tab = 'requests' | 'connects';
const TABS: readonly Tab[] = ['requests', 'connects'];

const STATUS_VALUES = ['', ...REQUEST_STATUSES] as const;
const FOLLOW_UP_VALUES = ['', ...FOLLOW_UP_STATES] as const;
const SOURCE_VALUES = ['', ...CONNECT_SOURCES] as const;

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

/** A 'yyyy-MM-dd' picked in the filter as the start or end of that day in IST */
const dayBound = (day: string, end: boolean) =>
  day ? new Date(`${day}T${end ? '23:59:59' : '00:00:00'}+05:30`).toISOString() : undefined;

export default function VendorActivityPage() {
  const [tab, setTab] = useUrlParam<Tab>('tab', 'requests', TABS);
  const [query, setQuery, q] = useUrlSearch('q', { resetKeys: ['page'] });
  const [from, setFrom] = useUrlDate('from');
  const [to, setTo] = useUrlDate('to');
  // Set by the links from a vendor's page or an employer's Vendors tab; cleared
  // from the chips above the results (ScopeChips)
  const [vendor] = useUrlParam('vendor', '');
  const [company] = useUrlParam('company', '');
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', 25);
  const [sort, setSort] = useUrlServerSort();

  const resetPage = () => setPage(1);
  const shared = {
    q: q || undefined,
    vendorProfileId: vendor || undefined,
    companyId: company || undefined,
    from: dayBound(from, false),
    to: dayBound(to, true),
    ...sortParams(sort),
    page,
    limit: pageSize,
  };

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.VENDORS_LEADS}
      requiredAnyPermission={[PERM.VENDORS_VIEW]}
    >
      <div className="space-y-6">
        <div>
          <Link
            href="/super-admin/vendors"
            className="text-primary mb-2 inline-flex items-center gap-1 text-sm hover:underline"
          >
            <ArrowLeft className="h-4 w-4" /> Vendors
          </Link>
          <h1 className="text-2xl font-bold text-[var(--text)]">Vendor activity</h1>
          <p className="mt-1 max-w-3xl text-sm text-[var(--text-muted)]">
            Hiring requests employers sent to vendors, with each vendor&apos;s answer and the
            &ldquo;Did you hire through them?&rdquo; follow-up, and the employers vendors connected
            with to unlock their contact details.
          </p>
        </div>

        <Tabs
          tabs={[
            { key: 'requests', label: 'Requests (employers → vendors)' },
            { key: 'connects', label: 'Connects (vendors → employers)' },
          ]}
          activeTab={tab}
          onChange={(key) => {
            setTab(key as Tab);
            // Each tab sorts by its own columns
            setSort(null);
            resetPage();
          }}
          variant="underline"
        />

        <Card padding="md">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-full sm:w-72">
              <Input
                type="search"
                placeholder={
                  tab === 'requests'
                    ? 'Search requirement, vendor, employer or job…'
                    : 'Search company, vendor or vendor email…'
                }
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                leftIcon={<Search className="h-4 w-4" />}
                aria-label="Search"
              />
            </div>
            {tab === 'requests' ? (
              <RequestFilters onChange={resetPage} />
            ) : (
              <ConnectFilters onChange={resetPage} />
            )}
            <DateRangeFilter
              label={tab === 'requests' ? 'Sent' : 'Connected'}
              from={from}
              to={to}
              onFromChange={(v) => {
                setFrom(v);
                resetPage();
              }}
              onToChange={(v) => {
                setTo(v);
                resetPage();
              }}
            />
          </div>
        </Card>

        {tab === 'requests' ? (
          <RequestsTable
            shared={shared}
            sort={sort}
            onSort={(next) => {
              setSort(next);
              resetPage();
            }}
            page={page}
            pageSize={pageSize}
            onPage={setPage}
            onPageSize={(s) => {
              setPageSize(s);
              resetPage();
            }}
          />
        ) : (
          <ConnectsTable
            shared={shared}
            sort={sort}
            onSort={(next) => {
              setSort(next);
              resetPage();
            }}
            page={page}
            pageSize={pageSize}
            onPage={setPage}
            onPageSize={(s) => {
              setPageSize(s);
              resetPage();
            }}
          />
        )}
      </div>
    </DashboardLayout>
  );
}

type SharedFilters = {
  q?: string;
  vendorProfileId?: string;
  companyId?: string;
  from?: string;
  to?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  page: number;
  limit: number;
};

interface TableProps {
  shared: SharedFilters;
  sort: ServerSort | null;
  onSort: (next: ServerSort | null) => void;
  page: number;
  pageSize: number;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
}

/**
 * The one-vendor and one-employer filters as chips with a clear button, named
 * from the rows (every row shares the vendor or employer they narrow to).
 */
function ScopeChips({
  vendorName,
  companyName,
  onClear,
}: {
  vendorName?: string | null;
  companyName?: string | null;
  onClear: () => void;
}) {
  const [vendor, setVendor] = useUrlParam('vendor', '');
  const [company, setCompany] = useUrlParam('company', '');
  if (!vendor && !company) return null;
  return (
    <div className="mb-3 flex flex-wrap gap-2">
      {vendor && (
        <ScopeChip
          label={vendorName ? `Vendor: ${vendorName}` : 'One vendor'}
          onClear={() => {
            setVendor('');
            onClear();
          }}
        />
      )}
      {company && (
        <ScopeChip
          label={companyName ? `Employer: ${companyName}` : 'One employer'}
          onClear={() => {
            setCompany('');
            onClear();
          }}
        />
      )}
    </div>
  );
}

function ScopeChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-secondary)] py-1 pr-1 pl-3 text-xs font-medium text-[var(--text)]">
      {label}
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={onClear}
        aria-label={`Clear: ${label}`}
        className="h-6 w-6 p-0"
      >
        <X className="h-3.5 w-3.5" />
      </Button>
    </span>
  );
}

// ── Requests ────────────────────────────────────────────────────────────

function RequestFilters({ onChange }: { onChange: () => void }) {
  const [status, setStatus] = useUrlParam('status', '', STATUS_VALUES);
  const [followUp, setFollowUp] = useUrlParam('followUp', '', FOLLOW_UP_VALUES);
  return (
    <>
      <div className="w-full sm:w-48">
        <Select
          size="sm"
          value={status}
          onChange={(v) => {
            setStatus(v);
            onChange();
          }}
          options={REQUEST_STATUSES.map((s) => ({ value: s, label: REQUEST_STATUS_LABELS[s] }))}
          placeholder="Any status"
          clearable
        />
      </div>
      <div className="w-full sm:w-56">
        <Select
          size="sm"
          value={followUp}
          onChange={(v) => {
            setFollowUp(v);
            onChange();
          }}
          options={FOLLOW_UP_STATES.map((s) => ({ value: s, label: FOLLOW_UP_LABELS[s] }))}
          placeholder="Any follow-up"
          clearable
        />
      </div>
    </>
  );
}

function RequestsTable(props: TableProps) {
  const [status] = useUrlParam('status', '', STATUS_VALUES);
  const [followUp] = useUrlParam('followUp', '', FOLLOW_UP_VALUES);
  const filters = {
    ...props.shared,
    status: (status || undefined) as VendorLeadStatus | undefined,
    followUp: (followUp || undefined) as SaFollowUpState | undefined,
  };
  const { data, isLoading, isError } = useQuery({
    queryKey: ['super-admin', 'vendor-activity', 'requests', filters],
    queryFn: () => superAdminVendorsService.activityRequests(filters),
  });

  const columns: DataTableColumn<SaActivityRequest>[] = [
    {
      id: 'sent',
      header: 'Sent',
      sortKey: 'sent',
      value: (r) => r.createdAt,
      exportValue: (r) => when(r.createdAt),
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4 text-xs whitespace-nowrap text-[var(--text-secondary)]',
      cell: (r) => when(r.createdAt),
    },
    {
      id: 'employer',
      header: 'Employer (sent it)',
      sortKey: 'employer',
      value: (r) => r.employer.companyProfile?.companyName ?? personName(r.employer),
      exportValue: (r) =>
        `${r.employer.companyProfile?.companyName ?? personName(r.employer)} <${r.employer.email}>`,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
      cell: (r) => (
        <div className="min-w-0">
          <Link
            href={`/super-admin/users/${r.employer.id}?tab=vendors`}
            className="hover:text-primary font-medium text-[var(--text)] hover:underline"
          >
            {r.employer.companyProfile?.companyName ?? personName(r.employer)}
          </Link>
          <p className="truncate text-xs text-[var(--text-muted)]">{r.employer.email}</p>
        </div>
      ),
    },
    {
      id: 'vendor',
      header: 'Vendor (received it)',
      sortKey: 'vendor',
      value: (r) => r.vendorProfile.businessName,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
      cell: (r) => (
        <Link
          href={`/super-admin/vendors/${r.vendorProfile.id}`}
          className="hover:text-primary inline-flex items-center gap-1 font-medium text-[var(--text)] hover:underline"
        >
          {r.vendorProfile.businessName}
          {r.vendorProfile.isVerified && (
            <BadgeCheck className="h-3.5 w-3.5 text-blue-600" aria-label="Verified vendor" />
          )}
        </Link>
      ),
    },
    {
      id: 'request',
      header: 'Request',
      value: (r) => r.requirementText,
      exportValue: (r) =>
        [
          r.requirementText,
          r.jobPost ? `Job: ${r.jobPost.title}` : null,
          r.responseText ? `Reply: ${r.responseText}` : null,
        ]
          .filter(Boolean)
          .join(' | '),
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
      cell: (r) => (
        <div className="max-w-md min-w-56">
          <p className="line-clamp-2 text-sm text-[var(--text)]">{r.requirementText}</p>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {r.jobPost ? `Job: ${r.jobPost.title}` : 'No job linked'}
          </p>
          {r.responseText && (
            <p className="mt-1 line-clamp-2 text-xs text-[var(--text-secondary)]">
              Vendor: {r.responseText}
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      sortKey: 'status',
      value: (r) => REQUEST_STATUS_LABELS[r.status],
      exportValue: (r) =>
        `${REQUEST_STATUS_LABELS[r.status]}${r.respondedAt ? ` (${when(r.respondedAt)})` : ''}`,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
      cell: (r) => (
        <div>
          <Badge variant={REQUEST_STATUS_VARIANTS[r.status]} size="sm">
            {REQUEST_STATUS_LABELS[r.status]}
          </Badge>
          {r.respondedAt && (
            <p className="mt-1 text-xs whitespace-nowrap text-[var(--text-muted)]">
              Answered {when(r.respondedAt)}
            </p>
          )}
          {r.status === 'PENDING' && r.expiresAt && (
            <p className="mt-1 text-xs whitespace-nowrap text-[var(--text-muted)]">
              Expires {when(r.expiresAt)}
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'followUp',
      header: 'Hire follow-up',
      value: (r) => (r.followUp ? FOLLOW_UP_LABELS[r.followUp] : null),
      exportValue: (r) =>
        r.followUp
          ? [FOLLOW_UP_LABELS[r.followUp], followUpDetail(r)].filter(Boolean).join(' · ')
          : null,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
      cell: (r) =>
        r.followUp ? (
          <div>
            <Tooltip content={FOLLOW_UP_HINTS[r.followUp]}>
              <Badge variant={FOLLOW_UP_VARIANTS[r.followUp]} size="sm">
                {FOLLOW_UP_LABELS[r.followUp]}
              </Badge>
            </Tooltip>
            {followUpDetail(r) && (
              <p className="mt-1 text-xs whitespace-nowrap text-[var(--text-muted)]">
                {followUpDetail(r)}
              </p>
            )}
          </div>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">Only for accepted requests</span>
        ),
    },
  ];

  return (
    <ResultCard
      isLoading={isLoading}
      isError={isError}
      empty={!data || data.items.length === 0}
      emptyIcon={Inbox}
      emptyTitle="No requests match"
      summary={
        <>
          <ScopeChips
            vendorName={data?.items[0]?.vendorProfile.businessName}
            companyName={data?.items[0]?.employer.companyProfile?.companyName}
            onClear={() => props.onPage(1)}
          />
          {data && (
            <CountsLine
              total={data.pagination.total}
              noun="request"
              counts={REQUEST_STATUSES.map((s) => [
                REQUEST_STATUS_LABELS[s],
                data.statusCounts[s] ?? 0,
              ])}
            />
          )}
        </>
      }
    >
      {data && (
        <>
          <DataTable
            id="sa-vendor-activity-requests"
            mode="server"
            data={data.items}
            columns={columns}
            rowKey={(r) => r.id}
            serverSort={{ value: props.sort, onChange: props.onSort }}
            exportCsv="vendor-requests"
            headRowClassName="border-b border-[var(--border)] text-left text-xs tracking-wider text-[var(--text-muted)] uppercase"
            rowClassName="border-b border-[var(--border)] align-top"
          />
          <Pager {...props} total={data.pagination.total} pages={data.pagination.pages} />
        </>
      )}
    </ResultCard>
  );
}

// ── Connects ────────────────────────────────────────────────────────────

function ConnectFilters({ onChange }: { onChange: () => void }) {
  const [source, setSource] = useUrlParam('source', '', SOURCE_VALUES);
  return (
    <div className="w-full sm:w-64">
      <Select
        size="sm"
        value={source}
        onChange={(v) => {
          setSource(v);
          onChange();
        }}
        options={CONNECT_SOURCES.map((s) => ({ value: s, label: CONNECT_SOURCE_LABELS[s] }))}
        placeholder="Connected from anywhere"
        clearable
      />
    </div>
  );
}

function ConnectsTable(props: TableProps) {
  const [source] = useUrlParam('source', '', SOURCE_VALUES);
  const filters = {
    ...props.shared,
    source: (source || undefined) as SaConnectSource | undefined,
  };
  const { data, isLoading, isError } = useQuery({
    queryKey: ['super-admin', 'vendor-activity', 'connects', filters],
    queryFn: () => superAdminVendorsService.activityConnects(filters),
  });

  const columns: DataTableColumn<SaActivityConnect>[] = [
    {
      id: 'connected',
      header: 'Connected',
      sortKey: 'connected',
      value: (c) => c.createdAt,
      exportValue: (c) => when(c.createdAt),
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4 text-xs whitespace-nowrap text-[var(--text-secondary)]',
      cell: (c) => when(c.createdAt),
    },
    {
      id: 'vendor',
      header: 'Vendor (connected)',
      value: (c) => c.vendorUser.vendorProfile?.businessName ?? c.vendorUser.email,
      exportValue: (c) =>
        `${c.vendorUser.vendorProfile?.businessName ?? 'No vendor profile'} <${c.vendorUser.email}>`,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
      cell: (c) => (
        <div className="min-w-0">
          {c.vendorUser.vendorProfile ? (
            <Link
              href={`/super-admin/vendors/${c.vendorUser.vendorProfile.id}`}
              className="hover:text-primary inline-flex items-center gap-1 font-medium text-[var(--text)] hover:underline"
            >
              {c.vendorUser.vendorProfile.businessName}
              {c.vendorUser.vendorProfile.isVerified && (
                <BadgeCheck className="h-3.5 w-3.5 text-blue-600" aria-label="Verified vendor" />
              )}
            </Link>
          ) : (
            <span className="font-medium text-[var(--text)]">No vendor profile</span>
          )}
          <p className="truncate text-xs text-[var(--text-muted)]">{c.vendorUser.email}</p>
        </div>
      ),
    },
    {
      id: 'company',
      header: 'Employer (unlocked)',
      sortKey: 'company',
      value: (c) => c.company.companyName,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
      cell: (c) => (
        <div className="min-w-0">
          {c.company.userId ? (
            <Link
              href={`/super-admin/users/${c.company.userId}?tab=vendors`}
              className="hover:text-primary inline-flex items-center gap-1 font-medium text-[var(--text)] hover:underline"
            >
              {c.company.companyName}
              {c.company.isVerified && (
                <BadgeCheck className="h-3.5 w-3.5 text-blue-600" aria-label="Verified company" />
              )}
            </Link>
          ) : (
            <span className="font-medium text-[var(--text)]">{c.company.companyName}</span>
          )}
          {!c.company.openToVendors && (
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Has since left the marketplace
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'source',
      header: 'From',
      sortKey: 'source',
      value: (c) => connectSourceLabel(c.source),
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4 text-sm text-[var(--text-secondary)]',
      cell: (c) => connectSourceLabel(c.source),
    },
    {
      id: 'actor',
      header: 'By',
      value: (c) => (c.actor ? (c.actor.name ?? c.actor.email) : null),
      exportValue: (c) => (c.actor ? `${c.actor.name ?? ''} <${c.actor.email}>`.trim() : null),
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
      cell: (c) =>
        c.actor ? (
          <div className="min-w-0">
            <p className="text-sm text-[var(--text)]">{c.actor.name ?? c.actor.email}</p>
            {c.actor.name && (
              <p className="truncate text-xs text-[var(--text-muted)]">{c.actor.email}</p>
            )}
          </div>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">—</span>
        ),
    },
  ];

  return (
    <ResultCard
      isLoading={isLoading}
      isError={isError}
      empty={!data || data.items.length === 0}
      emptyIcon={Unplug}
      emptyTitle="No connects match"
      summary={
        <>
          <ScopeChips
            vendorName={data?.items[0]?.vendorUser.vendorProfile?.businessName}
            companyName={data?.items[0]?.company.companyName}
            onClear={() => props.onPage(1)}
          />
          {data && (
            <CountsLine
              total={data.pagination.total}
              noun="connect"
              counts={CONNECT_SOURCES.map((s) => [
                CONNECT_SOURCE_LABELS[s],
                data.sourceCounts[s] ?? 0,
              ])}
            />
          )}
        </>
      }
    >
      {data && (
        <>
          <DataTable
            id="sa-vendor-activity-connects"
            mode="server"
            data={data.items}
            columns={columns}
            rowKey={(c) => c.id}
            serverSort={{ value: props.sort, onChange: props.onSort }}
            exportCsv="vendor-connects"
            headRowClassName="border-b border-[var(--border)] text-left text-xs tracking-wider text-[var(--text-muted)] uppercase"
            rowClassName="border-b border-[var(--border)] align-top"
          />
          <Pager {...props} total={data.pagination.total} pages={data.pagination.pages} />
        </>
      )}
    </ResultCard>
  );
}

// ── Shared pieces ───────────────────────────────────────────────────────

function ResultCard({
  isLoading,
  isError,
  empty,
  emptyIcon,
  emptyTitle,
  summary,
  children,
}: {
  isLoading: boolean;
  isError: boolean;
  empty: boolean;
  emptyIcon: LucideIcon;
  emptyTitle: string;
  summary: React.ReactNode;
  children: React.ReactNode;
}) {
  if (isLoading) {
    return (
      <Card padding="lg" className="flex justify-center">
        <Spinner />
      </Card>
    );
  }
  if (isError) {
    return (
      <Card padding="lg">
        <EmptyState
          icon={emptyIcon}
          title="Couldn't load the activity"
          description="Try again in a moment."
        />
      </Card>
    );
  }
  return (
    <Card padding="md">
      {summary}
      {empty ? (
        <EmptyState
          icon={emptyIcon}
          title={emptyTitle}
          description="Try other filters, or clear the dates."
        />
      ) : (
        children
      )}
    </Card>
  );
}

/** "12 requests · Accepted 3 · Declined 1 …": each value under the other filters */
function CountsLine({
  total,
  noun,
  counts,
}: {
  total: number;
  noun: string;
  counts: Array<[string, number]>;
}) {
  return (
    <p className="mb-3 text-xs text-[var(--text-muted)]">
      <span className="font-semibold text-[var(--text)]">
        {total} {noun}
        {total === 1 ? '' : 's'}
      </span>
      {counts
        .filter(([, n]) => n > 0)
        .map(([label, n]) => (
          <span key={label}>
            {' · '}
            {label} {n}
          </span>
        ))}
    </p>
  );
}

function Pager({
  page,
  pageSize,
  onPage,
  onPageSize,
  total,
  pages,
}: TableProps & { total: number; pages: number }) {
  if (pages <= 0) return null;
  return (
    <div className="mt-4">
      <Pagination
        currentPage={page}
        totalPages={pages}
        onPageChange={onPage}
        totalItems={total}
        pageSize={pageSize}
        onPageSizeChange={onPageSize}
      />
    </div>
  );
}
