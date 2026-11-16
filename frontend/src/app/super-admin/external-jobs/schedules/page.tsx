'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { CalendarPlus, Pencil, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { ROUTES } from '@/constants/routes';
import { useUrlParam } from '@/hooks/use-url-state';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type { Operation, ScheduleOperation } from '@/types/external-jobs';
import {
  CountTabs,
  Field,
  FilterSelect,
  Section,
  StatusBadge,
  T,
  T_DATA_TABLE,
  TableState,
  XJ,
  XjPage,
  fmtAgo,
  fmtDateTime,
  fmtNum,
  inputCls,
  useAct,
  useCan,
  useRouteOptions,
  useSourceOptions,
} from '@/components/super-admin/external-jobs/ui';
import {
  OperationEditModal,
  scheduleText,
} from '@/components/super-admin/external-jobs/OperationEditor';
import { OPERATION_LABEL, optionsOf } from '@/components/super-admin/external-jobs/labels';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import DatePicker from '@/components/ui/DatePicker';
import Tooltip from '@/components/ui/Tooltip';

const R = ROUTES.SUPER_ADMIN;

const IST = 330 * 60_000;
const istDay = (iso: string) => new Date(new Date(iso).getTime() + IST).toISOString().slice(0, 10);
const istTime = (iso: string) =>
  new Date(new Date(iso).getTime() + IST).toISOString().slice(11, 16);

/**
 * Every operation of every source on one calendar (free-routes §3.13, task
 * 1.25): recurring and one-time runs, run windows, rate and quantity limits,
 * next run, and the missed-run rule.
 */
