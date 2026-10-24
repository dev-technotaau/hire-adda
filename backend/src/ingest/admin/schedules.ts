import { z } from 'zod';
import {
  IngestMissedRunPolicy,
  IngestOperation,
  IngestOperationMode,
  IngestScheduleType,
  IngestTrigger,
  JobScheduledRunStatus,
  JobSourceStatus,
  type JobSourceOperation,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { connectorFor } from '../connectors/registry';
import { effectivePublishMode } from '../runner/context';
import { nextRunAfter, parseCron } from '../scheduler/schedule';

/**
 * The Schedules page (free-routes §3.13, task 1.25): every operation of
 * every source on one calendar, recurring and one-time runs, run windows,
 * rate and quantity limits, next run, the missed-run rule.
 */

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:mm');

export const operationUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  mode: z.nativeEnum(IngestOperationMode).optional(),
  scheduleType: z.nativeEnum(IngestScheduleType).optional(),
  intervalMinutes: z
    .number()
    .int()
    .min(5)
    .max(30 * 1440)
    .nullable()
    .optional(),
  cronExpression: z.string().trim().max(120).nullable().optional(),
  windowStart: hhmm.nullable().optional(),
  windowEnd: hhmm.nullable().optional(),
  pausedUntil: z.string().datetime().nullable().optional(),
  ratePerMinute: z.number().int().min(1).max(600).nullable().optional(),
  boardConcurrency: z.number().int().min(1).max(32).nullable().optional(),
  maxItemsPerRun: z.number().int().min(1).max(1_000_000).nullable().optional(),
  maxItemsPerDay: z.number().int().min(1).max(10_000_000).nullable().optional(),
  missedRunPolicy: z.nativeEnum(IngestMissedRunPolicy).optional(),
});

/** The interval floor per operation: R1 boards are polled at most every 30 minutes (§4.0). */
function minInterval(op: IngestOperation, multiBoard: boolean): number {
  if (op === IngestOperation.FETCH_NEW || op === IngestOperation.REFRESH) {
    return multiBoard ? 30 : 15;
  }
  return 60;
}

export async function updateOperation(
  id: string,
  input: z.infer<typeof operationUpdateSchema>,
  actorId: string
) {
  const op = await prisma.jobSourceOperation.findUnique({
    where: { id },
    include: { source: true },
  });
  if (!op) throw new AppError('Operation not found', 404);
  const connector = connectorFor(op.source.kind);
  const merged = {
    ...op,
    ...input,
    pausedUntil:
      input.pausedUntil === undefined
        ? op.pausedUntil
        : input.pausedUntil
          ? new Date(input.pausedUntil)
          : null,
  };
  if (merged.scheduleType === IngestScheduleType.CRON) {
    if (!merged.cronExpression) throw new AppError('A cron schedule needs its expression', 400);
    try {
      parseCron(merged.cronExpression);
    } catch (err) {
      throw new AppError(
        `Cron expression: ${err instanceof Error ? err.message : err}`,
        400,
        'CRON_INVALID'
      );
    }
  } else {
    const floor = minInterval(op.operation, connector.multiBoard);
    if (!merged.intervalMinutes || merged.intervalMinutes < floor) {
      throw new AppError(`The interval must be at least ${floor} minutes for this operation`, 400);
    }
  }
  if ((merged.windowStart == null) !== (merged.windowEnd == null)) {
    throw new AppError('Give both ends of the run window, or neither', 400);
  }
  const runsOnSchedule = merged.enabled && merged.mode === IngestOperationMode.AUTO;
  const nextRunAt = runsOnSchedule
    ? nextRunAfter(
        merged as Pick<
          JobSourceOperation,
          | 'scheduleType'
          | 'intervalMinutes'
          | 'cronExpression'
          | 'windowStart'
          | 'windowEnd'
          | 'pausedUntil'
        >,
        new Date()
      )
    : null;
  return prisma.jobSourceOperation.update({
    where: { id },
    data: {
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      ...(input.mode !== undefined ? { mode: input.mode } : {}),
      ...(input.scheduleType !== undefined ? { scheduleType: input.scheduleType } : {}),
      ...(input.intervalMinutes !== undefined ? { intervalMinutes: input.intervalMinutes } : {}),
      ...(input.cronExpression !== undefined ? { cronExpression: input.cronExpression } : {}),
      ...(input.windowStart !== undefined ? { windowStart: input.windowStart } : {}),
      ...(input.windowEnd !== undefined ? { windowEnd: input.windowEnd } : {}),
      ...(input.pausedUntil !== undefined ? { pausedUntil: merged.pausedUntil } : {}),
      ...(input.ratePerMinute !== undefined ? { ratePerMinute: input.ratePerMinute } : {}),
      ...(input.boardConcurrency !== undefined ? { boardConcurrency: input.boardConcurrency } : {}),
      ...(input.maxItemsPerRun !== undefined ? { maxItemsPerRun: input.maxItemsPerRun } : {}),
      ...(input.maxItemsPerDay !== undefined ? { maxItemsPerDay: input.maxItemsPerDay } : {}),
      ...(input.missedRunPolicy !== undefined ? { missedRunPolicy: input.missedRunPolicy } : {}),
      nextRunAt,
      updatedBy: actorId,
    },
  });
}

export const scheduleFilterSchema = z.object({
  routeId: z.string().uuid().optional(),
  sourceId: z.string().uuid().optional(),
  operation: z.nativeEnum(IngestOperation).optional(),
  days: z.coerce.number().int().min(1).max(31).default(7),
});

/**
 * Every operation with its schedule, and the calendar: each scheduled
 * operation's run times over the coming days, plus one-time runs.
 */
