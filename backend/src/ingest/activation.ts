import { JobSourceStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { AuditService } from '../services/audit.service';
import { legalGate } from './connectors/registry';
import { ensureOperations } from './scheduler/operations';

/**
 * Activating a source (§3.13): it goes live only after a dry run passed and
 * while its legal gate is open. "Dry run & activate" on the Sources page marks
 * each source it dry-runs, and the runner activates a marked source when its
 * dry run passes.
 */

/** A mark lasts a day: a dry run that passes after that activates nothing. */
const MARK_TTL_SECONDS = 24 * 3600;
const markKey = (sourceId: string) => `ingest:activate-on-pass:${sourceId}`;

/** Activate a source: its dry run must have passed (§3.13). */
export async function activateSource(id: string, actorId: string) {
  const source = await prisma.jobSource.findUnique({ where: { id }, include: { route: true } });
  if (!source) throw new AppError('Source not found', 404);
  if (!source.dryRunPassedAt) {
    throw new AppError(
      'Run a dry run first: a source goes live only after one passes',
      409,
      'DRY_RUN_REQUIRED'
    );
  }
  const gate = legalGate(source);
  if (gate) throw new AppError(gate, 409, 'LEGAL_GATE');
  const updated = await prisma.jobSource.update({
    where: { id },
    data: {
      status: JobSourceStatus.ACTIVE,
      pausedAt: null,
      pausedBy: null,
      pauseReason: null,
      updatedBy: actorId,
    },
  });
  await ensureOperations(updated);
  return updated;
}

/** The source's history reads the audit log; an activation outside a request writes it here. */
export async function logActivation(sourceId: string, actorId: string, via: string) {
  await AuditService.log({
    action: 'JOB_SOURCE_ACTIVATE',
    entity: 'JobSource',
    entityId: sourceId,
    performedBy: actorId,
    details: { via },
  });
}

/** Activate the source when its next dry run passes (within a day). */
export async function markForActivation(sourceId: string, actorId: string): Promise<void> {
  await redis.set(markKey(sourceId), actorId, 'EX', MARK_TTL_SECONDS);
}

export async function unmarkForActivation(sourceId: string): Promise<void> {
  await redis.del(markKey(sourceId));
}

/**
 * A dry run of the source passed: activate it if "Dry run & activate" marked
 * it and it was never activated (a paused or hidden source stays as it is).
 */
export async function activateIfMarked(sourceId: string): Promise<void> {
  // One of a multi-board source's dry runs takes the mark
  const actorId = await redis.getdel(markKey(sourceId));
  if (!actorId) return;
  const source = await prisma.jobSource.findUnique({
    where: { id: sourceId },
    select: { key: true, status: true },
  });
  if (
    !source ||
    (source.status !== JobSourceStatus.DRAFT && source.status !== JobSourceStatus.TESTING)
  ) {
    return;
  }
  try {
    await activateSource(sourceId, actorId);
  } catch (err) {
    logger.warn(`Source ${source.key} passed its dry run but was not activated`, {
      err: err instanceof Error ? err.message : err,
    });
    return;
  }
  await logActivation(sourceId, actorId, 'Dry run & activate: its dry run passed');
  logger.info(`Source ${source.key} activated: its dry run passed`);
}
