import os from 'os';
import path from 'path';
import fs from 'fs';
import type { Prisma } from '@prisma/client';
import {
  ExternalJobState,
  IngestBulkJobStatus,
  IngestOperation,
  IngestRunStatus,
  IngestTrigger,
  JobOrigin,
  JobReportStatus,
  JobBoardStatus,
  JobScheduledRunStatus,
  JobSourceStatus,
  JobStatus,
  OptOutRequestStatus,
} from '@prisma/client';
import { countSourceVisits } from '../analytics/job-visits';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { ingestDispatchQueue } from './queues';
import { dispatchDue } from './scheduler/dispatcher';
import { boardSourceFreshness, type BoardTiming } from './scheduler/board-freshness';
import { usesBoards } from './connectors/registry';
import { requeueLostRuns } from './scheduler/lost-runs';
import { ttlSweep } from './reconcile/expiry';
import { watchSilentSources } from './reconcile/silent-sources';
import { sampleDeadLinks } from './reconcile/liveness';
import { processNoticePeriods } from './notices/notices';
import { flushChangeNotifications, maybeSendDailyDigest, notifyAdmins } from './notify/admin';
import { workItem } from '../services/staff-work-items';
import { reevaluateStaged } from './warehouse/actions';
import { expirePins } from './warehouse/edit';
import { fingerprintSeeds, probeNamesForAll } from './discovery/discover';
import { WEBSITE_CHECKS, takeDue } from './discovery/pace';
import { reportEngineState, runAllowed } from './engine';
import { refreshCircuitGauge } from './http/circuit';
import { crawlAs, type CrawlPurpose } from './http/crawl-context';
import { requestLogWaitSeconds } from './http/request-log';
import { discoveryHeld, limitUse } from './limits';
import {
  ingestActiveJobs,
  ingestBacklog,
  ingestCadenceSeconds,
  ingestCircuitOpen,
  ingestLastSuccess,
  ingestLimitDaysReached,
  ingestLimitMax,
  ingestLimitUsed,
  ingestRequestLogWait,
  ingestSlaAtRisk,
} from './metrics';
import { getGlobalSettings } from './policy/global-settings';

/**
 * The engine's recurring housekeeping (free-routes §3.1): repeatable jobs on
 * the ingest-dispatch queue, run by the ingest worker. They live on the
 * engine's own queue, so the API's recurring-job sync never touches them.
 */

export const HOUSEKEEPING: Array<{ name: string; pattern: string }> = [
  { name: 'dispatch', pattern: '* * * * *' },
  { name: 'metrics', pattern: '* * * * *' },
  { name: 'change-notify', pattern: '*/5 * * * *' },
  // Sources gone silent: their jobs stay up, the outage guard watches (reconcile/silent-sources.ts)
  { name: 'silent-sources', pattern: '*/10 * * * *' },
  { name: 'sla-check', pattern: '*/10 * * * *' },
  { name: 'stuck-runs', pattern: '*/10 * * * *' },
  { name: 'ttl-sweep', pattern: '*/15 * * * *' },
  { name: 'notices', pattern: '*/15 * * * *' },
  { name: 'change-digest', pattern: '2 * * * *' },
  { name: 'staged-reeval', pattern: '17 * * * *' },
  { name: 'pin-expiry', pattern: '23 * * * *' },
  { name: 'resolve-closed-reports', pattern: '41 * * * *' },
  { name: 'daily-stats', pattern: '25 0 * * *' },
  { name: 'retention', pattern: '15 3 * * *' },
  // Discovery's pace (owner decision, 23 Nov 2026): every five minutes, what is
  // due by the clock of Settings → website checks a day and name probes a day
  // per ATS (discovery/pace.ts), and of the website lookups on Wikipedia for
  // seeds that have none; daily, the companies on Hire Adda as seeds.
  { name: 'discovery-fingerprint', pattern: '*/5 * * * *' },
  { name: 'discovery-name-probes', pattern: '*/5 * * * *' },
  { name: 'discovery-seed-websites', pattern: '*/5 * * * *' },
  // Hourly: a hidden copy whose live copy closed takes its place (warehouse/actions.ts)
  { name: 'promote-copies', pattern: '27 * * * *' },
  { name: 'discovery-company-seeds', pattern: '10 3 * * *' },
  { name: 'dead-link-sample', pattern: '30 4 * * *' },
  { name: 'licence-check', pattern: '0 10 * * *' },
  { name: 'weekly-report', pattern: '0 9 * * 1' },
  { name: 'indexnow-flush', pattern: '*/10 * * * *' },
  { name: 'google-indexing', pattern: '7 * * * *' },
  // Jobs posted here whose JobPosting appeared, changed or went, for the line above
  { name: 'google-native-jobs', pattern: '*/10 * * * *' },
  { name: 'seo-promote', pattern: '30 5 * * *' },
  { name: 'staged-pool', pattern: '45 3 * * *' },
  { name: 'gov-watch', pattern: '15 */3 * * *' },
  // Mondays: are employers' jobs still on page one of their own searches? (§3.8)
  { name: 'page-one-audit', pattern: '45 4 * * 1' },
  // Hourly: logos and covers for unclaimed companies not branded yet, or due a check
  { name: 'company-branding', pattern: '50 * * * *' },
  // Only does anything after a functional-area rule changes, then a batch at a time
  { name: 'reclassify-areas', pattern: '*/5 * * * *' },
  // Likewise after a scam rule changes (SCAM_RULES_VERSION)
  { name: 'rescore-scam', pattern: '*/5 * * * *' },
  // Only does anything after the title rules change, then a batch at a time
  { name: 'retitle', pattern: '*/5 * * * *' },
  // Stored jobs' descriptions read for degrees, batches, notice, walk-ins and
  // pay (pipeline/requirements-walk.ts): at night, until every job is read,
  // then only after REQUIREMENTS_RULES_VERSION moves. The database only.
  { name: 'read-requirements', pattern: '*/5 1-6 * * *' },
  // Once after a rule set changes (PLACE_RULES_VERSION, DESCRIPTION_RULES_VERSION,
  // TITLE_LENGTH_RULES_VERSION, QUALITY_BACKFILL_VERSION): its rejections decided again
  { name: 'reconsider', pattern: '*/5 * * * *' },
  // Those rejections their board no longer lists: read again from their own page
  { name: 'recheck-rejected', pattern: '*/10 * * * *' },
  // Descriptions stored as entity-encoded HTML, processed again until none is
  // left (ENCODED_DESCRIPTIONS_VERSION, pipeline/fix-encoded-descriptions.ts)
  { name: 'fix-encoded-descriptions', pattern: '*/5 * * * *' },
  // Once after the board key rules change (BOARD_KEY_RULES_VERSION): malformed boards merged, renamed or rejected
  { name: 'repair-board-keys', pattern: '*/5 * * * *' },
  // Connect your ATS: read a waiting company's own website for its board (connect-ownership.ts)
  { name: 'connect-checks', pattern: '*/2 * * * *' },
  // The crawler's way out: a page of ours fetched through its proxy (http/proxy-watch.ts)
  { name: 'proxy-check', pattern: '* * * * *' },
  // The crawler's own log: each finished day made one file, days past 180 deleted
  { name: 'request-log', pattern: '40 6 * * *' },
];

