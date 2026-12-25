import ExcelJS from 'exceljs';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import {
  CompanyOrigin,
  DuplicateClusterStatus,
  EmployerNoticeStatus,
  ExternalApplyStatus,
  ExternalJobAction,
  ExternalJobState,
  IngestRunStatus,
  JobBoardStatus,
  JobOrigin,
  JobReportReason,
  JobSourceMedium,
  JobStatus,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { formatCsv } from '../../utils/email-csv';
import { countsBy, istDate, istDayStart } from './util';
import { cityNamesCondition } from '../../services/places/db';

/**
 * The Analytics page (free-routes §3.17, task 2.17)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Built on the nightly JobSourceDailyStat rollups plus live counts for
 * today. Filters on every view (date range, route, source, medium; board,
 * city and category where the data is per record), comparison with the
 * previous period of the same length, CSV/XLSX export, and a weekly report
 * emailed to super-admins.
 */

const DAY = 86_400_000;

export const analyticsFilterSchema = z.object({
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  routeId: z.string().uuid().optional(),
  sourceId: z.string().uuid().optional(),
  medium: z.nativeEnum(JobSourceMedium).optional(),
  boardId: z.string().uuid().optional(),
  city: z.string().trim().max(100).optional(),
  category: z.string().trim().max(60).optional(),
  compare: z.enum(['yes', 'no']).default('yes'),
});
export type AnalyticsFilter = z.infer<typeof analyticsFilterSchema>;

interface Range {
  /** First IST day, as a DATE */
  fromDay: Date;
  /** Last IST day (inclusive), as a DATE */
  toDay: Date;
  /** Instants: [start, end) */
  start: Date;
  end: Date;
  days: number;
}

function rangeOf(f: AnalyticsFilter): { current: Range; previous: Range } {
  const today = istDate();
  const toDay = f.to ? new Date(`${f.to}T00:00:00.000Z`) : today;
  const fromDay = f.from
    ? new Date(`${f.from}T00:00:00.000Z`)
    : new Date(toDay.getTime() - 29 * DAY);
  if (fromDay > toDay) throw new AppError('"From" is after "to"', 400);
  const days = Math.min(366, Math.round((toDay.getTime() - fromDay.getTime()) / DAY) + 1);
  const make = (from: Date, n: number): Range => {
    const start = new Date(from.getTime() - 330 * 60_000);
    return {
      fromDay: from,
      toDay: new Date(from.getTime() + (n - 1) * DAY),
      start,
      end: new Date(start.getTime() + n * DAY),
      days: n,
    };
  };
  const current = make(new Date(toDay.getTime() - (days - 1) * DAY), days);
  const previous = make(new Date(current.fromDay.getTime() - days * DAY), days);
  return { current, previous };
}

async function sourcesInScope(f: AnalyticsFilter) {
  return prisma.jobSource.findMany({
    where: {
      ...(f.routeId ? { routeId: f.routeId } : {}),
      ...(f.sourceId ? { id: f.sourceId } : {}),
      ...(f.medium ? { medium: f.medium } : {}),
    },
    select: {
      id: true,
      key: true,
      displayName: true,
      routeId: true,
      medium: true,
      category: true,
      route: { select: { key: true, name: true } },
    },
  });
}

/** The per-record filter (warehouse sections). */
function linkWhere(f: AnalyticsFilter, sourceIds: string[]): Prisma.ExternalJobLinkWhereInput {
  // As typed, and any town within the place it names (services/places)
  const city = f.city ? cityNamesCondition(f.city) : null;
  return {
    sourceId: { in: sourceIds },
    ...(f.boardId ? { boardId: f.boardId } : {}),
    ...(city ? { city } : {}),
    ...(f.category ? { functionalArea: f.category } : {}),
  };
}

const FLOW_KEYS = [
  'newJobs',
  'updatedJobs',
  'closedJobs',
  'purgedJobs',
  'fetched',
  'published',
  'held',
  'rejected',
  'quarantined',
  'duplicates',
  'runs',
  'failedRuns',
  'suspectRuns',
  'detailViews',
  'outboundClicks',
  'uniqueClickers',
  'saves',
  'reports',
  'deadLinkSamples',
  'deadLinkHits',
] as const;
type FlowKey = (typeof FLOW_KEYS)[number];

type StatRow = Awaited<ReturnType<typeof prisma.jobSourceDailyStat.findMany>>[number];

function sumRows(rows: StatRow[]) {
  const out: Record<FlowKey, number> & { estRevenueInr: number; costInr: number } = {
    ...(Object.fromEntries(FLOW_KEYS.map((k) => [k, 0])) as Record<FlowKey, number>),
    estRevenueInr: 0,
    costInr: 0,
  };
  for (const r of rows) {
    for (const k of FLOW_KEYS) out[k] += r[k];
    out.estRevenueInr += Number(r.estRevenueInr ?? 0);
    out.costInr += Number(r.costInr ?? 0);
  }
  return out;
}

/** Live external jobs on the period's last day (a stock, not a flow). */
function lastDayActive(rows: StatRow[]): number {
  if (!rows.length) return 0;
  const last = Math.max(...rows.map((r) => r.day.getTime()));
  return rows.filter((r) => r.day.getTime() === last).reduce((n, r) => n + r.activeJobs, 0);
}

function pct(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
}

function change(
  current: number,
  previous: number
): { current: number; previous: number; deltaPct: number | null } {
  return {
    current,
    previous,
    deltaPct: previous > 0 ? Math.round(((current - previous) / previous) * 1000) / 10 : null,
  };
}

const ACTION_STATE: Record<string, 'RUNNING' | 'PAUSED' | 'STOPPED'> = {
  start: 'RUNNING',
  resume: 'RUNNING',
  pause: 'PAUSED',
  stop: 'STOPPED',
};

/** Engine uptime and pauses in the period, from the audit log of state changes. */
async function engineHistory(range: Range) {
  const events = await prisma.auditLog.findMany({
    where: { action: 'EXTERNAL_JOBS_ENGINE_STATE', createdAt: { lt: range.end } },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true, details: true, performedBy: true },
  });
  const stateOf = (d: unknown) => {
    const details = d as { body?: { action?: string }; outcome?: string } | null;
    // A request that failed or never finished changed nothing (such attempts
    // are logged, marked, since 6 Nov 2026: middleware/audit.ts)
    if (details?.outcome) return undefined;
    const action = details?.body?.action;
    return action ? ACTION_STATE[action] : undefined;
  };
  let state: 'RUNNING' | 'PAUSED' | 'STOPPED' = 'STOPPED';
  const inRange: Array<{ at: Date; state: string; by: string | null }> = [];
  for (const e of events) {
    const s = stateOf(e.details);
    if (!s) continue;
    if (e.createdAt < range.start) state = s;
    else inRange.push({ at: e.createdAt, state: s, by: e.performedBy });
  }
  const ms: Record<string, number> = { RUNNING: 0, PAUSED: 0, STOPPED: 0 };
  let cursor = range.start.getTime();
  const end = Math.min(range.end.getTime(), Date.now());
  for (const e of inRange) {
    ms[state] += Math.max(0, e.at.getTime() - cursor);
    cursor = e.at.getTime();
    state = e.state as typeof state;
  }
  ms[state] += Math.max(0, end - cursor);
  const total = ms.RUNNING + ms.PAUSED + ms.STOPPED;
  return {
    uptimePct: pct(ms.RUNNING, total),
    hours: {
      running: Math.round(ms.RUNNING / 3_600_000),
      paused: Math.round(ms.PAUSED / 3_600_000),
      stopped: Math.round(ms.STOPPED / 3_600_000),
    },
    changes: inRange.slice(-50),
  };
}

