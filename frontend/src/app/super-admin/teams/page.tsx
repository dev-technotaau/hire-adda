'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle,
  Search,
  UserPlus,
  Users,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Pagination from '@/components/ui/Pagination';
import Spinner from '@/components/ui/Spinner';
import EmptyState from '@/components/ui/EmptyState';
import Badge from '@/components/ui/Badge';
import RoleBadge from '@/components/team/RoleBadge';
import {
  superAdminTeamsService,
  type SaTeamFilter,
  type SaTeamRow,
  type SaTeamSort,
} from '@/services/super-admin-teams.service';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import {
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { cn, formatRelativeDate } from '@/lib/utils';
import { ROLE_LABEL, type TeamRole } from '@/constants/team-permissions';
import Tooltip from '@/components/ui/Tooltip';

const FILTERS: Array<{ key: SaTeamFilter; label: string }> = [
  { key: 'all', label: 'All companies' },
  { key: 'with_team', label: 'With a team' },
  { key: 'pending', label: 'Waiting invitations or requests' },
  { key: 'suspended', label: 'Suspended members' },
];

const SORTS = [
  { value: 'recent', label: 'Recently updated' },
  { value: 'name', label: 'Company name' },
  { value: 'created', label: 'Newest companies' },
];

const ROLE_ORDER: TeamRole[] = [
  'ADMIN',
  'RECRUITER',
  'HIRING_MANAGER',
  'BILLING_MANAGER',
  'VIEWER',
];

export default function SuperAdminTeamsPage() {
  // Search, filter, sort and page live in the address, so a reload or coming
  // back from a team finds the list as it was left
  const [query, setQuery] = useUrlSearch('q');
  const [filter, setFilter] = useUrlParam<SaTeamFilter>(
    'filter',
    'all',
    FILTERS.map((f) => f.key),
  );
  const [sort, setSort] = useUrlParam<SaTeamSort>(
    'order',
    'recent',
    SORTS.map((s) => s.value as SaTeamSort),
  );
  // A column picked in the table header; the sort menu clears it
  const [columnSort, setColumnSort] = useUrlServerSort();
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', 25);

  const { data, isLoading } = useQuery({
    queryKey: ['super-admin', 'teams', { query, filter, sort, columnSort, page, pageSize }],
    queryFn: () =>
      superAdminTeamsService.list({
        query: query || undefined,
        filter,
        sort,
        ...sortParams(columnSort),
        page,
        limit: pageSize,
      }),
  });
  const columns: DataTableColumn<SaTeamRow>[] = [
    {
      id: 'company',
      header: 'Company',
      sortKey: 'company',
      value: (row) => row.companyName,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
      cell: (row) => (
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 flex-none items-center justify-center overflow-hidden rounded-md bg-[var(--bg-secondary)]">
            {row.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={row.logo} alt={row.companyName} className="h-full w-full object-contain" />
            ) : (
              <Building2 className="h-4 w-4 text-[var(--text-muted)]" />
            )}
          </div>
          <div>
            <p className="font-medium text-[var(--text)]">
              {row.companyName}
              {row.isVerifiedCompany && (
                <CheckCircle
                  className="ml-1 inline h-3 w-3 text-blue-600"
                  aria-label="Verified company"
                />
              )}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Created {new Date(row.createdAt).toLocaleDateString('en-IN')}
              {row.integrityStatus !== 'CLEAR' && (
                <span className="ml-1 text-amber-700">
                  · {row.integrityStatus === 'RESTRICTED' ? 'restricted' : 'under review'}
                </span>
              )}
            </p>
          </div>
        </div>
      ),
    },
    {
      id: 'owner',
      header: 'Owner',
      sortKey: 'owner',
      value: (row) => row.ownerEmail,
      searchText: (row) => row.ownerName,
      exportValue: (row) => `${row.ownerName} <${row.ownerEmail}>`,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
      cell: (row) => (
        <>
          <p className="text-[var(--text)]">{row.ownerName}</p>
          <p className="text-xs text-[var(--text-muted)]">{row.ownerEmail}</p>
        </>
      ),
    },
    {
      id: 'team',
      header: 'Team',
      type: 'number',
      sortKey: 'team',
      value: (row) => row.activeMembers,
      exportValue: (row) =>
        `${row.activeMembers} active, ${row.suspendedMembers} suspended, ${row.formerMembers} former`,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
      cell: (row) => (
        <>
          <p className="text-[var(--text)]">
            <span className="font-semibold">{row.activeMembers}</span> active
            {row.suspendedMembers > 0 && (
              <span className="text-amber-700"> · {row.suspendedMembers} suspended</span>
            )}
            {row.formerMembers > 0 && (
              <span className="text-[var(--text-muted)]"> · {row.formerMembers} former</span>
            )}
          </p>
          <div className="mt-1 flex flex-wrap gap-1">
            {ROLE_ORDER.filter((r) => row.roles[r]).map((r) => (
              <RoleBadge key={r} role={r} size="xs" label={`${ROLE_LABEL[r]} · ${row.roles[r]}`} />
            ))}
          </div>
        </>
      ),
    },
    {
      id: 'waiting',
      header: 'Waiting',
      type: 'number',
      value: (row) => row.pendingInvites + row.pendingJoinRequests,
      exportValue: (row) =>
        `${row.pendingInvites} invited, ${row.pendingJoinRequests} asking to join`,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
      cell: (row) =>
        row.pendingInvites + row.pendingJoinRequests === 0 ? (
          <span className="text-xs text-[var(--text-muted)]">none</span>
        ) : (
          <div className="space-y-1 text-xs">
            {row.pendingInvites > 0 && (
              <Badge variant="warning" size="sm">
                {row.pendingInvites} invited
              </Badge>
            )}
            {row.pendingJoinRequests > 0 && (
              <p className="flex items-center gap-1 text-amber-700">
                <UserPlus className="h-3 w-3" /> {row.pendingJoinRequests} asking to join
              </p>
            )}
          </div>
        ),
    },
    {
      id: 'seats',
      header: <>Seats &amp; plan</>,
      label: 'Seats & plan',
      type: 'number',
      value: (row) => row.totalSeats,
      exportValue: (row) =>
        `${row.totalSeats}${row.multiSeat ? (row.seatLimit !== null ? ` of ${row.seatLimit}` : ' (no cap)') : ''}${row.planNames.length ? ` · ${row.planNames.join(', ')}` : ''}`,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
      cell: (row) => (
        <>
          <p className="text-[var(--text)]">
            {row.totalSeats}
            {row.multiSeat ? (row.seatLimit !== null ? ` of ${row.seatLimit}` : ' · no cap') : ''}
          </p>
          {row.overLimit ? (
            <Badge variant="error" size="sm" className="mt-1">
              <AlertTriangle className="mr-1 h-3 w-3" />
              {row.multiSeat ? 'Over the seat limit' : 'No team plan'}
            </Badge>
          ) : row.ownerHasActivePlan ? (
            <Tooltip content={row.planNames.join(', ')}>
              <p className="mt-1 truncate text-xs text-[var(--text-muted)]">
                {row.planNames.join(', ')}
              </p>
            </Tooltip>
          ) : (
            <Badge variant="neutral" size="sm" className="mt-1">
              <AlertCircle className="mr-1 h-3 w-3" /> No plan
            </Badge>
          )}
        </>
      ),
    },
    {
      id: 'lastChange',
      header: 'Last change',
      type: 'date',
      sortKey: 'updatedAt',
      value: (row) => row.lastActivityAt,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4 text-xs text-[var(--text-muted)]',
      cell: (row) => (row.lastActivityAt ? formatRelativeDate(row.lastActivityAt) : '—'),
    },
    {
      id: 'created',
      header: 'Created',
      type: 'date',
      sortKey: 'createdAt',
      defaultHidden: true,
      value: (row) => row.createdAt,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4 text-xs text-[var(--text-muted)]',
      cell: (row) => new Date(row.createdAt).toLocaleDateString('en-IN'),
    },
    {
      id: 'open',
      header: '',
      label: 'Open',
      pin: 'end',
      headerClassName: 'pb-2',
      cellClassName: 'py-3 text-right',
      cell: (row) => (
        <Link
          href={`/super-admin/teams/${row.companyId}`}
          className="text-primary inline-flex items-center gap-1 text-sm font-medium hover:underline"
        >
          Open <ArrowRight className="h-3 w-3" />
        </Link>
      ),
    },
  ];

  const { data: stats } = useQuery({
    queryKey: ['super-admin', 'teams', 'stats'],
    queryFn: () => superAdminTeamsService.stats(),
    staleTime: 60_000,
  });

  return (
    <DashboardLayout requiredRole={['ADMIN', 'SUPER_ADMIN']} requiredPermission="teams.view">
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">Teams</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Every employer company&apos;s team: owners, members and their roles, invitations,
            requests to join, seats against the plan, and what changed.
          </p>
        </div>

        {stats && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Tile label="Companies with a team" value={stats.teams} />
            <Tile label="Active members" value={stats.activeMembers} />
            <Tile
              label="Suspended members"
              value={stats.suspendedMembers}
              tone={stats.suspendedMembers ? 'amber' : undefined}
            />
            <Tile label="Open invitations" value={stats.pendingInvitations} />
            <Tile
              label="Requests to join waiting"
              value={stats.pendingJoinRequests}
              tone={stats.pendingJoinRequests ? 'amber' : undefined}
            />
            <Tile
              label="Invitations accepted (30 days)"
              value={stats.last30Days.invitationsAccepted}
              sub={`of ${stats.last30Days.invitationsSent} sent`}
            />
          </div>
        )}
        {stats && Object.keys(stats.roles).length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--text-secondary)]">
            <span className="text-[var(--text-muted)]">Members by role:</span>
            {ROLE_ORDER.filter((r) => stats.roles[r]).map((r) => (
              <span key={r} className="inline-flex items-center gap-1">
                <RoleBadge role={r} size="xs" /> {stats.roles[r]}
              </span>
            ))}
            <span className="text-[var(--text-muted)]">
              · last 30 days: {stats.last30Days.joinRequestsApproved} requests approved,{' '}
              {stats.last30Days.membersRemoved} removed, {stats.last30Days.membersLeft} left,{' '}
              {stats.last30Days.ownershipTransfers} handovers
            </span>
          </div>
        )}

        <div className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-white p-3 lg:flex-row lg:items-center">
          <Input
            type="search"
            placeholder="Company name or owner email…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            leftIcon={<Search className="h-4 w-4" />}
            className="lg:flex-1"
          />
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => {
                  setFilter(f.key);
                  setPage(1);
                }}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                  filter === f.key
                    ? 'border-primary bg-primary text-white'
                    : 'border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
          <Select
            options={SORTS}
            value={sort}
            onChange={(v) => {
              setSort(v as SaTeamSort);
              setColumnSort(null);
            }}
            clearable={false}
            className="lg:w-48"
          />
        </div>

        {isLoading && (
          <Card padding="lg" className="flex justify-center">
            <Spinner />
          </Card>
        )}
        {!isLoading && data && data.items.length === 0 && (
          <Card padding="lg">
            <EmptyState
              icon={Users}
              title="No teams match"
              description="Try a different name, owner email or filter."
            />
          </Card>
        )}
        {!isLoading && data && data.items.length > 0 && (
          <Card padding="md">
            <DataTable
              id="sa-teams"
              mode="server"
              data={data.items}
              columns={columns}
              rowKey={(row) => row.companyId}
              serverSort={{
                value: columnSort,
                onChange: (next) => {
                  setColumnSort(next);
                  setPage(1);
                },
              }}
              exportCsv="teams"
              tableClassName="w-full min-w-[960px] text-sm"
              headRowClassName="border-b border-[var(--border)] text-left text-xs tracking-wider text-[var(--text-muted)] uppercase"
              rowClassName="border-b border-[var(--border)] align-top"
            />
            {data.pagination.pages > 0 && (
              <div className="mt-4">
                <Pagination
                  currentPage={page}
                  totalPages={data.pagination.pages}
                  onPageChange={setPage}
                  totalItems={data.pagination.total}
                  pageSize={pageSize}
                  onPageSizeChange={(s) => {
                    setPageSize(s);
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

function Tile({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: number;
  sub?: string;
  tone?: 'amber';
}) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-white p-4">
      <p
        className={
          tone === 'amber'
            ? 'text-2xl font-bold text-amber-600'
            : 'text-2xl font-bold text-[var(--text)]'
        }
      >
        {value}
      </p>
      <p className="mt-0.5 text-xs text-[var(--text-muted)]">{label}</p>
      {sub && <p className="text-xs text-[var(--text-muted)]">{sub}</p>}
    </div>
  );
}
