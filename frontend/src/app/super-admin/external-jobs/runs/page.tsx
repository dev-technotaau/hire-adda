'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ROUTES } from '@/constants/routes';
import {
  useUrlDate,
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type { Operation, RunStatus, Trigger } from '@/types/external-jobs';
import {
  CountTabs,
  FilterSelect,
  Pager,
  Section,
  StatusBadge,
  T,
  T_DATA_TABLE,
  TableState,
  XJ,
  XjPage,
  fmtDateTime,
  fmtDuration,
  fmtNum,
  inputCls,
  PAGER_SIZES,
  useRouteOptions,
  useSourceOptions,
} from '@/components/super-admin/external-jobs/ui';
import {
  OPERATION_LABEL,
  RUN_STATUS_LABEL,
  TRIGGER_LABEL,
  optionsOf,
} from '@/components/super-admin/external-jobs/labels';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';

const R = ROUTES.SUPER_ADMIN;

const STATUS_TABS: Array<{ key: RunStatus | 'ALL'; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'RUNNING', label: 'Running' },
  { key: 'QUEUED', label: 'Queued' },
  { key: 'SUSPECT', label: 'Suspect' },
  { key: 'FAILED', label: 'Failed' },
  { key: 'PARTIAL', label: 'Partial' },
  { key: 'SUCCEEDED', label: 'Succeeded' },
  { key: 'CANCELLED', label: 'Cancelled' },
  { key: 'ABORTED', label: 'Aborted' },
];

const STATUS_KEYS = STATUS_TABS.map((t) => t.key);

