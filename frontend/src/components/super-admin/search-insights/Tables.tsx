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
  EmptyPageVisit,
  FiltersLeftNothingQuery,
  NotFoundQuery,
  OpenedResult,
  Reformulation,
  SearchFiltersShown,
  SearchInsightsLists,
  TopQuery,
  TrendingQuery,
  UnopenedQuery,
} from '@/types/search-insights';
import { searchFiltersLabel } from '@/lib/search-filters-label';
import { placesText } from '@/lib/places';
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

/** The filters a row's searches ran with, in words; "" when none. */
function filtersText(row: SearchFiltersShown): string {
  if (row.filters) return searchFiltersLabel(row.filters, row.filterNames).join(' · ');
  if (row.filterSets > 1) return `${row.filterSets} different sets of filters`;
  return '';
}

/**
 * A row's search as it ran: its words, its place, and its filters (a landing
 * page's company and role, experience…), or that they weren't recorded then.
 */
function searchAsRun(row: SearchFiltersShown & { query: string; location: string | null }) {
  const filters = filtersText(row);
  return (
    <div>
      {queryCell(row.query)}
      {row.location && (
        <p className="text-xs text-[var(--text-muted)]">in {whereText(row.location)}</p>
      )}
      {filters ? (
        <p className="text-xs break-words text-[var(--text-secondary)]">with {filters}</p>
      ) : (
        row.filterSets === 0 &&
        row.filters === null && (
          <p className="text-xs text-[var(--text-muted)] italic">Filters not recorded</p>
        )
      )}
    </div>
  );
}

/** A search's places as words: "Pune or Mumbai", never the "|" of the address */
const whereText = (location: string) => placesText(location, null, ' or ');

/** A row's search for sorting and the CSV: words, place and filters in one line. */
const searchText = (row: SearchFiltersShown & { query: string; location: string | null }) =>
  [row.query, row.location ? `in ${whereText(row.location)}` : '', filtersText(row)]
    .filter(Boolean)
    .join(' · ');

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
    header: 'Identified people',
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
    cell: (r) => searchAsRun(r),
    value: (r) => searchText(r),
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
    header: 'Identified people',
    type: 'number',
    cell: (r) => fmtNum(r.people),
    value: (r) => r.people,
  },
  {
    id: 'nothing',
    header: 'Still nothing',
    type: 'number',
    cell: (r) =>
      r.nothing ? <span className="text-error font-medium">{fmtNum(r.nothing)}</span> : '0',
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

const filtersLeftNothingColumns: DataTableColumn<FiltersLeftNothingQuery>[] = [
  {
    id: 'query',
    header: 'Search',
    cell: (r) => searchAsRun(r),
    value: (r) => searchText(r),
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
    header: 'Identified people',
    type: 'number',
    cell: (r) => fmtNum(r.people),
    value: (r) => r.people,
  },
  {
    id: 'wordsAlone',
    header: 'Words alone find',
    type: 'number',
    cell: (r) => (
      <span className="font-medium text-[var(--success-dark)]">{fmtNum(r.wordsAlone)}</span>
    ),
    value: (r) => r.wordsAlone,
  },
  {
    id: 'last',
    header: 'Last searched',
    type: 'date',
    cell: (r) => fmtWhen(r.lastSeen),
    value: (r) => new Date(r.lastSeen),
  },
];

/** Pages anyone can open (the public job search and company directory): linked. */
const PUBLIC_SURFACES = new Set(['JOBS', 'COMPANIES']);

/**
 * An empty page as it was seen: its address (linked when public), its place
 * and its filters, or that they weren't recorded then (before 12 Nov 2026).
 */
function emptyPageCell(row: EmptyPageVisit) {
  const filters = filtersText(row);
  return (
    <div>
      {row.path ? (
        PUBLIC_SURFACES.has(row.surface) ? (
          <a
            href={row.path}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary font-medium break-all hover:underline"
          >
            {row.path}
          </a>
        ) : (
          <span className="font-medium break-all text-[var(--text)]">{row.path}</span>
        )
      ) : (
        <span className="text-[var(--text-muted)] italic">Page not recorded</span>
      )}
      {row.location && (
        <p className="text-xs text-[var(--text-muted)]">in {whereText(row.location)}</p>
      )}
      {filters ? (
        <p className="text-xs break-words text-[var(--text-secondary)]">with {filters}</p>
      ) : (
        row.filterSets === 0 && (
          <p className="text-xs text-[var(--text-muted)] italic">Filters not recorded</p>
        )
      )}
    </div>
  );
}

const emptyPageColumns: DataTableColumn<EmptyPageVisit>[] = [
  {
    id: 'page',
    header: 'Page',
    cell: (r) => emptyPageCell(r),
    value: (r) =>
      [
        r.path ?? 'Page not recorded',
        r.location ? `in ${whereText(r.location)}` : '',
        filtersText(r),
      ]
        .filter(Boolean)
        .join(' · '),
  },
  {
    id: 'surface',
    header: 'Search',
    cell: (r) => SURFACE_LABEL[r.surface] ?? r.surface,
    value: (r) => SURFACE_LABEL[r.surface] ?? r.surface,
  },
  {
    id: 'visits',
    header: 'Visits',
    type: 'number',
    cell: (r) => fmtNum(r.visits),
    value: (r) => r.visits,
  },
  {
    id: 'people',
    header: 'Identified people',
    type: 'number',
    cell: (r) => fmtNum(r.people),
    value: (r) => r.people,
  },
  {
    id: 'last',
    header: 'Last visited',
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

/**
 * Searches that found nothing (as typed, or by their filters), empty pages
 * people opened, results nobody opened, searches people rewrote.
 */
export function ProblemsTab({ data }: { data: SearchInsightsLists }) {
  return (
    <div className="space-y-6">
      <Panel
        title="Found nothing as typed"
        note="Searches whose words found nothing, even with no filter. The search then tried a corrected spelling, then fewer of the words; “Still nothing” found nothing either way. Good candidates for synonyms, or for jobs and companies the site is missing. Searches the filters emptied are in the next table."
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
        title="Filters left nothing"
        note="The words find results, but none with the filters searched with them: a landing page narrower than the visitor expected (its company or role), or experience, job type and other choices that rule out every match. “Words alone find” is what the same words find with no filter."
      >
        <ListTable
          id="search-insights-filters-left-nothing"
          data={data.filtersLeftNothing ?? []}
          columns={filtersLeftNothingColumns}
          rowKey={(r) => `${r.query}\u0000${r.location ?? ''}\u0000${filtersText(r)}`}
          exportCsv="searches-filters-left-nothing"
          tableClassName="w-full min-w-[640px] text-sm"
          renderBodyState={
            data.filtersLeftNothing?.length
              ? undefined
              : empty('No search was emptied by its filters alone.')
          }
        />
      </Panel>
      <Panel
        title="Empty pages visited"
        note="Results pages opened without words that showed nothing: a landing page whose jobs have closed (often reached from an old search result), a menu link with nothing behind it, or filters the visitor chose. Pages seen before 12 Nov 2026 show only their place."
      >
        <ListTable
          id="search-insights-empty-pages"
          data={data.emptyPages ?? []}
          columns={emptyPageColumns}
          rowKey={(r) =>
            `${r.surface}\u0000${r.path ?? ''}\u0000${r.location ?? ''}\u0000${filtersText(r)}`
          }
          exportCsv="search-pages-empty"
          tableClassName="w-full min-w-[720px] text-sm"
          renderBodyState={
            data.emptyPages?.length ? undefined : empty('Every page people opened showed results.')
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
    header: 'Identified people',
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
