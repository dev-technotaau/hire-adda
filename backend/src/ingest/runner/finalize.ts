import {
  ExternalJobAction,
  ExternalJobChangeType,
  ExternalJobState,
  IngestRunStatus,
  JobStatus,
  Prisma,
  type ExternalJobLink,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import logger from '../../config/logger';
import type { FieldPolicy } from '../policy/field-policy';
import { MASS_CHANGE_MIN_LIVE, type SourcePolicy } from '../policy/source-policy';
import {
  ExternalCloseReason,
  SoftHideReason,
  addVersion,
  applyToLiveJob,
  closeRecord,
  reopenRecord,
  restoreSoftHidden,
} from '../persist/lifecycle';
import { normalisedOf, promoteDuplicate } from '../warehouse/actions';
import { publishedOverCheck } from '../warehouse/published-over';
import { createUnclaimedCompany } from '../companies/resolve';
import type { PendingPatch } from './process';

/**
 * The end of a run (master §6.4; free-routes §3.15)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Guards first: a board that had 10 or more jobs and now lists fewer than
 * half, a feed whose count moved more than its mass-drop share, or a run
 * that would change or close more than its mass-change share of live jobs,
 * is SUSPECT — it applies nothing and closes nothing until a super-admin
 * confirms it (or ignores it). Otherwise the run's pending changes to live
 * jobs are applied, and after a complete snapshot every record not seen is
 * one run closer to closing (absence).
 */

const LIVE: ExternalJobState[] = [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP];
/** Records that count toward absence: anything not ended. */
const OPEN_STATES: ExternalJobState[] = [
  ExternalJobState.ACTIVE,
  ExternalJobState.HIDDEN_TEMP,
  ExternalJobState.STAGED,
  ExternalJobState.QUARANTINED,
  ExternalJobState.HELD,
  ExternalJobState.DUPLICATE,
  ExternalJobState.REJECTED,
];

export interface ScopeRef {
  sourceId: string;
  boardId: string | null;
}

function scopeWhere(scope: ScopeRef): Prisma.ExternalJobLinkWhereInput {
  return { sourceId: scope.sourceId, ...(scope.boardId ? { boardId: scope.boardId } : {}) };
}

/** Live records in a scope, counted before a run changes anything. */
export function countLive(scope: ScopeRef): Promise<number> {
  return prisma.externalJobLink.count({ where: { ...scopeWhere(scope), state: { in: LIVE } } });
}

/** Live records a complete run would close by absence. */
export async function wouldCloseCount(
  scope: ScopeRef,
  seen: Set<string>,
  missingRunsToClose: number
): Promise<number> {
  const seenIds = [...seen];
  return prisma.externalJobLink.count({
    where: {
      ...scopeWhere(scope),
      state: { in: LIVE },
      missingRuns: { gte: missingRunsToClose - 1 },
      ...(seenIds.length ? { externalId: { notIn: seenIds } } : {}),
    },
  });
}

export interface GuardInput {
  complete: boolean;
  /** In-scope items now and on the last complete run */
  inScope: number;
  previousInScope: number | null;
  isBoard: boolean;
  liveAtStart: number;
  liveChanges: number;
  wouldClose: number;
  policy: SourcePolicy;
}

/** Why a run is suspect, or null (master §6.4 mass-drop guard; free §3.15 mass change). */
export function suspectReason(g: GuardInput): string | null {
  if (g.complete && g.previousInScope !== null) {
    if (g.isBoard) {
      if (g.previousInScope >= 10 && g.inScope < g.previousInScope / 2) {
        return `The board listed ${g.inScope} jobs, under half of the ${g.previousInScope} before`;
      }
    } else if (g.previousInScope >= 10) {
      const moved = (Math.abs(g.inScope - g.previousInScope) / g.previousInScope) * 100;
      if (moved > g.policy.expiry.massDropGuardPct) {
        return `The feed's job count moved ${Math.round(moved)}% (${g.previousInScope} → ${g.inScope})`;
      }
    }
  }
  if (g.liveAtStart >= MASS_CHANGE_MIN_LIVE) {
    const share = ((g.liveChanges + g.wouldClose) / g.liveAtStart) * 100;
    if (share > g.policy.expiry.massChangeSharePct) {
      return `The run would change or close ${g.liveChanges + g.wouldClose} of ${g.liveAtStart} live jobs (${Math.round(share)}%)`;
    }
  }
  return null;
}

const seenKey = (runId: string) => `ingest:run-seen:${runId}`;

/** Keep a suspect run's seen set (for absence when it is confirmed): 14 days. */
export async function saveSeen(runId: string, seen: Set<string>): Promise<void> {
  const ids = [...seen];
  try {
    for (let i = 0; i < ids.length; i += 1000) {
      if (ids.slice(i, i + 1000).length) {
        await redis.sadd(seenKey(runId), ...ids.slice(i, i + 1000));
      }
    }
    await redis.expire(seenKey(runId), 14 * 86_400);
  } catch (err) {
    logger.warn("Could not keep a suspect run's seen set", {
      err: err instanceof Error ? err.message : err,
    });
  }
}

export async function loadSeen(runId: string): Promise<Set<string> | null> {
  try {
    const exists = await redis.exists(seenKey(runId));
    if (!exists) return null;
    return new Set(await redis.smembers(seenKey(runId)));
  } catch {
    return null;
  }
}

export async function dropSeen(runId: string): Promise<void> {
  await redis.del(seenKey(runId)).catch(() => {});
}

/** Apply every change a run held for live records. */
export async function applyPending(
  runId: string,
  ctx: { fields: FieldPolicy; sourceKey: string }
): Promise<{ applied: number; closed: number; reopened: number; quarantined: number }> {
  const out = { applied: 0, closed: 0, reopened: 0, quarantined: 0 };
  let cursor: string | undefined;
  for (;;) {
    // After the last record done by id, not Prisma's cursor + skip: applying a
    // change clears the record's pendingRunId, so the last one done has left
    // this filter, and `skip: 1` would pass over the next change waiting.
    const batch: ExternalJobLink[] = await prisma.externalJobLink.findMany({
      where: { pendingRunId: runId, ...(cursor ? { id: { gt: cursor } } : {}) },
      orderBy: { id: 'asc' },
      take: 200,
    });
    if (batch.length === 0) break;
    cursor = batch[batch.length - 1].id;
    for (const link of batch) {
      try {
        const done = await applyOne(link, runId, ctx);
        if (done) out[done]++;
      } catch (err) {
        logger.warn('Applying a pending change failed', {
          linkId: link.id,
          err: err instanceof Error ? err.message : err,
        });
      }
    }
    if (batch.length < 200) break;
  }
  return out;
}

/** A record its source still lists and whose job page is up. */
const LIVE_STATES = new Set<ExternalJobState>([
  ExternalJobState.ACTIVE,
  ExternalJobState.HIDDEN_TEMP,
]);

/**
 * "Apply changes only" for a held run (owner decision, 5 Nov 2026): only the
 * content updates it held go live, each record's job taking the content its
 * source sent, as stored on the record (a later change to a record would have
 * replaced its held one, so what is left is what the source says now).
 *
 * Nothing else is applied. A held hide, close or quarantine was decided by the
 * rules of that run's day: a live record is marked for re-check instead, and
 * its board's next run decides it under today's rules. A held reopen is
 * dropped (a later sighting reopens the job again), and nothing is closed for
 * being missing, which only a run's own snapshot can say.
 */
export async function applyHeldContent(
  runId: string,
  ctx: { fields: FieldPolicy; sourceKey: string }
): Promise<{ applied: number; recheck: number; dropped: number; failed: number }> {
  const out = { applied: 0, recheck: 0, dropped: 0, failed: 0 };
  let cursor: string | undefined;
  for (;;) {
    // By id after the last one done, as applyPending: each change leaves the filter.
    const batch: ExternalJobLink[] = await prisma.externalJobLink.findMany({
      where: { pendingRunId: runId, ...(cursor ? { id: { gt: cursor } } : {}) },
      orderBy: { id: 'asc' },
      take: 200,
    });
    if (batch.length === 0) break;
    cursor = batch[batch.length - 1].id;
    for (const link of batch) {
      const patch = link.pendingPatch as PendingPatch | null;
      try {
        if (patch?.action === 'apply') {
          const done = await applyContent(link, runId, ctx, patch.companyId ?? null);
          out[done ? 'applied' : 'dropped']++;
          continue;
        }
        const recheck = Boolean(patch) && patch?.action !== 'reopen' && LIVE_STATES.has(link.state);
        await prisma.externalJobLink.update({
          where: { id: link.id },
          data: {
            pendingPatch: Prisma.DbNull,
            pendingRunId: null,
            // The stored hash would otherwise read the record as unchanged.
            ...(recheck ? { contentHash: 'reprocess' } : {}),
          },
        });
        out[recheck ? 'recheck' : 'dropped']++;
      } catch (err) {
        out.failed++;
        logger.warn('Applying a held content change failed', {
          linkId: link.id,
          err: err instanceof Error ? err.message : err,
        });
      }
    }
    if (batch.length < 200) break;
  }
  // A record that failed keeps its live job as it was, as Ignore would leave it.
  await prisma.externalJobLink.updateMany({
    where: { pendingRunId: runId },
    data: { pendingPatch: Prisma.DbNull, pendingRunId: null },
  });
  await prisma.externalJobLinkVersion.updateMany({
    where: { runId, action: ExternalJobAction.PENDING },
    data: {
      action: ExternalJobAction.NONE,
      note: 'Not applied: the held run applied its content changes only',
    },
  });
  return out;
}

async function markVersions(
  linkId: string,
  runId: string,
  action: ExternalJobAction
): Promise<void> {
  await prisma.externalJobLinkVersion.updateMany({
    where: { linkId, runId, action: ExternalJobAction.PENDING },
    data: { action },
  });
}

async function clearPending(linkId: string): Promise<void> {
  await prisma.externalJobLink.update({
    where: { id: linkId },
    data: { pendingPatch: Prisma.DbNull, pendingRunId: null },
  });
}

/** A held content change made live on the record's job. */
async function applyContent(
  link: ExternalJobLink,
  runId: string,
  ctx: { fields: FieldPolicy; sourceKey: string },
  patchCompanyId: string | null
): Promise<'applied' | null> {
  const job = normalisedOf(link);
  if (!job || !link.jobPostId) {
    await clearPending(link.id);
    return null;
  }
  let companyId = patchCompanyId;
  if (!companyId && link.companyId === null) {
    // The company changed to one with no profile yet.
    companyId = await createUnclaimedCompany({
      name: job.companyName,
      domain: job.companyDomain,
      website: job.companyWebsite,
      sourceKey: ctx.sourceKey,
    });
  }
  await applyToLiveJob({ link, job, fields: ctx.fields, companyId, runId });
  await prisma.externalJobLink.update({
    where: { id: link.id },
    data: {
      pendingPatch: Prisma.DbNull,
      pendingRunId: null,
      lastChangedAt: new Date(),
      ...(companyId ? { companyId } : {}),
    },
  });
  await markVersions(link.id, runId, ExternalJobAction.APPLIED);
  return 'applied';
}

async function applyOne(
  link: ExternalJobLink,
  runId: string,
  ctx: { fields: FieldPolicy; sourceKey: string }
): Promise<'applied' | 'closed' | 'reopened' | 'quarantined' | null> {
  const patch = link.pendingPatch as PendingPatch | null;
  if (!patch) {
    await clearPending(link.id);
    return null;
  }
  switch (patch.action) {
    case 'apply':
      return applyContent(link, runId, ctx, patch.companyId ?? null);
    case 'close':
    case 'suppress': {
      // A suppression for the check a person published the job over (one held
      // before runs respected that, 3 Nov 2026): the new content goes live
      // instead, as the person decided.
      if (patch.action === 'suppress' && (await publishedOverCheck(link.id)) === patch.reason) {
        return applyContent(link, runId, ctx, null);
      }
      const closed = await closeRecord({
        link,
        reason:
          patch.action === 'close'
            ? ExternalCloseReason.SOURCE_CLOSED
            : /BLOCKLIST|DENIED|OPTED_OUT/.test(patch.reason)
              ? ExternalCloseReason.BLOCKLISTED
              : ExternalCloseReason.ADMIN_HIDDEN,
        state: patch.action === 'close' ? ExternalJobState.CLOSED : ExternalJobState.SUPPRESSED,
        runId,
        sourceKey: ctx.sourceKey,
        note: patch.reason,
      });
      await markVersions(
        link.id,
        runId,
        patch.action === 'close' ? ExternalJobAction.CLOSED : ExternalJobAction.SUPPRESSED
      );
      if (link.clusterId) await promoteDuplicate(link.clusterId);
      return closed ? 'closed' : null;
    }
    case 'quarantine': {
      await prisma.$transaction(async (tx) => {
        if (link.jobPostId) {
          await tx.jobPost.updateMany({
            where: { id: link.jobPostId, status: JobStatus.OPEN },
            data: { status: JobStatus.PAUSED, closedReason: 'QUARANTINED' },
          });
        }
        const updated = await tx.externalJobLink.update({
          where: { id: link.id },
          data: {
            state: ExternalJobState.QUARANTINED,
            hiddenReason: 'QUARANTINED',
            pendingPatch: Prisma.DbNull,
            pendingRunId: null,
            decisions: { reason: patch.reason, quarantinedAt: new Date().toISOString() },
          },
          select: { id: true, version: true },
        });
        await addVersion(tx, updated, {
          changeType: ExternalJobChangeType.UPDATED,
          action: ExternalJobAction.QUARANTINED,
          runId,
          note: patch.reason,
        });
      });
      await markVersions(link.id, runId, ExternalJobAction.QUARANTINED);
      return 'quarantined';
    }
    case 'reopen': {
      // A job that keeps flapping needs two consecutive sightings (master §6.4).
      const flapping =
        link.reopenCount > 3 &&
        link.lastReopenedAt !== null &&
        Date.now() - link.lastReopenedAt.getTime() < 7 * 86_400_000;
      if (flapping && patch.sightings < 2) {
        await prisma.externalJobLink.update({
          where: { id: link.id },
          data: { pendingRunId: null },
        });
        return null;
      }
      const reopened = await reopenRecord({ link, runId });
      if (patch.apply) {
        const job = normalisedOf(link);
        if (job) {
          await applyToLiveJob({
            link: { ...link, state: ExternalJobState.ACTIVE },
            job,
            fields: ctx.fields,
            runId,
          });
        }
      }
      await clearPending(link.id);
      await markVersions(link.id, runId, ExternalJobAction.REOPENED);
      return reopened ? 'reopened' : null;
    }
    default:
      await clearPending(link.id);
      return null;
  }
}

/**
 * After a complete snapshot: every open record not seen is one run closer to
 * closing; those that reach the source's missing-runs count close. Returns
 * how many live jobs closed.
 */
export async function reconcileAbsence(args: {
  scope: ScopeRef;
  seen: Set<string>;
  missingRunsToClose: number;
  runId: string;
  sourceKey: string;
}): Promise<number> {
  const { scope, seen } = args;
  const seenIds = [...seen];
  await prisma.$executeRaw`
    UPDATE "ExternalJobLink"
    SET "missingRuns" = "missingRuns" + 1, "updatedAt" = now()
    WHERE "sourceId" = ${scope.sourceId}
      AND (${scope.boardId}::text IS NULL OR "boardId" = ${scope.boardId})
      AND "state"::text = ANY(${OPEN_STATES as string[]}::text[])
      AND NOT ("externalId" = ANY(${seenIds}::text[]))`;

  let closed = 0;
  for (;;) {
    const due = await prisma.externalJobLink.findMany({
      where: {
        ...scopeWhere(scope),
        state: { in: OPEN_STATES },
        missingRuns: { gte: args.missingRunsToClose },
      },
      take: 200,
    });
    if (due.length === 0) break;
    for (const link of due) {
      if (LIVE.includes(link.state)) {
        if (
          await closeRecord({
            link,
            reason: ExternalCloseReason.SOURCE_CLOSED,
            runId: args.runId,
            sourceKey: args.sourceKey,
          })
        ) {
          closed++;
        }
        if (link.clusterId) await promoteDuplicate(link.clusterId).catch(() => null);
      } else {
        await prisma.$transaction(async (tx) => {
          const updated = await tx.externalJobLink.update({
            where: { id: link.id },
            data: {
              state: ExternalJobState.CLOSED,
              closedAt: new Date(),
              closedReason: ExternalCloseReason.SOURCE_CLOSED,
              changeType: ExternalJobChangeType.REMOVED,
            },
            select: { id: true, version: true },
          });
          await addVersion(tx, updated, {
            changeType: ExternalJobChangeType.REMOVED,
            action: ExternalJobAction.CLOSED,
            runId: args.runId,
            note: 'No longer listed at the source',
          });
        });
      }
    }
    if (due.length < 200) break;
  }
  return closed;
}

/**
 * A successful sync brings back anything in its scope still hidden for a
 * silent source (STALE_SOURCE). Nothing is hidden for that since 18 Nov 2026;
 * reconcile/silent-sources.ts brings back the rest every 10 minutes.
 */
export function restoreAfterSync(scope: ScopeRef): Promise<number> {
  return restoreSoftHidden(scopeWhere(scope), [SoftHideReason.STALE_SOURCE]);
}

/** The run before this one that was complete, for the mass-drop guard. */
export async function previousInScope(
  scope: ScopeRef,
  board: { lastIndiaCount: number | null } | null
): Promise<number | null> {
  if (scope.boardId) return board?.lastIndiaCount ?? null;
  const last = await prisma.jobIngestRun.findFirst({
    where: {
      sourceId: scope.sourceId,
      boardId: null,
      complete: true,
      dryRun: false,
      status: { in: [IngestRunStatus.SUCCEEDED] },
    },
    orderBy: { startedAt: 'desc' },
    select: { inScope: true },
  });
  return last?.inScope ?? null;
}
