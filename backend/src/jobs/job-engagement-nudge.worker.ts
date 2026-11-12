import type { Job } from 'bullmq';
import logger from '../config/logger';
import { prisma } from '../config/prisma';
import { JobOrigin, JobStatus } from '@prisma/client';
import { withLock } from '../utils/distributed-lock';
import { employerJobsWaiting, jobNoApplicationsYet } from '../templates/email/job';

const APP_URL = (process.env.FRONTEND_URL || 'https://hireadda.in').replace(/\/+$/, '');

/**
 * Job-engagement nudges — the "posted and forgotten" problem.
 *
 * Two distinct silences were previously invisible to the platform:
 *
 *   1. NO APPLICATIONS — a job has been live for a while and attracted nobody.
 *      Usually fixable (salary hidden, skills too narrow, no description), but
 *      the employer has no idea anything is wrong. Nudged once at 7 days.
 *
 *   2. DORMANT EMPLOYER — jobs are live and may even have applicants waiting,
 *      but the employer has not signed in for 14 days. Candidates sit
 *      un-reviewed, which is worse than no applications: real people are
 *      waiting on someone who is not coming back.
 *
 * DELIBERATELY CONSERVATIVE — this sends unsolicited mail, so:
 *   · `lastExpirationWarning` is reused as a per-job "we already nudged you"
 *     stamp, giving a hard 7-day floor between ANY two nudges about one job.
 *     That also means expiry warnings and these nudges can never pile onto the
 *     same job in the same week.
 *   · A dormant company is nudged at most once a week (a Redis key per
 *     company, 11 Nov 2026: before, every daily run nudged it again).
 *   · Batches are capped (100/50) per run, exactly like the sibling workers.
 *   · Jobs about to expire are skipped — the expiry warning already covers
 *     them and two mails about one job in a day is spam.
 *   · Everything runs under a distributed lock so multiple instances cannot
 *     double-send.
 */

/** A job must be live this long with zero applications before we say anything. */
const NO_APPLICATION_DAYS = 7;
/** Employer signed out this long while jobs are live = dormant. */
const DORMANT_DAYS = 14;
/** Never nudge the same job twice inside this window. */
const NUDGE_COOLDOWN_DAYS = 7;
/** Leave jobs expiring within this window to the expiration-warning worker. */
const EXPIRY_HANDOFF_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

