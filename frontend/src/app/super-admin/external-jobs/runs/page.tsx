'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { CheckCheck, Check as CheckIcon, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import DateRangeFilter from '@/components/ui/DateRangeFilter';
import { useBulkSelect } from '@/hooks/use-bulk-select';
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
import type { Operation, RunStatus, SuspectDecision, Trigger } from '@/types/external-jobs';
import {
  Check,
  CountTabs,
  FilterSelect,
  Pager,
  Section,
  SelectionBar,
  StatusBadge,
  T,
  T_DATA_TABLE,
  TableState,
  XJ,
  XjPage,
  fmtDateTime,
  fmtDuration,
  fmtNum,
  PAGER_SIZES,
  useAct,
  useCan,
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

/** Runs a bulk decision may leave out of its next requests at most (the API's excludeIds) */
const EXCLUDE_MAX = 1000;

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
  const sel = useBulkSelect();
  const { act, busy } = useAct();
  const { can } = useCan();
  const [progress, setProgress] = useState<string | null>(null);
  // Held runs are decided many at once from the "Suspect, undecided" list.
  const canDecide = suspectOpen && can(PERM.EXTERNAL_JOBS_RUNS_DECIDE);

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
  const reset = () => {
    setPage(1);
    sel.clear();
  };
  const undecided = (r: (typeof rows)[number]) => r.status === 'SUSPECT' && !r.suspectDecision;
  const pageIds = rows.filter(undecided).map((r) => r.id);

  /**
   * Confirm, apply the changes of, or ignore every held run picked (or every
   * one the filter matches). The API decides them a batch at a time, so this
   * asks again until none is left, leaving out any that failed, and any that
   * Confirm skipped: their board has been read since, so confirming would
   * close jobs listed since.
   */
  async function decideMany(decision: SuspectDecision) {
    const n = sel.allMatching ? (data?.total ?? 0) : sel.count;
    const selection = sel.allMatching
      ? {
          filter: {
            routeId: filter.routeId,
            sourceId: filter.sourceId,
            boardId: filter.boardId,
            from: filter.from,
            to: filter.to,
          },
        }
      : { ids: sel.ids };
    const done = await act(
      `bulk-${decision}`,
      async () => {
        const total = { succeeded: 0, applied: 0, recheck: 0, discarded: 0, closed: 0 };
        const failed: string[] = [];
        const skipped: string[] = [];
        let firstError: string | null = null;
        try {
          for (let round = 0; round < 100; round++) {
            const leftOut = [...failed, ...skipped];
            const r = await xjService.decideRuns({
              decision,
              selection,
              excludeIds: leftOut.length ? leftOut : undefined,
            });
            total.succeeded += r.succeeded;
            total.applied += r.applied;
            total.recheck += r.recheck;
            total.discarded += r.discarded;
            total.closed += r.closed ?? 0;
            failed.push(...r.failures.map((f) => f.id));
            skipped.push(...(r.skips ?? []).map((s) => s.id));
            firstError ??= r.failures[0]?.error ?? null;
            setProgress(
              `${fmtNum(total.succeeded + failed.length + skipped.length)} of ${fmtNum(n)} done…`,
            );
            if (
              r.remaining === 0 ||
              r.succeeded + r.failed + (r.skipped ?? 0) === 0 ||
              failed.length + skipped.length >= EXCLUDE_MAX
            ) {
              break;
            }
          }
        } finally {
          setProgress(null);
        }
        return { ...total, failed: failed.length, skipped: skipped.length, firstError };
      },
      {
        confirm:
          decision === 'confirm'
            ? {
                title: `Confirm ${fmtNum(n)} held run(s)`,
                message:
                  'Each run’s held changes are applied to its live jobs, and the jobs it found missing are closed. A run whose board has been read since is left undecided: confirming it would close jobs listed since by its old snapshot, so apply its changes only.',
                confirmLabel: 'Confirm and apply',
                variant: 'warning',
              }
            : decision === 'apply'
              ? {
                  title: `Apply the changes of ${fmtNum(n)} held run(s) only`,
                  message:
                    'Each run’s content updates go live. Its hides and closures are left to its board’s next run, and nothing is closed for being missing.',
                  confirmLabel: 'Apply changes only',
                }
              : {
                  title: `Ignore ${fmtNum(n)} held run(s)`,
                  message: 'Their held changes are discarded; the live jobs stay as they are.',
                  confirmLabel: 'Ignore',
                },
        success: (t) =>
          (decision === 'confirm'
            ? `${fmtNum(t.succeeded)} held run(s) confirmed: ${fmtNum(t.applied)} change(s) applied, ${fmtNum(t.closed)} job(s) closed` +
              (t.skipped
                ? `. ${fmtNum(t.skipped)} left undecided: their board has been read since, so apply their changes only`
                : '')
            : decision === 'apply'
              ? `${fmtNum(t.succeeded)} held run(s) decided: ${fmtNum(t.applied)} change(s) applied` +
                (t.recheck ? `, ${fmtNum(t.recheck)} for the next run to check again` : '')
              : `${fmtNum(t.succeeded)} held run(s) ignored: ${fmtNum(t.discarded)} change(s) discarded`) +
          (t.failed ? `. ${fmtNum(t.failed)} failed: ${t.firstError ?? 'see the run'}` : ''),
      },
    );
    if (done) sel.clear();
  }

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
  const selectColumn: DataTableColumn<(typeof rows)[number]> = {
    id: 'select',
    header: (
      <Check
        label="Select the held runs on this page"
        checked={sel.allOnPage(pageIds)}
        indeterminate={sel.someOnPage(pageIds)}
        onChange={(on) => sel.setPage(pageIds, on)}
      />
    ),
    label: 'Select',
    pin: 'start',
    headerClassName: 'w-10 px-3 py-2.5',
    cellClassName: 'px-3 py-2.5 align-top',
    cell: (r) =>
      undecided(r) ? (
        <Check
          label={`Select the run of ${fmtDateTime(r.startedAt)}`}
          checked={sel.isSelected(r.id)}
          onChange={() => sel.toggle(r.id)}
        />
      ) : null,
  };
  const columns: DataTableColumn<(typeof rows)[number]>[] = [
    ...(canDecide ? [selectColumn] : []),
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
        <DateRangeFilter
          from={from}
          to={to}
          onFromChange={(v) => {
            setFrom(v);
            reset();
          }}
          onToChange={(v) => {
            setTo(v);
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
          {canDecide && pageIds.length > 0 && !sel.active && (
            <span className="text-xs text-[var(--text-muted)]">
              (tick runs to decide them at once)
            </span>
          )}
        </label>
      </div>

      {canDecide && sel.active && (
        <SelectionBar
          count={sel.count}
          allMatching={sel.allMatching}
          total={data?.total ?? 0}
          allOnPage={sel.allOnPage(pageIds)}
          onSelectAll={sel.selectAllMatching}
          onClear={sel.clear}
        >
          {progress && <span className="text-sm text-[var(--text-secondary)]">{progress}</span>}
          <Button
            size="sm"
            leftIcon={<CheckIcon className="h-4 w-4" />}
            isLoading={busy === 'bulk-apply'}
            disabled={Boolean(busy)}
            onClick={() => decideMany('apply')}
          >
            Apply changes only
          </Button>
          <Button
            size="sm"
            variant="outline"
            leftIcon={<CheckCheck className="h-4 w-4" />}
            isLoading={busy === 'bulk-confirm'}
            disabled={Boolean(busy)}
            onClick={() => decideMany('confirm')}
          >
            Confirm and apply
          </Button>
          <Button
            size="sm"
            variant="outline"
            leftIcon={<X className="h-4 w-4" />}
            isLoading={busy === 'bulk-ignore'}
            disabled={Boolean(busy)}
            onClick={() => decideMany('ignore')}
          >
            Ignore
          </Button>
        </SelectionBar>
      )}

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