export default function SchedulesPage() {
  const [routeId, setRouteId] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [operation, setOperation] = useState('');
  const [days, setDays] = useState(7);
  const [view, setView] = useUrlParam<'operations' | 'calendar'>('tab', 'operations', [
    'operations',
    'calendar',
  ]);
  const [editing, setEditing] = useState<ScheduleOperation | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const routeOptions = useRouteOptions();
  const sourceOptions = useSourceOptions(routeId || undefined);
  const { act, busy } = useAct();
  const { can } = useCan();
  const canEdit = can(PERM.EXTERNAL_JOBS_SCHEDULES_EDIT);

  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'schedules', routeId, sourceId, operation, days],
    queryFn: () =>
      xjService.schedules({
        routeId: routeId || undefined,
        sourceId: sourceId || undefined,
        operation: (operation || undefined) as Operation | undefined,
        days,
      }),
  });

  type OperationRow = NonNullable<typeof data>['operations'][number];
  const limitsText = (op: OperationRow) =>
    [
      op.ratePerMinute ? `${op.ratePerMinute}/min` : null,
      op.boardConcurrency ? `${op.boardConcurrency} boards` : null,
      op.maxItemsPerRun ? `${fmtNum(op.maxItemsPerRun)}/run` : null,
      op.maxItemsPerDay ? `${fmtNum(op.maxItemsPerDay)}/day` : null,
    ]
      .filter(Boolean)
      .join(' · ');
  const operationColumns: DataTableColumn<OperationRow>[] = [
    {
      id: 'source',
      header: 'Source',
      value: (op) => op.source.displayName,
      searchText: (op) => op.route.key,
      exportValue: (op) => `${op.source.displayName} (${op.route.key}, ${op.source.status})`,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (op) => (
        <>
          <Link href={R.XJ_SOURCE(op.source.id)} className={T.link}>
            {op.source.displayName}
          </Link>
          <div className="text-xs text-[var(--text-muted)]">
            {op.route.key} · <StatusBadge value={op.source.status} />
          </div>
        </>
      ),
    },
    {
      id: 'operation',
      header: 'Operation',
      type: 'enum',
      filter: true,
      value: (op) => OPERATION_LABEL[op.operation],
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (op) => OPERATION_LABEL[op.operation],
    },
    {
      id: 'schedule',
      header: 'Schedule',
      value: (op) => scheduleText(op),
      exportValue: (op) =>
        op.blockedBy ? `${scheduleText(op)} (${op.blockedBy})` : scheduleText(op),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (op) => (
        <>
          {scheduleText(op)}
          {op.blockedBy && <div className="text-xs text-amber-700">{op.blockedBy}</div>}
        </>
      ),
    },
    {
      id: 'limits',
      header: 'Limits',
      value: (op) => limitsText(op) || 'Defaults',
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs`,
      cell: (op) => limitsText(op) || <span className="text-[var(--text-muted)]">Defaults</span>,
    },
    {
      id: 'nextRun',
      header: 'Next run',
      type: 'date',
      filter: true,
      sortDescFirst: false,
      value: (op) => op.nextRunAt,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (op) => (op.nextRunAt ? fmtDateTime(op.nextRunAt) : '—'),
    },
    {
      id: 'lastRun',
      header: 'Last run',
      type: 'date',
      value: (op) => op.lastRunAt,
      exportValue: (op) =>
        op.lastStatus ? `${op.lastRunAt ?? ''} (${op.lastStatus})` : op.lastRunAt,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (op) => (
        <>
          {op.lastRunId ? (
            <Link href={R.XJ_RUN(op.lastRunId)} className="hover:underline">
              {fmtAgo(op.lastRunAt)}
            </Link>
          ) : (
            '—'
          )}
          {op.lastStatus && (
            <div className="mt-0.5">
              <StatusBadge value={op.lastStatus} />
            </div>
          )}
        </>
      ),
    },
    {
      id: 'today',
      header: 'Today',
      type: 'number',
      value: (op) => op.itemsToday,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (op) => fmtNum(op.itemsToday),
    },
    {
      id: 'edit',
      header: '',
      label: 'Edit',
      pin: 'end',
      headerClassName: T.th,
      cellClassName: `${T.td} text-right`,
      cell: (op) =>
        canEdit && (
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Pencil className="h-3.5 w-3.5" />}
            onClick={() => setEditing(op)}
          >
            Edit
          </Button>
        ),
    },
  ];

  const byDay = useMemo(() => {
    const out = new Map<string, NonNullable<typeof data>['calendar']>();
    for (const c of data?.calendar ?? []) {
      const k = istDay(c.at);
      out.set(k, [...(out.get(k) ?? []), c]);
    }
    return [...out.entries()];
  }, [data]);

  return (
    <XjPage
      title="Schedules"
      description="When each operation of each source runs. Times are IST. A paused route or source, or a Manual publish mode, keeps an operation off the calendar."
      permission={PERM.EXTERNAL_JOBS_SCHEDULES_VIEW}
      actions={
        canEdit ? (
          <Button
            size="sm"
            leftIcon={<CalendarPlus className="h-4 w-4" />}
            onClick={() => setScheduling(true)}
          >
            Schedule a run
          </Button>
        ) : null
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <CountTabs
          tabs={[
            { key: 'operations', label: 'Operations', count: data?.operations.length },
            { key: 'calendar', label: 'Calendar', count: data?.calendar.length },
          ]}
          value={view}
          onChange={setView}
        />
        <FilterSelect
          value={routeId}
          onChange={(v) => {
            setRouteId(v);
            setSourceId('');
          }}
          options={routeOptions}
          placeholder="All routes"
          className="w-56"
        />
        <FilterSelect
          value={sourceId}
          onChange={setSourceId}
          options={sourceOptions}
          placeholder="All sources"
          className="w-60"
        />
        <FilterSelect
          value={operation}
          onChange={setOperation}
          options={optionsOf(OPERATION_LABEL)}
          placeholder="All operations"
        />
        {view === 'calendar' && (
          <div className="w-36">
            <Select
              size="sm"
              value={String(days)}
              onChange={(v) => setDays(Number(v))}
              options={[1, 3, 7, 14, 31].map((n) => ({
                value: String(n),
                label: `Next ${n} day${n > 1 ? 's' : ''}`,
              }))}
            />
          </div>
        )}
      </div>

      {view === 'operations' ? (
        <DataTable
          id="xj-schedules"
          data={data?.operations ?? []}
          columns={operationColumns}
          rowKey={(op) => op.id}
          exportCsv="ingest-schedules"
          searchPlaceholder="Search operations…"
          {...T_DATA_TABLE}
          tableClassName={`${T.table} min-w-[1100px]`}
          renderBodyState={(colSpan) =>
            (isLoading || error || !data?.operations.length) && (
              <TableState
                colSpan={colSpan}
                loading={isLoading}
                error={error}
                empty={!data?.operations.length}
                emptyText="No operations."
              />
            )
          }
        />
      ) : (
        <div className="space-y-4">
          {isLoading && <TableStateBlock />}
          {!isLoading && byDay.length === 0 && (
            <p className="rounded-xl border border-[var(--border)] bg-white p-5 text-center text-sm text-[var(--text-muted)] sm:p-8">
              Nothing scheduled in this window.
            </p>
          )}
          {byDay.map(([day, items]) => (
            <Section
              key={day}
              title={new Date(`${day}T00:00:00+05:30`).toLocaleDateString('en-IN', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}
              description={`${items.length} run(s)`}
              bodyClassName="p-0"
            >
              <ul className="divide-y divide-[var(--border)] text-sm">
                {items.map((c, i) => (
                  <li
                    key={`${c.sourceId}-${c.operation}-${c.at}-${i}`}
                    className="flex items-center gap-3 px-4 py-2"
                  >
                    <span className="w-14 font-mono text-xs text-[var(--text-secondary)]">
                      {istTime(c.at)}
                    </span>
                    <Link href={R.XJ_SOURCE(c.sourceId)} className="font-medium hover:underline">
                      {c.source}
                    </Link>
                    <span className="text-[var(--text-secondary)]">
                      {OPERATION_LABEL[c.operation]}
                    </span>
                    {c.kind === 'one-time' && (
                      <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-700">
                        One-time
                      </span>
                    )}
                    {c.kind === 'one-time' && c.scheduledRunId && canEdit && (
                      <Tooltip content="Cancel this run" inline className="ml-auto">
                        <button
                          type="button"
                          className="rounded p-1 text-[var(--text-muted)] hover:text-red-600"
                          aria-label="Cancel this run"
                          disabled={busy === `cancel-${c.scheduledRunId}`}
                          onClick={() =>
                            act(
                              `cancel-${c.scheduledRunId}`,
                              () => xjService.cancelScheduledRun(c.scheduledRunId!),
                              {
                                confirm: {
                                  title: 'Cancel the scheduled run',
                                  message: 'It will not run.',
                                  confirmLabel: 'Cancel run',
                                  variant: 'warning',
                                },
                                success: 'Cancelled',
                              },
                            )
                          }
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </Tooltip>
                    )}
                  </li>
                ))}
              </ul>
            </Section>
          ))}
        </div>
      )}

      {editing && (
        <OperationEditModal
          op={editing}
          sourceName={editing.source.displayName}
          onClose={() => setEditing(null)}
        />
      )}
      {scheduling && (
        <ScheduleRunModal onClose={() => setScheduling(false)} defaultSourceId={sourceId} />
      )}
    </XjPage>
  );
}

function TableStateBlock() {
  return <p className="py-8 text-center text-sm text-[var(--text-muted)]">Loading…</p>;
}

/** A one-time run at a date and time (a JobScheduledRun). */
function ScheduleRunModal({
  onClose,
  defaultSourceId,
}: {
  onClose: () => void;
  defaultSourceId?: string;
}) {
  const { act, busy } = useAct();
  const sourceOptions = useSourceOptions();
  const [sourceId, setSourceId] = useState(defaultSourceId ?? '');
  const [operation, setOperation] = useState<Operation>('FETCH_NEW');
  const [boardId, setBoardId] = useState('');
  const [runAt, setRunAt] = useState('');
  const [note, setNote] = useState('');
  const { data: source } = useQuery({
    queryKey: [XJ, 'source', sourceId],
    queryFn: () => xjService.source(sourceId),
    enabled: Boolean(sourceId),
  });
  const multiBoard = source?.connector.multiBoard ?? false;
  const { data: boards } = useQuery({
    queryKey: [XJ, 'boards', 'schedule-picker', sourceId],
    queryFn: () =>
      xjService.boards({ sourceId, status: ['ACTIVE', 'PAUSED'], limit: 200, sort: 'name' }),
    enabled: multiBoard,
  });

  async function save() {
    const done = await act(
      'save',
      () =>
        xjService.createScheduledRun({
          sourceId,
          operation,
          boardId: boardId || null,
          runAt: new Date(`${runAt}:00+05:30`).toISOString(),
          note: note.trim() || undefined,
        }),
      { success: 'Run scheduled' },
    );
    if (done) onClose();
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Schedule a one-time run"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!sourceId || !runAt} isLoading={busy === 'save'} onClick={save}>
            Schedule
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field label="Source">
          <Select
            value={sourceId}
            onChange={(v) => {
              setSourceId(v);
              setBoardId('');
            }}
            options={sourceOptions}
            searchable
            placeholder="Choose a source"
          />
        </Field>
        <Field label="Operation">
          <Select
            value={operation}
            onChange={(v) => setOperation(v as Operation)}
            options={optionsOf(OPERATION_LABEL)}
          />
        </Field>
        {multiBoard && (
          <Field label="Board" hint="Empty: the whole source.">
            <Select
              value={boardId}
              onChange={setBoardId}
              clearable
              searchable
              placeholder="The whole source"
              options={(boards?.items ?? []).map((b) => ({
                value: b.id,
                label: b.displayName ?? b.boardKey,
              }))}
            />
          </Field>
        )}
        <Field label="When (IST)">
          <DatePicker
            mode="datetime"
            value={runAt}
            onChange={setRunAt}
            clearable
            ariaLabel="When (IST)"
            inputSize="sm"
            className="h-9"
          />
        </Field>
        <Field label="Note">
          <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
