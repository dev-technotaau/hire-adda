'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, PlayCircle, Plus } from 'lucide-react';
import Button from '@/components/ui/Button';
import { ROUTES } from '@/constants/routes';
import { PERM } from '@/constants/permissions';
import { useUrlParam, useUrlSearch } from '@/hooks/use-url-state';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type {
  ActivateReadyResult,
  SourceKind,
  SourceMedium,
  SourceStatus,
} from '@/types/external-jobs';
import {
  FilterSelect,
  HealthDot,
  SearchBox,
  Section,
  StatusBadge,
  T,
  T_DATA_TABLE,
  TableState,
  XJ,
  XjPage,
  fmtAgo,
  fmtNum,
  useAct,
  useCan,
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
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import Tooltip from '@/components/ui/Tooltip';

const R = ROUTES.SUPER_ADMIN;

/** Every source under every route (free-routes §3.13). */
export default function SourcesPage() {
  // The filters and search live in the address (?routeId= and ?status= are
  // linked from routes and the overview), so a reload or coming back keeps them
  const [routeId, setRouteId] = useUrlParam('routeId', '');
  const [status, setStatus] = useUrlParam('status', '', ['', ...Object.keys(SOURCE_STATUS_LABEL)]);
  const [medium, setMedium] = useUrlParam('medium', '', ['', ...Object.keys(MEDIUM_LABEL)]);
  const [kind, setKind] = useUrlParam('kind', '');
  const [q, setQ, query] = useUrlSearch('q', { delay: 350 });
  const routeOptions = useRouteOptions();
  const { can } = useCan();
  const { act, busy } = useAct();
  const [ready, setReady] = useState<ActivateReadyResult | null>(null);

  async function activateReady() {
    const r = await act('activate-ready', () => xjService.activateReadySources(), {
      confirm: {
        title: 'Dry run & activate sources',
        message:
          "Every draft source whose dry run passed is activated now. The others that can run are dry-run, and each is activated when its dry run passes (within a day). Sources that need something first are listed with what. Nothing goes live until counsel's clearance is recorded in Settings.",
        confirmLabel: 'Dry run & activate',
        variant: 'warning',
      },
      success: (r) =>
        `${r.activated.length} activated, ${r.dryRunsStarted.length} dry runs started, ${r.skipped.length} need something first`,
    });
    if (r) setReady(r);
  }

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
  const boardsText = (s: (typeof rows)[number]) =>
    Object.entries(s.boards)
      .map(([st, n]) => `${BOARD_STATUS_LABEL[st as keyof typeof BOARD_STATUS_LABEL] ?? st} ${n}`)
      .join(' · ');
  // One light per source, as on the overview: red needs someone now; amber, soon.
  const { data: health } = useQuery({
    queryKey: [XJ, 'health'],
    queryFn: () => xjService.health(),
    staleTime: 60_000,
  });
  const healthOf = new Map(
    (health ?? []).flatMap((route) => route.sources.map((h) => [h.id, h.health] as const)),
  );

  const sourceColumns: DataTableColumn<(typeof rows)[number]>[] = [
    {
      id: 'source',
      header: 'Source',
      value: (s) => s.displayName,
      searchText: (s) => `${s.key} ${s.legalGate ?? ''}`,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (s) => (
        <>
          <div className="flex items-center gap-2">
            {healthOf.get(s.id) && (
              <HealthDot light={healthOf.get(s.id)!.light} title={healthOf.get(s.id)!.reason} />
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
        </>
      ),
    },
    {
      id: 'route',
      header: 'Route',
      type: 'enum',
      filter: true,
      value: (s) => s.route.key,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (s) => (
        <Link href={R.XJ_ROUTE(s.route.id)} className="hover:underline">
          {s.route.key}
        </Link>
      ),
    },
    {
      id: 'kind',
      header: 'Kind / medium',
      value: (s) => s.connector.label,
      searchText: (s) => `${MEDIUM_LABEL[s.medium]} ${CATEGORY_LABEL[s.category]}`,
      exportValue: (s) =>
        `${s.connector.label} (${MEDIUM_LABEL[s.medium]}, ${CATEGORY_LABEL[s.category]})`,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (s) => (
        <>
          {s.connector.label}
          <div className="text-xs text-[var(--text-muted)]">
            {MEDIUM_LABEL[s.medium]} · {CATEGORY_LABEL[s.category]}
          </div>
        </>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      filter: true,
      value: (s) => s.status,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (s) => (
        <>
          <StatusBadge value={s.status} />
          {s.consecutiveFailures > 0 && (
            <div className="mt-0.5 text-xs text-red-600">
              {s.consecutiveFailures} failed in a row
            </div>
          )}
        </>
      ),
    },
    {
      id: 'publishMode',
      header: 'Publish mode',
      type: 'enum',
      filter: true,
      value: (s) => PUBLISH_MODE_LABEL[s.effectivePublishMode],
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (s) => (
        <>
          {PUBLISH_MODE_LABEL[s.effectivePublishMode]}
          {!s.publishMode && <div className="text-xs text-[var(--text-muted)]">from the route</div>}
        </>
      ),
    },
    {
      id: 'live',
      header: 'Live',
      type: 'number',
      filter: true,
      value: (s) => s.live,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (s) => fmtNum(s.live),
    },
    {
      id: 'boards',
      header: 'Boards',
      value: (s) => (s.connector.multiBoard ? boardsText(s) || 'None yet' : null),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (s) =>
        s.connector.multiBoard ? (
          <Link href={`${R.XJ_BOARDS}?sourceId=${s.id}`} className="text-xs hover:underline">
            {boardsText(s) || 'None yet'}
          </Link>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">—</span>
        ),
    },
    {
      id: 'lastRun',
      header: 'Last run',
      type: 'date',
      filter: true,
      value: (s) => s.lastRunAt,
      exportValue: (s) => (s.lastError ? `${s.lastRunAt ?? ''} — ${s.lastError}` : s.lastRunAt),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (s) => (
        <>
          {fmtAgo(s.lastRunAt)}
          {s.lastError && (
            <Tooltip content={s.lastError}>
              <div className="mt-0.5 line-clamp-2 max-w-xs text-xs text-red-600">{s.lastError}</div>
            </Tooltip>
          )}
        </>
      ),
    },
  ];

  return (
    <XjPage
      title="Sources"
      description="Each source reads one medium under one route. Add, test, dry-run and activate them here; their policies, boards and operations are on each source's page."
      permission={PERM.EXTERNAL_JOBS_SOURCES_VIEW}
      actions={
        <>
          {can(PERM.EXTERNAL_JOBS_SOURCES_EDIT) && can(PERM.EXTERNAL_JOBS_SOURCES_RUN) && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<PlayCircle className="h-4 w-4" />}
              isLoading={busy === 'activate-ready'}
              onClick={activateReady}
            >
              Dry run & activate
            </Button>
          )}
          {can(PERM.EXTERNAL_JOBS_SOURCES_CREATE) && (
            <Link href={routeId ? `${R.XJ_SOURCE_NEW}?routeId=${routeId}` : R.XJ_SOURCE_NEW}>
              <Button size="sm" leftIcon={<Plus className="h-4 w-4" />}>
                Add source
              </Button>
            </Link>
          )}
        </>
      }
    >
      {ready && (
        <Section
          title="Dry run & activate"
          description="A dry run's result is in Runs & Logs; a source is activated when its dry run passes."
          actions={
            <Button size="sm" variant="ghost" onClick={() => setReady(null)}>
              Dismiss
            </Button>
          }
        >
          <div className="grid gap-4 text-sm md:grid-cols-3">
            {(
              [
                ['Activated', ready.activated],
                ['Dry run started', ready.dryRunsStarted],
                ['Needs something first', ready.skipped],
              ] as Array<[string, Array<{ id: string; displayName: string; reason?: string }>]>
            ).map(([label, list]) => (
              <div key={label}>
                <div className="mb-1 font-semibold text-[var(--text)]">
                  {label} ({fmtNum(list.length)})
                </div>
                {list.length === 0 && <div className="text-[var(--text-muted)]">None</div>}
                <ul className="space-y-1">
                  {list.map((s) => (
                    <li key={s.id}>
                      <Link href={R.XJ_SOURCE(s.id)} className={T.link}>
                        {s.displayName}
                      </Link>
                      {s.reason && (
                        <div className="text-xs text-[var(--text-secondary)]">{s.reason}</div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Section>
      )}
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

      <DataTable
        id="xj-sources"
        data={rows}
        columns={sourceColumns}
        rowKey={(r) => r.id}
        exportCsv="ingest-sources"
        searchPlaceholder="Search sources…"
        {...T_DATA_TABLE}
        tableClassName={`${T.table} min-w-[1000px]`}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No sources match."
            />
          )
        }
      />
    </XjPage>
  );
}
