import { ExternalJobState, IngestRunStatus, JobOrigin, JobStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { ExternalCloseReason, closeRecord } from '../persist/lifecycle';
import { promoteDuplicate } from '../warehouse/actions';
import type { RunContext } from '../runner/context';
import { queueLivenessCheck, queueLivenessChecks, readsPostingPages } from './liveness';

/**
 * Expiry for external jobs (master §6.4; free-routes §3.13 CHECK_EXPIRY)
 * ═══════════════════════════════════════════════════════════════════════
 *
 *   - the TTL horizon on the warehouse record (rolled forward while the job
 *     is still seen; never shown to candidates): past it, the job EXPIREs as
 *     TTL, or MAX_AGE when the hard maximum age was the limit. A job read
 *     from its own page (Workday, careers sites) is checked there first;
 *   - a real deadline (JobPost.expiresAt): the platform's 15-minute sweep
 *     expires the JobPost; here the record follows it;
 *   - liveness: due apply links are queued for a check.
 * The 15-minute sweep runs it for every source; a source's CHECK_EXPIRY
 * operation runs it for that source and queues its liveness checks.
 */

/**
 * How long a job read from its own page may stay past its time-to-live while
 * a check of that page is awaited. A site's list (a Workday sitemap of its
 * newest 100 jobs) stops listing jobs that are still open: 567 Workday jobs
 * closed as unseen in the week to 17 Nov 2026. A check that finds the posting
 * rolls the time-to-live (liveness.ts); one that finds it gone closes the job
 * (LINK_GONE); with no answer by then (the site refusing us), it closes as TTL.
 */
const PAGE_CHECK_GRACE_MS = 3 * 86_400_000;
/** A pending page check is queued again at most this often. */
const PAGE_CHECK_EVERY_MS = 60 * 60_000;

/** Close live records past their TTL; sync records whose JobPost expired. */
export async function ttlSweep(
  sourceId?: string
): Promise<{ ttl: number; deadline: number; pageChecks: number }> {
  const now = new Date();
  let ttl = 0;
  let deadline = 0;
  let pageChecks = 0;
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
  // Walked by id: a record waiting for its page check stays as it is.
  let after: string | undefined;
  for (;;) {
    const due = await prisma.externalJobLink.findMany({
      where: {
        ...(sourceId ? { sourceId } : {}),
        state: { in: [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP] },
        ttlExpiresAt: { lte: now },
        ...(after ? { id: { gt: after } } : {}),
      },
      include: { source: { select: { key: true, kind: true, config: true } } },
      orderBy: { id: 'asc' },
      take: 200,
    });
    if (due.length === 0) break;
    after = due[due.length - 1].id;
    for (const link of due) {
      // A horizon rolls forward while the job is seen; one that ran out while
      // the job was still being seen was capped by the hard maximum age.
      const maxAgeHit =
        link.ttlExpiresAt !== null &&
        link.lastSeenAt.getTime() >= link.ttlExpiresAt.getTime() - 2 * 86_400_000;
      if (
        !maxAgeHit &&
        link.ttlExpiresAt !== null &&
        now.getTime() - link.ttlExpiresAt.getTime() < PAGE_CHECK_GRACE_MS &&
        readsPostingPages(link.source)
      ) {
        if (
          !link.lastLivenessAt ||
          now.getTime() - link.lastLivenessAt.getTime() >= PAGE_CHECK_EVERY_MS
        ) {
          await queueLivenessCheck(link.id, 'ttl');
          pageChecks++;
        }
        continue;
      }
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
  if (pageChecks) {
    logger.info(`External jobs past their TTL checked on their own page first: ${pageChecks}`);
  }
  return { ttl, deadline, pageChecks };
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
