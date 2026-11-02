import {
  IngestOperation,
  IngestOperationMode,
  IngestRunStatus,
  IngestScheduleType,
  IngestTrigger,
  JobSourceKind,
  JobSourceMedium,
  type JobSource,
  type JobSourceOperation,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { connectorFor } from '../connectors/registry';
import { RUN_PRIORITY, enqueueRun, requeueRun, runPriority } from '../queues';

/**
 * A source's five operations and how runs are made (free-routes §3.13)
 * ═══════════════════════════════════════════════════════════════════════
 *
 *   DISCOVER      finds boards: weekly for multi-board sources (Workable's
 *                 feed daily, off-peak); off otherwise
 *   FETCH_NEW     adds and updates jobs: hourly per board; each feed's cadence
 *   REFRESH       re-reads known jobs: part of FETCH_NEW for complete
 *                 snapshots, its own schedule for query sources
 *   CHECK_EXPIRY  TTL, deadlines and liveness: daily
 *   REMOVE        withdrawn, opted-out, blocklisted and lapsed: daily
 */

interface OperationDefaults {
  enabled: boolean;
  mode: IngestOperationMode;
  scheduleType: IngestScheduleType;
  intervalMinutes: number | null;
  cronExpression: string | null;
  windowStart: string | null;
  windowEnd: string | null;
}

const MANUAL_ONLY: JobSourceMedium[] = [JobSourceMedium.PUSH_API, JobSourceMedium.MANUAL];

function fetchCadence(source: Pick<JobSource, 'kind' | 'medium'>): number {
  switch (source.kind) {
    case JobSourceKind.WORKDAY_SITEMAP:
      return 1440;
    case JobSourceKind.ICIMS_FEED:
      return 480;
    case JobSourceKind.ADZUNA:
    case JobSourceKind.JOOBLE:
      return 360;
    default:
      break;
  }
  switch (source.medium) {
    case JobSourceMedium.XML_FEED:
    case JobSourceMedium.JSON_API:
      return connectorFor(source.kind).multiBoard ? 60 : 240;
    case JobSourceMedium.RSS_ATOM:
      return connectorFor(source.kind).multiBoard ? 60 : 120;
    case JobSourceMedium.SITEMAP_JSONLD:
      return 360;
    case JobSourceMedium.FILE_IMPORT:
      return 1440;
    default:
      return 60;
  }
}

/** The defaults for one operation of a source. */
export function operationDefaults(
  source: Pick<JobSource, 'kind' | 'medium' | 'config'>,
  operation: IngestOperation
): OperationDefaults {
  const connector = connectorFor(source.kind);
  const caps = connector.capabilities((source.config ?? {}) as Record<string, unknown>);
  const base: OperationDefaults = {
    enabled: true,
    mode: IngestOperationMode.AUTO,
    scheduleType: IngestScheduleType.INTERVAL,
    intervalMinutes: 1440,
    cronExpression: null,
    windowStart: null,
    windowEnd: null,
  };
  const manualOnly = MANUAL_ONLY.includes(source.medium);
  switch (operation) {
    case IngestOperation.DISCOVER:
      if (source.kind === JobSourceKind.WORKABLE_FEED) {
        // The global feed: once a day, off-peak (02:30 IST).
        return {
          ...base,
          scheduleType: IngestScheduleType.CRON,
          intervalMinutes: null,
          cronExpression: '30 2 * * *',
          windowStart: '01:00',
          windowEnd: '06:00',
        };
      }
      return { ...base, enabled: caps.multiBoard, intervalMinutes: 7 * 1440 };
    case IngestOperation.FETCH_NEW: {
      const upload =
        source.medium === JobSourceMedium.FILE_IMPORT &&
        ((source.config ?? {}) as { origin?: string }).origin !== 'url';
      return {
        ...base,
        enabled: !manualOnly,
        mode: upload ? IngestOperationMode.MANUAL : IngestOperationMode.AUTO,
        intervalMinutes: fetchCadence(source),
      };
    }
    case IngestOperation.REFRESH:
      return { ...base, enabled: caps.snapshot === 'query', intervalMinutes: fetchCadence(source) };
    case IngestOperation.CHECK_EXPIRY:
      return { ...base, intervalMinutes: 1440 };
    case IngestOperation.REMOVE:
      return { ...base, intervalMinutes: 1440 };
    default:
      return base;
  }
}

/** Create any operation rows a source is missing (idempotent). */
export async function ensureOperations(
  source: Pick<JobSource, 'id' | 'kind' | 'medium' | 'config'>
): Promise<JobSourceOperation[]> {
  const existing = await prisma.jobSourceOperation.findMany({ where: { sourceId: source.id } });
  const have = new Set(existing.map((o) => o.operation));
  const missing = Object.values(IngestOperation).filter((op) => !have.has(op));
  if (missing.length) {
    await prisma.jobSourceOperation.createMany({
      data: missing.map((operation, i) => {
        const d = operationDefaults(source, operation);
        return {
          sourceId: source.id,
          operation,
          ...d,
          // Staggered so a new source's operations don't all start in one minute.
          nextRunAt:
            d.enabled && d.mode === IngestOperationMode.AUTO
              ? new Date(Date.now() + (i + 1) * 60_000)
              : null,
        };
      }),
      skipDuplicates: true,
    });
  }
  return prisma.jobSourceOperation.findMany({
    where: { sourceId: source.id },
    orderBy: { operation: 'asc' },
  });
}

/**
 * Create a run row and queue it. Refuses a second run of the same operation and board
 * at once. If that run is still waiting its turn and someone is now asking for it, it
 * becomes theirs and moves up as their own run would.
 */
export async function createRun(args: {
  sourceId: string;
  boardId?: string | null;
  operation: IngestOperation;
  trigger: IngestTrigger;
  dryRun?: boolean;
  itemLimit?: number | null;
  triggeredBy?: string | null;
  scheduledRunId?: string | null;
  rerunOfId?: string | null;
  delayMs?: number;
  /** Nobody is waiting for this run: it was asked for in bulk, or for later. */
  background?: boolean;
}): Promise<{ runId: string; duplicate: boolean }> {
  const trigger = args.dryRun ? IngestTrigger.DRY_RUN : args.trigger;
  const priority = args.background ? RUN_PRIORITY.background : runPriority(args.trigger);
  const active = await prisma.jobIngestRun.findFirst({
    where: {
      sourceId: args.sourceId,
      boardId: args.boardId ?? null,
      operation: args.operation,
      dryRun: args.dryRun ?? false,
      status: { in: [IngestRunStatus.QUEUED, IngestRunStatus.RUNNING] },
    },
    select: { id: true, status: true },
  });
  if (active) {
    if (active.status === IngestRunStatus.QUEUED && priority === RUN_PRIORITY.person) {
      await prisma.jobIngestRun.updateMany({
        where: { id: active.id, status: IngestRunStatus.QUEUED },
        data: { trigger, triggeredBy: args.triggeredBy ?? null, itemLimit: args.itemLimit ?? null },
      });
      await requeueRun(active.id, { delayMs: 0, lane: 'fast', priority });
    }
    return { runId: active.id, duplicate: true };
  }
  const run = await prisma.jobIngestRun.create({
    data: {
      sourceId: args.sourceId,
      boardId: args.boardId ?? null,
      operation: args.operation,
      trigger,
      dryRun: args.dryRun ?? false,
      itemLimit: args.itemLimit ?? null,
      triggeredBy: args.triggeredBy ?? null,
      scheduledRunId: args.scheduledRunId ?? null,
      rerunOfId: args.rerunOfId ?? null,
      status: IngestRunStatus.QUEUED,
    },
    select: { id: true },
  });
  await enqueueRun(run.id, { delayMs: args.delayMs, priority });
  return { runId: run.id, duplicate: false };
}
