'use client';

import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import {
  Search,
  Ticket,
  Clock,
  ThumbsUp,
  CalendarPlus,
  MessageSquare,
  Paperclip,
  AlertTriangle,
  UserX,
  Plus,
  UserPlus,
  Flag,
  Ban,
  ListChecks,
  RotateCcw,
  FolderInput,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import { useBulkSelect } from '@/hooks/use-bulk-select';
import {
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import Pagination from '@/components/ui/Pagination';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import { showToast } from '@/components/ui/Toast';
import {
  BulkBar,
  BulkButton,
  HeaderCheckbox,
  RowCheckbox,
} from '@/components/super-admin/email/bulk-ui';
import StaffTicketModal from '@/components/admin/tickets/StaffTicketModal';
import { slaInfo, SLA_TONE_CLASS } from '@/components/admin/tickets/sla';
import { ticketService } from '@/services/ticket.service';
import { QUERY_KEYS, PAGINATION } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { SUPPORT_SURFACE_LABELS, TICKET_CATEGORY_LABELS } from '@/constants/support-categories';
import { cn, formatDate, formatRelativeDate } from '@/lib/utils';
import type {
  SupportTicket,
  TicketCategory,
  TicketListFilters,
  TicketPriority,
  TicketStatus,
} from '@/types/ticket';
import type { ApiError } from '@/types/api';
import {
  TICKET_STATUS_LABELS,
  TICKET_STATUS_COLORS,
  TICKET_PRIORITY_LABELS,
  TICKET_PRIORITY_COLORS,
} from '@/types/ticket';

type BadgeVariant = 'success' | 'warning' | 'error' | 'info' | 'neutral';

const statusOptions = [
  { value: '', label: 'All Statuses' },
  { value: 'ACTIVE', label: 'All active' },
  ...Object.entries(TICKET_STATUS_LABELS).map(([value, label]) => ({ value, label })),
];

const priorityOptions = [
  { value: '', label: 'All Priorities' },
  ...Object.entries(TICKET_PRIORITY_LABELS).map(([value, label]) => ({ value, label })),
];

const categoryOptions = [
  { value: '', label: 'All Categories' },
  ...Object.entries(TICKET_CATEGORY_LABELS).map(([value, label]) => ({ value, label })),
];

const surfaceOptions = [
  { value: '', label: 'Any source' },
  ...Object.entries(SUPPORT_SURFACE_LABELS).map(([value, label]) => ({ value, label })),
];

const audienceOptions = [
  { value: '', label: 'Anyone' },
  { value: 'CANDIDATE', label: 'Candidates' },
  { value: 'EMPLOYER', label: 'Employers' },
  { value: 'GUEST', label: 'Guests' },
];

const sortOptions = [
  { value: 'updated', label: 'Recently updated' },
  { value: 'created', label: 'Newest' },
  { value: 'priority', label: 'Priority' },
  { value: 'due', label: 'Due soonest' },
];

/** Saved views across the top of the queue. */
const VIEWS: Array<{
  key: string;
  label: string;
  filters: Partial<TicketListFilters>;
  needsAll?: boolean;
}> = [
  { key: 'active', label: 'Active', filters: { status: 'ACTIVE' } },
  { key: 'mine', label: 'Mine', filters: { status: 'ACTIVE', assignedToId: 'me' } },
  {
    key: 'unassigned',
    label: 'Unassigned',
    filters: { status: 'ACTIVE', assignedToId: 'unassigned' },
    needsAll: true,
  },
  { key: 'breached', label: 'SLA missed', filters: { sla: 'breached' } },
  { key: 'due', label: 'Due soon', filters: { sla: 'due_soon', sort: 'due' } },
  { key: 'waiting', label: 'Waiting on requester', filters: { status: 'AWAITING_REPLY' } },
  { key: 'resolved', label: 'Resolved', filters: { status: 'RESOLVED' } },
  { key: 'all', label: 'All', filters: {} },
  { key: 'spam', label: 'Spam', filters: { spam: 'only' } },
];
const VIEW_KEYS = VIEWS.map((v) => v.key);
/** The values a filter menu offers: the address may only pick one of these. */
const valuesOf = (options: Array<{ value: string }>) => options.map((o) => o.value);

function getRoleBadgeVariant(role: string): BadgeVariant {
  switch (role) {
    case 'SUPER_ADMIN':
      return 'error';
    case 'ADMIN':
      return 'warning';
    case 'EMPLOYER':
      return 'info';
    case 'CANDIDATE':
      return 'success';
    default:
      return 'neutral';
  }
}

export default function AdminTicketsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const canSeeAll = can(PERM.SUPPORT_TICKETS_VIEW_ALL);
  // The view, search, filters, sort and page are kept in the address, so a
  // reload or coming back from a ticket finds the list as it was left
  const [viewParam, setView] = useUrlParam('tab', 'active', VIEW_KEYS);
  // A view this agent may not open (a link from a supervisor) shows Active
  const view =
    canSeeAll || !VIEWS.find((v) => v.key === viewParam)?.needsAll ? viewParam : 'active';
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', PAGINATION.DEFAULT_LIMIT);
  const [searchInput, setSearchInput, search] = useUrlSearch('q', { resetKeys: ['page'] });
  const [statusFilter, setStatusFilter] = useUrlParam('status', '', valuesOf(statusOptions));
  const [priorityFilter, setPriorityFilter] = useUrlParam(
    'priority',
    '',
    valuesOf(priorityOptions),
  );
  const [categoryFilter, setCategoryFilter] = useUrlParam(
    'category',
    '',
    valuesOf(categoryOptions),
  );
  const [surfaceFilter, setSurfaceFilter] = useUrlParam('surface', '', valuesOf(surfaceOptions));
  const [audienceFilter, setAudienceFilter] = useUrlParam(
    'audience',
    '',
    valuesOf(audienceOptions),
  );
  const [tagFilter, setTagFilter] = useUrlSearch('tag');
  const [sort, setSort] = useUrlParam('order', 'updated', valuesOf(sortOptions));
  // A column picked in the table header; the sort menu clears it
  const [columnSort, setColumnSort] = useUrlServerSort();
  const [staffOpen, setStaffOpen] = useState(false);
  const [bulkAssignee, setBulkAssignee] = useState('');
  const [bulkStatus, setBulkStatus] = useState('');
  const [bulkPriority, setBulkPriority] = useState('');
  const [bulkCategory, setBulkCategory] = useState('');
  const bulk = useBulkSelect();

  // ── Stats ──
  // `/tickets/stats` is gated on `support.analytics`, which a plain ticket
  // handler does not hold, so ask only when the permission is there.
  const canViewStats = can(PERM.SUPPORT_ANALYTICS);
  const { data: statsData, isLoading: statsLoading } = useQuery({
    queryKey: QUERY_KEYS.TICKETS.STATS,
    queryFn: () => ticketService.getStats(),
    enabled: canViewStats,
  });
  const stats = statsData?.data;

  const canAssign = can(PERM.SUPPORT_TICKETS_ASSIGN);
  const { data: agentsData } = useQuery({
    queryKey: QUERY_KEYS.TICKETS.AGENTS,
    queryFn: () => ticketService.listAgents(),
    enabled: canAssign,
    staleTime: 5 * 60 * 1000,
  });
  const agentOptions = [
    { value: '__none__', label: 'Unassign' },
    ...(agentsData?.data ?? []).map((a) => ({
      value: a.id,
      label: `${a.firstName || ''} ${a.lastName || ''}`.trim() || a.email,
    })),
  ];

  // ── Ticket list: the view's filters, then any the agent set ──
  const viewFilters = VIEWS.find((v) => v.key === view)?.filters ?? {};
  const filters: TicketListFilters = useMemo(
    () => ({
      ...viewFilters,
      page,
      limit: pageSize,
      ...(search && { search }),
      ...(statusFilter && { status: statusFilter as TicketListFilters['status'] }),
      ...(priorityFilter && { priority: priorityFilter as TicketPriority }),
      ...(categoryFilter && { category: categoryFilter as TicketListFilters['category'] }),
      ...(surfaceFilter && { surface: surfaceFilter }),
      ...(audienceFilter && { audience: audienceFilter as TicketListFilters['audience'] }),
      ...(tagFilter.trim() && { tag: tagFilter.trim().toLowerCase() }),
      // The agent's choice wins; otherwise the view's own order (e.g. "Due soon")
      sort: (sort !== 'updated'
        ? sort
        : (viewFilters.sort ?? 'updated')) as TicketListFilters['sort'],
      ...sortParams(columnSort),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      view,
      page,
      pageSize,
      search,
      statusFilter,
      priorityFilter,
      categoryFilter,
      surfaceFilter,
      audienceFilter,
      tagFilter,
      sort,
      columnSort,
    ],
  );

  const { data, isLoading } = useQuery({
    queryKey: [...QUERY_KEYS.TICKETS.ALL_LIST, filters],
    queryFn: () => ticketService.getAllTickets(filters),
    refetchInterval: 60_000,
  });

  const tickets = data?.data?.items || [];
  const pagination = data?.data;
  const pageIds = tickets.map((t) => t.id);

  const th = 'px-3 py-3 text-left font-medium whitespace-nowrap text-[var(--text-secondary)]';
  const columns: DataTableColumn<SupportTicket>[] = [
    {
      id: 'select',
      header: (
        <HeaderCheckbox
          checked={bulk.allOnPage(pageIds)}
          indeterminate={!bulk.allOnPage(pageIds) && bulk.someOnPage(pageIds)}
          onChange={(on) => bulk.setPage(pageIds, on)}
        />
      ),
      label: 'Select',
      pin: 'start',
      headerClassName: 'w-10 px-3 py-3',
      cellClassName: 'px-3 py-3',
      cellProps: () => ({ onClick: (e) => e.stopPropagation() }),
      cell: (ticket) => (
        <RowCheckbox checked={bulk.isSelected(ticket.id)} onChange={() => bulk.toggle(ticket.id)} />
      ),
    },
    {
      id: 'ticketNumber',
      header: 'Ticket #',
      sortKey: 'ticketNumber',
      value: (ticket) => ticket.ticketNumber,
      headerClassName: th,
      cellClassName: 'px-3 py-3 whitespace-nowrap',
      cell: (ticket) => (
        <>
          <span className="text-primary font-mono text-xs font-medium">{ticket.ticketNumber}</span>
          {!!ticket._count?.attachments && (
            <Paperclip className="ml-1 inline h-3 w-3 text-[var(--text-muted)]" />
          )}
        </>
      ),
    },
    {
      id: 'subject',
      header: 'Subject',
      sortKey: 'subject',
      value: (ticket) => ticket.subject,
      headerClassName: th,
      cellClassName: 'max-w-[260px] px-3 py-3',
      cell: (ticket) => (
        <>
          <p className="truncate font-medium text-[var(--text)]">{ticket.subject}</p>
          <p className="truncate text-xs text-[var(--text-muted)]">
            {TICKET_CATEGORY_LABELS[ticket.category] ?? ticket.category}
            {ticket.sourceSurface
              ? ` · ${SUPPORT_SURFACE_LABELS[ticket.sourceSurface] ?? ticket.sourceSurface}`
              : ''}
            {ticket.tags?.length ? ` · #${ticket.tags.slice(0, 3).join(' #')}` : ''}
          </p>
        </>
      ),
    },
    {
      id: 'category',
      header: 'Category',
      defaultHidden: true,
      value: (ticket) => TICKET_CATEGORY_LABELS[ticket.category] ?? ticket.category,
      headerClassName: th,
      cellClassName: 'px-3 py-3 whitespace-nowrap text-[var(--text-secondary)]',
      cell: (ticket) => TICKET_CATEGORY_LABELS[ticket.category] ?? ticket.category,
    },
    {
      id: 'requester',
      header: 'Requester',
      value: (ticket) => {
        const submitter = getSubmitterDisplay(ticket);
        return submitter.isGuest ? `Guest: ${submitter.name}` : submitter.name;
      },
      headerClassName: th,
      cellClassName: 'px-3 py-3',
      cell: (ticket) => {
        const submitter = getSubmitterDisplay(ticket);
        return (
          <div className="flex items-center gap-1.5">
            <span className="max-w-[160px] truncate text-[var(--text)]">
              {submitter.isGuest ? `Guest: ${submitter.name}` : submitter.name}
            </span>
            {submitter.role && (
              <Badge variant={getRoleBadgeVariant(submitter.role)} size="sm">
                {submitter.role}
              </Badge>
            )}
          </div>
        );
      },
    },
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      sortKey: 'status',
      value: (ticket) => TICKET_STATUS_LABELS[ticket.status],
      headerClassName: th,
      cellClassName: 'px-3 py-3 whitespace-nowrap',
      cell: (ticket) => (
        <>
          <span
            className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${TICKET_STATUS_COLORS[ticket.status]}`}
          >
            {TICKET_STATUS_LABELS[ticket.status]}
          </span>
          {ticket.isSpam && (
            <span className="ml-1 rounded-full bg-[var(--bg-secondary)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
              spam
            </span>
          )}
        </>
      ),
    },
    {
      id: 'priority',
      header: 'Priority',
      type: 'enum',
      sortKey: 'priority',
      value: (ticket) => TICKET_PRIORITY_LABELS[ticket.priority],
      headerClassName: th,
      cellClassName: 'px-3 py-3',
      cell: (ticket) => (
        <span
          className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${TICKET_PRIORITY_COLORS[ticket.priority]}`}
        >
          {TICKET_PRIORITY_LABELS[ticket.priority]}
        </span>
      ),
    },
    {
      id: 'sla',
      header: 'SLA',
      sortKey: 'sla',
      sortDescFirst: false,
      value: (ticket) => slaInfo(ticket).label,
      headerClassName: th,
      cellClassName: 'px-3 py-3 whitespace-nowrap',
      cellProps: (ticket) => ({ title: slaInfo(ticket).detail }),
      cell: (ticket) => {
        const sla = slaInfo(ticket);
        return sla.tone === 'none' && sla.label === '—' ? (
          <span className="text-[var(--text-muted)]">—</span>
        ) : (
          <span
            className={cn('rounded-full px-2 py-0.5 text-xs font-medium', SLA_TONE_CLASS[sla.tone])}
          >
            {sla.label}
          </span>
        );
      },
    },
    {
      id: 'assignee',
      header: 'Assigned To',
      sortKey: 'assignee',
      value: (ticket) =>
        ticket.assignedTo
          ? `${ticket.assignedTo.firstName ?? ''} ${ticket.assignedTo.lastName ?? ''}`.trim()
          : null,
      headerClassName: th,
      cellClassName: 'px-3 py-3 whitespace-nowrap text-[var(--text-secondary)]',
      cell: (ticket) =>
        ticket.assignedTo ? (
          `${ticket.assignedTo.firstName ?? ''} ${ticket.assignedTo.lastName ?? ''}`.trim()
        ) : (
          <span className="text-[var(--text-muted)]">Unassigned</span>
        ),
    },
    {
      id: 'updated',
      header: 'Updated',
      type: 'date',
      sortKey: 'updatedAt',
      value: (ticket) => ticket.updatedAt,
      headerClassName: th,
      cellClassName: 'px-3 py-3 whitespace-nowrap text-[var(--text-muted)]',
      cellProps: (ticket) => ({ title: formatDate(ticket.createdAt) }),
      cell: (ticket) => formatRelativeDate(ticket.updatedAt),
    },
    {
      id: 'created',
      header: 'Created',
      type: 'date',
      sortKey: 'createdAt',
      defaultHidden: true,
      value: (ticket) => ticket.createdAt,
      headerClassName: th,
      cellClassName: 'px-3 py-3 whitespace-nowrap text-[var(--text-muted)]',
      cell: (ticket) => formatDate(ticket.createdAt),
    },
    {
      id: 'messages',
      header: <MessageSquare className="mx-auto h-4 w-4" />,
      label: 'Messages',
      type: 'number',
      sortKey: 'messages',
      value: (ticket) => ticket._count?.messages ?? 0,
      headerClassName: 'px-3 py-3 text-center font-medium text-[var(--text-secondary)]',
      cellClassName: 'px-3 py-3 text-center text-[var(--text-muted)]',
      cell: (ticket) => ticket._count?.messages ?? 0,
    },
  ];

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.TICKETS.ALL_LIST });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.TICKETS.STATS });
  };

  const bulkMutation = useMutation({
    mutationFn: (action: Parameters<typeof ticketService.bulkUpdate>[1]) =>
      ticketService.bulkUpdate(bulk.ids, action),
    onSuccess: (res) => {
      const { updated, skipped } = res.data;
      if (skipped.length) {
        showToast.warning(`${updated} updated, ${skipped.length} skipped`, skipped[0]?.reason);
      } else {
        showToast.success(`${updated} ticket${updated === 1 ? '' : 's'} updated`);
      }
      bulk.clear();
      setBulkAssignee('');
      setBulkStatus('');
      setBulkPriority('');
      setBulkCategory('');
      refresh();
    },
    onError: (err) =>
      showToast.error((err as unknown as ApiError)?.message || 'The bulk change failed'),
  });

  const getSubmitterDisplay = (ticket: SupportTicket) => {
    if (ticket.user) {
      const name =
        [ticket.user.firstName, ticket.user.lastName].filter(Boolean).join(' ') ||
        ticket.user.email;
      return { name, role: ticket.user.role, isGuest: false, avatar: ticket.user.avatar };
    }
    return {
      name: ticket.guestName || ticket.guestEmail || 'Unknown',
      role: null,
      isGuest: true,
      avatar: null,
    };
  };

  const resetFilters = () => {
    setStatusFilter('');
    setPriorityFilter('');
    setCategoryFilter('');
    setSurfaceFilter('');
    setAudienceFilter('');
    setTagFilter('');
    setSort('updated');
    setPage(1);
  };

  const statCards = [
    {
      label: 'Open Tickets',
      value: stats?.open ?? 0,
      icon: Ticket,
      tone: 'bg-[var(--info-light)] text-[var(--info)]',
    },
    {
      label: 'Unassigned',
      value: stats?.unassigned ?? 0,
      icon: UserX,
      tone: 'bg-[var(--warning-light)] text-[var(--warning)]',
    },
    {
      label: 'SLA missed (open)',
      value: stats?.slaBreachedOpen ?? 0,
      icon: AlertTriangle,
      tone: 'bg-[var(--error-light)] text-[var(--error)]',
    },
    {
      label: 'Avg First Response',
      value:
        stats?.avgResponseTimeHours != null ? `${stats.avgResponseTimeHours.toFixed(1)}h` : '--',
      icon: Clock,
      tone: 'bg-[var(--warning-light)] text-[var(--warning)]',
    },
    {
      label: 'Satisfaction Rate',
      value: stats?.satisfactionRate != null ? `${stats.satisfactionRate.toFixed(0)}%` : '--',
      icon: ThumbsUp,
      tone: 'bg-[var(--success-light)] text-[var(--success)]',
    },
    {
      label: "Today's New",
      value: stats?.todayNew ?? 0,
      icon: CalendarPlus,
      tone: 'bg-primary-light text-primary',
    },
  ];

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredAnyPermission={[PERM.SUPPORT_TICKETS_VIEW, PERM.SUPPORT_TICKETS_VIEW_ALL]}
    >
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text)]">Ticket Management</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              {canSeeAll
                ? 'View and manage all support tickets across the platform.'
                : 'The tickets assigned to you.'}
            </p>
          </div>
          {can(PERM.SUPPORT_TICKETS_CREATE) && (
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setStaffOpen(true)}>
              Open a ticket for someone
            </Button>
          )}
        </div>

        {canViewStats && (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
            {statsLoading
              ? Array.from({ length: 6 }).map((_, i) => (
                  <Card key={i}>
                    <Skeleton variant="rect" height={64} />
                  </Card>
                ))
              : statCards.map((s) => (
                  <Card key={s.label} padding="sm">
                    <div className="flex items-center gap-3">
                      <div
                        className={cn(
                          'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg',
                          s.tone,
                        )}
                      >
                        <s.icon className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs text-[var(--text-muted)]">{s.label}</p>
                        <p className="text-xl font-bold text-[var(--text)]">{s.value}</p>
                      </div>
                    </div>
                  </Card>
                ))}
          </div>
        )}

        {/* Views */}
        <div className="flex flex-wrap gap-2">
          {VIEWS.filter((v) => canSeeAll || !v.needsAll).map((v) => (
            <button
              key={v.key}
              type="button"
              onClick={() => {
                setView(v.key);
                setPage(1);
                bulk.clear();
              }}
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                view === v.key
                  ? 'border-primary bg-primary text-white'
                  : 'hover:border-primary border-[var(--border)] bg-white text-[var(--text-secondary)]',
              )}
            >
              {v.label}
            </button>
          ))}
        </div>

        {/* Filter Bar */}
        <Card>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <Input
                type="search"
                placeholder="Search ticket #, subject, message, name, email or phone…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                leftIcon={<Search className="h-4 w-4" />}
              />
            </div>
            <Select
              label=""
              options={sortOptions}
              value={sort}
              onChange={(v) => {
                setSort(v || 'updated');
                setColumnSort(null);
              }}
              clearable={false}
            />
            <Input
              placeholder="Tag (e.g. payment)"
              value={tagFilter}
              onChange={(e) => {
                setTagFilter(e.target.value);
                setPage(1);
              }}
            />
            <Select
              options={statusOptions}
              value={statusFilter}
              onChange={(v) => {
                setStatusFilter(v);
                setPage(1);
              }}
              placeholder="Status"
            />
            <Select
              options={priorityOptions}
              value={priorityFilter}
              onChange={(v) => {
                setPriorityFilter(v);
                setPage(1);
              }}
              placeholder="Priority"
            />
            <Select
              options={categoryOptions}
              value={categoryFilter}
              onChange={(v) => {
                setCategoryFilter(v);
                setPage(1);
              }}
              placeholder="Category"
              searchable
            />
            <div className="grid grid-cols-2 gap-3">
              <Select
                options={surfaceOptions}
                value={surfaceFilter}
                onChange={(v) => {
                  setSurfaceFilter(v);
                  setPage(1);
                }}
                placeholder="Source"
              />
              <Select
                options={audienceOptions}
                value={audienceFilter}
                onChange={(v) => {
                  setAudienceFilter(v);
                  setPage(1);
                }}
                placeholder="Who"
              />
            </div>
          </div>
          <div className="mt-3 text-right">
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              Clear filters
            </button>
          </div>
        </Card>

        {bulk.active && (
          <BulkBar
            count={bulk.count}
            allMatching={false}
            totalMatching={pagination?.total ?? 0}
            allOnPage={bulk.allOnPage(pageIds)}
            entity="tickets"
            onSelectAllMatching={() => {}}
            onClear={bulk.clear}
            allowSelectAll={false}
          >
            {canAssign && (
              <div className="flex items-center gap-1">
                <div className="w-44">
                  <Select
                    options={agentOptions}
                    value={bulkAssignee}
                    onChange={setBulkAssignee}
                    placeholder="Assign to…"
                    size="sm"
                  />
                </div>
                <BulkButton
                  icon={UserPlus}
                  disabled={!bulkAssignee || bulkMutation.isPending}
                  onClick={() =>
                    bulkMutation.mutate({
                      type: 'assign',
                      assignedToId: bulkAssignee === '__none__' ? null : bulkAssignee,
                    })
                  }
                >
                  Assign
                </BulkButton>
              </div>
            )}
            {can(PERM.SUPPORT_TICKETS_STATUS) && (
              <div className="flex items-center gap-1">
                <div className="w-40">
                  <Select
                    options={Object.entries(TICKET_STATUS_LABELS).map(([value, label]) => ({
                      value,
                      label,
                    }))}
                    value={bulkStatus}
                    onChange={setBulkStatus}
                    placeholder="Status…"
                    size="sm"
                  />
                </div>
                <BulkButton
                  icon={ListChecks}
                  disabled={!bulkStatus || bulkMutation.isPending}
                  onClick={() =>
                    bulkMutation.mutate({ type: 'status', status: bulkStatus as TicketStatus })
                  }
                >
                  Set
                </BulkButton>
              </div>
            )}
            {can(PERM.SUPPORT_TICKETS_TRIAGE) && (
              <div className="flex items-center gap-1">
                <div className="w-36">
                  <Select
                    options={Object.entries(TICKET_PRIORITY_LABELS).map(([value, label]) => ({
                      value,
                      label,
                    }))}
                    value={bulkPriority}
                    onChange={setBulkPriority}
                    placeholder="Priority…"
                    size="sm"
                  />
                </div>
                <BulkButton
                  icon={Flag}
                  disabled={!bulkPriority || bulkMutation.isPending}
                  onClick={() =>
                    bulkMutation.mutate({
                      type: 'priority',
                      priority: bulkPriority as TicketPriority,
                    })
                  }
                >
                  Set
                </BulkButton>
              </div>
            )}
            {can(PERM.SUPPORT_TICKETS_TRIAGE) && (
              <div className="flex items-center gap-1">
                <div className="w-44">
                  <Select
                    options={categoryOptions.filter((o) => o.value)}
                    value={bulkCategory}
                    onChange={setBulkCategory}
                    placeholder="Category…"
                    size="sm"
                  />
                </div>
                <BulkButton
                  icon={FolderInput}
                  disabled={!bulkCategory || bulkMutation.isPending}
                  onClick={() =>
                    bulkMutation.mutate({
                      type: 'category',
                      category: bulkCategory as TicketCategory,
                    })
                  }
                >
                  Set
                </BulkButton>
              </div>
            )}
            {can(PERM.SUPPORT_TICKETS_SPAM) && view !== 'spam' && (
              <BulkButton
                icon={Ban}
                danger
                disabled={bulkMutation.isPending}
                onClick={() => bulkMutation.mutate({ type: 'spam' })}
              >
                Spam
              </BulkButton>
            )}
            {/* The spam view's undo: each is reopened, as its own "Not spam" does */}
            {can(PERM.SUPPORT_TICKETS_SPAM) && view === 'spam' && (
              <BulkButton
                icon={RotateCcw}
                disabled={bulkMutation.isPending}
                onClick={() => bulkMutation.mutate({ type: 'notSpam' })}
              >
                Not spam
              </BulkButton>
            )}
          </BulkBar>
        )}

        {/* Ticket Table */}
        <Card padding="sm">
          {isLoading ? (
            <div className="space-y-3 p-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} variant="rect" height={48} />
              ))}
            </div>
          ) : tickets.length > 0 ? (
            <DataTable
              id="admin-tickets"
              mode="server"
              data={tickets}
              columns={columns}
              rowKey={(ticket) => ticket.id}
              serverSort={{
                value: columnSort,
                onChange: (next) => {
                  setColumnSort(next);
                  setPage(1);
                },
              }}
              exportCsv="tickets"
              headRowClassName="border-b border-[var(--border)]"
              bodyClassName="divide-y divide-[var(--border)]"
              onRowClick={(ticket) => router.push(ROUTES.ADMIN.TICKET_DETAIL(ticket.id))}
              rowClassName={(ticket) =>
                cn(
                  'cursor-pointer transition-colors hover:bg-[var(--bg-secondary)]',
                  bulk.isSelected(ticket.id) && 'bg-primary-light/30',
                )
              }
            />
          ) : (
            <EmptyState
              icon={Ticket}
              title="No tickets found"
              description="Try another view, or adjust your search or filters."
            />
          )}
        </Card>

        {pagination && (
          <Pagination
            currentPage={page}
            totalPages={pagination.totalPages}
            onPageChange={(p) => {
              setPage(p);
              bulk.clear();
            }}
            totalItems={pagination.total}
            pageSize={pageSize}
            onPageSizeChange={(s) => {
              setPageSize(s);
              setPage(1);
            }}
          />
        )}
      </div>
      {staffOpen && <StaffTicketModal isOpen={staffOpen} onClose={() => setStaffOpen(false)} />}
    </DashboardLayout>
  );
}
