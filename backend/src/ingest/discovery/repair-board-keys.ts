import { IngestRunStatus, JobBoardStatus } from '@prisma/client';
import logger from '../../config/logger';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import { addEvent } from '../notices/notices';
import { ignoreSuspectRun } from '../runner/suspect';
import { boardKeyProblem, repairBoardKey } from './board-key';

/**
 * Boards filed under a malformed key, repaired once
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Before the scanners decoded every entity (ats-fingerprints `atsUrlsInText`)
 * and every key was checked (board-key), discovery filed boards such as
 * `jpmc.fa.oraclecloud.com|CX_1001&` beside the right one. The two read the
 * same jobs and each run rewrote the other's links, so every run of either
 * was held and the stale fuse hid the jobs (JPMorgan, 4 Nov 2026). Once per
 * BOARD_KEY_RULES_VERSION, every board whose key has a problem:
 *
 *   - meant to be another board of its source (its twin): its queued runs
 *     stop, the held runs the two boards left are ignored (each would bring
 *     back the other's links, and an hours-old run's Confirm counts every job
 *     listed since as missing once), its records move to the twin, and it is
 *     rejected (discovery never files a rejected board again). The twin's
 *     next run may be held once more, its records still carrying the bad
 *     links; the run after it succeeds and brings back what the fuse hid.
 *     Confirming that held run while it's fresh does it sooner.
 *   - meant to be a key no board has: renamed to it.
 *   - nothing usable left (`host|`, `${CONFIG.company}`): rejected.
 *
 * A twin that opted out keeps its decision: the bad board is rejected and its
 * records are left for a person to purge (logged). A board that fails is tried
 * again at the next run; the version is written once every board is done.
 */

export const BOARD_KEY_RULES_VERSION = 1;
const STATE_KEY = 'ingest:repair-board-keys';
/** Who the repair's decisions are by: a held run's decidedBy, a board's rejectedBy */
const ACTOR = 'system';

export interface BoardKeyRepair {
  /** Malformed boards whose twin took their records */
  merged: number;
  /** Malformed boards renamed to the key they were meant to be */
  renamed: number;
  /** Malformed boards rejected: the merged ones and the ones beyond repair */
  rejected: number;
  /** Records moved to a twin */
  moved: number;
  /** Held runs ignored */
  runsIgnored: number;
  /** Queued runs cancelled, and running ones asked to stop */
  runsStopped: number;
  /** Boards whose repair failed, tried again at the next run */
  failed: number;
}

interface MalformedBoard {
  id: string;
  sourceId: string;
  boardKey: string;
  discoveredAt: Date;
}

/** Every board whose key has a problem, repaired; null when this version is done. */
export async function repairBoardKeys(): Promise<BoardKeyRepair | null> {
  if ((await redis.get(STATE_KEY)) === String(BOARD_KEY_RULES_VERSION)) return null;
  const out: BoardKeyRepair = {
    merged: 0,
    renamed: 0,
    rejected: 0,
    moved: 0,
    runsIgnored: 0,
    runsStopped: 0,
    failed: 0,
  };
  // A rejected or opted-out board is a decision made already, and never runs.
  const boards = await prisma.jobSourceBoard.findMany({
    where: { status: { notIn: [JobBoardStatus.REJECTED, JobBoardStatus.OPTED_OUT] } },
    select: { id: true, sourceId: true, boardKey: true, discoveredAt: true },
  });
  for (const board of boards) {
    const problem = boardKeyProblem(board.boardKey);
    if (!problem) continue;
    try {
      await repairBoard(board, problem, out);
    } catch (err) {
      out.failed += 1;
      logger.error('Repairing a malformed board key failed', {
        boardId: board.id,
        boardKey: board.boardKey.slice(0, 120),
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  if (out.failed === 0) await redis.set(STATE_KEY, String(BOARD_KEY_RULES_VERSION));
  logger.info('Repaired malformed board keys', { version: BOARD_KEY_RULES_VERSION, ...out });
  return out;
}

async function repairBoard(
  board: MalformedBoard,
  problem: string,
  out: BoardKeyRepair
): Promise<void> {
  const meant = repairBoardKey(board.boardKey);
  const twin = meant
    ? await prisma.jobSourceBoard.findUnique({
        where: { sourceId_boardKey: { sourceId: board.sourceId, boardKey: meant } },
        select: { id: true, boardKey: true, status: true },
      })
    : null;
  const takes = twin !== null && twin.status !== JobBoardStatus.OPTED_OUT;

  // In this order, so that a repair stopped halfway finishes cleanly next time.
  out.runsStopped += await stopRuns(board.id);
  const records = await prisma.externalJobLink.count({ where: { boardId: board.id } });
  // The two fought over records only when the malformed board had some.
  const fought = takes && records > 0 ? [twin.id] : [];
  out.runsIgnored += await ignoreHeldRuns([board.id, ...fought], board.discoveredAt);

  if (meant && !twin) {
    await prisma.jobSourceBoard.update({ where: { id: board.id }, data: { boardKey: meant } });
    await addEvent({
      boardId: board.id,
      type: 'NOTE',
      channel: 'CONSOLE',
      actorId: null,
      reason: `Key repaired (${problem}): ${board.boardKey} → ${meant}`,
    });
    out.renamed += 1;
    return;
  }

  let note = `Malformed key (${problem})`;
  if (takes) {
    const moved = await prisma.externalJobLink.updateMany({
      where: { boardId: board.id },
      data: { boardId: twin.id },
    });
    out.moved += moved.count;
    out.merged += 1;
    note += `: its jobs moved to ${twin.boardKey}`;
  } else if (twin) {
    note += `: ${twin.boardKey} opted out`;
    if (records > 0) {
      logger.warn("A malformed board's twin opted out: its jobs are left for a person to purge", {
        boardId: board.id,
        twinId: twin.id,
        records,
      });
    }
  }
  await prisma.jobSourceBoard.update({
    where: { id: board.id },
    data: {
      status: JobBoardStatus.REJECTED,
      rejectedBy: ACTOR,
      rejectedAt: new Date(),
      reviewNote: note,
      nextRunAt: null,
    },
  });
  await addEvent({
    boardId: board.id,
    type: 'NOTE',
    channel: 'CONSOLE',
    actorId: null,
    reason: `Rejected. ${note}`,
  });
  out.rejected += 1;
}

/** Its queued runs cancelled, and a running one asked to stop at its next batch. */
async function stopRuns(boardId: string): Promise<number> {
  const queued = await prisma.jobIngestRun.updateMany({
    where: { boardId, status: IngestRunStatus.QUEUED },
    data: {
      status: IngestRunStatus.CANCELLED,
      finishedAt: new Date(),
      errorMessage: 'Cancelled: the board has a malformed key',
    },
  });
  const running = await prisma.jobIngestRun.updateMany({
    where: { boardId, status: IngestRunStatus.RUNNING, cancelRequested: false },
    data: { cancelRequested: true },
  });
  return queued.count + running.count;
}

/** These boards' undecided held runs since the malformed one was found, ignored. */
async function ignoreHeldRuns(boardIds: string[], since: Date): Promise<number> {
  const runs = await prisma.jobIngestRun.findMany({
    where: {
      boardId: { in: boardIds },
      status: IngestRunStatus.SUSPECT,
      suspectDecision: null,
      startedAt: { gte: since },
    },
    orderBy: { startedAt: 'asc' },
    select: { id: true },
  });
  for (const run of runs) await ignoreSuspectRun(run.id, ACTOR);
  return runs.length;
}
