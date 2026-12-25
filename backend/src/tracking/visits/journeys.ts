/**
 * Journeys (visitor analytics, 16 Nov 2026): the paths visits take through
 * the site, step by step: the commonest paths and how many of them convert,
 * the flow from step to step (a Sankey diagram), which kind of page leads to
 * which (a matrix), how far visits go and how long each step takes, where
 * they end, and the paths to each conversion: where those visits began, the
 * page they converted from, how many pages and how long it took.
 *
 * A step is a page view, named by its kind of page (`level` type) or its
 * kind of address (`level` route).
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { CONVERSIONS } from '../catalog';
import { DEPTH_LABELS, depthBucketSql } from './landing';
import { TIME_BUCKET_LABELS, timeBucketSql } from './pages';
import {
  convertedCte,
  num,
  numOrNull,
  rate,
  sessionConversionsSql,
  viewFilters,
  type VisitsScope,
} from './sql';

type Raw = Record<string, unknown>;

/** Steps the flow and the paths look at */
const MAX_STEPS = 5;
/** Kinds of step shown per column of the flow (the rest fold into "Other") */
const NODES_PER_STEP = 7;
export const LEFT = 'Left the site';
export const OTHER = 'Other';

export interface SankeyNode {
  id: string;
  step: number;
  label: string;
  sessions: number;
}
export interface SankeyLink {
  source: string;
  target: string;
  sessions: number;
}

export interface JourneysReport {
  level: 'type' | 'route';
  sessions: number;
  paths: Array<{
    steps: string[];
    sessions: number;
    converting: number;
    conversionRate: number | null;
    avgActiveMs: number | null;
  }>;
  flow: { nodes: SankeyNode[]; links: SankeyLink[] };
  /** From a kind of page to the next (or to leaving), every pair seen */
  transitions: Array<{ from: string; to: string; views: number }>;
  /** Visits reaching each step, and the time on that step */
  steps: Array<{ step: number; sessions: number; avgActiveMs: number | null; leftHere: number }>;
  depth: Array<{ bucket: string; sessions: number }>;
  time: Array<{ bucket: string; sessions: number }>;
  /** Where visits end: the last page, with how many visits ended there */
  ends: Array<{ key: string; sessions: number; views: number; exitRate: number | null }>;
  /** Time from the first page to the visit's first conversion */
  timeToConvert: Array<{ bucket: string; sessions: number }>;
  conversions: Array<{
    name: string;
    label: string;
    sessions: number;
    avgPages: number | null;
    medianMs: number | null;
    landings: Array<{ key: string; sessions: number }>;
    lastPages: Array<{ key: string; sessions: number }>;
    channels: Array<{ key: string; sessions: number }>;
  }>;
}

/**
 * The flow from the visits' first steps: a column per step, the commonest
 * kinds of step in each (the rest folded into Other), and a "left" end for
 * the visits that stopped there. Ids carry the step, so the graph has no loops.
 */
