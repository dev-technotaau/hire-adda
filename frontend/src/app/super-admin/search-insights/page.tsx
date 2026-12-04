'use client';

/**
 * Search insights (10 Nov 2026): what people search for (most searched,
 * trending), what they open and then apply to, what finds nothing and where
 * searches go wrong (results nobody opens, searches rewritten), across the
 * public job search, candidates' job search, employers' CV search and the
 * company directory, and the search engine's own slowest searches
 * (OpenSearch Query Insights). Relevance feedback (12 Nov 2026): the answers
 * to "How relevant do you find these jobs?" on the public job search.
 * Patterns and heatmaps (16 Nov 2026): when people search (day against
 * hour), how many words, what they find, how deep they go, places and
 * filters, against the period before.
 *
 * Permission `analytics.search`. Counts only: no list says who searched.
 * Backend: backend/src/services/search-events.service.ts.
 */

import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Loader2, ScanSearch } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Tabs from '@/components/ui/Tabs';
import Select from '@/components/ui/Select';
import DateRangeFilter from '@/components/ui/DateRangeFilter';
import Overview, { SURFACE_LABEL } from '@/components/super-admin/search-insights/Overview';
import {
  OpenedTab,
  ProblemsTab,
  SearchesTab,
} from '@/components/super-admin/search-insights/Tables';
import EngineTab from '@/components/super-admin/search-insights/Engine';
import RelevanceTab from '@/components/super-admin/search-insights/Relevance';
import PatternsTab from '@/components/super-admin/search-insights/Patterns';
import PlacesTab from '@/components/super-admin/search-insights/Places';
import { PERM } from '@/constants/permissions';
import { useUrlParam } from '@/hooks/use-url-state';
import { searchInsightsService } from '@/services/search-insights.service';
import type { SearchInsightsQuery, SearchSurfaceKey } from '@/types/search-insights';

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'patterns', label: 'Patterns & heatmaps' },
  { key: 'searches', label: 'Searches' },
  { key: 'problems', label: 'Where search fails' },
  { key: 'opened', label: 'Opened results' },
  { key: 'relevance', label: 'Relevance feedback' },
  { key: 'places', label: 'Places' },
  { key: 'engine', label: 'Search engine' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

const PERIODS = [
  { value: '1', label: 'Last 24 hours' },
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 3 months' },
  { value: '180', label: 'Last 6 months' },
  { value: 'custom', label: 'Choose dates' },
];

const SURFACES = [
  { value: 'ALL', label: 'Every search' },
  ...(Object.entries(SURFACE_LABEL) as Array<[SearchSurfaceKey, string]>).map(([value, label]) => ({
    value,
    label,
  })),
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
      The insights couldn’t be loaded. Refresh the page to try again.
    </div>
  );
}

export default function SearchInsightsPage() {
  const [tab, setTab] = useUrlParam<TabKey>(
    'tab',
    'overview',
    TABS.map((t) => t.key),
  );
  const [surface, setSurface] = useUrlParam<string>(
    'search',
    'ALL',
    SURFACES.map((s) => s.value),
  );
  const [period, setPeriod] = useState('30');
  // The period as instants, set when it is chosen (in the viewer's time zone)
  const [presetRange, setPresetRange] = useState(() => lastDays('30'));
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const range =
    period === 'custom'
      ? {
          from: customFrom ? new Date(`${customFrom}T00:00:00`).toISOString() : undefined,
          to: customTo ? new Date(`${customTo}T23:59:59.999`).toISOString() : undefined,
        }
      : presetRange;
  const query: SearchInsightsQuery = {
    ...range,
    surface: surface as SearchInsightsQuery['surface'],
    limit: 50,
  };

  const choosePeriod = (value: string) => {
    setPeriod(value);
    if (value !== 'custom') setPresetRange(lastDays(value));
  };

  const summary = useQuery({
    queryKey: ['search-insights', 'summary', query],
    queryFn: () => searchInsightsService.summary(query),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    enabled: tab === 'overview',
  });
  const lists = useQuery({
    queryKey: ['search-insights', 'lists', query],
    queryFn: () => searchInsightsService.lists(query),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    enabled: tab === 'searches' || tab === 'problems' || tab === 'opened',
  });
  const patterns = useQuery({
    queryKey: ['search-insights', 'patterns', query],
    queryFn: () => searchInsightsService.patterns(query),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    enabled: tab === 'patterns',
  });
  const relevance = useQuery({
    queryKey: ['search-insights', 'relevance', query],
    queryFn: () => searchInsightsService.relevance(query),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    enabled: tab === 'relevance',
  });

  // How well the place search reads places (3 Dec 2026)
  const places = useQuery({
    queryKey: ['search-insights', 'places', query],
    queryFn: () => searchInsightsService.places(query),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    enabled: tab === 'places',
  });

  const engine = useQuery({
    queryKey: ['search-insights', 'engine'],
    queryFn: () => searchInsightsService.engine(),
    staleTime: 60_000,
    enabled: tab === 'engine',
  });

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.ANALYTICS_SEARCH}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
              <ScanSearch className="h-6 w-6 text-[var(--primary)]" aria-hidden="true" />
              Search insights
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-[var(--text-muted)]">
              What people search for, what they open and go on to apply to, what finds nothing and
              where searches go wrong, in job, CV and company search. Counts only: never who
              searched.
            </p>
          </div>
          {tab !== 'engine' && (
            <div className="flex flex-wrap items-end gap-2">
              <Select
                options={SURFACES}
                value={surface}
                onChange={setSurface}
                clearable={false}
                className="w-56"
              />
              <Select
                options={PERIODS}
                value={period}
                onChange={choosePeriod}
                clearable={false}
                className="w-44"
              />
              {period === 'custom' && (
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
        {tab === 'patterns' &&
          (patterns.isLoading ? (
            <Loading />
          ) : patterns.isError || !patterns.data ? (
            <Failed />
          ) : (
            <PatternsTab data={patterns.data} />
          ))}
        {(tab === 'searches' || tab === 'problems' || tab === 'opened') &&
          (lists.isLoading ? (
            <Loading />
          ) : lists.isError || !lists.data ? (
            <Failed />
          ) : tab === 'searches' ? (
            <SearchesTab data={lists.data} />
          ) : tab === 'problems' ? (
            <ProblemsTab data={lists.data} />
          ) : (
            <OpenedTab data={lists.data} />
          ))}
        {tab === 'relevance' &&
          (relevance.isLoading ? (
            <Loading />
          ) : relevance.isError || !relevance.data ? (
            <Failed />
          ) : (
            <RelevanceTab data={relevance.data} surface={surface} />
          ))}

        {tab === 'places' &&
          (places.isLoading ? (
            <Loading />
          ) : places.isError || !places.data ? (
            <Failed />
          ) : (
            <PlacesTab data={places.data} />
          ))}

        {tab === 'engine' &&
          (engine.isLoading ? (
            <Loading />
          ) : engine.isError || !engine.data ? (
            <Failed />
          ) : (
            <EngineTab data={engine.data} />
          ))}
      </div>
    </DashboardLayout>
  );
}
