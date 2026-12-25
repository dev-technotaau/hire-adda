import prisma from '../config/prisma';
import { redis } from '../config/redis';
import type { AlertFrequency } from '@prisma/client';
import { AppError } from '../middleware/error';
import { jobService } from './job.service';
import { notificationService, type NotificationChannel } from './notification.service';
import logger from '../config/logger';
import { jobAlertWhatsapp } from '../templates/whatsapp';
import type { Prisma } from '@prisma/client';
import { DUE_AFTER_MS, inQuietHoursFor } from './digest-policy.service';
import type * as JobEmailTemplates from '../templates/email/job';

type ActiveFrequency = Exclude<AlertFrequency, 'OFF'>;

const DAY_MS = 24 * 3600_000;

/**
 * How long after its last run an alert is due again: just under the period,
 * with the digest policy's tolerance, so an hourly cron that starts a few
 * seconds earlier than last time can't push an alert back a whole hour.
 */
const DUE_AFTER: Record<ActiveFrequency, number> = {
  INSTANT: 55 * 60_000,
  DAILY: DUE_AFTER_MS.DAILY,
  WEEKLY: DUE_AFTER_MS.WEEKLY,
};

/**
 * The furthest back one alert looks for new jobs — about two periods. After a
 * long gap (a scheduler outage, an alert paused for months) the first message
 * covers the last stretch instead of announcing months of jobs as "new".
 * INSTANT gets a day rather than two hours so jobs posted during the user's
 * quiet hours still go out the next morning.
 */
const MAX_LOOKBACK: Record<ActiveFrequency, number> = {
  INSTANT: DAY_MS,
  DAILY: 2 * DAY_MS,
  WEEKLY: 14 * DAY_MS,
};

/** Jobs listed in one alert; the count it reports covers all of them. */
const JOBS_PER_ALERT = 5;
/** Due alerts loaded per query. */
const ALERT_BATCH_SIZE = 200;

const ALERT_USER_SELECT = {
  id: true,
  firstName: true,
  email: true,
  isEmailVerified: true,
  mobileNumber: true,
  isWhatsappVerified: true,
  whatsappNumber: true,
} as const;

type DueAlert = Prisma.JobAlertGetPayload<{
  include: { user: { select: typeof ALERT_USER_SELECT } };
}>;

type AlertOutcome = 'sent' | 'noNewJobs' | 'quietHours' | 'skipped' | 'failed';

interface AlertRun {
  now: Date;
  /** Quiet-hours answer per user, looked up once per run. */
  quiet: Map<string, boolean>;
  templates: typeof JobEmailTemplates;
}

/** What an alert reads off a search hit (same in the search and DB-fallback shapes). */
interface AlertJob {
  id: string;
  title: string;
  location?: string | null;
  company?: { companyName?: string | null } | null;
  /** The alert owner's match (0–100), when they're a candidate */
  matchScore?: number;
}

interface CreateAlertData {
  name: string;
  filters: Record<string, unknown>;
  frequency: AlertFrequency;
}

interface UpdateAlertData {
  name?: string;
  filters?: Record<string, unknown>;
  frequency?: AlertFrequency;
  isActive?: boolean;
}

const MAX_ALERTS_PER_USER = 10;

