/**
 * The staff dashboard's periods (24 Dec 2026): the last 24 hours, 7 or 30
 * days up to now, against the same length just before. The same periods the
 * other staff reports offer, so a number here is the number on the page it
 * opens. The charts always show 30 days, by India's calendar.
 */
import { addDays, indiaDay, startOfIndiaDay } from '../community/india-time';
import { DAY_MS } from '../tracking/scope';

export const PERIOD_DAYS = [1, 7, 30] as const;
export type PeriodDays = (typeof PERIOD_DAYS)[number];
export const DEFAULT_PERIOD: PeriodDays = 7;
export const CHART_DAYS = 30;

export interface When {
  days: PeriodDays;
  from: Date;
  to: Date;
  prevFrom: Date;
  /** The charts' India days, oldest first (yyyy-MM-dd), and when the first begins */
  chartDays: string[];
  chartFrom: Date;
  /** The earliest moment any of this reads */
  since: Date;
}

export function whenOf(days: PeriodDays, now = new Date()): When {
  const today = indiaDay(now);
  const chartDays = Array.from({ length: CHART_DAYS }, (_, i) =>
    addDays(today, i + 1 - CHART_DAYS)
  );
  const chartFrom = startOfIndiaDay(chartDays[0]);
  const from = new Date(now.getTime() - days * DAY_MS);
  const prevFrom = new Date(from.getTime() - days * DAY_MS);
  return {
    days,
    from,
    to: now,
    prevFrom,
    chartDays,
    chartFrom,
    since: prevFrom < chartFrom ? prevFrom : chartFrom,
  };
}
