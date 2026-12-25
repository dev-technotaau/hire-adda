import type { Job } from 'bullmq';
import logger from '../config/logger';
import { prisma } from '../config/prisma';
import { JobOrigin, JobStatus } from '@prisma/client';
import { withLock } from '../utils/distributed-lock';
import { JobCloseReason } from '../utils/job-publish';
import { changed, recordSystemChanges } from '../audit/system-changes';
import { companyNameForCandidate } from '../services/public-sanitiser';

/** Jobs expired per batch: one update, one round of events. */
const BATCH_SIZE = 500;
/**
 * A run stops starting new batches after this long; the next run (15 minutes
 * later) carries on. Keeps a backlog from holding the scheduler worker.
 */
const RUN_BUDGET_MS = 4 * 60_000;
const LOCK_TTL_SECONDS = 600;

/**
 * Expire jobs whose deadline (`expiresAt`) has passed — every 15 minutes
 * (task 0.4), in batches.
 *
 * Each expired job gets `status: EXPIRED`, `closedAt` and `closedReason:
 * DEADLINE`, a `job.closed` event and leaves Cloud Talent (announceJobClosed).
 * Search needs nothing from here: it already hides a job the moment its
 * deadline passes (the expiry backstop in searchJobs), and the database
 * trigger notes the status change so the search sync removes the document and
 * bumps the job's cache tags within seconds.
 *
 * The owner hears about it in-app, by push, email and WhatsApp (the email
 * and WhatsApp since 11 Nov 2026: it listed email and sent none), and the
 * applicants still in the running are told the job closed. A company
 * without an owner (the unclaimed company profiles external jobs will
 * bring) gets nothing.
 */
export async function handleJobExpiration(job: Job) {
  logger.info(`Processing job expiration check ${job.id}`);
  try {
    const result = await withLock('lock:job-expiration-batch', LOCK_TTL_SECONDS, expireDueJobs);
    if (result === null) {
      logger.info('Job expiration batch already locked by another instance, skipping');
      return { expired: 0, skipped: true };
    }
    return result;
  } catch (error) {
    logger.error('Job expiration check failed:', error);
    throw error;
  }
}

async function expireDueJobs(): Promise<{ expired: number; batches: number; more: boolean }> {
  const started = Date.now();
  const { announceJobClosed } = await import('../services/job.service');
  const { notificationService } = await import('../services/notification.service');
  let expired = 0;
  let batches = 0;

  for (;;) {
    const now = new Date();
    // External jobs close by their deadline in the ingest engine's own sweep
    // (ingest/reconcile/expiry.ts), with no job.closed event and no owner.
    const due = await prisma.jobPost.findMany({
      where: { status: JobStatus.OPEN, expiresAt: { lte: now }, origin: JobOrigin.NATIVE },
      select: {
        id: true,
        title: true,
        skillsRequired: true,
        salaryMin: true,
        salaryMax: true,
        industry: true,
        location: true,
        isConfidential: true,
        company: { select: { userId: true, companyName: true } },
      },
      orderBy: { expiresAt: 'asc' },
      take: BATCH_SIZE,
    });
    if (due.length === 0) break;

    // Guarded on status and deadline again: a job the employer closed or
    // extended since the read above is left alone.
    const updated = await prisma.jobPost.updateMany({
      where: { id: { in: due.map((j) => j.id) }, status: JobStatus.OPEN, expiresAt: { lte: now } },
      data: { status: JobStatus.EXPIRED, closedAt: now, closedReason: JobCloseReason.DEADLINE },
    });
    const ended = await prisma.jobPost.findMany({
      where: {
        id: { in: due.map((j) => j.id) },
        status: JobStatus.EXPIRED,
        closedAt: now,
      },
      select: { id: true },
    });
    const endedIds = new Set(ended.map((j) => j.id));
    expired += updated.count;
    batches++;
    // One entry for each job closed now, as the system (audit/system-changes.ts)
    await recordSystemChanges(
      'JOB_EXPIRED',
      'JobPost',
      due
        .filter((j) => endedIds.has(j.id))
        .map((j) => ({
          entityId: j.id,
          subjectId: j.company?.userId ?? null,
          changes: changed('status', JobStatus.OPEN, JobStatus.EXPIRED),
        })),
      'Its closing date passed'
    );

    for (const expiredJob of due) {
      if (!endedIds.has(expiredJob.id)) continue;
      announceJobClosed(expiredJob, JobCloseReason.DEADLINE);
      // Applicants still in the running hear it closed, as when the employer closes it
      if (expiredJob.company) {
        notificationService
          .notifyJobClosed(expiredJob.id, expiredJob.title, companyNameForCandidate(expiredJob))
          .catch(() => {});
      }
      const ownerId = expiredJob.company?.userId;
      if (!ownerId) continue;
      notificationService
        .notifyJobExpired(ownerId, { id: expiredJob.id, title: expiredJob.title })
        .catch(() => {});
    }

    if (due.length < BATCH_SIZE) break;
    if (Date.now() - started > RUN_BUDGET_MS) {
      logger.info(`Job expiration: time budget used after ${expired} jobs; the next run continues`);
      return { expired, batches, more: true };
    }
  }

  if (expired > 0) logger.info(`Expired ${expired} jobs in ${batches} batch(es)`);
  else logger.info('No expired jobs found');
  return { expired, batches, more: false };
}
