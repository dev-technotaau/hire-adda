'use client';

import { useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronDown, Download, Loader2, RotateCcw } from 'lucide-react';
import Button, { buttonVariants } from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import DateRangeFilter from '@/components/ui/DateRangeFilter';
import EmptyState from '@/components/ui/EmptyState';
import Select from '@/components/ui/Select';
import Skeleton from '@/components/ui/Skeleton';
import { showToast } from '@/components/ui/Toast';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import { useUrlDate, useUrlNumber, useUrlParam } from '@/hooks/use-url-state';
import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/community/india-time';
import {
  changeOf,
  MAX_DAYS,
  METRICS,
  periodFor,
  PRESETS,
  SPLITS,
  usefulRate,
} from '@/lib/community/insights';
import { saveFile } from '@/lib/save-file';
import { cn, formatFileSize } from '@/lib/utils';
import { communityAdmin } from '@/services/community-admin.service';
import { communityInsights } from '@/services/community-insights.service';
import type {
  Insights,
  InsightsCounts,
  InsightsDay,
  InsightsSplit,
  InsightsTotals,
  Period,
} from '@/types/community-insights';
import { BarList, fmtDay, fmtNum, fmtPct, Kpi, Panel, TrendChart, VIZ } from '../../visits/viz';
import ActionMenu, { type MenuAction } from '../ActionMenu';
import { COMMUNITY_KEYS } from '../keys';
import { ListHeader } from '../lists/PostList';
import BestTimes from './BestTimes';
import { SplitPanel, TopPosts } from './Tables';

/**
 * Insights (docs/community-feed/PLAN.md 6.9): how the feed did on some
 * days, compared with as many before them. It never says who anyone was.
 */

const PLACES: Record<string, string> = {
  IMAGE: 'Photos',
  GIF: 'GIFs',
  VIDEO: 'Videos',
  AUDIO: 'Audio',
  FILE: 'Files',
  PICTURE: 'Covers and link pictures',
};

const TRENDS = [{ value: 'posts', label: 'Posts published' }, ...METRICS] as Array<{
  value: keyof InsightsCounts | 'posts';
  label: string;
}>;
type Trend = (typeof TRENDS)[number]['value'];

const FEEDBACK = ['Not useful', 'Somewhat useful', 'Very useful'];

const parts = (list: Array<[number, string]>): string =>
  list
    .filter(([n]) => n > 0)
    .map(([n, name]) => `${fmtNum(n)} ${name}`)
    .join(' · ');

function Headlines({ now, before }: { now: InsightsTotals; before: InsightsTotals }) {
  const of = (key: keyof InsightsCounts | 'posts') => changeOf(now[key], before[key]);
  const rate = usefulRate(now);
  const rateBefore = usefulRate(before);
  return (
    <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-3">
      <Kpi label="Posts published" value={fmtNum(now.posts)} change={of('posts')} />
      <Kpi
        label="Views"
        value={fmtNum(now.views)}
        change={of('views')}
        hint="A post counts as viewed once at least half of it has been on the screen for a second."
      />
      <Kpi
        label="Visitors to posts"
        value={fmtNum(now.visitors)}
        change={of('visitors')}
        hint="An estimate. Each person counts once a day for each post they see, so someone who sees five posts counts five times."
      />
      <Kpi
        label="Contact taps"
        value={fmtNum(now.contacts)}
        change={of('contacts')}
        sub={parts([
          [now.calls, 'calls'],
          [now.whatsapps, 'WhatsApp'],
          [now.emails, 'emails'],
        ])}
        hint="Taps on Show contact, then on each way to get in touch. Calls are taps on Call, as we can’t tell if they connected."
      />
      <Kpi
        label="Link clicks"
        value={fmtNum(now.links)}
        change={of('links')}
        sub={parts([[now.applies, 'more on apply links']])}
      />
      <Kpi
        label="Shares"
        value={fmtNum(now.shares)}
        change={of('shares')}
        sub={parts([[now.shareOpens, 'opens from shared links']])}
      />
      <Kpi label="Poll votes" value={fmtNum(now.votes)} change={of('votes')} />
      <Kpi
        label="Useful rate"
        value={fmtPct(rate)}
        change={rate !== null && rateBefore !== null ? changeOf(rate, rateBefore) : null}
        sub={
          rate === null
            ? 'Nobody has reacted'
            : `${fmtNum(now.useful)} of ${fmtNum(now.useful + now.notUseful)} said Useful`
        }
      />
      <Kpi label="Reports" value={fmtNum(now.reports)} change={of('reports')} inverse />
    </div>
  );
}

