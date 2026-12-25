/**
 * The conversion and tracking reports (/super-admin/conversions, permission
 * `analytics.conversions`), from Hire Adda's own events (TrackingEvent).
 *
 * Aggregates only: no report names who did what. A journey is a visit (its
 * session id); without consent, one page load. Visits are counted from their
 * page views, as the visitor reports count them, and only those someone made
 * (tracking/real-visits.ts). A conversion is counted from the copy its catalog
 * entry names (tracking/catalog.ts): the API's for what the API is sure of, the
 * browser's otherwise. The browser's copy of an API conversion shows how many
 * the tags in the browser saw ("browser match").
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import {
  CONVERSIONS,
  FORM_LABELS,
  FUNNELS,
  TRACKING_EVENTS,
  funnelById,
  type FunnelDef,
  type FunnelStepDef,
} from './catalog';
import { adClickSql, mediumSql, sourceSql } from './click-ids';
import { idleVisits, realVisit } from './real-visits';
import { DAY_MS, TZ, spanOf, type ConversionsScope, type Period } from './scope';
import {
  VIEW_MEDIUM,
  VIEW_SOURCE,
  convertedCte,
  cookieChoicesSql,
  num,
  periodDays,
  rate,
  viewFilters,
} from './visits/sql';

/** The visit's source and medium as the reports group them (tracking/click-ids.ts) */
const SOURCE_SQL = sourceSql();
const MEDIUM_SQL = mediumSql();
const JOURNEY_SQL = Prisma.sql`COALESCE("sessionId", "visitorId", "id")`;
/** The India day an event fell on (createdAt is stored in UTC) */
const DAY_SQL = Prisma.sql`to_char((("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${TZ})::date, 'YYYY-MM-DD')`;

/** The period plus the device and source filters */
function filters(scope: ConversionsScope, period: Period = 'now'): Prisma.Sql {
  const [from, to] = spanOf(scope, period);
  const parts = [Prisma.sql`"createdAt" >= ${from} AND "createdAt" < ${to}`];
  if (scope.device) parts.push(Prisma.sql`"device" = ${scope.device}`);
  if (scope.source) parts.push(Prisma.sql`${SOURCE_SQL} = ${scope.source}`);
  return Prisma.join(parts, ' AND ');
}

/** The same, over the events of visits someone made */
const realEvents = (scope: ConversionsScope, period: Period = 'now') =>
  Prisma.sql`${filters(scope, period)} AND ${realVisit(scope, Prisma.sql`"TrackingEvent"."sessionId"`, period)}`;

const NOT_STAFF = Prisma.sql`COALESCE("props"->>'byStaff', 'false') <> 'true'`;

/** Each conversion counted from the copy its catalog entry names; staff's own actions never count */
const COUNTED_SQL = Prisma.sql`((${Prisma.join(
  CONVERSIONS.map((c) => Prisma.sql`("name" = ${c.name} AND "source" = ${c.source})`),
  ' OR '
)}) AND ${NOT_STAFF})`;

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
  /** An API conversion's browser copies: how many the browser's tags saw (null: browsers send none) */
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
  /** Visits that converted (signing in doesn't count), and their share of all */
  convertingVisits: number;
  conversionRate: number | null;
  revenue: number;
  previousRevenue: number;
  signUpsByRole: { role: string; count: number }[];
  daily: { day: string; conversions: Record<string, number> }[];
  /** `converting`: visits that converted. One visit can make several conversions */
  topSources: {
    source: string;
    medium: string;
    visits: number;
    converting: number;
    conversions: number;
  }[];
  /** The cookie choice each visit ended with */
  consent: { choice: string; visits: number }[];
  devices: { device: string; visits: number; conversions: number }[];
}

/** The visits and those that converted: all of them, or by each value of `columns` (that many) */
function visitsBy<T>(
  scope: ConversionsScope,
  period: Period = 'now',
  columns: Prisma.Sql = Prisma.sql`'all' AS key`,
  many = 1
) {
  return prisma.$queryRaw<(T & { visits: unknown; visitors: unknown; converting: unknown })[]>`
        WITH ${convertedCte(scope, period)}
        SELECT ${columns}, COUNT(DISTINCT v."sessionId") AS visits,
               COUNT(DISTINCT v."visitorId") AS visitors, COUNT(DISTINCT cs."sessionId") AS converting
        FROM "PageView" v LEFT JOIN cs ON cs."sessionId" = v."sessionId"
        WHERE ${viewFilters(scope, period)}
        GROUP BY ${Prisma.raw(many === 1 ? '1' : '1, 2')}`;
}

