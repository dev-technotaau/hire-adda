'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Building2, Plus, Settings } from 'lucide-react';
import Button from '@/components/ui/Button';
import {
  CountTabs,
  FilterSelect,
  Kpi,
  Pager,
  SearchBox,
  T,
  TableState,
  XjPage,
  errMsg,
  fmtAgo,
  PAGER_SIZES,
} from '@/components/super-admin/external-jobs/ui';
import { showToast } from '@/components/ui/Toast';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import {
  AssistedStatusBadge,
  STATUS_OPTIONS,
  fmtDate,
  fmtShort,
  hoursText,
} from '@/components/assisted-hiring/shared';
import NewRequestModal from '@/components/assisted-hiring/staff/NewRequestModal';
import {
  assistedHiringService,
  type AssistedHiringStatus,
  type AssistedQueueItem,
  type AssistedQueueSort,
  type AssistedQueueView,
} from '@/services/assisted-hiring.service';
import { SA_QUEUE_KEY, SA_STATS_KEY, saRequestKey } from '@/hooks/use-assisted-hiring';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import {
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';

const QUEUE_VIEWS: readonly AssistedQueueView[] = [
  'open',
  'mine',
  'unclaimed',
  'overdue',
  'due_soon',
  'closed',
  'all',
];

/**
 * Super Admin → Assisted Hiring: the requests to work, most urgent first,
 * with what each needs (a specialist, a call, a delivery before its
 * validity ends) and the service levels they are measured against.
 */

const SORT_OPTIONS: Array<{ value: AssistedQueueSort; label: string }> = [
  { value: 'priority', label: 'Most urgent first' },
  { value: 'expiry', label: 'Validity ending first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'newest', label: 'Newest first' },
];

/** What a request needs now, most pressing first. */
function Flags({ r }: { r: AssistedQueueItem }) {
  const flags: Array<{ text: string; tone: 'red' | 'amber' | 'blue' }> = [];
  if (r.sla.overdue && r.sla.hoursLeft !== null) {
    flags.push({ text: `Overdue ${hoursText(r.sla.hoursLeft)}`, tone: 'red' });
  } else if (r.sla.dueSoon && r.sla.hoursLeft !== null) {
    flags.push({ text: `Due in ${hoursText(r.sla.hoursLeft)}`, tone: 'amber' });
  }
  if (r.sla.unclaimedTooLong) flags.push({ text: 'Needs a specialist', tone: 'red' });
  if (r.sla.callNotBooked) flags.push({ text: 'Call not booked', tone: 'amber' });
  if (!r.briefSubmitted && r.status !== 'COMPLETED' && r.status !== 'CANCELLED') {
    flags.push({ text: 'No brief yet', tone: 'blue' });
  }
  if (r.moreRequestedAt && r.status === 'IN_PROGRESS') {
    flags.push({ text: 'More profiles asked', tone: 'blue' });
  }
  if (flags.length === 0) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {flags.map((f) => (
        <span
          key={f.text}
          className={
            f.tone === 'red'
              ? 'rounded bg-red-50 px-1.5 py-0.5 text-xs font-medium text-red-700'
              : f.tone === 'amber'
                ? 'rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800'
                : 'rounded bg-blue-50 px-1.5 py-0.5 text-xs font-medium text-blue-800'
          }
        >
          {f.text}
        </span>
      ))}
    </div>
  );
}

export default function SuperAdminAssistedHiringPage() {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const [view, setView] = useUrlParam<AssistedQueueView>('tab', 'open', QUEUE_VIEWS);
  // Search, filters, sort and page live in the address (the search after a
  // pause), so a reload or coming back from a request finds the queue as left
  const [status, setStatus] = useUrlParam(
    'status',
    '',
    STATUS_OPTIONS.map((o) => o.value),
  );
  const [assignee, setAssignee] = useUrlParam('assignee', '');
  const [sort, setSort] = useUrlParam<AssistedQueueSort>(
    'order',
    'priority',
    SORT_OPTIONS.map((o) => o.value),
  );
  // A column picked in the table header; the sort menu clears it
  const [columnSort, setColumnSort] = useUrlServerSort();
  const [q, setQ, search] = useUrlSearch('q', { delay: 350 });
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 25, PAGER_SIZES);
  const [newOpen, setNewOpen] = useState(false);
  const [claiming, setClaiming] = useState<string | null>(null);

  const stats = useQuery({
    queryKey: SA_STATS_KEY,
    queryFn: () => assistedHiringService.superAdmin.stats(),
    refetchInterval: 60_000,
  });
  const specialists = useQuery({
    queryKey: [...SA_STATS_KEY, 'specialists'],
    queryFn: () => assistedHiringService.superAdmin.specialists(),
    staleTime: 5 * 60_000,
  });
  const { data, isLoading, error } = useQuery({
    queryKey: [...SA_QUEUE_KEY, { view, status, assignee, sort, columnSort, search, page, limit }],
    queryFn: () =>
      assistedHiringService.superAdmin.list({
        view,
        status: (status || undefined) as AssistedHiringStatus | undefined,
        assignee: assignee || undefined,
        sort,
        ...sortParams(columnSort),
        q: search || undefined,
        page,
        limit,
      }),
    placeholderData: (prev) => prev,
    refetchInterval: 60_000,
  });
  const rows = data?.items ?? [];
  const s = stats.data;

  const columns: DataTableColumn<AssistedQueueItem>[] = [
    {
      id: 'request',
      header: 'Request',
      sortKey: 'reference',
      value: (r) => r.reference ?? r.id.slice(0, 8),
      exportValue: (r) => `${r.reference ?? r.id.slice(0, 8)} ${r.roleTitle ?? ''}`.trim(),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          <Link
            href={ROUTES.SUPER_ADMIN.ASSISTED_HIRING_DETAIL(r.id)}
            className={`${T.link} font-mono`}
          >
            {r.reference ?? r.id.slice(0, 8)}
          </Link>
          <div className="max-w-xs text-sm text-[var(--text)]">
            {r.roleTitle ?? <span className="text-[var(--text-muted)]">Role not given yet</span>}
          </div>
          {(r.rolesCount ?? 1) > 1 && (
            <div className="max-w-xs text-xs text-[var(--text-secondary)]">
              {r.rolesCount} roles · {r.vacancies} vacancies
              {r.roleTitles?.length ? `: ${r.roleTitles.join(', ')}` : ''}
            </div>
          )}
          <div className="text-xs text-[var(--text-muted)]">
            {fmtAgo(r.createdAt)}
            {r.source === 'MANUAL' && ' · opened by hand'}
            {r.preferredLocation && ` · ${r.preferredLocation}`}
          </div>
          <Flags r={r} />
        </>
      ),
    },
    {
      id: 'company',
      header: 'Company',
      sortKey: 'company',
      value: (r) => r.company?.name ?? null,
      exportValue: (r) => `${r.company?.name ?? 'No company'} (${r.employer.email})`,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-[var(--bg-secondary)]">
            {r.company?.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={r.company.logo} alt="" className="h-full w-full object-contain" />
            ) : (
              <Building2 className="h-4 w-4 text-[var(--text-muted)]" />
            )}
          </span>
          <div className="min-w-0">
            <div className="font-medium text-[var(--text)]">
              {r.company?.name ?? 'No company'}
              {r.company?.verified && (
                <BadgeCheck
                  className="ml-1 inline h-3.5 w-3.5 text-emerald-600"
                  aria-label="Verified"
                />
              )}
            </div>
            <div className="text-xs text-[var(--text-muted)]">{r.employer.email}</div>
          </div>
        </div>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      sortKey: 'status',
      value: (r) => r.status,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => <AssistedStatusBadge status={r.status} size="sm" />,
    },
    {
      id: 'specialist',
      header: 'Specialist',
      sortKey: 'specialist',
      value: (r) => r.assignee?.name ?? null,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) =>
        r.assignee ? (
          <span className="text-[var(--text)]">{r.assignee.name}</span>
        ) : r.status === 'COMPLETED' || r.status === 'CANCELLED' ? (
          <span className="text-[var(--text-muted)]">—</span>
        ) : can(PERM.ASSISTED_HIRING_CLAIM) ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => claim(r.id)}
            isLoading={claiming === r.id}
            disabled={claiming !== null}
          >
            Take it
          </Button>
        ) : (
          <span className="text-xs font-medium text-amber-700">Unclaimed</span>
        ),
    },
    {
      id: 'call',
      header: 'Call',
      type: 'date',
      sortKey: 'call',
      value: (r) => r.callScheduledAt,
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs whitespace-nowrap`,
      cell: (r) =>
        r.callScheduledAt ? (
          fmtShort(r.callScheduledAt)
        ) : (
          <span className="text-[var(--text-muted)]">—</span>
        ),
    },
    {
      id: 'profiles',
      header: 'Profiles',
      type: 'number',
      value: (r) => r.matchedCount,
      exportValue: (r) =>
        `${r.deliveredCount} sent / ${r.matchedCount}${r.profilesCommitted ? ` (${r.profilesCommitted} promised)` : ''}`,
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs whitespace-nowrap`,
      cell: (r) =>
        r.matchedCount === 0 ? (
          <span className="text-[var(--text-muted)]">
            {r.profilesCommitted ? `0 / ${r.profilesCommitted} promised` : '—'}
          </span>
        ) : (
          <>
            {r.deliveredCount} sent / {r.matchedCount}
            {r.profilesCommitted ? (
              <span className="block text-[var(--text-muted)]">{r.profilesCommitted} promised</span>
            ) : null}
          </>
        ),
    },
    {
      id: 'validity',
      header: 'Validity',
      type: 'date',
      sortKey: 'validity',
      sortDescFirst: false,
      value: (r) => r.expiresAt,
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs whitespace-nowrap`,
      cell: (r) =>
        r.expiresAt ? (
          <span className={r.sla.overdue ? 'font-medium text-red-700' : undefined}>
            {fmtDate(r.expiresAt)}
          </span>
        ) : (
          <span className="text-[var(--text-muted)]">—</span>
        ),
    },
    {
      id: 'created',
      header: 'Opened',
      type: 'date',
      sortKey: 'createdAt',
      defaultHidden: true,
      value: (r) => r.createdAt,
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs whitespace-nowrap`,
      cell: (r) => fmtDate(r.createdAt),
    },
  ];

  const claim = async (id: string) => {
    setClaiming(id);
    try {
      const next = await assistedHiringService.superAdmin.claim(id);
      qc.setQueryData(saRequestKey(id), next);
      await Promise.all([
        qc.invalidateQueries({ queryKey: SA_QUEUE_KEY }),
        qc.invalidateQueries({ queryKey: SA_STATS_KEY }),
      ]);
      showToast.success(`${next.reference ?? 'Request'} is yours`);
    } catch (e) {
      showToast.error(errMsg(e, 'The request was not claimed'));
    } finally {
      setClaiming(null);
    }
  };

  const reset =
    <V,>(set: (v: V) => void) =>
    (v: V) => {
      set(v);
      setPage(1);
    };

  return (
    <XjPage
      title="Assisted Hiring"
      description="Done-for-you sourcing requests: a specialist takes each one, books the requirement call, sources and delivers matched profiles before the validity ends."
      permission={PERM.ASSISTED_HIRING_VIEW}
      actions={
        <>
          <Link href={ROUTES.SUPER_ADMIN.ASSISTED_HIRING_SETTINGS}>
            <Button variant="outline" size="sm" leftIcon={<Settings className="h-4 w-4" />}>
              Settings
            </Button>
          </Link>
          {can(PERM.ASSISTED_HIRING_CREATE) && (
            <Button
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setNewOpen(true)}
            >
              Open a request
            </Button>
          )}
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        <Kpi label="Open" value={s?.open ?? '—'} />
        <Kpi
          label="Need a specialist"
          value={s?.unclaimed ?? '—'}
          tone={s?.unclaimed ? 'warning' : undefined}
          hint={s ? `Target: within ${s.sla.claimWithinHours} h` : undefined}
        />
        <Kpi label="Mine" value={s?.mine ?? '—'} />
        <Kpi
          label="Overdue"
          value={s?.overdue ?? '—'}
          tone={s?.overdue ? 'error' : undefined}
          hint="Validity ended, nothing delivered"
        />
        <Kpi
          label="Due soon"
          value={s?.dueSoon ?? '—'}
          tone={s?.dueSoon ? 'warning' : undefined}
          hint={s ? `Ending within ${s.sla.dueSoonHours} h` : undefined}
        />
        <Kpi label="Calls today" value={s?.callsToday ?? '—'} />
        <Kpi label="Waiting for a brief" value={s?.awaitingBrief ?? '—'} />
      </div>
      {s && (
        <p className="text-xs text-[var(--text-muted)]">
          Last 30 days: {s.last30Days.delivered} delivered · {s.last30Days.completed} completed ·{' '}
          {s.last30Days.cancelled} cancelled
          {s.last30Days.avgHoursToClaim !== null &&
            ` · taken in ${s.last30Days.avgHoursToClaim} h on average`}
          {s.last30Days.avgHoursToFirstDelivery !== null &&
            ` · first delivery in ${s.last30Days.avgHoursToFirstDelivery} h`}
          {s.last30Days.avgRating !== null &&
            ` · rated ${s.last30Days.avgRating}/5 (${s.last30Days.ratings})`}
        </p>
      )}

      <CountTabs
        value={view}
        onChange={reset(setView)}
        tabs={[
          { key: 'open', label: 'Open', count: s?.open },
          { key: 'mine', label: 'Mine', count: s?.mine },
          { key: 'unclaimed', label: 'Unclaimed', count: s?.unclaimed },
          { key: 'overdue', label: 'Overdue', count: s?.overdue },
          { key: 'due_soon', label: 'Due soon', count: s?.dueSoon },
          { key: 'closed', label: 'Closed' },
          { key: 'all', label: 'All' },
        ]}
      />
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox
          value={q}
          onChange={reset(setQ)}
          placeholder="Reference, role, company or employer email"
          className="w-full sm:w-96"
        />
        <FilterSelect
          value={status}
          onChange={reset(setStatus)}
          placeholder="Any status"
          options={STATUS_OPTIONS}
          className="w-44"
        />
        <FilterSelect
          value={assignee}
          onChange={reset(setAssignee)}
          placeholder="Any specialist"
          options={(specialists.data ?? []).map((p) => ({
            value: p.id,
            label: `${p.name} (${p.openRequests} open)`,
          }))}
          className="w-56"
        />
        <FilterSelect
          value={sort}
          onChange={(v) => {
            setSort((v || 'priority') as AssistedQueueSort);
            setColumnSort(null);
          }}
          placeholder="Most urgent first"
          options={SORT_OPTIONS}
          className="w-52"
        />
      </div>

      <DataTable
        id="sa-assisted-hiring"
        mode="server"
        data={rows}
        columns={columns}
        rowKey={(r) => r.id}
        serverSort={{
          value: columnSort,
          onChange: (next) => {
            setColumnSort(next);
            setPage(1);
          },
        }}
        exportCsv="assisted-hiring-requests"
        className={T.wrap}
        tableClassName={T.table}
        headClassName={T.head}
        rowClassName={T.row}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!isLoading && rows.length === 0}
              emptyText={
                view === 'open' && !search && !status && !assignee
                  ? 'Nothing open. New requests land here as soon as they are bought.'
                  : 'No requests match.'
              }
            />
          )
        }
      />
      {data && (
        <Pager
          page={data.pagination.page}
          pages={data.pagination.pages}
          total={data.pagination.total}
          limit={data.pagination.limit}
          onPage={setPage}
          onLimit={(l) => {
            setLimit(l);
            setPage(1);
          }}
        />
      )}
      {stats.error && <p className="text-xs text-red-600">{errMsg(stats.error)}</p>}

      <NewRequestModal open={newOpen} onClose={() => setNewOpen(false)} />
    </XjPage>
  );
}
