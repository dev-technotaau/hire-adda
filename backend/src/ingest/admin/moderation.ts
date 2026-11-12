import { ExternalJobState, JobStatus, type JobPost } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { ExternalCloseReason, closeRecord, purgeRecords } from '../persist/lifecycle';
import { publishExisting } from '../warehouse/actions';

/**
 * The admin Jobs pages acting on an external job (task 1.6/1.12): the
 * change goes through the engine, so the record remembers a person decided
 * (a later sync never reopens it), the warehouse has a version row for it,
 * and none of a native job's side effects fire (no job.closed event, no
 * employer notification).
 */

const LIVE: ExternalJobState[] = [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP];

async function linkFor(jobPostId: string) {
  const link = await prisma.externalJobLink.findUnique({ where: { jobPostId } });
  if (!link) {
    throw new AppError('This external job has no warehouse record', 409, 'EXTERNAL_JOB_NO_RECORD');
  }
  return link;
}

/**
 * Approve (publish again) or take down an external job from the admin Jobs
 * page. A takedown's reason goes on the record's note.
 */
export async function moderateExternalJob(
  jobPostId: string,
  status: JobStatus,
  actorId: string | null,
  reason: string | null = null
): Promise<JobPost> {
  const link = await linkFor(jobPostId);
  if (status === JobStatus.OPEN) {
    const result = await publishExisting(link.id, { actorId });
    if (!result.published) {
      throw new AppError(result.reason ?? 'The job could not be published', 409, 'NOT_PUBLISHED');
    }
  } else if (LIVE.includes(link.state)) {
    await closeRecord({
      link,
      reason: ExternalCloseReason.ADMIN_HIDDEN,
      state: ExternalJobState.SUPPRESSED,
      actorId,
      note: (reason
        ? `Taken down from the admin Jobs page: ${reason}`
        : `Set to ${status.toLowerCase()} from the admin Jobs page`
      ).slice(0, 500),
      feed: false,
    });
  }
  return prisma.jobPost.findUniqueOrThrow({ where: { id: jobPostId } });
}

/** Flag: hidden at once, pending a decision (publish again from the warehouse or the Jobs page). */
export async function flagExternalJob(
  jobPostId: string,
  reason: string,
  actorId: string
): Promise<void> {
  const link = await linkFor(jobPostId);
  if (LIVE.includes(link.state)) {
    await closeRecord({
      link,
      reason: ExternalCloseReason.ADMIN_HIDDEN,
      state: ExternalJobState.SUPPRESSED,
      actorId,
      note: `Flagged: ${reason}`.slice(0, 500),
      feed: false,
    });
  }
}

/** Delete: purge the record (kept, so the job never comes back) and remove the job. */
export async function deleteExternalJob(jobPostId: string, actorId: string): Promise<void> {
  await linkFor(jobPostId);
  await purgeRecords({ jobPostId }, ExternalCloseReason.PURGED, actorId);
  await prisma.jobPost.delete({ where: { id: jobPostId } });
}
