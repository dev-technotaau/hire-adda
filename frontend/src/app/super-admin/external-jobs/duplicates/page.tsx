'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ROUTES } from '@/constants/routes';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type { ClusterStatus, MatchType } from '@/types/external-jobs';
import {
  CountTabs,
  FilterSelect,
  Pager,
  StatusBadge,
  T,
  TableState,
  XJ,
  XjPage,
  fmtAgo,
  useSourceOptions,
} from '@/components/super-admin/external-jobs/ui';
import {
  CLUSTER_STATUS_LABEL,
  MATCH_TYPE_LABEL,
  optionsOf,
} from '@/components/super-admin/external-jobs/labels';

const R = ROUTES.SUPER_ADMIN;

const TABS: Array<{ key: ClusterStatus | 'ALL'; label: string }> = [
  { key: 'NEEDS_REVIEW', label: 'Needs review' },
  { key: 'AUTO_RESOLVED', label: 'Resolved automatically' },
  { key: 'REVIEWED', label: 'Reviewed' },
  { key: 'DISSOLVED', label: 'Dissolved' },
  { key: 'ALL', label: 'All' },
];

/** Duplicate clusters: only one copy of a job is ever public (free-routes §3.16). */
export default function DuplicatesPage() {
  const [status, setStatus] = useState<ClusterStatus | 'ALL'>('NEEDS_REVIEW');
  const [matchType, setMatchType] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [native, setNative] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);
  const sourceOptions = useSourceOptions();
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'clusters', status, matchType, sourceId, native, page, limit],
    queryFn: () =>
      xjService.clusters({
        status: status === 'ALL' ? undefined : [status],
        matchType: matchType ? [matchType as MatchType] : undefined,
        sourceId: sourceId || undefined,
        native: (native || undefined) as 'yes' | 'no' | undefined,
        page,
        limit,
      }),
  });
  const rows = data?.items ?? [];
  const counts = data?.statusCounts ?? {};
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
      <div className={T.wrap}>
        <table className={`${T.table} min-w-[1000px]`}>
          <thead className={T.head}>
            <tr>
              <th className={T.th}>Cluster</th>
              <th className={T.th}>Match</th>
              <th className={T.th}>Status</th>
              <th className={T.th}>Copies</th>
              <th className={T.th}>Updated</th>
            </tr>
          </thead>
          <tbody>
            <TableState
              colSpan={5}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No clusters here."
            />
            {rows.map((c) => {
              const canonical = c.members.find((m) => m.id === c.canonicalLinkId);
              return (
                <tr key={c.id} className={T.row}>
                  <td className={`${T.td} max-w-md`}>
                    <Link href={R.XJ_DUPLICATE(c.id)} className={T.link}>
                      {c.nativeCanonical?.title ??
                        canonical?.title ??
                        c.members[0]?.title ??
                        'Cluster'}
                    </Link>
                    <div className="text-xs text-[var(--text-secondary)]">
                      {c.nativeCanonical
                        ? 'Native job wins'
                        : canonical
                          ? `${canonical.companyName} · ${canonical.source.displayName} wins`
                          : 'No canonical copy'}
                    </div>
                  </td>
                  <td className={T.td}>
                    {MATCH_TYPE_LABEL[c.matchType]}
                    <div className="text-xs text-[var(--text-muted)]">
                      {c.confidence}% confident
                    </div>
                  </td>
                  <td className={T.td}>
                    <StatusBadge value={c.status} label={CLUSTER_STATUS_LABEL[c.status]} />
                  </td>
                  <td className={`${T.td} text-xs`}>
                    {c.members.map((m) => (
                      <div key={m.id} className={m.id === c.canonicalLinkId ? 'font-semibold' : ''}>
                        {m.source.key}: {m.title}
                        {m.city ? ` (${m.city})` : ''}
                      </div>
                    ))}
                    {c.memberCount > c.members.length && (
                      <div className="text-[var(--text-muted)]">
                        +{c.memberCount - c.members.length} more
                      </div>
                    )}
                  </td>
                  <td className={T.td}>{fmtAgo(c.updatedAt)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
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
