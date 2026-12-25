'use client';

/**
 * Conversions & tracking (12 Nov 2026): every conversion (sign-ups,
 * applications, jobs posted, leads, payments, calls and WhatsApp taps…)
 * against the period before; the funnels (sign-up, onboarding, posting a
 * job, checkout, applying) step by step with where people leave; every
 * form's starts, refusals and abandons; the events themselves; where visits
 * and conversions came from; and which tags load, with the tag settings
 * (Google Ads, Meta Conversions API, LinkedIn, X, GA4 from the API).
 *
 * And Hire Adda's own visitor analytics (16 Nov 2026; backend
 * src/tracking/visits): traffic and who is on the site now, every page with
 * its growth and fall and a score, landing pages and what they lead to,
 * journeys step by step, the buttons and links that lead to sign-up,
 * sign-in, enquiries and contact, heatmaps over the live page, where
 * visitors are, the problems they hit, what needs attention, single visits
 * (never who) and campaign links.
 *
 * Most visits are automated, so every report counts only those someone made
 * unless "All visits" is chosen (24 Dec 2026; backend tracking/real-visits.ts);
 * a line under the tabs says how many that leaves out, and when the period
 * before isn't on record to compare with.
 *
 * Permission `analytics.conversions` (single visits: `analytics.journeys`;
 * alerts and campaign links: `analytics.manage`; the settings:
 * `platform.tracking.*`). Backend: backend/src/tracking.
 */

