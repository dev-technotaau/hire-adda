'use client';

import { endOfDay, parse, startOfDay } from 'date-fns';
import { cn } from '@/lib/utils';
import DatePicker from './DatePicker';

interface DateRangeFilterProps {
  /** 'yyyy-MM-dd' ('yyyy-MM-ddTHH:mm' in datetime mode); '' leaves that side open */
  from: string;
  to: string;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  /** A word before the fields ("Changed"); none by default */
  label?: string;
  /** What screen readers call the fields; "From" and "To" (after the label) by default */
  fromLabel?: string;
  toLabel?: string;
  mode?: 'date' | 'datetime';
  inputSize?: 'sm' | 'md' | 'lg';
  /** Classes for each field box (its height beside other controls) */
  fieldClassName?: string;
  /**
   * The two fields share the row's width at every screen size instead of
   * keeping their fixed width: for a narrow column, such as the WhatsApp
   * inbox's filter panel, where two fixed fields would not fit on one line.
   */
  fill?: boolean;
  className?: string;
}

/** A field's value as a date, for the other field's limit. */
function asDate(value: string): Date | undefined {
  if (!value) return undefined;
  const d = value.includes('T') ? new Date(value) : parse(value, 'yyyy-MM-dd', new Date());
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/**
 * A from–to date filter (13 Nov 2026): two of the site's date pickers on one
 * line, each with a clear (×), so an empty side is open-ended. The end can't
 * fall before the start. On a phone the pair takes its own line, the label
 * above it. Its values are what a native date input gave ('yyyy-MM-dd'), so it
 * takes the place of such a pair as it is.
 */
export default function DateRangeFilter({
  from,
  to,
  onFromChange,
  onToChange,
  label,
  fromLabel,
  toLabel,
  mode = 'date',
  inputSize = 'sm',
  fieldClassName,
  fill = false,
  className,
}: DateRangeFilterProps) {
  const fromDate = asDate(from);
  const toDate = asDate(to);
  // Wide enough for "13 Nov 2026" (or its time) beside the clear and calendar icons
  const fieldWidth = mode === 'datetime' ? 'w-52' : 'w-40';
  const field = fill ? 'min-w-0 flex-1' : cn(fieldWidth, 'max-w-full max-sm:min-w-0 max-sm:flex-1');
  return (
    <div
      role="group"
      aria-label={label ?? 'Date range'}
      className={cn(
        'flex max-w-full items-center gap-x-2 gap-y-1 max-sm:w-full',
        fill ? 'w-full flex-nowrap' : 'flex-wrap',
        className,
      )}
    >
      {label && (
        <span className="text-sm text-[var(--text-secondary)] max-sm:basis-full">{label}</span>
      )}
      <DatePicker
        mode={mode}
        value={from}
        onChange={onFromChange}
        clearable
        placeholder="From"
        ariaLabel={fromLabel ?? (label ? `${label} from` : 'From')}
        maxDate={toDate ? endOfDay(toDate) : undefined}
        inputSize={inputSize}
        className={fieldClassName}
        containerClassName={field}
      />
      <span className="text-sm text-[var(--text-muted)]">to</span>
      <DatePicker
        mode={mode}
        value={to}
        onChange={onToChange}
        clearable
        placeholder="To"
        ariaLabel={toLabel ?? (label ? `${label} to` : 'To')}
        minDate={fromDate ? startOfDay(fromDate) : undefined}
        inputSize={inputSize}
        className={fieldClassName}
        containerClassName={field}
      />
    </div>
  );
}
