import {
  IngestOperation,
  IngestOperationMode,
  IngestRunStatus,
  IngestTrigger,
  JobBoardStatus,
  JobPublishMode,
  JobRouteStatus,
  JobScheduledRunStatus,
  JobSourceStatus,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { withLock } from '../../utils/distributed-lock';
import { connectorFor, legalGate } from '../connectors/registry';
import { codeMasterOn } from '../engine';
import { effectivePublishMode } from '../runner/context';
import { getGlobalSettings } from '../policy/global-settings';
import { createRun } from './operations';
import { nextRunAfter, nextWindowStart, outsideQuietHours, withinWindow } from './schedule';

/**
 * The minute dispatcher (free-routes §3.1, §3.13; task 1.25)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every minute, under one lock: every enabled AUTO operation whose next run
 * is due, of an ACTIVE source on an ACTIVE route, outside quiet hours, inside
 * its run window, with its circuit closed and its daily quantity left, gets
 * a run. Multi-board fetches go board by board (each board on its own
 * cadence), at most `boardConcurrency` at a time. One-time and re-runs from
 * the Schedules page go when due. Nothing starts unless the engine is RUNNING
 * and the code master is on. Schedules live in Postgres, not in Redis.
 */

const BOARD_OPERATIONS: IngestOperation[] = [IngestOperation.FETCH_NEW, IngestOperation.REFRESH];
const DEFAULT_BOARD_CONCURRENCY = 4;

function istDay(at: Date): string {
  return new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

export async function dispatchDue(): Promise<{ queued: number; skipped: string[] }> {
  const result = await withLock('lock:ingest:dispatch', 55, async () => {
    const out = { queued: 0, skipped: [] as string[] };
    if (!(await codeMasterOn())) return out;
    const settings = await getGlobalSettings({ fresh: true });
    if (settings.state !== 'RUNNING') return out;
    const now = new Date();
    if (!outsideQuietHours(settings.quietHours, now)) return out;

    const due = await prisma.jobSourceOperation.findMany({
      where: {
        enabled: true,
        mode: IngestOperationMode.AUTO,
        nextRunAt: { lte: now },
        source: {
          status: JobSourceStatus.ACTIVE,
          route: { status: JobRouteStatus.ACTIVE },
          OR: [{ pausedUntil: null }, { pausedUntil: { lt: now } }],
        },
      },
      include: { source: { include: { route: true } } },
      orderBy: { nextRunAt: 'asc' },
      take: 200,
    });

    for (const op of due) {
      const source = op.source;
      // MANUAL publish mode: nothing runs on a schedule (§3.13); the schedule
      // keeps its place for when the mode changes.
      if (effectivePublishMode(source) === JobPublishMode.MANUAL) {
        await prisma.jobSourceOperation.update({
          where: { id: op.id },
          data: { nextRunAt: nextRunAfter(op, now) },
        });
        continue;
      }
      if (source.circuitOpenUntil && source.circuitOpenUntil > now) {
        await prisma.jobSourceOperation.update({
          where: { id: op.id },
          data: { nextRunAt: source.circuitOpenUntil },
        });
        out.skipped.push(`${source.key}:${op.operation}: circuit open`);
        continue;
      }
      if (!withinWindow(op.windowStart, op.windowEnd, now)) {
        await prisma.jobSourceOperation.update({
          where: { id: op.id },
          data: { nextRunAt: nextWindowStart(op.windowStart, op.windowEnd, now) },
        });
        continue;
      }
      if (
        op.maxItemsPerDay &&
        op.itemsDay &&
        istDay(op.itemsDay) === istDay(now) &&
        op.itemsToday >= op.maxItemsPerDay
      ) {
        const tomorrow = new Date(now.getTime() + 330 * 60_000);
        tomorrow.setUTCHours(24, 5, 0, 0);
        await prisma.jobSourceOperation.update({
          where: { id: op.id },
          data: { nextRunAt: new Date(tomorrow.getTime() - 330 * 60_000) },
        });
        out.skipped.push(`${source.key}:${op.operation}: daily quantity reached`);
        continue;
      }
      const connector = connectorFor(source.kind);
      const gate = legalGate(source);
      if (gate) {
        await prisma.jobSourceOperation.update({
          where: { id: op.id },
          data: { nextRunAt: new Date(now.getTime() + 6 * 60 * 60_000) },
        });
        out.skipped.push(`${source.key}: ${gate}`);
        continue;
      }

      if (connector.multiBoard && BOARD_OPERATIONS.includes(op.operation)) {
        const running = await prisma.jobIngestRun.count({
          where: {
            sourceId: source.id,
            operation: op.operation,
            status: { in: [IngestRunStatus.QUEUED, IngestRunStatus.RUNNING] },
          },
        });
        const slots = Math.max(0, (op.boardConcurrency ?? DEFAULT_BOARD_CONCURRENCY) - running);
        if (slots > 0) {
          const boards = await prisma.jobSourceBoard.findMany({
            where: {
              sourceId: source.id,
              status: JobBoardStatus.ACTIVE,
              OR: [{ nextRunAt: null }, { nextRunAt: { lte: now } }],
              AND: [
                { OR: [{ pausedUntil: null }, { pausedUntil: { lt: now } }] },
                { OR: [{ circuitOpenUntil: null }, { circuitOpenUntil: { lt: now } }] },
              ],
            },
            orderBy: { nextRunAt: { sort: 'asc', nulls: 'first' } },
            take: slots,
          });
          for (const board of boards) {
            if (legalGate(source, board)) continue;
            const cadence = Math.max(30, board.cadenceMinutes ?? op.intervalMinutes ?? 60);
            const { duplicate } = await createRun({
              sourceId: source.id,
              boardId: board.id,
              operation: op.operation,
              trigger: IngestTrigger.SCHEDULE,
              itemLimit: op.maxItemsPerRun,
            });
            await prisma.jobSourceBoard.update({
              where: { id: board.id },
              data: { nextRunAt: new Date(now.getTime() + cadence * 60_000) },
            });
            if (!duplicate) out.queued++;
          }
        }
        // Boards carry their own times; the operation is looked at again next minute.
        await prisma.jobSourceOperation.update({
          where: { id: op.id },
          data: { nextRunAt: new Date(now.getTime() + 60_000), lastRunAt: now },
        });
        continue;
      }

      const { duplicate } = await createRun({
        sourceId: source.id,
        operation: op.operation,
        trigger: IngestTrigger.SCHEDULE,
        itemLimit: op.maxItemsPerRun,
      });
      await prisma.jobSourceOperation.update({
        where: { id: op.id },
        data: { nextRunAt: nextRunAfter(op, now), lastRunAt: now },
      });
      if (!duplicate) out.queued++;
    }

    // One-time runs and scheduled re-runs.
    const oneTime = await prisma.jobScheduledRun.findMany({
      where: { status: JobScheduledRunStatus.PENDING, runAt: { lte: now } },
      include: { source: { include: { route: true } } },
      take: 50,
    });
    for (const scheduled of oneTime) {
      if (
        scheduled.source.status !== JobSourceStatus.ACTIVE ||
        scheduled.source.route.status !== JobRouteStatus.ACTIVE
      ) {
        continue;
      }
      const { runId } = await createRun({
        sourceId: scheduled.sourceId,
        boardId: scheduled.boardId,
        operation: scheduled.operation,
        trigger: scheduled.trigger,
        scheduledRunId: scheduled.id,
        rerunOfId: scheduled.rerunOfId,
        triggeredBy: scheduled.createdBy,
      });
      await prisma.jobScheduledRun.update({
        where: { id: scheduled.id },
        data: { status: JobScheduledRunStatus.DISPATCHED, runId },
      });
      out.queued++;
    }
    return out;
  });
  if (result && result.queued > 0) logger.info(`Ingest dispatcher queued ${result.queued} run(s)`);
  return result ?? { queued: 0, skipped: [] };
}
