'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, Download, Radio, Search, ShieldCheck, Trash2, X } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import DatePicker from '@/components/ui/DatePicker';
import Pagination from '@/components/ui/Pagination';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Checkbox from '@/components/ui/Checkbox';
import Tabs from '@/components/ui/Tabs';
import { showToast } from '@/components/ui/Toast';
import { PAGINATION } from '@/constants/config';
import {
  useUrlDate,
  useUrlFlag,
  useUrlList,
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { auditService, type AuditListParams } from '@/services/audit.service';
import AuditEntriesTable from '@/components/audit/AuditEntriesTable';
import AuditEntryModal from '@/components/audit/AuditEntryModal';
import AuditDashboard from '@/components/audit/AuditDashboard';
import AuditIntegrityPanel from '@/components/audit/AuditIntegrityPanel';
import AuditExportsPanel from '@/components/audit/AuditExportsPanel';
import AuditRetentionPanel from '@/components/audit/AuditRetentionPanel';
import AuditSettingsPanel from '@/components/audit/AuditSettingsPanel';
import {
  ACTOR_TYPE_LABEL,
  CATEGORY_LABEL,
  INTEGRITY,
  OUTCOME,
  SEVERITY,
  entityLabel,
} from '@/components/audit/audit-labels';
import type { AuditQuery } from '@/types/audit';

const TAB_KEYS = ['entries', 'dashboard', 'integrity', 'exports', 'retention', 'settings'] as const;
type Tab = (typeof TAB_KEYS)[number];

/** Day ranges for the presets, as the address keeps dates (yyyy-mm-dd, IST). */
function istDay(offsetDays = 0): string {
  return new Date(Date.now() + 330 * 60_000 - offsetDays * 86_400_000).toISOString().slice(0, 10);
}
const PRESETS = [
  { label: 'Today', from: () => istDay(0) },
  { label: '7 days', from: () => istDay(6) },
  { label: '30 days', from: () => istDay(29) },
  { label: '90 days', from: () => istDay(89) },
  { label: 'This year', from: () => `${istDay(0).slice(0, 4)}-01-01` },
];

/** The address's keys for each filter (older links' `action`, `entity`, `by`, `from`, `to` keep working). */
const URL_KEYS: Record<keyof AuditQuery, string> = {
  q: 'q',
  actions: 'action',
  entity: 'entity',
  entityId: 'entityId',
  person: 'person',
  actorId: 'by',
  ip: 'ip',
  outcomes: 'outcome',
  integrity: 'integrity',
  categories: 'category',
  actorTypes: 'actorType',
  roles: 'role',
  severities: 'severity',
  requestId: 'requestId',
  sessionId: 'sessionId',
  source: 'source',
  from: 'from',
  to: 'to',
};

export default function AuditLogsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const reset = { resetKeys: ['page'] };

  const [tab, setTab] = useUrlParam<Tab>('tab', 'entries', TAB_KEYS);
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', PAGINATION.AUDIT_LOGS_PER_PAGE);
  const [sort, setSort] = useUrlServerSort();
  const [qInput, setQ, q] = useUrlSearch('q', reset);
  const [personInput, setPerson, person] = useUrlSearch('person', reset);
  const [actorInput, setActor, actorId] = useUrlSearch('by', reset);
  const [entityIdInput, setEntityId, entityId] = useUrlSearch('entityId', reset);
  const [ipInput, setIp, ip] = useUrlSearch('ip', reset);
  const [requestIdInput, setRequestId, requestId] = useUrlSearch('requestId', reset);
  const [sessionIdInput, setSessionId, sessionId] = useUrlSearch('sessionId', reset);
  const [entity, setEntity] = useUrlParam('entity', '');
  const [source, setSource] = useUrlParam('source', '');
  const [actions, setActions] = useUrlList<string>('action');
  const [outcomes, setOutcomes] = useUrlList<string>('outcome');
  const [integrity, setIntegrity] = useUrlList<string>('integrity');
  const [categories, setCategories] = useUrlList<string>('category');
  const [actorTypes, setActorTypes] = useUrlList<string>('actorType');
  const [roles, setRoles] = useUrlList<string>('role');
  const [severities, setSeverities] = useUrlList<string>('severity');
  const [from, setFrom] = useUrlDate('from');
  const [to, setTo] = useUrlDate('to');
  const [openEntry, setOpenEntry] = useUrlParam('entry', '');
  const [live, setLive] = useUrlFlag('live');
  const [moreFilters, setMoreFilters] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saveOpen, setSaveOpen] = useState(false);
  const [viewName, setViewName] = useState('');
  const [viewShared, setViewShared] = useState(false);

  const meta = useQuery({
    queryKey: ['admin', 'audit', 'meta'],
    queryFn: () => auditService.meta(),
    staleTime: 60_000,
  });
  const views = useQuery({
    queryKey: ['admin', 'audit', 'views'],
    queryFn: () => auditService.views(),
  });
  const you = meta.data?.you;

  /** The filters, as the address holds them (what a saved view keeps). */
  const query: AuditQuery = useMemo(
    () => ({
      ...(q && { q }),
      ...(actions.length && { actions }),
      ...(entity && { entity }),
      ...(entityId && { entityId }),
      ...(person && { person }),
      ...(actorId && { actorId }),
      ...(ip && { ip }),
      ...(outcomes.length && { outcomes }),
      ...(integrity.length && { integrity }),
      ...(categories.length && { categories }),
      ...(actorTypes.length && { actorTypes }),
      ...(roles.length && { roles }),
      ...(severities.length && { severities }),
      ...(requestId && { requestId }),
      ...(sessionId && { sessionId }),
      ...(source && { source }),
      ...(from && { from }),
      ...(to && { to }),
    }),
    [
      q,
      actions,
      entity,
      entityId,
      person,
      actorId,
      ip,
      outcomes,
      integrity,
      categories,
      actorTypes,
      roles,
      severities,
      requestId,
      sessionId,
      source,
      from,
      to,
    ],
  );
  /** As the API takes them: the days as IST boundaries. */
  const apiQuery: AuditQuery = {
    ...query,
    ...(from && { from: `${from}T00:00:00+05:30` }),
    ...(to && { to: `${to}T23:59:59.999+05:30` }),
  };
  const params: AuditListParams = {
    ...apiQuery,
    page,
    limit: pageSize,
    ...(sort ? { sortBy: sort.sortBy, sortOrder: sort.sortOrder } : {}),
  };

  const entries = useQuery({
    queryKey: ['admin', 'audit', 'entries', params],
    queryFn: () => auditService.entries(params),
    enabled: tab === 'entries',
    // Live: the first page again every 5 seconds
    refetchInterval: live && page === 1 ? 5_000 : false,
  });
  const items = entries.data?.items ?? [];
  const filterCount = Object.keys(query).length;

  const applyFilters = (next: AuditQuery) => {
    const sp = new URLSearchParams();
    if (tab !== 'entries') sp.set('tab', tab);
    for (const [key, value] of Object.entries(next) as Array<[keyof AuditQuery, unknown]>) {
      const urlKey = URL_KEYS[key];
      if (!urlKey || value === undefined || value === '' || value === null) continue;
      if (Array.isArray(value)) value.forEach((v) => sp.append(urlKey, String(v)));
      else sp.set(urlKey, String(value));
    }
    router.replace(`/admin/audit-logs${sp.toString() ? `?${sp}` : ''}`);
    setSelected(new Set());
  };

  const verify = useMutation({
    mutationFn: (body: { ids?: string[]; filters?: AuditQuery }) => auditService.verify(body),
    onSuccess: (r) => {
      const changed = r.counts.CHANGED ?? 0;
      if (changed)
        showToast.error(`${changed} of ${r.checked} entries no longer match their seal.`);
      else showToast.success(`${r.checked.toLocaleString('en-IN')} entries checked: none changed.`);
      setSelected(new Set());
      queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
    },
    onError: () => showToast.error('The check could not run.'),
  });
  const exporting = useMutation({
    mutationFn: (format: 'csv' | 'json') =>
      auditService.createExport({ format, filters: apiQuery }),
    onSuccess: async (job) => {
      if (job.status === 'READY') {
        await auditService
          .downloadExport(job.id)
          .catch(() => showToast.error('The export could not be downloaded.'));
      } else {
        showToast.success(
          `Export of ${job.rowCount?.toLocaleString('en-IN') ?? 'the'} entries started: it will be on the Exports tab.`,
        );
        setTab('exports');
      }
      queryClient.invalidateQueries({ queryKey: ['admin', 'audit', 'exports'] });
    },
    onError: () => showToast.error('The export could not be started.'),
  });
  const saveView = useMutation({
    mutationFn: () =>
      auditService.createView({ name: viewName, filters: query, shared: viewShared }),
    onSuccess: () => {
      showToast.success('View saved.');
      setViewName('');
      setViewShared(false);
      queryClient.invalidateQueries({ queryKey: ['admin', 'audit', 'views'] });
    },
    onError: () => showToast.error('The view could not be saved.'),
  });
  const deleteView = useMutation({
    mutationFn: (id: string) => auditService.deleteView(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'audit', 'views'] }),
  });

  const opts = {
    actions: (meta.data?.actions ?? []).map((a) => ({
      value: a.action,
      label: `${a.label}${a.count ? ` (${a.count.toLocaleString('en-IN')})` : ''}`,
    })),
    entities: [
      { value: '', label: 'All record types' },
      ...(meta.data?.entities ?? []).map((e) => ({
        value: e.entity,
        label: `${entityLabel(e.entity)} (${e.count})`,
      })),
    ],
    categories: Object.entries(CATEGORY_LABEL).map(([value, label]) => ({ value, label })),
    outcomes: Object.entries(OUTCOME).map(([value, o]) => ({ value, label: o.label })),
    integrity: [
      ...Object.entries(INTEGRITY).map(([value, i]) => ({ value, label: i.label })),
      { value: 'NOT_CHECKED', label: 'Not checked yet' },
    ],
    actorTypes: Object.entries(ACTOR_TYPE_LABEL).map(([value, label]) => ({ value, label })),
    roles: (meta.data?.roles ?? ['CANDIDATE', 'EMPLOYER', 'ADMIN', 'SUPER_ADMIN']).map((r) => ({
      value: r,
      label: r,
    })),
    severities: Object.entries(SEVERITY).map(([value, s]) => ({ value, label: s.label })),
    sources: [
      { value: '', label: 'Anywhere' },
      ...(meta.data?.sources ?? [])
        .filter((s) => s.source)
        .map((s) => ({ value: s.source!, label: `${s.source} (${s.count})` })),
    ],
    views: [
      { value: '', label: 'Saved views…' },
      ...(views.data ?? []).map((v) => ({
        value: v.id,
        label: `${v.name}${v.shared ? ' (shared)' : ''}`,
      })),
    ],
  };

  const tabs = [
    { key: 'entries', label: 'Entries' },
    { key: 'dashboard', label: 'Dashboard' },
    { key: 'integrity', label: 'Integrity' },
    ...(you?.canExport ? [{ key: 'exports', label: 'Exports' }] : []),
    { key: 'retention', label: 'Retention and holds' },
    ...(you?.canManage ? [{ key: 'settings', label: 'Alerts and streaming' }] : []),
  ];

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission="platform.audit_logs.view"
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text)]">Audit Logs</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Everything people and the platform did, sealed so a change shows, and kept by kind:
              security, admin and finance 8 years, user actions 3, data access 1.
            </p>
          </div>
          {meta.data && !meta.data.sealKey && (
            <Badge variant="warning">Entries are sealed without the key</Badge>
          )}
        </div>

        <Tabs tabs={tabs} activeTab={tab} onChange={(k) => setTab(k as Tab)} />

        {tab === 'entries' && (
          <>
            <Card>
              <div className="space-y-4">
                <div className="grid gap-3 lg:grid-cols-[1fr_auto]">
                  <Input
                    type="search"
                    placeholder="Search: an action, a person, an id, an IP, a reason or anything in the details…"
                    value={qInput}
                    onChange={(e) => setQ(e.target.value)}
                    leftIcon={<Search className="h-4 w-4" />}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-full sm:w-56">
                      <Select
                        options={opts.views}
                        value=""
                        onChange={(id) => {
                          const view = views.data?.find((v) => v.id === id);
                          if (view) applyFilters(view.filters);
                        }}
                        placeholder="Saved views…"
                        clearable={false}
                      />
                    </div>
                    <Button
                      variant="outline"
                      size="md"
                      onClick={() => setSaveOpen(true)}
                      tooltip="Save or manage views"
                    >
                      <Bookmark className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Select
                    multiple
                    searchable
                    options={opts.actions}
                    value={actions}
                    onChange={(v) => {
                      setActions(v);
                      setPage(1);
                    }}
                    placeholder="Any action"
                  />
                  <Input
                    placeholder="Person: a name or email"
                    value={personInput}
                    onChange={(e) => setPerson(e.target.value)}
                  />
                  <Select
                    options={opts.entities}
                    value={entity}
                    onChange={(v) => {
                      setEntity(v);
                      setPage(1);
                    }}
                    placeholder="All record types"
                    searchable
                  />
                  <Input
                    placeholder="Record id"
                    value={entityIdInput}
                    onChange={(e) => setEntityId(e.target.value)}
                  />
                  <Select
                    multiple
                    options={opts.categories}
                    value={categories}
                    onChange={(v) => {
                      setCategories(v);
                      setPage(1);
                    }}
                    placeholder="Any kind"
                  />
                  <Select
                    multiple
                    options={opts.outcomes}
                    value={outcomes}
                    onChange={(v) => {
                      setOutcomes(v);
                      setPage(1);
                    }}
                    placeholder="Any outcome"
                  />
                  <Select
                    multiple
                    options={opts.integrity}
                    value={integrity}
                    onChange={(v) => {
                      setIntegrity(v);
                      setPage(1);
                    }}
                    placeholder="Any integrity"
                  />
                  <Input
                    placeholder="IP address (or its start)"
                    value={ipInput}
                    onChange={(e) => setIp(e.target.value)}
                  />
                </div>

                {moreFilters && (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <Select
                      multiple
                      options={opts.actorTypes}
                      value={actorTypes}
                      onChange={(v) => {
                        setActorTypes(v);
                        setPage(1);
                      }}
                      placeholder="Any kind of actor"
                    />
                    <Select
                      multiple
                      options={opts.roles}
                      value={roles}
                      onChange={(v) => {
                        setRoles(v);
                        setPage(1);
                      }}
                      placeholder="Any role"
                    />
                    <Select
                      multiple
                      options={opts.severities}
                      value={severities}
                      onChange={(v) => {
                        setSeverities(v);
                        setPage(1);
                      }}
                      placeholder="Any severity"
                    />
                    <Select
                      options={opts.sources}
                      value={source}
                      onChange={(v) => {
                        setSource(v);
                        setPage(1);
                      }}
                      placeholder="Anywhere"
                    />
                    <Input
                      placeholder="Person's id"
                      value={actorInput}
                      onChange={(e) => setActor(e.target.value)}
                    />
                    <Input
                      placeholder="Request id"
                      value={requestIdInput}
                      onChange={(e) => setRequestId(e.target.value)}
                    />
                    <Input
                      placeholder="Session id"
                      value={sessionIdInput}
                      onChange={(e) => setSessionId(e.target.value)}
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-end gap-2">
                  {PRESETS.map((p) => {
                    const on = from === p.from() && !to;
                    return (
                      <Button
                        key={p.label}
                        size="sm"
                        variant={on ? 'primary' : 'outline'}
                        onClick={() => {
                          setFrom(p.from());
                          setTo('');
                          setPage(1);
                        }}
                      >
                        {p.label}
                      </Button>
                    );
                  })}
                  <div className="w-40">
                    <DatePicker
                      label="From"
                      value={from}
                      onChange={(v) => {
                        setFrom(v);
                        setPage(1);
                      }}
                    />
                  </div>
                  <div className="w-40">
                    <DatePicker
                      label="To"
                      value={to}
                      onChange={(v) => {
                        setTo(v);
                        setPage(1);
                      }}
                    />
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => setMoreFilters((m) => !m)}>
                    {moreFilters ? 'Fewer filters' : 'More filters'}
                  </Button>
                  {filterCount > 0 && (
                    <Button size="sm" variant="ghost" onClick={() => applyFilters({})}>
                      <X className="h-4 w-4" /> Clear {filterCount}{' '}
                      {filterCount === 1 ? 'filter' : 'filters'}
                    </Button>
                  )}
                </div>
              </div>
            </Card>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-[var(--text-secondary)]">
                {entries.data ? `${entries.data.total.toLocaleString('en-IN')} entries` : ''}
                {selected.size > 0 ? ` · ${selected.size} selected` : ''}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant={live ? 'primary' : 'outline'}
                  onClick={() => {
                    setLive(!live);
                    setPage(1);
                  }}
                  tooltip="The newest entries, every 5 seconds"
                >
                  <Radio className="h-4 w-4" /> {live ? 'Live' : 'Go live'}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  isLoading={verify.isPending}
                  onClick={() =>
                    verify.mutate(selected.size ? { ids: [...selected] } : { filters: apiQuery })
                  }
                  tooltip={
                    selected.size
                      ? 'Check the selected entries against their seals'
                      : 'Check every entry these filters match (up to 5,000)'
                  }
                >
                  <ShieldCheck className="h-4 w-4" /> Verify{' '}
                  {selected.size ? `${selected.size} selected` : 'all matching'}
                </Button>
                {you?.canExport && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      isLoading={exporting.isPending && exporting.variables === 'csv'}
                      onClick={() => exporting.mutate('csv')}
                    >
                      <Download className="h-4 w-4" /> Export CSV
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      isLoading={exporting.isPending && exporting.variables === 'json'}
                      onClick={() => exporting.mutate('json')}
                    >
                      <Download className="h-4 w-4" /> Export JSON
                    </Button>
                  </>
                )}
              </div>
            </div>

            <Card padding="sm">
              {entries.isLoading ? (
                <div className="space-y-3 p-4">
                  {Array.from({ length: 8 }).map((_, i) => (
                    <Skeleton key={i} variant="rect" height={40} />
                  ))}
                </div>
              ) : items.length > 0 ? (
                <AuditEntriesTable
                  id="admin-audit-logs"
                  entries={items}
                  sort={sort}
                  onSort={(next) => {
                    setSort(next);
                    setPage(1);
                  }}
                  onOpen={(id) => setOpenEntry(id)}
                  selected={selected}
                  onSelect={(ids, on) =>
                    setSelected((prev) => {
                      const next = new Set(prev);
                      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
                      return next;
                    })
                  }
                />
              ) : (
                <EmptyState
                  icon={ShieldCheck}
                  title="No audit entries found"
                  description="Try other filters, or a longer period."
                />
              )}
            </Card>

            {entries.data && (
              <Pagination
                currentPage={page}
                totalPages={entries.data.totalPages}
                onPageChange={setPage}
                totalItems={entries.data.total}
                pageSize={pageSize}
                onPageSizeChange={(s) => {
                  setPageSize(s);
                  setPage(1);
                }}
              />
            )}
          </>
        )}

        {tab === 'dashboard' && <AuditDashboard />}
        {tab === 'integrity' && <AuditIntegrityPanel canManage={Boolean(you?.canManage)} />}
        {tab === 'exports' && you?.canExport && <AuditExportsPanel />}
        {tab === 'retention' && <AuditRetentionPanel canManage={Boolean(you?.canManage)} />}
        {tab === 'settings' && you?.canManage && <AuditSettingsPanel />}

        <AuditEntryModal
          entryId={openEntry || null}
          onClose={() => setOpenEntry('')}
          onOpen={(id) => setOpenEntry(id)}
        />

        <Modal isOpen={saveOpen} onClose={() => setSaveOpen(false)} title="Saved views" size="md">
          <div className="space-y-4">
            <div className="space-y-3">
              <Input
                label="Save these filters as"
                value={viewName}
                onChange={(e) => setViewName(e.target.value)}
                placeholder="e.g. Failed staff sign-ins"
              />
              <Checkbox
                label="Shared with everyone who can open the audit log"
                checked={viewShared}
                onChange={(e) => setViewShared(e.target.checked)}
              />
              <Button
                size="sm"
                disabled={!viewName.trim() || filterCount === 0}
                isLoading={saveView.isPending}
                onClick={() => saveView.mutate()}
              >
                Save view
              </Button>
              {filterCount === 0 && (
                <p className="text-xs text-[var(--text-muted)]">Choose some filters first.</p>
              )}
            </div>
            <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
              {(views.data ?? []).map((v) => (
                <li
                  key={v.id}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                >
                  <button
                    type="button"
                    className="text-primary text-left hover:underline"
                    onClick={() => {
                      applyFilters(v.filters);
                      setSaveOpen(false);
                    }}
                  >
                    {v.name}
                    {v.shared && (
                      <span className="ml-2 text-xs text-[var(--text-muted)]">shared</span>
                    )}
                  </button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => deleteView.mutate(v.id)}
                    tooltip="Delete this view"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              ))}
              {(views.data ?? []).length === 0 && (
                <li className="px-3 py-4 text-center text-sm text-[var(--text-muted)]">
                  No saved views yet.
                </li>
              )}
            </ul>
          </div>
        </Modal>
      </div>
    </DashboardLayout>
  );
}
