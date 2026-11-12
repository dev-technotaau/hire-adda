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
 * Permission `analytics.conversions` (the settings: `platform.tracking.*`).
 * Aggregates only: never who did what. Backend: backend/src/tracking.
 */

import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Loader2, Target } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Tabs from '@/components/ui/Tabs';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Overview from '@/components/super-admin/conversions/Overview';
import { FunnelDetail, FunnelList } from '@/components/super-admin/conversions/Funnels';
import Forms from '@/components/super-admin/conversions/Forms';
import { Attribution, Events } from '@/components/super-admin/conversions/Events';
import TagsSettings from '@/components/super-admin/conversions/TagsSettings';
import Activation from '@/components/super-admin/conversions/Activation';
import { PERM } from '@/constants/permissions';
import { useUrlParam } from '@/hooks/use-url-state';
import { usePermissions } from '@/hooks/use-permissions';
import { conversionsService } from '@/services/conversions.service';
import type { ConversionsQuery } from '@/types/conversions';

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'funnels', label: 'Funnels & drop-off' },
  { key: 'activation', label: 'New accounts' },
  { key: 'forms', label: 'Forms' },
  { key: 'sources', label: 'Sources & campaigns' },
  { key: 'events', label: 'Events' },
  { key: 'tags', label: 'Tags & settings' },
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

const DEVICES = [
  { value: 'all', label: 'Every device' },
  { value: 'mobile', label: 'Mobile' },
  { value: 'tablet', label: 'Tablet' },
  { value: 'desktop', label: 'Desktop' },
];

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
    <div className="rounded-xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--error)]">
      The reports couldn’t be loaded. Refresh the page to try again.
    </div>
  );
}

export default function ConversionsPage() {
  const { can } = usePermissions();
  const [tab, setTab] = useUrlParam<TabKey>(
    'tab',
    'overview',
    TABS.map((t) => t.key),
  );
  const [device, setDevice] = useUrlParam<string>(
    'device',
    'all',
    DEVICES.map((d) => d.value),
  );
  const [funnelId, setFunnelId] = useUrlParam<string>('funnel', 'register_candidate', FUNNEL_IDS);
  const [eventName, setEventName] = useState('');
  const [period, setPeriod] = useState('30');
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
  const query: ConversionsQuery = {
    ...range,
    ...(device !== 'all' ? { device: device as ConversionsQuery['device'] } : {}),
  };

  const choosePeriod = (value: string) => {
    setPeriod(value);
    if (value !== 'custom') setPresetRange(lastDays(value));
  };

  const common = { placeholderData: keepPreviousData, staleTime: 60_000 } as const;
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
              Every conversion, where people leave sign-up, onboarding, posting a job and checkout,
              how each form does, where visits come from, and which tags load. Counts only: never
              who did what.
            </p>
          </div>
          <div className="flex w-full flex-wrap items-end gap-2 sm:w-auto">
            <Select
              options={DEVICES}
              value={device}
              onChange={setDevice}
              clearable={false}
              className="w-full sm:w-40"
            />
            <Select
              options={PERIODS}
              value={period}
              onChange={choosePeriod}
              clearable={false}
              className="w-full sm:w-44"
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

        <Tabs tabs={[...TABS]} activeTab={tab} onChange={(k) => setTab(k as TabKey)} />

        {tab === 'overview' &&
          (overview.isLoading ? (
            <Loading />
          ) : overview.isError || !overview.data ? (
            <Failed />
          ) : (
            <Overview data={overview.data} />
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
      </div>
    </DashboardLayout>
  );
}
