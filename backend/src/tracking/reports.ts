/**
 * The conversion and tracking reports (/super-admin/conversions, permission
 * `analytics.conversions`), from Hire Adda's own events (TrackingEvent).
 *
 * Aggregates only: no report names who did what. A journey is a visit (its
 * session id); without consent, one page load. A conversion is counted from
 * the copy its catalog entry names (tracking/catalog.ts): the API's for what
 * the API is sure of, the browser's otherwise. The browser's copy of an API
 * conversion shows how many the tags in the browser saw ("browser match").
 */
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import {
  CONVERSIONS,
  FORM_LABELS,
  FUNNELS,
  TRACKING_EVENTS,
  funnelById,
  type FunnelDef,
} from './catalog';

const DAY_MS = 24 * 60 * 60 * 1000;
const TZ = 'Asia/Kolkata';

// ═══════════════════════════════════════════════════════════════════════
// The period asked about
// ═══════════════════════════════════════════════════════════════════════

const instant = z.preprocess(
  (v) => (v === '' || v === null ? undefined : v),
  z
    .string()
    .max(40)
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Not a date')
    .optional()
);
const optionalText = (max: number) =>
  z.preprocess((v) => (v === '' || v === null ? undefined : v), z.string().max(max).optional());

export const conversionsQuerySchema = z.object({
  from: instant,
  to: instant,
  device: z.preprocess(
    (v) => (v === '' || v === 'all' ? undefined : v),
    z.enum(['mobile', 'tablet', 'desktop']).optional()
  ),
  /** A traffic source (utm_source, else the referring site, else "(direct)") */
  source: optionalText(100),
  /** The events tab: one event's daily counts */
  name: optionalText(48),
});
export type ConversionsQuery = z.infer<typeof conversionsQuerySchema>;

export interface ConversionsScope {
  from: Date;
  to: Date;
  /** The same length just before, for the change */
  prevFrom: Date;
  prevTo: Date;
  device: string | null;
  source: string | null;
  name: string | null;
}

export function conversionsScopeOf(q: ConversionsQuery, now = new Date()): ConversionsScope {
  const to = q.to ? new Date(q.to) : now;
  const from = q.from ? new Date(q.from) : new Date(to.getTime() - 30 * DAY_MS);
  const [earlier, b] = from <= to ? [from, to] : [to, from];
  // At most a year and a bit at once
  const a =
    b.getTime() - earlier.getTime() > 400 * DAY_MS ? new Date(b.getTime() - 400 * DAY_MS) : earlier;
  const length = b.getTime() - a.getTime();
  return {
    from: a,
    to: b,
    prevFrom: new Date(a.getTime() - length),
    prevTo: a,
    device: q.device ?? null,
    source: q.source?.trim() || null,
    name: q.name?.trim() || null,
  };
}

/** The visit's source as the reports group it */
const SOURCE_SQL = Prisma.sql`COALESCE(NULLIF("utmSource", ''), "referrer", '(direct)')`;
const MEDIUM_SQL = Prisma.sql`COALESCE(NULLIF("utmMedium", ''), CASE WHEN "referrer" IS NOT NULL THEN 'referral' ELSE '(none)' END)`;
const JOURNEY_SQL = Prisma.sql`COALESCE("sessionId", "visitorId", "id")`;
/** The India day an event fell on (createdAt is stored in UTC) */
const DAY_SQL = Prisma.sql`to_char((("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${TZ})::date, 'YYYY-MM-DD')`;

function inPeriod(from: Date, to: Date): Prisma.Sql {
  return Prisma.sql`"createdAt" >= ${from} AND "createdAt" < ${to}`;
}

/** The period plus the device and source filters */
function filters(scope: ConversionsScope, period: 'now' | 'before' = 'now'): Prisma.Sql {
  const [from, to] = period === 'now' ? [scope.from, scope.to] : [scope.prevFrom, scope.prevTo];
  const parts = [inPeriod(from, to)];
  if (scope.device) parts.push(Prisma.sql`"device" = ${scope.device}`);
  if (scope.source) parts.push(Prisma.sql`${SOURCE_SQL} = ${scope.source}`);
  return Prisma.join(parts, ' AND ');
}

const num = (v: unknown): number => {
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'number') return v;
  if (v instanceof Prisma.Decimal) return v.toNumber();
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const rate = (part: number, whole: number) => (whole > 0 ? part / whole : null);
const dayOf = (v: unknown): string =>
  typeof v === 'string'
    ? v.slice(0, 10)
    : v instanceof Date
      ? v.toISOString().slice(0, 10)
      : String(v);

/** Each conversion counted from the copy its catalog entry names; staff's own actions never count */
const COUNTED_SQL = Prisma.sql`((${Prisma.join(
  CONVERSIONS.map((c) => Prisma.sql`("name" = ${c.name} AND "source" = ${c.source})`),
  ' OR '
)}) AND COALESCE("props"->>'byStaff', 'false') <> 'true')`;

// ═══════════════════════════════════════════════════════════════════════
// Overview
// ═══════════════════════════════════════════════════════════════════════

export interface ConversionRow {
  name: string;
  label: string;
  primary: boolean;
  /** Where the count comes from */
  source: 'SERVER' | 'WEB';
  count: number;
  previous: number;
  value: number;
  /** An API conversion's browser copies: how many the browser's tags saw */
  browserSeen: number | null;
  browserMatch: number | null;
}

