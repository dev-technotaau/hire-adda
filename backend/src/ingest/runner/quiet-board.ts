import { ExternalJobState, IngestOperation, IngestRunStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';

/**
 * Boards with no job in India, read weekly
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A board whose last QUIET_AFTER_RUNS runs found no job in India, and that has
 * no record still open, is read weekly until one appears. US-only careers
 * sites cost thousands of page reads a run for nothing (5 Nov 2026: 29 boards,
 * 88,000 reads a week; Taco Bell answered with 503s). The dispatcher's usual
 * cadence takes over again after a run that finds one, as it sets the next
 * run from the board's cadence when it starts one.
 */

export const QUIET_AFTER_RUNS = 3;
export const QUIET_EVERY_MS = 7 * 86_400_000;

/** A board's records that still count: anything not closed, rejected or purged. */
const STILL_OPEN: ExternalJobState[] = [
  ExternalJobState.ACTIVE,
  ExternalJobState.HIDDEN_TEMP,
  ExternalJobState.STAGED,
  ExternalJobState.QUARANTINED,
  ExternalJobState.HELD,
  ExternalJobState.DUPLICATE,
];

/** After a board's successful run with no job in India: true when it now rests a week. */
export async function restQuietBoard(boardId: string): Promise<boolean> {
  const recent = await prisma.jobIngestRun.findMany({
    where: {
      boardId,
      operation: IngestOperation.FETCH_NEW,
      status: IngestRunStatus.SUCCEEDED,
      dryRun: false,
    },
    orderBy: { startedAt: 'desc' },
    take: QUIET_AFTER_RUNS,
    select: { inScope: true },
  });
  if (recent.length < QUIET_AFTER_RUNS || recent.some((r) => r.inScope > 0)) return false;
  const open = await prisma.externalJobLink.count({
    where: { boardId, state: { in: STILL_OPEN } },
  });
  if (open > 0) return false;
  await prisma.jobSourceBoard.update({
    where: { id: boardId },
    data: { nextRunAt: new Date(Date.now() + QUIET_EVERY_MS) },
  });
  return true;
}