/** What the jobs that reach other sites do it for (http/crawl-context.ts). */
const CRAWLS: Partial<Record<string, CrawlPurpose>> = {
  'discovery-fingerprint': 'discovery',
  'discovery-name-probes': 'discovery',
  'discovery-seed-websites': 'discovery',
  'dead-link-sample': 'link-check',
  'gov-watch': 'government',
  'company-branding': 'logo',
  'recheck-rejected': 'recheck',
  'connect-checks': 'connect',
};

/** Register (or update) every housekeeping job on the dispatch queue; drop unknown ones. */
export async function registerHousekeeping(): Promise<number> {
  const names = new Set(HOUSEKEEPING.map((h) => h.name));
  for (const h of HOUSEKEEPING) {
    await ingestDispatchQueue.upsertJobScheduler(
      h.name,
      { pattern: h.pattern, tz: 'Asia/Kolkata' },
      { name: h.name, data: {} }
    );
  }
  for (const s of await ingestDispatchQueue.getJobSchedulers()) {
    if (!names.has(s.key)) await ingestDispatchQueue.removeJobScheduler(s.key).catch(() => {});
  }
  return HOUSEKEEPING.length;
}

/**
 * Seeds looked up on Wikipedia a day (at most three articles each, most of which
 * don't exist, so they count toward the day's missing pages): those with no
 * website, and those whose website is gone. Never more than the website checks
 * they feed.
 */
const LOOKUPS_PER_DAY = 100;

