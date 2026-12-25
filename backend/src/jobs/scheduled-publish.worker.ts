import type { Job } from 'bullmq';
import logger from '../config/logger';
import { prisma } from '../config/prisma';
import { CompanyIntegrityStatus, JobStatus } from '@prisma/client';
import { withLock } from '../utils/distributed-lock';
import { changed, recordSystemChanges } from '../audit/system-changes';

export async function handleScheduledPublish(job: Job) {
  const TIMEOUT_MS = 60_000;
  const timeoutId = setTimeout(() => {
    /* safety net */
  }, TIMEOUT_MS);
  try {
    logger.info(`Processing scheduled publish check ${job.id}`);

    const processScheduled = async () => {
      const scheduledJobs = await prisma.jobPost.findMany({
        where: {
          status: JobStatus.DRAFT,
          scheduledPublishAt: { lte: new Date() },
          // A company held for an identity check, or restricted, publishes
          // nothing; its scheduled jobs wait (company-integrity.service).
          // Nor does one whose owner's account is being deleted.
          company: {
            integrityStatus: CompanyIntegrityStatus.CLEAR,
            user: { deletionRequestedAt: null },
          },
          // Only a job paid for, inside its paid period (services/job-credit.ts,
          // 9 Nov 2026): scheduling a draft spends its credit when it's saved.
          // An unpaid copy, or one whose period ran out, waits for the employer.
          jobCreditAt: { not: null },
          OR: [{ paidUntil: null }, { paidUntil: { gt: new Date() } }],
        },
        select: {
          id: true,
          title: true,
          companyId: true,
          location: true,
          publishedAt: true,
          company: { select: { userId: true, isVerified: true } },
        },
      });

      if (scheduledJobs.length === 0) {
        logger.info('No scheduled jobs ready to publish');
        return { published: 0 };
      }

      let published = 0;
      for (const sj of scheduledJobs) {
        // Distributed lock prevents double-publish if multiple instances run this cron
        const result = await withLock(`lock:job-publish:${sj.id}`, 300, async () => {
          // A company that isn't verified (lost the badge since it scheduled,
          // or scheduled before 10 Nov 2026) doesn't put jobs live itself:
          // the job goes to our team instead (job-review.service.ts)
          const { goesToReview, sendDueScheduledJobToReview } =
            await import('../services/job-review.service');
          if (await goesToReview({ isVerified: Boolean(sj.company?.isVerified) })) {
            await sendDueScheduledJobToReview(sj.id);
            return true;
          }
          await prisma.jobPost.update({
            where: { id: sj.id },
            // Goes live now, so alerts and search count it as new from today,
            // not from when it was written. A job that was live before (then
            // pulled back to draft and rescheduled) keeps its first date.
            data: {
              status: JobStatus.OPEN,
              ...(sj.publishedAt ? {} : { publishedAt: new Date() }),
            },
          });
          // As the system, on the employer's schedule (audit/system-changes.ts)
          await recordSystemChanges('JOB_PUBLISHED_ON_SCHEDULE', 'JobPost', [
            {
              entityId: sj.id,
              subjectId: sj.company?.userId ?? null,
              changes: changed('status', JobStatus.DRAFT, JobStatus.OPEN),
            },
          ]);

          if (sj.location) {
            import('./geocoding.queue')
              .then(({ addGeocodingJob }) =>
                addGeocodingJob({ entityType: 'job', entityId: sj.id, address: sj.location })
              )
              .catch(() => {});
          }

          try {
            const { matchingQueue } = await import('./matching.queue');
            await matchingQueue.add('match-candidates', { jobId: sj.id });
          } catch (e) {
            logger.error(`Failed to enqueue matching for scheduled job ${sj.id}`, e);
          }

          try {
            const { publishEvent } = await import('../kafka/producer');
            const { KafkaTopics } = await import('../kafka/topics');
            publishEvent(KafkaTopics.JOB_POSTED, sj.id, {
              jobId: sj.id,
              companyId: sj.companyId,
              title: sj.title,
              scheduled: true,
            });
          } catch {
            /* non-critical */
          }

          try {
            const company = await prisma.companyProfile.findUnique({
              where: { id: sj.companyId },
              select: { userId: true },
            });
            if (company?.userId) {
              const { notificationService } = await import('../services/notification.service');
              await notificationService.notifyJobPosted(company.userId, sj.title, sj.id);
            }
          } catch {
            /* non-critical */
          }

          return true;
        });

        if (result !== null) {
          published++;
        } else {
          logger.debug(`Skipping scheduled publish for job ${sj.id} — already locked`);
        }
      }

      logger.info(`Published ${published}/${scheduledJobs.length} scheduled jobs`);
      return { published, total: scheduledJobs.length };
    };

    return await Promise.race([
      processScheduled(),
      new Promise<never>((_resolve, reject) =>
        setTimeout(
          () => reject(new Error('Scheduled publish worker timeout after 60s')),
          TIMEOUT_MS
        )
      ),
    ]);
  } catch (error) {
    logger.error('Scheduled publish check failed:', error);
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}