export async function handleJobEngagementNudge(job: Job) {
  logger.info(`Processing job engagement nudges ${job.id}`);

  const result = await withLock('lock:job-engagement-nudge', 600, async () => {
    const now = new Date();
    const cooldownCutoff = new Date(now.getTime() - NUDGE_COOLDOWN_DAYS * DAY_MS);
    const expiryHandoff = new Date(now.getTime() + EXPIRY_HANDOFF_DAYS * DAY_MS);
    const { notificationService } = await import('../services/notification.service');

    let noApplicationNudges = 0;
    let dormantNudges = 0;

    /* ── 1. Live jobs with zero applications ── */
    // Native jobs of companies with an owner: external jobs take no
    // applications here, and an unclaimed company has nobody to tell.
    const staleJobs = await prisma.jobPost.findMany({
      where: {
        status: JobStatus.OPEN,
        origin: JobOrigin.NATIVE,
        company: { userId: { not: null } },
        createdAt: { lte: new Date(now.getTime() - NO_APPLICATION_DAYS * DAY_MS) },
        applications: { none: {} },
        OR: [{ lastExpirationWarning: null }, { lastExpirationWarning: { lt: cooldownCutoff } }],
        // Hand off to the expiry warning rather than double-mailing.
        NOT: { expiresAt: { not: null, lte: expiryHandoff } },
      },
      select: {
        id: true,
        title: true,
        company: {
          select: {
            userId: true,
            user: { select: { email: true, firstName: true, isEmailVerified: true } },
          },
        },
      },
      take: 100,
    });

    for (const stale of staleJobs) {
      if (!stale.company?.userId) continue;
      try {
        const owner = stale.company.user;
        const link = `/employer/jobs/${stale.id}`;
        // The email it always meant to send (until 11 Nov 2026 it listed email and sent none)
        const tmpl = owner?.isEmailVerified
          ? jobNoApplicationsYet({
              name: owner.firstName,
              jobTitle: stale.title,
              daysLive: NO_APPLICATION_DAYS,
              link: `${APP_URL}${link}`,
            })
          : null;
        await notificationService.send({
          userId: stale.company.userId,
          title: 'No applications yet',
          message:
            `"${stale.title}" has been live for ${NO_APPLICATION_DAYS} days without any applications. ` +
            'Adding a salary range, widening the required skills, or expanding the location usually helps.',
          type: 'WARNING',
          category: 'job',
          link,
          channels: tmpl ? ['in_app', 'email'] : ['in_app'],
          ...(tmpl && owner
            ? {
                emailOptions: {
                  to: owner.email,
                  subject: tmpl.subject,
                  html: tmpl.html,
                  text: tmpl.text,
                },
              }
            : {}),
        });
        await prisma.jobPost.update({
          where: { id: stale.id },
          data: { lastExpirationWarning: now },
        });
        noApplicationNudges += 1;
      } catch (err) {
        logger.error(`Failed no-application nudge for job ${stale.id}`, err);
      }
    }

    /* ── 2. Dormant employers with live jobs ── */
    const dormantCutoff = new Date(now.getTime() - DORMANT_DAYS * DAY_MS);
    const dormantCompanies = await prisma.companyProfile.findMany({
      where: {
        user: {
          OR: [{ lastActiveAt: { lt: dormantCutoff } }, { lastActiveAt: null }],
        },
        jobs: { some: { status: JobStatus.OPEN, origin: JobOrigin.NATIVE } },
      },
      select: {
        id: true,
        companyName: true,
        userId: true,
        user: { select: { email: true, firstName: true, isEmailVerified: true } },
        _count: {
          select: { jobs: { where: { status: JobStatus.OPEN, origin: JobOrigin.NATIVE } } },
        },
      },
      take: 50,
    });

    const { redis } = await import('../config/redis');
    for (const company of dormantCompanies) {
      if (!company.userId) continue;
      try {
        // A week between two dormancy nudges to one company: it runs daily,
        // and the employer isn't signing in to see the last one. Redis down:
        // skip rather than risk a daily email.
        const fresh = await redis
          .set(`nudge:dormant:${company.id}`, '1', 'EX', NUDGE_COOLDOWN_DAYS * 86_400, 'NX')
          .catch(() => null);
        if (fresh !== 'OK') continue;
        // Pending applicants are the strongest reason to come back, so lead
        // with them when there are any.
        const pending = await prisma.jobApplication.count({
          where: {
            job: { companyId: company.id, status: JobStatus.OPEN },
            status: { in: ['APPLIED', 'VIEWED'] },
          },
        });
        const openCount = company._count.jobs;
        const link = pending > 0 ? '/employer/applications' : '/employer/jobs';
        const owner = company.user;
        const tmpl = owner?.isEmailVerified
          ? employerJobsWaiting({
              name: owner.firstName,
              companyName: company.companyName,
              openJobs: openCount,
              pendingApplications: pending,
              link: `${APP_URL}${link}`,
            })
          : null;
        await notificationService.send({
          userId: company.userId,
          title:
            pending > 0 ? `${pending} applicant(s) waiting for you` : 'Your jobs are still live',
          message:
            pending > 0
              ? `You have ${pending} application(s) awaiting review across ${openCount} live job(s). Candidates are waiting to hear back.`
              : `You have ${openCount} live job(s) on Hire Adda. Reviewing or refreshing them keeps them visible to candidates.`,
          type: 'INFO',
          category: 'job',
          link,
          channels: tmpl ? ['in_app', 'email'] : ['in_app'],
          ...(tmpl && owner
            ? {
                emailOptions: {
                  to: owner.email,
                  subject: tmpl.subject,
                  html: tmpl.html,
                  text: tmpl.text,
                },
              }
            : {}),
        });
        dormantNudges += 1;
      } catch (err) {
        logger.error(`Failed dormancy nudge for company ${company.id}`, err);
      }
    }

    logger.info(
      `Engagement nudges sent — no-application: ${noApplicationNudges}, dormant: ${dormantNudges}`
    );
    return { noApplicationNudges, dormantNudges };
  });

  if (result === null) {
    logger.info('Job engagement nudge skipped — another instance holds the lock');
    return { skipped: true };
  }
  return result;
}
