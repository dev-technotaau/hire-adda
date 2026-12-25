import { JobOrigin, JobStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';

/**
 * The hiring of a company whose owner asked to delete their account: its jobs
 * stop taking applicants the same day, as when the employer closes them (the
 * people still in the running are told), and nothing new goes live by itself.
 * The jobs stay closed if the owner keeps the account.
 */

const attempt = async (what: string, companyId: string, run: () => Promise<unknown>) => {
  try {
    await run();
    return true;
  } catch (err) {
    logger.warn(`Company closing with its owner's account: ${what} failed; tried again`, {
      companyId,
      err: err instanceof Error ? err.message : err,
    });
    return false;
  }
};

/** Safe to run again: it only acts on what is still open. Returns how much failed. */
export async function closeHiring(userId: string): Promise<{ closed: number; failed: number }> {
  const company = await prisma.companyProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!company) return { closed: 0, failed: 0 };
  let closed = 0;
  let failed = 0;
  const count = (ok: boolean) => (ok ? closed++ : failed++);

  // Jobs synced from their own hiring software: the sync stops and closes them
  const { disconnect, listConnections } = await import('../ingest/employer-connect');
  for (const c of await listConnections(userId)) {
    if (c.status === 'disconnected' || c.status === 'declined') continue;
    count(await attempt('a connected board', company.id, () => disconnect(userId, c.id)));
  }

  const jobs = await prisma.jobPost.findMany({
    where: {
      companyId: company.id,
      origin: JobOrigin.NATIVE,
      status: { in: [JobStatus.OPEN, JobStatus.PAUSED, JobStatus.PENDING_REVIEW] },
    },
    select: { id: true, status: true },
  });
  for (const job of jobs) {
    count(
      await attempt('a job', company.id, async () => {
        if (job.status === JobStatus.PENDING_REVIEW) {
          // Back from review, and its credit with it
          const { withdrawJobReview } = await import('../services/job-review.service');
          await withdrawJobReview(userId, job.id);
          return;
        }
        const { jobService } = await import('../services/job.service');
        await jobService.deactivateJob(userId, job.id);
      })
    );
  }
  // A draft waiting for its day isn't put live by the scheduler
  await prisma.jobPost.updateMany({
    where: {
      companyId: company.id,
      status: JobStatus.DRAFT,
      scheduledPublishAt: { not: null },
    },
    data: { scheduledPublishAt: null },
  });
  return { closed, failed };
}