export async function conversionsOverview(scope: ConversionsScope): Promise<ConversionsOverview> {
  const now = realEvents(scope, 'now');
  const before = realEvents(scope, 'before');

  const [
    counts,
    previous,
    [visitsNow],
    [visitsBefore],
    signUps,
    daily,
    sources,
    sourceVisits,
    consent,
    devices,
    deviceVisits,
  ] = await Promise.all([
    prisma.$queryRaw<{ name: string; source: string; n: unknown; value: unknown }[]>`
        SELECT "name", "source", COUNT(*) AS n, COALESCE(SUM("value"), 0) AS value
        FROM "TrackingEvent"
        WHERE "category" = 'conversion' AND ${NOT_STAFF} AND ${now}
        GROUP BY "name", "source"`,
    prisma.$queryRaw<{ name: string; n: unknown; value: unknown }[]>`
        SELECT "name", COUNT(*) AS n, COALESCE(SUM("value"), 0) AS value
        FROM "TrackingEvent"
        WHERE "category" = 'conversion' AND ${COUNTED_SQL} AND ${before}
        GROUP BY "name"`,
    visitsBy<object>(scope),
    visitsBy<object>(scope, 'before'),
    prisma.$queryRaw<{ role: string | null; n: unknown }[]>`
        SELECT "role", COUNT(*) AS n FROM "TrackingEvent"
        WHERE "name" = 'sign_up' AND "source" = 'SERVER' AND ${NOT_STAFF} AND ${now}
        GROUP BY "role" ORDER BY n DESC`,
    prisma.$queryRaw<{ day: string; name: string; n: unknown }[]>`
        SELECT ${DAY_SQL} AS day, "name", COUNT(*) AS n
        FROM "TrackingEvent"
        WHERE "category" = 'conversion' AND ${COUNTED_SQL} AND ${now}
        GROUP BY 1, 2`,
    prisma.$queryRaw<{ source: string; medium: string; n: unknown }[]>`
        SELECT ${SOURCE_SQL} AS source, ${MEDIUM_SQL} AS medium, COUNT(*) AS n
        FROM "TrackingEvent"
        WHERE "category" = 'conversion' AND ${COUNTED_SQL} AND "name" <> 'login' AND ${now}
        GROUP BY 1, 2`,
    visitsBy<{ source: string; medium: string }>(
      scope,
      'now',
      Prisma.sql`${VIEW_SOURCE} AS source, ${VIEW_MEDIUM} AS medium`,
      2
    ),
    prisma.$queryRaw<{ choice: string | null; n: unknown }[]>`${cookieChoicesSql(scope)}`,
    prisma.$queryRaw<{ device: string | null; n: unknown }[]>`
        SELECT "device", COUNT(*) AS n
        FROM "TrackingEvent"
        WHERE "category" = 'conversion' AND ${COUNTED_SQL} AND "name" <> 'login' AND ${now}
        GROUP BY 1`,
    visitsBy<{ device: string | null }>(scope, 'now', Prisma.sql`v."device" AS device`),
  ]);

  const byKey = new Map(counts.map((r) => [`${r.name}|${r.source}`, r]));
  const prevByName = new Map(previous.map((r) => [r.name, r]));
  const conversions: ConversionRow[] = CONVERSIONS.map((c) => {
    const own = byKey.get(`${c.name}|${c.source}`);
    const count = num(own?.n);
    const browserSeen =
      c.source === 'SERVER' && TRACKING_EVENTS[c.name].web !== false
        ? num(byKey.get(`${c.name}|WEB`)?.n)
        : null;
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

  const byDay = new Map<string, Record<string, number>>();
  for (const r of daily) {
    byDay.set(r.day, { ...byDay.get(r.day), [r.name]: num(r.n) });
  }

  const bySource = new Map<string, ConversionsOverview['topSources'][number]>();
  const sourceRow = ({ source, medium }: { source: string; medium: string }) => {
    const key = `${source}\u0000${medium}`;
    const row = bySource.get(key) ?? { source, medium, visits: 0, converting: 0, conversions: 0 };
    bySource.set(key, row);
    return row;
  };
  for (const r of sources) sourceRow(r).conversions = num(r.n);
  for (const r of sourceVisits) {
    Object.assign(sourceRow(r), { visits: num(r.visits), converting: num(r.converting) });
  }

  const byDevice = new Map<string, ConversionsOverview['devices'][number]>();
  const deviceRow = (name: string | null) => {
    const device = name ?? 'unknown';
    const row = byDevice.get(device) ?? { device, visits: 0, conversions: 0 };
    byDevice.set(device, row);
    return row;
  };
  for (const r of deviceVisits) deviceRow(r.device).visits = num(r.visits);
  for (const r of devices) deviceRow(r.device).conversions = num(r.n);

  const visits = num(visitsNow?.visits);
  return {
    from: scope.from.toISOString(),
    to: scope.to.toISOString(),
    visits,
    previousVisits: num(visitsBefore?.visits),
    visitors: num(visitsNow?.visitors),
    conversions,
    convertingVisits: num(visitsNow?.converting),
    conversionRate: rate(num(visitsNow?.converting), visits),
    revenue: conversions.find((c) => c.name === 'purchase')?.value ?? 0,
    previousRevenue: num(prevByName.get('purchase')?.value),
    signUpsByRole: signUps.map((r) => ({ role: r.role ?? 'UNKNOWN', count: num(r.n) })),
    daily: periodDays(scope).map((day) => ({ day, conversions: byDay.get(day) ?? {} })),
    topSources: [...bySource.values()]
      .sort((a, b) => b.conversions - a.conversions || b.visits - a.visits)
      .slice(0, 15),
    consent: consent.map((r) => ({ choice: r.choice ?? 'unknown', visits: num(r.n) })),
    devices: [...byDevice.values()].sort((a, b) => b.visits - a.visits),
  };
}

/** The page views of a period's visits (a visit can begin the day before or end the day after) */
const viewsAround = (from: Date, to: Date) =>
  Prisma.sql`"PageView" WHERE "createdAt" >= ${new Date(from.getTime() - DAY_MS)} AND "createdAt" < ${new Date(to.getTime() + DAY_MS)}`;

/**
 * The visits a funnel or form leaves out, as a CTE's query: those nobody made,
 * or a first step loses people who were never there (127 of the 158 visits to
 * the candidate sign-up page in the 30 days to 23 Dec 2026). None when every
 * visit is asked for.
 */
const leftOut = (scope: ConversionsScope, period: Period = 'now') =>
  scope.visits === 'all'
    ? Prisma.sql`SELECT "sessionId" FROM "PageView" WHERE FALSE`
    : idleVisits(...spanOf(scope, period));

// ═══════════════════════════════════════════════════════════════════════
// Funnels
// ═══════════════════════════════════════════════════════════════════════

export interface FunnelStepReport {
  key: string;
  label: string;
  optional: boolean;
  /** Everyone who got at least this far: `leftHere` + `skippedHere` + the next step's `journeys` */
  journeys: number;
  /** Of those that started */
  fromStart: number | null;
  /** Of those that got as far as the step before */
  fromPrevious: number | null;
  /** Got this far and no further */
  leftHere: number;
  /** Got this far and chose "Skip for now" (onboarding, which can be picked up again) */
  skippedHere: number;
  /** Those the step was shown to: fewer than `journeys` where some go straight past it */
  shownTo: number;
  /** Median seconds from the first step to being shown this one, for those who began at the first */
  medianSeconds: number | null;
}

export interface FunnelReport {
  id: string;
  label: string;
  description: string;
  /** Each person counted once over all their visits, not once a visit */
  byPerson: boolean;
  started: number;
  completed: number;
  completionRate: number | null;
  /** Visits left out: nobody made them (tracking/real-visits.ts) */
  idleVisits: number;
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
  /** The step most journeys left at, and how many had got there */
  biggestDrop: { step: string; left: number; of: number } | null;
}

/** What tells that a step was reached: its events, or its own name among the funnel's steps */
const namesOf = (s: FunnelStepDef): string[] => [s.event ?? s.key, ...(s.or ? [s.or] : [])];

/** Onboarding's "Skip for now": no step of its own, but not the same as leaving */
const SKIPPED = 'skipped';

/**
 * The journeys of these funnels, as CTEs ending in `j`: the step each began at
 * and how far it got (`begins`, `far`: their numbers), whether it chose "Skip
 * for now", and the device, source and stage it began with. A journey is a visit, or for
 * a funnel done once (`byPerson`) a person, whenever the visits are known to be
 * theirs.
 */
function journeysCte(funnels: FunnelDef[], scope: ConversionsScope, period: Period): Prisma.Sql {
  const where = filters(scope, period);
  const columns = Prisma.sql`"createdAt" AS shown_at, ${JOURNEY_SQL} AS visit, "userId", "device", ${SOURCE_SQL} AS src, "props"->>'stage' AS stage`;
  const stepFunnels = funnels.filter((f) => f.steps.some((s) => !s.event));
  const eventFunnels = funnels.filter((f) => f.steps.every((s) => s.event));
  const events = [
    ...(stepFunnels.length
      ? [
          Prisma.sql`SELECT "subject" AS funnel, "step" AS step, ${columns} FROM "TrackingEvent"
        WHERE "name" = 'funnel_step' AND "subject" IN (${Prisma.join(stepFunnels.map((f) => f.id))}) AND ${where}`,
        ]
      : []),
    // Steps that are events of their own: the browser's copies of them
    ...eventFunnels.map(
      (
        f
      ) => Prisma.sql`SELECT ${f.id}::text AS funnel, "name" AS step, ${columns} FROM "TrackingEvent"
        WHERE "source" = 'WEB' AND "name" IN (${Prisma.join(f.steps.flatMap(namesOf))}) AND ${where}`
    ),
  ];
  // Typed: untyped, Postgres took the numbers for text and put step "9" after step "13"
  const steps = funnels.flatMap((f) =>
    f.steps.flatMap((s, i) =>
      namesOf(s).map((name) => Prisma.sql`(${f.id}::text, ${name}::text, ${i}::int)`)
    )
  );
  const once = funnels.filter((f) => f.byPerson).map((f) => f.id);
  const visitOrPerson = once.length
    ? Prisma.sql`CASE WHEN e.funnel IN (${Prisma.join(once)}) THEN COALESCE(MAX(e."userId") OVER (PARTITION BY e.funnel, e.visit), e.visit) ELSE e.visit END`
    : Prisma.sql`e.visit`;
  return Prisma.sql`steps(funnel, step, no) AS (VALUES ${Prisma.join(steps)}),
      idle AS (${leftOut(scope, period)}),
      events AS (${Prisma.join(events, ' UNION ALL ')}),
      seen AS (
        SELECT e.funnel, ${visitOrPerson} AS who, e.shown_at, e."device", e.src, e.stage, s.no, e.step = ${SKIPPED} AS skipped
        FROM events e LEFT JOIN steps s ON s.funnel = e.funnel AND s.step = e.step
        WHERE e.visit NOT IN (SELECT "sessionId" FROM idle)
      ),
      j AS (
        SELECT funnel, who, MIN(no) AS begins, MAX(no) AS far, BOOL_OR(skipped) AS skipped,
               MIN(shown_at) AS began,
               (ARRAY_AGG("device" ORDER BY shown_at))[1] AS device,
               (ARRAY_AGG(src ORDER BY shown_at))[1] AS src, MAX(stage) AS stage
        FROM seen GROUP BY 1, 2 HAVING MAX(no) IS NOT NULL
      )`;
}

/**
 * What became of a funnel's journeys, step by step. Each step counts everyone
 * who got at least that far, so those there less those who stopped there are
 * the next step's, whatever was optional, hidden or answered on an earlier day.
 */
export function stepsReached(
  steps: number,
  journeys: { far: number; skipped: boolean; n: number }[]
): { here: number; left: number; skipped: number }[] {
  const out = Array.from({ length: steps }, () => ({ here: 0, left: 0, skipped: 0 }));
  for (const { far, skipped, n } of journeys) {
    for (let i = 0; i <= far; i++) out[i].here += n;
    if (far < steps - 1) out[far][skipped ? 'skipped' : 'left'] += n;
  }
  return out;
}

export async function funnelReport(
  scope: ConversionsScope,
  id: string
): Promise<FunnelReport | null> {
  const funnel = funnelById(id);
  if (!funnel) return null;
  const cte = journeysCte([funnel], scope, 'now');

  const [rows, shown, idle] = await Promise.all([
    prisma.$queryRaw<
      {
        far: unknown;
        skipped: boolean;
        device: string | null;
        src: string;
        stage: string | null;
        n: unknown;
      }[]
    >`
      WITH ${cte}
      SELECT far, skipped, device, src, stage, COUNT(*) AS n FROM j GROUP BY 1, 2, 3, 4, 5`,
    prisma.$queryRaw<{ no: unknown; n: unknown; median_s: unknown }[]>`
      WITH ${cte}
      SELECT x.no, COUNT(*) AS n,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (x.first_at - j.began)))
               FILTER (WHERE j.begins = 0) AS median_s
      FROM (SELECT who, no, MIN(shown_at) AS first_at FROM seen WHERE no IS NOT NULL GROUP BY 1, 2) x
      JOIN j USING (who)
      GROUP BY 1`,
    prisma.$queryRaw<{ n: unknown }[]>`
      WITH ${cte}
      SELECT COUNT(DISTINCT visit) AS n FROM events WHERE visit IN (SELECT "sessionId" FROM idle)`,
  ]);

  const journeys = rows.map((r) => ({ ...r, far: num(r.far), n: num(r.n) }));
  const last = funnel.steps.length - 1;
  const reached = stepsReached(funnel.steps.length, journeys);
  const started = reached[0].here;
  const completed = reached[last].here;
  const shownAt = new Map(shown.map((r) => [num(r.no), r]));

  const split = (keyOf: (r: (typeof journeys)[number]) => string) => {
    const out = new Map<string, { started: number; completed: number }>();
    for (const r of journeys) {
      const row = out.get(keyOf(r)) ?? { started: 0, completed: 0 };
      row.started += r.n;
      if (r.far === last) row.completed += r.n;
      out.set(keyOf(r), row);
    }
    return [...out.entries()].sort((a, b) => b[1].started - a[1].started);
  };

  return {
    id: funnel.id,
    label: funnel.label,
    description: funnel.description,
    byPerson: Boolean(funnel.byPerson),
    started,
    completed,
    completionRate: rate(completed, started),
    idleVisits: num(idle[0]?.n),
    steps: funnel.steps.map((s, i) => {
      const seen = shownAt.get(i);
      return {
        key: s.key,
        label: s.label,
        optional: Boolean(s.optional),
        journeys: reached[i].here,
        fromStart: rate(reached[i].here, started),
        fromPrevious: i === 0 ? null : rate(reached[i].here, reached[i - 1].here),
        leftHere: reached[i].left,
        skippedHere: reached[i].skipped,
        shownTo: num(seen?.n),
        medianSeconds:
          seen?.median_s === null || seen?.median_s === undefined
            ? null
            : Math.round(num(seen.median_s)),
      };
    }),
    byDevice: split((r) => r.device ?? 'unknown').map(([device, v]) => ({ device, ...v })),
    bySource: split((r) => r.src)
      .map(([source, v]) => ({ source, ...v }))
      .slice(0, 12),
    // Only a funnel whose steps carry a stage has this breakdown
    byStage: journeys.some((r) => r.stage)
      ? split((r) => r.stage ?? 'not chosen').map(([stage, v]) => ({ stage, ...v }))
      : [],
  };
}

/** Every funnel's start, finish and the step most leave at, with the period before for comparison */
export async function funnelSummaries(scope: ConversionsScope): Promise<FunnelSummary[]> {
  const read = (period: Period) =>
    prisma.$queryRaw<{ funnel: string; far: unknown; skipped: boolean; n: unknown }[]>`
      WITH ${journeysCte(FUNNELS, scope, period)}
      SELECT funnel, far, skipped, COUNT(*) AS n FROM j GROUP BY 1, 2, 3`;
  const [now, before] = await Promise.all([read('now'), read('before')]);
  const reachedBy = (rows: Awaited<ReturnType<typeof read>>, f: FunnelDef) =>
    stepsReached(
      f.steps.length,
      rows
        .filter((r) => r.funnel === f.id)
        .map((r) => ({ far: num(r.far), skipped: r.skipped, n: num(r.n) }))
    );

  return FUNNELS.map((f) => {
    const steps = reachedBy(now, f);
    const earlier = reachedBy(before, f);
    const last = f.steps.length - 1;
    const worst = steps.reduce((most, s, i) => (s.left > steps[most].left ? i : most), 0);
    return {
      id: f.id,
      label: f.label,
      started: steps[0].here,
      completed: steps[last].here,
      completionRate: rate(steps[last].here, steps[0].here),
      previousRate: rate(earlier[last].here, earlier[0].here),
      biggestDrop: steps[worst].left
        ? { step: f.steps[worst].label, left: steps[worst].left, of: steps[worst].here }
        : null,
    };
  });
}

// ═══════════════════════════════════════════════════════════════════════
// Forms
// ═══════════════════════════════════════════════════════════════════════

export interface FormReport {
  form: string;
  label: string;
  /** Visits that typed, picked or sent something: `successes` + `abandons` */
  starts: number;
  /** Of those, the visits it went through in */
  successes: number;
  /** Of those, the visits it didn't */
  abandons: number;
  /** Of `abandons`: left after at least one error */
  leftAfterError: number;
  /** Of `abandons`: onboarding put off with "Skip for now" */
  skipped: number;
  /** Times the page's checks or the server said no */
  errors: number;
  /** Went through, of started */
  completionRate: number | null;
  /** Median seconds from the first field to sending */
  medianSecondsToSubmit: number | null;
  topErrors: { code: string; count: number }[];
  /** The field people were on when they left */
  topAbandonFields: { field: string; count: number }[];
}

/**
 * Each form's visits, once each, as CTEs ending in `v`. A form is started by
 * typing, picking or sending something (`how`, from 24 Dec 2026). Until then a
 * page that put the cursor in its first box "started" it, so an older start
 * counts only when the visit clicked something.
 */
function formsCte(scope: ConversionsScope): Prisma.Sql {
  return Prisma.sql`idle AS (${leftOut(scope)}),
      clicked AS (SELECT "sessionId" FROM ${viewsAround(scope.from, scope.to)} GROUP BY 1 HAVING SUM("clicks") > 0),
      f AS (
        SELECT "subject" AS form, ${JOURNEY_SQL} AS visit,
               BOOL_OR("name" = 'form_success' AND COALESCE("props"->>'skipped', 'false') <> 'true') AS ok,
               BOOL_OR("name" = 'form_success' AND COALESCE("props"->>'skipped', 'false') = 'true') AS skipped,
               BOOL_OR("name" IN ('form_submit', 'form_error', 'form_success') OR "props"->>'how' IS NOT NULL) AS acted,
               COUNT(*) FILTER (WHERE "name" = 'form_error') AS errors,
               (ARRAY_AGG("props"->>'lastField' ORDER BY "createdAt" DESC) FILTER (WHERE "name" = 'form_abandon'))[1] AS field
        FROM "TrackingEvent"
        WHERE "category" = 'form' AND "subject" IS NOT NULL AND ${filters(scope, 'now')}
        GROUP BY 1, 2
      ),
      v AS (
        SELECT * FROM f
        WHERE visit NOT IN (SELECT "sessionId" FROM idle)
          AND (acted OR visit IN (SELECT "sessionId" FROM clicked))
      )`;
}

/** A form's name for the reports; one the catalog doesn't name, by its id's words */
function formLabelOf(form: string): string {
  const words = form.replace(/[^A-Za-z0-9]+/g, ' ').trim();
  return FORM_LABELS[form] ?? words.charAt(0).toUpperCase() + words.slice(1);
}

export async function formsReport(scope: ConversionsScope): Promise<FormReport[]> {
  const now = filters(scope, 'now');
  const cte = formsCte(scope);
  const [visits, errors, fields, timing] = await Promise.all([
    prisma.$queryRaw<
      {
        form: string;
        started: unknown;
        ok: unknown;
        after_error: unknown;
        skipped: unknown;
        errors: unknown;
      }[]
    >`
      WITH ${cte}
      SELECT form, COUNT(*) AS started, COUNT(*) FILTER (WHERE ok) AS ok,
             COUNT(*) FILTER (WHERE NOT ok AND errors > 0) AS after_error,
             COUNT(*) FILTER (WHERE NOT ok AND skipped) AS skipped, SUM(errors) AS errors
      FROM v GROUP BY 1`,
    prisma.$queryRaw<{ form: string; code: string | null; n: unknown }[]>`
      WITH ${cte}
      SELECT form, "props"->>'code' AS code, COUNT(*) AS n
      FROM "TrackingEvent" JOIN v ON v.form = "subject" AND v.visit = ${JOURNEY_SQL}
      WHERE "name" = 'form_error' AND ${now}
      GROUP BY 1, 2 ORDER BY n DESC LIMIT 300`,
    prisma.$queryRaw<{ form: string; field: string | null; n: unknown }[]>`
      WITH ${cte}
      SELECT form, field, COUNT(*) AS n FROM v WHERE NOT ok AND NOT skipped
      GROUP BY 1, 2 ORDER BY n DESC LIMIT 300`,
    prisma.$queryRaw<{ form: string; median_s: unknown }[]>`
      SELECT "subject" AS form,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY ("props"->>'ms')::numeric / 1000) AS median_s
      FROM "TrackingEvent"
      WHERE "name" = 'form_submit' AND "subject" IS NOT NULL AND ${now}
        AND "props"->>'ms' ~ '^[0-9]{1,9}$'
      GROUP BY 1`,
  ]);

  const seconds = new Map(timing.map((r) => [r.form, r.median_s]));
  return visits
    .map((r): FormReport => {
      const starts = num(r.started);
      const successes = num(r.ok);
      const median = seconds.get(r.form);
      return {
        form: r.form,
        label: formLabelOf(r.form),
        starts,
        successes,
        abandons: starts - successes,
        leftAfterError: num(r.after_error),
        skipped: num(r.skipped),
        errors: num(r.errors),
        completionRate: rate(successes, starts),
        medianSecondsToSubmit:
          median === null || median === undefined ? null : Math.round(num(median)),
        topErrors: errors
          .filter((e) => e.form === r.form)
          .slice(0, 5)
          .map((e) => ({ code: e.code ?? 'UNKNOWN', count: num(e.n) })),
        topAbandonFields: fields
          .filter((e) => e.form === r.form)
          .slice(0, 5)
          .map((e) => ({ field: e.field ?? '', count: num(e.n) })),
      };
    })
    .sort((a, b) => b.starts - a.starts || a.label.localeCompare(b.label));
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
  /** The latest events, staff's own among them, without who sent them */
  recent: {
    at: string;
    name: string;
    label: string;
    byStaff: boolean;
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
  const now = realEvents(scope, 'now');
  const before = realEvents(scope, 'before');
  const named = scope.name ? Prisma.sql` AND "name" = ${scope.name}` : Prisma.empty;
  const [totals, previous, series, recent] = await Promise.all([
    prisma.$queryRaw<{ name: string; category: string; source: string; n: unknown }[]>`
      SELECT "name", "category", "source", COUNT(*) AS n FROM "TrackingEvent"
      WHERE ${now} AND ${NOT_STAFF} GROUP BY 1, 2, 3 ORDER BY n DESC`,
    prisma.$queryRaw<{ name: string; source: string; n: unknown }[]>`
      SELECT "name", "source", COUNT(*) AS n FROM "TrackingEvent"
      WHERE ${before} AND ${NOT_STAFF} GROUP BY 1, 2`,
    scope.name
      ? prisma.$queryRaw<{ day: string; source: string; n: unknown }[]>`
          SELECT ${DAY_SQL} AS day, "source", COUNT(*) AS n
          FROM "TrackingEvent" WHERE ${now} AND ${NOT_STAFF}${named}
          GROUP BY 1, 2`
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
        by_staff: boolean;
      }[]
    >`
      SELECT "createdAt", "name", "subject", "step", "source", "role", "device",
             ${SOURCE_SQL} AS traffic, "path", "value", NOT ${NOT_STAFF} AS by_staff
      FROM "TrackingEvent" WHERE ${now}${named}
      ORDER BY "createdAt" DESC LIMIT 100`,
  ]);

  const prev = new Map(previous.map((r) => [`${r.name}|${r.source}`, num(r.n)]));
  // Every day of the period, so a day without the event shows as none
  const on = (day: string, server: boolean) =>
    num(series?.find((r) => r.day === day && (r.source === 'SERVER') === server)?.n);

  return {
    totals: totals.map((r) => ({
      name: r.name,
      label: TRACKING_EVENTS[r.name]?.label ?? r.name,
      category: r.category,
      source: r.source,
      count: num(r.n),
      previous: prev.get(`${r.name}|${r.source}`) ?? 0,
    })),
    series: series?.length
      ? periodDays(scope).map((day) => ({ day, web: on(day, false), server: on(day, true) }))
      : null,
    recent: recent.map((r) => ({
      at: r.createdAt.toISOString(),
      name: r.name,
      label: TRACKING_EVENTS[r.name]?.label ?? r.name,
      byStaff: r.by_staff,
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
  /** Visits that converted. One visit can make several conversions */
  converting: number;
  conversions: Record<string, number>;
  total: number;
  revenue: number;
}

export interface AttributionReport {
  conversions: { name: string; label: string }[];
  sources: AttributionRow[];
  campaigns: AttributionRow[];
  landingPages: AttributionRow[];
  /** Visits from ads, by the click tag they arrived with (tracking/click-ids.ts isAdClick) */
  paidClicks: { type: string; visits: number; conversions: number }[];
}

const ATTRIBUTED = CONVERSIONS.filter((c) => c.name !== 'login');

/** One way to group them, over the events and over the page views (aliased v) */
type Grouping = { events: Prisma.Sql; views: Prisma.Sql };

async function attributionBy(
  scope: ConversionsScope,
  by: Grouping,
  limit: number
): Promise<AttributionRow[]> {
  const [conversions, visits] = await Promise.all([
    prisma.$queryRaw<{ key: string | null; name: string; n: unknown; value: unknown }[]>`
    SELECT ${by.events} AS key, "name", COUNT(*) AS n, COALESCE(SUM("value"), 0) AS value
    FROM "TrackingEvent"
    WHERE "category" = 'conversion' AND ${COUNTED_SQL} AND "name" <> 'login' AND ${realEvents(scope)}
    GROUP BY 1, 2`,
    visitsBy<{ key: string | null }>(scope, 'now', Prisma.sql`${by.views} AS key`),
  ]);
  const out = new Map<string, AttributionRow>();
  const rowOf = (name: string | null) => {
    const key = name ?? '(not set)';
    const row = out.get(key) ?? {
      key,
      visits: 0,
      converting: 0,
      conversions: {},
      total: 0,
      revenue: 0,
    };
    out.set(key, row);
    return row;
  };
  for (const r of visits) {
    Object.assign(rowOf(r.key), { visits: num(r.visits), converting: num(r.converting) });
  }
  for (const r of conversions) {
    const row = rowOf(r.key);
    row.conversions[r.name] = num(r.n);
    row.total += num(r.n);
    if (r.name === 'purchase') row.revenue += num(r.value);
  }
  return [...out.values()].sort((a, b) => b.total - a.total || b.visits - a.visits).slice(0, limit);
}

export async function attributionReport(scope: ConversionsScope): Promise<AttributionReport> {
  const [sources, campaigns, landingPages, adVisits, adConversions] = await Promise.all([
    attributionBy(
      scope,
      {
        events: Prisma.sql`${SOURCE_SQL} || ' / ' || ${MEDIUM_SQL}`,
        views: Prisma.sql`${VIEW_SOURCE} || ' / ' || ${VIEW_MEDIUM}`,
      },
      30
    ),
    attributionBy(
      scope,
      { events: Prisma.sql`"utmCampaign"`, views: Prisma.sql`v."utmCampaign"` },
      30
    ),
    attributionBy(
      scope,
      { events: Prisma.sql`"landingPath"`, views: Prisma.sql`v."landingPath"` },
      30
    ),
    prisma.$queryRaw<{ type: string; n: unknown }[]>`
      SELECT v."clickIdType" AS type, COUNT(DISTINCT v."sessionId") AS n
      FROM "PageView" v
      WHERE v."clickIdType" IS NOT NULL AND ${adClickSql('v')} AND ${viewFilters(scope)}
      GROUP BY 1`,
    prisma.$queryRaw<{ type: string; n: unknown }[]>`
      SELECT "clickIdType" AS type, COUNT(*) AS n
      FROM "TrackingEvent"
      WHERE "clickIdType" IS NOT NULL AND ${adClickSql()} AND "category" = 'conversion'
        AND ${COUNTED_SQL} AND "name" <> 'login' AND ${realEvents(scope)}
      GROUP BY 1`,
  ]);
  const count = (rows: { type: string; n: unknown }[], type: string) =>
    num(rows.find((r) => r.type === type)?.n);
  return {
    conversions: ATTRIBUTED.map((c) => ({ name: c.name, label: c.label })),
    sources,
    campaigns: campaigns.filter((c) => c.key !== '(not set)'),
    landingPages,
    paidClicks: [...new Set([...adVisits, ...adConversions].map((r) => r.type))]
      .map((type) => ({
        type,
        visits: count(adVisits, type),
        conversions: count(adConversions, type),
      }))
      .sort((a, b) => b.visits - a.visits),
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
  const now = realEvents(scope);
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
