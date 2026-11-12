'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import Card from '@/components/ui/Card';
import {
  DataTable,
  STANDARD_TABLE,
  standardColumns,
  type DataTableColumn,
  type DataTableProps,
} from '@/components/ui/data-table';
import { fmtNum, fmtPct } from '@/components/super-admin/resume-insights/Overview';
import type {
  NotFoundQuery,
  OpenedResult,
  Reformulation,
  SearchInsightsLists,
  TopQuery,
  TrendingQuery,
  UnopenedQuery,
} from '@/types/search-insights';
import { Panel, SURFACE_LABEL } from './Overview';

const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

const fmtGrowth = (growth: number | null) =>
  growth === null ? 'New' : `+${Math.round(growth * 100).toLocaleString('en-IN')}%`;

/** The site's admin table in a card, client-sorted, with a CSV of what it shows. */
function ListTable<T>({ columns, ...props }: DataTableProps<T>) {
  return (
    <Card padding="sm">
      <DataTable<T> {...STANDARD_TABLE} {...props} columns={standardColumns(columns)} />
    </Card>
  );
}

function empty(text: string) {
  return function EmptyBody(colSpan: number) {
    return (
      <tr>
        <td colSpan={colSpan} className="px-4 py-10 text-center text-sm text-[var(--text-muted)]">
          {text}
        </td>
      </tr>
    );
  };
}

const queryCell = (q: string) => (
  <span className="font-medium break-words text-[var(--text)]">&ldquo;{q}&rdquo;</span>
);

// ── The searches people make ─────────────────────────────────────────────

const topColumns: DataTableColumn<TopQuery>[] = [
  { id: 'query', header: 'Search', cell: (r) => queryCell(r.query), value: (r) => r.query },
  {
    id: 'searches',
    header: 'Searches',
    type: 'number',
    cell: (r) => fmtNum(r.searches),
    value: (r) => r.searches,
  },
  {
    id: 'people',
    header: 'People',
    type: 'number',
    cell: (r) => fmtNum(r.people),
    value: (r) => r.people,
  },
  {
    id: 'results',
    header: 'Results found',
    type: 'number',
    cell: (r) => fmtNum(r.avgResults),
    value: (r) => r.avgResults,
  },
  {
    id: 'opened',
    header: 'Opened something',
    type: 'number',
    cell: (r) => fmtPct(r.clickRate),
    value: (r) => r.clickRate,
  },
  {
    id: 'nothing',
    header: 'Found nothing',
    type: 'number',
    cell: (r) => fmtPct(r.zeroResultRate),
    value: (r) => r.zeroResultRate,
  },
  {
    id: 'applied',
    header: 'Applications',
    type: 'number',
    cell: (r) => fmtNum(r.converted),
    value: (r) => r.converted,
  },
  {
    id: 'last',
    header: 'Last searched',
    type: 'date',
    cell: (r) => fmtWhen(r.lastSeen),
    value: (r) => new Date(r.lastSeen),
  },
];

const trendingColumns: DataTableColumn<TrendingQuery>[] = [
  { id: 'query', header: 'Search', cell: (r) => queryCell(r.query), value: (r) => r.query },
  {
    id: 'recent',
    header: 'Latest 7 days',
    type: 'number',
    cell: (r) => fmtNum(r.recent),
    value: (r) => r.recent,
  },
  {
    id: 'previous',
    header: '7 days before',
    type: 'number',
    cell: (r) => fmtNum(r.previous),
    value: (r) => r.previous,
  },
  {
    id: 'growth',
    header: 'Change',
    type: 'number',
    cell: (r) => (
      <span className="font-medium text-[var(--success-dark)]">{fmtGrowth(r.growth)}</span>
    ),
    value: (r) => (r.growth === null ? Number.MAX_SAFE_INTEGER : r.growth),
  },
];

