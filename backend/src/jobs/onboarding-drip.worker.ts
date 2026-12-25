import type { Job } from 'bullmq';
import { Worker } from './audited-worker';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { ONBOARDING_DRIP_QUEUE_NAME } from './onboarding-drip.queue';
import { env } from '../config/env';
import { withExtractedContext, SpanKind } from '../utils/trace-propagation';

interface OnboardingDripData {
  userId: string;
  role: string;
  step: 'day1' | 'day3' | 'day7';
}

export function createOnboardingDripWorker(): Worker<OnboardingDripData> {
  const worker = new Worker<OnboardingDripData>(
    ONBOARDING_DRIP_QUEUE_NAME,
    async (job: Job<OnboardingDripData>) => {
      const traceCtx = (job.data as Record<string, any>)?._traceContext || {};
      return withExtractedContext(
        traceCtx,
        `bullmq.process ${job.name}`,
        SpanKind.CONSUMER,
        async () => {
          const { userId, role, step } = job.data;
          logger.info(`Processing onboarding drip: step=${step} for user ${userId}`);

          const prisma = (await import('../config/prisma')).default;

          // Verify user still exists, is active, and email is verified
          const user = await prisma.user.findUnique({
            where: { id: userId },
            select: {
              id: true,
              email: true,
              firstName: true,
              isEmailVerified: true,
              isActive: true,
              isSuspended: true,
              deletionRequestedAt: true,
              role: true,
            },
          });

          if (
            !user ||
            !user.isActive ||
            user.isSuspended ||
            user.deletionRequestedAt ||
            !user.isEmailVerified
          ) {
            logger.info(`Skipping drip ${step} for user ${userId}: inactive/unverified/deleted`);
            return { skipped: true, reason: 'user_ineligible' };
          }

          // Role + step pick the copy; 'VENDOR_CONNECT' is the capability-
          // activation drip, enqueued when an employer starts Vendor Connect.
          const { onboardingDripEmail } = await import('../templates/email/onboarding-drip');
          const tmpl = onboardingDripEmail({ role, step, name: user.firstName || 'there' });
          if (!tmpl) {
            logger.warn(`No drip template for role=${role}, step=${step}`);
            return { skipped: true, reason: 'no_template' };
          }

          // Send via notification service (email + in-app)
          const { notificationService } = await import('../services/notification.service');
          await notificationService.send({
            userId,
            title: tmpl.subject,
            message: tmpl.message,
            type: 'INFO',
            category: 'onboarding',
            link: tmpl.link,
            // No push (11 Nov 2026): tips are no reason to interrupt, and push can
            // only be turned off as a whole, losing the alerts that matter
            channels: ['in_app', 'email'],
            emailOptions: {
              to: user.email,
              subject: tmpl.subject,
              html: tmpl.html,
              text: tmpl.text,
            },
          });

          logger.info(`Onboarding drip ${step} sent to ${user.email}`);
          return { sent: true, step };
        }
      );
    },
    {
      connection: redis,
      concurrency: parseInt(env.BULLMQ_ONBOARDING_DRIP_CONCURRENCY, 10),
      lockDuration: 60000,
    }
  );

  worker.on('completed', (job) => {
    logger.info(`Onboarding drip job ${job.id} completed`);
  });

  worker.on('failed', (job, err) => {
    logger.error(`Onboarding drip job ${job?.id} failed: ${err.message}`);
  });

  return worker;
}
