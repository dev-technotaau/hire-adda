'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ROUTES } from '@/constants/routes';
import { useUrlNumber, useUrlPageSize, useUrlParam, useUrlServerSort } from '@/hooks/use-url-state';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type { ClusterStatus, MatchType } from '@/types/external-jobs';
import {
  CountTabs,
  FilterSelect,
  Pager,
  StatusBadge,
  T,
  T_DATA_TABLE,
  TableState,
  XJ,
  XjPage,
  fmtAgo,
  PAGER_SIZES,
  useSourceOptions,
} from '@/components/super-admin/external-jobs/ui';
import {
  CLUSTER_STATUS_LABEL,
  MATCH_TYPE_LABEL,
  optionsOf,
} from '@/components/super-admin/external-jobs/labels';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import Tooltip from '@/components/ui/Tooltip';

const R = ROUTES.SUPER_ADMIN;

const TABS: Array<{ key: ClusterStatus | 'ALL'; label: string }> = [
  { key: 'NEEDS_REVIEW', label: 'Needs review' },
  { key: 'AUTO_RESOLVED', label: 'Resolved automatically' },
  { key: 'REVIEWED', label: 'Reviewed' },
  { key: 'DISSOLVED', label: 'Dissolved' },
  { key: 'ALL', label: 'All' },
];
const TAB_KEYS = TABS.map((t) => t.key);

