'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Plus } from 'lucide-react';
import Button from '@/components/ui/Button';
import { ROUTES } from '@/constants/routes';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type { SourceKind, SourceMedium, SourceStatus } from '@/types/external-jobs';
import {
  FilterSelect,
  HealthDot,
  SearchBox,
  StatusBadge,
  T,
  TableState,
  XJ,
  XjPage,
  fmtAgo,
  fmtNum,
  useCan,
  useDebounced,
  useRouteOptions,
} from '@/components/super-admin/external-jobs/ui';
import {
  BOARD_STATUS_LABEL,
  CATEGORY_LABEL,
  MEDIUM_LABEL,
  PUBLISH_MODE_LABEL,
  SOURCE_STATUS_LABEL,
  optionsOf,
} from '@/components/super-admin/external-jobs/labels';

const R = ROUTES.SUPER_ADMIN;

/** Every source under every route (free-routes §3.13). */
export default function SourcesPage() {
  const params = useSearchParams();
  const [routeId, setRouteId] = useState(params.get('routeId') ?? '');
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [medium, setMedium] = useState('');
  const [kind, setKind] = useState('');
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const routeOptions = useRouteOptions();
  const { can } = useCan();

  const { data: kinds } = useQuery({
    queryKey: [XJ, 'source-kinds'],
    queryFn: () => xjService.sourceKinds(),
    staleTime: 5 * 60_000,
  });
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'sources', routeId, status, medium, kind, query],
    queryFn: () =>
      xjService.sources({
        routeId: routeId || undefined,
        status: (status || undefined) as SourceStatus | undefined,
        medium: (medium || undefined) as SourceMedium | undefined,
        kind: (kind || undefined) as SourceKind | undefined,
        q: query || undefined,
      }),
  });
  const rows = data ?? [];
  // One light per source, as on the overview: red needs someone now; amber, soon.
  const { data: health } = useQuery({
    queryKey: [XJ, 'health'],
    queryFn: () => xjService.health(),
    staleTime: 60_000,
  });
  const healthOf = new Map(
    (health ?? []).flatMap((route) => route.sources.map((h) => [h.id, h.health] as const)),
  );

  return (
    <XjPage
      title="Sources"
      description="Each source reads one medium under one route. Add, test, dry-run and activate them here; their policies, boards and operations are on each source's page."
      permission={PERM.EXTERNAL_JOBS_SOURCES_VIEW}
      actions={
        can(PERM.EXTERNAL_JOBS_SOURCES_CREATE) ? (
          <Link href={routeId ? `${R.XJ_SOURCE_NEW}?routeId=${routeId}` : R.XJ_SOURCE_NEW}>
            <Button size="sm" leftIcon={<Plus className="h-4 w-4" />}>
              Add source
            </Button>
          </Link>
        ) : null
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Search name or key…" className="w-60" />
        <FilterSelect
          value={routeId}
          onChange={setRouteId}
          options={routeOptions}
          placeholder="All routes"
          className="w-56"
        />
        <FilterSelect
          value={status}
          onChange={setStatus}
          options={optionsOf(SOURCE_STATUS_LABEL)}
          placeholder="Not removed"
        />
        <FilterSelect
          value={medium}
          onChange={setMedium}
          options={optionsOf(MEDIUM_LABEL)}
          placeholder="All mediums"
        />
        <FilterSelect
          value={kind}
          onChange={setKind}
          options={(kinds ?? []).map((k) => ({ value: k.kind, label: k.label }))}
          placeholder="All kinds"
          className="w-56"
        />
      </div>

      <div className={T.wrap}>
        <table className={`${T.table} min-w-[1000px]`}>
          <thead className={T.head}>
            <tr>
              <th className={T.th}>Source</th>
              <th className={T.th}>Route</th>
              <th className={T.th}>Kind / medium</th>
              <th className={T.th}>Status</th>
              <th className={T.th}>Publish mode</th>
              <th className={T.th}>Live</th>
              <th className={T.th}>Boards</th>
              <th className={T.th}>Last run</th>
            </tr>
          </thead>
          <tbody>
            <TableState
              colSpan={8}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No sources match."
            />
            {rows.map((s) => (
              <tr key={s.id} className={T.row}>
                <td className={T.td}>
                  <div className="flex items-center gap-2">
                    {healthOf.get(s.id) && (
                      <HealthDot
                        light={healthOf.get(s.id)!.light}
                        title={healthOf.get(s.id)!.reason}
                      />
                    )}
                    <Link href={R.XJ_SOURCE(s.id)} className={T.link}>
                      {s.displayName}
                    </Link>
                  </div>
                  <div className="font-mono text-xs text-[var(--text-muted)]">{s.key}</div>
                  {s.legalGate && (
                    <div className="mt-1 flex max-w-xs items-start gap-1 text-xs text-amber-700">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {s.legalGate}
                    </div>
                  )}
                </td>
                <td className={T.td}>
                  <Link href={R.XJ_ROUTE(s.route.id)} className="hover:underline">
                    {s.route.key}
                  </Link>
                </td>
                <td className={T.td}>
                  {s.connector.label}
                  <div className="text-xs text-[var(--text-muted)]">
                    {MEDIUM_LABEL[s.medium]} · {CATEGORY_LABEL[s.category]}
                  </div>
                </td>
                <td className={T.td}>
                  <StatusBadge value={s.status} />
                  {s.consecutiveFailures > 0 && (
                    <div className="mt-0.5 text-xs text-red-600">
                      {s.consecutiveFailures} failed in a row
                    </div>
                  )}
                </td>
                <td className={T.td}>
                  {PUBLISH_MODE_LABEL[s.effectivePublishMode]}
                  {!s.publishMode && (
                    <div className="text-xs text-[var(--text-muted)]">from the route</div>
                  )}
                </td>
                <td className={T.td}>{fmtNum(s.live)}</td>
                <td className={T.td}>
                  {s.connector.multiBoard ? (
                    <Link
                      href={`${R.XJ_BOARDS}?sourceId=${s.id}`}
                      className="text-xs hover:underline"
                    >
                      {Object.entries(s.boards)
                        .map(
                          ([st, n]) =>
                            `${BOARD_STATUS_LABEL[st as keyof typeof BOARD_STATUS_LABEL] ?? st} ${n}`,
                        )
                        .join(' · ') || 'None yet'}
                    </Link>
                  ) : (
                    <span className="text-xs text-[var(--text-muted)]">—</span>
                  )}
                </td>
                <td className={T.td}>
                  {fmtAgo(s.lastRunAt)}
                  {s.lastError && (
                    <div
                      className="mt-0.5 line-clamp-2 max-w-xs text-xs text-red-600"
                      title={s.lastError}
                    >
                      {s.lastError}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </XjPage>
  );
}