export const jobAlertService = {
  async createAlert(userId: string, data: CreateAlertData) {
    // Walk-ins near them, their notice period, their degree or batch: Premium's stage alerts
    const { assertAlertFiltersAllowed } = await import('./stage-alerts.service');
    await assertAlertFiltersAllowed(userId, data.filters);
    const count = await prisma.jobAlert.count({ where: { userId } });
    if (count >= MAX_ALERTS_PER_USER) {
      throw new AppError(
        `Maximum ${MAX_ALERTS_PER_USER} job alerts allowed`,
        400,
        'MAX_ALERTS_REACHED'
      );
    }

    return prisma.jobAlert.create({
      data: {
        userId,
        name: data.name,
        filters: data.filters as Prisma.InputJsonValue,
        frequency: data.frequency,
      },
    });
  },

  async getAlerts(userId: string) {
    return prisma.jobAlert.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  },

  async updateAlert(userId: string, alertId: string, data: UpdateAlertData) {
    const alert = await prisma.jobAlert.findFirst({
      where: { id: alertId, userId },
    });

    if (!alert) {
      throw new AppError('Job alert not found', 404, 'ALERT_NOT_FOUND');
    }
    if (data.filters !== undefined) {
      const { assertAlertFiltersAllowed } = await import('./stage-alerts.service');
      await assertAlertFiltersAllowed(userId, data.filters);
    }

    return prisma.jobAlert.update({
      where: { id: alertId },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.filters !== undefined && { filters: data.filters as Prisma.InputJsonValue }),
        ...(data.frequency !== undefined && { frequency: data.frequency }),
        ...(data.isActive !== undefined && { isActive: data.isActive }),
      },
    });
  },

  async deleteAlert(userId: string, alertId: string) {
    const alert = await prisma.jobAlert.findFirst({
      where: { id: alertId, userId },
    });

    if (!alert) {
      throw new AppError('Job alert not found', 404, 'ALERT_NOT_FOUND');
    }

    await prisma.jobAlert.delete({ where: { id: alertId } });
  },

  async getAlertMatches(userId: string, alertId: string, page = 1, limit = 20) {
    const alert = await prisma.jobAlert.findFirst({
      where: { id: alertId, userId },
    });

    if (!alert) {
      throw new AppError('Job alert not found', 404, 'ALERT_NOT_FOUND');
    }

    // The career-stage filters and "mine" markers, read from their profile
    // (services/stage-alerts.service.ts); a stage alert off the plan shows nothing
    const { alertSearchFilters } = await import('./stage-alerts.service');
    const filters = await alertSearchFilters(alert);
    if (!filters) {
      return {
        jobs: [],
        pagination: { page, limit, total: 0, totalPages: 0 },
      } as unknown as Awaited<ReturnType<typeof jobService.searchJobs>>;
    }
    const result = await jobService.searchJobs({
      ...filters,
      page,
      limit,
    } as any);

    // Reset new match count when user views matches
    await prisma.jobAlert
      .update({
        where: { id: alertId },
        data: { newMatchCount: 0 },
      })
      .catch(() => {
        /* best effort */
      });

    return result;
  },

  /**
   * One pass over the alerts that are due (the hourly cron). Each alert is
   * claimed in the database before anything is sent, so overlapping runs — a
   * retry starting while a timed-out run is still finishing — can't notify
   * twice. Stops taking new alerts at `deadline` or when `signal` aborts; the
   * rest stay due and go out on the next run.
   */
  async processAlerts(opts: { deadline?: number; signal?: AbortSignal } = {}) {
    const now = new Date();
    const deadline = opts.deadline ?? Number.POSITIVE_INFINITY;
    const dueBefore = (frequency: ActiveFrequency) =>
      new Date(now.getTime() - DUE_AFTER[frequency]);
    const run: AlertRun = {
      now,
      quiet: new Map(),
      templates: await import('../templates/email/job'),
    };
    const tally: Record<AlertOutcome, number> = {
      sent: 0,
      noNewJobs: 0,
      quietHours: 0,
      skipped: 0,
      failed: 0,
    };
    let stoppedEarly = false;
    let afterId: string | undefined;

    for (;;) {
      // Only due alerts, in id order, so each is visited once per run even
      // when it's left due (quiet hours, failures).
      const alerts = await prisma.jobAlert.findMany({
        where: {
          isActive: true,
          // Not to an account that is closed, suspended or being deleted
          user: { isActive: true, isSuspended: false, deletionRequestedAt: null },
          ...(afterId ? { id: { gt: afterId } } : {}),
          OR: [
            { frequency: { not: 'OFF' }, lastNotifiedAt: null },
            { frequency: 'INSTANT', lastNotifiedAt: { lte: dueBefore('INSTANT') } },
            { frequency: 'DAILY', lastNotifiedAt: { lte: dueBefore('DAILY') } },
            { frequency: 'WEEKLY', lastNotifiedAt: { lte: dueBefore('WEEKLY') } },
          ],
        },
        orderBy: { id: 'asc' },
        take: ALERT_BATCH_SIZE,
        include: { user: { select: ALERT_USER_SELECT } },
      });

      for (const alert of alerts) {
        if (opts.signal?.aborted || Date.now() >= deadline) {
          stoppedEarly = true;
          break;
        }
        const outcome = await runAlert(alert, run).catch((error): AlertOutcome => {
          logger.error(`Job alert ${alert.id} failed`, error);
          return 'failed';
        });
        tally[outcome]++;
      }
      if (stoppedEarly || alerts.length < ALERT_BATCH_SIZE) break;
      afterId = alerts[alerts.length - 1].id;
    }

    const summary = { ...tally, stoppedEarly };
    logger.info('Job alerts processed', summary);
    return summary;
  },
};

