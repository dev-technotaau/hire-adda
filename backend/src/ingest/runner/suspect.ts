import { ExternalJobAction, IngestRunStatus, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { loadRunContext } from './context';
import {
  applyHeldContent,
  applyPending,
  dropSeen,
  loadSeen,
  reconcileAbsence,
  restoreAfterSync,
} from './finalize';

/**
 * A run held as SUSPECT (mass drop or mass change) applies only when a
 * super-admin confirms it; ignoring it discards its held changes and closes
 * nothing (free-routes §3.15; master §9.15 "confirm closures or ignore").
 * "Apply changes only" (5 Nov 2026) is the third way: its content updates go
 * live and nothing is hidden or closed, for a held run its board has since
 * run past, where Confirm would replay an old snapshot.
 */

export async function confirmSuspectRun(
  runId: string,
  actorId: string
): Promise<{ applied: number; closed: number }> {
  const run = await prisma.jobIngestRun.findUnique({ where: { id: runId } });
  if (!run) throw new AppError('Run not found', 404);
  if (run.status !== IngestRunStatus.SUSPECT || run.suspectDecision) {
    throw new AppError('Only an undecided suspect run can be confirmed', 409);
  }
  const ctx = await loadRunContext(run);
  const applied = await applyPending(run.id, { fields: ctx.fields, sourceKey: ctx.source.key });
  let closed = applied.closed;
  const seen = await loadSeen(run.id);
  const scope = { sourceId: run.sourceId, boardId: run.boardId };
  if (seen && run.rejectCounts !== null) {
    closed += await reconcileAbsence({
      scope,
      seen,
      missingRunsToClose: ctx.policy.expiry.missingRunsToClose,
      runId: run.id,
      sourceKey: ctx.source.key,
    });
  }
  await restoreAfterSync(scope);
  await dropSeen(run.id);
  await prisma.jobIngestRun.update({
    where: { id: run.id },
    data: {
      suspectDecision: 'CONFIRMED',
      decidedBy: actorId,
      decidedAt: new Date(),
      closed: { increment: closed },
      reopened: { increment: applied.reopened },
      complete: Boolean(seen),
    },
  });
  if (run.boardId) {
    await prisma.jobSourceBoard.update({
      where: { id: run.boardId },
      data: { lastIndiaCount: run.inScope, lastSuccessAt: new Date() },
    });
  }
  return { applied: applied.applied, closed };
}

/**
 * Apply a held run's content updates only (applyHeldContent): live jobs take
 * what their source sends now; its hides and closures are left to the next
 * run, and nothing is closed for being missing.
 */
export async function applySuspectRunChanges(
  runId: string,
  actorId: string
): Promise<{ applied: number; recheck: number; dropped: number; failed: number }> {
  const run = await prisma.jobIngestRun.findUnique({ where: { id: runId } });
  if (!run) throw new AppError('Run not found', 404);
  if (run.status !== IngestRunStatus.SUSPECT || run.suspectDecision) {
    throw new AppError('Only an undecided suspect run can have its changes applied', 409);
  }
  const ctx = await loadRunContext(run);
  const result = await applyHeldContent(run.id, {
    fields: ctx.fields,
    sourceKey: ctx.source.key,
  });
  await dropSeen(run.id);
  await prisma.jobIngestRun.update({
    where: { id: run.id },
    data: { suspectDecision: 'APPLIED', decidedBy: actorId, decidedAt: new Date() },
  });
  return result;
}

export async function ignoreSuspectRun(
  runId: string,
  actorId: string
): Promise<{ discarded: number }> {
  const run = await prisma.jobIngestRun.findUnique({ where: { id: runId } });
  if (!run) throw new AppError('Run not found', 404);
  if (run.status !== IngestRunStatus.SUSPECT || run.suspectDecision) {
    throw new AppError('Only an undecided suspect run can be ignored', 409);
  }
  const held = await prisma.externalJobLink.findMany({
    where: { pendingRunId: runId },
    select: { id: true },
  });
  await prisma.externalJobLink.updateMany({
    where: { pendingRunId: runId },
    data: { pendingPatch: Prisma.DbNull, pendingRunId: null },
  });
  await prisma.externalJobLinkVersion.updateMany({
    where: { runId, action: ExternalJobAction.PENDING },
    data: { action: ExternalJobAction.NONE, note: 'Ignored with the suspect run' },
  });
  await dropSeen(runId);
  await prisma.jobIngestRun.update({
    where: { id: runId },
    data: { suspectDecision: 'IGNORED', decidedBy: actorId, decidedAt: new Date() },
  });
  return { discarded: held.length };
}
