/**
 * The super-admin AI agents dashboard's reports (11 Dec 2026): what AI agents
 * asked of the website's agent features over a period, against the period
 * before. That's search (/.well-known/search and the MCP search tool), pages
 * as Markdown (Accept: text/markdown, .md addresses, the MCP read_page tool),
 * MCP calls and the discovery files. Read from the AgentEvent rows the
 * website records (ingest.ts); read-only SQL over "AgentEvent" e. Hours and
 * days are India's (IST, which has no summer time).
 *
 * Token savings are Cloudflare's estimate for its Markdown for Agents: a
 * token is about four bytes, of the page's HTML and of its Markdown.
 */
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import {
  AGENT_CHANNELS,
  AGENT_KINDS,
  FAILED_OUTCOMES,
  SERVED_MARKDOWN,
  type AgentChannel,
} from './catalog';

export const TZ = 'Asia/Kolkata';
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** IST is UTC+5:30 all year */
const IST_OFFSET_MS = 5.5 * HOUR_MS;
/** A period up to this long is shown by the hour, a longer one by the day */
const HOURLY_UP_TO_MS = 2 * DAY_MS;
/** The events export: at most this many rows */
export const EXPORT_MAX_ROWS = 10_000;

// ═══════════════════════════════════════════════════════════════════════
// What is asked
// ═══════════════════════════════════════════════════════════════════════

const blank = (v: unknown) => (v === '' || v === null || v === 'all' ? undefined : v);
const instant = z.preprocess(
  blank,
  z
    .string()
    .max(40)
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Not a date')
    .optional()
);
const text = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() || undefined : blank(v)),
    z.string().max(max).optional()
  );

/** The events list's orders: newest first unless asked */
export const EVENT_SORTS = ['-at', 'at', '-durationMs', 'durationMs', '-status', 'status'] as const;

export const agentTrafficQuerySchema = z.object({
  from: instant,
  to: instant,
  /** One agent, by the name the website gave it */
  agent: text(48),
  /** One kind of agent */
  kind: z.preprocess(blank, z.enum(AGENT_KINDS).optional()),
  /** The events list: one channel, one outcome, one door, and a text in what was asked */
  channel: z.preprocess(blank, z.enum(AGENT_CHANNELS).optional()),
  outcome: z.preprocess(
    blank,
    z
      .string()
      .regex(/^[a-z][a-z0-9_]{0,31}$/)
      .optional()
  ),
  door: text(32),
  q: text(100),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
  limit: z.coerce.number().int().min(10).max(200).optional(),
  sort: z.preprocess(blank, z.enum(EVENT_SORTS).optional()),
});
export type AgentTrafficQuery = z.infer<typeof agentTrafficQuerySchema>;

export interface AgentTrafficScope {
  from: Date;
  to: Date;
  prevFrom: Date;
  prevTo: Date;
  bucket: 'hour' | 'day';
  agent: string | null;
  kind: string | null;
  channel: AgentChannel | null;
  outcome: string | null;
  door: string | null;
  q: string | null;
  page: number;
  limit: number;
  sort: (typeof EVENT_SORTS)[number];
}

/** The period (the last 7 days unless asked; at least an hour, at most 400 days) and the filters */
export function agentTrafficScopeOf(q: AgentTrafficQuery, now = new Date()): AgentTrafficScope {
  const to = q.to ? new Date(q.to) : now;
  const from = q.from ? new Date(q.from) : new Date(to.getTime() - 7 * DAY_MS);
  const [earlier, b] = from <= to ? [from, to] : [to, from];
  let a = earlier;
  if (b.getTime() - a.getTime() > 400 * DAY_MS) a = new Date(b.getTime() - 400 * DAY_MS);
  if (b.getTime() - a.getTime() < HOUR_MS) a = new Date(b.getTime() - HOUR_MS);
  const length = b.getTime() - a.getTime();
  return {
    from: a,
    to: b,
    prevFrom: new Date(a.getTime() - length),
    prevTo: a,
    bucket: length <= HOURLY_UP_TO_MS ? 'hour' : 'day',
    agent: q.agent ?? null,
    kind: q.kind ?? null,
    channel: q.channel ?? null,
    outcome: q.outcome ?? null,
    door: q.door ?? null,
    q: q.q ?? null,
    page: q.page ?? 1,
    limit: q.limit ?? 50,
    sort: q.sort ?? '-at',
  };
}

// ═══════════════════════════════════════════════════════════════════════
// SQL pieces
// ═══════════════════════════════════════════════════════════════════════

type Period = 'now' | 'before';

/** The period and the agent filters (and a channel), over events aliased e */
export function eventFilter(
  scope: AgentTrafficScope,
  period: Period = 'now',
  channel?: AgentChannel
): Prisma.Sql {
  const [from, to] = period === 'now' ? [scope.from, scope.to] : [scope.prevFrom, scope.prevTo];
  const parts: Prisma.Sql[] = [Prisma.sql`e."at" >= ${from} AND e."at" < ${to}`];
  if (channel) parts.push(Prisma.sql`e."channel" = ${channel}`);
  if (scope.agent) parts.push(Prisma.sql`e."agent" = ${scope.agent}`);
  if (scope.kind) parts.push(Prisma.sql`e."agentKind" = ${scope.kind}`);
  return Prisma.join(parts, ' AND ');
}