export async function scheduleBoard(f: z.infer<typeof scheduleFilterSchema>) {
  const now = new Date();
  const horizon = new Date(now.getTime() + f.days * 86_400_000);
  const ops = await prisma.jobSourceOperation.findMany({
    where: {
      ...(f.sourceId ? { sourceId: f.sourceId } : {}),
      ...(f.operation ? { operation: f.operation } : {}),
      source: {
        status: { not: JobSourceStatus.REMOVED },
        ...(f.routeId ? { routeId: f.routeId } : {}),
      },
    },
    include: { source: { include: { route: true } } },
    orderBy: [{ source: { displayName: 'asc' } }, { operation: 'asc' }],
  });
  const oneTime = await prisma.jobScheduledRun.findMany({
    where: {
      status: JobScheduledRunStatus.PENDING,
      runAt: { lte: horizon },
      ...(f.sourceId ? { sourceId: f.sourceId } : {}),
      ...(f.operation ? { operation: f.operation } : {}),
      ...(f.routeId ? { source: { routeId: f.routeId } } : {}),
    },
    include: { source: { select: { key: true, displayName: true } } },
    orderBy: { runAt: 'asc' },
  });
  const calendar: Array<{
    at: Date;
    sourceId: string;
    source: string;
    operation: IngestOperation;
    kind: 'recurring' | 'one-time';
    scheduledRunId?: string;
  }> = [];
  const operations = ops.map((op) => {
    const source = op.source;
    const manualMode = effectivePublishMode(source) === 'MANUAL';
    const runnable =
      op.enabled &&
      op.mode === IngestOperationMode.AUTO &&
      source.status === JobSourceStatus.ACTIVE &&
      source.route.status === 'ACTIVE' &&
      !manualMode;
    if (runnable) {
      let at = op.nextRunAt && op.nextRunAt > now ? op.nextRunAt : now;
      for (let i = 0; i < 48 && at <= horizon; i++) {
        calendar.push({
          at,
          sourceId: source.id,
          source: source.displayName,
          operation: op.operation,
          kind: 'recurring',
        });
        at = nextRunAfter(op, at);
      }
    }
    return {
      id: op.id,
      source: {
        id: source.id,
        key: source.key,
        displayName: source.displayName,
        status: source.status,
      },
      route: { id: source.route.id, key: source.route.key, status: source.route.status },
      operation: op.operation,
      enabled: op.enabled,
      mode: op.mode,
      scheduleType: op.scheduleType,
      intervalMinutes: op.intervalMinutes,
      cronExpression: op.cronExpression,
      windowStart: op.windowStart,
      windowEnd: op.windowEnd,
      pausedUntil: op.pausedUntil,
      ratePerMinute: op.ratePerMinute,
      boardConcurrency: op.boardConcurrency,
      maxItemsPerRun: op.maxItemsPerRun,
      maxItemsPerDay: op.maxItemsPerDay,
      missedRunPolicy: op.missedRunPolicy,
      nextRunAt: runnable ? op.nextRunAt : null,
      lastRunAt: op.lastRunAt,
      lastRunId: op.lastRunId,
      lastStatus: op.lastStatus,
      itemsToday: op.itemsToday,
      blockedBy: manualMode
        ? 'Publish mode is MANUAL: nothing runs on a schedule'
        : source.route.status !== 'ACTIVE'
          ? 'Route paused'
          : source.status !== JobSourceStatus.ACTIVE
            ? `Source ${source.status.toLowerCase()}`
            : null,
    };
  });
  for (const r of oneTime) {
    calendar.push({
      at: r.runAt,
      sourceId: r.sourceId,
      source: r.source.displayName,
      operation: r.operation,
      kind: 'one-time',
      scheduledRunId: r.id,
    });
  }
  calendar.sort((a, b) => a.at.getTime() - b.at.getTime());
  return { operations, calendar: calendar.slice(0, 2000), oneTime };
}

export const scheduledRunCreateSchema = z.object({
  sourceId: z.string().uuid(),
  boardId: z.string().uuid().nullable().optional(),
  operation: z.nativeEnum(IngestOperation),
  runAt: z.string().datetime(),
  note: z.string().trim().max(500).optional(),
});

/** A one-time run at a date and time (a JobScheduledRun). */
export async function createScheduledRun(
  input: z.infer<typeof scheduledRunCreateSchema>,
  actorId: string
) {
  const runAt = new Date(input.runAt);
  if (runAt.getTime() < Date.now() - 60_000) throw new AppError('Pick a time in the future', 400);
  const source = await prisma.jobSource.findUnique({
    where: { id: input.sourceId },
    select: { id: true },
  });
  if (!source) throw new AppError('Source not found', 404);
  if (input.boardId) {
    const board = await prisma.jobSourceBoard.findFirst({
      where: { id: input.boardId, sourceId: input.sourceId },
    });
    if (!board) throw new AppError('Board not found on this source', 404);
  }
  return prisma.jobScheduledRun.create({
    data: {
      sourceId: input.sourceId,
      boardId: input.boardId ?? null,
      operation: input.operation,
      runAt,
      trigger: IngestTrigger.ONE_TIME,
      note: input.note ?? null,
      createdBy: actorId,
    },
  });
}

export async function cancelScheduledRun(id: string) {
  const run = await prisma.jobScheduledRun.findUnique({ where: { id } });
  if (!run) throw new AppError('Scheduled run not found', 404);
  if (run.status !== JobScheduledRunStatus.PENDING) {
    throw new AppError('Only a pending run can be cancelled', 409);
  }
  return prisma.jobScheduledRun.update({
    where: { id },
    data: { status: JobScheduledRunStatus.CANCELLED },
  });
}