/** The most searched words and how they do; what's rising. */
export function SearchesTab({ data }: { data: SearchInsightsLists }) {
  return (
    <div className="space-y-6">
      <Panel
        title="Most searched"
        note="Each search counted once. “Applications” counts jobs opened from it that the same signed-in person applied to within 14 days."
      >
        <ListTable
          id="search-insights-top"
          data={data.top}
          columns={topColumns}
          rowKey={(r) => r.query}
          exportCsv="most-searched"
          tableClassName="w-full min-w-[860px] text-sm"
          renderBodyState={data.top.length ? undefined : empty('No searches in this period.')}
        />
      </Panel>
      <Panel
        title="Trending"
        note="Searched more in the latest 7 days than in the 7 days before (or the whole period, when shorter)."
      >
        <ListTable
          id="search-insights-trending"
          data={data.trending}
          columns={trendingColumns}
          rowKey={(r) => r.query}
          exportCsv="trending-searches"
          tableClassName="w-full min-w-[560px] text-sm"
          renderBodyState={
            data.trending.length ? undefined : empty('Nothing searched more than before.')
          }
        />
      </Panel>
    </div>
  );
}

// ── Where people struggle ────────────────────────────────────────────────

const notFoundColumns: DataTableColumn<NotFoundQuery>[] = [
  {
    id: 'query',
    header: 'Search',
    cell: (r) => (
      <div>
        {queryCell(r.query)}
        {r.location && <p className="text-xs text-[var(--text-muted)]">in {r.location}</p>}
      </div>
    ),
    value: (r) => r.query,
  },
  {
    id: 'searches',
    header: 'Searches',
    type: 'number',
    cell: (r) => fmtNum(r.searches),
    value: (r) => r.searches,
  },
  {
    id: 'people',
    header: 'People',
    type: 'number',
    cell: (r) => fmtNum(r.people),
    value: (r) => r.people,
  },
  {
    id: 'nothing',
    header: 'Still nothing',
    type: 'number',
    cell: (r) =>
      r.nothing ? (
        <span className="font-medium text-[var(--error)]">{fmtNum(r.nothing)}</span>
      ) : (
        '0'
      ),
    value: (r) => r.nothing,
  },
  {
    id: 'corrected',
    header: 'Spelling corrected',
    type: 'number',
    cell: (r) => (
      <div>
        {fmtNum(r.corrected)}
        {r.usualCorrection && (
          <p className="text-xs text-[var(--text-muted)]">to &ldquo;{r.usualCorrection}&rdquo;</p>
        )}
      </div>
    ),
    value: (r) => r.corrected,
  },
  {
    id: 'relaxed',
    header: 'Fewer words',
    type: 'number',
    cell: (r) => fmtNum(r.relaxed),
    value: (r) => r.relaxed,
  },
  {
    id: 'last',
    header: 'Last searched',
    type: 'date',
    cell: (r) => fmtWhen(r.lastSeen),
    value: (r) => new Date(r.lastSeen),
  },
];

const unopenedColumns: DataTableColumn<UnopenedQuery>[] = [
  { id: 'query', header: 'Search', cell: (r) => queryCell(r.query), value: (r) => r.query },
  {
    id: 'searches',
    header: 'Searches',
    type: 'number',
    cell: (r) => fmtNum(r.searches),
    value: (r) => r.searches,
  },
  {
    id: 'unopened',
    header: 'Nothing opened',
    type: 'number',
    cell: (r) => fmtPct(r.searches ? r.unopened / r.searches : null),
    value: (r) => (r.searches ? r.unopened / r.searches : null),
  },
  {
    id: 'results',
    header: 'Results found',
    type: 'number',
    cell: (r) => fmtNum(r.avgResults),
    value: (r) => r.avgResults,
  },
];

const reformulationColumns: DataTableColumn<Reformulation>[] = [
  {
    id: 'pair',
    header: 'Searched, then searched instead',
    cell: (r) => (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        {queryCell(r.query)}
        <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-label="then" />
        {queryCell(r.instead)}
      </span>
    ),
    value: (r) => `${r.query} → ${r.instead}`,
  },
  {
    id: 'times',
    header: 'Times',
    type: 'number',
    cell: (r) => fmtNum(r.times),
    value: (r) => r.times,
  },
];