export function buildFlow(
  paths: Array<{ steps: string[]; sessions: number }>,
  maxSteps = MAX_STEPS,
  perStep = NODES_PER_STEP
): { nodes: SankeyNode[]; links: SankeyLink[] } {
  const keep: Array<Set<string>> = [];
  for (let i = 0; i < maxSteps; i++) {
    const count = new Map<string, number>();
    for (const p of paths) {
      const label = p.steps[i];
      if (label !== undefined) count.set(label, (count.get(label) ?? 0) + p.sessions);
    }
    keep.push(
      new Set(
        [...count.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, perStep)
          .map(([l]) => l)
      )
    );
  }
  const nodeOf = (i: number, label: string) => {
    const shown = label === LEFT || keep[i]?.has(label) ? label : OTHER;
    return { id: `${i + 1}:${shown}`, step: i + 1, label: shown };
  };
  const nodes = new Map<string, SankeyNode>();
  const links = new Map<string, SankeyLink>();
  const addNode = (n: { id: string; step: number; label: string }, sessions: number) => {
    const node = nodes.get(n.id) ?? { ...n, sessions: 0 };
    node.sessions += sessions;
    nodes.set(n.id, node);
  };
  for (const p of paths) {
    const steps = p.steps.slice(0, maxSteps);
    for (let i = 0; i < steps.length; i++) {
      const from = nodeOf(i, steps[i]);
      addNode(from, p.sessions);
      const isLast = i === steps.length - 1;
      // A visit that stopped before the last column goes to "left" in the next one
      const endedHere = isLast && p.steps.length === steps.length && i < maxSteps - 1;
      if (isLast && !endedHere) continue;
      const to = endedHere ? nodeOf(i + 1, LEFT) : nodeOf(i + 1, steps[i + 1]);
      if (endedHere) addNode(to, p.sessions);
      const id = `${from.id}\u0000${to.id}`;
      const link = links.get(id) ?? { source: from.id, target: to.id, sessions: 0 };
      link.sessions += p.sessions;
      links.set(id, link);
    }
  }
  return {
    nodes: [...nodes.values()].sort((a, b) => a.step - b.step || b.sessions - a.sessions),
    links: [...links.values()].sort((a, b) => b.sessions - a.sessions),
  };
}

// Upper bounds, compared only in JS (the findIndex below). Never pass the last
// one into SQL: a MAX_SAFE_INTEGER bound there overflows int4, which 500'd this
// report on 16 Nov 2026 until the shared bucket SQL (landing.ts, pages.ts) changed.
const TO_CONVERT: Array<[string, number]> = [
  ['Under 1 min', 60_000],
  ['1–5 min', 300_000],
  ['5–15 min', 900_000],
  ['15–60 min', 3_600_000],
  ['1–24 hours', 86_400_000],
  ['1 day +', Number.MAX_SAFE_INTEGER],
];

