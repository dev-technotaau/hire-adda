'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type {
  MissedRunPolicy,
  Operation,
  OperationMode,
  OperationPatch,
  OperationRow,
  ScheduleType,
} from '@/types/external-jobs';
import { Field, inputCls, useAct } from './ui';
import { OPERATION_HINT, OPERATION_LABEL } from './labels';
import TimePicker from '@/components/ui/TimePicker';
import DatePicker from '@/components/ui/DatePicker';

/** How an operation runs, in words: "Every 60 min, 09:00–21:00 IST". */
export function scheduleText(
  op: Pick<
    OperationRow,
    | 'enabled'
    | 'mode'
    | 'scheduleType'
    | 'intervalMinutes'
    | 'cronExpression'
    | 'windowStart'
    | 'windowEnd'
    | 'pausedUntil'
  >,
): string {
  if (!op.enabled) return 'Off';
  if (op.mode === 'MANUAL') return 'Manual only';
  const every =
    op.scheduleType === 'CRON'
      ? `Cron ${op.cronExpression ?? '—'} (IST)`
      : op.intervalMinutes
        ? op.intervalMinutes % 1440 === 0
          ? `Every ${op.intervalMinutes / 1440} d`
          : op.intervalMinutes % 60 === 0
            ? `Every ${op.intervalMinutes / 60} h`
            : `Every ${op.intervalMinutes} min`
        : 'No interval';
  const window = op.windowStart && op.windowEnd ? `, ${op.windowStart}–${op.windowEnd} IST` : '';
  const paused = op.pausedUntil && new Date(op.pausedUntil) > new Date() ? ' (paused)' : '';
  return `${every}${window}${paused}`;
}