export async function analytics(f: AnalyticsFilter) {
  const { current, previous } = rangeOf(f);
  const sources = await sourcesInScope(f);
  const ids = sources.map((s) => s.id);
  const byId = new Map(sources.map((s) => [s.id, s]));
  const [rows, prevRows] = await Promise.all([
    prisma.jobSourceDailyStat.findMany({
      where: { sourceId: { in: ids }, day: { gte: current.fromDay, lte: current.toDay } },
      orderBy: { day: 'asc' },
    }),
    f.compare === 'yes'
      ? prisma.jobSourceDailyStat.findMany({
          where: { sourceId: { in: ids }, day: { gte: previous.fromDay, lte: previous.toDay } },
        })
      : Promise.resolve([] as StatRow[]),
  ]);
  const totals = sumRows(rows);
  const prevTotals = sumRows(prevRows);
  const records = linkWhere(f, ids);
  const inPeriod = { gte: current.start, lt: current.end };
  // Links people shared to these sources' jobs (job-share.service): not in
  // the daily rollup, counted from the shares themselves
  const sharesIn = (range: { start: Date; end: Date }) =>
    prisma.jobShare.count({
      where: {
        status: 'SHARED',
        createdAt: { gte: range.start, lt: range.end },
        job: { origin: JobOrigin.EXTERNAL, sourceId: { in: ids } },
      },
    });
  const [sharesNow, sharesBefore] = await Promise.all([
    sharesIn(current),
    f.compare === 'yes' ? sharesIn(previous) : Promise.resolve(0),
  ]);

  // ── Engine overview ──
  const series = new Map<string, Record<string, number>>();
  for (const r of rows) {
    const key = r.day.toISOString().slice(0, 10);
    const s = series.get(key) ?? {
      activeJobs: 0,
      newJobs: 0,
      updatedJobs: 0,
      closedJobs: 0,
      purgedJobs: 0,
      outboundClicks: 0,
      detailViews: 0,
    };
    s.activeJobs += r.activeJobs;
    s.newJobs += r.newJobs;
    s.updatedJobs += r.updatedJobs;
    s.closedJobs += r.closedJobs;
    s.purgedJobs += r.purgedJobs;
    s.outboundClicks += r.outboundClicks;
    s.detailViews += r.detailViews;
    series.set(key, s);
  }
  const [liveNow, nativeLive, byRouteLive, engine] = await Promise.all([
    prisma.externalJobLink.count({ where: { ...records, state: ExternalJobState.ACTIVE } }),
    prisma.jobPost.count({ where: { origin: JobOrigin.NATIVE, status: JobStatus.OPEN } }),
    prisma.externalJobLink.groupBy({
      by: ['sourceId'],
      where: { ...records, state: ExternalJobState.ACTIVE },
      _count: { _all: true },
    }),
    engineHistory(current),
  ]);
  const liveBySource = byRouteLive.map((g) => ({
    sourceId: g.sourceId,
    source: byId.get(g.sourceId)?.displayName ?? g.sourceId,
    route: byId.get(g.sourceId)?.route.key ?? '',
    live: g._count._all,
  }));
  const liveByRoute: Record<string, number> = {};
  for (const s of liveBySource) liveByRoute[s.route] = (liveByRoute[s.route] ?? 0) + s.live;

  // ── Pipeline funnel and runs ──
  const runs = await prisma.jobIngestRun.findMany({
    where: {
      sourceId: { in: ids },
      startedAt: inPeriod,
      dryRun: false,
      ...(f.boardId ? { boardId: f.boardId } : {}),
    },
    select: {
      sourceId: true,
      operation: true,
      status: true,
      durationMs: true,
      fetched: true,
      parsed: true,
      inScope: true,
      created: true,
      updated: true,
      unchanged: true,
      published: true,
      held: true,
      staged: true,
      quarantined: true,
      rejected: true,
      duplicates: true,
      closed: true,
      errors: true,
      httpSummary: true,
      rejectCounts: true,
    },
  });
  const funnel = {
    fetched: 0,
    parsed: 0,
    inScope: 0,
    created: 0,
    updated: 0,
    unchanged: 0,
    duplicates: 0,
    quarantined: 0,
    rejected: 0,
    staged: 0,
    held: 0,
    published: 0,
  };
  const rejectCodes: Record<string, number> = {};
  const http: Record<string, number> = {};
  const runStats = new Map<
    string,
    {
      source: string;
      operation: string;
      runs: number;
      succeeded: number;
      partial: number;
      suspect: number;
      failed: number;
      cancelled: number;
      durations: number[];
      items: number;
    }
  >();
  for (const r of runs) {
    for (const k of Object.keys(funnel) as Array<keyof typeof funnel>) funnel[k] += r[k];
    for (const [code, n] of Object.entries((r.rejectCounts ?? {}) as Record<string, number>)) {
      rejectCodes[code] = (rejectCodes[code] ?? 0) + Number(n);
    }
    for (const [code, n] of Object.entries((r.httpSummary ?? {}) as Record<string, number>)) {
      http[code] = (http[code] ?? 0) + Number(n);
    }
    const key = `${r.sourceId}|${r.operation}`;
    const s = runStats.get(key) ?? {
      source: byId.get(r.sourceId)?.displayName ?? r.sourceId,
      operation: r.operation,
      runs: 0,
      succeeded: 0,
      partial: 0,
      suspect: 0,
      failed: 0,
      cancelled: 0,
      durations: [],
      items: 0,
    };
    s.runs++;
    if (r.status === IngestRunStatus.SUCCEEDED) s.succeeded++;
    else if (r.status === IngestRunStatus.PARTIAL) s.partial++;
    else if (r.status === IngestRunStatus.SUSPECT) s.suspect++;
    else if (r.status === IngestRunStatus.FAILED || r.status === IngestRunStatus.ABORTED) {
      s.failed++;
    } else if (r.status === IngestRunStatus.CANCELLED) s.cancelled++;
    if (r.durationMs !== null) s.durations.push(r.durationMs);
    s.items += r.fetched;
    runStats.set(key, s);
  }
  const quantile = (xs: number[], q: number) => {
    if (!xs.length) return null;
    const sorted = [...xs].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  };
  const runsTable = [...runStats.values()].map((s) => ({
    source: s.source,
    operation: s.operation,
    runs: s.runs,
    successPct: pct(s.succeeded, s.runs),
    partialPct: pct(s.partial, s.runs),
    suspectPct: pct(s.suspect, s.runs),
    failurePct: pct(s.failed, s.runs),
    cancelled: s.cancelled,
    durationP50Ms: quantile(s.durations, 0.5),
    durationP95Ms: quantile(s.durations, 0.95),
    itemsPerRun: s.runs ? Math.round(s.items / s.runs) : 0,
  }));
  const now = new Date();
  const [lateOps, openCircuits] = await Promise.all([
    prisma.jobSourceOperation.count({
      where: {
        sourceId: { in: ids },
        enabled: true,
        mode: 'AUTO',
        nextRunAt: { lt: new Date(now.getTime() - 15 * 60_000) },
        source: { status: 'ACTIVE', route: { status: 'ACTIVE' } },
      },
    }),
    prisma.jobSource.count({ where: { id: { in: ids }, circuitOpenUntil: { gt: now } } }),
  ]);

  // ── Freshness ──
  const [ageRow, softHidden] = await Promise.all([
    prisma.$queryRaw<Array<{ avg_days: number | null }>>`
      SELECT AVG(EXTRACT(EPOCH FROM (now() - COALESCE(l."sourcePostedAt", l."firstSeenAt"))) / 86400.0) AS avg_days
      FROM "ExternalJobLink" l
      WHERE l.state = 'ACTIVE' AND l."sourceId" = ANY(${ids}::text[])`,
    prisma.externalJobLink.groupBy({
      by: ['hiddenReason'],
      where: { ...records, state: ExternalJobState.HIDDEN_TEMP },
      _count: { _all: true },
    }),
  ]);
  const lagRows = rows.filter((r) => r.listLagP95Sec !== null || r.removeLagP95Sec !== null);
  const avgOf = (xs: Array<number | null>) => {
    const v = xs.filter((x): x is number => x !== null);
    return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
  };

  // ── Warehouse ──
  const [byState, backlog, decisions] = await Promise.all([
    prisma.externalJobLink.groupBy({ by: ['state'], where: records, _count: { _all: true } }),
    prisma.$queryRaw<Array<{ state: string; n: bigint; avg_hours: number | null }>>`
      SELECT l.state, COUNT(*) AS n, AVG(EXTRACT(EPOCH FROM (now() - l."lastChangedAt")) / 3600.0) AS avg_hours
      FROM "ExternalJobLink" l
      WHERE l."sourceId" = ANY(${ids}::text[]) AND l.state IN ('STAGED', 'HELD', 'QUARANTINED')
      GROUP BY l.state`,
    prisma.externalJobLinkVersion.groupBy({
      by: ['action'],
      where: {
        createdAt: inPeriod,
        action: {
          in: [
            ExternalJobAction.PUBLISHED,
            ExternalJobAction.REJECTED,
            ExternalJobAction.HELD,
            ExternalJobAction.QUARANTINED,
          ],
        },
        link: records,
      },
      _count: { _all: true },
    }),
  ]);
  const manualDecisions = await prisma.externalJobLinkVersion.groupBy({
    by: ['action'],
    where: {
      createdAt: inPeriod,
      actorId: { not: null },
      action: {
        in: [ExternalJobAction.PUBLISHED, ExternalJobAction.REJECTED, ExternalJobAction.HELD],
      },
      link: records,
    },
    _count: { _all: true },
  });

  // ── Quality and trust ──
  const [qualityBuckets, scamHits, reportRows] = await Promise.all([
    prisma.$queryRaw<Array<{ bucket: number; n: bigint }>>`
      SELECT LEAST(9, l."qualityScore" / 10) AS bucket, COUNT(*) AS n
      FROM "ExternalJobLink" l
      WHERE l.state = 'ACTIVE' AND l."sourceId" = ANY(${ids}::text[])
      GROUP BY 1 ORDER BY 1`,
    prisma.externalJobLink.count({
      where: { ...records, firstSeenAt: inPeriod, scamScore: { gte: 30 } },
    }),
    prisma.jobReport.findMany({
      where: {
        createdAt: inPeriod,
        jobPost: { origin: JobOrigin.EXTERNAL, sourceId: { in: ids } },
      },
      select: { reason: true, status: true, dueAt: true, handledAt: true },
    }),
  ]);
  const handled = reportRows.filter((r) => r.handledAt);
  const takedowns = reportRows.filter((r) => r.reason === JobReportReason.RIGHTS_HOLDER);

  // ── Deduplication ──
  const [dupBySource, clusters, winners] = await Promise.all([
    prisma.externalJobLink.groupBy({
      by: ['sourceId', 'state'],
      where: { ...records, lastSeenAt: inPeriod },
      _count: { _all: true },
    }),
    prisma.jobDuplicateCluster.groupBy({
      by: ['status', 'matchType'],
      where: { updatedAt: inPeriod },
      _count: { _all: true },
    }),
    prisma.$queryRaw<Array<{ sourceId: string; n: bigint }>>`
      SELECT l."sourceId" AS "sourceId", COUNT(*) AS n
      FROM "JobDuplicateCluster" c JOIN "ExternalJobLink" l ON l.id = c."canonicalLinkId"
      WHERE c.status <> 'DISSOLVED' AND l."sourceId" = ANY(${ids}::text[])
      GROUP BY 1 ORDER BY 2 DESC LIMIT 20`,
  ]);
  const dupRate: Record<string, { records: number; duplicates: number }> = {};
  for (const g of dupBySource) {
    const name = byId.get(g.sourceId)?.displayName ?? g.sourceId;
    const d = (dupRate[name] ??= { records: 0, duplicates: 0 });
    d.records += g._count._all;
    if (g.state === ExternalJobState.DUPLICATE) d.duplicates += g._count._all;
  }

  // ── Employer notices ──
  const [notices, boardsByStatus, consentTimes] = await Promise.all([
    prisma.employerNotice.findMany({
      where: {
        sourceId: { in: ids },
        createdAt: inPeriod,
        status: { not: EmployerNoticeStatus.SUPERSEDED },
      },
      select: {
        status: true,
        sentAt: true,
        deliveredAt: true,
        bouncedAt: true,
        optedOutAt: true,
        consentedAt: true,
      },
    }),
    prisma.jobSourceBoard.groupBy({
      by: ['status'],
      where: { sourceId: { in: ids } },
      _count: { _all: true },
    }),
    prisma.$queryRaw<Array<{ avg_hours: number | null }>>`
      SELECT AVG(EXTRACT(EPOCH FROM (n."consentedAt" - n."sentAt")) / 3600.0) AS avg_hours
      FROM "EmployerNotice" n
      WHERE n."consentedAt" IS NOT NULL AND n."sentAt" IS NOT NULL AND n."sourceId" = ANY(${ids}::text[])
        AND n."consentedAt" >= ${current.start} AND n."consentedAt" < ${current.end}`,
  ]);
  const sent = notices.filter((n) => n.sentAt).length;

  // ── Candidate engagement ──
  const [appliedElsewhere, nativeApplications] = await Promise.all([
    prisma.externalApplication.groupBy({
      by: ['status'],
      where: { firstClickAt: inPeriod, jobPost: { sourceId: { in: ids } } },
      _count: { _all: true },
    }),
    prisma.jobApplication.count({ where: { appliedAt: inPeriod } }),
  ]);

  // ── Companies ──
  const [companiesCreated, companyJobs, matches] = await Promise.all([
    prisma.companyProfile.count({ where: { origin: CompanyOrigin.EXTERNAL, createdAt: inPeriod } }),
    prisma.externalJobLink.groupBy({
      by: ['companyId'],
      where: { ...records, state: ExternalJobState.ACTIVE, companyId: { not: null } },
      _count: { _all: true },
    }),
    prisma.companyRegistrationMatch.groupBy({
      by: ['status'],
      where: { createdAt: inPeriod },
      _count: { _all: true },
    }),
  ]);

  // ── Breakdowns (live jobs) ──
  const [byCity, byCategory, byType, byExperience, topCompanies, topTitles] = await Promise.all([
    prisma.externalJobLink.groupBy({
      by: ['city'],
      where: { ...records, state: ExternalJobState.ACTIVE },
      _count: { _all: true },
      orderBy: { _count: { city: 'desc' } },
      take: 25,
    }),
    prisma.externalJobLink.groupBy({
      by: ['functionalArea'],
      where: { ...records, state: ExternalJobState.ACTIVE },
      _count: { _all: true },
      orderBy: { _count: { functionalArea: 'desc' } },
      take: 25,
    }),
    prisma.jobPost.groupBy({
      by: ['type'],
      where: { origin: JobOrigin.EXTERNAL, status: JobStatus.OPEN, sourceId: { in: ids } },
      _count: { _all: true },
    }),
    prisma.$queryRaw<Array<{ band: string; n: bigint }>>`
      SELECT CASE
        WHEN NOT j."experienceKnown" THEN 'unknown'
        WHEN j."experienceMin" < 1 THEN '0-1'
        WHEN j."experienceMin" < 3 THEN '1-3'
        WHEN j."experienceMin" < 6 THEN '3-6'
        WHEN j."experienceMin" < 10 THEN '6-10'
        ELSE '10+' END AS band, COUNT(*) AS n
      FROM "JobPost" j
      WHERE j.origin = 'EXTERNAL' AND j.status = 'OPEN' AND j."sourceId" = ANY(${ids}::text[])
      GROUP BY 1`,
    prisma.externalJobLink.groupBy({
      by: ['companyName'],
      where: { ...records, state: ExternalJobState.ACTIVE },
      _count: { _all: true },
      orderBy: { _count: { companyName: 'desc' } },
      take: 15,
    }),
    prisma.externalJobLink.groupBy({
      by: ['title'],
      where: { ...records, state: ExternalJobState.ACTIVE },
      _count: { _all: true },
      orderBy: { _count: { title: 'desc' } },
      take: 15,
    }),
  ]);

  const active = lastDayActive(rows);
  return {
    range: {
      from: current.fromDay.toISOString().slice(0, 10),
      to: current.toDay.toISOString().slice(0, 10),
      days: current.days,
      previous:
        f.compare === 'yes'
          ? {
              from: previous.fromDay.toISOString().slice(0, 10),
              to: previous.toDay.toISOString().slice(0, 10),
            }
          : null,
    },
    filtersApply: {
      daily: ['routeId', 'sourceId', 'medium'],
      perRecord: ['routeId', 'sourceId', 'medium', 'boardId', 'city', 'category'],
    },
    engine: {
      liveNow,
      activeOnLastDay: change(active, lastDayActive(prevRows)),
      externalSharePct: pct(liveNow, liveNow + nativeLive),
      liveByRoute,
      liveBySource,
      added: change(totals.newJobs, prevTotals.newJobs),
      updated: change(totals.updatedJobs, prevTotals.updatedJobs),
      closed: change(totals.closedJobs, prevTotals.closedJobs),
      purged: change(totals.purgedJobs, prevTotals.purgedJobs),
      series: [...series.entries()].map(([day, s]) => ({ day, ...s })),
      ...engine,
    },
    funnel: {
      ...funnel,
      dropOffs: {
        parse: funnel.fetched - funnel.parsed,
        scope: funnel.parsed - funnel.inScope,
        duplicates: funnel.duplicates,
        quarantined: funnel.quarantined,
        rejected: funnel.rejected,
      },
      rejectCodes: Object.entries(rejectCodes)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 30)
        .map(([code, n]) => ({ code, n })),
    },
    freshness: {
      listLagP50Sec: avgOf(lagRows.map((r) => r.listLagP50Sec)),
      listLagP95Sec: avgOf(lagRows.map((r) => r.listLagP95Sec)),
      removeLagP95Sec: avgOf(lagRows.map((r) => r.removeLagP95Sec)),
      targetListRemoveP95Sec: 75 * 60,
      averageAgeDays:
        ageRow[0]?.avg_days !== null && ageRow[0]?.avg_days !== undefined
          ? Math.round(Number(ageRow[0].avg_days) * 10) / 10
          : null,
      softHidden: countsBy(
        softHidden.map((g) => ({ ...g, hiddenReason: g.hiddenReason ?? 'OTHER' })),
        'hiddenReason'
      ),
    },
    runs: {
      table: runsTable,
      total: change(totals.runs, prevTotals.runs),
      failed: change(totals.failedRuns, prevTotals.failedRuns),
      suspect: change(totals.suspectRuns, prevTotals.suspectRuns),
      http,
      openCircuits,
      lateOperations: lateOps,
    },
    warehouse: {
      byState: countsBy(byState, 'state'),
      backlog: backlog.map((b) => ({
        state: b.state,
        count: Number(b.n),
        avgAgeHours: b.avg_hours !== null ? Math.round(Number(b.avg_hours)) : null,
      })),
      decisions: countsBy(decisions, 'action'),
      manualDecisions: countsBy(manualDecisions, 'action'),
    },
    quality: {
      distribution: qualityBuckets.map((b) => ({
        range: `${b.bucket * 10}–${b.bucket * 10 + 9}`,
        n: Number(b.n),
      })),
      quarantined: change(totals.quarantined, prevTotals.quarantined),
      scamSignals: scamHits,
      deadLinkRatePct: pct(totals.deadLinkHits, totals.deadLinkSamples),
      deadLinkRatePrevPct: pct(prevTotals.deadLinkHits, prevTotals.deadLinkSamples),
      reports: {
        total: reportRows.length,
        byReason: reportRows.reduce<Record<string, number>>(
          (acc, r) => ((acc[r.reason] = (acc[r.reason] ?? 0) + 1), acc),
          {}
        ),
        withinSlaPct: pct(handled.filter((r) => r.handledAt! <= r.dueAt).length, handled.length),
        takedowns: takedowns.length,
        takedownsWithinSlaPct: pct(
          takedowns.filter((r) => r.handledAt && r.handledAt <= r.dueAt).length,
          takedowns.filter((r) => r.handledAt).length
        ),
      },
    },
    dedupe: {
      ratePerSource: Object.entries(dupRate).map(([source, d]) => ({
        source,
        ...d,
        ratePct: pct(d.duplicates, d.records),
      })),
      clusters: clusters.map((c) => ({
        status: c.status,
        matchType: c.matchType,
        n: c._count._all,
      })),
      reviewed: clusters
        .filter((c) => c.status === DuplicateClusterStatus.REVIEWED)
        .reduce((n, c) => n + c._count._all, 0),
      winners: winners.map((w) => ({
        source: byId.get(w.sourceId)?.displayName ?? w.sourceId,
        n: Number(w.n),
      })),
    },
    notices: {
      sent,
      delivered: notices.filter((n) => n.deliveredAt).length,
      bounced: notices.filter((n) => n.bouncedAt).length,
      optOutRatePct: pct(notices.filter((n) => n.optedOutAt).length, sent),
      consentRatePct: pct(notices.filter((n) => n.consentedAt).length, sent),
      timeToConsentHours:
        consentTimes[0]?.avg_hours !== null && consentTimes[0]?.avg_hours !== undefined
          ? Math.round(Number(consentTimes[0].avg_hours))
          : null,
      boardsByStatus: countsBy(boardsByStatus, 'status'),
      boardsLive: boardsByStatus.find((b) => b.status === JobBoardStatus.ACTIVE)?._count._all ?? 0,
    },
    engagement: {
      views: change(totals.detailViews, prevTotals.detailViews),
      applyClicks: change(totals.outboundClicks, prevTotals.outboundClicks),
      clickThroughPct: pct(totals.outboundClicks, totals.detailViews),
      uniqueClickers: change(totals.uniqueClickers, prevTotals.uniqueClickers),
      saves: change(totals.saves, prevTotals.saves),
      shares: change(sharesNow, sharesBefore),
      appliedElsewhere: countsBy(appliedElsewhere, 'status'),
      appliedElsewhereYes:
        appliedElsewhere.find((a) => a.status === ExternalApplyStatus.APPLIED)?._count._all ?? 0,
      nativeApplications,
    },
    companies: {
      created: companiesCreated,
      withLiveJobs: companyJobs.length,
      jobsPerCompany: companyJobs.length
        ? Math.round(
            (companyJobs.reduce((n, c) => n + c._count._all, 0) / companyJobs.length) * 10
          ) / 10
        : 0,
      registrationMatches: countsBy(matches, 'status'),
    },
    revenue: {
      estRevenueInr: Math.round(totals.estRevenueInr),
      costInr: Math.round(totals.costInr),
      previousEstRevenueInr: Math.round(prevTotals.estRevenueInr),
    },
    breakdowns: {
      city: byCity.map((c) => ({ key: c.city ?? 'Unknown', n: c._count._all })),
      category: byCategory.map((c) => ({ key: c.functionalArea ?? 'Unmapped', n: c._count._all })),
      jobType: byType.map((t) => ({ key: t.type, n: t._count._all })),
      experience: byExperience.map((e) => ({ key: e.band, n: Number(e.n) })),
      topCompanies: topCompanies.map((c) => ({ key: c.companyName, n: c._count._all })),
      topTitles: topTitles.map((t) => ({ key: t.title, n: t._count._all })),
    },
    bySource: sources.map((s) => {
      const own = rows.filter((r) => r.sourceId === s.id);
      const t = sumRows(own);
      return {
        sourceId: s.id,
        source: s.displayName,
        route: s.route.key,
        medium: s.medium,
        active: lastDayActive(own),
        added: t.newJobs,
        closed: t.closedJobs,
        published: t.published,
        clicks: t.outboundClicks,
        views: t.detailViews,
        deadLinkRatePct: pct(t.deadLinkHits, t.deadLinkSamples),
        estRevenueInr: Math.round(t.estRevenueInr),
      };
    }),
    today: await today(ids),
  };
}