/** Duplicate clusters: only one copy of a job is ever public (free-routes §3.16). */
export default function DuplicatesPage() {
  const [status, setStatus] = useUrlParam<ClusterStatus | 'ALL'>('tab', 'NEEDS_REVIEW', TAB_KEYS);
  // Filters, sort and page live in the address, so a reload or coming back
  // finds the list as it was left
  const [matchType, setMatchType] = useUrlParam('match', '', [
    '',
    ...Object.keys(MATCH_TYPE_LABEL),
  ]);
  const [sourceId, setSourceId] = useUrlParam('source', '');
  const [native, setNative] = useUrlParam('native', '', ['', 'yes', 'no']);
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 50, PAGER_SIZES);
  const [sort, setSort] = useUrlServerSort();
  const sourceOptions = useSourceOptions();
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'clusters', status, matchType, sourceId, native, page, limit, sort],
    queryFn: () =>
      xjService.clusters({
        status: status === 'ALL' ? undefined : [status],
        matchType: matchType ? [matchType as MatchType] : undefined,
        sourceId: sourceId || undefined,
        native: (native || undefined) as 'yes' | 'no' | undefined,
        page,
        limit,
        ...sortParams(sort),
      }),
  });
  const rows = data?.items ?? [];
  const counts = data?.statusCounts ?? {};

  type ClusterRow = (typeof rows)[number];
  const canonicalOf = (c: ClusterRow) => c.members.find((m) => m.id === c.canonicalLinkId);
  const shown = (m?: { title: string; displayTitle?: string }) => m?.displayTitle ?? m?.title;
  const titleOf = (c: ClusterRow) =>
    c.nativeCanonical?.title ?? shown(canonicalOf(c)) ?? shown(c.members[0]) ?? 'Cluster';
  const columns: DataTableColumn<ClusterRow>[] = [
    {
      id: 'cluster',
      header: 'Cluster',
      value: (c) => titleOf(c),
      headerClassName: T.th,
      cellClassName: `${T.td} max-w-md`,
      cell: (c) => {
        const canonical = canonicalOf(c);
        return (
          <>
            <Link href={R.XJ_DUPLICATE(c.id)} className={T.link}>
              {titleOf(c)}
            </Link>
            <div className="text-xs text-[var(--text-secondary)]">
              {c.nativeCanonical
                ? 'Native job wins'
                : canonical
                  ? `${canonical.companyName} · ${canonical.source.displayName} wins`
                  : 'No canonical copy'}
            </div>
          </>
        );
      },
    },
    {
      id: 'match',
      header: 'Match',
      type: 'enum',
      sortKey: 'matchType',
      value: (c) => MATCH_TYPE_LABEL[c.matchType],
      exportValue: (c) => `${MATCH_TYPE_LABEL[c.matchType]} (${c.confidence}%)`,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (c) => (
        <>
          {MATCH_TYPE_LABEL[c.matchType]}
          <div className="text-xs text-[var(--text-muted)]">{c.confidence}% confident</div>
        </>
      ),
    },
    {
      id: 'confidence',
      header: 'Confidence',
      type: 'number',
      sortKey: 'confidence',
      defaultHidden: true,
      value: (c) => c.confidence,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (c) => `${c.confidence}%`,
    },
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      sortKey: 'status',
      value: (c) => CLUSTER_STATUS_LABEL[c.status],
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (c) => <StatusBadge value={c.status} label={CLUSTER_STATUS_LABEL[c.status]} />,
    },
    {
      id: 'copies',
      header: 'Copies',
      type: 'number',
      sortKey: 'memberCount',
      value: (c) => c.memberCount,
      exportValue: (c) => c.members.map((m) => `${m.source.key}: ${shown(m)}`).join('; '),
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs`,
      cell: (c) => (
        <>
          {c.members.map((m) => (
            <Tooltip
              key={m.id}
              content={m.displayTitle && m.displayTitle !== m.title ? m.title : undefined}
            >
              <div className={m.id === c.canonicalLinkId ? 'font-semibold' : ''}>
                {m.source.key}: {shown(m)}
                {m.city ? ` (${m.city})` : ''}
              </div>
            </Tooltip>
          ))}
          {c.memberCount > c.members.length && (
            <div className="text-[var(--text-muted)]">+{c.memberCount - c.members.length} more</div>
          )}
        </>
      ),
    },
    {
      id: 'updated',
      header: 'Updated',
      type: 'date',
      sortKey: 'updatedAt',
      value: (c) => c.updatedAt,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (c) => fmtAgo(c.updatedAt),
    },
  ];
  const reset = () => setPage(1);

  return (
    <XjPage
      title="Duplicates"
      description="Copies of the same job from different sources, grouped. The winner is the native job, then employer feeds, partner feeds, public ATS APIs, careers sites and aggregators; the rest stay hidden as duplicates."
      permission={PERM.EXTERNAL_JOBS_DUPLICATES_VIEW}
    >
      <div className="flex flex-wrap items-center gap-2">
        <CountTabs
          tabs={TABS.map((t) => ({
            key: t.key,
            label: t.label,
            count: t.key === 'ALL' ? undefined : (counts[t.key] ?? 0),
          }))}
          value={status}
          onChange={(k) => {
            setStatus(k);
            reset();
          }}
        />
        <FilterSelect
          value={matchType}
          onChange={(v) => {
            setMatchType(v);
            reset();
          }}
          options={optionsOf(MATCH_TYPE_LABEL)}
          placeholder="Any match"
        />
        <FilterSelect
          value={sourceId}
          onChange={(v) => {
            setSourceId(v);
            reset();
          }}
          options={sourceOptions}
          placeholder="All sources"
          className="w-60"
        />
        <FilterSelect
          value={native}
          onChange={(v) => {
            setNative(v);
            reset();
          }}
          options={[
            { value: 'yes', label: 'A native job wins' },
            { value: 'no', label: 'An external copy wins' },
          ]}
          placeholder="Any winner"
        />
      </div>
      <DataTable
        id="xj-duplicate-clusters"
        mode="server"
        data={rows}
        columns={columns}
        rowKey={(r) => r.id}
        serverSort={{
          value: sort,
          onChange: (next) => {
            setSort(next);
            setPage(1);
          },
        }}
        exportCsv="duplicate-clusters"
        {...T_DATA_TABLE}
        tableClassName={`${T.table} min-w-[1000px]`}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No clusters here."
            />
          )
        }
      />
      {data && (
        <Pager
          page={data.page}
          pages={data.pages}
          total={data.total}
          limit={data.limit}
          onPage={setPage}
          onLimit={(l) => {
            setLimit(l);
            setPage(1);
          }}
        />
      )}
    </XjPage>
  );
}
