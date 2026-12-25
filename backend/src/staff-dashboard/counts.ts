/**
 * Counting what happened: in the period, in the one before it and on each of
 * the charts' days, in one query.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { TZ } from '../tracking/scope';
import type { When } from './when';

/** The India day a moment kept in UTC falls on, yyyy-MM-dd. */
export const indiaDayOf = (at: Prisma.Sql): Prisma.Sql =>
  Prisma.sql`to_char(((${at} AT TIME ZONE 'UTC') AT TIME ZONE ${TZ})::date, 'YYYY-MM-DD')`;

export interface Count {
  now: number;
  /** In the period before; null when its records begin later than that */
  before: number | null;
  /** Each of the charts' days, oldest first */
  daily: number[];
}

interface CountOptions {
  /**
   * The rows are ("at", "id"): count the different ids. Someone here on three
   * days is one person in the week and one on each of the days.
   */
  distinct?: boolean;
  /** When these records begin, if that is later than the site */
  recordsSince?: Date | null;
}

/** Count rows of ("at", "n"), which reach back to `when.since`. */
export async function countOf(
  rows: Prisma.Sql,
  when: When,
  { distinct = false, recordsSince }: CountOptions = {}
): Promise<Count> {
  const total = distinct
    ? Prisma.sql`COUNT(DISTINCT e."id")::float8`
    : Prisma.sql`COALESCE(SUM(e."n"), 0)::float8`;
  const [row] = await prisma.$queryRaw<
    Array<{ now: number; before: number; daily: Record<string, number> | null }>
  >`
    WITH e AS MATERIALIZED (${rows})
    SELECT
      (SELECT ${total} FROM e WHERE e."at" >= ${when.from} AND e."at" < ${when.to}) AS "now",
      (SELECT ${total} FROM e WHERE e."at" >= ${when.prevFrom} AND e."at" < ${when.from}) AS "before",
      (SELECT json_object_agg(d."day", d."total") FROM (
         SELECT ${indiaDayOf(Prisma.sql`e."at"`)} AS "day", ${total} AS "total"
         FROM e WHERE e."at" >= ${when.chartFrom} GROUP BY 1
       ) d) AS "daily"`;
  // "Up 4100%" would only say that the records began in between
  const comparable =
    recordsSince === undefined || (recordsSince !== null && recordsSince <= when.prevFrom);
  return {
    now: Number(row?.now ?? 0),
    before: comparable ? Number(row?.before ?? 0) : null,
    daily: when.chartDays.map((day) => Number(row?.daily?.[day] ?? 0)),
  };
}