export interface ConversionsOverview {
  from: string;
  to: string;
  visits: number;
  previousVisits: number;
  visitors: number;
  conversions: ConversionRow[];
  /** Primary conversions per visit */
  conversionRate: number | null;
  revenue: number;
  previousRevenue: number;
  signUpsByRole: { role: string; count: number }[];
  daily: { day: string; visits: number; conversions: Record<string, number> }[];
  topSources: { source: string; medium: string; visits: number; conversions: number }[];
  consent: { choice: string; visits: number }[];
  devices: { device: string; visits: number; conversions: number }[];
}

export async function conversionsOverview(scope: ConversionsScope): Promise<ConversionsOverview> {
  const now = filters(scope, 'now');
  const before = filters(scope, 'before');

  const [
    counts,
    previous,
    visits,
    signUps,
    daily,
    dailyVisits,
    sources,
    sourceVisits,
    consent,
    devices,
  ] = await Promise.all([
    prisma.$queryRaw<{ name: string; source: string; n: unknown; value: unknown }[]>`
        SELECT "name", "source", COUNT(*) AS n, COALESCE(SUM("value"), 0) AS value
        FROM "TrackingEvent"
        WHERE "category" = 'conversion' AND ${now}
        GROUP BY "name", "source"`,
    prisma.$queryRaw<{ name: string; n: unknown; value: unknown }[]>`
        SELECT "name", COUNT(*) AS n, COALESCE(SUM("value"), 0) AS value
        FROM "TrackingEvent"
        WHERE "category" = 'conversion' AND ${COUNTED_SQL} AND ${before}
        GROUP BY "name"`,
    prisma.$queryRaw<{ period: string; visits: unknown; visitors: unknown }[]>`
        SELECT CASE WHEN "createdAt" >= ${scope.from} THEN 'now' ELSE 'before' END AS period,
               COUNT(*) AS visits, COUNT(DISTINCT "visitorId") AS visitors
        FROM "TrackingEvent"
        WHERE "name" = 'session_start' AND (${now} OR ${before})
        GROUP BY 1`,
    prisma.$queryRaw<{ role: string | null; n: unknown }[]>`
        SELECT "role", COUNT(*) AS n FROM "TrackingEvent"
        WHERE "name" = 'sign_up' AND "source" = 'SERVER' AND ${now}
        GROUP BY "role" ORDER BY n DESC`,
    prisma.$queryRaw<{ day: string; name: string; n: unknown }[]>`
        SELECT ${DAY_SQL} AS day, "name", COUNT(*) AS n
        FROM "TrackingEvent"
        WHERE "category" = 'conversion' AND ${COUNTED_SQL} AND ${now}
        GROUP BY 1, 2 ORDER BY 1`,
    prisma.$queryRaw<{ day: string; n: unknown }[]>`
        SELECT ${DAY_SQL} AS day, COUNT(*) AS n
        FROM "TrackingEvent"
        WHERE "name" = 'session_start' AND ${now}
        GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw<{ source: string; medium: string; n: unknown }[]>`
        SELECT ${SOURCE_SQL} AS source, ${MEDIUM_SQL} AS medium, COUNT(*) AS n
        FROM "TrackingEvent"
        WHERE "category" = 'conversion' AND ${COUNTED_SQL} AND "name" <> 'login' AND ${now}
        GROUP BY 1, 2 ORDER BY n DESC LIMIT 15`,
    prisma.$queryRaw<{ source: string; medium: string; n: unknown }[]>`
        SELECT ${SOURCE_SQL} AS source, ${MEDIUM_SQL} AS medium, COUNT(*) AS n
        FROM "TrackingEvent"
        WHERE "name" = 'session_start' AND ${now}
        GROUP BY 1, 2 ORDER BY n DESC LIMIT 40`,
    prisma.$queryRaw<{ choice: string | null; n: unknown }[]>`
        SELECT "props"->>'consent' AS choice, COUNT(*) AS n
        FROM "TrackingEvent"
        WHERE "name" = 'session_start' AND ${now}
        GROUP BY 1 ORDER BY n DESC`,
    prisma.$queryRaw<{ device: string | null; visits: unknown; conversions: unknown }[]>`
        SELECT "device",
               COUNT(*) FILTER (WHERE "name" = 'session_start') AS visits,
               COUNT(*) FILTER (WHERE "category" = 'conversion' AND ${COUNTED_SQL} AND "name" <> 'login') AS conversions
        FROM "TrackingEvent"
        WHERE ("name" = 'session_start' OR "category" = 'conversion') AND ${now}
        GROUP BY 1 ORDER BY visits DESC`,
  ]);

  const byKey = new Map(counts.map((r) => [`${r.name}|${r.source}`, r]));
  const prevByName = new Map(previous.map((r) => [r.name, r]));
  const conversions: ConversionRow[] = CONVERSIONS.map((c) => {
    const own = byKey.get(`${c.name}|${c.source}`);
    const web = c.source === 'SERVER' ? byKey.get(`${c.name}|WEB`) : undefined;
    const count = num(own?.n);
    const browserSeen = c.source === 'SERVER' ? num(web?.n) : null;
    return {
      name: c.name,
      label: c.label,
      primary: c.primary,
      source: c.source,
      count,
      previous: num(prevByName.get(c.name)?.n),
      value: num(own?.value),
      browserSeen,
      browserMatch: browserSeen === null ? null : rate(Math.min(browserSeen, count), count),
    };
  });

  const visitsNow = visits.find((v) => v.period === 'now');
  const visitsBefore = visits.find((v) => v.period === 'before');
  const primaryTotal = conversions.filter((c) => c.primary).reduce((s, c) => s + c.count, 0);
  const purchase = conversions.find((c) => c.name === 'purchase');

  const days = new Map<
    string,
    { day: string; visits: number; conversions: Record<string, number> }
  >();
  const dayRow = (day: string) => {
    let row = days.get(day);
    if (!row) {
      row = { day, visits: 0, conversions: {} };
      days.set(day, row);
    }
    return row;
  };
  for (const r of dailyVisits) dayRow(dayOf(r.day)).visits = num(r.n);
  for (const r of daily) dayRow(dayOf(r.day)).conversions[r.name] = num(r.n);

  const visitsBySource = new Map(sourceVisits.map((r) => [`${r.source}|${r.medium}`, num(r.n)]));
  const sourceKeys = new Set<string>([
    ...sources.map((r) => `${r.source}|${r.medium}`),
    ...sourceVisits.slice(0, 10).map((r) => `${r.source}|${r.medium}`),
  ]);
  const conversionsBySource = new Map(sources.map((r) => [`${r.source}|${r.medium}`, num(r.n)]));

  return {
    from: scope.from.toISOString(),
    to: scope.to.toISOString(),
    visits: num(visitsNow?.visits),
    previousVisits: num(visitsBefore?.visits),
    visitors: num(visitsNow?.visitors),
    conversions,
    conversionRate: rate(primaryTotal, num(visitsNow?.visits)),
    revenue: purchase?.value ?? 0,
    previousRevenue: num(prevByName.get('purchase')?.value),
    signUpsByRole: signUps.map((r) => ({ role: r.role ?? 'UNKNOWN', count: num(r.n) })),
    daily: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)),
    topSources: [...sourceKeys]
      .map((key) => {
        const [source, medium] = key.split('|');
        return {
          source,
          medium,
          visits: visitsBySource.get(key) ?? 0,
          conversions: conversionsBySource.get(key) ?? 0,
        };
      })
      .sort((a, b) => b.conversions - a.conversions || b.visits - a.visits)
      .slice(0, 15),
    consent: consent.map((r) => ({ choice: r.choice ?? 'unknown', visits: num(r.n) })),
    devices: devices.map((r) => ({
      device: r.device ?? 'unknown',
      visits: num(r.visits),
      conversions: num(r.conversions),
    })),
  };
}

// ═══════════════════════════════════════════════════════════════════════
// Funnels
// ═══════════════════════════════════════════════════════════════════════

export interface FunnelStepReport {
  key: string;
  label: string;
  optional: boolean;
  /** Journeys that reached it */
  journeys: number;
  /** Of those that started */
  fromStart: number | null;
  /** Of those at the step before it (the last required one) */
  fromPrevious: number | null;
  /** Journeys whose furthest step was this one: they left here */
  leftHere: number;
  /** Median seconds from the journey's first step to reaching this one */
  medianSeconds: number | null;
}

export interface FunnelReport {
  id: string;
  label: string;
  description: string;
  started: number;
  completed: number;
  completionRate: number | null;
  steps: FunnelStepReport[];
  byDevice: { device: string; started: number; completed: number }[];
  bySource: { source: string; started: number; completed: number }[];
  /**
   * By the candidate's career stage (27 Nov 2026): the stage the journey's
   * steps carry (candidate onboarding's, once "I am" is answered). Empty
   * for a funnel whose steps carry none.
   */
  byStage: { stage: string; started: number; completed: number }[];
}

export interface FunnelSummary {
  id: string;
  label: string;
  started: number;
  completed: number;
  completionRate: number | null;
  previousRate: number | null;
  /** The step most journeys leave at */
  biggestDropStep: string | null;
}

/** What a funnel's rows are: its funnel_step events, or (for event steps) the browser's copies of those events */
function funnelRows(funnel: FunnelDef): { where: Prisma.Sql; stepCol: Prisma.Sql } {
  const eventSteps = funnel.steps.filter((s) => s.event);
  if (eventSteps.length === funnel.steps.length) {
    return {
      where: Prisma.sql`"source" = 'WEB' AND "name" IN (${Prisma.join(eventSteps.map((s) => s.event!))})`,
      stepCol: Prisma.sql`"name"`,
    };
  }
  return {
    where: Prisma.sql`"name" = 'funnel_step' AND "subject" = ${funnel.id}`,
    stepCol: Prisma.sql`"step"`,
  };
}

function stepIndexSql(funnel: FunnelDef, stepCol: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`CASE ${stepCol} ${Prisma.join(
    funnel.steps.map((s, i) => Prisma.sql`WHEN ${s.event ?? s.key} THEN ${i}`),
    ' '
  )} ELSE NULL END`;
}

export async function funnelReport(
  scope: ConversionsScope,
  id: string
): Promise<FunnelReport | null> {
  const funnel = funnelById(id);
  if (!funnel) return null;
  const { where, stepCol } = funnelRows(funnel);
  const now = filters(scope, 'now');
  const index = stepIndexSql(funnel, stepCol);

  const [steps, journeys] = await Promise.all([
    prisma.$queryRaw<{ step: string; journeys: unknown; median_s: unknown }[]>`
      WITH j AS (
        SELECT ${JOURNEY_SQL} AS jid, ${stepCol} AS step, MIN("createdAt") AS t
        FROM "TrackingEvent" WHERE ${where} AND ${now}
        GROUP BY 1, 2
      ), firsts AS (SELECT jid, MIN(t) AS t0 FROM j GROUP BY jid)
      SELECT j.step, COUNT(*) AS journeys,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (j.t - firsts.t0))) AS median_s
      FROM j JOIN firsts USING (jid)
      GROUP BY j.step`,
    prisma.$queryRaw<
      { furthest: unknown; device: string | null; src: string; stage: string | null; n: unknown }[]
    >`
      WITH j AS (
        SELECT ${JOURNEY_SQL} AS jid, MAX(${index}) AS furthest,
               MIN("device") AS device, MIN(${SOURCE_SQL}) AS src,
               MIN("props"->>'stage') AS stage
        FROM "TrackingEvent" WHERE ${where} AND ${now}
        GROUP BY 1
      )
      SELECT furthest, device, src, stage, COUNT(*) AS n FROM j
      WHERE furthest IS NOT NULL GROUP BY 1, 2, 3, 4`,
  ]);

  const byStep = new Map(steps.map((s) => [s.step, s]));
  const last = funnel.steps.length - 1;
  const leftAt = new Map<number, number>();
  const devices = new Map<string, { started: number; completed: number }>();
  const sources = new Map<string, { started: number; completed: number }>();
  const stages = new Map<string, { started: number; completed: number }>();
  for (const r of journeys) {
    const furthest = num(r.furthest);
    const n = num(r.n);
    leftAt.set(furthest, (leftAt.get(furthest) ?? 0) + n);
    const done = furthest === last;
    for (const [map, key] of [
      [devices, r.device ?? 'unknown'],
      [sources, r.src],
      [stages, r.stage ?? 'not chosen'],
    ] as const) {
      const row = map.get(key) ?? { started: 0, completed: 0 };
      row.started += n;
      if (done) row.completed += n;
      map.set(key, row);
    }
  }

  const reached = funnel.steps.map((s) => num(byStep.get(s.event ?? s.key)?.journeys));
  // Everyone who reached any step started the funnel, even when the first step wasn't reported
  const started = Math.max(reached[0] ?? 0, ...reached);
  let previousRequired: number | null = null;
  const stepReports: FunnelStepReport[] = funnel.steps.map((s, i) => {
    const count = reached[i];
    const report: FunnelStepReport = {
      key: s.key,
      label: s.label,
      optional: Boolean(s.optional),
      journeys: count,
      fromStart: rate(count, started),
      fromPrevious: i === 0 ? null : rate(count, previousRequired ?? started),
      leftHere: i === last ? 0 : (leftAt.get(i) ?? 0),
      medianSeconds: (() => {
        const v = byStep.get(s.event ?? s.key)?.median_s;
        return v === null || v === undefined ? null : Math.round(num(v));
      })(),
    };
    if (!s.optional) previousRequired = count;
    return report;
  });
  const completed = reached[last] ?? 0;

  return {
    id: funnel.id,
    label: funnel.label,
    description: funnel.description,
    started,
    completed,
    completionRate: rate(completed, started),
    steps: stepReports,
    byDevice: [...devices.entries()]
      .map(([device, v]) => ({ device, ...v }))
      .sort((a, b) => b.started - a.started),
    bySource: [...sources.entries()]
      .map(([source, v]) => ({ source, ...v }))
      .sort((a, b) => b.started - a.started)
      .slice(0, 12),
    // Only a funnel whose steps carry a stage has this breakdown
    byStage: [...stages.keys()].some((k) => k !== 'not chosen')
      ? [...stages.entries()]
          .map(([stage, v]) => ({ stage, ...v }))
          .sort((a, b) => b.started - a.started)
      : [],
  };
}

/** Every funnel's start, finish and worst step, with the period before for comparison */
export async function funnelSummaries(scope: ConversionsScope): Promise<FunnelSummary[]> {
  const stepFunnels = FUNNELS.filter((f) => f.steps.some((s) => !s.event));
  const eventFunnels = FUNNELS.filter((f) => f.steps.every((s) => s.event));
  const eventNames = [...new Set(eventFunnels.flatMap((f) => f.steps.map((s) => s.event!)))];

  const [stepRows, eventRows] = await Promise.all([
    prisma.$queryRaw<{ subject: string; step: string; period: string; n: unknown }[]>`
      SELECT "subject", "step",
             CASE WHEN "createdAt" >= ${scope.from} THEN 'now' ELSE 'before' END AS period,
             COUNT(DISTINCT ${JOURNEY_SQL}) AS n
      FROM "TrackingEvent"
      WHERE "name" = 'funnel_step'
        AND "subject" IN (${Prisma.join(stepFunnels.map((f) => f.id))})
        AND (${filters(scope, 'now')} OR ${filters(scope, 'before')})
      GROUP BY 1, 2, 3`,
    eventNames.length
      ? prisma.$queryRaw<{ name: string; period: string; n: unknown }[]>`
          SELECT "name",
                 CASE WHEN "createdAt" >= ${scope.from} THEN 'now' ELSE 'before' END AS period,
                 COUNT(DISTINCT ${JOURNEY_SQL}) AS n
          FROM "TrackingEvent"
          WHERE "source" = 'WEB' AND "name" IN (${Prisma.join(eventNames)})
            AND (${filters(scope, 'now')} OR ${filters(scope, 'before')})
          GROUP BY 1, 2`
      : Promise.resolve([] as { name: string; period: string; n: unknown }[]),
  ]);

  const count = (f: FunnelDef, key: string, period: string): number => {
    const step = f.steps.find((s) => s.key === key)!;
    if (step.event) {
      return num(eventRows.find((r) => r.name === step.event && r.period === period)?.n);
    }
    return num(
      stepRows.find((r) => r.subject === f.id && r.step === key && r.period === period)?.n
    );
  };

  return FUNNELS.map((f) => {
    const reached = (period: string) => f.steps.map((s) => count(f, s.key, period));
    const now = reached('now');
    const before = reached('before');
    const started = Math.max(0, ...now);
    const completed = now[now.length - 1] ?? 0;
    const startedBefore = Math.max(0, ...before);
    // The biggest fall between required steps
    let biggestDropStep: string | null = null;
    let biggest = 0;
    let prev: number | null = null;
    f.steps.forEach((s, i) => {
      if (s.optional) return;
      if (prev !== null && prev > 0) {
        const drop = (prev - now[i]) / prev;
        if (drop > biggest) {
          biggest = drop;
          biggestDropStep = s.label;
        }
      }
      prev = now[i];
    });
    return {
      id: f.id,
      label: f.label,
      started,
      completed,
      completionRate: rate(completed, started),
      previousRate: rate(before[before.length - 1] ?? 0, startedBefore),
      biggestDropStep,
    };
  });
}

// ═══════════════════════════════════════════════════════════════════════
// Forms
// ═══════════════════════════════════════════════════════════════════════

export interface FormReport {
  form: string;
  label: string;
  starts: number;
  submits: number;
  successes: number;
  errors: number;
  abandons: number;
  /** Accepted of started */
  completionRate: number | null;
  /** Median seconds from the first field to sending */
  medianSecondsToSubmit: number | null;
  topErrors: { code: string; count: number }[];
  /** The field people were on when they left */
  topAbandonFields: { field: string; count: number }[];
}

export async function formsReport(scope: ConversionsScope): Promise<FormReport[]> {
  const now = filters(scope, 'now');
  const [counts, errors, abandons, timing] = await Promise.all([
    prisma.$queryRaw<{ subject: string; name: string; n: unknown; journeys: unknown }[]>`
      SELECT "subject", "name", COUNT(*) AS n, COUNT(DISTINCT ${JOURNEY_SQL}) AS journeys
      FROM "TrackingEvent"
      WHERE "category" = 'form' AND "subject" IS NOT NULL AND ${now}
      GROUP BY 1, 2`,
    prisma.$queryRaw<{ subject: string; code: string | null; n: unknown }[]>`
      SELECT "subject", "props"->>'code' AS code, COUNT(*) AS n
      FROM "TrackingEvent"
      WHERE "name" = 'form_error' AND "subject" IS NOT NULL AND ${now}
      GROUP BY 1, 2 ORDER BY n DESC LIMIT 300`,
    prisma.$queryRaw<{ subject: string; field: string | null; n: unknown }[]>`
      SELECT "subject", "props"->>'lastField' AS field, COUNT(*) AS n
      FROM "TrackingEvent"
      WHERE "name" = 'form_abandon' AND "subject" IS NOT NULL AND ${now}
      GROUP BY 1, 2 ORDER BY n DESC LIMIT 300`,
    prisma.$queryRaw<{ subject: string; median_s: unknown }[]>`
      SELECT "subject",
             percentile_cont(0.5) WITHIN GROUP (ORDER BY ("props"->>'ms')::numeric / 1000) AS median_s
      FROM "TrackingEvent"
      WHERE "name" = 'form_submit' AND "subject" IS NOT NULL AND ${now}
        AND "props"->>'ms' ~ '^[0-9]{1,9}$'
      GROUP BY 1`,
  ]);

  const forms = new Map<string, FormReport>();
  const formOf = (subject: string) => {
    let f = forms.get(subject);
    if (!f) {
      f = {
        form: subject,
        label: FORM_LABELS[subject] ?? subject,
        starts: 0,
        submits: 0,
        successes: 0,
        errors: 0,
        abandons: 0,
        completionRate: null,
        medianSecondsToSubmit: null,
        topErrors: [],
        topAbandonFields: [],
      };
      forms.set(subject, f);
    }
    return f;
  };
  for (const r of counts) {
    const f = formOf(r.subject);
    if (r.name === 'form_start') f.starts = num(r.journeys);
    else if (r.name === 'form_submit') f.submits = num(r.n);
    else if (r.name === 'form_success') f.successes = num(r.n);
    else if (r.name === 'form_error') f.errors = num(r.n);
    else if (r.name === 'form_abandon') f.abandons = num(r.journeys);
  }
  for (const r of errors) {
    const f = formOf(r.subject);
    if (f.topErrors.length < 5) f.topErrors.push({ code: r.code ?? 'unknown', count: num(r.n) });
  }
  for (const r of abandons) {
    const f = formOf(r.subject);
    if (f.topAbandonFields.length < 5) {
      f.topAbandonFields.push({ field: r.field ?? '(none)', count: num(r.n) });
    }
  }
  for (const r of timing) {
    if (r.median_s !== null) formOf(r.subject).medianSecondsToSubmit = Math.round(num(r.median_s));
  }
  for (const f of forms.values()) {
    f.completionRate = rate(f.successes, Math.max(f.starts, f.successes));
  }
  return [...forms.values()].sort((a, b) => b.starts - a.starts || b.submits - a.submits);
}

// ═══════════════════════════════════════════════════════════════════════
// Events
// ═══════════════════════════════════════════════════════════════════════

export interface EventsReport {
  totals: {
    name: string;
    label: string;
    category: string;
    source: string;
    count: number;
    previous: number;
  }[];
  /** The asked-for event, day by day */
  series: { day: string; web: number; server: number }[] | null;
  /** The latest events, without who sent them */
  recent: {
    at: string;
    name: string;
    subject: string | null;
    step: string | null;
    source: string;
    role: string | null;
    device: string | null;
    trafficSource: string;
    path: string | null;
    value: number | null;
  }[];
}

export async function eventsReport(scope: ConversionsScope): Promise<EventsReport> {
  const now = filters(scope, 'now');
  const before = filters(scope, 'before');
  const named = scope.name ? Prisma.sql` AND "name" = ${scope.name}` : Prisma.empty;
  const [totals, previous, series, recent] = await Promise.all([
    prisma.$queryRaw<{ name: string; category: string; source: string; n: unknown }[]>`
      SELECT "name", "category", "source", COUNT(*) AS n FROM "TrackingEvent"
      WHERE ${now} GROUP BY 1, 2, 3 ORDER BY n DESC`,
    prisma.$queryRaw<{ name: string; source: string; n: unknown }[]>`
      SELECT "name", "source", COUNT(*) AS n FROM "TrackingEvent"
      WHERE ${before} GROUP BY 1, 2`,
    scope.name
      ? prisma.$queryRaw<{ day: string; source: string; n: unknown }[]>`
          SELECT ${DAY_SQL} AS day, "source", COUNT(*) AS n
          FROM "TrackingEvent" WHERE ${now}${named}
          GROUP BY 1, 2 ORDER BY 1`
      : Promise.resolve(null),
    prisma.$queryRaw<
      {
        createdAt: Date;
        name: string;
        subject: string | null;
        step: string | null;
        source: string;
        role: string | null;
        device: string | null;
        traffic: string;
        path: string | null;
        value: unknown;
      }[]
    >`
      SELECT "createdAt", "name", "subject", "step", "source", "role", "device",
             ${SOURCE_SQL} AS traffic, "path", "value"
      FROM "TrackingEvent" WHERE ${now}${named}
      ORDER BY "createdAt" DESC LIMIT 100`,
  ]);

  const prev = new Map(previous.map((r) => [`${r.name}|${r.source}`, num(r.n)]));
  let seriesOut: EventsReport['series'] = null;
  if (series) {
    const days = new Map<string, { day: string; web: number; server: number }>();
    for (const r of series) {
      const day = dayOf(r.day);
      const row = days.get(day) ?? { day, web: 0, server: 0 };
      if (r.source === 'SERVER') row.server += num(r.n);
      else row.web += num(r.n);
      days.set(day, row);
    }
    seriesOut = [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
  }

  return {
    totals: totals.map((r) => ({
      name: r.name,
      label: TRACKING_EVENTS[r.name]?.label ?? r.name,
      category: r.category,
      source: r.source,
      count: num(r.n),
      previous: prev.get(`${r.name}|${r.source}`) ?? 0,
    })),
    series: seriesOut,
    recent: recent.map((r) => ({
      at: r.createdAt.toISOString(),
      name: r.name,
      subject: r.subject,
      step: r.step,
      source: r.source,
      role: r.role,
      device: r.device,
      trafficSource: r.traffic,
      path: r.path,
      value: r.value === null ? null : num(r.value),
    })),
  };
}

// ═══════════════════════════════════════════════════════════════════════
// Attribution
// ═══════════════════════════════════════════════════════════════════════

export interface AttributionRow {
  key: string;
  visits: number;
  conversions: Record<string, number>;
  total: number;
  revenue: number;
}

export interface AttributionReport {
  conversions: { name: string; label: string }[];
  sources: AttributionRow[];
  campaigns: AttributionRow[];
  landingPages: AttributionRow[];
  /** Visits from ad clicks, by the click id they arrived with */
  paidClicks: { type: string; visits: number; conversions: number }[];
}

const ATTRIBUTED = CONVERSIONS.filter((c) => c.name !== 'login');

async function attributionBy(
  scope: ConversionsScope,
  key: Prisma.Sql,
  limit: number
): Promise<AttributionRow[]> {
  const now = filters(scope, 'now');
  const rows = await prisma.$queryRaw<
    { key: string | null; name: string; n: unknown; value: unknown }[]
  >`
    SELECT ${key} AS key, "name", COUNT(*) AS n, COALESCE(SUM("value"), 0) AS value
    FROM "TrackingEvent"
    WHERE (("name" = 'session_start') OR ("category" = 'conversion' AND ${COUNTED_SQL} AND "name" <> 'login'))
      AND ${now}
    GROUP BY 1, 2`;
  const out = new Map<string, AttributionRow>();
  for (const r of rows) {
    const k = r.key ?? '(not set)';
    const row = out.get(k) ?? { key: k, visits: 0, conversions: {}, total: 0, revenue: 0 };
    if (r.name === 'session_start') row.visits += num(r.n);
    else {
      row.conversions[r.name] = (row.conversions[r.name] ?? 0) + num(r.n);
      row.total += num(r.n);
      if (r.name === 'purchase') row.revenue += num(r.value);
    }
    out.set(k, row);
  }
  return [...out.values()].sort((a, b) => b.total - a.total || b.visits - a.visits).slice(0, limit);
}

export async function attributionReport(scope: ConversionsScope): Promise<AttributionReport> {
  const now = filters(scope, 'now');
  const [sources, campaigns, landingPages, paid] = await Promise.all([
    attributionBy(scope, Prisma.sql`${SOURCE_SQL} || ' / ' || ${MEDIUM_SQL}`, 30),
    attributionBy(scope, Prisma.sql`"utmCampaign"`, 30),
    attributionBy(scope, Prisma.sql`"landingPath"`, 30),
    prisma.$queryRaw<{ type: string; visits: unknown; conversions: unknown }[]>`
      SELECT "clickIdType" AS type,
             COUNT(*) FILTER (WHERE "name" = 'session_start') AS visits,
             COUNT(*) FILTER (WHERE "category" = 'conversion' AND ${COUNTED_SQL} AND "name" <> 'login') AS conversions
      FROM "TrackingEvent"
      WHERE "clickIdType" IS NOT NULL AND ${now}
      GROUP BY 1 ORDER BY visits DESC`,
  ]);
  return {
    conversions: ATTRIBUTED.map((c) => ({ name: c.name, label: c.label })),
    sources,
    campaigns: campaigns.filter((c) => c.key !== '(not set)'),
    landingPages,
    paidClicks: paid.map((r) => ({
      type: r.type,
      visits: num(r.visits),
      conversions: num(r.conversions),
    })),
  };
}

// ═══════════════════════════════════════════════════════════════════════
// Tag health
// ═══════════════════════════════════════════════════════════════════════

export interface TagHealthReport {
  /** Visits that reported their tags (a few seconds in) */
  checkedVisits: number;
  tags: { tag: string; visits: number; share: number | null }[];
  consent: { choice: string; visits: number; share: number | null }[];
  /** Cookie choices saved in the period */
  choices: { analytics: number; marketing: number; total: number };
}

export async function tagHealthReport(scope: ConversionsScope): Promise<TagHealthReport> {
  const now = filters(scope, 'now');
  const [checked, tags, consent, choices] = await Promise.all([
    prisma.$queryRaw<{ n: unknown }[]>`
      SELECT COUNT(*) AS n FROM "TrackingEvent" WHERE "name" = 'tag_check' AND ${now}`,
    prisma.$queryRaw<{ tag: string; n: unknown }[]>`
      SELECT t AS tag, COUNT(*) AS n
      FROM "TrackingEvent",
           jsonb_array_elements_text(
             CASE WHEN jsonb_typeof("props"->'tags') = 'array' THEN "props"->'tags' ELSE '[]'::jsonb END
           ) AS t
      WHERE "name" = 'tag_check' AND ${now}
      GROUP BY 1 ORDER BY n DESC`,
    prisma.$queryRaw<{ choice: string | null; n: unknown }[]>`
      SELECT "props"->>'consent' AS choice, COUNT(*) AS n
      FROM "TrackingEvent" WHERE "name" = 'tag_check' AND ${now}
      GROUP BY 1 ORDER BY n DESC`,
    prisma.$queryRaw<{ analytics: unknown; marketing: unknown; total: unknown }[]>`
      SELECT COUNT(*) FILTER (WHERE "props"->>'analytics' = 'true') AS analytics,
             COUNT(*) FILTER (WHERE "props"->>'marketing' = 'true') AS marketing,
             COUNT(*) AS total
      FROM "TrackingEvent" WHERE "name" = 'consent_update' AND ${now}`,
  ]);
  const total = num(checked[0]?.n);
  return {
    checkedVisits: total,
    tags: tags.map((r) => ({ tag: r.tag, visits: num(r.n), share: rate(num(r.n), total) })),
    consent: consent.map((r) => ({
      choice: r.choice ?? 'unknown',
      visits: num(r.n),
      share: rate(num(r.n), total),
    })),
    choices: {
      analytics: num(choices[0]?.analytics),
      marketing: num(choices[0]?.marketing),
      total: num(choices[0]?.total),
    },
  };
}

// ═══════════════════════════════════════════════════════════════════════
// Activation: what new accounts went on to do
// ═══════════════════════════════════════════════════════════════════════

export interface ActivationStep {
  key: string;
  label: string;
  /** Accounts of the cohort that got this far */
  count: number;
  /** Of the accounts made */
  fromStart: number | null;
  /** Of the step before */
  fromPrevious: number | null;
}

export interface ActivationReport {
  from: string;
  to: string;
  roles: { role: 'CANDIDATE' | 'EMPLOYER'; label: string; steps: ActivationStep[] }[];
}

function activationSteps(rows: { key: string; label: string; count: number }[]): ActivationStep[] {
  const start = rows[0]?.count ?? 0;
  return rows.map((r, i) => ({
    ...r,
    fromStart: rate(r.count, start),
    fromPrevious: i === 0 ? null : rate(r.count, rows[i - 1].count),
  }));
}

/**
 * The accounts made in the period (by sign-up date) and how many of them
 * confirmed their email, set up their profile or company, applied or posted
 * a job, paid, and came back on a later day. From the accounts themselves,
 * not from tracking, so it doesn't depend on cookie consent. Staff accounts
 * aren't counted.
 */
export async function activationReport(scope: ConversionsScope): Promise<ActivationReport> {
  const [candidates, employers] = await Promise.all([
    prisma.$queryRaw<
      {
        signed_up: unknown;
        verified: unknown;
        profile: unknown;
        applied: unknown;
        paid: unknown;
        returned: unknown;
      }[]
    >`
      WITH cohort AS (
        SELECT u."id", u."isEmailVerified", u."createdAt", u."lastLoginAt", u."lastActiveAt"
        FROM "User" u
        WHERE u."role"::text = 'CANDIDATE' AND u."createdAt" >= ${scope.from} AND u."createdAt" < ${scope.to}
      )
      SELECT
        COUNT(*) AS signed_up,
        COUNT(*) FILTER (WHERE c."isEmailVerified") AS verified,
        COUNT(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM "CandidateProfile" cp
          WHERE cp."userId" = c."id" AND cp."headline" IS NOT NULL AND cardinality(cp."skills") > 0
        )) AS profile,
        COUNT(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM "JobApplication" ja
          JOIN "CandidateProfile" cp ON cp."id" = ja."candidateId"
          WHERE cp."userId" = c."id"
        )) AS applied,
        COUNT(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM "Order" o WHERE o."userId" = c."id" AND o."status"::text = 'PAID'
        )) AS paid,
        COUNT(*) FILTER (WHERE GREATEST(c."lastLoginAt", c."lastActiveAt") >= c."createdAt" + interval '1 day') AS returned
      FROM cohort c`,
    prisma.$queryRaw<
      {
        signed_up: unknown;
        verified: unknown;
        profile: unknown;
        posted: unknown;
        paid: unknown;
        returned: unknown;
      }[]
    >`
      WITH cohort AS (
        SELECT u."id", u."isEmailVerified", u."createdAt", u."lastLoginAt", u."lastActiveAt"
        FROM "User" u
        WHERE u."role"::text = 'EMPLOYER' AND u."createdAt" >= ${scope.from} AND u."createdAt" < ${scope.to}
      )
      SELECT
        COUNT(*) AS signed_up,
        COUNT(*) FILTER (WHERE c."isEmailVerified") AS verified,
        COUNT(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM "CompanyProfile" co
          WHERE co."userId" = c."id" AND co."industry" IS NOT NULL
        )) AS profile,
        COUNT(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM "JobPost" jp
          WHERE jp."origin"::text = 'NATIVE'
            AND (jp."createdById" = c."id"
              OR jp."companyId" IN (SELECT co."id" FROM "CompanyProfile" co WHERE co."userId" = c."id"))
        )) AS posted,
        COUNT(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM "Order" o WHERE o."userId" = c."id" AND o."status"::text = 'PAID'
        )) AS paid,
        COUNT(*) FILTER (WHERE GREATEST(c."lastLoginAt", c."lastActiveAt") >= c."createdAt" + interval '1 day') AS returned
      FROM cohort c`,
  ]);

  const c = candidates[0];
  const e = employers[0];
  return {
    from: scope.from.toISOString(),
    to: scope.to.toISOString(),
    roles: [
      {
        role: 'CANDIDATE',
        label: 'Candidates',
        steps: activationSteps([
          { key: 'signed_up', label: 'Account made', count: num(c?.signed_up) },
          { key: 'verified', label: 'Email confirmed', count: num(c?.verified) },
          { key: 'profile', label: 'Profile set up (headline and skills)', count: num(c?.profile) },
          { key: 'applied', label: 'Applied for a job', count: num(c?.applied) },
          { key: 'paid', label: 'Paid for a plan', count: num(c?.paid) },
        ]).concat(
          activationSteps([
            { key: 'signed_up', label: '', count: num(c?.signed_up) },
            { key: 'returned', label: 'Came back on a later day', count: num(c?.returned) },
          ]).slice(1)
        ),
      },
      {
        role: 'EMPLOYER',
        label: 'Employers',
        steps: activationSteps([
          { key: 'signed_up', label: 'Account made', count: num(e?.signed_up) },
          { key: 'verified', label: 'Email confirmed', count: num(e?.verified) },
          { key: 'profile', label: 'Company profile set up', count: num(e?.profile) },
          { key: 'posted', label: 'Posted a job', count: num(e?.posted) },
          { key: 'paid', label: 'Paid for a plan', count: num(e?.paid) },
        ]).concat(
          activationSteps([
            { key: 'signed_up', label: '', count: num(e?.signed_up) },
            { key: 'returned', label: 'Came back on a later day', count: num(e?.returned) },
          ]).slice(1)
        ),
      },
    ],
  };
}