/** Live counters for today (the rollup covers yesterday and before). */
async function today(sourceIds: string[]) {
  const start = istDayStart();
  const [published, closed, clicks, runs] = await Promise.all([
    prisma.externalJobLink.count({
      where: { sourceId: { in: sourceIds }, publishedAt: { gte: start } },
    }),
    prisma.externalJobLink.count({
      where: { sourceId: { in: sourceIds }, closedAt: { gte: start } },
    }),
    prisma.jobOutboundClick.count({
      where: { sourceId: { in: sourceIds }, createdAt: { gte: start }, outcome: 'REDIRECTED' },
    }),
    prisma.jobIngestRun.count({
      where: { sourceId: { in: sourceIds }, startedAt: { gte: start }, dryRun: false },
    }),
  ]);
  return { published, closed, applyClicks: clicks, runs };
}

// ── Export ─────────────────────────────────────────────────────────────

const DAILY_COLUMNS = [
  'day',
  'source',
  'route',
  'activeJobs',
  ...FLOW_KEYS,
  'listLagP50Sec',
  'listLagP95Sec',
  'removeLagP95Sec',
  'estRevenueInr',
  'costInr',
];

/** The period's daily rows per source, and a summary sheet (XLSX) or the rows alone (CSV). */
export async function exportAnalytics(
  f: AnalyticsFilter,
  format: 'csv' | 'xlsx'
): Promise<{ buffer: Buffer; mime: string; ext: string }> {
  const { current } = rangeOf(f);
  const sources = await sourcesInScope(f);
  const byId = new Map(sources.map((s) => [s.id, s]));
  const rows = await prisma.jobSourceDailyStat.findMany({
    where: {
      sourceId: { in: sources.map((s) => s.id) },
      day: { gte: current.fromDay, lte: current.toDay },
    },
    orderBy: [{ day: 'asc' }, { sourceId: 'asc' }],
  });
  const table = rows.map((r) => ({
    day: r.day.toISOString().slice(0, 10),
    source: byId.get(r.sourceId)?.key ?? r.sourceId,
    route: byId.get(r.sourceId)?.route.key ?? '',
    activeJobs: r.activeJobs,
    ...Object.fromEntries(FLOW_KEYS.map((k) => [k, r[k]])),
    listLagP50Sec: r.listLagP50Sec ?? '',
    listLagP95Sec: r.listLagP95Sec ?? '',
    removeLagP95Sec: r.removeLagP95Sec ?? '',
    estRevenueInr: r.estRevenueInr !== null ? Number(r.estRevenueInr) : '',
    costInr: r.costInr !== null ? Number(r.costInr) : '',
  }));
  if (format === 'csv') {
    return {
      buffer: Buffer.from(formatCsv(DAILY_COLUMNS, table), 'utf8'),
      mime: 'text/csv; charset=utf-8',
      ext: 'csv',
    };
  }
  const data = await analytics(f);
  const workbook = new ExcelJS.Workbook();
  const summary = workbook.addWorksheet('Summary');
  summary.columns = [
    { header: 'Measure', key: 'measure', width: 40 },
    { header: 'This period', key: 'current', width: 16 },
    { header: 'Previous period', key: 'previous', width: 16 },
    { header: 'Change %', key: 'delta', width: 12 },
  ];
  const add = (
    measure: string,
    c: { current: number; previous: number; deltaPct: number | null }
  ) =>
    summary.addRow({ measure, current: c.current, previous: c.previous, delta: c.deltaPct ?? '' });
  add('Live external jobs (last day)', data.engine.activeOnLastDay);
  add('Jobs added', data.engine.added);
  add('Jobs updated', data.engine.updated);
  add('Jobs closed', data.engine.closed);
  add('Jobs purged', data.engine.purged);
  add('Job page visits', data.engagement.views);
  add('Apply clicks', data.engagement.applyClicks);
  add('Unique clickers', data.engagement.uniqueClickers);
  add('Saves', data.engagement.saves);
  add('Runs', data.runs.total);
  add('Failed runs', data.runs.failed);
  add('Suspect runs', data.runs.suspect);
  summary.addRow({});
  summary.addRow({
    measure: 'Dead-link rate %',
    current: data.quality.deadLinkRatePct ?? '',
    previous: data.quality.deadLinkRatePrevPct ?? '',
  });
  summary.addRow({ measure: 'Click-through %', current: data.engagement.clickThroughPct ?? '' });
  summary.addRow({
    measure: 'External share of live jobs %',
    current: data.engine.externalSharePct ?? '',
  });
  summary.addRow({ measure: 'Engine uptime %', current: data.engine.uptimePct ?? '' });
  const daily = workbook.addWorksheet('Daily by source');
  daily.columns = DAILY_COLUMNS.map((c) => ({
    header: c,
    key: c,
    width: Math.max(12, c.length + 2),
  }));
  for (const r of table) daily.addRow(r);
  const bySource = workbook.addWorksheet('By source');
  const sourceCols = [
    'source',
    'route',
    'medium',
    'active',
    'added',
    'closed',
    'published',
    'clicks',
    'views',
    'deadLinkRatePct',
    'estRevenueInr',
  ];
  bySource.columns = sourceCols.map((c) => ({
    header: c,
    key: c,
    width: Math.max(12, c.length + 2),
  }));
  for (const r of data.bySource) bySource.addRow(r);
  const rejects = workbook.addWorksheet('Reject reasons');
  rejects.columns = [
    { header: 'code', key: 'code', width: 36 },
    { header: 'n', key: 'n', width: 12 },
  ];
  for (const r of data.funnel.rejectCodes) rejects.addRow(r);
  return {
    buffer: Buffer.from(await workbook.xlsx.writeBuffer()),
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ext: 'xlsx',
  };
}
