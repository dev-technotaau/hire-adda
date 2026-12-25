import type { Job } from 'bullmq';
import logger from '../config/logger';
import { prisma } from '../config/prisma';

export async function handleStaleProfileCheck(job: Job) {
  const TIMEOUT_MS = 60_000;
  const timeoutId = setTimeout(() => {
    /* safety net */
  }, TIMEOUT_MS);
  try {
    logger.info(`Processing stale profile check ${job.id}`);

    const processStaleProfiles = async () => {
      const now = new Date();
      const threeMonthsAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
      const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

      // Find candidates who:
      // 1. Haven't updated their profile in 3+ months
      // 2. But are still active on the platform (logged in within 30 days)
      const staleProfiles = await prisma.candidateProfile.findMany({
        where: {
          updatedAt: { lt: threeMonthsAgo },
          user: {
            lastActiveAt: { gt: thirtyDaysAgo },
            isActive: true,
            isSuspended: false,
            deletionRequestedAt: null,
            role: 'CANDIDATE',
          },
        },
        select: {
          id: true,
          userId: true,
          updatedAt: true,
          user: {
            select: {
              firstName: true,
              email: true,
              isEmailVerified: true,
              isWhatsappVerified: true,
              whatsappNumber: true,
              mobileNumber: true,
            },
          },
        },
        take: 200, // Limit per run
      });

      if (staleProfiles.length === 0) {
        logger.info('No stale profiles found');
        return { notified: 0 };
      }

      let notified = 0;
      const { notificationService } = await import('../services/notification.service');
      const { staleProfileReminder, untouchedProfileReminder } =
        await import('../templates/email/onboarding');
      const { redis } = await import('../config/redis');
      const { profileLastUpdatedWhatsapp } = await import('../templates/whatsapp');
      const { istDate } = await import('../utils/ist-time');

      for (const profile of staleProfiles) {
        try {
          const name = profile.user.firstName || 'there';

          // The in-app note comes every week the profile stays stale; the
          // email at most once in 90 days (a Redis key per person). It
          // listed email and sent none until 11 Nov 2026. Redis down: no
          // email this week, rather than one every week.
          const emailDue =
            profile.user.isEmailVerified &&
            (await redis
              .set(`notice:stale-profile:${profile.userId}`, '1', 'EX', 90 * 86_400, 'NX')
              .catch(() => null)) === 'OK';
          // A year or more untouched: the email and note say how long (12 Nov 2026)
          const years = Math.floor(
            (now.getTime() - profile.updatedAt.getTime()) / (365 * 24 * 60 * 60 * 1000)
          );
          const tmpl = !emailDue
            ? null
            : years >= 1
              ? untouchedProfileReminder({
                  name,
                  years,
                  lastUpdated: profile.updatedAt,
                  cadence: 'quarterly',
                })
              : staleProfileReminder(name);

          // WhatsApp at most once in 90 days too (its own key), to a verified number
          const waTo = profile.user.isWhatsappVerified
            ? profile.user.whatsappNumber || profile.user.mobileNumber || null
            : null;
          const waDue =
            !!waTo &&
            (await redis
              .set(`notice:stale-profile:wa:${profile.userId}`, '1', 'EX', 90 * 86_400, 'NX')
              .catch(() => null)) === 'OK';
          const wa = waDue
            ? profileLastUpdatedWhatsapp(istDate(profile.updatedAt), '/candidate/profile')
            : null;
          const channels: Array<'in_app' | 'email' | 'whatsapp'> = ['in_app'];
          if (tmpl) channels.push('email');
          if (wa) channels.push('whatsapp');

          await notificationService.send({
            userId: profile.userId,
            title: 'Keep your profile up to date',
            message:
              years >= 1
                ? `Hi ${name}, your profile hasn't been updated in ${years === 1 ? 'a year' : `${years} years`}. Employers still see it as it was then. Update your skills and experience today!`
                : `Hi ${name}, your profile hasn't been updated in a while. Keeping it fresh helps employers find you. Update your skills and experience today!`,
            type: 'INFO',
            category: 'profile',
            link: '/candidate/profile',
            // The untouched-profile reminder waits 90 days after one of these
            metadata: { reminder: 'stale-profile' },
            channels,
            ...(tmpl
              ? {
                  emailOptions: {
                    to: profile.user.email,
                    subject: tmpl.subject,
                    html: tmpl.html,
                    text: tmpl.text,
                  },
                }
              : {}),
            ...(wa && waTo
              ? {
                  whatsappOptions: {
                    to: waTo,
                    templateName: wa.templateName,
                    components: wa.components,
                  },
                }
              : {}),
          });

          notified++;
        } catch (error) {
          logger.error(`Failed to send stale profile alert to user ${profile.userId}:`, error);
        }
      }

      logger.info(`Sent ${notified}/${staleProfiles.length} stale profile alerts`);
      return { notified, total: staleProfiles.length };
    };

    return await Promise.race([
      processStaleProfiles(),
      new Promise<never>((_resolve, reject) =>
        setTimeout(() => reject(new Error('Stale profile check timeout after 60s')), TIMEOUT_MS)
      ),
    ]);
  } catch (error) {
    logger.error('Stale profile check failed:', error);
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}
