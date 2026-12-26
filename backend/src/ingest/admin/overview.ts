import {
  ExternalJobState,
  IngestOperation,
  IngestRunStatus,
  JobReportStatus,
  JobRouteStatus,
  JobSourceStatus,
  OptOutRequestStatus,
  type JobRoute,
  type JobSource,
  type JobSourceOperation,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { AppError } from '../../middleware/error';
import { WEBSITE_CHECKS, takenToday } from '../discovery/pace';
import { codeMasterOn, setEngineState } from '../engine';
import { lastProxyState } from '../http/proxy-watch';
import { discoveryHeld, limitUse } from '../limits';
import {
  getGlobalSettings,
  updateGlobalSettings,
  type EngineState,
} from '../policy/global-settings';
import { resolveSourcePolicy, silentAfterHours } from '../policy/source-policy';
import { restoreSoftHidden, softHide, SoftHideReason } from '../persist/lifecycle';
import { ALL_INGEST_QUEUES } from '../queues';
import { lastPageOneAudit } from '../seo/page-one-audit';
import { countsBy, istDayStart } from './util';

/**
 * The Overview page (free-routes §3.10, §3.13): engine state and its
 * controls, KPIs, a health light per route and source, today's runs, and the
 * queues that need someone.
 */

export type HealthLight = 'green' | 'amber' | 'red' | 'grey';

interface HealthInput {
  source: Pick<
    JobSource,
    | 'status'
    | 'category'
    | 'legalBasis'
    | 'policy'
    | 'lastSuccessAt'
    | 'lastRunAt'
    | 'consecutiveFailures'
    | 'circuitOpenUntil'
    | 'blockedSince'
    | 'createdAt'
  >;
  route: Pick<JobRoute, 'status' | 'defaults'>;
  fetchOp?: Pick<JobSourceOperation, 'enabled' | 'intervalMinutes' | 'mode'> | null;
  suspectOpen: number;
}

/** A source's health light and the reason for it. */
export function sourceHealth(
  input: HealthInput,
  now = new Date()
): { light: HealthLight; reason: string } {
  const { source, route, fetchOp } = input;
  if (route.status === JobRouteStatus.PAUSED) return { light: 'grey', reason: 'Route paused' };
  if (source.status !== JobSourceStatus.ACTIVE) {
    return { light: 'grey', reason: source.status.toLowerCase() };
  }
  if (source.blockedSince) {
    return { light: 'red', reason: 'Blocked by the source (403 or a challenge page)' };
  }
  if (source.circuitOpenUntil && source.circuitOpenUntil > now) {
    return { light: 'red', reason: 'Circuit open' };
  }
  if (source.consecutiveFailures >= 3) {
    return { light: 'red', reason: `${source.consecutiveFailures} failed runs in a row` };
  }
  const cadence = fetchOp?.intervalMinutes ?? 60;
  const policy = resolveSourcePolicy({
    category: source.category,
    routeDefaults: route.defaults,
    sourcePolicy: source.policy,
    licence: { legalBasis: source.legalBasis, publicApiFullText: false },
  });
  const silentHours = silentAfterHours(policy, cadence);
  const since = source.lastSuccessAt ?? source.createdAt;
  const ageHours = (now.getTime() - since.getTime()) / 3_600_000;
  const scheduled = fetchOp?.enabled && fetchOp.mode === 'AUTO';
  if (scheduled && ageHours > silentHours) {
    return { light: 'red', reason: `No successful run for ${Math.round(ageHours)} h` };
  }
  if (input.suspectOpen > 0) {
    return { light: 'amber', reason: `${input.suspectOpen} suspect run(s) to decide` };
  }
  if (source.consecutiveFailures > 0) return { light: 'amber', reason: 'The last run failed' };
  if (scheduled && ageHours > Math.max(3, (3 * cadence) / 60)) {
    return { light: 'amber', reason: `Last success ${Math.round(ageHours)} h ago` };
  }
  return { light: 'green', reason: 'Healthy' };
}

const WORST: Record<HealthLight, number> = { red: 3, amber: 2, green: 1, grey: 0 };

/** Every source with its health, grouped under its route. */
export async function healthBoard() {
  const [routes, ops, suspect, live] = await Promise.all([
    prisma.jobRoute.findMany({
      orderBy: [{ sortOrder: 'asc' }, { key: 'asc' }],
      include: {
        sources: {
          where: { status: { not: JobSourceStatus.REMOVED } },
          orderBy: { displayName: 'asc' },
        },
      },
    }),
    prisma.jobSourceOperation.findMany({ where: { operation: IngestOperation.FETCH_NEW } }),
    prisma.jobIngestRun.groupBy({
      by: ['sourceId'],
      where: { status: IngestRunStatus.SUSPECT, suspectDecision: null },
      _count: { _all: true },
    }),
    prisma.externalJobLink.groupBy({
      by: ['sourceId'],
      where: { state: ExternalJobState.ACTIVE },
      _count: { _all: true },
    }),
  ]);
  const opBySource = new Map(ops.map((o) => [o.sourceId, o]));
  const suspectBySource = countsBy(suspect, 'sourceId');
  const liveBySource = countsBy(live, 'sourceId');
  const now = new Date();
  return routes.map((route) => {
    const sources = route.sources.map((s) => {
      const health = sourceHealth(
        {
          source: s,
          route,
          fetchOp: opBySource.get(s.id) ?? null,
          suspectOpen: suspectBySource[s.id] ?? 0,
        },
        now
      );
      return {
        id: s.id,
        key: s.key,
        displayName: s.displayName,
        kind: s.kind,
        medium: s.medium,
        status: s.status,
        publishMode: s.publishMode ?? route.publishMode,
        lastRunAt: s.lastRunAt,
        lastSuccessAt: s.lastSuccessAt,
        lastError: s.lastError,
        live: liveBySource[s.id] ?? 0,
        health,
      };
    });
    const worst = sources.reduce<HealthLight>(
      (w, s) => (WORST[s.health.light] > WORST[w] ? s.health.light : w),
      'grey'
    );
    return {
      id: route.id,
      key: route.key,
      name: route.name,
      status: route.status,
      publishMode: route.publishMode,
      legalBasis: route.legalBasis,
      live: sources.reduce((n, s) => n + s.live, 0),
      health: route.status === JobRouteStatus.PAUSED ? ('grey' as HealthLight) : worst,
      sources,
    };
  });
}

/**
 * How the crawler reaches other sites today: its proxy, the day's limits, and
 * whether discovery waits for tomorrow. A part that can't be read is left out
 * rather than failing the page.
 */
async function crawlToday() {
  const [proxy, limits, checked, held] = await Promise.all([
    lastProxyState(),
    limitUse().catch(() => null),
    takenToday(WEBSITE_CHECKS).catch(() => null),
    discoveryHeld({ websites: true }).catch(() => null),
  ]);
  return { proxy, limits, websitesChecked: checked, discoveryHeld: held };
}

/** Everything the Overview page shows. */
export async function overview() {
  const today = istDayStart();
  const now = new Date();
  const [
    settings,
    codeOn,
    states,
    publishedToday,
    closedToday,
    newToday,
    changesToday,
    clicksToday,
    runsToday,
    suspectOpen,
    reportsOpen,
    reportsLate,
    requestsOpen,
    requestsLate,
    noticeBoards,
    boardsToReview,
    nativeLive,
    health,
    recentRuns,
    pageOne,
    crawl,
  ] = await Promise.all([
    getGlobalSettings({ fresh: true }),
    codeMasterOn(),
    prisma.externalJobLink.groupBy({ by: ['state'], _count: { _all: true } }),
    prisma.externalJobLink.count({ where: { publishedAt: { gte: today } } }),
    prisma.externalJobLink.count({ where: { closedAt: { gte: today } } }),
    prisma.externalJobLink.count({ where: { createdAt: { gte: today } } }),
    prisma.ingestChangeEvent.count({ where: { createdAt: { gte: today } } }),
    prisma.jobOutboundClick.count({ where: { createdAt: { gte: today }, outcome: 'REDIRECTED' } }),
    prisma.jobIngestRun.groupBy({
      by: ['status'],
      where: { startedAt: { gte: today }, dryRun: false },
      _count: { _all: true },
    }),
    prisma.jobIngestRun.count({
      where: { status: IngestRunStatus.SUSPECT, suspectDecision: null },
    }),
    prisma.jobReport.count({
      where: { status: JobReportStatus.OPEN, jobPost: { origin: 'EXTERNAL' } },
    }),
    prisma.jobReport.count({
      where: { status: JobReportStatus.OPEN, dueAt: { lt: now }, jobPost: { origin: 'EXTERNAL' } },
    }),
    prisma.employerOptOutRequest.count({ where: { status: OptOutRequestStatus.OPEN } }),
    prisma.employerOptOutRequest.count({
      where: { status: OptOutRequestStatus.OPEN, dueAt: { lt: now } },
    }),
    prisma.jobSourceBoard.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.jobSourceBoard.count({ where: { status: 'CANDIDATE' } }),
    prisma.jobPost.count({ where: { origin: 'NATIVE', status: 'OPEN' } }),
    healthBoard(),
    prisma.jobIngestRun.findMany({
      where: { startedAt: { gte: today } },
      orderBy: { startedAt: 'desc' },
      take: 25,
      include: {
        source: { select: { key: true, displayName: true } },
        board: { select: { boardKey: true, displayName: true } },
      },
    }),
    lastPageOneAudit().catch(() => null),
    crawlToday(),
  ]);
  const byState = countsBy(states, 'state');
  const live = byState[ExternalJobState.ACTIVE] ?? 0;
  const queues = await Promise.all(
    ALL_INGEST_QUEUES.map(async (q) => {
      try {
        const c = await q.getJobCounts('waiting', 'active', 'delayed', 'failed');
        return { name: q.name, ...c };
      } catch {
        return { name: q.name, waiting: 0, active: 0, delayed: 0, failed: 0 };
      }
    })
  );
  return {
    engine: {
      state: settings.state,
      codeSwitchOn: codeOn,
      changedAt: settings.stateChangedAt,
      changedBy: settings.stateChangedBy,
      reason: settings.stateReason,
      hideAll: settings.hideAll,
      counselCleared: settings.counselCleared,
      publishSharePct: settings.publishSharePct,
      globalMaxActive: settings.globalMaxActive,
    },
    crawl: {
      ...crawl,
      websitesPerDay: settings.discoveryWebsitesPerDay,
      nameProbesPerDay: settings.discoveryNameProbesPerDay,
    },
    kpis: {
      live,
      softHidden: byState[ExternalJobState.HIDDEN_TEMP] ?? 0,
      staged: byState[ExternalJobState.STAGED] ?? 0,
      held: byState[ExternalJobState.HELD] ?? 0,
      quarantined: byState[ExternalJobState.QUARANTINED] ?? 0,
      duplicates: byState[ExternalJobState.DUPLICATE] ?? 0,
      externalShare:
        live + nativeLive > 0 ? Math.round((live / (live + nativeLive)) * 1000) / 10 : 0,
      capUsedPct:
        settings.globalMaxActive > 0
          ? Math.round((live / settings.globalMaxActive) * 1000) / 10
          : 0,
      // The weekly page-one audit: employers' jobs on page one of their own searches.
      pageOne,
      today: {
        fetchedNew: newToday,
        published: publishedToday,
        closed: closedToday,
        changes: changesToday,
        applyClicks: clicksToday,
        runs: countsBy(runsToday, 'status'),
      },
    },
    attention: {
      suspectRuns: suspectOpen,
      quarantine: byState[ExternalJobState.QUARANTINED] ?? 0,
      boardsToReview,
      reports: { open: reportsOpen, overdue: reportsLate },
      optOutRequests: { open: requestsOpen, overdue: requestsLate },
      boards: countsBy(noticeBoards, 'status'),
    },
    queues,
    health,
    recentRuns: recentRuns.map((r) => ({
      id: r.id,
      source: r.source,
      board: r.board,
      operation: r.operation,
      trigger: r.trigger,
      status: r.status,
      dryRun: r.dryRun,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      fetched: r.fetched,
      created: r.created,
      updated: r.updated,
      published: r.published,
      closed: r.closed,
      errors: r.errors,
    })),
  };
}

const TRANSITIONS: Record<
  'start' | 'pause' | 'resume' | 'stop',
  { from: EngineState[]; to: EngineState }
> = {
  start: { from: ['STOPPED'], to: 'RUNNING' },
  pause: { from: ['RUNNING'], to: 'PAUSED' },
  resume: { from: ['PAUSED'], to: 'RUNNING' },
  stop: { from: ['RUNNING', 'PAUSED'], to: 'STOPPED' },
};

/** Start, pause, resume or stop the engine (§3.13 "Engine state"). */
export async function engineAction(
  action: keyof typeof TRANSITIONS,
  actorId: string,
  reason?: string | null
) {
  const current = await getGlobalSettings({ fresh: true });
  const t = TRANSITIONS[action];
  if (!t.from.includes(current.state)) {
    throw new AppError(
      `The engine is ${current.state.toLowerCase()}: it cannot ${action}`,
      409,
      'ENGINE_STATE'
    );
  }
  if (t.to === 'RUNNING') {
    // Nothing leaves without the crawler's proxy: an engine started without it would only
    // cancel its runs, one after another
    const proxy = await lastProxyState();
    if (!proxy?.up) {
      throw new AppError(
        proxy?.problem
          ? `The crawler's proxy can't be used, so the engine can't ${action}: ${proxy.problem}`
          : `The crawler's proxy wasn't checked in the last minutes, so the engine can't ${action}. Is the ingest worker running?`,
        409,
        'ENGINE_NO_PROXY'
      );
    }
  }
  const next = await setEngineState(t.to, actorId, reason ?? null);
  return { state: next.state, codeSwitchOn: await codeMasterOn() };
}

/**
 * "Hide all external jobs" (master §9.14): soft-hide every live external job
 * and stop publishing; turning it off restores exactly what it hid.
 */
export async function setHideAll(active: boolean, actorId: string) {
  const current = await getGlobalSettings({ fresh: true });
  if (current.hideAll.active === active) return { active, changed: 0 };
  await updateGlobalSettings(
    {
      hideAll: {
        active,
        at: active ? new Date().toISOString() : null,
        by: active ? actorId : null,
      },
    },
    actorId
  );
  const changed = active
    ? await softHide({}, SoftHideReason.GLOBAL_HIDE, actorId)
    : await restoreSoftHidden({}, [SoftHideReason.GLOBAL_HIDE]);
  logger.warn(`Hide all external jobs ${active ? 'ON' : 'OFF'} by ${actorId}: ${changed} job(s)`);
  return { active, changed };
}
