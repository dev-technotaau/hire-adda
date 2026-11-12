import { JobStatus } from '@prisma/client';
import { prisma } from '../config/prisma';

/**
 * `publishedAt` is when a job first went live. Stamp it on the job's first
 * move to OPEN only: re-opening a closed job or re-approving a flagged one
 * keeps the original, so job alerts don't announce an old job as new again.
 *
 * Returns the fields to merge into the status update — empty when the update
 * isn't a publish or the job has been live before.
 */
export async function firstPublishPatch(
  jobId: string,
  nextStatus: unknown
): Promise<{ publishedAt?: Date }> {
  if (nextStatus !== JobStatus.OPEN) return {};
  const job = await prisma.jobPost.findUnique({
    where: { id: jobId },
    select: { publishedAt: true },
  });
  return job && !job.publishedAt ? { publishedAt: new Date() } : {};
}

/**
 * Why a job stopped taking applications, stored in `JobPost.closedReason`
 * next to `closedAt` (task 0.4). One vocabulary for every path that ends a
 * job, so reports and the external-jobs lifecycle read the same values.
 */
export const JobCloseReason = {
  /** `expiresAt` passed; the 15-minute expiry sweep (status EXPIRED). */
  DEADLINE: 'DEADLINE',
  /** Every opening filled, on or off the platform. */
  FILLED: 'FILLED',
  /** The employer closed it. */
  BY_EMPLOYER: 'CLOSED_BY_EMPLOYER',
  /** An admin or super-admin closed it (moderation or on the company's behalf). */
  BY_ADMIN: 'CLOSED_BY_ADMIN',
} as const;
export type JobCloseReason = (typeof JobCloseReason)[keyof typeof JobCloseReason];

const ENDED: ReadonlySet<unknown> = new Set([JobStatus.CLOSED, JobStatus.EXPIRED]);

/**
 * The fields to merge into a job's status update besides the status:
 *   - a move to CLOSED or EXPIRED records `closedAt` and `closedReason` — once:
 *     a job that has already ended keeps when and why it first did;
 *   - a move back to OPEN clears them (and stamps `publishedAt` the first
 *     time, as `firstPublishPatch`).
 * Empty for every other update.
 */
export async function statusChangePatch(
  jobId: string,
  nextStatus: unknown,
  reason: JobCloseReason
): Promise<{
  publishedAt?: Date;
  closedAt?: Date | null;
  closedReason?: string | null;
  closedNote?: string | null;
}> {
  if (nextStatus === JobStatus.OPEN) {
    // Live again: a takedown's reason no longer applies
    return {
      ...(await firstPublishPatch(jobId, nextStatus)),
      closedAt: null,
      closedReason: null,
      closedNote: null,
    };
  }
  if (!ENDED.has(nextStatus)) return {};
  const job = await prisma.jobPost.findUnique({ where: { id: jobId }, select: { status: true } });
  if (job && ENDED.has(job.status)) return {};
  return { closedAt: new Date(), closedReason: reason };
}
