import {
  ExternalJobState,
  IngestRunStatus,
  JobOrigin,
  JobStatus,
  LivenessStatus,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { ExternalCloseReason, closeRecord, reopenRecord } from '../persist/lifecycle';
import { promoteDuplicate } from '../warehouse/actions';
import type { RunContext } from '../runner/context';
import { mergedExpiry, ttlHorizon, type SourcePolicy } from '../policy/source-policy';
import { queueLivenessCheck, queueLivenessChecks, readsPostingPages } from './liveness';
import { scopeKey, silentScopes } from './silent-sources';

/**
 * Expiry for external jobs (master §6.4; free-routes §3.13 CHECK_EXPIRY)
 * ═══════════════════════════════════════════════════════════════════════
 *
 *   - the TTL horizon on the warehouse record (rolled forward while the job
 *     is still seen; never shown to candidates): past it, a job read from a
 *     list EXPIREs as TTL, or MAX_AGE when the hard maximum age was the limit.
 *     Not being seen while nobody could look says nothing about a job (owner
 *     decision, 18 Nov 2026), so:
 *       - a job whose source or board we can't read now (silent-sources.ts)
 *         waits: its horizon moves a day at a time until the source is read
 *         again;
 *       - a job read from its own page (Workday, careers sites) is decided by
 *         that page alone: there, its horizon rolls on; gone, it closes
 *         (LINK_GONE, liveness.ts); no answer, it stays up and is asked again;
 *     either way never past its hard maximum age (MAX_AGE) or its deadline;
 *   - a real deadline (JobPost.expiresAt): the platform's 15-minute sweep
 *     expires the JobPost; here the record follows it;
 *   - liveness: due apply links are queued for a check.
 * The 15-minute sweep runs it for every source; a source's CHECK_EXPIRY
 * operation runs it for that source and queues its liveness checks.
 */

/**
 * A job read from its own page, past its time-to-live, is checked there:
 * hourly for this long, then daily, until a check answers. A site's list (a
 * Workday sitemap of its newest 100 jobs) stops listing jobs that are still
 * open: 567 Workday jobs closed as unseen in the week to 17 Nov 2026. A check
 * that finds the posting rolls the time-to-live (liveness.ts); one that finds
 * it gone closes the job (LINK_GONE). Until 18 Nov 2026 a job with no answer
 * by now closed as TTL: 590 Workday jobs in the two weeks before, on boards
 * that read fine, their checks refused (HTTP 429) or never run.
 */
const PAGE_CHECK_GRACE_MS = 3 * 86_400_000;
/** A pending page check is queued again at most this often, at first */
const PAGE_CHECK_EVERY_MS = 60 * 60_000;
/** And then, while its page keeps not answering */
const PAGE_CHECK_LATER_EVERY_MS = 24 * 60 * 60_000;

/** How far a silent scope's job's horizon moves at a time */
const SILENT_WAIT_DAYS = 1;

/** Close live records past their TTL; sync records whose JobPost expired. */
export async function ttlSweep(
  sourceId?: string
): Promise<{ ttl: number; deadline: number; pageChecks: number; waiting: number }> {
  const now = new Date();
  let ttl = 0;
  let deadline = 0;
  let pageChecks = 0;
  let waiting = 0;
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
  // The sources and boards we can't read now, read once a sweep when anything is due
  let silent: Set<string> | null = null;
  const expiries = new Map<string, SourcePolicy['expiry']>();
  for (;;) {
    const due = await prisma.externalJobLink.findMany({
      where: {
        ...(sourceId ? { sourceId } : {}),
        state: { in: [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP] },
        ttlExpiresAt: { lte: now },
        ...(after ? { id: { gt: after } } : {}),
      },
      include: {
        source: {
          select: {
            key: true,
            kind: true,
            config: true,
            category: true,
            policy: true,
            route: { select: { defaults: true } },
          },
        },
        board: { select: { config: true } },
      },
      orderBy: { id: 'asc' },
      take: 200,
    });
    if (due.length === 0) break;
    after = due[due.length - 1].id;
    silent ??= new Set((await silentScopes(now)).map(scopeKey));
    for (const link of due) {
      const silentScope = silent.has(scopeKey(link));
      if (silentScope || readsPostingPages(link.source, link.board)) {
        let expiry = expiries.get(link.sourceId);
        if (!expiry) {
          expiry = mergedExpiry(
            link.source.category,
            link.source.route.defaults,
            link.source.policy
          );
          expiries.set(link.sourceId, expiry);
        }
        // A day from now, unless its hard maximum age comes first
        const next = ttlHorizon({
          postedAt: link.sourcePostedAt,
          firstSeenAt: link.firstSeenAt,
          deadline: link.sourceExpiresAt,
          expiry: { ttlDays: SILENT_WAIT_DAYS, hardMaxAgeDays: expiry.hardMaxAgeDays },
          now,
        });
        if (next.getTime() <= now.getTime()) {
          // Its hard maximum age is up: that ends it, read or not
          await closeRecord({
            link,
            reason: ExternalCloseReason.MAX_AGE,
            sourceKey: link.source.key,
          });
          if (link.clusterId) await promoteDuplicate(link.clusterId).catch(() => null);
          ttl++;
          continue;
        }
        if (silentScope) {
          await prisma.externalJobLink.update({
            where: { id: link.id },
            data: { ttlExpiresAt: next },
          });
          waiting++;
          continue;
        }
        // Its own page decides, asked hourly at first, then daily, till it answers
        const overdue = now.getTime() - (link.ttlExpiresAt?.getTime() ?? now.getTime());
        const every =
          overdue < PAGE_CHECK_GRACE_MS ? PAGE_CHECK_EVERY_MS : PAGE_CHECK_LATER_EVERY_MS;
        if (!link.lastLivenessAt || now.getTime() - link.lastLivenessAt.getTime() >= every) {
          await queueLivenessCheck(link.id, 'ttl');
          pageChecks++;
        }
        continue;
      }
      // A job read from a list: a horizon rolls forward while the job is seen;
      // one that ran out while it was still being seen was capped by the hard
      // maximum age.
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
  if (pageChecks) {
    logger.info(`External jobs past their TTL checked on their own page first: ${pageChecks}`);
  }
  if (waiting) {
    logger.info(`External jobs past their TTL waiting for a source we can't read now: ${waiting}`);
  }
  return { ttl, deadline, pageChecks, waiting };
}

/** How long after closing a job may still come back (persist/lifecycle.ts) */
const REOPEN_WITHIN_MS = 30 * 86_400_000;

/**
 * Jobs read from their own page that closed as TTL in the last 30 days only
 * because no check of that page answered in time (refused, failed or never
 * run): 595 Workday and 52 careers-site jobs from 11 Nov 2026. They reopen at
 * the same address unless they really ended: their deadline passed, their
 * hard maximum age is up, their page last said gone, or another copy of the
 * job is live in their place. Their time-to-live moves a day ahead, then their
 * page decides, as for any job past it (ttlSweep). Run once a version by
 * `reconsider` (TTL_REOPEN_VERSION). Returns the jobs reopened.
 */
export async function reopenUnansweredClosures(): Promise<number> {
  const now = new Date();
  const expiries = new Map<string, SourcePolicy['expiry']>();
  let reopened = 0;
  let after: string | undefined;
  for (;;) {
    const closed = await prisma.externalJobLink.findMany({
      where: {
        state: ExternalJobState.CLOSED,
        closedReason: ExternalCloseReason.TTL,
        closedAt: { gte: new Date(now.getTime() - REOPEN_WITHIN_MS) },
        jobPostId: { not: null },
        livenessStatus: { not: LivenessStatus.GONE },
        ...(after ? { id: { gt: after } } : {}),
      },
      include: {
        source: {
          select: {
            key: true,
            kind: true,
            config: true,
            category: true,
            policy: true,
            route: { select: { defaults: true } },
          },
        },
        board: { select: { config: true } },
      },
      orderBy: { id: 'asc' },
      take: 200,
    });
    if (closed.length === 0) break;
    after = closed[closed.length - 1].id;
    for (const link of closed) {
      if (!readsPostingPages(link.source, link.board)) continue;
      if (link.sourceExpiresAt && link.sourceExpiresAt.getTime() <= now.getTime()) continue;
      let expiry = expiries.get(link.sourceId);
      if (!expiry) {
        expiry = mergedExpiry(link.source.category, link.source.route.defaults, link.source.policy);
        expiries.set(link.sourceId, expiry);
      }
      // A day from now, unless its hard maximum age comes first: then it ended
      const next = ttlHorizon({
        postedAt: link.sourcePostedAt,
        firstSeenAt: link.firstSeenAt,
        deadline: link.sourceExpiresAt,
        expiry: { ttlDays: SILENT_WAIT_DAYS, hardMaxAgeDays: expiry.hardMaxAgeDays },
        now,
      });
      if (next.getTime() <= now.getTime()) continue;
      if (link.clusterId) {
        const copies = await prisma.externalJobLink.count({
          where: {
            clusterId: link.clusterId,
            id: { not: link.id },
            state: { in: [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP] },
          },
        });
        if (copies > 0) continue;
      }
      const back = await reopenRecord({ link });
      await prisma.externalJobLink.update({
        where: { id: link.id },
        data: { ttlExpiresAt: next },
      });
      if (back) reopened++;
    }
    if (closed.length < 200) break;
  }
  if (reopened) {
    logger.info(
      `External jobs closed as TTL with no answer from their page, reopened: ${reopened}`
    );
  }
  return reopened;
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
