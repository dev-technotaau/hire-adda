'use client';

/**
 * Hiring enquiries: employers asking Hire Adda to help them hire, kept
 * apart from the support queue (helpdesk-implementation-plan.md D6). The
 * pipeline runs New → Contacted → Qualified → Proposal sent → Won / Lost.
 */

import { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { AlarmClock, Briefcase, Clock, Search, Trophy, UserX } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Pagination from '@/components/ui/Pagination';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import { hiringEnquiryService } from '@/services/hiring-enquiry.service';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import { PERM } from '@/constants/permissions';
import { QUERY_KEYS, PAGINATION } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import {
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { cn, formatRelativeDate } from '@/lib/utils';
import {
  ENQUIRY_SERVICE_OPTIONS,
  ENQUIRY_STATUS_COLORS,
  ENQUIRY_STATUS_LABELS,
  ENQUIRY_TIMELINE_OPTIONS,
  type HiringEnquiryFilters,
  type HiringEnquiryStatus,
} from '@/types/hiring-enquiry';

const STAGES: Array<{
  key: string;
  label: string;
  status?: HiringEnquiryFilters['status'];
  followUp?: 'due';
}> = [
  { key: 'open', label: 'Open', status: 'OPEN' },
  { key: 'NEW', label: 'New', status: 'NEW' },
  { key: 'CONTACTED', label: 'Contacted', status: 'CONTACTED' },
  { key: 'QUALIFIED', label: 'Qualified', status: 'QUALIFIED' },
  { key: 'PROPOSAL_SENT', label: 'Proposal sent', status: 'PROPOSAL_SENT' },
  { key: 'WON', label: 'Won', status: 'WON' },
  { key: 'LOST', label: 'Lost', status: 'LOST' },
  { key: 'followup', label: 'Follow-ups due', followUp: 'due' },
  { key: 'all', label: 'All' },
  { key: 'SPAM', label: 'Spam', status: 'SPAM' },
];

const SORTS = [
  { value: 'created', label: 'Newest' },
  { value: 'score', label: 'Best leads first' },
  { value: 'followUp', label: 'Follow-up date' },
  { value: 'updated', label: 'Recently updated' },
];

function scoreTone(score: number) {
  if (score >= 60) return 'text-[var(--success)] bg-[var(--success-light)]';
  if (score >= 35) return 'text-[var(--warning)] bg-[var(--warning-light)]';
  return 'text-[var(--text-muted)] bg-[var(--bg-secondary)]';
}

export default function HiringEnquiriesPage() {
  const router = useRouter();
  // The stage tab, search, filters, sort and page live in the address, so a
  // reload or coming back from an enquiry finds the list as it was left
  const [stage, setStage] = useUrlParam(
    'tab',
    'open',
    STAGES.map((s) => s.key),
  );
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', PAGINATION.DEFAULT_LIMIT);
  const [searchInput, setSearchInput, search] = useUrlSearch('q', { resetKeys: ['page'] });
  const [owner, setOwner] = useUrlParam('owner', '');
  const [service, setService] = useUrlParam('service', '', [
    '',
    ...ENQUIRY_SERVICE_OPTIONS.map((o) => o.value),
  ]);
  const [timeline, setTimeline] = useUrlParam('timeline', '', [
    '',
    ...ENQUIRY_TIMELINE_OPTIONS.map((o) => o.value),
  ]);
  const [sort, setSort] = useUrlParam(
    'order',
    'created',
    SORTS.map((s) => s.value),
  );
  // A column picked in the table header; the sort menu clears it
  const [columnSort, setColumnSort] = useUrlServerSort();

  const { data: statsData } = useQuery({
    queryKey: QUERY_KEYS.HIRING_ENQUIRIES.STATS,
    queryFn: () => hiringEnquiryService.stats(),
    refetchInterval: 120_000,
  });
  const stats = statsData?.data;

  const { data: agentsData } = useQuery({
    queryKey: QUERY_KEYS.HIRING_ENQUIRIES.TEAM,
    queryFn: () => hiringEnquiryService.team(),
    staleTime: 5 * 60 * 1000,
  });
  const ownerOptions = [
    { value: '', label: 'Any owner' },
    { value: 'me', label: 'Mine' },
    { value: 'unassigned', label: 'Unassigned' },
    ...(agentsData?.data ?? []).map((a) => ({
      value: a.id,
      label: `${a.firstName || ''} ${a.lastName || ''}`.trim() || a.email,
    })),
  ];

  const current = STAGES.find((s) => s.key === stage);
  const filters: HiringEnquiryFilters = useMemo(
    () => ({
      page,
      limit: pageSize,
      ...(current?.status && { status: current.status }),
      ...(current?.followUp && { followUp: current.followUp }),
      ...(search && { search }),
      ...(owner && { assignedToId: owner }),
      ...(service && { service }),
      ...(timeline && { timeline }),
      sort: sort as HiringEnquiryFilters['sort'],
      ...sortParams(columnSort),
    }),
    [page, pageSize, current, search, owner, service, timeline, sort, columnSort],
  );

  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.HIRING_ENQUIRIES.LIST(filters as Record<string, unknown>),
    queryFn: () => hiringEnquiryService.list(filters),
    refetchInterval: 60_000,
  });
  const items = data?.data?.items ?? [];
  const pagination = data?.data;

  const th = 'px-3 py-3 text-left font-medium whitespace-nowrap text-[var(--text-secondary)]';
  const isOverdue = (at: string | null | undefined) => !!at && new Date(at).getTime() < Date.now();
  const columns: DataTableColumn<(typeof items)[number]>[] = [
    {
      id: 'enquiry',
      header: 'Enquiry',
      sortKey: 'enquiryNumber',
      value: (e) => e.enquiryNumber,
      headerClassName: th,
      cellClassName: 'px-3 py-3 whitespace-nowrap',
      cell: (e) => (
        <>
          <span className="text-primary font-mono text-xs font-medium">{e.enquiryNumber}</span>
          {e.status === 'NEW' && isOverdue(e.firstContactDueAt) && (
            <span className="ml-1 rounded-full bg-[var(--error-light)] px-1.5 py-0.5 text-[10px] text-[var(--error)]">
              late
            </span>
          )}
        </>
      ),
    },
    {
      id: 'company',
      header: 'Company',
      sortKey: 'companyName',
      value: (e) => e.companyName,
      searchText: (e) => `${e.contactName} ${e.email}`,
      exportValue: (e) => `${e.companyName} (${e.contactName}, ${e.email})`,
      headerClassName: th,
      cellClassName: 'max-w-[200px] px-3 py-3',
      cell: (e) => (
        <>
          <p className="truncate font-medium text-[var(--text)]">{e.companyName}</p>
          <p className="truncate text-xs text-[var(--text-muted)]">
            {e.contactName} · {e.email}
          </p>
        </>
      ),
    },
    {
      id: 'hiringFor',
      header: 'Hiring for',
      sortKey: 'hiringFor',
      value: (e) => e.hiringFor,
      headerClassName: th,
      cellClassName: 'max-w-[240px] px-3 py-3',
      cell: (e) => (
        <>
          <p className="truncate text-[var(--text)]">{e.hiringFor}</p>
          {e.positions && (
            <p className="text-xs text-[var(--text-muted)]">{e.positions} openings</p>
          )}
        </>
      ),
    },
    {
      id: 'stage',
      header: 'Stage',
      type: 'enum',
      sortKey: 'status',
      value: (e) => ENQUIRY_STATUS_LABELS[e.status],
      headerClassName: th,
      cellClassName: 'px-3 py-3 whitespace-nowrap',
      cell: (e) => (
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-medium ${ENQUIRY_STATUS_COLORS[e.status]}`}
        >
          {ENQUIRY_STATUS_LABELS[e.status]}
        </span>
      ),
    },
    {
      id: 'score',
      header: 'Score',
      type: 'number',
      sortKey: 'leadScore',
      value: (e) => e.leadScore,
      headerClassName: th,
      cellClassName: 'px-3 py-3',
      cell: (e) => (
        <span
          className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', scoreTone(e.leadScore))}
        >
          {e.leadScore}
        </span>
      ),
    },
    {
      id: 'owner',
      header: 'Owner',
      sortKey: 'owner',
      value: (e) =>
        e.assignedTo
          ? `${e.assignedTo.firstName ?? ''} ${e.assignedTo.lastName ?? ''}`.trim()
          : null,
      headerClassName: th,
      cellClassName: 'px-3 py-3 whitespace-nowrap text-[var(--text-secondary)]',
      cell: (e) =>
        e.assignedTo ? (
          `${e.assignedTo.firstName ?? ''} ${e.assignedTo.lastName ?? ''}`.trim()
        ) : (
          <span className="text-[var(--text-muted)]">Unassigned</span>
        ),
    },
    {
      id: 'followUp',
      header: 'Follow-up',
      type: 'date',
      sortKey: 'followUpAt',
      sortDescFirst: false,
      value: (e) => e.followUpAt,
      headerClassName: th,
      cellClassName: (e) =>
        cn(
          'px-3 py-3 whitespace-nowrap',
          isOverdue(e.followUpAt) ? 'text-[var(--error)]' : 'text-[var(--text-muted)]',
        ),
      cell: (e) => (e.followUpAt ? formatRelativeDate(e.followUpAt) : '—'),
    },
    {
      id: 'received',
      header: 'Received',
      type: 'date',
      sortKey: 'createdAt',
      value: (e) => e.createdAt,
      headerClassName: th,
      cellClassName: 'px-3 py-3 whitespace-nowrap text-[var(--text-muted)]',
      cell: (e) => formatRelativeDate(e.createdAt),
    },
  ];
  const count = (s: HiringEnquiryStatus) => stats?.byStatus.find((b) => b.status === s)?.count ?? 0;

  const cards = [
    {
      label: 'Open enquiries',
      value: stats?.open ?? 0,
      icon: Briefcase,
      tone: 'bg-primary-light text-primary',
    },
    {
      label: 'Unassigned',
      value: stats?.unassigned ?? 0,
      icon: UserX,
      tone: 'bg-[var(--warning-light)] text-[var(--warning)]',
    },
    {
      label: 'Not contacted in time',
      value: stats?.overdueFirstContact ?? 0,
      icon: AlarmClock,
      tone: 'bg-[var(--error-light)] text-[var(--error)]',
    },
    {
      label: 'Follow-ups due',
      value: stats?.dueFollowUps ?? 0,
      icon: Clock,
      tone: 'bg-[var(--info-light)] text-[var(--info)]',
    },
    {
      label: 'Win rate',
      value: stats?.winRate != null ? `${stats.winRate}%` : '--',
      icon: Trophy,
      tone: 'bg-[var(--success-light)] text-[var(--success)]',
    },
    {
      label: 'Avg first contact',
      value: stats?.avgFirstContactHours != null ? `${stats.avgFirstContactHours}h` : '--',
      icon: Clock,
      tone: 'bg-[var(--bg-secondary)] text-[var(--text-secondary)]',
    },
  ];

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.SUPPORT_ENQUIRIES_VIEW}
    >
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">Hiring Enquiries</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Employers asking us to help them hire.{' '}
            {stats ? `${stats.last30Days} in the last 30 days, ${stats.won30Days} won.` : ''}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
          {cards.map((c) => (
            <Card key={c.label} padding="sm">
              <div className="flex items-center gap-3">
                <div
                  className={cn(
                    'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg',
                    c.tone,
                  )}
                >
                  <c.icon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs text-[var(--text-muted)]">{c.label}</p>
                  <p className="text-xl font-bold text-[var(--text)]">{c.value}</p>
                </div>
              </div>
            </Card>
          ))}
        </div>

        {/* Pipeline stages */}
        <div className="flex flex-wrap gap-2">
          {STAGES.map((s) => {
            const n =
              s.status && s.status !== 'OPEN'
                ? count(s.status)
                : s.key === 'open'
                  ? stats?.open
                  : s.key === 'followup'
                    ? stats?.dueFollowUps
                    : undefined;
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => {
                  setStage(s.key);
                  setPage(1);
                }}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                  stage === s.key
                    ? 'border-primary bg-primary text-white'
                    : 'hover:border-primary border-[var(--border)] bg-white text-[var(--text-secondary)]',
                )}
              >
                {s.label}
                {n !== undefined && <span className="ml-1 opacity-75">{n}</span>}
              </button>
            );
          })}
        </div>

        <Card>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="sm:col-span-2">
              <Input
                type="search"
                placeholder="Search number, company, contact, email, phone or roles…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                leftIcon={<Search className="h-4 w-4" />}
              />
            </div>
            <Select
              options={ownerOptions}
              value={owner}
              onChange={(v) => {
                setOwner(v);
                setPage(1);
              }}
              placeholder="Owner"
              searchable
            />
            <Select
              options={[{ value: '', label: 'Any service' }, ...ENQUIRY_SERVICE_OPTIONS]}
              value={service}
              onChange={(v) => {
                setService(v);
                setPage(1);
              }}
              placeholder="Service"
            />
            <div className="grid grid-cols-2 gap-3">
              <Select
                options={[{ value: '', label: 'Any time' }, ...ENQUIRY_TIMELINE_OPTIONS]}
                value={timeline}
                onChange={(v) => {
                  setTimeline(v);
                  setPage(1);
                }}
                placeholder="When"
              />
              <Select
                options={SORTS}
                value={sort}
                onChange={(v) => {
                  setSort(v || 'created');
                  setColumnSort(null);
                }}
                clearable={false}
              />
            </div>
          </div>
        </Card>

        <Card padding="sm">
          {isLoading ? (
            <div className="space-y-3 p-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} variant="rect" height={48} />
              ))}
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              icon={Briefcase}
              title="No enquiries here"
              description="Try another stage or adjust the filters."
            />
          ) : (
            <DataTable
              id="sa-hiring-enquiries"
              mode="server"
              data={items}
              columns={columns}
              rowKey={(e) => e.id}
              serverSort={{
                value: columnSort,
                onChange: (next) => {
                  setColumnSort(next);
                  setPage(1);
                },
              }}
              exportCsv="hiring-enquiries"
              headRowClassName="border-b border-[var(--border)]"
              bodyClassName="divide-y divide-[var(--border)]"
              rowClassName="cursor-pointer transition-colors hover:bg-[var(--bg-secondary)]"
              onRowClick={(e) => router.push(ROUTES.SUPER_ADMIN.HIRING_ENQUIRY_DETAIL(e.id))}
            />
          )}
        </Card>

        {pagination && (
          <Pagination
            currentPage={page}
            totalPages={pagination.totalPages}
            onPageChange={setPage}
            totalItems={pagination.total}
            pageSize={pageSize}
            onPageSizeChange={(s) => {
              setPageSize(s);
              setPage(1);
            }}
          />
        )}
      </div>
    </DashboardLayout>
  );
}
