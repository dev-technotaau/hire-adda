import {
  IngestOperation,
  IngestRunStatus,
  type JobSource,
  type JobSourceKind,
  type Prisma,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { acquireLock, releaseLock, renewLock } from '../../utils/distributed-lock';
import { connectorFor } from '../connectors/registry';

/**
 * Lanes for sync runs
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A run holds its worker slot until it ends, and some runs take hours: a
 * connector making a request per job, at a polite rate, on a big board. In
 * October 2026 Oracle's boards held nearly all of the four slots for two days
 * while every other source waited. So runs that take long get their own queue
 * and slots (ingest-sync-slow), and one source may hold only part of them.
 *
 * Those slots can stay full for hours, which is no answer to someone pressing Run
 * now. So a long run someone is waiting for goes to a third queue with slots of its
 * own (ingest-sync-person). The schedule and bulk actions never reach it (RUN_PRIORITY
 * in ../queues.ts), so it is free unless people have started that many long runs
 * themselves. It can't overload a site: a host's rate is shared by every lane.
 *
 * Nothing here is written per source. A board's last run says how long it takes,
 * so any source that turns slow moves by itself, and a board that gets quicker
 * moves back. A board with no run yet goes by what its connector does.
 */

/** A run this long marks its board (or feed) as slow. */
export const SLOW_RUN_MS = 5 * 60_000;
/** Places one source may hold in the slow lane, whatever started the run. */
export const SLOW_RUNS_PER_SOURCE = 2;
/** How soon a run waiting for one of its source's places looks again. */
export const SLOW_PLACE_RETRY_MS = 2 * 60_000;

const PLACE_TTL_S = 10 * 60;

/** The runs that tell how long their board takes: one that died tells only if it ran long. */
const TELLS_ITS_LENGTH: Prisma.JobIngestRunWhereInput = {
  dryRun: false,
  OR: [
    {
      status: { in: [IngestRunStatus.SUCCEEDED, IngestRunStatus.PARTIAL, IngestRunStatus.SUSPECT] },
    },
    { durationMs: { gte: SLOW_RUN_MS } },
  ],
};

function slowByDefault(kind: JobSourceKind, operation: IngestOperation): boolean {
  return operation === IngestOperation.DISCOVER || Boolean(connectorFor(kind).readsJobByJob);
}

/** Whether a queued run belongs in the slow lane. */
export async function runIsSlow(run: {
  sourceId: string;
  boardId: string | null;
  operation: IngestOperation;
  dryRun: boolean;
  itemLimit: number | null;
  source: { kind: JobSourceKind };
}): Promise<boolean> {
  // A sample stops at its limit, whatever the board is like.
  if (run.dryRun && run.itemLimit) return false;
  const last = await prisma.jobIngestRun.findFirst({
    where: {
      sourceId: run.sourceId,
      boardId: run.boardId,
      operation: run.operation,
      ...TELLS_ITS_LENGTH,
    },
    orderBy: { startedAt: 'desc' },
    select: { durationMs: true },
  });
  if (!last) return slowByDefault(run.source.kind, run.operation);
  return (last.durationMs ?? 0) >= SLOW_RUN_MS;
}

/** Which of these boards are slow: runIsSlow for many at once (the dispatcher, every minute). */
export async function slowBoards(
  source: Pick<JobSource, 'id' | 'kind'>,
  operation: IngestOperation,
  boardIds: string[]
): Promise<Set<string>> {
  if (boardIds.length === 0) return new Set();
  const where = { sourceId: source.id, operation, boardId: { in: boardIds } };
  const [told, long] = await Promise.all([
    prisma.jobIngestRun.groupBy({
      by: ['boardId'],
      where: { ...where, ...TELLS_ITS_LENGTH },
      _max: { startedAt: true },
    }),
    prisma.jobIngestRun.groupBy({
      by: ['boardId'],
      where: { ...where, dryRun: false, durationMs: { gte: SLOW_RUN_MS } },
      _max: { startedAt: true },
    }),
  ]);
  const lastTold = new Map(told.map((r) => [r.boardId, r._max.startedAt?.getTime()]));
  const lastLong = new Map(long.map((r) => [r.boardId, r._max.startedAt?.getTime()]));
  const byDefault = slowByDefault(source.kind, operation);
  return new Set(
    boardIds.filter((id) => (lastTold.has(id) ? lastLong.get(id) === lastTold.get(id) : byDefault))
  );
}

/**
 * Do `work` in one of the source's places in the slow lane. False, with nothing
 * done, when the source already holds them all. The lane's slots stay free for
 * other sources' runs: the caller queues this one again for later.
 */
export async function withSlowPlace(sourceId: string, work: () => Promise<void>): Promise<boolean> {
  for (let place = 0; place < SLOW_RUNS_PER_SOURCE; place++) {
    const key = `lock:ingest:slow:${sourceId}:${place}`;
    const lock = await acquireLock(key, PLACE_TTL_S);
    if (!lock) continue;
    const heartbeat = setInterval(() => {
      void renewLock(key, lock, PLACE_TTL_S);
    }, 120_000);
    try {
      await work();
    } finally {
      clearInterval(heartbeat);
      await releaseLock(key, lock);
    }
    return true;
  }
  return false;
}