function Trends({ days, daysBefore }: { days: InsightsDay[]; daysBefore: InsightsDay[] }) {
  const [trend, setTrend] = useUrlParam<Trend>(
    'show',
    'views',
    TRENDS.map((t) => t.value),
  );
  const name = TRENDS.find((t) => t.value === trend)?.label ?? '';
  return (
    <Panel
      title="Day by day"
      note="The dashed line is the same number of days before."
      actions={
        <Select
          className="w-full sm:w-56"
          label="Show"
          clearable={false}
          options={TRENDS}
          value={trend}
          onChange={(value) => setTrend(value as Trend)}
        />
      }
    >
      <TrendChart
        data={days.map((day, i) => ({
          label: fmtDay(day.day),
          now: day[trend],
          before: daysBefore[i]?.[trend] ?? 0,
        }))}
        xKey="label"
        series={[
          { key: 'now', name, colour: VIZ.series[0] },
          { key: 'before', name: `${name}, days before`, colour: VIZ.muted, dashed: true },
        ]}
      />
    </Panel>
  );
}

function Feedback({ now, before }: { now: InsightsTotals; before: InsightsTotals }) {
  const all = now.feedback.reduce((n, count) => n + count, 0);
  const share = (n: number, of: number) => (of > 0 ? n / of : 0);
  const allBefore = before.feedback.reduce((n, count) => n + count, 0);
  return (
    <Panel
      title="How useful is this feed?"
      note={`${fmtNum(all)} ${all === 1 ? 'answer' : 'answers'} from the card in the feed. Nobody’s name is kept.`}
    >
      <BarList
        empty="Nobody has answered on these days."
        max={1}
        format={(n) => fmtPct(n)}
        rows={
          all === 0
            ? []
            : // The best first
              [2, 1, 0].map((i) => ({
                key: FEEDBACK[i],
                label: FEEDBACK[i],
                value: share(now.feedback[i], all),
                sub: fmtNum(now.feedback[i]),
                change:
                  allBefore > 0
                    ? changeOf(share(now.feedback[i], all), share(before.feedback[i], allBefore))
                    : null,
                inverse: i === 0,
              }))
        }
      />
    </Panel>
  );
}

function Storage() {
  const { data, error } = useQuery({
    queryKey: COMMUNITY_KEYS.storage,
    queryFn: communityAdmin.storage,
    staleTime: 5 * 60_000,
  });
  return (
    <Panel
      title="Photos, videos and files"
      note={
        data
          ? `${formatFileSize(data.bytes)} in storage now, in ${fmtNum(data.files)} uploads`
          : undefined
      }
    >
      {data ? (
        <BarList
          empty="Nothing has been uploaded yet."
          format={formatFileSize}
          rows={data.byKind.map(({ kind, files, bytes }) => ({
            key: kind,
            label: PLACES[kind] ?? kind,
            value: bytes,
            sub: fmtNum(files),
          }))}
        />
      ) : error ? (
        <p className="py-8 text-center text-sm text-[var(--text-secondary)]">
          {errorMessage(error, 'This couldn’t be loaded.')}
        </p>
      ) : (
        <Skeleton variant="rect" height={120} />
      )}
    </Panel>
  );
}

function ExportMenu({ period }: { period: Period }) {
  const [busy, setBusy] = useState(false);
  const save = async (what: 'days' | 'posts' | InsightsSplit) => {
    setBusy(true);
    try {
      saveFile(
        await communityInsights.exportCsv(period, what),
        `community-${what}-${period.from}-to-${period.to}.csv`,
      );
    } catch (err) {
      showToast.error(errorMessage(err, 'The file couldn’t be made. Please try again.'));
    } finally {
      setBusy(false);
    }
  };
  const item = (what: 'days' | 'posts' | InsightsSplit, label: string): MenuAction => ({
    key: what,
    label,
    icon: Download,
    run: () => void save(what),
  });
  return (
    <ActionMenu
      label="Export as CSV"
      busy={busy}
      disabled={busy}
      items={[
        item('days', 'Day by day'),
        item('posts', 'Every post'),
        ...SPLITS.map(({ value, label }, i) => ({
          ...item(value, `By ${label.charAt(0).toLowerCase()}${label.slice(1)}`),
          apart: i === 0,
        })),
      ]}
      className={cn(buttonVariants({ variant: 'outline' }), 'bg-white')}
    >
      {busy ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : (
        <Download className="h-4 w-4" aria-hidden="true" />
      )}
      Export
      <ChevronDown className="h-4 w-4" aria-hidden="true" />
    </ActionMenu>
  );
}