import { useEffect, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Loader2, Search, Target } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Tabs from '@/components/ui/Tabs';
import Select from '@/components/ui/Select';
import DateRangeFilter from '@/components/ui/DateRangeFilter';
import Overview from '@/components/super-admin/conversions/Overview';
import { FunnelDetail, FunnelList } from '@/components/super-admin/conversions/Funnels';
import Forms from '@/components/super-admin/conversions/Forms';
import { Attribution, Events } from '@/components/super-admin/conversions/Events';
import TagsSettings from '@/components/super-admin/conversions/TagsSettings';
import Activation from '@/components/super-admin/conversions/Activation';
import Traffic from '@/components/super-admin/visits/Traffic';
import Pages from '@/components/super-admin/visits/Pages';
import Landing from '@/components/super-admin/visits/Landing';
import Journeys from '@/components/super-admin/visits/Journeys';
import EntryPoints from '@/components/super-admin/visits/EntryPoints';
import Heatmaps from '@/components/super-admin/visits/Heatmaps';
import Geography from '@/components/super-admin/visits/Geography';
import Problems from '@/components/super-admin/visits/Problems';
import Attention from '@/components/super-admin/visits/Attention';
import Sessions from '@/components/super-admin/visits/Sessions';
import CampaignLinks from '@/components/super-admin/visits/CampaignLinks';
import PeriodNote from '@/components/super-admin/visits/PeriodNote';
import {
  CHANNELS,
  COUNTRY_OPTIONS,
  PAGE_TYPE_OPTIONS,
} from '@/components/super-admin/visits/labels';
import { Comparable, countryName } from '@/components/super-admin/visits/viz';
import { PERM } from '@/constants/permissions';
import { useUrlParam } from '@/hooks/use-url-state';
import { usePermissions } from '@/hooks/use-permissions';
import { conversionsService } from '@/services/conversions.service';
import { visitsService } from '@/services/visits.service';
import type { ConversionsQuery } from '@/types/conversions';
import type { AlertStatus, HeatDevice, HeatKind, VisitsQuery } from '@/types/visits';

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'attention', label: 'Needs attention' },
  { key: 'traffic', label: 'Traffic' },
  { key: 'pages', label: 'Pages' },
  { key: 'landing', label: 'Landing pages' },
  { key: 'journeys', label: 'Journeys' },
  { key: 'entry', label: 'Entry points & CTAs' },
  { key: 'heatmaps', label: 'Heatmaps' },
  { key: 'geo', label: 'Geography' },
  { key: 'problems', label: 'Problems' },
  { key: 'visits', label: 'Visits' },
  { key: 'funnels', label: 'Funnels & drop-off' },
  { key: 'activation', label: 'New accounts' },
  { key: 'forms', label: 'Forms' },
  { key: 'sources', label: 'Sources & campaigns' },
  { key: 'links', label: 'Campaign links' },
  { key: 'events', label: 'Events' },
  { key: 'tags', label: 'Tags & settings' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

/** The visitor analytics' tabs: they take the channel and country filters */
const VISIT_TABS = new Set<TabKey>([
  'traffic',
  'pages',
  'landing',
  'journeys',
  'entry',
  'heatmaps',
  'geo',
  'problems',
  'visits',
  'links',
]);
/** Tabs with a kind-of-page filter and a search */
const PAGE_FILTER_TABS = new Set<TabKey>(['pages', 'landing', 'visits']);
/** The filters a tab has no use for aren't shown on it: alerts are of now, accounts have no device or visit */
const NO_PERIOD_TABS = new Set<TabKey>(['attention']);
const NO_VISITS_TABS = new Set<TabKey>(['attention', 'activation']);
/** The heatmap has its own choice of device */
const NO_DEVICE_TABS = new Set<TabKey>(['attention', 'activation', 'heatmaps']);

/**
 * Eighteen reports in one row ran far past the screen, so they sit in two groups, each with its
 * own row: the conversion reports, and the visitor analytics (its alerts and the visit reports).
 * The group always follows the open tab, so a link to `?tab=heatmaps` still opens Heatmaps.
 */
const GROUPS = [
  { key: 'conversions', label: 'Conversions' },
  { key: 'visitors', label: 'Visitors' },
] as const;
type GroupKey = (typeof GROUPS)[number]['key'];
const VISITOR_TABS = new Set<TabKey>(['attention', ...VISIT_TABS]);
const groupOf = (key: TabKey): GroupKey => (VISITOR_TABS.has(key) ? 'visitors' : 'conversions');

const PERIODS = [
  { value: '1', label: 'Last 24 hours' },
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 3 months' },
  { value: '180', label: 'Last 6 months' },
  { value: 'custom', label: 'Choose dates' },
];

const DEVICES = [
  { value: 'all', label: 'Every device' },
  { value: 'mobile', label: 'Mobile' },
  { value: 'tablet', label: 'Tablet' },
  { value: 'desktop', label: 'Desktop' },
];

const VISITS = [
  { value: 'real', label: 'Real visits' },
  { value: 'all', label: 'All visits' },
];

const CHANNEL_OPTIONS = [
  { value: 'all', label: 'Every channel' },
  ...CHANNELS.map((c) => ({ value: c, label: c })),
];
const COUNTRY_SELECT = [
  { value: 'all', label: 'Every country' },
  ...COUNTRY_OPTIONS.map((c) => ({ value: c, label: countryName(c) })),
];
const PAGE_TYPE_SELECT = [{ value: 'all', label: 'Every kind of page' }, ...PAGE_TYPE_OPTIONS];

const FUNNEL_IDS = [
  'register',
  'register_candidate',
  'register_employer',
  'login',
  'onboarding_candidate',
  'onboarding_employer',
  'job_post',
  'checkout',
  'company_claim',
  'apply',
];

const DAY_MS = 24 * 60 * 60 * 1000;

/** The last so many days, up to now (to the minute). */
function lastDays(days: string): { from: string; to: string } {
  const to = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  return {
    from: new Date(to.getTime() - Number(days) * DAY_MS).toISOString(),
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
    <div className="text-error rounded-xl border border-[var(--border)] bg-white p-6 text-sm">
      The reports couldn’t be loaded. Refresh the page to try again.
    </div>
  );
}

export default function ConversionsPage() {
  const { can } = usePermissions();
  const canJourneys = can(PERM.ANALYTICS_JOURNEYS);
  const canManage = can(PERM.ANALYTICS_MANAGE);
  const tabs = TABS.filter((t) => t.key !== 'visits' || canJourneys);
  const [tab, setTab] = useUrlParam<TabKey>(
    'tab',
    'overview',
    tabs.map((t) => t.key),
  );
  const [device, setDevice] = useUrlParam<string>(
    'device',
    'all',
    DEVICES.map((d) => d.value),
  );
  const [visits, setVisits] = useUrlParam<'real' | 'all'>('visits', 'real', ['real', 'all']);
  const [channel, setChannel] = useUrlParam<string>(
    'channel',
    'all',
    CHANNEL_OPTIONS.map((c) => c.value),
  );
  const [country, setCountry] = useUrlParam<string>('country', 'all');
  const [pageType, setPageType] = useUrlParam<string>(
    'pageType',
    'all',
    PAGE_TYPE_SELECT.map((p) => p.value),
  );
  const [by, setBy] = useUrlParam<'path' | 'route'>('by', 'path', ['path', 'route']);
  const [level, setLevel] = useUrlParam<'type' | 'route'>('level', 'type', ['type', 'route']);
  const [heatPath, setHeatPath] = useUrlParam<string>('hpage', '/');
  const [heatDevice, setHeatDevice] = useUrlParam<HeatDevice>('hdevice', 'desktop', [
    'desktop',
    'tablet',
    'mobile',
  ]);
  const [heatKind, setHeatKind] = useUrlParam<HeatKind>('hkind', 'all', [
    'all',
    'click',
    'rage',
    'dead',
  ]);
  const [funnelId, setFunnelId] = useUrlParam<string>('funnel', 'register_candidate', FUNNEL_IDS);
  const [eventName, setEventName] = useState('');
  const [period, setPeriod] = useState('30');
  const [presetRange, setPresetRange] = useState(() => lastDays('30'));
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [sessionsAt, setSessionsAt] = useState({ of: '', page: 1 });
  const [converted, setConverted] = useState<'' | 'yes' | 'no'>('');
  const [alertStatus, setAlertStatus] = useState<AlertStatus | 'active'>('active');
  const [archived, setArchived] = useState(false);

  const range =
    period === 'custom'
      ? {
          from: customFrom ? new Date(`${customFrom}T00:00:00`).toISOString() : undefined,
          to: customTo ? new Date(`${customTo}T23:59:59.999`).toISOString() : undefined,
        }
      : presetRange;
  const query: ConversionsQuery = {
    ...range,
    ...(device !== 'all' && !NO_DEVICE_TABS.has(tab)
      ? { device: device as ConversionsQuery['device'] }
      : {}),
    ...(visits === 'all' ? { visits } : {}),
  };
  const visitsQuery: VisitsQuery = {
    ...query,
    ...(channel !== 'all' ? { channel } : {}),
    ...(country !== 'all' && /^[A-Z]{2}$/.test(country) ? { country } : {}),
  };
  const pageQuery: VisitsQuery = {
    ...visitsQuery,
    ...(pageType !== 'all' ? { pageType } : {}),
    ...(q ? { q } : {}),
  };
  // Another filter begins the list of visits again: its page 5 may have none
  const sessionsOf = JSON.stringify([pageQuery, converted]);
  const sessionsPage = sessionsAt.of === sessionsOf ? sessionsAt.page : 1;

  const choosePeriod = (value: string) => {
    setPeriod(value);
    if (value !== 'custom') setPresetRange(lastDays(value));
  };
  const openHeatmap = (path: string) => {
    setHeatPath(path);
    setTab('heatmaps');
  };

  const common = { placeholderData: keepPreviousData, staleTime: 60_000 } as const;
  const visitTab = VISIT_TABS.has(tab);
  const periodQuery = visitTab ? visitsQuery : query;
  const periodInfo = useQuery({
    queryKey: ['visits', 'period', periodQuery],
    queryFn: () => visitsService.period(periodQuery),
    enabled: !NO_VISITS_TABS.has(tab),
    ...common,
  });
  // No change is shown until it is known that there is one to show
  const comparable = Boolean(periodInfo.data?.comparable) && !periodInfo.isPlaceholderData;
  const overview = useQuery({
    queryKey: ['conversions', 'overview', query],
    queryFn: () => conversionsService.overview(query),
    enabled: tab === 'overview',
    ...common,
  });
  const funnels = useQuery({
    queryKey: ['conversions', 'funnels', query],
    queryFn: () => conversionsService.funnels(query),
    enabled: tab === 'funnels',
    ...common,
  });
  const funnel = useQuery({
    queryKey: ['conversions', 'funnel', funnelId, query],
    queryFn: () => conversionsService.funnel(funnelId, query),
    enabled: tab === 'funnels',
    ...common,
  });
  const forms = useQuery({
    queryKey: ['conversions', 'forms', query],
    queryFn: () => conversionsService.forms(query),
    enabled: tab === 'forms',
    ...common,
  });
  const events = useQuery({
    queryKey: ['conversions', 'events', query, eventName],
    queryFn: () => conversionsService.events({ ...query, name: eventName || undefined }),
    enabled: tab === 'events',
    ...common,
  });
  const attribution = useQuery({
    queryKey: ['conversions', 'attribution', query],
    queryFn: () => conversionsService.attribution(query),
    enabled: tab === 'sources',
    ...common,
  });
  const activation = useQuery({
    queryKey: ['conversions', 'activation', query],
    queryFn: () => conversionsService.activation(query),
    enabled: tab === 'activation',
    ...common,
  });
  const health = useQuery({
    queryKey: ['conversions', 'tag-health', query],
    queryFn: () => conversionsService.tagHealth(query),
    enabled: tab === 'tags',
    ...common,
  });

  // ── The visitor analytics ──
  const traffic = useQuery({
    queryKey: ['visits', 'traffic', visitsQuery],
    queryFn: () => visitsService.traffic(visitsQuery),
    enabled: tab === 'traffic',
    ...common,
  });
  const pages = useQuery({
    queryKey: ['visits', 'pages', pageQuery, by],
    queryFn: () => visitsService.pages({ ...pageQuery, by }),
    enabled: tab === 'pages',
    ...common,
  });
  const landing = useQuery({
    queryKey: ['visits', 'landing', pageQuery, by],
    queryFn: () => visitsService.landing({ ...pageQuery, by }),
    enabled: tab === 'landing',
    ...common,
  });
  const journeys = useQuery({
    queryKey: ['visits', 'journeys', visitsQuery, level],
    queryFn: () => visitsService.journeys({ ...visitsQuery, level }),
    enabled: tab === 'journeys',
    ...common,
  });
  const entry = useQuery({
    queryKey: ['visits', 'entry-points', visitsQuery],
    queryFn: () => visitsService.entryPoints(visitsQuery),
    enabled: tab === 'entry',
    ...common,
  });
  const heatQuery: VisitsQuery = {
    ...visitsQuery,
    path: heatPath,
    by: 'path',
    heatDevice,
    ...(heatKind !== 'all' ? { heatKind } : {}),
  };
  const heatmap = useQuery({
    queryKey: ['visits', 'heatmap', heatQuery],
    queryFn: () => visitsService.heatmap(heatQuery),
    enabled: tab === 'heatmaps' && heatPath.startsWith('/'),
    ...common,
  });
  const geo = useQuery({
    queryKey: ['visits', 'geo', visitsQuery],
    queryFn: () => visitsService.geo(visitsQuery),
    enabled: tab === 'geo',
    ...common,
  });
  const problems = useQuery({
    queryKey: ['visits', 'problems', visitsQuery],
    queryFn: () => visitsService.problems(visitsQuery),
    enabled: tab === 'problems',
    ...common,
  });
  const sessionsQuery: VisitsQuery = {
    ...pageQuery,
    page: sessionsPage,
    limit: 25,
    ...(converted ? { converted } : {}),
  };
  const sessions = useQuery({
    queryKey: ['visits', 'sessions', sessionsQuery],
    queryFn: () => visitsService.sessions(sessionsQuery),
    enabled: tab === 'visits' && canJourneys,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
  // Read on every tab: its count is on the tab's label
  const attention = useQuery({
    queryKey: ['visits', 'attention', alertStatus],
    queryFn: () => visitsService.attention(alertStatus),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const links = useQuery({
    queryKey: ['visits', 'campaign-links', visitsQuery, archived],
    queryFn: () =>
      visitsService.campaignLinks({ ...visitsQuery, archived: archived ? 'yes' : 'no' }),
    enabled: tab === 'links',
    ...common,
  });

  const openAlerts =
    (attention.data?.bySeverity.critical ?? 0) + (attention.data?.bySeverity.warning ?? 0);
  const tabItems = tabs.map((t) =>
    t.key === 'attention' && openAlerts > 0 ? { ...t, label: `${t.label} (${openAlerts})` } : t,
  );
  const group = groupOf(tab);
  // The alert count shows on the group too, so it's seen from the conversion reports
  const groupItems = GROUPS.map((g) =>
    g.key === 'visitors' && openAlerts > 0 ? { ...g, label: `${g.label} (${openAlerts})` } : g,
  );
  const groupTabs = tabItems.filter((t) => groupOf(t.key) === group);
  // Switching group returns to the report last open in it
  const lastTabByGroup = useRef<Partial<Record<GroupKey, TabKey>>>({});
  useEffect(() => {
    lastTabByGroup.current[group] = tab;
  }, [group, tab]);
  const chooseGroup = (key: string) => {
    const next = key as GroupKey;
    if (next === group) return;
    const remembered = lastTabByGroup.current[next];
    const first = tabItems.find((t) => groupOf(t.key) === next)?.key;
    const target = remembered && tabs.some((t) => t.key === remembered) ? remembered : first;
    if (target) setTab(target);
  };
  const pageFilters = PAGE_FILTER_TABS.has(tab);

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.ANALYTICS_CONVERSIONS}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
              <Target className="h-6 w-6 text-[var(--primary)]" aria-hidden="true" />
              Conversions &amp; tracking
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-[var(--text-muted)]">
              Every conversion, where visitors come from and land, the paths they take, the buttons
              and links that bring them to sign up, sign in or get in touch, where they click and
              get stuck, and what needs attention. Counts only: never who did what.
            </p>
          </div>
          <div className="flex w-full flex-wrap items-end gap-2 sm:w-auto">
            {visitTab && (
              <>
                <Select
                  options={CHANNEL_OPTIONS}
                  value={channel}
                  onChange={(v) => setChannel(v || 'all')}
                  clearable={false}
                  className="w-full sm:w-44"
                />
                <Select
                  options={
                    country !== 'all' && !COUNTRY_OPTIONS.includes(country)
                      ? [...COUNTRY_SELECT, { value: country, label: countryName(country) }]
                      : COUNTRY_SELECT
                  }
                  value={country}
                  onChange={(v) => setCountry(v || 'all')}
                  clearable={false}
                  searchable
                  className="w-full sm:w-44"
                />
              </>
            )}
            {!NO_VISITS_TABS.has(tab) && (
              <Select
                options={VISITS}
                value={visits}
                onChange={(v) => setVisits(v === 'all' ? 'all' : 'real')}
                clearable={false}
                className="w-full sm:w-36"
              />
            )}
            {!NO_DEVICE_TABS.has(tab) && (
              <Select
                options={DEVICES}
                value={device}
                onChange={setDevice}
                clearable={false}
                className="w-full sm:w-40"
              />
            )}
            {!NO_PERIOD_TABS.has(tab) && (
              <Select
                options={PERIODS}
                value={period}
                onChange={choosePeriod}
                clearable={false}
                className="w-full sm:w-44"
              />
            )}
            {period === 'custom' && !NO_PERIOD_TABS.has(tab) && (
              <DateRangeFilter
                from={customFrom}
                to={customTo}
                onFromChange={setCustomFrom}
                onToChange={setCustomTo}
                fromLabel="From"
                toLabel="Until"
                inputSize="md"
              />
            )}
          </div>
        </div>

        <div className="space-y-3">
          <Tabs
            variant="pills"
            tabs={groupItems}
            activeTab={group}
            onChange={chooseGroup}
            ariaLabel="Report groups"
            className="w-fit max-w-full"
          />
          <Tabs
            tabs={groupTabs}
            activeTab={tab}
            onChange={(k) => setTab(k as TabKey)}
            ariaLabel={group === 'visitors' ? 'Visitor reports' : 'Conversion reports'}
          />
        </div>

        {pageFilters && (
          <div className="flex flex-wrap items-end gap-2">
            <Select
              options={PAGE_TYPE_SELECT}
              value={pageType}
              onChange={(v) => setPageType(v || 'all')}
              clearable={false}
              searchable
              className="w-full sm:w-56"
            />
            <form
              className="flex w-full gap-2 sm:w-auto"
              onSubmit={(e) => {
                e.preventDefault();
                setQ(search.trim());
              }}
            >
              <div className="relative w-full sm:w-72">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search addresses: /jobs/in/delhi"
                  aria-label="Search addresses"
                  className="h-10 w-full rounded-lg border border-[var(--border)] pr-3 pl-9 text-sm"
                />
              </div>
              <button
                type="submit"
                className="h-10 rounded-lg border border-[var(--border)] px-3 text-sm hover:bg-[var(--bg-secondary)]"
              >
                Search
              </button>
              {q && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setQ('');
                  }}
                  className="h-10 px-2 text-sm text-[var(--primary)] hover:underline"
                >
                  Clear
                </button>
              )}
            </form>
            {(tab === 'pages' || tab === 'landing') && (
              <div
                className="inline-flex rounded-lg bg-[var(--bg-tertiary)] p-1 text-sm"
                role="group"
                aria-label="Group pages by"
              >
                {(
                  [
                    ['path', 'By address'],
                    ['route', 'By kind of address'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={by === k}
                    onClick={() => setBy(k)}
                    className={`rounded-md px-3 py-1 ${by === k ? 'bg-white font-medium shadow-sm' : 'text-[var(--text-secondary)]'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {!NO_VISITS_TABS.has(tab) && periodInfo.data && (
          <PeriodNote
            period={periodInfo.data}
            from={periodQuery.from}
            visits={visits}
            onVisits={setVisits}
          />
        )}

        <Comparable value={comparable}>
          {tab === 'overview' &&
            (overview.isLoading ? (
              <Loading />
            ) : overview.isError || !overview.data ? (
              <Failed />
            ) : (
              <Overview data={overview.data} />
            ))}

          {tab === 'attention' &&
            (attention.isLoading ? (
              <Loading />
            ) : attention.isError || !attention.data ? (
              <Failed />
            ) : (
              <Attention
                data={attention.data}
                status={alertStatus}
                onStatus={setAlertStatus}
                canManage={canManage}
              />
            ))}

          {tab === 'traffic' &&
            (traffic.isLoading ? (
              <Loading />
            ) : traffic.isError || !traffic.data ? (
              <Failed />
            ) : (
              <Traffic data={traffic.data} onChannel={setChannel} onCountry={setCountry} />
            ))}

          {tab === 'pages' &&
            (pages.isLoading ? (
              <Loading />
            ) : pages.isError || !pages.data ? (
              <Failed />
            ) : (
              <Pages data={pages.data} query={pageQuery} onHeatmap={openHeatmap} />
            ))}

          {tab === 'landing' &&
            (landing.isLoading ? (
              <Loading />
            ) : landing.isError || !landing.data ? (
              <Failed />
            ) : (
              <Landing data={landing.data} query={pageQuery} />
            ))}

          {tab === 'journeys' &&
            (journeys.isLoading ? (
              <Loading />
            ) : journeys.isError || !journeys.data ? (
              <Failed />
            ) : (
              <Journeys data={journeys.data} onLevel={setLevel} />
            ))}

          {tab === 'entry' &&
            (entry.isLoading ? (
              <Loading />
            ) : entry.isError || !entry.data ? (
              <Failed />
            ) : (
              <EntryPoints data={entry.data} />
            ))}

          {tab === 'heatmaps' &&
            (heatmap.isError ? (
              <Failed />
            ) : (
              <Heatmaps
                data={heatmap.data}
                loading={heatmap.isFetching}
                path={heatPath}
                device={heatDevice}
                kind={heatKind}
                onPath={setHeatPath}
                onDevice={setHeatDevice}
                onKind={setHeatKind}
              />
            ))}

          {tab === 'geo' &&
            (geo.isLoading ? (
              <Loading />
            ) : geo.isError || !geo.data ? (
              <Failed />
            ) : (
              <Geography data={geo.data} onCountry={setCountry} />
            ))}

          {tab === 'problems' &&
            (problems.isLoading ? (
              <Loading />
            ) : problems.isError || !problems.data ? (
              <Failed />
            ) : (
              <Problems data={problems.data} onHeatmap={openHeatmap} />
            ))}

          {tab === 'visits' &&
            canJourneys &&
            (sessions.isError ? (
              <Failed />
            ) : (
              <Sessions
                data={sessions.data}
                loading={sessions.isFetching}
                converted={converted}
                onConverted={setConverted}
                page={sessionsPage}
                onPage={(page) => setSessionsAt({ of: sessionsOf, page })}
              />
            ))}

          {tab === 'funnels' &&
            (funnels.isLoading ? (
              <Loading />
            ) : funnels.isError || !funnels.data ? (
              <Failed />
            ) : (
              <div className="space-y-6">
                <FunnelList funnels={funnels.data} selected={funnelId} onSelect={setFunnelId} />
                {funnel.isError ? (
                  <Failed />
                ) : (
                  <FunnelDetail report={funnel.data} loading={funnel.isFetching} />
                )}
              </div>
            ))}

          {tab === 'activation' &&
            (activation.isLoading ? (
              <Loading />
            ) : activation.isError || !activation.data ? (
              <Failed />
            ) : (
              <Activation data={activation.data} />
            ))}

          {tab === 'forms' &&
            (forms.isLoading ? (
              <Loading />
            ) : forms.isError || !forms.data ? (
              <Failed />
            ) : (
              <Forms data={forms.data} />
            ))}

          {tab === 'sources' &&
            (attribution.isLoading ? (
              <Loading />
            ) : attribution.isError || !attribution.data ? (
              <Failed />
            ) : (
              <Attribution data={attribution.data} />
            ))}

          {tab === 'links' &&
            (links.isLoading ? (
              <Loading />
            ) : links.isError || !links.data ? (
              <Failed />
            ) : (
              <CampaignLinks
                data={links.data}
                archived={archived}
                onArchived={setArchived}
                canManage={canManage}
              />
            ))}

          {tab === 'events' &&
            (events.isLoading ? (
              <Loading />
            ) : events.isError || !events.data ? (
              <Failed />
            ) : (
              <Events data={events.data} name={eventName} onName={setEventName} />
            ))}

          {tab === 'tags' && (
            <TagsSettings
              health={health.data}
              canView={can(PERM.PLATFORM_TRACKING_VIEW)}
              canEdit={can(PERM.PLATFORM_TRACKING_EDIT)}
            />
          )}
        </Comparable>
      </div>
    </DashboardLayout>
  );
}
