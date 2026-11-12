'use client';

/**
 * Job shares (10 Nov 2026): every job link anyone shared, from a job card or
 * a job page, and what followed: how often each was opened and by whom, who
 * signed up, saved, applied or went to the employer's site to apply, and who
 * passed it on. By where it was shared to, where the button was, who shared
 * and the job's source; the most shared jobs and the people who share most.
 *
 * Permission `analytics.shares`. Backend: backend/src/services/job-share.service.ts.
 */

import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Loader2, Search, Share2, X } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Tabs from '@/components/ui/Tabs';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import { sortParams } from '@/components/ui/data-table';
import Overview from '@/components/super-admin/job-shares/Overview';
import { JobsTab, LinksTab, PeopleTab } from '@/components/super-admin/job-shares/Tables';
import {
  CHANNEL_LABEL,
  ORIGIN_LABEL,
  ROLE_LABEL,
  SURFACE_LABEL,
} from '@/components/super-admin/job-shares/labels';
import { PERM } from '@/constants/permissions';
import { useUrlNumber, useUrlPageSize, useUrlParam, useUrlServerSort } from '@/hooks/use-url-state';
import { jobSharesService } from '@/services/job-shares.service';
import type { JobShareListQuery, JobSharesQuery } from '@/types/job-shares';

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'links', label: 'Shared links' },
  { key: 'jobs', label: 'Most shared jobs' },
  { key: 'people', label: 'Who shares most' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

const PERIODS = [
  { value: '1', label: 'Last 24 hours' },
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 3 months' },
  { value: '365', label: 'Last 12 months' },
  { value: 'all', label: 'All time' },
  { value: 'custom', label: 'Choose dates' },
];

const options = (labels: Record<string, string>, all: string) => [
  { value: 'ALL', label: all },
  ...Object.entries(labels).map(([value, label]) => ({ value, label })),
];
const CHANNELS = options(CHANNEL_LABEL, 'Shared anywhere');
const SURFACES = options(SURFACE_LABEL, 'Any button');
const ROLES = options(ROLE_LABEL, 'Shared by anyone');
const ORIGINS = options(ORIGIN_LABEL, 'Any job');
const STATUSES = [
  { value: 'SHARED', label: 'Shared' },
  { value: 'CANCELLED', label: 'Share sheet closed' },
];

const DAY_MS = 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The period as instants (to the minute), set when it is chosen. */
function rangeOf(period: string): { from?: string; to?: string } {
  const to = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  if (period === 'all') return { from: new Date(0).toISOString(), to: to.toISOString() };
  return {
    from: new Date(to.getTime() - Number(period) * DAY_MS).toISOString(),
    to: to.toISOString(),
  };
}

function Loading() {
  return (
    <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-white py-16 text-sm text-[var(--text-muted)]">
      <Loader2 className="h-5 w-5 animate-spin" /> Counting…
    </div>
  );
}

function Failed() {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--error)]">
      The job shares couldn’t be loaded. Refresh the page to try again.
    </div>
  );
}

