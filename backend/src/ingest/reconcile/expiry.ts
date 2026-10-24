import { ExternalJobState, IngestRunStatus, JobOrigin, JobStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { ExternalCloseReason, closeRecord } from '../persist/lifecycle';
import { promoteDuplicate } from '../warehouse/actions';
import type { RunContext } from '../runner/context';
import { queueLivenessChecks } from './liveness';

/**
 * Expiry for external jobs (master §6.4; free-routes §3.13 CHECK_EXPIRY)
 * ═══════════════════════════════════════════════════════════════════════
 *
 *   - the TTL horizon on the warehouse record (rolled forward while the job
 *     is still seen; never shown to candidates): past it, the job EXPIREs as
 *     TTL, or MAX_AGE when the hard maximum age was the limit;
 *   - a real deadline (JobPost.expiresAt): the platform's 15-minute sweep
 *     expires the JobPost; here the record follows it;
 *   - liveness: due apply links are queued for a check.
 * The 15-minute sweep runs it for every source; a source's CHECK_EXPIRY
 * operation runs it for that source and queues its liveness checks.
 */

/** Close live records past their TTL; sync records whose JobPost expired. */
export async function ttlSweep(sourceId?: string): Promise<{ ttl: number; deadline: number }> {
  const now = new Date();
  let ttl = 0;
  let deadline = 0;
  // A real deadline passed (the last date to apply; 23:59 IST for official
  // notices): EXPIRED at once. The native deadline sweep leaves external
  // jobs to this one.
  for (;;) {
    const due = await prisma.externalJobLink.findMany({
      where: {
        ...(sourceId ? { sourceId } : {}),
        state: { in: [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP] },
        sourceExpiresAt: { lte: now },
      },
      include: { source: { select: { key: true } } },
      take: 200,
    });
    if (due.length === 0) break;
    for (const link of due) {
      await closeRecord({ link, reason: ExternalCloseReason.DEADLINE, sourceKey: link.source.key });
      if (link.clusterId) await promoteDuplicate(link.clusterId).catch(() => null);
      deadline++;
    }
    if (due.length < 200) break;
  }
  for (;;) {
    const due = await prisma.externalJobLink.findMany({
      where: {
        ...(sourceId ? { sourceId } : {}),
        state: { in: [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP] },
        ttlExpiresAt: { lte: now },
      },
      include: { source: { select: { key: true, policy: true, category: true } } },
      take: 200,
    });
    if (due.length === 0) break;
    for (const link of due) {
      // A horizon rolls forward while the job is seen; one that ran out while
      // the job was still being seen was capped by the hard maximum age.
      const maxAgeHit =
        link.ttlExpiresAt !== null &&
        link.lastSeenAt.getTime() >= link.ttlExpiresAt.getTime() - 2 * 86_400_000;
      await closeRecord({
        link,
        reason: maxAgeHit ? ExternalCloseReason.MAX_AGE : ExternalCloseReason.TTL,
        sourceKey: link.source.key,
      });
      if (link.clusterId) await promoteDuplicate(link.clusterId).catch(() => null);
      ttl++;
    }
    if (due.length < 200) break;
  }
  // Records whose job was closed outside the engine (an admin, a script).
  for (;;) {
    const stale = await prisma.externalJobLink.findMany({
      where: {
        ...(sourceId ? { sourceId } : {}),
        state: { in: [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP] },
        jobPost: {
          status: { in: [JobStatus.EXPIRED, JobStatus.CLOSED] },
          origin: JobOrigin.EXTERNAL,
        },
      },
      include: { jobPost: { select: { closedReason: true } } },
      take: 200,
    });
    if (stale.length === 0) break;
    for (const link of stale) {
      await prisma.externalJobLink.update({
        where: { id: link.id },
        data: {
          state: ExternalJobState.CLOSED,
          closedAt: new Date(),
          closedReason: link.jobPost?.closedReason ?? ExternalCloseReason.DEADLINE,
        },
      });
      if (link.clusterId) await promoteDuplicate(link.clusterId).catch(() => null);
      deadline++;
    }
    if (stale.length < 200) break;
  }
  if (ttl || deadline) {
    logger.info(`External jobs expired: ${ttl} past their TTL, ${deadline} past their deadline`);
  }
  return { ttl, deadline };
}

/** A source's CHECK_EXPIRY operation. */
export async function checkExpiry(
  ctx: RunContext
): Promise<{ status: IngestRunStatus; complete: boolean }> {
  const { ttl, deadline } = await ttlSweep(ctx.source.id);
  const queued =
    ctx.policy.expiry.liveness.enabled && !ctx.capabilities.clickUrlIsTracking
      ? await queueLivenessChecks({
          sourceId: ctx.source.id,
          everyHours: ctx.policy.expiry.liveness.everyHours,
        })
      : 0;
  const finishedAt = new Date();
  await prisma.jobIngestRun.update({
    where: { id: ctx.run.id },
    data: {
      status: IngestRunStatus.SUCCEEDED,
      finishedAt,
      durationMs: finishedAt.getTime() - ctx.run.startedAt.getTime(),
      closed: ttl + deadline,
      preview: { ttlExpired: ttl, deadlineExpired: deadline, livenessQueued: queued },
    },
  });
  return { status: IngestRunStatus.SUCCEEDED, complete: true };
}
