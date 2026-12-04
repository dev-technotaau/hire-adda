'use client';

import DatePicker from '@/components/ui/DatePicker';
import TimePicker from '@/components/ui/TimePicker';
import { addDays, fromPicker, indiaDay, pickerDate, toPicker } from '@/lib/community/india-time';
import type { EditorSetup } from '@/types/community-admin';
import NumberInput from '../editor/NumberInput';
import { timeProblem } from '../ScheduleDialog';

/**
 * When several posts go out (docs/community-feed/PLAN.md 6.6, 6.7): all at
 * one time, or one after another in posting hours. All in India time.
 * Scheduled's bulk actions and Bulk Post both use these.
 */

export interface PlanTimes {
  /** As the date and time picker has it */
  start: string;
  gap: number | null;
  from: string;
  to: string;
}

/** The next quarter of an hour, at least 10 minutes away */
function soon(): string {
  const quarter = 15 * 60_000;
  return toPicker(Math.ceil((Date.now() + 10 * 60_000) / quarter) * quarter);
}

/** To start with: soon, with Settings' posting hours and gap */
export const startTimes = (scheduling: EditorSetup['scheduling'] | null): PlanTimes => ({
  start: soon(),
  gap: scheduling?.gapMinutes ?? 20,
  from: scheduling?.from ?? '09:00',
  to: scheduling?.to ?? '20:00',
});

/** What's still needed before the times can be worked out */
export function planProblem(mode: 'SAME' | 'SPREAD', times: PlanTimes): string | null {
  const problem = timeProblem(fromPicker(times.start));
  if (problem || mode === 'SAME') return problem;
  if (!times.gap || times.gap > 720) return 'Choose a gap from 1 to 720 minutes.';
  if (!times.from || !times.to || times.from >= times.to) {
    return 'Posting hours must end after they start.';
  }
  return null;
}

/** As the API takes it, once there's no problem */
export const asPlan = (mode: 'SAME' | 'SPREAD', { start, gap, from, to }: PlanTimes) =>
  mode === 'SAME'
    ? { mode, at: fromPicker(start) as string }
    : { mode, start: fromPicker(start) as string, gapMinutes: gap as number, from, to };

export default function PlanFields({
  mode,
  times,
  onChange,
}: {
  mode: 'SAME' | 'SPREAD';
  times: PlanTimes;
  onChange: (times: PlanTimes) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <DatePicker
        label={mode === 'SAME' ? 'Date and time (India time)' : 'First post from (India time)'}
        mode="datetime"
        value={times.start}
        minDate={pickerDate(indiaDay())}
        maxDate={pickerDate(addDays(indiaDay(), 365))}
        onChange={(start) => onChange({ ...times, start })}
      />
      {mode === 'SPREAD' && (
        <>
          <NumberInput
            label="Minutes between posts"
            maxLength={3}
            value={times.gap}
            onValueChange={(gap) => onChange({ ...times, gap })}
          />
          <TimePicker
            label="Posting hours from"
            value={times.from}
            onChange={(from) => onChange({ ...times, from })}
          />
          <TimePicker
            label="Posting hours to"
            value={times.to}
            onChange={(to) => onChange({ ...times, to })}
          />
        </>
      )}
    </div>
  );
}
