/**
 * What a period can tell (24 Dec 2026): how many visits the reports leave out
 * because nobody made them (tracking/real-visits.ts), and whether the period
 * before it is on record too. Without that, "up 4100%" only says that the
 * records began in between.
 */
import { prisma } from '../../config/prisma';
import { num, viewFilters, type VisitsScope } from './sql';

export interface PeriodReport {
  /** Every visit, and those of them the reports leave out unless asked for all */
  visits: number;
  leftOut: number;
  /** When the records begin: 16 Nov 2026, later on the retention (tracking/settings.ts) */
  since: string | null;
  /** The whole period before is on record */
  comparable: boolean;
}

export async function periodReport(scope: VisitsScope): Promise<PeriodReport> {
  const count = (visits: VisitsScope['visits']) =>
    prisma.$queryRaw<{ n: unknown }[]>`
      SELECT COUNT(DISTINCT v."sessionId") AS n FROM "PageView" v
      WHERE ${viewFilters({ ...scope, visits })}`;
  const [[all], [real], [first]] = await Promise.all([
    count('all'),
    count('real'),
    // Page views began a few days after the events
    prisma.$queryRaw<{ since: Date | null }[]>`
      SELECT GREATEST((SELECT MIN("createdAt") FROM "PageView"),
                      (SELECT MIN("createdAt") FROM "TrackingEvent")) AS since`,
  ]);
  const since = first?.since ?? null;
  return {
    visits: num(all?.n),
    leftOut: num(all?.n) - num(real?.n),
    since: since?.toISOString() ?? null,
    comparable: since !== null && scope.prevFrom >= since,
  };
}
