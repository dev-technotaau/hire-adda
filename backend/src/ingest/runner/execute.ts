import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Prisma } from '@prisma/client';
import {
  ExternalJobState,
  IngestOperation,
  IngestRunStatus,
  IngestTrigger,
  JobBoardStatus,
  JobSourceStatus,
  type JobIngestRun,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { acquireLock, releaseLock, renewLock } from '../../utils/distributed-lock';
import { ingestHttp } from '../http/client';
import { crawlAs, type CrawlContext } from '../http/crawl-context';
import { heldForToday, isHeld, type CrawlHeldError } from '../http/held';
import { tomorrowIst } from '../ist';
import { FetchError, type FetchContext } from '../connectors/types';
import { legalGate } from '../connectors/registry';
import { activateIfMarked } from '../activation';
import { runAllowed } from '../engine';
import type { RawJob } from '../types';
import {
  ingestActiveJobs,
  ingestCircuitOpen,
  ingestRunDuration,
  ingestRunsTotal,
  ingestSuspectRuns,
} from '../metrics';
import { ROBOTS_DISALLOWED_REASON } from '../http/robots';
import { IssueCollector } from './issues';
import { loadRunContext, type RunContext } from './context';
import { ItemProcessor } from './process';
import {
  applyPending,
  countLive,
  previousInScope,
  reconcileAbsence,
  restoreAfterSync,
  saveSeen,
  suspectReason,
  wouldCloseCount,
} from './finalize';
import { discoverBoards } from './discover-run';
import { QUIET_AFTER_RUNS, restQuietBoard } from './quiet-board';
import { sourceBlockAfterFailure } from './source-block';
import { platformHoldUntil } from './platform-hold';
import { checkExpiry } from '../reconcile/expiry';
import { removeSweep } from '../reconcile/remove';
import { notifyAdmins } from '../notify/admin';
import { workItem } from '../../services/staff-work-items';
import { ExternalCloseReason, closeRecord } from '../persist/lifecycle';
import { RUN_PRIORITY, requeueRun, runPriority, type RunLane } from '../queues';
import { SLOW_PLACE_RETRY_MS, runIsSlow, withSlowPlace } from '../scheduler/lanes';
import { publishRunSummary } from '../events';

/**
 * Running one ingest run (free-routes §3.4, §3.13)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * One run at a time per source and board (a Redis lock, renewed while the
 * run lasts). The run checks the switches (code master, engine state, the
 * legal gate, source, route and board status), then does its operation:
 * a fetch through the pipeline in batches of 200, discovery, the expiry
 * check or the removal sweep. A stop takes effect at once: the client asks
 * nothing more (http/guard.ts), and the run ends CANCELLED, as one a daily
 * limit or the crawler's proxy held back does. A cancel of one run takes effect
 * at its next batch. The run row keeps every count, the HTTP summary, the
 * reject counts and, for dry runs, the preview.
 */

const BATCH = 200;
/** How often a slow run saves what it has, so its page shows progress and Cancel works. */
const PROGRESS_EVERY_MS = 30_000;
const LOCK_TTL_S = 10 * 60;
const BOARD_CIRCUIT_AFTER = 5;
const DEAD_BOARD_AFTER = 2;
/**
 * A board whose employer's robots.txt refuses us is asked again weekly. The
 * employer has said no, which no retry changes: 17 Workday boards on 13 Nov
 * 2026 each failed a run and raised a staff notice every day.
 */
const ROBOTS_RECHECK_MS = 7 * 86_400_000;

function workDirFor(runId: string): string {
  const dir = path.join(process.env.INGEST_WORK_DIR ?? path.join(os.tmpdir(), 'ingest'), runId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function circuitDelayMs(failures: number): number {
  return Math.min(15 * 60_000 * 2 ** Math.max(0, failures - BOARD_CIRCUIT_AFTER), 4 * 60 * 60_000);
}

/**
 * A board run its employer's robots.txt refused before anything was read
 * (FAILED). A refusal partway through (PARTIAL: some pages disallowed) is an
 * ordinary failure: the board still reads, and shouldn't rest a week.
 */
function robotsRefused(outcome: RunOutcome, boardRun: boolean): boolean {
  return (
    boardRun &&
    outcome.status === IngestRunStatus.FAILED &&
    outcome.fetchError?.outcome === 'robots_disallowed'
  );
}

/**
 * The status the runs metric counts. A board run robots.txt refused is
 * BLOCKED there, so the error-rate alert counts real failures only; the run
 * itself stays FAILED, with the refusal as its issue.
 */
function runMetricStatus(outcome: RunOutcome, boardRun: boolean): string {
  return robotsRefused(outcome, boardRun) ? 'BLOCKED' : outcome.status;
}

interface RunOutcome {
  status: IngestRunStatus;
  complete: boolean;
  errorMessage?: string;
  suspectReason?: string;
  fetchError?: FetchError;
}

async function finishRun(run: JobIngestRun, data: Prisma.JobIngestRunUpdateInput): Promise<void> {
  const finishedAt = new Date();
  const done = await prisma.jobIngestRun.update({
    where: { id: run.id },
    data: { ...data, finishedAt, durationMs: finishedAt.getTime() - run.startedAt.getTime() },
  });
  // One Kafka summary per run (free-routes §3.6), never one event per job.
  void publishRunSummary(run.id);
  void auditRun(done);
}

/** Who asked for a run, rather than the schedule */
const PERSON_TRIGGERS = new Set<string>(['MANUAL', 'ONE_TIME', 'RERUN', 'DRY_RUN', 'BACKFILL']);
const TROUBLE = new Set<string>(['FAILED', 'ABORTED', 'SUSPECT', 'PARTIAL']);

/**
 * One audit entry for a run that changed jobs, went wrong, or that a person
 * asked for (about 165 a day of some 2,700 runs on 6 Nov 2026). The rest are
 * in the hourly job summary (audit/system-activity.ts). Never throws.
 */
async function auditRun(run: JobIngestRun): Promise<void> {
  const changed = run.created + run.updated + run.closed + run.reopened + run.published;
  const byPerson = PERSON_TRIGGERS.has(run.trigger);
  if (changed === 0 && !TROUBLE.has(run.status) && !byPerson) return;
  try {
    const { AuditService } = await import('../../services/audit.service');
    await AuditService.log({
      action: 'EXTERNAL_JOBS_RUN',
      entity: 'JobIngestRun',
      entityId: run.id,
      // The schedule's runs are the system's; a person's run is theirs
      performedBy: byPerson && run.triggeredBy && isUuid(run.triggeredBy) ? run.triggeredBy : null,
      ...(byPerson && run.triggeredBy ? { actorType: 'USER' as const } : {}),
      outcome: TROUBLE.has(run.status) ? 'FAILED' : 'SUCCESS',
      reason: run.errorMessage?.slice(0, 300) ?? run.suspectReason?.slice(0, 300) ?? undefined,
      details: {
        sourceId: run.sourceId,
        boardId: run.boardId,
        operation: run.operation,
        trigger: run.trigger,
        status: run.status,
        dryRun: run.dryRun,
        durationMs: run.durationMs,
        counts: {
          fetched: run.fetched,
          created: run.created,
          updated: run.updated,
          published: run.published,
          closed: run.closed,
          reopened: run.reopened,
          held: run.held,
          rejected: run.rejected,
          duplicates: run.duplicates,
          errors: run.errors,
        },
      },
    });
  } catch {
    // The run stands; the hourly summary still counts it
  }
}

const isUuid = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/**
 * Execute a queued run. Safe to call twice: only a QUEUED run starts. A run that
 * takes long moves first: to the person lane if someone is waiting for it, otherwise
 * to the slow lane, where each source has a limit.
 */
export async function executeRun(
  runId: string,
  lane: RunLane = 'fast',
  jobPriority?: number
): Promise<void> {
  const queued = await prisma.jobIngestRun.findFirst({
    where: { id: runId, status: IngestRunStatus.QUEUED },
    select: {
      sourceId: true,
      boardId: true,
      operation: true,
      trigger: true,
      dryRun: true,
      itemLimit: true,
      source: { select: { kind: true } },
    },
  });
  if (!queued) return;
  const priority = jobPriority || runPriority(queued.trigger);
  if (lane === 'fast') {
    if (await runIsSlow(queued)) {
      const longLane = priority === RUN_PRIORITY.person ? 'person' : 'slow';
      await requeueRun(runId, { delayMs: 0, lane: longLane, priority });
    } else {
      await startRun(runId, lane, priority);
    }
    return;
  }
  if (lane === 'person') {
    await startRun(runId, lane, priority);
    return;
  }
  const placed = await withSlowPlace(queued.sourceId, () => startRun(runId, lane, priority));
  if (!placed) await requeueRun(runId, { delayMs: SLOW_PLACE_RETRY_MS, lane, priority });
}

/** Claim a queued run and carry it out. */
async function startRun(runId: string, lane: RunLane, priority: number): Promise<void> {
  const claimed = await prisma.jobIngestRun.updateMany({
    where: { id: runId, status: IngestRunStatus.QUEUED },
    data: { status: IngestRunStatus.RUNNING, startedAt: new Date() },
  });
  if (claimed.count === 0) return;
  let run = (await prisma.jobIngestRun.findUnique({ where: { id: runId } }))!;

  const lockKey = `lock:ingest:${run.sourceId}:${run.boardId ?? 'source'}:${run.operation}`;
  const lock = await acquireLock(lockKey, LOCK_TTL_S);
  if (!lock) {
    // Another run of this source and board is going: try again shortly.
    await prisma.jobIngestRun.update({
      where: { id: runId },
      data: { status: IngestRunStatus.QUEUED },
    });
    await requeueRun(runId, { delayMs: 120_000, lane, priority });
    return;
  }
  const heartbeat = setInterval(() => {
    void renewLock(lockKey, lock, LOCK_TTL_S);
  }, 120_000);
  const workDir = workDirFor(runId);
  const started = Date.now();
  let ctx: RunContext | null = null;
  try {
    const allowed = await runAllowed(run.trigger, run.dryRun);
    if (!allowed.ok) {
      await finishRun(run, { status: IngestRunStatus.CANCELLED, errorMessage: allowed.reason });
      // Its turn came while nothing may start (a stop, no proxy): not read, so still due
      if (run.boardId && run.trigger === IngestTrigger.SCHEDULE) await dueAgain(run.boardId);
      return;
    }
    ctx = await loadRunContext(run);
    const blocked = statusBlock(ctx);
    if (blocked) {
      await finishRun(run, { status: IngestRunStatus.CANCELLED, errorMessage: blocked });
      return;
    }
    const gate = legalGate(ctx.source, ctx.board);
    if (gate) {
      await finishRun(run, { status: IngestRunStatus.CANCELLED, errorMessage: gate });
      return;
    }
    const outcome = await crawlAs(crawlFor(ctx), () => operate(ctx!, workDir));
    run = (await prisma.jobIngestRun.findUnique({ where: { id: runId } }))!;
    await afterRun(ctx, run, outcome);
    ingestRunsTotal.inc({
      source: ctx.source.key,
      operation: run.operation,
      status: runMetricStatus(outcome, Boolean(ctx.board)),
    });
    ingestRunDuration.observe(
      { source: ctx.source.key, operation: run.operation },
      (Date.now() - started) / 1000
    );
  } catch (err) {
    logger.error('Ingest run failed', { runId, err: err instanceof Error ? err.stack : err });
    await finishRun(run, {
      status: IngestRunStatus.FAILED,
      errorMessage: (err instanceof Error ? err.message : String(err)).slice(0, 2000),
    }).catch(() => {});
    if (ctx) {
      ingestRunsTotal.inc({
        source: ctx.source.key,
        operation: run.operation,
        status: IngestRunStatus.FAILED,
      });
    }
  } finally {
    clearInterval(heartbeat);
    await releaseLock(lockKey, lock);
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

/** A board that wasn't read stays due: first in line when the way is clear, or tomorrow. */
async function dueAgain(boardId: string, at: Date = new Date()): Promise<void> {
  await prisma.jobSourceBoard.update({ where: { id: boardId }, data: { nextRunAt: at } });
}

/** The run's operation. */
function operate(ctx: RunContext, workDir: string): Promise<RunOutcome> {
  switch (ctx.run.operation) {
    case IngestOperation.DISCOVER:
      return discoverBoards(ctx, workDir);
    case IngestOperation.CHECK_EXPIRY:
      return checkExpiry(ctx);
    case IngestOperation.REMOVE:
      return removeSweep(ctx);
    default:
      return fetchRun(ctx, workDir);
  }
}

/** What the run's requests are for (http/crawl-context.ts): the limits, the stop and the log. */
function crawlFor(ctx: RunContext): CrawlContext {
  const { run, source, info } = ctx;
  const discovering = run.operation === IngestOperation.DISCOVER;
  return {
    purpose: discovering ? 'discovery' : run.dryRun ? 'test' : 'board',
    // A dry run is asked for by someone, and goes while the engine is stopped
    person: run.dryRun,
    // PAUSED lets a board's run finish what it began
    finishWhenPaused: !discovering,
    source: source.key,
    runId: run.id,
    secrets: Object.values(info.credentials ?? {}).filter((v): v is string => Boolean(v)),
  };
}

/** Why the source, route or board may not run right now (dry runs look anyway). */
function statusBlock(ctx: RunContext): string | null {
  const { source, board, run } = ctx;
  if (source.status === JobSourceStatus.REMOVED || source.status === JobSourceStatus.PURGING) {
    return `The source is ${source.status.toLowerCase()}`;
  }
  if (run.dryRun) {
    if (
      board &&
      (board.status === JobBoardStatus.OPTED_OUT || board.status === JobBoardStatus.DEAD)
    ) {
      return `The board is ${board.status.toLowerCase().replace('_', ' ')}`;
    }
    return null;
  }
  const manual = run.trigger !== 'SCHEDULE' && run.trigger !== 'ONE_TIME';
  const runnable =
    source.status === JobSourceStatus.ACTIVE ||
    (manual && source.status === JobSourceStatus.TESTING);
  if (!runnable) return `The source is ${source.status.toLowerCase()}`;
  if (source.route.status !== 'ACTIVE' && !manual) return 'The route is paused';
  if (board && run.operation !== IngestOperation.DISCOVER) {
    if (board.status !== JobBoardStatus.ACTIVE && board.status !== JobBoardStatus.PAUSED) {
      return `The board is ${board.status.toLowerCase().replace('_', ' ')}`;
    }
    if (board.status === JobBoardStatus.PAUSED && !manual) return 'The board is paused';
  }
  return null;
}

/** Fetch every item and run it through the pipeline. */
async function fetchRun(ctx: RunContext, workDir: string): Promise<RunOutcome> {
  const { run, source, board } = ctx;
  const issues = new IssueCollector(run.id, source.id, !run.dryRun);
  const processor = new ItemProcessor(ctx, issues, run.dryRun);
  await processor.init();
  const scope = { sourceId: source.id, boardId: board?.id ?? null };
  const liveAtStart = await countLive(scope);
  const op = await prisma.jobSourceOperation.findUnique({
    where: { sourceId_operation: { sourceId: source.id, operation: run.operation } },
  });
  const http: Record<string, number> = {};
  let bytes = 0;
  let etag = board?.etag ?? null;
  let lastModified = board?.lastModified ?? null;
  let notModified = false;
  let partialListing: string | null = null;
  let wholeListing = false;
  const fctx: FetchContext = {
    info: ctx.info,
    http: ingestHttp,
    ratePerMinute: op?.ratePerMinute ?? null,
    itemLimit: run.itemLimit,
    partialListing: (reason) => {
      if (partialListing) return;
      partialListing = reason;
      issues.add({ stage: 'FETCH', code: 'LISTING_PARTIAL', severity: 'INFO', message: reason });
    },
    wholeListing: () => {
      wholeListing = true;
    },
    log: (message) =>
      logger.info(`[ingest ${source.key}${board ? `/${board.boardKey}` : ''}] ${message}`),
    issue: (i) => issues.add(i),
    observe: ({ bytes: b, status }) => {
      if (b) bytes += b;
      if (status !== undefined) http[String(status)] = (http[String(status)] ?? 0) + 1;
    },
    conditional: {
      etag,
      lastModified,
      set: (e, l) => {
        etag = e;
        lastModified = l;
      },
      notModified: () => {
        notModified = true;
      },
    },
    workDir,
  };

  let fetchError: FetchError | undefined;
  let held: CrawlHeldError | undefined;
  let cancelled = false;
  let limitHit = false;
  try {
    let batch: RawJob[] = [];
    let savedAt = Date.now();
    for await (const item of ctx.connector.fetch(fctx)) {
      batch.push(item);
      if (batch.length >= BATCH || Date.now() - savedAt >= PROGRESS_EVERY_MS) {
        await processor.processBatch(batch);
        batch = [];
        await issues.flush();
        await progress(run.id, processor, issues, bytes, http);
        savedAt = Date.now();
        if (await shouldCancel(run.id)) {
          cancelled = true;
          break;
        }
      }
      if (run.itemLimit && processor.counters.fetched + batch.length >= run.itemLimit) {
        limitHit = true;
        break;
      }
    }
    if (!cancelled && batch.length) await processor.processBatch(batch);
  } catch (err) {
    if (isHeld(err)) {
      // The engine, a limit or the proxy held it back: the site did nothing wrong
      held = err;
      cancelled = true;
      issues.add({ stage: 'FETCH', code: 'HELD_BACK', severity: 'INFO', message: err.message });
    } else {
      fetchError =
        err instanceof FetchError
          ? err
          : new FetchError(err instanceof Error ? err.message : String(err), 'network_error');
      issues.add({
        stage: 'FETCH',
        code: `FETCH_${fetchError.outcome.toUpperCase()}`,
        severity: 'ERROR',
        message: fetchError.message,
      });
    }
  }
  // A board that lists nothing while jobs of its own are live here has most
  // likely moved or emptied its listing: AXA's sitemap emptied on 11 Nov 2026
  // and ten runs "succeeded" with nothing, so no guard or alert noticed. Such
  // a run fails, as an unreachable site's does: the board's failure count and
  // its notices treat it the same, and in time it counts as silent. Once none of its
  // jobs is live, an empty listing is just a quiet board (quiet-board.ts).
  if (
    !fetchError &&
    !cancelled &&
    !notModified &&
    board &&
    processor.counters.fetched === 0 &&
    liveAtStart > 0
  ) {
    fetchError = new FetchError(
      `The site listed no jobs, while ${liveAtStart} of its jobs are live here: its listing (sitemap or feed) may have moved or emptied`,
      'empty'
    );
    issues.add({
      stage: 'FETCH',
      code: 'FETCH_EMPTY',
      severity: 'ERROR',
      message: fetchError.message,
    });
  }
  await ctx.mapping.flushHits();

  const persistFailures = issues.counts.PERSIST_FAILED ?? 0;
  const complete =
    !fetchError &&
    !cancelled &&
    !limitHit &&
    !partialListing &&
    persistFailures === 0 &&
    // A board read to the end of a whole list counts, whatever its source reads otherwise
    (ctx.capabilities.snapshot === 'complete' || wholeListing);

  let status: IngestRunStatus = IngestRunStatus.SUCCEEDED;
  let reason: string | null = null;
  let closed = 0;
  let applied = { applied: 0, closed: 0, reopened: 0, quarantined: 0 };
  if (cancelled) status = IngestRunStatus.CANCELLED;
  else if (fetchError) {
    status = processor.counters.fetched > 0 ? IngestRunStatus.PARTIAL : IngestRunStatus.FAILED;
  }

  const wouldClose =
    complete && !notModified
      ? await wouldCloseCount(scope, processor.seen, ctx.policy.expiry.missingRunsToClose)
      : 0;
  if (!run.dryRun && (status === IngestRunStatus.SUCCEEDED || status === IngestRunStatus.PARTIAL)) {
    reason = notModified
      ? null
      : suspectReason({
          complete,
          inScope: processor.inScope,
          previousInScope: await previousInScope(scope, board),
          isBoard: Boolean(board),
          liveAtStart,
          liveChanges: processor.counters.liveChanges,
          wouldClose,
          policy: ctx.policy,
        });
    if (reason) {
      status = IngestRunStatus.SUSPECT;
      await saveSeen(run.id, processor.seen);
      ingestSuspectRuns.inc({ source: source.key });
    } else {
      applied = await applyPending(run.id, { fields: ctx.fields, sourceKey: source.key });
      if (complete && !notModified) {
        closed = await reconcileAbsence({
          scope,
          seen: processor.seen,
          missingRunsToClose: ctx.policy.expiry.missingRunsToClose,
          runId: run.id,
          sourceKey: source.key,
        });
      }
      if (status === IngestRunStatus.SUCCEEDED) await restoreAfterSync(scope);
    }
  }

  await issues.flush();
  const preview = run.dryRun
    ? ({
        sample: processor.preview,
        unmapped: topUnmapped(processor.unmappedCounts),
        rejectCounts: issues.counts,
        wouldClose,
        counters: processor.counters,
      } as unknown as Prisma.InputJsonValue)
    : undefined;
  await finishRun(run, {
    status,
    complete: complete && status === IngestRunStatus.SUCCEEDED,
    fetched: processor.counters.fetched,
    parsed: processor.counters.parsed,
    inScope: processor.inScope,
    created: processor.counters.created,
    updated: processor.counters.updated,
    unchanged: processor.counters.unchanged,
    published: processor.counters.published,
    held: processor.counters.held,
    staged: processor.counters.staged,
    quarantined: processor.counters.quarantined + applied.quarantined,
    rejected: processor.counters.rejected,
    duplicates: processor.counters.duplicates,
    closed: closed + applied.closed,
    reopened: applied.reopened,
    errors: issues.errors,
    bytes: BigInt(bytes),
    httpSummary: http,
    rejectCounts: issues.counts,
    suspectReason: reason,
    errorMessage: fetchError?.message ?? held?.message ?? null,
    ...(preview ? { preview } : {}),
  });
  if (held && board && !run.dryRun) {
    await dueAgain(board.id, heldForToday(held) ? tomorrowIst() : new Date());
  }

  if (!run.dryRun && board && status === IngestRunStatus.SUCCEEDED) {
    await prisma.jobSourceBoard.update({
      where: { id: board.id },
      data: {
        etag,
        lastModified,
        lastFetchAt: new Date(),
        lastSuccessAt: new Date(),
        lastJobCount: notModified ? board.lastJobCount : processor.counters.fetched,
        lastIndiaCount: notModified ? board.lastIndiaCount : processor.inScope,
        lastFreshIndiaCount: notModified ? board.lastFreshIndiaCount : processor.freshInScope,
        consecutiveFailures: 0,
        circuitOpenUntil: null,
        lastError: null,
      },
    });
    if (!notModified && processor.inScope === 0 && (await restQuietBoard(board.id))) {
      logger.info(
        `[ingest ${source.key}/${board.boardKey}] No job in India in ${QUIET_AFTER_RUNS} runs: read weekly until one appears`
      );
    }
  }
  if (op && status === IngestRunStatus.SUCCEEDED && !run.dryRun) {
    const today = new Date();
    const sameDay =
      op.itemsDay && op.itemsDay.toISOString().slice(0, 10) === today.toISOString().slice(0, 10);
    await prisma.jobSourceOperation.update({
      where: { id: op.id },
      data: {
        itemsToday: (sameDay ? op.itemsToday : 0) + processor.counters.fetched,
        itemsDay: today,
      },
    });
  }
  return {
    status,
    complete,
    errorMessage: fetchError?.message,
    suspectReason: reason ?? undefined,
    fetchError,
  };
}

function topUnmapped(
  counts: Record<string, Record<string, number>>
): Record<string, Array<[string, number]>> {
  const out: Record<string, Array<[string, number]>> = {};
  for (const [field, values] of Object.entries(counts)) {
    out[field] = Object.entries(values)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20);
  }
  return out;
}

async function progress(
  runId: string,
  processor: ItemProcessor,
  issues: IssueCollector,
  bytes: number,
  http: Record<string, number>
): Promise<void> {
  await prisma.jobIngestRun
    .update({
      where: { id: runId },
      data: {
        fetched: processor.counters.fetched,
        parsed: processor.counters.parsed,
        inScope: processor.inScope,
        created: processor.counters.created,
        updated: processor.counters.updated,
        unchanged: processor.counters.unchanged,
        published: processor.counters.published,
        held: processor.counters.held,
        staged: processor.counters.staged,
        quarantined: processor.counters.quarantined,
        rejected: processor.counters.rejected,
        duplicates: processor.counters.duplicates,
        errors: issues.errors,
        bytes: BigInt(bytes),
        httpSummary: http,
      },
    })
    .catch(() => {});
}

/** A stop (engine STOPPED) or a cancel asked for this run. */
async function shouldCancel(runId: string): Promise<boolean> {
  const row = await prisma.jobIngestRun.findUnique({
    where: { id: runId },
    select: { cancelRequested: true, dryRun: true },
  });
  return Boolean(row?.cancelRequested);
}

/** Health bookkeeping after a run: the source, the board, the operation, alerts. */
async function afterRun(ctx: RunContext, run: JobIngestRun, outcome: RunOutcome): Promise<void> {
  const { source, board } = ctx;
  const now = new Date();
  await prisma.jobSourceOperation
    .updateMany({
      where: { sourceId: source.id, operation: run.operation },
      data: { lastRunAt: now, lastRunId: run.id, lastStatus: outcome.status },
    })
    .catch(() => {});
  if (run.dryRun) {
    if (
      outcome.status === IngestRunStatus.SUCCEEDED ||
      outcome.status === IngestRunStatus.PARTIAL
    ) {
      await prisma.jobSource.update({ where: { id: source.id }, data: { dryRunPassedAt: now } });
      // "Dry run & activate" on the Sources page may have marked it
      await activateIfMarked(source.id).catch((err) =>
        logger.warn(`Activating ${source.key} after its dry run failed`, {
          err: err instanceof Error ? err.message : err,
        })
      );
    }
    return;
  }
  if (outcome.status === IngestRunStatus.SUSPECT) {
    await notifyAdmins({
      kind: 'SUSPECT_RUN',
      title: `A ${source.displayName} run is held for you`,
      message: `${outcome.suspectReason}. Nothing was applied or closed. Confirm or ignore it from the run's page.`,
      link: `/super-admin/external-jobs/runs/${run.id}`,
      metadata: { runId: run.id, sourceId: source.id, ...workItem('suspect-run', run.id) },
    });
  }
  const failed =
    outcome.status === IngestRunStatus.FAILED || outcome.status === IngestRunStatus.PARTIAL;
  if (!failed) {
    if (
      outcome.status === IngestRunStatus.SUCCEEDED ||
      outcome.status === IngestRunStatus.SUSPECT
    ) {
      await prisma.jobSource.update({
        where: { id: source.id },
        data: {
          lastRunAt: now,
          lastSuccessAt: now,
          consecutiveFailures: 0,
          circuitOpenUntil: null,
          blockedSince: null,
          lastError: null,
          activeJobCount: await prisma.externalJobLink.count({
            where: { sourceId: source.id, state: ExternalJobState.ACTIVE },
          }),
        },
      });
      // The SourceSilent gauges (last success, cadence) are housekeeping's,
      // set every minute from the database: a run here set them from itself
      // alone, a resting board's run to the source's 60-minute interval.
      ingestCircuitOpen.set({ target: `source:${source.key}` }, 0);
      ingestActiveJobs.set(
        { source: source.key },
        await prisma.externalJobLink.count({
          where: { sourceId: source.id, state: ExternalJobState.ACTIVE },
        })
      );
    }
    return;
  }

  const err = outcome.fetchError;
  const blocked = Boolean(err?.blocked);
  const retryAfter = err?.retryAfterMs;
  // The employer's robots.txt refuses this board: respected, asked again in a
  // week. A board that was refusing at its last run already has its notice.
  const refused = robotsRefused(outcome, Boolean(board));
  const stillRefusing = refused && Boolean(board?.lastError?.includes(ROBOTS_DISALLOWED_REASON));
  if (board) {
    const failures = board.consecutiveFailures + 1;
    const notFound = err?.outcome === 'not_found';
    const dead = notFound && failures >= DEAD_BOARD_AFTER;
    await prisma.jobSourceBoard.update({
      where: { id: board.id },
      data: {
        consecutiveFailures: failures,
        lastFetchAt: now,
        lastErrorAt: now,
        lastError: outcome.errorMessage?.slice(0, 1000) ?? null,
        ...(dead ? { status: JobBoardStatus.DEAD } : {}),
        ...(refused
          ? { circuitOpenUntil: new Date(now.getTime() + ROBOTS_RECHECK_MS) }
          : blocked || failures >= BOARD_CIRCUIT_AFTER
            ? {
                circuitOpenUntil: new Date(
                  now.getTime() + Math.max(circuitDelayMs(failures), retryAfter ?? 0)
                ),
              }
            : retryAfter
              ? { nextRunAt: new Date(now.getTime() + retryAfter) }
              : {}),
      },
    });
    if (dead) {
      // The board is gone: its live jobs are gone with it.
      const live = await prisma.externalJobLink.findMany({
        where: {
          boardId: board.id,
          state: { in: [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP] },
        },
      });
      for (const link of live) {
        await closeRecord({
          link,
          reason: ExternalCloseReason.SOURCE_CLOSED,
          runId: run.id,
          sourceKey: source.key,
        });
      }
    }
  }
  // The source's own breaker: a block on a single-feed source, or repeated failures.
  const sourceFailures = board ? source.consecutiveFailures : source.consecutiveFailures + 1;
  const openSource = !board && (blocked || sourceFailures >= BOARD_CIRCUIT_AFTER);
  // A platform all of whose boards share one host (Workday) and is refusing us:
  // the whole source waits until its circuit may be probed (platform-hold.ts).
  const hold = board && !openSource ? await platformHoldUntil(source.kind) : null;
  // A board that blocks us (an employer's robots.txt, a 403 on its own site)
  // blocks only itself: its circuit and failures above (source-block.ts).
  const block = sourceBlockAfterFailure({
    blocked,
    boardRun: Boolean(board),
    blockedSince: source.blockedSince,
    now,
  });
  const { blockedSince } = block;
  await prisma.jobSource.update({
    where: { id: source.id },
    data: {
      lastRunAt: now,
      lastErrorAt: now,
      lastError: outcome.errorMessage?.slice(0, 1000) ?? null,
      ...(board ? {} : { consecutiveFailures: sourceFailures }),
      ...(openSource
        ? {
            circuitOpenUntil: new Date(
              now.getTime() + Math.max(circuitDelayMs(sourceFailures), retryAfter ?? 0)
            ),
          }
        : hold
          ? { circuitOpenUntil: hold }
          : {}),
      ...(block.mark ? { blockedSince } : {}),
    },
  });
  if (openSource || hold) ingestCircuitOpen.set({ target: `source:${source.key}` }, 1);
  // Rule L1: blocked for 24 hours pauses the source and flags it for legal review.
  if (block.pause && source.status === JobSourceStatus.ACTIVE) {
    await prisma.jobSource.update({
      where: { id: source.id },
      data: {
        status: JobSourceStatus.PAUSED,
        pausedAt: now,
        pausedBy: 'system',
        pauseReason:
          'Blocked by the source for 24 hours (403 or a challenge page): needs a legal review (rule L1)',
      },
    });
    await notifyAdmins({
      kind: 'SOURCE_HEALTH',
      title: `${source.displayName} paused: blocked for 24 hours`,
      message:
        'The source answered with refusals or challenge pages for a day. It is paused for a legal review (rule L1).',
      link: `/super-admin/external-jobs/sources/${source.id}`,
      metadata: { sourceId: source.id },
    });
  } else if (board && refused) {
    // Once, when the refusal starts; the weekly re-checks raise nothing
    if (!stillRefusing) {
      await notifyAdmins({
        kind: 'SOURCE_HEALTH',
        title: `${source.displayName} · ${board.displayName ?? board.boardKey}: its robots.txt refuses us`,
        message: `${outcome.errorMessage ?? ROBOTS_DISALLOWED_REASON}. We respect it and ask again once a week; its runs start again by themselves once it lets us in.`,
        link: `/super-admin/external-jobs/runs/${run.id}`,
        metadata: { sourceId: source.id, boardId: board.id },
      });
    }
  } else if (
    openSource ||
    (board && (blocked || board.consecutiveFailures + 1 === BOARD_CIRCUIT_AFTER))
  ) {
    await notifyAdmins({
      kind: 'SOURCE_HEALTH',
      title: `${source.displayName}${board ? ` · ${board.displayName ?? board.boardKey}` : ''}: runs failing`,
      message: `${outcome.errorMessage ?? 'The run failed'}. Runs pause for a while before trying again.`,
      link: `/super-admin/external-jobs/runs/${run.id}`,
      metadata: { sourceId: source.id, boardId: board?.id },
    });
  }
}
