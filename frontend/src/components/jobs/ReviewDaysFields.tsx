'use client';

import Select from '@/components/ui/Select';
import { daysLabel, deadlineDayOptions, liveDayOptions } from '@/lib/job-form';

/*
 * The day pickers a company that isn't verified uses instead of dates: its job
 * goes live when our team approves it, so how long it stays live and when
 * applications close are counted from then (backend
 * services/job-review.service.ts).
 */

/** "Keep it live for": the plan's validity at most. */
export function LiveDaysSelect({
  value,
  onChange,
  validityDays,
}: {
  value: number;
  onChange: (days: number) => void;
  /** The most the plan (or the credit already spent) allows; null: no limit */
  validityDays: number | null;
}) {
  const choices = liveDayOptions(validityDays);
  // A value saved before (another plan, or an older form) stays selectable
  if (!choices.includes(value)) choices.push(value);
  choices.sort((a, b) => a - b);
  return (
    <div>
      <Select
        label="Keep it live for"
        required
        clearable={false}
        options={choices.map((d) => ({
          value: String(d),
          label: d === validityDays ? `${daysLabel(d)} (the most your plan allows)` : daysLabel(d),
        }))}
        value={String(value)}
        onChange={(v) => onChange(Number(v))}
      />
      <p className="mt-1 text-xs text-[var(--text-muted)]">
        Counted from when our team approves it, so it loses no live time while it waits.
        {validityDays != null
          ? ` Your plan keeps a listing live for up to ${daysLabel(validityDays)}.`
          : ''}
      </p>
    </div>
  );
}

/** "Applications close": before the job expires, or when it does. */
export function DeadlineDaysSelect({
  value,
  onChange,
  liveDays,
}: {
  value: number | undefined | null;
  onChange: (days: number | undefined) => void;
  /** The days it stays live: applications close before (or when) it expires */
  liveDays: number;
}) {
  const choices = deadlineDayOptions(liveDays);
  if (value && value < liveDays && !choices.includes(value)) {
    choices.push(value);
    choices.sort((a, b) => a - b);
  }
  return (
    <div>
      <Select
        label="Applications close"
        clearable={false}
        options={[
          { value: '', label: 'When the job expires' },
          ...choices.map((d) => ({
            value: String(d),
            label: `${daysLabel(d)} after it goes live`,
          })),
        ]}
        value={value && value < liveDays ? String(value) : ''}
        onChange={(v) => onChange(v ? Number(v) : undefined)}
      />
      <p className="mt-1 text-xs text-[var(--text-muted)]">
        Counted from when our team approves the job. Your company isn&apos;t verified, so dates
        can&apos;t be picked yet.
      </p>
    </div>
  );
}
