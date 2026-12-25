/**
 * An application the employer has looked at (24 Dec 2026).
 *
 * "Viewed" was a stage in every list, funnel and message, and nothing ever set
 * it: an application stayed "Applied" until someone moved it by hand, so
 * candidates never learnt that theirs had been opened and "time to first look"
 * had nothing to measure.
 *
 * It is set when someone from the company opens the application, the
 * candidate's profile or the resume sent with it. The candidate isn't messaged
 * about it: their Applications page shows it. Moving an application to any
 * other stage counts as having looked too (job.service sets `viewedAt`).
 * Staff looking doesn't.
 */
import { ApplicationStatus, type Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { publishEvent } from '../kafka/producer';
import { KafkaTopics } from '../kafka/topics';

/** Which of the company's applications: one, or all of a candidate's (by their user id) */
type Which = { applicationId: string } | { candidateUserId: string };

/**
 * Mark the company's new applications as viewed. Never throws: opening a page
 * must not fail over it. Answers with the ids it marked.
 */
export async function markApplicationsSeen(companyId: string, which: Which): Promise<string[]> {
  const where: Prisma.JobApplicationWhereInput = {
    ...('applicationId' in which
      ? { id: which.applicationId }
      : { candidate: { userId: which.candidateUserId } }),
    status: ApplicationStatus.APPLIED,
    job: { companyId },
  };
  try {
    const fresh = await prisma.jobApplication.findMany({
      where,
      select: { id: true, jobId: true, candidateId: true },
      take: 50,
    });
    const seen: string[] = [];
    for (const a of fresh) {
      // Only while it is still new: a stage set in between stands
      const { count } = await prisma.jobApplication.updateMany({
        where: { id: a.id, status: ApplicationStatus.APPLIED },
        data: { status: ApplicationStatus.VIEWED, viewedAt: new Date() },
      });
      if (!count) continue;
      seen.push(a.id);
      // The company's own systems are told of every stage (webhooks, the event log)
      void publishEvent(KafkaTopics.APPLICATION_STATUS_CHANGED, a.id, {
        applicationId: a.id,
        status: ApplicationStatus.VIEWED,
        previousStatus: ApplicationStatus.APPLIED,
        jobId: a.jobId,
        candidateId: a.candidateId,
      });
    }
    return seen;
  } catch (err) {
    logger.warn('Applications not marked as viewed', {
      companyId,
      err: err instanceof Error ? err.message : String(err),
    });
    return [];
  }
}

/**
 * An employer opened a candidate's profile: the candidate sees that the
 * company looked, and their new applications to it are viewed. Never throws.
 */
export async function noteProfileOpened(
  employerUserId: string,
  candidateUserId: string
): Promise<void> {
  try {
    const { profileViewService } = await import('./profile-view.service');
    await profileViewService.trackView(employerUserId, candidateUserId, 'CANDIDATE_PROFILE');
    const { findAccessibleCompany } = await import('./employer-context.service');
    const company = await findAccessibleCompany(employerUserId, { id: true });
    if (company) await markApplicationsSeen(company.id, { candidateUserId });
  } catch (err) {
    logger.warn('Profile view not recorded', {
      err: err instanceof Error ? err.message : String(err),
    });
  }
}