export default function JobSharesPage() {
  const [tab, setTab] = useUrlParam<TabKey>(
    'tab',
    'overview',
    TABS.map((t) => t.key),
  );
  const [channel, setChannel] = useUrlParam(
    'channel',
    'ALL',
    CHANNELS.map((o) => o.value),
  );
  const [surface, setSurface] = useUrlParam(
    'surface',
    'ALL',
    SURFACES.map((o) => o.value),
  );
  const [role, setRole] = useUrlParam(
    'role',
    'ALL',
    ROLES.map((o) => o.value),
  );
  const [origin, setOrigin] = useUrlParam(
    'origin',
    'ALL',
    ORIGINS.map((o) => o.value),
  );
  const [jobParam, setJob] = useUrlParam('job', '');
  const [sharerParam, setSharer] = useUrlParam('sharer', '');
  const [status, setStatus] = useUrlParam<'SHARED' | 'CANCELLED'>('status', 'SHARED', [
    'SHARED',
    'CANCELLED',
  ]);
  const [q, setQ] = useUrlParam('q', '');
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('pageSize', 25);
  const [sort, setSort] = useUrlServerSort();
  const job = UUID.test(jobParam) ? jobParam : '';
  const sharer = UUID.test(sharerParam) ? sharerParam : '';

  // One job's or one person's links: every one of them, unless narrowed
  const [period, setPeriod] = useState(() => (job || sharer ? 'all' : '30'));
  const [presetRange, setPresetRange] = useState(() => rangeOf(job || sharer ? 'all' : '30'));
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [search, setSearch] = useState(q);

  const range =
    period === 'custom'
      ? {
          from: customFrom ? new Date(`${customFrom}T00:00:00`).toISOString() : undefined,
          to: customTo ? new Date(`${customTo}T23:59:59.999`).toISOString() : undefined,
        }
      : presetRange;
  const query: JobSharesQuery = {
    ...range,
    channel,
    surface,
    role,
    origin,
    jobId: job || undefined,
    sharerId: sharer || undefined,
    limit: 50,
  };
  const listQuery: JobShareListQuery = {
    ...query,
    status,
    q: q || undefined,
    page,
    pageSize,
    ...sortParams(sort),
  };

  const choosePeriod = (value: string) => {
    setPeriod(value);
    if (value !== 'custom') setPresetRange(rangeOf(value));
    setPage(1);
  };
  const filter = (set: (v: string) => void) => (v: string) => {
    set(v);
    setPage(1);
  };

  const summary = useQuery({
    queryKey: ['job-shares', 'summary', query],
    queryFn: () => jobSharesService.summary(query),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    enabled: tab === 'overview',
  });
  const lists = useQuery({
    queryKey: ['job-shares', 'lists', query],
    queryFn: () => jobSharesService.lists(query),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    enabled: tab === 'jobs' || tab === 'people',
  });
  const links = useQuery({
    queryKey: ['job-shares', 'links', listQuery],
    queryFn: () => jobSharesService.shares(listQuery),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    enabled: tab === 'links',
  });

  const narrowedTo = (kind: 'job' | 'sharer', id: string) => {
    if (kind === 'job') setJob(id);
    else setSharer(id);
    setPage(1);
    setTab('links');
  };
  // The job's or person's name, from the links on screen
  const firstLink = links.data?.items[0];
  const jobName = job && firstLink?.job.id === job ? firstLink.job.title : 'one job';
  const sharerName =
    sharer && firstLink?.sharer?.id === sharer ? firstLink.sharer.name : 'one person';

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.ANALYTICS_SHARES}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
              <Share2 className="h-6 w-6 text-[var(--primary)]" aria-hidden="true" />
              Job shares
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-[var(--text-muted)]">
              Every job link shared from a job card or job page, each with its own code: who shared
              it and where, how often it was opened and by whom, and the sign-ups, saves and
              applications that followed. Native and external jobs alike.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Select
              options={PERIODS}
              value={period}
              onChange={choosePeriod}
              clearable={false}
              className="w-40"
            />
            {period === 'custom' && (
              <>
                <Input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  aria-label="From"
                />
                <Input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  aria-label="Until"
                />
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            options={CHANNELS}
            value={channel}
            onChange={filter(setChannel)}
            clearable={false}
            className="w-48"
          />
          <Select
            options={SURFACES}
            value={surface}
            onChange={filter(setSurface)}
            clearable={false}
            className="w-56"
          />
          <Select
            options={ROLES}
            value={role}
            onChange={filter(setRole)}
            clearable={false}
            className="w-48"
          />
          <Select
            options={ORIGINS}
            value={origin}
            onChange={filter(setOrigin)}
            clearable={false}
            className="w-48"
          />
          {job && (
            <button
              type="button"
              onClick={() => filter(setJob)('')}
              className="bg-primary/10 text-primary inline-flex max-w-full items-center gap-1 rounded-full px-3 py-1 text-xs font-medium"
            >
              <span className="truncate">Only {jobName}</span>
              <X className="h-3.5 w-3.5 shrink-0" aria-label="Show every job" />
            </button>
          )}
          {sharer && (
            <button
              type="button"
              onClick={() => filter(setSharer)('')}
              className="bg-primary/10 text-primary inline-flex max-w-full items-center gap-1 rounded-full px-3 py-1 text-xs font-medium"
            >
              <span className="truncate">Only {sharerName}</span>
              <X className="h-3.5 w-3.5 shrink-0" aria-label="Show everyone" />
            </button>
          )}
        </div>

        <Tabs tabs={[...TABS]} activeTab={tab} onChange={(k) => setTab(k as TabKey)} />

        {tab === 'overview' &&
          (summary.isLoading ? (
            <Loading />
          ) : summary.isError || !summary.data ? (
            <Failed />
          ) : (
            <Overview data={summary.data} />
          ))}

        {tab === 'links' && (
          <div className="space-y-3">
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                setQ(search.trim());
                setPage(1);
              }}
            >
              <div className="min-w-0 flex-1 sm:max-w-sm">
                <Input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  // The search applies on Enter: clearing applies at once
                  onClear={() => {
                    setQ('');
                    setPage(1);
                  }}
                  placeholder="Job title, sharer’s email or a link’s code"
                  aria-label="Search the shared links"
                  leftIcon={<Search className="h-4 w-4" aria-hidden />}
                />
              </div>
              <Select
                options={STATUSES}
                value={status}
                onChange={(v) => {
                  setStatus(v as 'SHARED' | 'CANCELLED');
                  setPage(1);
                }}
                clearable={false}
                className="w-48"
              />
            </form>
            {links.isLoading ? (
              <Loading />
            ) : links.isError || !links.data ? (
              <Failed />
            ) : (
              <LinksTab
                data={links.data}
                sort={sort}
                onSort={(next) => {
                  setSort(next);
                  setPage(1);
                }}
                page={page}
                onPage={setPage}
                pageSize={pageSize}
                onPageSize={(s) => {
                  setPageSize(s);
                  setPage(1);
                }}
                cancelled={status === 'CANCELLED'}
              />
            )}
          </div>
        )}

        {(tab === 'jobs' || tab === 'people') &&
          (lists.isLoading ? (
            <Loading />
          ) : lists.isError || !lists.data ? (
            <Failed />
          ) : tab === 'jobs' ? (
            <JobsTab data={lists.data} onPick={(id) => narrowedTo('job', id)} />
          ) : (
            <PeopleTab data={lists.data} onPick={(id) => narrowedTo('sharer', id)} />
          ))}
      </div>
    </DashboardLayout>
  );
}
