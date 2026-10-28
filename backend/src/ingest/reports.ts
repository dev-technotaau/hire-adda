import { z } from 'zod';
import {
  ExternalJobState,
  JobOrigin,
  JobReportReason,
  JobReportStatus,
  JobStatus,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { jobReportsTotal } from './metrics';
import { notifyAdmins } from './notify/admin';
import { workItem } from '../services/staff-work-items';
import { SoftHideReason, softHide } from './persist/lifecycle';
import { loadSource, policiesFor } from './runner/context';
import { queueLivenessCheck } from './reconcile/liveness';
import { hashIp } from './privacy';

/**
 * "Report this job" and rights-holder takedowns (master §10.2–§10.4, §9.13;
 * free-routes §3.11, tasks 1.14 and 1.21)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Anyone can report a job; only reports from distinct, verified, signed-in
 * accounts count toward hiding one, and every reporter is rate-limited per
 * account and per IP hash, so two throwaway emails can't take a job down.
 * On an external job: two such "scam" or "fee requested" reports hide it
 * pending review; `reportsToHide` "closed" or "broken link" reports queue a
 * liveness check, and a failed check hides it. Signed-out reports go to the
 * review queue only. Native jobs are never hidden by reports. Each report
 * carries an SLA: 3 hours for a takedown, 36 hours for scams and fees,
 * 7 days otherwise.
 */

const HOUR = 3_600_000;
const SLA_MS: Record<JobReportReason, number> = {
  RIGHTS_HOLDER: 3 * HOUR,
  SCAM: 36 * HOUR,
  FEE_REQUESTED: 36 * HOUR,
  CLOSED: 7 * 24 * HOUR,
  BROKEN_LINK: 7 * 24 * HOUR,
  DUPLICATE: 7 * 24 * HOUR,
  WRONG_DETAILS: 7 * 24 * HOUR,
  OTHER: 7 * 24 * HOUR,
};

const SCAM_REASONS: JobReportReason[] = [JobReportReason.SCAM, JobReportReason.FEE_REQUESTED];
const CLOSED_REASONS: JobReportReason[] = [JobReportReason.CLOSED, JobReportReason.BROKEN_LINK];
/** Distinct verified accounts whose scam reports hide a job */
const SCAM_REPORTS_TO_HIDE = 2;

const LIMITS = { perAccountPerDay: 20, perIpPerDay: 30, abuseAlertAt: 10 };

export const jobReportSchema = z.object({
  reason: z.nativeEnum(JobReportReason),
  note: z.string().trim().max(2000).optional(),
  reporterEmail: z.string().trim().toLowerCase().email().max(200).optional(),
});

function istDay(): string {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

async function bump(key: string): Promise<number> {
  try {
    const n = await redis.incr(key);
    if (n === 1) await redis.expire(key, 2 * 86_400);
    return n;
  } catch {
    return 0;
  }
}

/** Count a report against the reporter's limits; alerts once a day on abuse. */
async function rateLimit(userId: string | null, ipHash: string | null): Promise<void> {
  const day = istDay();
  const counts = await Promise.all([
    userId ? bump(`ingest:report:u:${userId}:${day}`) : Promise.resolve(0),
    ipHash ? bump(`ingest:report:ip:${ipHash}:${day}`) : Promise.resolve(0),
  ]);
  if (counts[0] > LIMITS.perAccountPerDay || counts[1] > LIMITS.perIpPerDay) {
    throw new AppError(
      'You have reported many jobs today. Please try again tomorrow.',
      429,
      'REPORT_LIMIT'
    );
  }
  if (counts[0] === LIMITS.abuseAlertAt || counts[1] === LIMITS.abuseAlertAt) {
    await notifyAdmins({
      kind: 'REPORT',
      title: 'Unusual reporting activity',
      message: `One ${counts[0] >= LIMITS.abuseAlertAt ? 'account' : 'network address'} has reported ${LIMITS.abuseAlertAt} jobs today. Check the reports queue for abuse.`,
      link: '/super-admin/external-jobs/reports',
      metadata: { userId, ipHash },
    });
  }
}

export async function submitJobReport(args: {
  jobPostId: string;
  input: z.infer<typeof jobReportSchema>;
  userId: string | null;
  ip: string | null;
}): Promise<{ id: string; hidden: boolean }> {
  const job = await prisma.jobPost.findUnique({
    where: { id: args.jobPostId },
    select: {
      id: true,
      origin: true,
      status: true,
      title: true,
      sourceId: true,
      externalLink: { select: { id: true, state: true } },
    },
  });
  if (!job) throw new AppError('Job not found', 404);
  if (!args.userId && !args.input.reporterEmail) {
    throw new AppError(
      'Sign in, or give an email address so we can follow up',
      400,
      'REPORTER_EMAIL_REQUIRED'
    );
  }
  const ipHash = hashIp(args.ip);
  await rateLimit(args.userId, ipHash);
  const user = args.userId
    ? await prisma.user.findUnique({
        where: { id: args.userId },
        select: { isEmailVerified: true, isActive: true },
      })
    : null;
  const verified = Boolean(user?.isEmailVerified && user.isActive);

  // One open report per account and job: a second one updates it.
  const existing = args.userId
    ? await prisma.jobReport.findFirst({
        where: { jobPostId: job.id, userId: args.userId, status: JobReportStatus.OPEN },
      })
    : null;
  const dueAt = new Date(Date.now() + SLA_MS[args.input.reason]);
  const report = existing
    ? await prisma.jobReport.update({
        where: { id: existing.id },
        data: {
          reason: args.input.reason,
          note: args.input.note ?? existing.note,
          dueAt: dueAt < existing.dueAt ? dueAt : existing.dueAt,
        },
      })
    : await prisma.jobReport.create({
        data: {
          jobPostId: job.id,
          userId: args.userId,
          reporterEmail: args.userId ? null : (args.input.reporterEmail ?? null),
          verifiedReporter: verified,
          ipHash,
          reason: args.input.reason,
          note: args.input.note ?? null,
          dueAt,
        },
      });
  jobReportsTotal.inc({ reason: args.input.reason });

  let hidden = false;
  if (job.origin === JobOrigin.EXTERNAL && job.externalLink && verified) {
    hidden = await maybeAutoHide(job.id, job.externalLink.id, job.sourceId, args.input.reason);
  }
  if (args.input.reason === JobReportReason.RIGHTS_HOLDER || hidden) {
    await notifyAdmins({
      kind: 'REPORT',
      title: hidden ? `A reported job was hidden: ${job.title}` : `Takedown request: ${job.title}`,
      message: hidden
        ? 'Verified reports hid it pending your review.'
        : 'A rights holder asked for this job to be removed. The 3-hour takedown clock is running.',
      link: `/super-admin/external-jobs/reports?jobPostId=${job.id}`,
      metadata: { reportId: report.id, jobPostId: job.id, ...workItem('job-report', report.id) },
    });
  }
  return { id: report.id, hidden };
}

/** Distinct verified accounts with an open report of these reasons on a job. */
async function verifiedReporters(jobPostId: string, reasons: JobReportReason[]): Promise<number> {
  const rows = await prisma.jobReport.findMany({
    where: {
      jobPostId,
      status: JobReportStatus.OPEN,
      verifiedReporter: true,
      reason: { in: reasons },
      userId: { not: null },
    },
    distinct: ['userId'],
    select: { userId: true },
  });
  return rows.length;
}

async function maybeAutoHide(
  jobPostId: string,
  linkId: string,
  sourceId: string | null,
  reason: JobReportReason
): Promise<boolean> {
  if (SCAM_REASONS.includes(reason)) {
    if ((await verifiedReporters(jobPostId, SCAM_REASONS)) >= SCAM_REPORTS_TO_HIDE) {
      const n = await softHide({ id: linkId }, SoftHideReason.REPORTED);
      if (n > 0) logger.warn(`External job ${jobPostId} hidden by scam reports, pending review`);
      return n > 0;
    }
    return false;
  }
  if (CLOSED_REASONS.includes(reason) && sourceId) {
    const threshold = await reportsToHide(sourceId);
    if ((await verifiedReporters(jobPostId, CLOSED_REASONS)) >= threshold) {
      // Hidden only when a fresh check of the link agrees (reconcile/liveness).
      await queueLivenessCheck(linkId, 'report');
    }
  }
  return false;
}

async function reportsToHide(sourceId: string): Promise<number> {
  const source = await loadSource(sourceId);
  if (!source) return 3;
  const { policy } = await policiesFor(source, null);
  return policy.expiry.reportsToHide;
}

/**
 * Called by the liveness check on a first GONE: if enough verified accounts
 * reported the job closed or broken, it is hidden now rather than after the
 * confirming second check.
 */
export async function hideIfReportedClosed(link: {
  id: string;
  jobPostId: string | null;
  sourceId: string;
  state: ExternalJobState;
}): Promise<boolean> {
  if (!link.jobPostId || link.state !== ExternalJobState.ACTIVE) return false;
  const threshold = await reportsToHide(link.sourceId);
  if ((await verifiedReporters(link.jobPostId, CLOSED_REASONS)) < threshold) return false;
  return (await softHide({ id: link.id }, SoftHideReason.REPORTED)) > 0;
}

/** Open reports on jobs that are now closed resolve themselves (hourly). */
export async function resolveReportsOnClosedJobs(): Promise<number> {
  const res = await prisma.jobReport.updateMany({
    where: {
      status: JobReportStatus.OPEN,
      reason: { in: CLOSED_REASONS },
      jobPost: { status: { in: [JobStatus.CLOSED, JobStatus.EXPIRED] } },
    },
    data: { status: JobReportStatus.ACTIONED, resolution: 'The job closed', handledAt: new Date() },
  });
  return res.count;
}