/** The events list's own filters too: channel, outcome, door and a text */
export function listFilter(scope: AgentTrafficScope): Prisma.Sql {
  const parts: Prisma.Sql[] = [eventFilter(scope, 'now', scope.channel ?? undefined)];
  if (scope.outcome) parts.push(Prisma.sql`e."outcome" = ${scope.outcome}`);
  if (scope.door) parts.push(Prisma.sql`e."door" = ${scope.door}`);
  if (scope.q) {
    const like = `%${scope.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    parts.push(
      Prisma.sql`(e."question" ILIKE ${like} OR e."path" ILIKE ${like} OR e."userAgent" ILIKE ${like}
        OR e."agent" ILIKE ${like} OR e."tool" ILIKE ${like} OR e."client" ILIKE ${like})`
    );
  }
  return Prisma.join(parts, ' AND ');
}

/** The event's time in India */
const LOCAL = Prisma.sql`((e."at" AT TIME ZONE 'UTC') AT TIME ZONE ${TZ})`;

/** The IST hour (2026-12-11T14:00) or day (2026-12-11) an event fell in */
export function bucketSql(scope: Pick<AgentTrafficScope, 'bucket'>): Prisma.Sql {
  return scope.bucket === 'hour'
    ? Prisma.sql`to_char(date_trunc('hour', ${LOCAL}), 'YYYY-MM-DD"T"HH24:00')`
    : Prisma.sql`to_char(${LOCAL}::date, 'YYYY-MM-DD')`;
}

const FAILED = Prisma.sql`(e."outcome" IN (${Prisma.join([...FAILED_OUTCOMES])}) OR e."status" >= 500)`;
const SERVED = Prisma.sql`(e."outcome" IN (${Prisma.join([...SERVED_MARKDOWN])})
  AND e."htmlBytes" IS NOT NULL AND e."markdownBytes" IS NOT NULL)`;
const P50 = Prisma.sql`percentile_cont(0.5) WITHIN GROUP (ORDER BY e."durationMs")::float8`;
const P95 = Prisma.sql`percentile_cont(0.95) WITHIN GROUP (ORDER BY e."durationMs")::float8`;

const query = <T>(sql: Prisma.Sql) => prisma.$queryRaw<T[]>(sql);

/** Every hour or day of the period, as bucketSql names them */
export function bucketKeys(scope: Pick<AgentTrafficScope, 'from' | 'to' | 'bucket'>): string[] {
  const step = scope.bucket === 'hour' ? HOUR_MS : DAY_MS;
  const local = (ms: number) => ms + IST_OFFSET_MS;
  const start = Math.floor(local(scope.from.getTime()) / step) * step;
  const end = local(scope.to.getTime() - 1);
  const keys: string[] = [];
  for (let t = start; t <= end && keys.length < 1000; t += step) {
    const iso = new Date(t).toISOString();
    keys.push(scope.bucket === 'hour' ? `${iso.slice(0, 13)}:00` : iso.slice(0, 10));
  }
  return keys;
}

/** Rows of (bucket, key, n) as one point a bucket, a count for each key, every bucket present */
export function pivot(
  keys: string[],
  rows: Array<{ b: string; k: string | null; n: number }>,
  names: string[]
): Array<Record<string, number | string>> {
  const at = new Map<string, Record<string, number | string>>();
  for (const b of keys) {
    const point: Record<string, number | string> = { bucket: b };
    for (const name of names) point[name] = 0;
    at.set(b, point);
  }
  for (const r of rows) {
    const point = at.get(r.b);
    const name = r.k ?? 'none';
    if (point && names.includes(name)) point[name] = (Number(point[name]) || 0) + r.n;
  }
  return [...at.values()];
}

/** Cloudflare's estimate: about four bytes a token */
export const tokensOf = (bytes: number) => Math.floor(bytes / 4);

/** The tokens a period's Markdown pages took against their HTML */
export function tokenSavings(html: number, markdown: number) {
  const htmlTokens = tokensOf(html);
  const markdownTokens = tokensOf(markdown);
  const saved = htmlTokens - markdownTokens;
  return {
    htmlTokens,
    markdownTokens,
    saved,
    reduction: htmlTokens > 0 ? saved / htmlTokens : null,
  };
}

interface CountRow {
  k: string | null;
  n: number;
}
interface BucketRow {
  b: string;
  k: string | null;
  n: number;
}
interface LatencyRow {
  k: string | null;
  p50: number | null;
  p95: number | null;
  n: number;
}

const counts = (sql: Prisma.Sql) => query<CountRow>(sql);

/** Count by a column in the period */
function countBy(column: Prisma.Sql, where: Prisma.Sql, limit = 50) {
  return counts(Prisma.sql`
    SELECT ${column}::text AS k, count(*)::int AS n
    FROM "AgentEvent" e WHERE ${where}
    GROUP BY 1 ORDER BY 2 DESC LIMIT ${limit}`);
}

/** Count by bucket and a column */
function seriesBy(scope: AgentTrafficScope, column: Prisma.Sql, where: Prisma.Sql) {
  return query<BucketRow>(Prisma.sql`
    SELECT ${bucketSql(scope)} AS b, ${column}::text AS k, count(*)::int AS n
    FROM "AgentEvent" e WHERE ${where}
    GROUP BY 1, 2`);
}

/** p50 and p95 of how long the answers took, by a column */
function latencyBy(column: Prisma.Sql, where: Prisma.Sql) {
  return query<LatencyRow>(Prisma.sql`
    SELECT ${column}::text AS k, ${P50} AS p50, ${P95} AS p95, count(*)::int AS n
    FROM "AgentEvent" e WHERE ${where} AND e."durationMs" IS NOT NULL
    GROUP BY 1 ORDER BY 4 DESC`);
}

/** The agents that asked most, with their kind and when last */
function topAgents(where: Prisma.Sql, limit = 20) {
  return query<{ agent: string; kind: string; n: number; last: Date }>(Prisma.sql`
    SELECT e."agent" AS agent, min(e."agentKind") AS kind, count(*)::int AS n, max(e."at") AS last
    FROM "AgentEvent" e WHERE ${where}
    GROUP BY 1 ORDER BY 3 DESC LIMIT ${limit}`);
}

async function total(where: Prisma.Sql): Promise<number> {
  const [row] = await query<{ n: number }>(
    Prisma.sql`SELECT count(*)::int AS n FROM "AgentEvent" e WHERE ${where}`
  );
  return row?.n ?? 0;
}

const list = (rows: CountRow[]) => rows.map((r) => ({ key: r.k ?? 'none', count: r.n }));
const latency = (rows: LatencyRow[]) =>
  rows.map((r) => ({ key: r.k ?? 'none', p50: r.p50, p95: r.p95, count: r.n }));

/** The keys a series shows: those with the most events (at most `max`), the rest summed as "other" */
function seriesNames(rows: BucketRow[], max: number): string[] {
  const sums = new Map<string, number>();
  for (const r of rows) sums.set(r.k ?? 'none', (sums.get(r.k ?? 'none') ?? 0) + r.n);
  return [...sums.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([k]) => k);
}

function seriesOf(scope: AgentTrafficScope, rows: BucketRow[], max = 8) {
  const names = seriesNames(rows, max);
  const named = new Set(names);
  const folded = rows.map((r) =>
    named.has(r.k ?? 'none') ? r : { ...r, k: names.length >= max ? 'other' : (r.k ?? 'none') }
  );
  const all = folded.some((r) => r.k === 'other') ? [...names, 'other'] : names;
  return { keys: all, points: pivot(bucketKeys(scope), folded, all) };
}

const periodOf = (scope: AgentTrafficScope) => ({
  from: scope.from.toISOString(),
  to: scope.to.toISOString(),
  prevFrom: scope.prevFrom.toISOString(),
  prevTo: scope.prevTo.toISOString(),
  bucket: scope.bucket,
});

// ═══════════════════════════════════════════════════════════════════════
// Overview
// ═══════════════════════════════════════════════════════════════════════

async function health(where: Prisma.Sql) {
  const [row] = await query<{ total: number; failed: number; limited: number; agents: number }>(
    Prisma.sql`
      SELECT count(*)::int AS total,
        count(*) FILTER (WHERE ${FAILED})::int AS failed,
        count(*) FILTER (WHERE e."outcome" = 'rate_limited')::int AS limited,
        count(DISTINCT e."agent")::int AS agents
      FROM "AgentEvent" e WHERE ${where}`
  );
  return row ?? { total: 0, failed: 0, limited: 0, agents: 0 };
}

async function savings(where: Prisma.Sql) {
  const [row] = await query<{ pages: number; html: number; md: number }>(Prisma.sql`
    SELECT count(*)::int AS pages,
      COALESCE(sum(e."htmlBytes"), 0)::float8 AS html,
      COALESCE(sum(e."markdownBytes"), 0)::float8 AS md
    FROM "AgentEvent" e WHERE ${where} AND ${SERVED}`);
  return { pages: row?.pages ?? 0, ...tokenSavings(row?.html ?? 0, row?.md ?? 0) };
}

export async function overviewReport(scope: AgentTrafficScope) {
  const now = eventFilter(scope);
  const before = eventFilter(scope, 'before');
  const [
    channelsNow,
    channelsBefore,
    healthNow,
    healthBefore,
    savedNow,
    savedBefore,
    latencyRows,
    seriesRows,
    outcomeRows,
    agentRows,
    kindRows,
  ] = await Promise.all([
    countBy(Prisma.sql`e."channel"`, now),
    countBy(Prisma.sql`e."channel"`, before),
    health(now),
    health(before),
    savings(eventFilter(scope, 'now', 'markdown')),
    savings(eventFilter(scope, 'before', 'markdown')),
    latencyBy(Prisma.sql`e."channel"`, now),
    seriesBy(scope, Prisma.sql`e."channel"`, now),
    query<{ channel: string; outcome: string; n: number }>(Prisma.sql`
      SELECT e."channel" AS channel, e."outcome" AS outcome, count(*)::int AS n
      FROM "AgentEvent" e WHERE ${now}
      GROUP BY 1, 2 ORDER BY 3 DESC`),
    query<{
      agent: string;
      kind: string;
      total: number;
      search: number;
      markdown: number;
      mcp: number;
      discovery: number;
      failed: number;
      last: Date;
    }>(Prisma.sql`
      SELECT e."agent" AS agent, min(e."agentKind") AS kind, count(*)::int AS total,
        count(*) FILTER (WHERE e."channel" = 'search')::int AS search,
        count(*) FILTER (WHERE e."channel" = 'markdown')::int AS markdown,
        count(*) FILTER (WHERE e."channel" = 'mcp')::int AS mcp,
        count(*) FILTER (WHERE e."channel" = 'discovery')::int AS discovery,
        count(*) FILTER (WHERE ${FAILED})::int AS failed,
        max(e."at") AS last
      FROM "AgentEvent" e WHERE ${now}
      GROUP BY 1 ORDER BY 3 DESC LIMIT 15`),
    query<{ kind: string; n: number; agents: number }>(Prisma.sql`
      SELECT e."agentKind" AS kind, count(*)::int AS n, count(DISTINCT e."agent")::int AS agents
      FROM "AgentEvent" e WHERE ${now}
      GROUP BY 1 ORDER BY 2 DESC`),
  ]);
  const byChannel = (rows: CountRow[]) =>
    Object.fromEntries(AGENT_CHANNELS.map((c) => [c, rows.find((r) => r.k === c)?.n ?? 0]));
  return {
    period: periodOf(scope),
    channels: { now: byChannel(channelsNow), before: byChannel(channelsBefore) },
    health: { now: healthNow, before: healthBefore },
    tokens: { now: savedNow, before: savedBefore },
    latency: latency(latencyRows),
    series: {
      keys: [...AGENT_CHANNELS],
      points: pivot(bucketKeys(scope), seriesRows, [...AGENT_CHANNELS]),
    },
    outcomes: outcomeRows.map((r) => ({ channel: r.channel, outcome: r.outcome, count: r.n })),
    agents: agentRows.map((r) => ({ ...r, last: r.last.toISOString() })),
    kinds: kindRows.map((r) => ({ kind: r.kind, count: r.n, agents: r.agents })),
  };
}

// ═══════════════════════════════════════════════════════════════════════
// Search
// ═══════════════════════════════════════════════════════════════════════

const RESULT_BUCKETS = Prisma.sql`CASE
  WHEN e."results" = 0 THEN '0'
  WHEN e."results" <= 5 THEN '1-5'
  WHEN e."results" <= 10 THEN '6-10'
  WHEN e."results" <= 20 THEN '11-20'
  ELSE '21-50' END`;

export async function searchReport(scope: AgentTrafficScope) {
  const now = eventFilter(scope, 'now', 'search');
  const before = eventFilter(scope, 'before', 'search');
  const [
    totals,
    totalBefore,
    seriesRows,
    doors,
    methods,
    formats,
    limits,
    resultBuckets,
    types,
    kinds,
    questions,
    nothingFound,
    latencyRows,
    cacheRows,
    agents,
  ] = await Promise.all([
    query<{
      n: number;
      answered: number;
      nothing: number;
      partial: number;
      limited: number;
      bad: number;
      unavailable: number;
      docs: number;
      agents: number;
      avgResults: number | null;
      questions: number;
    }>(Prisma.sql`
      SELECT count(*)::int AS n,
        count(*) FILTER (WHERE e."outcome" = 'answered')::int AS answered,
        count(*) FILTER (WHERE e."outcome" = 'nothing_found')::int AS nothing,
        count(*) FILTER (WHERE e."outcome" = 'partial')::int AS partial,
        count(*) FILTER (WHERE e."outcome" = 'rate_limited')::int AS limited,
        count(*) FILTER (WHERE e."outcome" = 'bad_request')::int AS bad,
        count(*) FILTER (WHERE e."outcome" = 'unavailable')::int AS unavailable,
        count(*) FILTER (WHERE e."outcome" = 'docs')::int AS docs,
        count(DISTINCT e."agent")::int AS agents,
        avg(e."results")::float8 AS "avgResults",
        count(DISTINCT lower(e."question"))::int AS questions
      FROM "AgentEvent" e WHERE ${now}`),
    total(before),
    seriesBy(scope, Prisma.sql`e."outcome"`, now),
    countBy(Prisma.sql`e."door"`, now),
    countBy(Prisma.sql`e."method"`, now),
    countBy(Prisma.sql`e."format"`, now),
    countBy(Prisma.sql`e."limit"`, Prisma.sql`${now} AND e."limit" IS NOT NULL`, 60),
    countBy(RESULT_BUCKETS, Prisma.sql`${now} AND e."results" IS NOT NULL`),
    counts(Prisma.sql`
      SELECT t AS k, count(*)::int AS n
      FROM "AgentEvent" e CROSS JOIN LATERAL unnest(e."types") AS t
      WHERE ${now} GROUP BY 1 ORDER BY 2 DESC`),
    counts(Prisma.sql`
      SELECT r.key AS k, sum(r.value::int)::int AS n
      FROM "AgentEvent" e CROSS JOIN LATERAL jsonb_each_text(e."resultKinds") AS r
      WHERE ${now} AND e."resultKinds" IS NOT NULL GROUP BY 1 ORDER BY 2 DESC`),
    query<{
      question: string;
      n: number;
      avgResults: number | null;
      nothing: number;
      agents: number;
      last: Date;
    }>(Prisma.sql`
      SELECT min(e."question") AS question, count(*)::int AS n,
        avg(e."results")::float8 AS "avgResults",
        count(*) FILTER (WHERE e."outcome" = 'nothing_found')::int AS nothing,
        count(DISTINCT e."agent")::int AS agents, max(e."at") AS last
      FROM "AgentEvent" e WHERE ${now} AND e."question" IS NOT NULL
      GROUP BY lower(e."question") ORDER BY 2 DESC, 6 DESC LIMIT 100`),
    query<{ question: string; n: number; agents: number; last: Date }>(Prisma.sql`
      SELECT min(e."question") AS question, count(*)::int AS n,
        count(DISTINCT e."agent")::int AS agents, max(e."at") AS last
      FROM "AgentEvent" e
      WHERE ${now} AND e."question" IS NOT NULL AND e."outcome" = 'nothing_found'
      GROUP BY lower(e."question") ORDER BY 2 DESC, 4 DESC LIMIT 50`),
    latencyBy(Prisma.sql`e."door"`, now),
    query<{ hit: number; checked: number }>(Prisma.sql`
      SELECT count(*) FILTER (WHERE e."cache" = 'HIT')::int AS hit, count(e."cache")::int AS checked
      FROM "AgentEvent" e WHERE ${now}`),
    topAgents(now),
  ]);
  const t = totals[0];
  return {
    period: periodOf(scope),
    totals: {
      questions: t?.n ?? 0,
      before: totalBefore,
      answered: t?.answered ?? 0,
      nothingFound: t?.nothing ?? 0,
      partial: t?.partial ?? 0,
      rateLimited: t?.limited ?? 0,
      badRequest: t?.bad ?? 0,
      unavailable: t?.unavailable ?? 0,
      docs: t?.docs ?? 0,
      agents: t?.agents ?? 0,
      distinctQuestions: t?.questions ?? 0,
      avgResults: t?.avgResults ?? null,
    },
    series: seriesOf(scope, seriesRows),
    doors: list(doors),
    methods: list(methods),
    formats: list(formats),
    limits: list(limits).sort((a, b) => Number(a.key) - Number(b.key)),
    results: list(resultBuckets),
    types: list(types),
    kinds: list(kinds),
    questions: questions.map((r) => ({ ...r, last: r.last.toISOString() })),
    nothingFound: nothingFound.map((r) => ({ ...r, last: r.last.toISOString() })),
    latency: latency(latencyRows),
    apiCache: cacheRows[0] ?? { hit: 0, checked: 0 },
    agents: agents.map((r) => ({ ...r, last: r.last.toISOString() })),
  };
}

// ═══════════════════════════════════════════════════════════════════════
// Pages as Markdown
// ═══════════════════════════════════════════════════════════════════════

const TOKEN_SIZES = Prisma.sql`CASE
  WHEN e."tokens" < 500 THEN 'under 500'
  WHEN e."tokens" < 2000 THEN '500-2k'
  WHEN e."tokens" < 5000 THEN '2k-5k'
  WHEN e."tokens" < 20000 THEN '5k-20k'
  ELSE '20k+' END`;

export async function markdownReport(scope: AgentTrafficScope) {
  const now = eventFilter(scope, 'now', 'markdown');
  const before = eventFilter(scope, 'before', 'markdown');
  const [
    totals,
    totalBefore,
    savedNow,
    savedBefore,
    tokenRows,
    seriesRows,
    doors,
    reasons,
    pages,
    fallbackPages,
    statuses,
    sizes,
    latencyRows,
    agents,
  ] = await Promise.all([
    query<{
      n: number;
      rendered: number;
      cached: number;
      notModified: number;
      redirect: number;
      errorPage: number;
      limited: number;
      busy: number;
      fallback: number;
      notFound: number;
      pages: number;
      agents: number;
    }>(Prisma.sql`
      SELECT count(*)::int AS n,
        count(*) FILTER (WHERE e."outcome" = 'rendered')::int AS rendered,
        count(*) FILTER (WHERE e."outcome" = 'cached')::int AS cached,
        count(*) FILTER (WHERE e."outcome" = 'not_modified')::int AS "notModified",
        count(*) FILTER (WHERE e."outcome" = 'redirect')::int AS redirect,
        count(*) FILTER (WHERE e."outcome" = 'error_page')::int AS "errorPage",
        count(*) FILTER (WHERE e."outcome" = 'rate_limited')::int AS limited,
        count(*) FILTER (WHERE e."outcome" = 'busy')::int AS busy,
        count(*) FILTER (WHERE e."outcome" = 'fallback')::int AS fallback,
        count(*) FILTER (WHERE e."outcome" = 'not_found')::int AS "notFound",
        count(DISTINCT e."path")::int AS pages,
        count(DISTINCT e."agent")::int AS agents
      FROM "AgentEvent" e WHERE ${now}`),
    total(before),
    savings(now),
    savings(before),
    query<{ b: string; html: number; md: number; n: number }>(Prisma.sql`
      SELECT ${bucketSql(scope)} AS b, sum(e."htmlBytes")::float8 AS html,
        sum(e."markdownBytes")::float8 AS md, count(*)::int AS n
      FROM "AgentEvent" e WHERE ${now} AND ${SERVED} GROUP BY 1`),
    seriesBy(scope, Prisma.sql`e."outcome"`, now),
    countBy(Prisma.sql`e."door"`, now),
    query<{ outcome: string; reason: string | null; n: number }>(Prisma.sql`
      SELECT e."outcome" AS outcome, e."reason" AS reason, count(*)::int AS n
      FROM "AgentEvent" e
      WHERE ${now} AND e."outcome" IN ('fallback', 'busy', 'not_found', 'bad_request', 'rate_limited')
      GROUP BY 1, 2 ORDER BY 3 DESC`),
    query<{
      path: string;
      n: number;
      served: number;
      fallbacks: number;
      html: number | null;
      md: number | null;
      avgTokens: number | null;
      agents: number;
      last: Date;
    }>(Prisma.sql`
      SELECT e."path" AS path, count(*)::int AS n,
        count(*) FILTER (WHERE ${SERVED})::int AS served,
        count(*) FILTER (WHERE e."outcome" IN ('fallback', 'busy'))::int AS fallbacks,
        sum(e."htmlBytes") FILTER (WHERE ${SERVED})::float8 AS html,
        sum(e."markdownBytes") FILTER (WHERE ${SERVED})::float8 AS md,
        avg(e."tokens") FILTER (WHERE ${SERVED})::float8 AS "avgTokens",
        count(DISTINCT e."agent")::int AS agents, max(e."at") AS last
      FROM "AgentEvent" e WHERE ${now} AND e."path" IS NOT NULL
      GROUP BY 1 ORDER BY 2 DESC LIMIT 100`),
    query<{ path: string; outcome: string; reason: string | null; n: number; last: Date }>(
      Prisma.sql`
      SELECT e."path" AS path, e."outcome" AS outcome, e."reason" AS reason,
        count(*)::int AS n, max(e."at") AS last
      FROM "AgentEvent" e
      WHERE ${now} AND e."path" IS NOT NULL AND e."outcome" IN ('fallback', 'busy', 'not_found')
      GROUP BY 1, 2, 3 ORDER BY 4 DESC LIMIT 50`
    ),
    countBy(Prisma.sql`e."status"`, Prisma.sql`${now} AND e."status" IS NOT NULL`),
    countBy(TOKEN_SIZES, Prisma.sql`${now} AND e."tokens" IS NOT NULL AND ${SERVED}`),
    latencyBy(Prisma.sql`e."outcome"`, now),
    topAgents(now),
  ]);
  const t = totals[0];
  const tokenPoints = pivot(
    bucketKeys(scope),
    tokenRows.flatMap((r) => [
      { b: r.b, k: 'htmlTokens', n: tokensOf(r.html ?? 0) },
      { b: r.b, k: 'markdownTokens', n: tokensOf(r.md ?? 0) },
      { b: r.b, k: 'pages', n: r.n },
    ]),
    ['htmlTokens', 'markdownTokens', 'pages']
  );
  return {
    period: periodOf(scope),
    totals: {
      requests: t?.n ?? 0,
      before: totalBefore,
      rendered: t?.rendered ?? 0,
      cached: t?.cached ?? 0,
      notModified: t?.notModified ?? 0,
      redirect: t?.redirect ?? 0,
      errorPage: t?.errorPage ?? 0,
      rateLimited: t?.limited ?? 0,
      busy: t?.busy ?? 0,
      fallback: t?.fallback ?? 0,
      notFound: t?.notFound ?? 0,
      pages: t?.pages ?? 0,
      agents: t?.agents ?? 0,
    },
    tokens: { now: savedNow, before: savedBefore, series: tokenPoints },
    series: seriesOf(scope, seriesRows),
    doors: list(doors),
    reasons: reasons.map((r) => ({ outcome: r.outcome, reason: r.reason, count: r.n })),
    pages: pages.map((r) => ({
      path: r.path,
      count: r.n,
      served: r.served,
      fallbacks: r.fallbacks,
      tokensSaved: tokensOf(r.html ?? 0) - tokensOf(r.md ?? 0),
      avgTokens: r.avgTokens,
      agents: r.agents,
      last: r.last.toISOString(),
    })),
    fallbackPages: fallbackPages.map((r) => ({
      path: r.path,
      outcome: r.outcome,
      reason: r.reason,
      count: r.n,
      last: r.last.toISOString(),
    })),
    statuses: list(statuses),
    sizes: list(sizes),
    latency: latency(latencyRows),
    agents: agents.map((r) => ({ ...r, last: r.last.toISOString() })),
  };
}

// ═══════════════════════════════════════════════════════════════════════
// MCP
// ═══════════════════════════════════════════════════════════════════════

const MCP_ERROR = Prisma.sql`e."outcome" IN ('rpc_error', 'internal_error', 'bad_request', 'refused')`;

export async function mcpReport(scope: AgentTrafficScope) {
  const now = eventFilter(scope, 'now', 'mcp');
  const before = eventFilter(scope, 'before', 'mcp');
  const [
    totals,
    totalBefore,
    methods,
    seriesRows,
    tools,
    rpcCodes,
    clients,
    protocols,
    outcomes,
    statuses,
    agents,
  ] = await Promise.all([
    query<{
      n: number;
      ok: number;
      rpcError: number;
      toolError: number;
      notification: number;
      refused: number;
      bad: number;
      internal: number;
      calls: number;
      clients: number;
      agents: number;
    }>(Prisma.sql`
      SELECT count(*)::int AS n,
        count(*) FILTER (WHERE e."outcome" = 'ok')::int AS ok,
        count(*) FILTER (WHERE e."outcome" = 'rpc_error')::int AS "rpcError",
        count(*) FILTER (WHERE e."outcome" = 'tool_error')::int AS "toolError",
        count(*) FILTER (WHERE e."outcome" = 'notification')::int AS notification,
        count(*) FILTER (WHERE e."outcome" = 'refused')::int AS refused,
        count(*) FILTER (WHERE e."outcome" = 'bad_request')::int AS bad,
        count(*) FILTER (WHERE e."outcome" = 'internal_error')::int AS internal,
        count(*) FILTER (WHERE e."method" = 'tools/call')::int AS calls,
        count(DISTINCT e."client")::int AS clients,
        count(DISTINCT e."agent")::int AS agents
      FROM "AgentEvent" e WHERE ${now}`),
    total(before),
    query<{
      method: string | null;
      n: number;
      errors: number;
      p50: number | null;
      p95: number | null;
    }>(
      Prisma.sql`
      SELECT e."method" AS method, count(*)::int AS n,
        count(*) FILTER (WHERE ${MCP_ERROR})::int AS errors, ${P50} AS p50, ${P95} AS p95
      FROM "AgentEvent" e WHERE ${now}
      GROUP BY 1 ORDER BY 2 DESC LIMIT 30`
    ),
    seriesBy(scope, Prisma.sql`e."method"`, now),
    query<{
      tool: string;
      n: number;
      toolErrors: number;
      rpcErrors: number;
      p50: number | null;
      p95: number | null;
    }>(Prisma.sql`
      SELECT e."tool" AS tool, count(*)::int AS n,
        count(*) FILTER (WHERE e."outcome" = 'tool_error')::int AS "toolErrors",
        count(*) FILTER (WHERE e."outcome" = 'rpc_error')::int AS "rpcErrors",
        ${P50} AS p50, ${P95} AS p95
      FROM "AgentEvent" e WHERE ${now} AND e."tool" IS NOT NULL
      GROUP BY 1 ORDER BY 2 DESC LIMIT 30`),
    countBy(Prisma.sql`e."rpcCode"`, Prisma.sql`${now} AND e."rpcCode" IS NOT NULL`),
    query<{ client: string; version: string | null; n: number; agents: number; last: Date }>(
      Prisma.sql`
      SELECT e."client" AS client, e."clientVersion" AS version, count(*)::int AS n,
        count(DISTINCT e."agent")::int AS agents, max(e."at") AS last
      FROM "AgentEvent" e WHERE ${now} AND e."client" IS NOT NULL
      GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 50`
    ),
    countBy(Prisma.sql`e."protocol"`, Prisma.sql`${now} AND e."protocol" IS NOT NULL`),
    countBy(Prisma.sql`e."outcome"`, now),
    countBy(Prisma.sql`e."status"`, Prisma.sql`${now} AND e."status" IS NOT NULL`),
    topAgents(now),
  ]);
  const t = totals[0];
  return {
    period: periodOf(scope),
    totals: {
      requests: t?.n ?? 0,
      before: totalBefore,
      ok: t?.ok ?? 0,
      rpcError: t?.rpcError ?? 0,
      toolError: t?.toolError ?? 0,
      notification: t?.notification ?? 0,
      refused: t?.refused ?? 0,
      badRequest: t?.bad ?? 0,
      internalError: t?.internal ?? 0,
      toolCalls: t?.calls ?? 0,
      clients: t?.clients ?? 0,
      agents: t?.agents ?? 0,
    },
    methods: methods.map((r) => ({
      method: r.method ?? 'none',
      count: r.n,
      errors: r.errors,
      p50: r.p50,
      p95: r.p95,
    })),
    series: seriesOf(scope, seriesRows),
    tools: tools.map((r) => ({ ...r, count: r.n })),
    rpcCodes: list(rpcCodes),
    clients: clients.map((r) => ({ ...r, count: r.n, last: r.last.toISOString() })),
    protocols: list(protocols),
    outcomes: list(outcomes),
    statuses: list(statuses),
    agents: agents.map((r) => ({ ...r, last: r.last.toISOString() })),
  };
}

// ═══════════════════════════════════════════════════════════════════════
// Discovery files
// ═══════════════════════════════════════════════════════════════════════

export async function discoveryReport(scope: AgentTrafficScope) {
  const now = eventFilter(scope, 'now', 'discovery');
  const before = eventFilter(scope, 'before', 'discovery');
  const [totals, totalBefore, files, seriesRows, agentFiles, statuses] = await Promise.all([
    query<{ n: number; agents: number }>(Prisma.sql`
      SELECT count(*)::int AS n, count(DISTINCT e."agent")::int AS agents
      FROM "AgentEvent" e WHERE ${now}`),
    total(before),
    query<{ file: string; n: number; notModified: number; agents: number; last: Date }>(Prisma.sql`
      SELECT e."door" AS file, count(*)::int AS n,
        count(*) FILTER (WHERE e."outcome" = 'not_modified')::int AS "notModified",
        count(DISTINCT e."agent")::int AS agents, max(e."at") AS last
      FROM "AgentEvent" e WHERE ${now} AND e."door" IS NOT NULL
      GROUP BY 1 ORDER BY 2 DESC`),
    seriesBy(scope, Prisma.sql`e."door"`, now),
    query<{ agent: string; kind: string; file: string; n: number; last: Date }>(Prisma.sql`
      SELECT e."agent" AS agent, min(e."agentKind") AS kind, e."door" AS file,
        count(*)::int AS n, max(e."at") AS last
      FROM "AgentEvent" e WHERE ${now} AND e."door" IS NOT NULL
      GROUP BY 1, 3 ORDER BY 4 DESC LIMIT 100`),
    countBy(Prisma.sql`e."status"`, Prisma.sql`${now} AND e."status" IS NOT NULL`),
  ]);
  return {
    period: periodOf(scope),
    totals: { requests: totals[0]?.n ?? 0, before: totalBefore, agents: totals[0]?.agents ?? 0 },
    files: files.map((r) => ({ ...r, count: r.n, last: r.last.toISOString() })),
    series: seriesOf(scope, seriesRows),
    agentFiles: agentFiles.map((r) => ({ ...r, count: r.n, last: r.last.toISOString() })),
    statuses: list(statuses),
  };
}

// ═══════════════════════════════════════════════════════════════════════
// Agents
// ═══════════════════════════════════════════════════════════════════════

export async function agentsReport(scope: AgentTrafficScope) {
  const now = eventFilter(scope);
  const [rows, userAgents, kinds, weekHour] = await Promise.all([
    query<{
      agent: string;
      kind: string;
      total: number;
      search: number;
      markdown: number;
      mcp: number;
      discovery: number;
      failed: number;
      limited: number;
      html: number | null;
      md: number | null;
      first: Date;
      last: Date;
    }>(Prisma.sql`
      SELECT e."agent" AS agent, min(e."agentKind") AS kind, count(*)::int AS total,
        count(*) FILTER (WHERE e."channel" = 'search')::int AS search,
        count(*) FILTER (WHERE e."channel" = 'markdown')::int AS markdown,
        count(*) FILTER (WHERE e."channel" = 'mcp')::int AS mcp,
        count(*) FILTER (WHERE e."channel" = 'discovery')::int AS discovery,
        count(*) FILTER (WHERE ${FAILED})::int AS failed,
        count(*) FILTER (WHERE e."outcome" = 'rate_limited')::int AS limited,
        sum(e."htmlBytes") FILTER (WHERE ${SERVED})::float8 AS html,
        sum(e."markdownBytes") FILTER (WHERE ${SERVED})::float8 AS md,
        min(e."at") AS first, max(e."at") AS last
      FROM "AgentEvent" e WHERE ${now}
      GROUP BY 1 ORDER BY 3 DESC LIMIT 300`),
    query<{ agent: string; userAgent: string; n: number }>(Prisma.sql`
      SELECT e."agent" AS agent, e."userAgent" AS "userAgent", count(*)::int AS n
      FROM "AgentEvent" e WHERE ${now} AND e."userAgent" IS NOT NULL
      GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 1000`),
    query<{ kind: string; n: number; agents: number }>(Prisma.sql`
      SELECT e."agentKind" AS kind, count(*)::int AS n, count(DISTINCT e."agent")::int AS agents
      FROM "AgentEvent" e WHERE ${now} GROUP BY 1 ORDER BY 2 DESC`),
    query<{ dow: number; hour: number; n: number }>(Prisma.sql`
      SELECT extract(isodow FROM ${LOCAL})::int AS dow, extract(hour FROM ${LOCAL})::int AS hour,
        count(*)::int AS n
      FROM "AgentEvent" e WHERE ${now} GROUP BY 1, 2`),
  ]);
  const top = rows.slice(0, 6).map((r) => r.agent);
  const seriesRows =
    top.length > 0
      ? await seriesBy(
          scope,
          Prisma.sql`e."agent"`,
          Prisma.sql`${now} AND e."agent" IN (${Prisma.join(top)})`
        )
      : [];
  const uas = new Map<string, Array<{ userAgent: string; count: number }>>();
  for (const u of userAgents) {
    const seen = uas.get(u.agent) ?? [];
    if (seen.length < 3) seen.push({ userAgent: u.userAgent, count: u.n });
    uas.set(u.agent, seen);
  }
  return {
    period: periodOf(scope),
    agents: rows.map((r) => ({
      agent: r.agent,
      kind: r.kind,
      total: r.total,
      search: r.search,
      markdown: r.markdown,
      mcp: r.mcp,
      discovery: r.discovery,
      failed: r.failed,
      rateLimited: r.limited,
      tokensSaved: tokensOf(r.html ?? 0) - tokensOf(r.md ?? 0),
      first: r.first.toISOString(),
      last: r.last.toISOString(),
      userAgents: uas.get(r.agent) ?? [],
    })),
    kinds: kinds.map((r) => ({ kind: r.kind, count: r.n, agents: r.agents })),
    weekHour: weekHour.map((r) => ({ dow: r.dow, hour: r.hour, count: r.n })),
    series: { keys: top, points: pivot(bucketKeys(scope), seriesRows, top) },
  };
}

// ═══════════════════════════════════════════════════════════════════════
// The events themselves
// ═══════════════════════════════════════════════════════════════════════

const ORDER: Record<(typeof EVENT_SORTS)[number], Prisma.Sql> = {
  '-at': Prisma.sql`e."at" DESC, e."id" DESC`,
  at: Prisma.sql`e."at" ASC, e."id" ASC`,
  '-durationMs': Prisma.sql`e."durationMs" DESC NULLS LAST, e."id" DESC`,
  durationMs: Prisma.sql`e."durationMs" ASC NULLS LAST, e."id" DESC`,
  '-status': Prisma.sql`e."status" DESC NULLS LAST, e."id" DESC`,
  status: Prisma.sql`e."status" ASC NULLS LAST, e."id" DESC`,
};

export interface AgentEventRow {
  id: string;
  at: string;
  channel: string;
  door: string | null;
  method: string | null;
  outcome: string;
  reason: string | null;
  status: number | null;
  agent: string;
  agentKind: string;
  userAgent: string | null;
  path: string | null;
  question: string | null;
  format: string | null;
  types: string[];
  limit: number | null;
  results: number | null;
  resultKinds: Record<string, number> | null;
  tool: string | null;
  client: string | null;
  clientVersion: string | null;
  protocol: string | null;
  rpcCode: number | null;
  htmlBytes: number | null;
  markdownBytes: number | null;
  tokens: number | null;
  cache: string | null;
  durationMs: number | null;
}

const EVENT_COLUMNS = Prisma.sql`e."id"::text AS id, e."at", e."channel", e."door", e."method",
  e."outcome", e."reason", e."status", e."agent", e."agentKind", e."userAgent", e."path",
  e."question", e."format", e."types", e."limit", e."results", e."resultKinds", e."tool",
  e."client", e."clientVersion", e."protocol", e."rpcCode", e."htmlBytes", e."markdownBytes",
  e."tokens", e."cache", e."durationMs"`;

type RawEvent = Omit<AgentEventRow, 'at'> & { at: Date };
const eventOf = (r: RawEvent): AgentEventRow => ({ ...r, at: r.at.toISOString() });

/** A page of the events, newest first unless asked */
export async function eventsList(scope: AgentTrafficScope) {
  const where = listFilter(scope);
  const offset = (scope.page - 1) * scope.limit;
  const [items, count] = await Promise.all([
    query<RawEvent>(Prisma.sql`
      SELECT ${EVENT_COLUMNS} FROM "AgentEvent" e WHERE ${where}
      ORDER BY ${ORDER[scope.sort]} LIMIT ${scope.limit} OFFSET ${offset}`),
    total(where),
  ]);
  return {
    items: items.map(eventOf),
    pagination: {
      page: scope.page,
      limit: scope.limit,
      total: count,
      pages: Math.max(1, Math.ceil(count / scope.limit)),
    },
  };
}

/** Every event the list's filters find, up to EXPORT_MAX_ROWS, for a CSV */
export async function eventsExport(scope: AgentTrafficScope) {
  const where = listFilter(scope);
  const [rows, count] = await Promise.all([
    query<RawEvent>(Prisma.sql`
      SELECT ${EVENT_COLUMNS} FROM "AgentEvent" e WHERE ${where}
      ORDER BY ${ORDER[scope.sort]} LIMIT ${EXPORT_MAX_ROWS}`),
    total(where),
  ]);
  return { rows: rows.map(eventOf), total: count, truncated: count > rows.length };
}

// ═══════════════════════════════════════════════════════════════════════
// Live: the last hour, minute by minute, and the latest events
// ═══════════════════════════════════════════════════════════════════════

export async function liveReport(scope: AgentTrafficScope, now = new Date()) {
  const since = new Date(Math.floor(now.getTime() / 60_000) * 60_000 - 59 * 60_000);
  const where = Prisma.join(
    [
      Prisma.sql`e."at" >= ${since}`,
      ...(scope.agent ? [Prisma.sql`e."agent" = ${scope.agent}`] : []),
      ...(scope.kind ? [Prisma.sql`e."agentKind" = ${scope.kind}`] : []),
    ],
    ' AND '
  );
  const [minutes, latest] = await Promise.all([
    query<BucketRow>(Prisma.sql`
      SELECT to_char(date_trunc('minute', ${LOCAL}), 'HH24:MI') AS b, e."channel" AS k, count(*)::int AS n
      FROM "AgentEvent" e WHERE ${where} GROUP BY 1, 2`),
    query<RawEvent>(Prisma.sql`
      SELECT ${EVENT_COLUMNS} FROM "AgentEvent" e WHERE ${where}
      ORDER BY e."at" DESC, e."id" DESC LIMIT 30`),
  ]);
  const keys: string[] = [];
  for (let i = 0; i < 60; i++) {
    const local = new Date(since.getTime() + i * 60_000 + IST_OFFSET_MS).toISOString();
    keys.push(local.slice(11, 16));
  }
  const points = pivot(keys, minutes, [...AGENT_CHANNELS]);
  const lastHour = minutes.reduce((sum, r) => sum + r.n, 0);
  const lastFive = points
    .slice(-5)
    .reduce((sum, p) => sum + AGENT_CHANNELS.reduce((s, c) => s + Number(p[c] ?? 0), 0), 0);
  return {
    since: since.toISOString(),
    lastHour,
    lastFiveMinutes: lastFive,
    series: { keys: [...AGENT_CHANNELS], points },
    latest: latest.map(eventOf),
  };
}
