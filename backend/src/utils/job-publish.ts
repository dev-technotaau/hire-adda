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
