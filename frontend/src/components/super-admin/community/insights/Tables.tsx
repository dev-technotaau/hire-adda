'use client';

import { useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Pagination from '@/components/ui/Pagination';
import Select from '@/components/ui/Select';
import Skeleton from '@/components/ui/Skeleton';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { usePermissions } from '@/hooks/use-permissions';
import { useUrlParam } from '@/hooks/use-url-state';
import { errorMessage } from '@/lib/api';
import { postNumber } from '@/lib/community/format';
import { METRICS, SPLITS, usefulRate } from '@/lib/community/insights';
import { cn } from '@/lib/utils';
import { communityInsights } from '@/services/community-insights.service';
import type {
  InsightsCounts,
  InsightsMetric,
  InsightsSplit,
  Period,
} from '@/types/community-insights';
import {
  Empty,
  fmtNum,
  fmtPct,
  Panel,
  TableFrame,
  td,
  tdNum,
  th,
  thNum,
  VIZ,
} from '../../visits/viz';
import { LISTS } from '../BackToList';
import { COMMUNITY_KEYS } from '../keys';

/** Insights' tables: the top posts, and every count in groups (PLAN.md 6.9). */

const COLUMNS: InsightsMetric[] = ['views', 'visitors', 'contacts', 'shares'];
const NAMES = new Map(METRICS.map(({ value, label }) => [value, label]));
const PAGE_SIZE = 10;
/** Groups shown until staff ask for the rest */
const FIRST_GROUPS = 10;

/** Each column, and the one it's sorted by if that isn't already there */
const columnsFor = (sort: InsightsMetric): InsightsMetric[] =>
  COLUMNS.includes(sort) ? COLUMNS : [...COLUMNS, sort];

function Cells({ row, columns }: { row: InsightsCounts; columns: InsightsMetric[] }) {
  return (
    <>
      {columns.map((metric) => (
        <td key={metric} className={tdNum}>
          {fmtNum(row[metric])}
        </td>
      ))}
      <td className={tdNum}>{fmtPct(usefulRate(row))}</td>
    </>
  );
}

const Problem = ({ error }: { error: unknown }) => (
  <p role="alert" className="py-8 text-center text-sm text-[var(--text)]">
    {errorMessage(error, 'This couldn’t be loaded. Please try again.')}
  </p>
);

/** The posts people saw on those days, by whichever count staff choose */
export function TopPosts({ period }: { period: Period }) {
  const { can } = usePermissions();
  const [sort, setSort] = useUrlParam<InsightsMetric>(
    'top',
    'views',
    METRICS.map((m) => m.value),
  );
  const [at, setAt] = useState({ for: '', page: 1 });
  // Other days or another order start from the first page
  const now = `${period.from} ${period.to} ${sort}`;
  const page = at.for === now ? at.page : 1;
  const { data, error, isPlaceholderData } = useQuery({
    queryKey: [...COMMUNITY_KEYS.insights, 'posts', period, sort, page],
    queryFn: () => communityInsights.posts(period, { sort, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const columns = columnsFor(sort);

  return (
    <Panel
      title="Top posts"
      note="What people did on these days, whenever the post was published."
      actions={
        <Select
          className="w-full sm:w-56"
          label="Most"
          clearable={false}
          options={METRICS}
          value={sort}
          onChange={(value) => setSort(value as InsightsMetric)}
        />
      }
    >
      {!data ? (
        error ? (
          <Problem error={error} />
        ) : (
          <Skeleton variant="rect" height={240} />
        )
      ) : data.rows.length === 0 ? (
        <Empty>No posts were seen on these days.</Empty>
      ) : (
        <div
          aria-busy={isPlaceholderData}
          className={cn('space-y-3', isPlaceholderData && 'opacity-60')}
        >
          <TableFrame minWidth={640}>
            <thead>
              <tr>
                <th className={th}>Post</th>
                {columns.map((metric) => (
                  <th
                    key={metric}
                    className={thNum}
                    aria-sort={metric === sort ? 'descending' : undefined}
                  >
                    {NAMES.get(metric)}
                  </th>
                ))}
                <th className={thNum}>Useful rate</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => {
                const name = `${postNumber(row.number)}: ${row.headline}`;
                return (
                  <tr key={row.id} className="border-t border-[var(--border)]">
                    <td className={cn(td, 'w-56 min-w-56 sm:w-auto sm:max-w-md')}>
                      <span dir="auto" className="line-clamp-2 [overflow-wrap:anywhere]">
                        {can(PERM.COMMUNITY_POSTS_VIEW) ? (
                          <Link
                            href={ROUTES.SUPER_ADMIN.COMMUNITY.POST(row.id)}
                            className="text-primary focus-visible:ring-primary/50 rounded-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
                          >
                            {name}
                          </Link>
                        ) : (
                          name
                        )}
                      </span>
                      <span className="text-xs text-[var(--text-secondary)]">
                        {row.type === 'REQUIREMENT' ? 'Requirement' : 'Social post'} · in{' '}
                        {LISTS[row.status].name}
                      </span>
                    </td>
                    <Cells row={row} columns={columns} />
                  </tr>
                );
              })}
            </tbody>
          </TableFrame>
          {data.total > PAGE_SIZE && (
            <Pagination
              currentPage={data.page}
              totalPages={Math.ceil(data.total / PAGE_SIZE)}
              totalItems={data.total}
              pageSize={PAGE_SIZE}
              onPageChange={(next) => setAt({ for: now, page: next })}
            />
          )}
        </div>
      )}
    </Panel>
  );
}

/** The same counts by type, place, role and so on */
export function SplitPanel({ period }: { period: Period }) {
  const [by, setBy] = useUrlParam<InsightsSplit>(
    'by',
    'type',
    SPLITS.map((s) => s.value),
  );
  const { data, error, isPlaceholderData } = useQuery({
    queryKey: [...COMMUNITY_KEYS.insights, 'split', period, by],
    queryFn: () => communityInsights.split(period, by),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const [all, setAll] = useState(false);
  const rows = data?.rows ?? [];
  const shown = all ? rows : rows.slice(0, FIRST_GROUPS);
  const most = Math.max(1, ...rows.map((row) => row.views));
  const several = by === 'place' || by === 'role' || by === 'label';

  return (
    <Panel
      title="Split into groups"
      note={
        several
          ? 'The 50 most viewed. A post with several counts in each of them.'
          : 'The 50 most viewed.'
      }
      actions={
        <Select
          className="w-full sm:w-56"
          label="By"
          clearable={false}
          options={SPLITS}
          value={by}
          onChange={(value) => setBy(value as InsightsSplit)}
        />
      }
    >
      {!data ? (
        error ? (
          <Problem error={error} />
        ) : (
          <Skeleton variant="rect" height={240} />
        )
      ) : rows.length === 0 ? (
        <Empty>Nothing to show on these days.</Empty>
      ) : (
        <div
          aria-busy={isPlaceholderData}
          className={cn('space-y-3', isPlaceholderData && 'opacity-60')}
        >
          <TableFrame minWidth={680}>
            <thead>
              <tr>
                <th className={th}>{SPLITS.find((s) => s.value === by)?.label}</th>
                <th className={thNum}>Posts seen</th>
                {COLUMNS.map((metric) => (
                  <th
                    key={metric}
                    className={thNum}
                    aria-sort={metric === 'views' ? 'descending' : undefined}
                  >
                    {NAMES.get(metric)}
                  </th>
                ))}
                <th className={thNum}>Useful rate</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.key} className="border-t border-[var(--border)]">
                  <td className={cn(td, 'w-44 min-w-44 sm:w-auto sm:max-w-sm')}>
                    <span dir="auto" className="[overflow-wrap:anywhere]">
                      {row.label}
                    </span>
                    {/* Its share of the most viewed; the number is beside it */}
                    <span
                      aria-hidden="true"
                      className="mt-1 block h-1.5 rounded-full"
                      style={{
                        width: `${Math.max(1, (row.views / most) * 100)}%`,
                        background: VIZ.series[0],
                      }}
                    />
                  </td>
                  <td className={tdNum}>{fmtNum(row.posts)}</td>
                  <Cells row={row} columns={COLUMNS} />
                </tr>
              ))}
            </tbody>
          </TableFrame>
          {rows.length > FIRST_GROUPS && (
            <Button size="sm" variant="outline" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? `Show the first ${FIRST_GROUPS}` : `Show all ${rows.length}`}
            </Button>
          )}
        </div>
      )}
    </Panel>
  );
}