/** Searches that found nothing, results nobody opened, searches people rewrote. */
export function ProblemsTab({ data }: { data: SearchInsightsLists }) {
  return (
    <div className="space-y-6">
      <Panel
        title="Found nothing as typed"
        note="Searches whose words found nothing. The search then tried a corrected spelling, then fewer of the words; “Still nothing” found nothing either way. Good candidates for synonyms, or for jobs and companies the site is missing."
      >
        <ListTable
          id="search-insights-not-found"
          data={data.notFound}
          columns={notFoundColumns}
          rowKey={(r) => `${r.query}\u0000${r.location ?? ''}`}
          exportCsv="searches-found-nothing"
          tableClassName="w-full min-w-[820px] text-sm"
          renderBodyState={
            data.notFound.length ? undefined : empty('Every search found something as typed.')
          }
        />
      </Panel>
      <Panel
        title="Results nobody opened"
        note="Searched at least 3 times, and in 7 of 10 searches or more nothing was opened: the results likely weren’t what people meant."
      >
        <ListTable
          id="search-insights-unopened"
          data={data.unopened}
          columns={unopenedColumns}
          rowKey={(r) => r.query}
          exportCsv="searches-nothing-opened"
          tableClassName="w-full min-w-[520px] text-sm"
          renderBodyState={data.unopened.length ? undefined : empty('No such searches.')}
        />
      </Panel>
      <Panel
        title="Searched again instead"
        note="The same person searched again within 3 minutes without opening anything first. The second search is often the word the site should have understood (a synonym or a spelling)."
      >
        <ListTable
          id="search-insights-reformulations"
          data={data.reformulations}
          columns={reformulationColumns}
          rowKey={(r) => `${r.query}\u0000${r.instead}`}
          exportCsv="searches-rewritten"
          tableClassName="w-full min-w-[480px] text-sm"
          renderBodyState={data.reformulations.length ? undefined : empty('No rewritten searches.')}
        />
      </Panel>
    </div>
  );
}

// ── What people open ─────────────────────────────────────────────────────

const openedColumns: DataTableColumn<OpenedResult>[] = [
  {
    id: 'result',
    header: 'Result',
    cell: (r) => (
      <div className="min-w-[12rem]">
        {r.href ? (
          <Link href={r.href} target="_blank" className="text-primary font-medium hover:underline">
            {r.label}
          </Link>
        ) : (
          <span className="font-medium text-[var(--text)]">{r.label}</span>
        )}
        {r.detail && <p className="text-xs text-[var(--text-muted)]">{r.detail}</p>}
      </div>
    ),
    value: (r) => r.label,
  },
  {
    id: 'surface',
    header: 'From',
    type: 'enum',
    cell: (r) => SURFACE_LABEL[r.surface] ?? r.surface,
    value: (r) => SURFACE_LABEL[r.surface] ?? r.surface,
  },
  {
    id: 'clicks',
    header: 'Opened',
    type: 'number',
    cell: (r) => fmtNum(r.clicks),
    value: (r) => r.clicks,
  },
  {
    id: 'people',
    header: 'People',
    type: 'number',
    cell: (r) => fmtNum(r.people),
    value: (r) => r.people,
  },
  {
    id: 'position',
    header: 'Place in results',
    type: 'number',
    cell: (r) => (r.avgPosition === null ? '—' : `#${r.avgPosition.toLocaleString('en-IN')}`),
    value: (r) => r.avgPosition,
  },
  {
    id: 'applied',
    header: 'Applications',
    type: 'number',
    cell: (r) => (r.converted === null ? '—' : fmtNum(r.converted)),
    value: (r) => r.converted,
  },
];

/** The results opened most from searches. */
export function OpenedTab({ data }: { data: SearchInsightsLists }) {
  return (
    <Panel
      title="Opened most from searches"
      note="Jobs, CVs and companies opened from search results; candidates are named only by their headline. “Place in results” is where they were on average (1 = first)."
    >
      <ListTable
        id="search-insights-opened"
        data={data.opened}
        columns={openedColumns}
        rowKey={(r) => `${r.surface}:${r.id}`}
        exportCsv="opened-from-search"
        tableClassName="w-full min-w-[760px] text-sm"
        renderBodyState={
          data.opened.length ? undefined : empty('Nothing opened from a search in this period.')
        }
      />
    </Panel>
  );
}