export async function journeysReport(scope: VisitsScope): Promise<JourneysReport> {
  const label = scope.level === 'route' ? Prisma.sql`v."route"` : Prisma.sql`v."pageType"`;
  const order = Prisma.sql`ORDER BY v."seq", v."createdAt"`;
  // Every part counts the same visits: those that began in the period
  const began = Prisma.sql`${viewFilters(scope)} AND v."sessionId" IN (
        SELECT v."sessionId" FROM "PageView" v WHERE ${viewFilters(scope)} AND v."entry"
      )`;
  const sessions = Prisma.sql`s AS (
    SELECT v."sessionId",
           (ARRAY_AGG(${label} ${order}))[1:${Prisma.raw(String(MAX_STEPS + 1))}] AS steps,
           COUNT(*)::int AS views,
           SUM(v."activeMs")::bigint AS active,
           MIN(v."createdAt") AS "firstAt"
    FROM "PageView" v
    WHERE ${viewFilters(scope)}
    GROUP BY v."sessionId"
    HAVING BOOL_OR(v."entry")
  )`;

  const [
    pathRows,
    transitions,
    stepRows,
    depthRows,
    timeRows,
    endRows,
    convertRows,
    conversionRows,
  ] = await Promise.all([
    prisma.$queryRaw<Raw[]>`
        WITH ${convertedCte(scope)}, ${sessions}
        SELECT s.steps, COUNT(*)::int AS sessions, COUNT(cs."sessionId")::int AS converting,
               AVG(s.active)::float AS active
        FROM s LEFT JOIN cs ON cs."sessionId" = s."sessionId"
        GROUP BY s.steps ORDER BY sessions DESC LIMIT 3000`,
    prisma.$queryRaw<Raw[]>`
        WITH t AS (
          SELECT ${label} AS "from",
                 LEAD(${label}) OVER (PARTITION BY v."sessionId" ${order}) AS "to"
          FROM "PageView" v WHERE ${began}
        )
        SELECT t."from", COALESCE(t."to", ${LEFT}) AS "to", COUNT(*)::int AS views
        FROM t GROUP BY 1, 2`,
    prisma.$queryRaw<Raw[]>`
        WITH ranked AS (
          SELECT v."sessionId", v."activeMs",
                 ROW_NUMBER() OVER (PARTITION BY v."sessionId" ${order}) AS step,
                 COUNT(*) OVER (PARTITION BY v."sessionId") AS total
          FROM "PageView" v WHERE ${began}
        )
        SELECT LEAST(step, 11) AS step, COUNT(DISTINCT "sessionId")::int AS sessions,
               AVG("activeMs")::float AS active,
               COUNT(*) FILTER (WHERE step = total)::int AS "leftHere"
        FROM ranked GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw<Raw[]>`
        WITH ${sessions}
        SELECT ${depthBucketSql(Prisma.sql`s.views`)} AS bucket, COUNT(*)::int AS sessions
        FROM s GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
        WITH ${sessions}
        SELECT ${timeBucketSql(Prisma.sql`s.active`)} AS bucket, COUNT(*)::int AS sessions
        FROM s GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
        WITH last AS (
          SELECT DISTINCT ON (v."sessionId") v."sessionId", ${label} AS key
          FROM "PageView" v WHERE ${began}
          ORDER BY v."sessionId", v."seq" DESC, v."createdAt" DESC
        ),
        seen AS (
          SELECT ${label} AS key, COUNT(*)::int AS views
          FROM "PageView" v WHERE ${began} GROUP BY 1
        )
        SELECT last.key, COUNT(*)::int AS sessions, MAX(seen.views) AS views
        FROM last JOIN seen ON seen.key = last.key
        GROUP BY 1 ORDER BY sessions DESC LIMIT 20`,
    prisma.$queryRaw<Raw[]>`
        WITH ${convertedCte(scope)}, ${sessions}
        SELECT EXTRACT(EPOCH FROM (cs.first - s."firstAt")) * 1000 AS ms
        FROM s JOIN cs ON cs."sessionId" = s."sessionId"
        WHERE cs.first >= s."firstAt"`,
    // Per conversion: the visits' landing, the page it was made from, the pages before, the time it took
    prisma.$queryRaw<Raw[]>`
        WITH c AS (${sessionConversionsSql(scope, 'now', { signIn: true })}),
        before AS (
          SELECT c."name", c."sessionId", c."at",
                 COUNT(v.*)::int AS pages,
                 MIN(v."createdAt") AS "firstAt",
                 (ARRAY_AGG(${label} ${order}))[1] AS landing,
                 (ARRAY_AGG(${label} ORDER BY v."seq" DESC, v."createdAt" DESC))[1] AS "lastPage",
                 (ARRAY_AGG(v."channel" ${order}))[1] AS channel
          FROM c JOIN "PageView" v ON v."sessionId" = c."sessionId" AND v."createdAt" <= c."at"
          WHERE ${viewFilters(scope)}
          GROUP BY c."name", c."sessionId", c."at"
        )
        SELECT "name", landing, "lastPage", channel, pages,
               EXTRACT(EPOCH FROM ("at" - "firstAt")) * 1000 AS ms
        FROM before`,
  ]);

  const paths = pathRows.map((r) => {
    const all = ((r.steps as string[] | null) ?? []).map((x) => String(x ?? 'other'));
    return {
      all,
      steps: all.slice(0, MAX_STEPS),
      sessions: num(r.sessions),
      converting: num(r.converting),
      active: numOrNull(r.active),
    };
  });
  const totalSessions = paths.reduce((sum, p) => sum + p.sessions, 0);

  // The commonest paths, as far as their first five steps
  const grouped = new Map<
    string,
    { steps: string[]; sessions: number; converting: number; activeSum: number }
  >();
  for (const p of paths) {
    const k = p.steps.join('\u0000');
    const g = grouped.get(k) ?? { steps: p.steps, sessions: 0, converting: 0, activeSum: 0 };
    g.sessions += p.sessions;
    g.converting += p.converting;
    g.activeSum += (p.active ?? 0) * p.sessions;
    grouped.set(k, g);
  }

  // Time to convert as buckets
  const toConvert = TO_CONVERT.map(([bucket]) => ({ bucket, sessions: 0 }));
  for (const r of convertRows) {
    const ms = num(r.ms);
    const i = TO_CONVERT.findIndex(([, to]) => ms < to);
    toConvert[i === -1 ? toConvert.length - 1 : i].sessions += 1;
  }

  // Per conversion
  const labels = new Map(CONVERSIONS.map((c) => [c.name, c.label]));
  const perName = new Map<
    string,
    {
      sessions: number;
      pages: number;
      times: number[];
      landings: Map<string, number>;
      lastPages: Map<string, number>;
      channels: Map<string, number>;
    }
  >();
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const r of conversionRows) {
    const name = String(r.name);
    const p = perName.get(name) ?? {
      sessions: 0,
      pages: 0,
      times: [] as number[],
      landings: new Map<string, number>(),
      lastPages: new Map<string, number>(),
      channels: new Map<string, number>(),
    };
    p.sessions += 1;
    p.pages += num(r.pages);
    p.times.push(Math.max(0, num(r.ms)));
    bump(p.landings, String(r.landing ?? 'other'));
    bump(p.lastPages, String(r.lastPage ?? 'other'));
    bump(p.channels, String(r.channel ?? 'Direct'));
    perName.set(name, p);
  }
  const top = (m: Map<string, number>, n = 6) =>
    [...m.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([key, sessions]) => ({ key, sessions }));
  const median = (xs: number[]) => {
    if (!xs.length) return null;
    const s = [...xs].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  };

  const depthBy = new Map(depthRows.map((r) => [String(r.bucket), num(r.sessions)]));
  const timeBy = new Map(timeRows.map((r) => [String(r.bucket), num(r.sessions)]));

  return {
    level: scope.level,
    sessions: totalSessions,
    paths: [...grouped.values()]
      .sort((a, b) => b.sessions - a.sessions)
      .slice(0, 25)
      .map((g) => ({
        steps: g.steps,
        sessions: g.sessions,
        converting: g.converting,
        conversionRate: rate(g.converting, g.sessions),
        avgActiveMs: g.sessions ? g.activeSum / g.sessions : null,
      })),
    flow: buildFlow(paths.map((p) => ({ steps: p.all, sessions: p.sessions }))),
    transitions: transitions.map((r) => ({
      from: String(r.from ?? 'other'),
      to: String(r.to ?? LEFT),
      views: num(r.views),
    })),
    steps: stepRows.map((r) => ({
      step: num(r.step),
      sessions: num(r.sessions),
      avgActiveMs: numOrNull(r.active),
      leftHere: num(r.leftHere),
    })),
    depth: DEPTH_LABELS.map((bucket) => ({ bucket, sessions: depthBy.get(bucket) ?? 0 })),
    time: TIME_BUCKET_LABELS.map((bucket) => ({ bucket, sessions: timeBy.get(bucket) ?? 0 })),
    ends: endRows.map((r) => ({
      key: String(r.key),
      sessions: num(r.sessions),
      views: num(r.views),
      exitRate: rate(num(r.sessions), num(r.views)),
    })),
    timeToConvert: toConvert,
    conversions: [...perName.entries()]
      .sort((a, b) => b[1].sessions - a[1].sessions)
      .map(([name, p]) => ({
        name,
        label: labels.get(name) ?? name,
        sessions: p.sessions,
        avgPages: rate(p.pages, p.sessions),
        medianMs: median(p.times),
        landings: top(p.landings),
        lastPages: top(p.lastPages),
        channels: top(p.channels),
      })),
  };
}