function num(v: string): number | null {
  if (v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/** The IST datetime-local value of an instant, and back. */
function toLocal(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() + 330 * 60_000);
  return d.toISOString().slice(0, 16);
}
function fromLocal(v: string): string | null {
  return v ? new Date(`${v}:00+05:30`).toISOString() : null;
}

/**
 * Edit one operation of a source (free-routes §3.13 "Operations"): on or off,
 * auto or manual, the schedule (interval or cron in IST), a run window, a
 * "pause until", rate and quantity limits, and the missed-run rule.
 */
export function OperationEditModal({
  op,
  sourceName,
  onClose,
}: {
  op: Omit<OperationRow, 'sourceId'>;
  sourceName: string;
  onClose: () => void;
}) {
  const { act, busy } = useAct();
  const [enabled, setEnabled] = useState(op.enabled);
  const [mode, setMode] = useState<OperationMode>(op.mode);
  const [scheduleType, setScheduleType] = useState<ScheduleType>(op.scheduleType);
  const [intervalText, setIntervalText] = useState(op.intervalMinutes?.toString() ?? '');
  const [cron, setCron] = useState(op.cronExpression ?? '');
  const [windowStart, setWindowStart] = useState(op.windowStart ?? '');
  const [windowEnd, setWindowEnd] = useState(op.windowEnd ?? '');
  const [pausedUntil, setPausedUntil] = useState(toLocal(op.pausedUntil));
  const [rate, setRate] = useState(op.ratePerMinute?.toString() ?? '');
  const [concurrency, setConcurrency] = useState(op.boardConcurrency?.toString() ?? '');
  const [perRun, setPerRun] = useState(op.maxItemsPerRun?.toString() ?? '');
  const [perDay, setPerDay] = useState(op.maxItemsPerDay?.toString() ?? '');
  const [missed, setMissed] = useState<MissedRunPolicy>(op.missedRunPolicy);

  async function save() {
    const body: OperationPatch = {
      enabled,
      mode,
      scheduleType,
      intervalMinutes: scheduleType === 'INTERVAL' ? num(intervalText) : op.intervalMinutes,
      cronExpression: scheduleType === 'CRON' ? cron.trim() || null : op.cronExpression,
      windowStart: windowStart || null,
      windowEnd: windowEnd || null,
      pausedUntil: fromLocal(pausedUntil),
      ratePerMinute: num(rate),
      boardConcurrency: num(concurrency),
      maxItemsPerRun: num(perRun),
      maxItemsPerDay: num(perDay),
      missedRunPolicy: missed,
    };
    const done = await act('save', () => xjService.updateOperation(op.id, body), {
      success: 'Schedule saved',
    });
    if (done) onClose();
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={`${OPERATION_LABEL[op.operation as Operation]} — ${sourceName}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button isLoading={busy === 'save'} onClick={save}>
            Save
          </Button>
        </div>
      }
    >
      <p className="mb-4 text-sm text-[var(--text-secondary)]">
        {OPERATION_HINT[op.operation as Operation]}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="On or off">
          <Select
            value={enabled ? 'on' : 'off'}
            onChange={(v) => setEnabled(v === 'on')}
            options={[
              { value: 'on', label: 'On' },
              { value: 'off', label: 'Off' },
            ]}
          />
        </Field>
        <Field label="Mode" hint="Manual runs only when someone presses Run.">
          <Select
            value={mode}
            onChange={(v) => setMode(v as OperationMode)}
            options={[
              { value: 'AUTO', label: 'Automatic (on its schedule)' },
              { value: 'MANUAL', label: 'Manual' },
            ]}
          />
        </Field>
        <Field label="Schedule">
          <Select
            value={scheduleType}
            onChange={(v) => setScheduleType(v as ScheduleType)}
            options={[
              { value: 'INTERVAL', label: 'Every so many minutes' },
              { value: 'CRON', label: 'Cron expression (IST)' },
            ]}
          />
        </Field>
        {scheduleType === 'INTERVAL' ? (
          <Field
            label="Interval (minutes)"
            hint="Boards run at most every 30 minutes; other operations every 60."
          >
            <input
              type="number"
              min={5}
              className={inputCls}
              value={intervalText}
              onChange={(e) => setIntervalText(e.target.value)}
            />
          </Field>
        ) : (
          <Field
            label="Cron expression"
            hint="Five fields in IST, e.g. 0 */2 * * * for every two hours."
          >
            <input
              className={`${inputCls} font-mono`}
              value={cron}
              onChange={(e) => setCron(e.target.value)}
            />
          </Field>
        )}
        <Field label="Run window starts (IST)" hint="Leave both empty for any time.">
          <TimePicker
            value={windowStart}
            onChange={setWindowStart}
            clearable
            ariaLabel="Run window starts (IST)"
            placeholder="Any time"
            minuteStep={1}
            inputSize="sm"
            className="h-9"
          />
        </Field>
        <Field label="Run window ends (IST)">
          <TimePicker
            value={windowEnd}
            onChange={setWindowEnd}
            clearable
            ariaLabel="Run window ends (IST)"
            placeholder="Any time"
            minuteStep={1}
            inputSize="sm"
            className="h-9"
          />
        </Field>
        <Field label="Paused until (IST)" hint="Empty: not paused.">
          <DatePicker
            mode="datetime"
            value={pausedUntil}
            onChange={setPausedUntil}
            clearable
            ariaLabel="Paused until (IST)"
            placeholder="Not paused"
            inputSize="sm"
            className="h-9"
          />
        </Field>
        <Field label="On resume" hint="What happens to runs missed while paused.">
          <Select
            value={missed}
            onChange={(v) => setMissed(v as MissedRunPolicy)}
            options={[
              { value: 'COLLAPSE', label: 'Collapse into one run now' },
              { value: 'SKIP', label: 'Skip them' },
            ]}
          />
        </Field>
        <Field
          label="Requests per minute per host"
          hint="The HTTP client's limits and robots rules still cap it."
        >
          <input
            type="number"
            min={1}
            max={600}
            className={inputCls}
            value={rate}
            placeholder="Default"
            onChange={(e) => setRate(e.target.value)}
          />
        </Field>
        <Field label="Boards in parallel">
          <input
            type="number"
            min={1}
            max={32}
            className={inputCls}
            value={concurrency}
            placeholder="Default"
            onChange={(e) => setConcurrency(e.target.value)}
          />
        </Field>
        <Field label="Items per run, at most">
          <input
            type="number"
            min={1}
            className={inputCls}
            value={perRun}
            placeholder="No limit"
            onChange={(e) => setPerRun(e.target.value)}
          />
        </Field>
        <Field label="Items per day, at most">
          <input
            type="number"
            min={1}
            className={inputCls}
            value={perDay}
            placeholder="No limit"
            onChange={(e) => setPerDay(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}
