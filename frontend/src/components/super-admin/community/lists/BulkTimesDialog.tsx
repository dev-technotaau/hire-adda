'use client';

import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Spinner from '@/components/ui/Spinner';
import { useSettled } from '@/hooks/use-settled';
import { errorMessage } from '@/lib/api';
import { postNumber } from '@/lib/community/format';
import { dateTimeLabel } from '@/lib/community/india-time';
import { cn } from '@/lib/utils';
import { communityAdmin } from '@/services/community-admin.service';
import type { EditorSetup, PlannedTime, SchedulePlan } from '@/types/community-admin';
import NumberInput from '../editor/NumberInput';
import PlanFields, { asPlan, planProblem, startTimes } from '../schedule/PlanFields';
import { timeProblem } from '../ScheduleDialog';
import { posts } from './ListDialogs';

/**
 * Times for several posts (docs/community-feed/PLAN.md 6.6): all at one
 * time, earlier or later by the same amount, or spread out through the day.
 * Staff see each post's new time before anything changes. All of them are in
 * India time.
 */

type Mode = SchedulePlan['mode'];

const MODES: Array<{ mode: Mode; label: string; about: string }> = [
  { mode: 'SPREAD', label: 'Spread out', about: 'One after another, in posting hours' },
  { mode: 'SAME', label: 'One time', about: 'All of them together' },
  { mode: 'SHIFT', label: 'Earlier or later', about: 'Each moves by the same amount' },
];

const UNITS = [
  { value: '1', label: 'minutes' },
  { value: '60', label: 'hours' },
  { value: '1440', label: 'days' },
];

/** More than this, and only the first and last times show */
const SHOWN = 100;