/** Quiet hours → claim → search → notify, for one due alert. */
async function runAlert(alert: DueAlert, run: AlertRun): Promise<AlertOutcome> {
  const { now } = run;

  // Quiet hours: leave it due. The first run after the window sends it, and
  // the look-back still covers whatever was posted overnight.
  let quiet = run.quiet.get(alert.userId);
  if (quiet === undefined) {
    quiet = await inQuietHoursFor(alert.userId, now);
    run.quiet.set(alert.userId, quiet);
  }
  if (quiet) return 'quietHours';

  // Claim: move lastNotifiedAt to this run only if it still holds the value we
  // read. If another run got there first (or the alert was just paused), this
  // one skips it.
  const claimed = await prisma.jobAlert.updateMany({
    where: {
      id: alert.id,
      isActive: true,
      frequency: { not: 'OFF' },
      lastNotifiedAt: alert.lastNotifiedAt,
    },
    data: { lastNotifiedAt: now },
  });
  if (claimed.count === 0) return 'skipped';

  // New = went live since the last run (or since the alert was created), never
  // further back than MAX_LOOKBACK. Ends at `now`, where the next run starts.
  const since = Math.max(
    (alert.lastNotifiedAt ?? alert.createdAt).getTime(),
    now.getTime() - MAX_LOOKBACK[alert.frequency as ActiveFrequency]
  );

  // The career-stage filters and "mine" markers, read from the owner's profile
  // (services/stage-alerts.service.ts). A stage alert whose owner no longer
  // holds the plan, or lacks what it reads, waits: its window is skipped.
  const { alertSearchFilters } = await import('./stage-alerts.service');
  const alertFilters = await alertSearchFilters(alert).catch(() => null);
  if (!alertFilters) return 'skipped';

  let result: Awaited<ReturnType<typeof jobService.searchJobs>>;
  try {
    result = await jobService.searchJobs(
      {
        ...alertFilters,
        // Listed since the last run (publishedAt): an external job posted at its
        // source earlier is still new here.
        listedAfter: new Date(since).toISOString(),
        listedBefore: now.toISOString(),
        sortBy: 'date', // the newest, not the most boosted
        page: 1,
        // A few more than are sent: a candidate's best fits among them go first
        limit: JOBS_PER_ALERT * 4,
        // External jobs only where their source allows alerts (free-routes §3.6).
        surface: 'alerts',
      } as any,
      // Each job's match for a candidate (matching/engine.ts); none for anyone else
      { matchFor: alert.userId }
    );
  } catch (error) {
    // Nothing went out: hand the claim back so the next run retries this
    // window instead of skipping it.
    await prisma.jobAlert
      .updateMany({
        where: { id: alert.id, lastNotifiedAt: now },
        data: { lastNotifiedAt: alert.lastNotifiedAt },
      })
      .catch(() => {});
    logger.error(`Job alert ${alert.id}: search failed, will retry next run`, error);
    return 'failed';
  }

  const total = result.pagination?.total || 0;
  if (total === 0) return 'noNewJobs';
  try {
    // The alert card's "N new" badge counts every match since the user last
    // opened the alert (opening it resets it to 0). Add to it, never
    // overwrite: a run with nothing new must not wipe matches they haven't
    // seen. Counted before sending, so a failed send still shows them.
    await prisma.jobAlert.update({
      where: { id: alert.id },
      data: { newMatchCount: { increment: total } },
    });
    // The best fits first, newest first among equals (a stable sort keeps the date order)
    const jobs = [...((result.jobs || []) as AlertJob[])].sort(
      (a, b) => (b.matchScore ?? 0) - (a.matchScore ?? 0)
    );
    await notifyAlert(alert, jobs, total, run);
  } catch (error) {
    // Not handed back: some channels may already have gone out, and a repeat
    // is worse than a miss.
    logger.error(`Job alert ${alert.id}: sending failed`, error);
    return 'failed';
  }
  return 'sent';
}

