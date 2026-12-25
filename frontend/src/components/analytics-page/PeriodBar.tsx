'use client';

import DatePicker from '@/components/ui/DatePicker';
import Select from '@/components/ui/Select';
import Tabs from '@/components/ui/Tabs';
import type {
  AnalyticsCompare,
  AnalyticsGroup,
  AnalyticsPeriod,
  AnalyticsRange,
} from '@/types/analytics-page';
import { COMPARES, GROUPS, periodSaid, RANGES } from './words';

/** Today by India's calendar: the server counts India's days */
export const indiaToday = (now = new Date()) =>
  now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** A day as the calendar wants it: the person's own midnight */
const dayAsDate = (day: string) => new Date(`${day}T00:00:00`);

export interface PeriodAsked {
  range: AnalyticsRange;
  from: string;
  to: string;
  compare: AnalyticsCompare;
  by: '' | AnalyticsGroup;
}

/** Which days the page is about, what they are compared with, and how the charts group them */
export default function PeriodBar({
  asked,
  period,
  onRange,
  onDates,
  onCompare,
  onGroup,
}: {
  asked: PeriodAsked;
  /** What the server made of it; undefined while the first answer is on its way */
  period: AnalyticsPeriod | undefined;
  onRange: (range: AnalyticsRange) => void;
  onDates: (dates: { from?: string; to?: string }) => void;
  onCompare: (compare: AnalyticsCompare) => void;
  onGroup: (by: '' | AnalyticsGroup) => void;
}) {
  const today = indiaToday();
  return (
    <section
      aria-label="Period"
      className="space-y-3 rounded-xl border border-[var(--border)] bg-white p-3 sm:p-4"
    >
      <Tabs
        tabs={RANGES}
        activeTab={asked.range}
        onChange={(key) => onRange(key as AnalyticsRange)}
        variant="pills"
        ariaLabel="Period"
      />
      <div className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
        {asked.range === 'custom' && (
          <>
            <DatePicker
              label="From"
              value={asked.from}
              maxDate={dayAsDate(asked.to || today)}
              onChange={(from) => onDates({ from })}
              inputSize="sm"
              containerClassName="sm:w-40"
            />
            <DatePicker
              label="To"
              value={asked.to}
              minDate={asked.from ? dayAsDate(asked.from) : undefined}
              maxDate={dayAsDate(today)}
              onChange={(to) => onDates({ to })}
              inputSize="sm"
              containerClassName="sm:w-40"
            />
          </>
        )}
        <div className="min-w-0 sm:w-52">
          <Select
            label="Compare with"
            options={COMPARES}
            value={asked.compare}
            onChange={(value) => onCompare(value as AnalyticsCompare)}
            size="sm"
            clearable={false}
          />
        </div>
        <div className="min-w-0 sm:w-32">
          <Select
            label="Charts by"
            options={GROUPS}
            value={asked.by}
            onChange={(value) => onGroup(value as '' | AnalyticsGroup)}
            size="sm"
            clearable={false}
          />
        </div>
        <p
          className="col-span-2 min-w-0 pb-1.5 text-xs text-[var(--text-muted)] sm:flex-1 sm:basis-60 sm:text-right"
          aria-live="polite"
        >
          {period ? `${periodSaid(period)}. Days are India’s, today included.` : ''}
        </p>
      </div>
    </section>
  );
}