export default function BulkTimesDialog({
  ids,
  action,
  scheduling,
  onConfirm,
  onClose,
}: {
  ids: string[];
  action: 'schedule' | 'reschedule';
  /** Posting hours and the usual gap, from Settings */
  scheduling: EditorSetup['scheduling'] | null;
  onConfirm: (times: PlannedTime[]) => void;
  onClose: () => void;
}) {
  const id = useId();
  // Only posts that already have a time can be moved from it
  const modes = MODES.filter((m) => m.mode !== 'SHIFT' || action === 'reschedule');
  const [mode, setMode] = useState<Mode>(modes[0].mode);
  const [planned, setPlanned] = useState(() => startTimes(scheduling));
  const [amount, setAmount] = useState<number | null>(1);
  const [unit, setUnit] = useState('60');
  const [later, setLater] = useState('later');

  const minutes = (amount ?? 0) * Number(unit) * (later === 'later' ? 1 : -1);

  /** What's still needed before the times can be worked out */
  const problem =
    mode === 'SHIFT'
      ? minutes === 0
        ? 'Choose how much earlier or later.'
        : null
      : planProblem(mode, planned);

  const plan: SchedulePlan | null = problem
    ? null
    : mode === 'SHIFT'
      ? { mode, minutes }
      : asPlan(mode, planned);
  const asked = JSON.stringify(plan);
  const settled = useSettled(asked, 400);

  const times = useQuery({
    queryKey: ['super-admin', 'community', 'plan', ids, settled],
    queryFn: () => communityAdmin.plan(ids, JSON.parse(settled) as SchedulePlan),
    enabled: settled !== 'null',
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const ready = asked === settled && times.data ? times.data.times : null;
  // Moving posts earlier can put some in the past: the API would skip those
  const late = ready?.filter((t) => timeProblem(t.at) !== null) ?? [];
  const label = action === 'schedule' ? 'Schedule' : 'Change times';

  const list = ready ?? [];
  const shown = list.length <= SHOWN ? list : [...list.slice(0, SHOWN - 1), list[list.length - 1]];

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={
        action === 'schedule'
          ? `Schedule ${posts(ids.length)}`
          : `Change the times of ${posts(ids.length)}`
      }
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!ready || ready.length === 0 || late.length === ready.length}
            onClick={() => ready && onConfirm(ready.filter((t) => timeProblem(t.at) === null))}
          >
            {label}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <div
          role="group"
          aria-label="How to choose the times"
          className={cn(
            'grid grid-cols-1 gap-2',
            modes.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2',
          )}
        >
          {modes.map((m) => (
            <button
              key={m.mode}
              type="button"
              aria-pressed={mode === m.mode}
              onClick={() => setMode(m.mode)}
              className={cn(
                'focus-visible:ring-primary/50 rounded-lg border px-3 py-2 text-left focus-visible:ring-2 focus-visible:outline-none',
                mode === m.mode
                  ? 'border-primary bg-blue-50'
                  : 'border-[var(--border)] hover:bg-[var(--bg-secondary)]',
              )}
            >
              <span className="block text-sm font-semibold text-[var(--text)]">{m.label}</span>
              <span className="block text-xs text-[var(--text-secondary)]">{m.about}</span>
            </button>
          ))}
        </div>

        {mode === 'SHIFT' ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <NumberInput label="By" maxLength={4} value={amount} onValueChange={setAmount} />
            <Select
              label="Minutes, hours or days"
              clearable={false}
              options={UNITS}
              value={unit}
              onChange={setUnit}
            />
            <Select
              label="Earlier or later"
              clearable={false}
              options={[
                { value: 'later', label: 'Later' },
                { value: 'earlier', label: 'Earlier' },
              ]}
              value={later}
              onChange={setLater}
            />
          </div>
        ) : (
          <PlanFields mode={mode} times={planned} onChange={setPlanned} />
        )}

        <div className="space-y-2" aria-live="polite">
          <h3 id={id} className="text-sm font-semibold text-[var(--text)]">
            Their new times
          </h3>
          {problem ? (
            <p className="text-sm text-[var(--text-secondary)]">{problem}</p>
          ) : times.error && asked === settled ? (
            <p role="alert" className="text-error text-sm">
              {errorMessage(times.error, 'The times couldn’t be worked out. Please try again.')}
            </p>
          ) : !ready ? (
            <Spinner size="sm" />
          ) : (
            <>
              {late.length > 0 && (
                <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  {posts(late.length)} would go out less than 5 minutes from now, or in the past, so{' '}
                  {late.length === 1 ? 'its time won’t' : 'their times won’t'} change.
                </p>
              )}
              <ul
                aria-labelledby={id}
                className="max-h-64 divide-y divide-[var(--border)] overflow-y-auto overscroll-contain rounded-lg border border-[var(--border)]"
              >
                {shown.map((t, i) => (
                  <li
                    key={t.id}
                    className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-3 py-2 text-sm"
                  >
                    <span
                      dir="auto"
                      className="min-w-0 flex-1 basis-48 truncate text-[var(--text)]"
                    >
                      {postNumber(t.number)}: {t.headline}
                    </span>
                    <span
                      className={cn(
                        'shrink-0 font-medium tabular-nums',
                        timeProblem(t.at) ? 'text-amber-900 line-through' : 'text-[var(--text)]',
                      )}
                    >
                      {list.length > SHOWN && i === SHOWN - 1 ? 'Last: ' : ''}
                      {dateTimeLabel(t.at)}
                    </span>
                  </li>
                ))}
              </ul>
              {list.length > SHOWN && (
                <p className="text-xs text-[var(--text-secondary)]">
                  This shows the first {SHOWN - 1} and the last of {posts(list.length)}.
                </p>
              )}
              {list.length < ids.length && (
                <p className="text-xs text-[var(--text-secondary)]">
                  {posts(ids.length - list.length)} can’t be scheduled now, because{' '}
                  {ids.length - list.length === 1 ? 'it has' : 'they’ve'} moved since you chose{' '}
                  {ids.length - list.length === 1 ? 'it' : 'them'}.
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