/** Run history, retries and suspect runs (master §9.15). */
export default function RunsPage() {
  const params = useSearchParams();
  const [status, setStatus] = useUrlParam<RunStatus | 'ALL'>('tab', 'ALL', STATUS_KEYS);
  // Every filter, the sort and the page live in the address (?suspect=open and
  // ?sourceId= are linked from the overview and a source), so a reload or
  // coming back from a run finds the list as it was left
  const [suspect, setSuspect] = useUrlParam('suspect', '', ['', 'open']);
  const suspectOpen = suspect === 'open';
  const setSuspectOpen = (open: boolean) => setSuspect(open ? 'open' : '');
  const [routeId, setRouteId] = useUrlParam('routeId', '');
  const [sourceId, setSourceId] = useUrlParam('sourceId', '');
  const [operation, setOperation] = useUrlParam('operation', '', [
    '',
    ...Object.keys(OPERATION_LABEL),
  ]);
  const [trigger, setTrigger] = useUrlParam('trigger', '', ['', ...Object.keys(TRIGGER_LABEL)]);
  const [dryRun, setDryRun] = useUrlParam('dryRun', '', ['', 'no', 'yes']);
  const [from, setFrom] = useUrlDate('from');
  const [to, setTo] = useUrlDate('to');
  const [sort, setSort] = useUrlServerSort();
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 50, PAGER_SIZES);
  const routeOptions = useRouteOptions();
  const sourceOptions = useSourceOptions(routeId || undefined);

  const filter = {
    routeId: routeId || undefined,
    sourceId: sourceId || undefined,
    boardId: params.get('boardId') ?? undefined,
    status: status === 'ALL' ? undefined : [status],
    operation: operation ? [operation as Operation] : undefined,
    trigger: trigger ? [trigger as Trigger] : undefined,
    dryRun: (dryRun || undefined) as 'yes' | 'no' | undefined,
    suspect: suspectOpen ? ('open' as const) : undefined,
    from: from ? new Date(`${from}T00:00:00+05:30`).toISOString() : undefined,
    to: to ? new Date(`${to}T23:59:59+05:30`).toISOString() : undefined,
  };
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'runs', filter, page, limit, sort],
    queryFn: () => xjService.runs({ ...filter, page, limit, ...sortParams(sort) }),
    refetchInterval: 20_000,
  });
  const rows = data?.items ?? [];
  const counts = data?.statusCounts ?? {};
  const reset = () => setPage(1);

  const count = (
    id: string,
    header: string,
    pick: (r: (typeof rows)[number]) => number,
    sortKey = id,
  ): DataTableColumn<(typeof rows)[number]> => ({
    id,
    header,
    type: 'number',
    sortKey,
    value: pick,
    headerClassName: T.th,
    cellClassName: T.td,
    cell: (r) => fmtNum(pick(r)),
  });
  const columns: DataTableColumn<(typeof rows)[number]>[] = [
    {
      id: 'started',
      header: 'Started',
      type: 'date',
      sortKey: 'startedAt',
      value: (r) => r.startedAt,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <Link href={R.XJ_RUN(r.id)} className={T.link}>
          {fmtDateTime(r.startedAt)}
        </Link>
      ),
    },
    {
      id: 'source',
      header: 'Source / board',
      sortKey: 'source',
      value: (r) => r.source.displayName,
      searchText: (r) => r.board?.displayName ?? r.board?.boardKey,
      exportValue: (r) =>
        r.board
          ? `${r.source.displayName} / ${r.board.displayName ?? r.board.boardKey}`
          : r.source.displayName,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          <Link href={R.XJ_SOURCE(r.source.id)} className="hover:underline">
            {r.source.displayName}
          </Link>
          {r.board && (
            <div className="text-xs text-[var(--text-muted)]">
              {r.board.displayName ?? r.board.boardKey}
            </div>
          )}
        </>
      ),
    },
    {
      id: 'operation',
      header: 'Operation',
      type: 'enum',
      sortKey: 'operation',
      value: (r) => OPERATION_LABEL[r.operation],
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          {OPERATION_LABEL[r.operation]}
          {r.dryRun && <div className="text-xs text-[var(--text-muted)]">Dry run</div>}
        </>
      ),
    },
    {
      id: 'trigger',
      header: 'Trigger',
      type: 'enum',
      sortKey: 'trigger',
      value: (r) => TRIGGER_LABEL[r.trigger],
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => TRIGGER_LABEL[r.trigger],
    },
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      sortKey: 'status',
      value: (r) => RUN_STATUS_LABEL[r.status],
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          <StatusBadge value={r.status} label={RUN_STATUS_LABEL[r.status]} />
          {r.status === 'SUSPECT' && !r.suspectDecision && (
            <div className="mt-0.5 text-xs text-amber-700">Needs a decision</div>
          )}
          {r.cancelRequested && r.status === 'RUNNING' && (
            <div className="mt-0.5 text-xs text-[var(--text-muted)]">Cancelling…</div>
          )}
        </>
      ),
    },
    {
      id: 'duration',
      header: 'Duration',
      type: 'number',
      sortKey: 'durationMs',
      value: (r) => r.durationMs,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => fmtDuration(r.durationMs),
    },
    count('fetched', 'Fetched', (r) => r.fetched),
    count('created', 'New', (r) => r.created),
    count('updated', 'Updated', (r) => r.updated),
    count('published', 'Published', (r) => r.published),
    count('closed', 'Closed', (r) => r.closed),
    {
      ...count('issues', 'Issues', (r) => r._count.issues),
      cellClassName: (r) => `${T.td} ${r._count.issues ? 'text-amber-700' : ''}`,
    },
  ];

  return (
    <XjPage
      title="Runs and logs"
      description="Every run of every operation. Open a run for its issues by code, its dry-run preview, re-runs, and the suspect-run decision."
      permission={PERM.EXTERNAL_JOBS_RUNS_VIEW}
    >
      <CountTabs
        tabs={STATUS_TABS.map((t) => ({
          key: t.key,
          label: t.label,
          count:
            t.key === 'ALL'
              ? Object.values(counts).reduce((n, v) => n + v, 0)
              : (counts[t.key] ?? 0),
        }))}
        value={status}
        onChange={(k) => {
          setStatus(k);
          setSuspectOpen(false);
          reset();
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <FilterSelect
          value={routeId}
          onChange={(v) => {
            setRouteId(v);
            setSourceId('');
            reset();
          }}
          options={routeOptions}
          placeholder="All routes"
          className="w-52"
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
          value={operation}
          onChange={(v) => {
            setOperation(v);
            reset();
          }}
          options={optionsOf(OPERATION_LABEL)}
          placeholder="All operations"
          className="w-44"
        />
        <FilterSelect
          value={trigger}
          onChange={(v) => {
            setTrigger(v);
            reset();
          }}
          options={optionsOf(TRIGGER_LABEL)}
          placeholder="All triggers"
          className="w-40"
        />
        <FilterSelect
          value={dryRun}
          onChange={(v) => {
            setDryRun(v);
            reset();
          }}
          options={[
            { value: 'no', label: 'Real runs' },
            { value: 'yes', label: 'Dry runs' },
          ]}
          placeholder="Real and dry"
          className="w-40"
        />
        <input
          type="date"
          aria-label="From"
          className={`${inputCls} w-40`}
          value={from}
          onChange={(e) => {
            setFrom(e.target.value);
            reset();
          }}
        />
        <input
          type="date"
          aria-label="To"
          className={`${inputCls} w-40`}
          value={to}
          onChange={(e) => {
            setTo(e.target.value);
            reset();
          }}
        />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={suspectOpen}
            onChange={(e) => {
              setSuspectOpen(e.target.checked);
              reset();
            }}
            className="accent-primary h-4 w-4"
          />
          Suspect, undecided
        </label>
      </div>

      <DataTable
        id="xj-runs"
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
        exportCsv="ingest-runs"
        {...T_DATA_TABLE}
        tableClassName={`${T.table} min-w-[1200px]`}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No runs match."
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
      <IssueCodesPanel sourceId={sourceId || undefined} />
    </XjPage>
  );
}

/** What went wrong across runs, by code: the source's (or every source's) recent issues. */
function IssueCodesPanel({ sourceId }: { sourceId?: string }) {
  // Empty: the last 7 days.
  const [days, setDays] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: [XJ, 'issue-codes', sourceId, days],
    queryFn: () => xjService.issueCodes({ sourceId, days: Number(days || 7) }),
  });
  const rows = data ?? [];
  return (
    <Section
      title="Issues by code"
      description={
        sourceId
          ? 'This source’s issues across its runs. Open a run to see each one.'
          : 'Every source’s issues across their runs. Pick a source above to narrow it.'
      }
      actions={
        <FilterSelect
          value={days}
          onChange={setDays}
          options={[
            { value: '1', label: 'Last day' },
            { value: '30', label: 'Last 30 days' },
          ]}
          placeholder="Last 7 days"
          className="w-36"
        />
      }
    >
      {isLoading ? (
        <p className="text-sm text-[var(--text-muted)]">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)]">No issues in this period.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {rows.map((g) => (
            <span
              key={`${g.code}-${g.stage}-${g.severity}`}
              className={`rounded-full border border-[var(--border)] px-3 py-1 text-xs ${
                g.severity === 'ERROR'
                  ? 'text-red-700'
                  : g.severity === 'WARN'
                    ? 'text-amber-800'
                    : 'text-[var(--text-secondary)]'
              }`}
            >
              {g.code} · {g.stage} · {fmtNum(g.count)}
            </span>
          ))}
        </div>
      )}
    </Section>
  );
}
