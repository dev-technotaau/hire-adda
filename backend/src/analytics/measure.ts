/**
 * Counting what happened: over the period, over the one before, and in each
 * day, week or month of both, several things in one query.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { TZ } from '../tracking/scope';
import type { Period } from './period';

/** A moment kept in UTC as India's clock reads it */
export const indiaTime = (at: Prisma.Sql): Prisma.Sql =>
  Prisma.sql`((${at} AT TIME ZONE 'UTC') AT TIME ZONE ${TZ})`;

/** In the period, over a column of moments */
export const within = (at: Prisma.Sql, p: Period): Prisma.Sql =>
  Prisma.sql`${at} >= ${p.from} AND ${at} < ${p.to}`;

/** In the period or in the one before it */
export const inEither = (at: Prisma.Sql, p: Period): Prisma.Sql =>
  p.before
    ? Prisma.sql`((${within(at, p)}) OR (${at} >= ${p.before.from} AND ${at} < ${p.before.to}))`
    : Prisma.sql`(${within(at, p)})`;

export interface Series {
  now: number;
  /** In the period before; null when it isn't compared, or isn't on record */
  before: number | null;
  /** Each of the period's buckets, in order */
  points: number[];
  /** The period before, each bucket under the one it is compared with */
  beforePoints: number[] | null;
}

interface MeasureOptions<K extends string> {
  /**
   * The rows are ("kind", "at", "id"): count the different ids. Someone here on
   * three days is one person in the week and one on each of the days.
   */
  distinct?: boolean;
  /** When these records begin, where that is later than the site: for all kinds, or for some (records.ts) */
  recordsSince?: Date | null | Partial<Record<K, Date | null>>;
}

/**
 * Count rows of ("kind", "at", "n"), or ("kind", "at", "id") with `distinct`.
 * The rows need only reach over the two periods (`inEither`); what falls
 * outside them is left out here too.
 */
export async function measure<K extends string>(
  kinds: readonly K[],
  rows: Prisma.Sql,
  p: Period,
  // The kinds are those of the list: the records may be given for some of them only
  { distinct = false, recordsSince }: MeasureOptions<NoInfer<K>> = {}
): Promise<Record<K, Series>> {
  const total = distinct
    ? Prisma.sql`COUNT(DISTINCT s."id")::float8`
    : Prisma.sql`COALESCE(SUM(s."n"), 0)::float8`;
  const kept = distinct ? Prisma.sql`e."id"` : Prisma.sql`e."n"`;
  const counted = await prisma.$queryRaw<
    Array<{ kind: string; span: 'now' | 'before'; start: string | null; total: number }>
  >`
    WITH e AS MATERIALIZED (${rows}),
    s AS (
      SELECT e."kind", ${kept},
             CASE WHEN e."at" >= ${p.from} THEN 'now' ELSE 'before' END AS "span",
             to_char(date_trunc(${p.by}::text, ${indiaTime(Prisma.sql`e."at"`)}
               + CASE WHEN e."at" >= ${p.from} THEN 0 ELSE ${p.shift}::int END * INTERVAL '1 day'),
               'YYYY-MM-DD') AS "start"
      FROM e WHERE ${inEither(Prisma.sql`e."at"`, p)}
    )
    SELECT s."kind", s."span", s."start", ${total} AS "total"
    FROM s
    GROUP BY GROUPING SETS ((s."kind", s."span"), (s."kind", s."span", s."start"))`;

  const at = new Map(counted.map((r) => [`${r.kind} ${r.span} ${r.start ?? ''}`, Number(r.total)]));
  const of = (kind: string, span: string, start = '') => at.get(`${kind} ${span} ${start}`) ?? 0;
  // "Up 4100%" would only say that the records began in between
  const comparable = (kind: K) => {
    if (p.before === null) return false;
    const since =
      recordsSince instanceof Date || recordsSince === null ? recordsSince : recordsSince?.[kind];
    return since === undefined || (since !== null && since <= p.before.from);
  };
  return Object.fromEntries(
    kinds.map((kind): [K, Series] => [
      kind,
      {
        now: of(kind, 'now'),
        before: comparable(kind) ? of(kind, 'before') : null,
        points: p.buckets.map((b) => of(kind, 'now', b.start)),
        beforePoints: comparable(kind) ? p.buckets.map((b) => of(kind, 'before', b.start)) : null,
      },
    ])
  ) as Record<K, Series>;
}

/** Under a dashboard's total: the last 7 days beside the 7 before */
export interface LastWeek {
  now: number;
  before: number | null;
}
export const lastWeekOf = ({ now, before }: Series): LastWeek => ({ now, before });

/** One series that is others added up (applications here and on employers' sites) */
export function sumOf(...parts: Series[]): Series {
  const add = (lists: number[][]) => lists[0].map((_, i) => lists.reduce((s, l) => s + l[i], 0));
  const compared = parts.every((s) => s.before !== null);
  return {
    now: parts.reduce((s, x) => s + x.now, 0),
    before: compared ? parts.reduce((s, x) => s + (x.before ?? 0), 0) : null,
    points: add(parts.map((s) => s.points)),
    beforePoints: compared ? add(parts.map((s) => s.beforePoints ?? [])) : null,
  };
}

/** Counted in the period (`value`) and in the one before (`before`), side by side in one row */
export const nowAndBefore = (
  at: Prisma.Sql,
  p: Period,
  what: Prisma.Sql = Prisma.sql`*`
): Prisma.Sql => Prisma.sql`
  (COUNT(${what}) FILTER (WHERE ${within(at, p)}))::int AS "value",
  ${
    p.before
      ? Prisma.sql`(COUNT(${what}) FILTER (WHERE ${at} >= ${p.before.from} AND ${at} < ${p.before.to}))::int`
      : Prisma.sql`NULL::int`
  } AS "before"`;

/** The same with a sum of a column */
export const sumNowAndBefore = (at: Prisma.Sql, p: Period, n: Prisma.Sql): Prisma.Sql => Prisma.sql`
  COALESCE(SUM(${n}) FILTER (WHERE ${within(at, p)}), 0)::float8 AS "value",
  ${
    p.before
      ? Prisma.sql`COALESCE(SUM(${n}) FILTER (WHERE ${at} >= ${p.before.from} AND ${at} < ${p.before.to}), 0)::float8`
      : Prisma.sql`NULL::float8`
  } AS "before"`;

export interface Counted {
  label: string | null;
  value: number;
  before: number | null;
}

/** Day of the week and hour in India, for a heatmap, over rows with a moment */
export const weekHour = (at: Prisma.Sql): Prisma.Sql => Prisma.sql`
  EXTRACT(ISODOW FROM ${indiaTime(at)})::int AS "dow", EXTRACT(HOUR FROM ${indiaTime(at)})::int AS "hour"`;
