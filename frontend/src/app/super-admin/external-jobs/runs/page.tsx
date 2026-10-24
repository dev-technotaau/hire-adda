'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ROUTES } from '@/constants/routes';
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
  TableState,
  XJ,
  XjPage,
  fmtDateTime,
  fmtDuration,
  fmtNum,
  inputCls,
  useRouteOptions,
  useSourceOptions,
} from '@/components/super-admin/external-jobs/ui';
import {
  OPERATION_LABEL,
  RUN_STATUS_LABEL,
  TRIGGER_LABEL,
  optionsOf,
} from '@/components/super-admin/external-jobs/labels';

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

/** Run history, retries and suspect runs (master §9.15). */
export default function RunsPage() {
  const params = useSearchParams();
  const [status, setStatus] = useState<RunStatus | 'ALL'>('ALL');
  const [suspectOpen, setSuspectOpen] = useState(params.get('suspect') === 'open');
  const [routeId, setRouteId] = useState('');
  const [sourceId, setSourceId] = useState(params.get('sourceId') ?? '');
  const [operation, setOperation] = useState('');
  const [trigger, setTrigger] = useState('');
  const [dryRun, setDryRun] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);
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
    queryKey: [XJ, 'runs', filter, page, limit],
    queryFn: () => xjService.runs({ ...filter, page, limit }),
    refetchInterval: 20_000,
  });
  const rows = data?.items ?? [];
  const counts = data?.statusCounts ?? {};
  const reset = () => setPage(1);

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

      <div className={T.wrap}>
        <table className={`${T.table} min-w-[1200px]`}>
          <thead className={T.head}>
            <tr>
              <th className={T.th}>Started</th>
              <th className={T.th}>Source / board</th>
              <th className={T.th}>Operation</th>
              <th className={T.th}>Trigger</th>
              <th className={T.th}>Status</th>
              <th className={T.th}>Duration</th>
              <th className={T.th}>Fetched</th>
              <th className={T.th}>New</th>
              <th className={T.th}>Updated</th>
              <th className={T.th}>Published</th>
              <th className={T.th}>Closed</th>
              <th className={T.th}>Issues</th>
            </tr>
          </thead>
          <tbody>
            <TableState
              colSpan={12}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No runs match."
            />
            {rows.map((r) => (
              <tr key={r.id} className={T.row}>
                <td className={T.td}>
                  <Link href={R.XJ_RUN(r.id)} className={T.link}>
                    {fmtDateTime(r.startedAt)}
                  </Link>
                </td>
                <td className={T.td}>
                  <Link href={R.XJ_SOURCE(r.source.id)} className="hover:underline">
                    {r.source.displayName}
                  </Link>
                  {r.board && (
                    <div className="text-xs text-[var(--text-muted)]">
                      {r.board.displayName ?? r.board.boardKey}
                    </div>
                  )}
                </td>
                <td className={T.td}>
                  {OPERATION_LABEL[r.operation]}
                  {r.dryRun && <div className="text-xs text-[var(--text-muted)]">Dry run</div>}
                </td>
                <td className={T.td}>{TRIGGER_LABEL[r.trigger]}</td>
                <td className={T.td}>
                  <StatusBadge value={r.status} label={RUN_STATUS_LABEL[r.status]} />
                  {r.status === 'SUSPECT' && !r.suspectDecision && (
                    <div className="mt-0.5 text-xs text-amber-700">Needs a decision</div>
                  )}
                  {r.cancelRequested && r.status === 'RUNNING' && (
                    <div className="mt-0.5 text-xs text-[var(--text-muted)]">Cancelling…</div>
                  )}
                </td>
                <td className={T.td}>{fmtDuration(r.durationMs)}</td>
                <td className={T.td}>{fmtNum(r.fetched)}</td>
                <td className={T.td}>{fmtNum(r.created)}</td>
                <td className={T.td}>{fmtNum(r.updated)}</td>
                <td className={T.td}>{fmtNum(r.published)}</td>
                <td className={T.td}>{fmtNum(r.closed)}</td>
                <td className={`${T.td} ${r._count.issues ? 'text-amber-700' : ''}`}>
                  {fmtNum(r._count.issues)}
                </td>
              </tr>
            ))}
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