function Report({ found, period }: { found: Insights; period: Period }) {
  return (
    <div className="space-y-6">
      <Headlines now={found.totals} before={found.totalsBefore} />
      <Trends days={found.days} daysBefore={found.daysBefore} />
      <TopPosts period={period} />
      <SplitPanel period={period} />
      <BestTimes times={found.times} />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Feedback now={found.totals} before={found.totalsBefore} />
        <Storage />
      </div>
    </div>
  );
}

export default function InsightsPage() {
  const { can } = usePermissions();
  const [days, setDays] = useUrlNumber('days', 28);
  const [from, setFrom] = useUrlDate('from');
  const [to, setTo] = useUrlDate('to');
  const period = periodFor({ from, to }, days);
  const chosen = Boolean(from || to);

  const { data, error, isPlaceholderData, refetch } = useQuery({
    queryKey: [...COMMUNITY_KEYS.insights, period],
    queryFn: () => communityInsights.overview(period as Period),
    enabled: period !== null,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });

  return (
    <div className="space-y-6">
      <ListHeader
        title="Insights"
        about="What people did in the feed, compared with the same number of days before. It never shows who anyone was."
      >
        {period && <ExportMenu period={period} />}
      </ListHeader>

      <div className="flex flex-wrap items-center gap-3">
        <div
          role="group"
          aria-label="Which days"
          className="flex rounded-lg border border-[var(--border)] bg-white p-0.5"
        >
          {PRESETS.map((preset) => {
            const on = !chosen && period !== null && days === preset;
            return (
              <button
                key={preset}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setFrom('');
                  setTo('');
                  setDays(preset);
                }}
                className={cn(
                  'focus-visible:ring-primary/50 min-h-11 rounded-md px-3 text-sm font-semibold tabular-nums focus-visible:ring-2 focus-visible:outline-none sm:min-h-9 sm:px-4',
                  on
                    ? 'bg-primary text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                )}
              >
                {preset} days
              </button>
            );
          })}
        </div>
        <DateRangeFilter
          from={from}
          to={to}
          onFromChange={setFrom}
          onToChange={setTo}
          inputSize="md"
          fieldClassName="bg-white"
        />
        {data && period && (
          <p className="text-sm text-[var(--text-secondary)]" aria-live="polite">
            {shortDate(`${data.period.from}T06:30:00Z`)} to{' '}
            {shortDate(`${data.period.to}T06:30:00Z`)}, compared with{' '}
            {shortDate(`${data.before.from}T06:30:00Z`)} to{' '}
            {shortDate(`${data.before.to}T06:30:00Z`)}
          </p>
        )}
      </div>

      {!period ? (
        <Card>
          <p className="py-6 text-center text-sm text-[var(--text)]">
            {from && to
              ? `Choose up to ${MAX_DAYS} days, with the first one before the last.`
              : 'Choose the other day too.'}
          </p>
        </Card>
      ) : data ? (
        <div
          aria-busy={isPlaceholderData}
          className={cn('transition-opacity', isPlaceholderData && 'opacity-60')}
        >
          <Report found={data} period={period} />
        </div>
      ) : error ? (
        <Card>
          <div role="alert">
            <EmptyState
              icon={RotateCcw}
              title="Insights couldn’t be loaded"
              description={errorMessage(error, 'Check your connection, then try again.')}
              action={<Button onClick={() => void refetch()}>Try again</Button>}
            />
          </div>
        </Card>
      ) : (
        <div role="status" className="space-y-4">
          <span className="sr-only">Loading Insights</span>
          <Skeleton variant="rect" height={200} />
          <Skeleton variant="rect" height={300} />
        </div>
      )}

      <p className="text-sm text-[var(--text-secondary)]">
        Staff and known bots aren’t counted. Clicks on the cards between posts are in{' '}
        {can(PERM.ANALYTICS_CONVERSIONS) ? (
          <Link
            href="/super-admin/conversions"
            className="text-primary focus-visible:ring-primary/50 rounded-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
          >
            Conversions
          </Link>
        ) : (
          'Conversions'
        )}
        , with the site’s other buttons.
      </p>
    </div>
  );
}