/** Job-alert WhatsApp: one per person per rolling day, across all their alerts (task 0.8). */
const ALERT_WHATSAPP_WINDOW_SECONDS = 24 * 60 * 60;

/**
 * Claim today's job-alert WhatsApp for this user; false when one already went
 * out within the window. An instant alert runs hourly, and at external-job
 * volume every run finds something, so without this a user could get a
 * WhatsApp message every hour. Fails closed: if Redis can't answer, this send
 * goes without WhatsApp rather than risk a burst.
 */
async function claimAlertWhatsapp(userId: string): Promise<boolean> {
  try {
    const claimed = await redis.set(
      `job-alert:wa:${userId}`,
      '1',
      'EX',
      ALERT_WHATSAPP_WINDOW_SECONDS,
      'NX'
    );
    return claimed === 'OK';
  } catch {
    return false;
  }
}

/**
 * In-app and push always; email when verified; WhatsApp when verified, at most
 * once a day per user. The email subject and the push / in-app title are the
 * same headline, with the full count.
 */
async function notifyAlert(alert: DueAlert, jobs: AlertJob[], total: number, run: AlertRun) {
  const channels: NotificationChannel[] = ['in_app', 'fcm', 'web_push'];
  let emailOptions;
  let whatsappOptions;

  const frontendUrl = process.env.FRONTEND_URL || 'https://hireadda.in';

  if (alert.user.isEmailVerified && alert.user.email) {
    channels.push('email');
    const tmpl = run.templates.jobAlert(
      alert.user.firstName || 'Candidate',
      jobs.slice(0, JOBS_PER_ALERT).map((j) => ({
        title: j.title,
        company: j.company?.companyName || 'Unknown',
        // "Pune · 86% match": a good fit says so (55 and up)
        location:
          [j.location, j.matchScore && j.matchScore >= 55 ? `${j.matchScore}% match` : null]
            .filter(Boolean)
            .join(' · ') || undefined,
        link: `${frontendUrl}/candidate/jobs/${j.id}`,
      })),
      { total, alertName: alert.name }
    );
    emailOptions = {
      to: alert.user.email,
      subject: tmpl.subject,
      html: tmpl.html,
      text: tmpl.text,
    };
  }

  const waTarget = alert.user.whatsappNumber || alert.user.mobileNumber;
  if (alert.user.isWhatsappVerified && !waTarget) {
    logger.warn(
      `[processJobAlerts] WhatsApp verified but no target number for user ${alert.userId} ` +
        `(whatsappNumber=${alert.user.whatsappNumber}, mobileNumber=${alert.user.mobileNumber})`
    );
  }
  if (alert.user.isWhatsappVerified && waTarget && (await claimAlertWhatsapp(alert.userId))) {
    channels.push('whatsapp');
    const topJob = jobs[0];
    const waTmpl = jobAlertWhatsapp(
      topJob?.title || 'New Job',
      topJob?.company?.companyName || 'a company',
      `${frontendUrl}/candidate/job-alerts`
    );
    whatsappOptions = {
      to: waTarget,
      ...waTmpl,
    };
  }

  await notificationService.send({
    userId: alert.userId,
    title: run.templates.jobAlertHeadline(total, alert.name),
    message: `Your job alert "${alert.name}" found ${total} new matching job${total === 1 ? '' : 's'}.`,
    type: 'INFO',
    category: 'job_alert',
    link: '/candidate/job-alerts',
    channels,
    emailOptions,
    whatsappOptions,
  });
}
