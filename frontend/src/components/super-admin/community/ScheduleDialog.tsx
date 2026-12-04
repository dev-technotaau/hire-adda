'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import DatePicker from '@/components/ui/DatePicker';
import Modal from '@/components/ui/Modal';
import { errorMessage } from '@/lib/api';
import {
  addDays,
  dateTimeLabel,
  exactTime,
  fromPicker,
  indiaDay,
  pickerDate,
  toPicker,
} from '@/lib/community/india-time';

/** A post can go out from this soon (with a moment to press the button) to a year ahead */
const SOONEST_MS = 5 * 60_000;
const LATEST_MS = 365 * 24 * 60 * 60_000;

/** Why a time can't be used, or null when it can. */
export function timeProblem(at: string | null, now: number = Date.now()): string | null {
  if (!at) return 'Choose a date and time.';
  const wait = new Date(at).getTime() - now;
  if (wait < SOONEST_MS) return 'Choose a time at least 5 minutes from now.';
  return wait > LATEST_MS ? 'Choose a time within a year.' : null;
}

/**
 * Choose when a post goes out, or change its time (docs/community-feed/
 * PLAN.md 6.6). Every time is in India time, wherever the computer is.
 */
export default function ScheduleDialog({
  title = 'Schedule this post',
  confirmLabel = 'Schedule',
  initial = null,
  postingFrom = '09:00',
  onConfirm,
  onClose,
}: {
  title?: string;
  confirmLabel?: string;
  /** Its time now, when that's being changed */
  initial?: string | null;
  /** When posting hours start (Settings), for the quick choices */
  postingFrom?: string;
  /** The window stays open if it fails, with the reason */
  onConfirm: (at: string) => Promise<void>;
  onClose: () => void;
}) {
  const [value, setValue] = useState(() => (initial ? toPicker(initial) : ''));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openedAt] = useState(() => Date.now());

  const today = indiaDay(openedAt);
  const tomorrow = addDays(today, 1);
  const quick = [`${today}T18:00`, `${tomorrow}T${postingFrom}`, `${tomorrow}T18:00`]
    .map((picker) => ({ picker, at: fromPicker(picker) }))
    .filter(({ at }) => timeProblem(at, openedAt) === null);
  const at = fromPicker(value);

  const confirm = async () => {
    const wrong = timeProblem(at);
    setProblem(wrong);
    if (wrong || !at) return;
    setBusy(true);
    try {
      await onConfirm(at);
    } catch (err) {
      setProblem(errorMessage(err, 'It couldn’t be scheduled. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={title}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button isLoading={busy} onClick={() => void confirm()}>
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {quick.length > 0 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Quick choices">
            {quick.map(({ picker }) => (
              <Button
                key={picker}
                size="sm"
                variant="outline"
                aria-pressed={value === picker}
                className={value === picker ? 'border-primary bg-blue-50' : undefined}
                onClick={() => {
                  setValue(picker);
                  setProblem(null);
                }}
              >
                {dateTimeLabel(fromPicker(picker) as string)}
              </Button>
            ))}
          </div>
        )}
        <DatePicker
          label="Date and time (India time)"
          mode="datetime"
          value={value}
          minDate={pickerDate(today)}
          maxDate={pickerDate(addDays(today, 365))}
          error={problem ?? undefined}
          onChange={(next) => {
            setValue(next);
            setProblem(null);
          }}
        />
        {/* The picker shows 24-hour times, so this spells it out */}
        <p className="text-sm text-[var(--text-secondary)]" aria-live="polite">
          {at ? (
            <>
              It will go out on{' '}
              <span className="font-semibold text-[var(--text)]">{exactTime(at)}</span>.
            </>
          ) : (
            'Any time from 5 minutes to a year from now.'
          )}
        </p>
      </div>
    </Modal>
  );
}