function workDir(name: string): string {
  const dir = path.join(
    process.env.INGEST_WORK_DIR ?? path.join(os.tmpdir(), 'ingest'),
    `hk-${name}-${Date.now()}`
  );
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Whether scheduled work that reaches other sites may go on: the code master
 * on and the engine RUNNING. Asked again between pages, so a stop ends it there.
 */
async function scheduledRunsAllowed(): Promise<boolean> {
  return (await runAllowed(IngestTrigger.SCHEDULE, false)).ok;
}

/** Run one housekeeping job by name. */
export async function runHousekeeping(name: string): Promise<unknown> {
  const purpose = CRAWLS[name];
  return purpose ? crawlAs({ purpose }, () => runJob(name)) : runJob(name);
}

async function runJob(name: string): Promise<unknown> {
  switch (name) {
    case 'dispatch':
      return dispatchDue();
    case 'metrics':
      return updateGauges();
    case 'change-notify':
      return flushChangeNotifications();
    // 'stale-fuse' was its name until 18 Nov 2026: a schedule a worker still running the old code adds back
    case 'silent-sources':
    case 'stale-fuse':
      return watchSilentSources();
    case 'sla-check':
      return slaCheck();
    case 'stuck-runs': {
      const aborted = await abortStuckRuns();
      return { aborted, requeued: await requeueLostRuns() };
    }
    case 'ttl-sweep':
      return ttlSweep();
    case 'notices':
      return processNoticePeriods();
    case 'change-digest':
      return maybeSendDailyDigest();
    case 'staged-reeval':
      return reevaluateStaged();
    case 'pin-expiry':
      return expirePins();
    case 'daily-stats':
      return rollupDailyStats();
    case 'retention':
      return retention();
    case 'discovery-fingerprint': {
      // It crawls employers' sites, so it follows the switches a scheduled
      // run does: the code master on and the engine RUNNING.
      const allowed = await runAllowed(IngestTrigger.SCHEDULE, false);
      if (!allowed.ok) return { seeds: 0, boards: 0, skipped: allowed.reason };
      const perDay = (await getGlobalSettings()).discoveryWebsitesPerDay;
      if (perDay === 0) {
        return { seeds: 0, boards: 0, skipped: 'Website checks are off (Settings)' };
      }
      const held = await discoveryHeld({ websites: true });
      if (held) return { seeds: 0, boards: 0, skipped: held };
      const dir = workDir(name);
      try {
        return await fingerprintSeeds({
          workDir: dir,
          batch: () => takeDue(WEBSITE_CHECKS, perDay),
        });
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
    case 'discovery-name-probes': {
      // Its guesses reach the ATSs' public APIs: the same switches as a scheduled run.
      const allowed = await runAllowed(IngestTrigger.SCHEDULE, false);
      if (!allowed.ok) return { sources: 0, boards: 0, skipped: allowed.reason };
      const perDay = (await getGlobalSettings()).discoveryNameProbesPerDay;
      if (perDay === 0) {
        return { sources: 0, boards: 0, skipped: 'Name probes are off (Settings)' };
      }
      const held = await discoveryHeld();
      if (held) return { sources: 0, boards: 0, skipped: held };
      const dir = workDir(name);
      try {
        return await probeNamesForAll({ perDay, workDir: dir });
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
    case 'discovery-seed-websites': {
      // It reads Wikipedia's articles, and feeds the website checks: their switches.
      const allowed = await runAllowed(IngestTrigger.SCHEDULE, false);
      if (!allowed.ok) return { looked: 0, found: 0, skipped: allowed.reason };
      const perDay = Math.min(LOOKUPS_PER_DAY, (await getGlobalSettings()).discoveryWebsitesPerDay);
      if (perDay === 0) {
        return { looked: 0, found: 0, skipped: 'Website checks are off (Settings)' };
      }
      const held = await discoveryHeld();
      if (held) return { looked: 0, found: 0, skipped: held };
      const batch = await takeDue('lookups', perDay);
      if (batch === 0) return { looked: 0, found: 0, skipped: 'None is due yet' };
      const { findSeedWebsites, relookDeadWebsites } = await import('./discovery/seed-websites');
      const missing = await findSeedWebsites({ batch });
      // …and a new website for those whose website no longer exists
      const left = batch - missing.looked;
      const dead = left > 0 ? await relookDeadWebsites({ batch: left }) : { looked: 0, found: 0 };
      return { ...missing, deadLooked: dead.looked, deadFound: dead.found };
    }
    case 'promote-copies': {
      // The database and publishing only: no request leaves.
      const { promoteStrandedCopies } = await import('./warehouse/actions');
      return promoteStrandedCopies();
    }
    case 'discovery-company-seeds': {
      // The database only: no request leaves.
      const { seedsFromCompanies } = await import('./discovery/company-seeds');
      return seedsFromCompanies();
    }
    case 'company-branding': {
      // It reads employers' job pages and careers APIs: the same switches as a scheduled run.
      const allowed = await runAllowed(IngestTrigger.SCHEDULE, false);
      if (!allowed.ok) return { checked: 0, skipped: allowed.reason };
      const { brandDueCompanies } = await import('./companies/branding');
      return brandDueCompanies();
    }
    case 'reclassify-areas': {
      const { reclassifyAreas } = await import('./pipeline/reclassify');
      return reclassifyAreas();
    }
    case 'rescore-scam': {
      const { rescoreScam } = await import('./pipeline/rescore');
      return rescoreScam();
    }
    case 'reconsider': {
      const { reconsiderRules } = await import('./pipeline/reconsider');
      return reconsiderRules();
    }
    case 'recheck-rejected': {
      const { recheckRejected } = await import('./pipeline/recheck-rejected');
      return recheckRejected();
    }
    case 'fix-encoded-descriptions': {
      const { fixEncodedDescriptions } = await import('./pipeline/fix-encoded-descriptions');
      return fixEncodedDescriptions();
    }
    case 'retitle': {
      const { retitleJobs } = await import('./pipeline/retitle');
      return retitleJobs();
    }
    case 'read-requirements': {
      // The database only: no request leaves.
      const { readStoredRequirements } = await import('./pipeline/requirements-walk');
      return readStoredRequirements();
    }
    case 'repair-board-keys': {
      const { repairBoardKeys } = await import('./discovery/repair-board-keys');
      return repairBoardKeys();
    }
    case 'connect-checks': {
      const { runConnectChecks } = await import('./connect-ownership');
      return runConnectChecks();
    }
    case 'dead-link-sample': {
      // It reads job pages on employers' sites and job boards (23 Nov 2026):
      // the switches a scheduled run follows, asked again before each page.
      const allowed = await runAllowed(IngestTrigger.SCHEDULE, false);
      if (!allowed.ok) return { sampled: 0, skipped: allowed.reason };
      return sampleDeadLinks({ keepGoing: scheduledRunsAllowed });
    }
    case 'licence-check':
      return licenceCheck();
    case 'resolve-closed-reports': {
      const { resolveReportsOnClosedJobs } = await import('./reports');
      return resolveReportsOnClosedJobs();
    }
    case 'weekly-report': {
      const { sendWeeklyReport } = await import('./notify/weekly-report');
      return sendWeeklyReport();
    }
    case 'indexnow-flush': {
      const { flushIndexNow } = await import('./seo/ramp');
      return flushIndexNow();
    }
    case 'google-indexing': {
      const { flushGoogleIndexing } = await import('./seo/ramp');
      return flushGoogleIndexing();
    }
    case 'google-native-jobs': {
      const { queueNativeJobChanges } = await import('./seo/google-native');
      return queueNativeJobChanges();
    }
    case 'seo-promote': {
      const { promoteIndexable } = await import('./seo/ramp');
      return promoteIndexable();
    }
    case 'staged-pool':
      return trimStagedPool();
    case 'page-one-audit': {
      const { runPageOneAudit } = await import('./seo/page-one-audit');
      return runPageOneAudit();
    }
    case 'gov-watch': {
      // It reads government recruitment pages (23 Nov 2026): the same
      // switches, asked again before each page.
      const allowed = await runAllowed(IngestTrigger.SCHEDULE, false);
      if (!allowed.ok) return { checked: 0, newLinks: 0, skipped: allowed.reason };
      const { runGovWatches } = await import('./government/watch');
      return runGovWatches({ keepGoing: scheduledRunsAllowed });
    }
    case 'proxy-check': {
      const { checkProxy } = await import('./http/proxy-watch');
      return checkProxy();
    }
    case 'request-log': {
      const { bundleRequestLog } = await import('./http/request-log');
      return bundleRequestLog();
    }
    default:
      logger.warn(`Unknown ingest housekeeping job "${name}"`);
      return null;
  }
}

/** Gauges for the dashboard and alerts. */
async function updateGauges(): Promise<void> {
  await reportEngineState();
  await reportCrawl();
  const [quarantine, staged, held, review] = await Promise.all([
    prisma.externalJobLink.count({ where: { state: ExternalJobState.QUARANTINED } }),
    prisma.externalJobLink.count({ where: { state: ExternalJobState.STAGED } }),
    prisma.externalJobLink.count({ where: { state: ExternalJobState.HELD } }),
    prisma.externalJobLink.count({
      where: {
        state: ExternalJobState.STAGED,
        decisions: { path: ['stagedReason'], equals: 'COMPANY_REVIEW' },
      },
    }),
  ]);
  ingestBacklog.set({ queue: 'quarantine' }, quarantine);
  ingestBacklog.set({ queue: 'staged' }, staged);
  ingestBacklog.set({ queue: 'held' }, held);
  ingestBacklog.set({ queue: 'company_review' }, review);
  const perSource = await prisma.externalJobLink.groupBy({
    by: ['sourceId'],
    where: { state: ExternalJobState.ACTIVE },
    _count: { _all: true },
  });
  const keys = await prisma.jobSource.findMany({
    select: {
      id: true,
      key: true,
      kind: true,
      config: true,
      status: true,
      lastSuccessAt: true,
      circuitOpenUntil: true,
      operations: {
        where: { operation: IngestOperation.FETCH_NEW },
        select: { enabled: true, intervalMinutes: true },
      },
    },
  });
  const count = new Map(perSource.map((p) => [p.sourceId, p._count._all]));
  // The active sources' active boards, which judge a source with boards
  const boardsOf = new Map<string, BoardTiming[]>();
  for (const b of await prisma.jobSourceBoard.findMany({
    where: {
      sourceId: { in: keys.filter((s) => s.status === JobSourceStatus.ACTIVE).map((s) => s.id) },
      status: JobBoardStatus.ACTIVE,
    },
    select: {
      sourceId: true,
      cadenceMinutes: true,
      lastSuccessAt: true,
      nextRunAt: true,
      consecutiveFailures: true,
      pausedUntil: true,
    },
  })) {
    boardsOf.set(b.sourceId, [...(boardsOf.get(b.sourceId) ?? []), b]);
  }
  const now = new Date();
  for (const s of keys) {
    ingestActiveJobs.set({ source: s.key }, count.get(s.id) ?? 0);
    // Freshness from the database, so the SourceSilent alert survives a worker
    // restart and stops for a paused source (or one fetched on no schedule).
    // A source with boards goes by its boards: their latest successful read,
    // and the shortest gap planned for a healthy one (board-freshness.ts).
    const fetch = s.operations[0];
    if (s.status === JobSourceStatus.ACTIVE && fetch?.enabled && fetch.intervalMinutes) {
      const fresh = usesBoards(s)
        ? boardSourceFreshness(boardsOf.get(s.id) ?? [], fetch.intervalMinutes, now)
        : { lastSuccessAt: s.lastSuccessAt, cadenceMinutes: fetch.intervalMinutes };
      ingestCadenceSeconds.set({ source: s.key }, fresh.cadenceMinutes * 60);
      if (fresh.lastSuccessAt) {
        ingestLastSuccess.set({ source: s.key }, Math.floor(fresh.lastSuccessAt.getTime() / 1000));
      } else {
        ingestLastSuccess.remove({ source: s.key });
      }
    } else {
      ingestCadenceSeconds.remove({ source: s.key });
      ingestLastSuccess.remove({ source: s.key });
    }
    // Open only while it really is: a source paused with its breaker open has no
    // next run to clear it. The hosts' breakers are read from Redis just below.
    if (s.circuitOpenUntil && s.circuitOpenUntil.getTime() > Date.now()) {
      ingestCircuitOpen.set({ target: `source:${s.key}` }, 1);
    } else {
      ingestCircuitOpen.remove({ target: `source:${s.key}` });
    }
  }
  await refreshCircuitGauge();
}

/** The daily limits and the crawler's own log, for the alerts on them (app-alerts.yaml). */
async function reportCrawl(): Promise<void> {
  ingestRequestLogWait.set(requestLogWaitSeconds());
  for (const use of await limitUse()) {
    ingestLimitUsed.set({ limit: use.key }, use.used);
    ingestLimitMax.set({ limit: use.key }, use.max);
    ingestLimitDaysReached.set({ limit: use.key }, use.daysReached);
  }
}

/** Opt-out requests and job reports near their deadline: a gauge, and one alert each. */
async function slaCheck(): Promise<{ optOuts: number; reports: number }> {
  const now = Date.now();
  const optOuts = await prisma.employerOptOutRequest.findMany({
    where: { status: OptOutRequestStatus.OPEN },
    select: { id: true, dueAt: true, createdAt: true, kind: true, requesterEmail: true },
  });
  const reports = await prisma.jobReport.findMany({
    where: { status: JobReportStatus.OPEN },
    select: { id: true, dueAt: true, createdAt: true, reason: true, jobPostId: true },
  });
  const atRisk = <T extends { dueAt: Date; createdAt: Date }>(rows: T[]) =>
    rows.filter((r) => {
      const total = r.dueAt.getTime() - r.createdAt.getTime();
      return r.dueAt.getTime() - now <= total * 0.25;
    });
  const riskyOptOuts = atRisk(optOuts);
  const riskyReports = atRisk(reports);
  ingestSlaAtRisk.set({ kind: 'opt_out' }, riskyOptOuts.length);
  ingestSlaAtRisk.set({ kind: 'report' }, riskyReports.length);
  for (const r of riskyOptOuts) {
    const fresh = await redis
      .set(`ingest:sla-alert:optout:${r.id}`, '1', 'EX', 7 * 86_400, 'NX')
      .catch(() => 'OK');
    if (fresh !== 'OK') continue;
    await notifyAdmins({
      kind: 'OPT_OUT',
      title: `${r.kind === 'TAKEDOWN' ? 'Takedown' : 'Opt-out'} request due ${r.dueAt.toISOString().slice(11, 16)} UTC`,
      message: `From ${r.requesterEmail}. Decide it before its deadline.`,
      link: '/super-admin/external-jobs/notices?tab=requests',
      metadata: workItem('optout-request', r.id),
    });
  }
  for (const r of riskyReports) {
    const fresh = await redis
      .set(`ingest:sla-alert:report:${r.id}`, '1', 'EX', 7 * 86_400, 'NX')
      .catch(() => 'OK');
    if (fresh !== 'OK') continue;
    await notifyAdmins({
      kind: 'REPORT',
      title: `A job report is near its deadline (${r.reason.toLowerCase().replace('_', ' ')})`,
      message: `Due ${r.dueAt.toISOString().slice(0, 16).replace('T', ' ')} UTC.`,
      link: '/super-admin/external-jobs/reports',
      metadata: workItem('job-report', r.id),
    });
  }
  return { optOuts: riskyOptOuts.length, reports: riskyReports.length };
}

/** Runs left RUNNING by a crashed worker (no lock held, no progress for 30 minutes). */
export async function abortStuckRuns(): Promise<number> {
  const stale = await prisma.jobIngestRun.findMany({
    where: {
      status: IngestRunStatus.RUNNING,
      startedAt: { lt: new Date(Date.now() - 30 * 60_000) },
    },
    select: { id: true, sourceId: true, boardId: true, operation: true, startedAt: true },
  });
  let aborted = 0;
  for (const run of stale) {
    const held = await redis
      .exists(`lock:ingest:${run.sourceId}:${run.boardId ?? 'source'}:${run.operation}`)
      .catch(() => 1);
    if (held) continue;
    await prisma.jobIngestRun.update({
      where: { id: run.id },
      data: {
        status: IngestRunStatus.ABORTED,
        finishedAt: new Date(),
        durationMs: Date.now() - run.startedAt.getTime(),
        errorMessage: 'The worker stopped during the run',
      },
    });
    aborted++;
  }
  // Scheduled runs whose run row finished long ago stay as history; their queue entries are gone.
  await prisma.jobScheduledRun.deleteMany({
    where: {
      status: { in: [JobScheduledRunStatus.DISPATCHED, JobScheduledRunStatus.CANCELLED] },
      updatedAt: { lt: new Date(Date.now() - 90 * 86_400_000) },
    },
  });
  return aborted;
}

/** Licences ending within 30 days warn (weekly); an ended licence purges the source. */
async function licenceCheck(): Promise<void> {
  const soon = await prisma.jobSource.findMany({
    where: {
      licenceEndsAt: { not: null, lte: new Date(Date.now() + 30 * 86_400_000) },
      status: { notIn: [JobSourceStatus.REMOVED, JobSourceStatus.PURGING] },
    },
    select: { id: true, displayName: true, licenceEndsAt: true },
  });
  for (const s of soon) {
    if (s.licenceEndsAt! < new Date()) {
      await prisma.jobSource.update({
        where: { id: s.id },
        data: { status: JobSourceStatus.PURGING, pauseReason: 'The licence ended' },
      });
      const { purgeRecords, ExternalCloseReason } = await import('./persist/lifecycle');
      await purgeRecords({ sourceId: s.id }, ExternalCloseReason.PURGED);
      await notifyAdmins({
        kind: 'SOURCE_HEALTH',
        title: `${s.displayName}: licence ended — purged`,
        message: 'Its jobs are closed and their descriptions purged.',
        link: `/super-admin/external-jobs/sources/${s.id}`,
      });
      continue;
    }
    const fresh = await redis
      .set(`ingest:licence-warn:${s.id}`, '1', 'EX', 7 * 86_400, 'NX')
      .catch(() => 'OK');
    if (fresh !== 'OK') continue;
    await notifyAdmins({
      kind: 'SOURCE_HEALTH',
      title: `${s.displayName}: licence ends ${s.licenceEndsAt!.toISOString().slice(0, 10)}`,
      message: 'Renew it, or the source is purged on that day.',
      link: `/super-admin/external-jobs/sources/${s.id}`,
    });
  }
}

const STUB = 'This job is no longer available.';

/**
 * Retention (D16; master §7.5): raw items and descriptions go 30 days (per
 * source) after a record ends; old issues (30 days), runs (90), clicks (13
 * months), bulk jobs (30) are pruned; a closed external job nothing refers to
 * is deleted after 180 days. Records and version summaries stay.
 */
async function retention(): Promise<Record<string, number>> {
  const day = 86_400_000;
  const now = Date.now();
  const out: Record<string, number> = { rawDropped: 0, descriptionsPurged: 0 };
  const ended: ExternalJobState[] = [
    ExternalJobState.CLOSED,
    ExternalJobState.REJECTED,
    ExternalJobState.SUPPRESSED,
    ExternalJobState.DUPLICATE,
  ];
  // Each source keeps raw items and descriptions for its own retention
  // (policy permissions.retentionDays; 30 days by default, D16).
  const { loadSource, policiesFor } = await import('./runner/context');
  const settings = await getGlobalSettings();
  for (const { id } of await prisma.jobSource.findMany({ select: { id: true } })) {
    const source = await loadSource(id);
    if (!source) continue;
    const { policy } = await policiesFor(source, null, settings);
    const cutoff = new Date(now - policy.permissions.retentionDays * day);
    out.rawDropped += await prisma.$executeRaw`
      UPDATE "ExternalJobLink"
      SET "rawPayload" = NULL,
          "normalised" = ("normalised"::jsonb - 'descriptionHtml' - 'descriptionText' - 'requirements' - 'benefits'),
          "rawDroppedAt" = now()
      WHERE "sourceId" = ${id}
        AND "rawDroppedAt" IS NULL
        AND "state"::text = ANY(${ended as string[]}::text[])
        AND COALESCE("closedAt", "rejectedAt", "updatedAt") < ${cutoff}`;
    const descriptions = await prisma.jobPost.updateMany({
      where: {
        origin: JobOrigin.EXTERNAL,
        sourceId: id,
        status: { in: [JobStatus.CLOSED, JobStatus.EXPIRED] },
        closedAt: { lt: cutoff },
        NOT: { description: STUB },
      },
      data: { description: STUB, requirements: null, benefits: null },
    });
    out.descriptionsPurged += descriptions.count;
  }
  out.issues = (
    await prisma.jobIngestIssue.deleteMany({
      where: { createdAt: { lt: new Date(now - 30 * day) } },
    })
  ).count;
  out.runs = (
    await prisma.jobIngestRun.deleteMany({ where: { startedAt: { lt: new Date(now - 90 * day) } } })
  ).count;
  out.clicks = (
    await prisma.jobOutboundClick.deleteMany({
      where: { createdAt: { lt: new Date(now - 396 * day) } },
    })
  ).count;
  out.bulkJobs = (
    await prisma.ingestBulkJob.deleteMany({
      where: {
        createdAt: { lt: new Date(now - 30 * day) },
        status: {
          in: [IngestBulkJobStatus.DONE, IngestBulkJobStatus.FAILED, IngestBulkJobStatus.CANCELLED],
        },
      },
    })
  ).count;
  // Closed external jobs nothing refers to, after 180 days (master §7.3).
  const old = await prisma.jobPost.findMany({
    where: {
      origin: JobOrigin.EXTERNAL,
      status: { in: [JobStatus.CLOSED, JobStatus.EXPIRED] },
      closedAt: { lt: new Date(now - 180 * day) },
      savedBy: { none: {} },
      externalApplications: { none: {} },
      reports: { none: { status: JobReportStatus.OPEN } },
      applications: { none: {} },
    },
    select: { id: true },
    take: 2000,
  });
  if (old.length) {
    out.jobsDeleted = (
      await prisma.jobPost.deleteMany({ where: { id: { in: old.map((o) => o.id) } } })
    ).count;
  }
  logger.info('Ingest retention', out);
  return out;
}

/** The nightly per-source rollup (master §9.15; task 2.13's data). */
export async function rollupDailyStats(target?: Date): Promise<number> {
  const ist = new Date((target ?? new Date(Date.now() - 86_400_000)).getTime() + 330 * 60_000);
  const dayStr = ist.toISOString().slice(0, 10);
  const day = new Date(dayStr);
  const start = new Date(day.getTime() - 330 * 60_000);
  const end = new Date(start.getTime() + 86_400_000);
  const sources = await prisma.jobSource.findMany({ select: { id: true, key: true } });
  const { publishSourceDay } = await import('./events');
  const rows: Array<{ id: string; key: string; data: Record<string, number | null> }> = [];
  for (const { id, key } of sources) {
    const [activeJobs, newJobs, closedJobs, purgedJobs, runs, clicks, saves, reports] =
      await Promise.all([
        prisma.externalJobLink.count({ where: { sourceId: id, state: ExternalJobState.ACTIVE } }),
        prisma.externalJobLink.count({
          where: { sourceId: id, publishedAt: { gte: start, lt: end } },
        }),
        prisma.externalJobLink.count({
          where: {
            sourceId: id,
            closedAt: { gte: start, lt: end },
            state: ExternalJobState.CLOSED,
          },
        }),
        prisma.externalJobLink.count({
          where: {
            sourceId: id,
            rawDroppedAt: { gte: start, lt: end },
            state: ExternalJobState.PURGED,
          },
        }),
        prisma.jobIngestRun.findMany({
          where: { sourceId: id, startedAt: { gte: start, lt: end }, dryRun: false },
          select: {
            status: true,
            fetched: true,
            published: true,
            held: true,
            rejected: true,
            quarantined: true,
            duplicates: true,
            updated: true,
          },
        }),
        prisma.jobOutboundClick.findMany({
          where: { sourceId: id, createdAt: { gte: start, lt: end }, outcome: 'REDIRECTED' },
          select: { userId: true, anonId: true, ipHash: true },
        }),
        prisma.savedJob.count({
          where: { job: { sourceId: id }, createdAt: { gte: start, lt: end } },
        }),
        prisma.jobReport.count({
          where: { jobPost: { sourceId: id }, createdAt: { gte: start, lt: end } },
        }),
      ]);
    const sum = (k: keyof (typeof runs)[number]) =>
      runs.reduce((s, r) => s + (typeof r[k] === 'number' ? (r[k] as number) : 0), 0);
    const lags = await prisma.$queryRaw<Array<{ p50: number | null; p95: number | null }>>`
      SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (l."publishedAt" - l."sourcePostedAt"))) AS p50,
             percentile_cont(0.95) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (l."publishedAt" - l."sourcePostedAt"))) AS p95
      FROM "ExternalJobLink" l
      WHERE l."sourceId" = ${id} AND l."publishedAt" >= ${start} AND l."publishedAt" < ${end}
        AND l."sourcePostedAt" IS NOT NULL AND l."publishedAt" > l."sourcePostedAt"`;
    const removeLag = await prisma.$queryRaw<Array<{ p95: number | null }>>`
      SELECT percentile_cont(0.95) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (l."closedAt" - l."lastSeenAt"))) AS p95
      FROM "ExternalJobLink" l
      WHERE l."sourceId" = ${id} AND l."closedAt" >= ${start} AND l."closedAt" < ${end}
        AND l."closedReason" = 'SOURCE_CLOSED'`;
    const unique = new Set(clicks.map((c) => c.userId ?? c.anonId ?? c.ipHash ?? '')).size;
    const data = {
      activeJobs,
      newJobs,
      updatedJobs: sum('updated'),
      closedJobs,
      purgedJobs,
      fetched: sum('fetched'),
      published: sum('published'),
      held: sum('held'),
      rejected: sum('rejected'),
      quarantined: sum('quarantined'),
      duplicates: sum('duplicates'),
      runs: runs.length,
      failedRuns: runs.filter(
        (r) => r.status === IngestRunStatus.FAILED || r.status === IngestRunStatus.PARTIAL
      ).length,
      suspectRuns: runs.filter((r) => r.status === IngestRunStatus.SUSPECT).length,
      outboundClicks: clicks.length,
      uniqueClickers: unique,
      saves,
      reports,
      listLagP50Sec:
        lags[0]?.p50 !== null && lags[0]?.p50 !== undefined
          ? Math.round(Number(lags[0].p50))
          : null,
      listLagP95Sec:
        lags[0]?.p95 !== null && lags[0]?.p95 !== undefined
          ? Math.round(Number(lags[0].p95))
          : null,
      removeLagP95Sec:
        removeLag[0]?.p95 !== null && removeLag[0]?.p95 !== undefined
          ? Math.round(Number(removeLag[0].p95))
          : null,
    } satisfies Prisma.JobSourceDailyStatUncheckedUpdateInput;
    await prisma.jobSourceDailyStat.upsert({
      where: { sourceId_day: { sourceId: id, day } },
      create: { sourceId: id, day, ...data },
      update: data,
    });
    rows.push({ id, key, data });
  }
  // Visits to their jobs' pages, over every source and day at once
  await countSourceVisits();
  const visited = new Map(
    (
      await prisma.jobSourceDailyStat.findMany({
        where: { day },
        select: { sourceId: true, detailViews: true },
      })
    ).map((r) => [r.sourceId, r.detailViews])
  );
  // The warehouse copy for analytics (best-effort, like the run summaries).
  for (const { id, key, data } of rows) {
    await publishSourceDay({ id, key }, dayStr, {
      ...data,
      detailViews: visited.get(id) ?? 0,
    });
  }
  return sources.length;
}

/** Settings read for the worker's log line. */
export async function engineSummary(): Promise<string> {
  const s = await getGlobalSettings({ fresh: true });
  return `engine ${s.state}, counsel ${s.counselCleared ? 'cleared' : 'not cleared'}, global cap ${s.globalMaxActive}`;
}

/** A source's waiting pool holds at most this many times its live cap. */
const STAGED_POOL_FACTOR = 2;

/**
 * The staged pool (task 2.12): records waiting to be published leave it when
 * the source stopped showing them for longer than their TTL, and a source's
 * pool is capped at twice its live cap (the weakest go first). Held and
 * quarantined records wait for a person and are left alone.
 */
export async function trimStagedPool(): Promise<{ stale: number; overCap: number }> {
  const { addVersion, ExternalCloseReason } = await import('./persist/lifecycle');
  const { loadSource, policiesFor } = await import('./runner/context');
  const settings = await getGlobalSettings({ fresh: true });
  const out = { stale: 0, overCap: 0 };
  const sources = await prisma.jobSource.findMany({
    where: { status: { not: 'REMOVED' } },
    select: { id: true },
  });
  const close = async (ids: string[], reason: string, note: string) => {
    for (const id of ids) {
      await prisma.$transaction(async (tx) => {
        const row = await tx.externalJobLink.update({
          where: { id },
          data: { state: ExternalJobState.CLOSED, closedAt: new Date(), closedReason: reason },
          select: { id: true, version: true },
        });
        await addVersion(tx, row, { changeType: 'REMOVED', action: 'CLOSED', note });
      });
    }
    return ids.length;
  };
  for (const { id } of sources) {
    const source = await loadSource(id);
    if (!source) continue;
    const { policy } = await policiesFor(source, null, settings);
    const staleBefore = new Date(Date.now() - policy.expiry.ttlDays * 86_400_000);
    const stale = await prisma.externalJobLink.findMany({
      where: { sourceId: id, state: ExternalJobState.STAGED, lastSeenAt: { lt: staleBefore } },
      select: { id: true },
      take: 5000,
    });
    out.stale += await close(
      stale.map((s) => s.id),
      ExternalCloseReason.TTL,
      'Waited past its TTL without being seen'
    );
    const cap = policy.caps.maxActive * STAGED_POOL_FACTOR;
    const pool = await prisma.externalJobLink.count({
      where: { sourceId: id, state: ExternalJobState.STAGED },
    });
    if (pool > cap) {
      const excess = await prisma.externalJobLink.findMany({
        where: { sourceId: id, state: ExternalJobState.STAGED, pinned: false },
        orderBy: [{ qualityScore: 'asc' }, { lastSeenAt: 'asc' }],
        select: { id: true },
        take: Math.min(pool - cap, 5000),
      });
      out.overCap += await close(
        excess.map((s) => s.id),
        ExternalCloseReason.CAP_REDUCED,
        'The staged pool is full'
      );
    }
  }
  if (out.stale || out.overCap) logger.info('Ingest staged pool trimmed', out);
  return out;
}
