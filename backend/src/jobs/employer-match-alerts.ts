/**
 * Employers told when a candidate who fits one of their live jobs joins or
 * updates their profile (20 Nov 2026).
 *
 * After a profile save (the candidate's `match-jobs` run, debounced), each
 * native open job the candidate fits at least ALERT_MIN is recorded in
 * JobCandidateMatch; the job's employer hears in one digest at most a day
 * ("3 new candidates match your job X"), counts only, never who, through the
 * same notice as a new job's matches. Only candidates employers may find
 * (DISCOVERABLE_CANDIDATE): a private profile or one with the resume search
 * off is never told to an employer; nor anyone who keeps the company away,
 * or has applied to the job (they are in its applicants).
 *
 * External jobs have no employer here, so only native ones count. Imported
 * only by the matching worker (it queues).
 */
import type { Prisma } from '@prisma/client';
import prisma from '../config/prisma';
import redis from '../config/redis';
import logger from '../config/logger';
import { isFeatureEnabled } from '../config/feature-flags';
import { matchingQueue } from './matching.queue';
import { notificationService } from '../services/notification.service';
import { digestPolicy } from '../services/digest-policy.service';
import { DISCOVERABLE_CANDIDATE } from '../services/candidate-visibility';
import { blocksCompany } from '../utils/blocked-companies';
import { ALERT_MIN, employerMay, loadCandidate } from '../matching/engine';
import { JOB_MATCH_SELECT, jobFeaturesFromRow } from '../matching/features';
import { scoreMatch } from '../matching/score';

/**
 * Instant strong-match alerts (20 Nov 2026, the employer Premium plan): a
 * match this strong (0–100), on a job whose plan has them (a Premium job, or
 * an account holding feature.strong_match_alerts), is told at once instead
 * of in the daily digest: someone new who fits (counts only, never who) and
 * a strong applicant (in the app and by push; the new-application notice
 * already went). At most STRONG_DAILY_MAX a rolling day per employer; their
 * quiet hours and the "new candidates" switch still apply. Whatever can't go
 * at once stays for the daily digest.
 */
export const STRONG_ALERT = 80;
const STRONG_DAILY_MAX = 5;
const strongSentKey = (employerUserId: string) => `matching:employer-strong-sent:${employerUserId}`;

/** Whether one more instant alert may go to this employer today (and counts it). */
async function underStrongCap(employerUserId: string): Promise<boolean> {
  try {
    const sent = await redis.incr(strongSentKey(employerUserId));
    if (sent === 1) await redis.expire(strongSentKey(employerUserId), 24 * 60 * 60);
    return sent <= STRONG_DAILY_MAX;
  } catch {
    // Unknown: the daily digest instead
    return false;
  }
}

/** Queue a job's instant strong-match alert; a pending one is joined, not repeated. */
async function scheduleStrongAlert(employerUserId: string, jobId: string, delay = 60_000) {
  await matchingQueue.add(
    'notify-employer-strong',
    { employerUserId, jobId },
    {
      delay,
      deduplication: { id: `employer-strong-${employerUserId}-${jobId}` },
      removeOnComplete: true,
      removeOnFail: 100,
    }
  );
}

/** How long after the first new match an employer's digest goes (more join it meanwhile). */
const DIGEST_DELAY_MS = Number(process.env.EMPLOYER_MATCH_DIGEST_DELAY_MS ?? 2 * 60 * 60 * 1000);
/** One digest per employer per day. */
const DIGEST_GAP_SECONDS = 24 * 60 * 60;
/** The jobs one digest names at most (the ones with the most new matches). */
const JOBS_PER_DIGEST = 3;
/** The most native live jobs one profile save is scored against (the newest). */
const JOBS_SCORED = 500;

const sentKey = (employerUserId: string) => `matching:employer-digest-sent:${employerUserId}`;

/** Queue an employer's digest; a pending one is joined, not repeated. */
async function scheduleEmployerDigest(employerUserId: string, delay = DIGEST_DELAY_MS) {
  await matchingQueue.add(
    'notify-employer-matches',
    { employerUserId },
    {
      delay,
      deduplication: { id: `employer-matches-${employerUserId}` },
      removeOnComplete: true,
      removeOnFail: 100,
    }
  );
}

/**
 * Record the native live jobs a candidate (user id) fits, for their
 * employers' digests, and queue those digests. The number of employers.
 */
export async function matchEmployersForCandidate(userId: string): Promise<number> {
  if (!(await isFeatureEnabled('enableAIMatching'))) return 0;
  const candidate = await loadCandidate(userId);
  if (!candidate) return 0;
  const { row, features } = candidate;
  const findable = await prisma.candidateProfile.count({
    where: { id: row.id, ...DISCOVERABLE_CANDIDATE },
  });
  if (!findable) return 0;

  const jobs = await prisma.jobPost.findMany({
    where: {
      status: 'OPEN',
      origin: 'NATIVE',
      applications: { none: { candidateId: row.id } },
    },
    select: {
      ...JOB_MATCH_SELECT,
      company: { select: { ...JOB_MATCH_SELECT.company.select, userId: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: JOBS_SCORED,
  });

  const employers = new Set<string>();
  const strongJobs: Array<{ employerUserId: string; jobId: string }> = [];
  for (const job of jobs) {
    const employerUserId = job.company?.userId;
    if (!employerUserId) continue;
    if (blocksCompany(row.blockedCompanies ?? [], job.company?.companyName)) continue;
    const match = scoreMatch(features, jobFeaturesFromRow(job), { perspective: 'employer' });
    if (match.score < ALERT_MIN) continue;
    const pair = { jobId_candidateId: { jobId: job.id, candidateId: row.userId } };
    const had = await prisma.jobCandidateMatch.findUnique({
      where: pair,
      select: { employerNotifiedAt: true },
    });
    if (had?.employerNotifiedAt) continue;
    await prisma.jobCandidateMatch.upsert({
      where: pair,
      update: { matchScore: match.score / 100 },
      create: {
        jobId: job.id,
        candidateId: row.userId,
        matchScore: match.score / 100,
        notificationsSent: false,
      },
    });
    employers.add(employerUserId);
    if (match.score >= STRONG_ALERT) strongJobs.push({ employerUserId, jobId: job.id });
  }
  // Strong ones on a job whose plan has instant alerts go at once (the
  // alert checks the plan, quiet hours and the day's limit when it runs)
  for (const { employerUserId, jobId } of strongJobs) {
    const job = jobs.find((j) => j.id === jobId);
    if (!(await employerMay(employerUserId, 'alerts', job).catch(() => false))) continue;
    await scheduleStrongAlert(employerUserId, jobId).catch((err) =>
      logger.warn('Strong-match alert could not be queued', {
        employerUserId,
        jobId,
        err: err instanceof Error ? err.message : err,
      })
    );
  }
  for (const employerUserId of employers) {
    await scheduleEmployerDigest(employerUserId).catch((err) =>
      logger.warn('Employer match digest could not be queued', {
        employerUserId,
        err: err instanceof Error ? err.message : err,
      })
    );
  }
  return employers.size;
}

/**
 * An employer's digest: their live jobs' new matches not told yet, counted
 * per job (the jobs with the most first), then marked told. Held for the
 * rest of the day when one already went out today.
 */
export async function notifyEmployerMatches(
  employerUserId: string
): Promise<{ jobs: number; candidates: number; held?: boolean }> {
  const left = await redis.ttl(sentKey(employerUserId)).catch(() => -2);
  if (left > 0) {
    await matchingQueue
      .add(
        'notify-employer-matches',
        { employerUserId },
        {
          delay: left * 1000 + 60_000,
          deduplication: { id: `employer-matches-held-${employerUserId}` },
          removeOnComplete: true,
          removeOnFail: 100,
        }
      )
      .catch(() => {});
    return { jobs: 0, candidates: 0, held: true };
  }

  const where: Prisma.JobCandidateMatchWhereInput = {
    employerNotifiedAt: null,
    matchScore: { gte: ALERT_MIN / 100 },
    job: { status: 'OPEN', origin: 'NATIVE', company: { userId: employerUserId } },
    candidate: { candidateProfile: { is: DISCOVERABLE_CANDIDATE } },
  };
  const rows = await prisma.jobCandidateMatch.findMany({
    where,
    select: { id: true, jobId: true, candidateId: true, job: { select: { title: true } } },
    take: 1000,
  });
  if (!rows.length) return { jobs: 0, candidates: 0 };

  // Applied since they matched: in the applicants already, not news
  const applied = await prisma.jobApplication.findMany({
    where: {
      jobId: { in: [...new Set(rows.map((r) => r.jobId))] },
      candidate: { userId: { in: [...new Set(rows.map((r) => r.candidateId))] } },
    },
    select: { jobId: true, candidate: { select: { userId: true } } },
  });
  const appliedPairs = new Set(applied.map((a) => `${a.jobId}|${a.candidate.userId}`));
  const fresh = rows.filter((r) => !appliedPairs.has(`${r.jobId}|${r.candidateId}`));

  const byJob = new Map<string, { title: string; count: number }>();
  for (const r of fresh) {
    const had = byJob.get(r.jobId);
    if (had) had.count += 1;
    else byJob.set(r.jobId, { title: r.job.title, count: 1 });
  }
  const told = [...byJob.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, JOBS_PER_DIGEST);
  for (const [jobId, { title, count }] of told) {
    await notificationService
      .notifyMatchingCandidatesFound(employerUserId, jobId, title, count)
      .catch((err) =>
        logger.warn('Employer match notice failed', {
          employerUserId,
          jobId,
          err: err instanceof Error ? err.message : err,
        })
      );
  }
  // Every row read is settled: the ones named, the jobs past the digest's few,
  // and the applied ones (none of them is news tomorrow)
  await prisma.jobCandidateMatch.updateMany({
    where: { id: { in: rows.map((r) => r.id) } },
    data: { employerNotifiedAt: new Date() },
  });
  if (told.length) {
    await redis.set(sentKey(employerUserId), '1', 'EX', DIGEST_GAP_SECONDS).catch(() => {});
  }
  return { jobs: told.length, candidates: fresh.length };
}

/**
 * A job's instant strong-match alert: the strong matches (STRONG_ALERT+) not
 * told yet, among people the employer may find who haven't applied, counted
 * and marked told. Its plan, the "new candidates" switch and quiet hours
 * (which hold it till they end) are checked as it runs; past the day's
 * limit the daily digest has them.
 */
export async function notifyEmployerStrong(
  employerUserId: string,
  jobId: string
): Promise<{ sent: number; held?: string }> {
  const job = await prisma.jobPost.findFirst({
    where: { id: jobId, status: 'OPEN', company: { userId: employerUserId } },
    select: { id: true, title: true, isPremium: true, isFeatured: true },
  });
  if (!job) return { sent: 0 };
  if (!(await employerMay(employerUserId, 'alerts', job))) return { sent: 0, held: 'no_plan' };
  // No cadence (it's the instant one) and outside the shared daily budget
  const decision = await digestPolicy.canSend(
    employerUserId,
    'candidate_recommendations',
    null,
    new Date(),
    { ignoreBudget: true }
  );
  if (!decision.ok) {
    if (decision.reason === 'quiet_hours' && decision.retryAt) {
      await matchingQueue
        .add(
          'notify-employer-strong',
          { employerUserId, jobId },
          {
            delay: Math.max(60_000, decision.retryAt.getTime() - Date.now()),
            deduplication: { id: `employer-strong-held-${employerUserId}-${jobId}` },
            removeOnComplete: true,
            removeOnFail: 100,
          }
        )
        .catch(() => {});
      return { sent: 0, held: 'quiet_hours' };
    }
    return { sent: 0, held: decision.reason };
  }

  const rows = await prisma.jobCandidateMatch.findMany({
    where: {
      jobId,
      employerNotifiedAt: null,
      matchScore: { gte: STRONG_ALERT / 100 },
      candidate: { candidateProfile: { is: DISCOVERABLE_CANDIDATE } },
    },
    select: { id: true, candidateId: true, matchScore: true },
    take: 200,
  });
  if (!rows.length) return { sent: 0 };
  // Applied since they matched: in the applicants already, not news
  const applied = await prisma.jobApplication.findMany({
    where: { jobId, candidate: { userId: { in: rows.map((r) => r.candidateId) } } },
    select: { candidate: { select: { userId: true } } },
  });
  const appliedIds = new Set(applied.map((a) => a.candidate.userId));
  const fresh = rows.filter((r) => !appliedIds.has(r.candidateId));
  if (!fresh.length) return { sent: 0 };
  if (!(await underStrongCap(employerUserId))) return { sent: 0, held: 'daily_cap' };

  const best = Math.round(Math.max(...fresh.map((r) => (r.matchScore ?? 0) * 100)));
  await notificationService.notifyStrongCandidates(
    employerUserId,
    jobId,
    job.title,
    fresh.length,
    best
  );
  await prisma.jobCandidateMatch.updateMany({
    where: { id: { in: fresh.map((r) => r.id) } },
    data: { employerNotifiedAt: new Date() },
  });
  return { sent: fresh.length };
}

/** Queue a strong applicant's alert (scored after the apply, job.service). */
export async function queueStrongApplicant(applicationId: string): Promise<void> {
  await matchingQueue.add(
    'notify-strong-applicant',
    { applicationId },
    {
      delay: 15_000,
      deduplication: { id: `strong-applicant-${applicationId}` },
      removeOnComplete: true,
      removeOnFail: 100,
    }
  );
}

/**
 * A strong applicant (STRONG_ALERT+) on a job whose plan has instant alerts:
 * told to the company's owner and the job's poster (while they can see
 * applicants) in the app, and by push outside quiet hours. The
 * new-application notice already went; this says which ones fit strongly.
 */
export async function notifyStrongApplicant(
  applicationId: string
): Promise<{ sent: number; held?: string }> {
  const app = await prisma.jobApplication.findUnique({
    where: { id: applicationId },
    select: {
      id: true,
      status: true,
      matchScore: true,
      candidate: { select: { user: { select: { firstName: true, lastName: true } } } },
      job: {
        select: {
          id: true,
          title: true,
          status: true,
          isPremium: true,
          isFeatured: true,
          companyId: true,
          createdById: true,
          company: { select: { userId: true } },
        },
      },
    },
  });
  if (!app || app.status === 'WITHDRAWN' || (app.matchScore ?? 0) < STRONG_ALERT) {
    return { sent: 0 };
  }
  const owner = app.job.company?.userId;
  if (!owner) return { sent: 0 };
  if (!(await employerMay(owner, 'alerts', app.job))) return { sent: 0, held: 'no_plan' };
  const decision = await digestPolicy.canSend(
    owner,
    'candidate_recommendations',
    null,
    new Date(),
    { ignoreBudget: true }
  );
  if (!decision.ok && decision.reason !== 'quiet_hours') return { sent: 0, held: decision.reason };
  if (!(await underStrongCap(owner))) return { sent: 0, held: 'daily_cap' };

  const recipients = new Set<string>([owner]);
  if (app.job.createdById && app.job.createdById !== owner) {
    const { canWorkIn } = await import('../services/employer-context.service');
    if (await canWorkIn(app.job.createdById, app.job.companyId, 'applications.view')) {
      recipients.add(app.job.createdById);
    }
  }
  const name =
    [app.candidate.user?.firstName, app.candidate.user?.lastName].filter(Boolean).join(' ') ||
    'An applicant';
  for (const userId of recipients) {
    await notificationService
      .notifyStrongApplicant(userId, {
        applicationId: app.id,
        jobId: app.job.id,
        jobTitle: app.job.title,
        candidateName: name,
        score: Math.round(app.matchScore ?? 0),
        push: decision.ok,
      })
      .catch((err) =>
        logger.warn('Strong applicant notice failed', {
          applicationId,
          err: err instanceof Error ? err.message : err,
        })
      );
  }
  return { sent: recipients.size };
}

/**
 * A new job's matches were just told to its employer (the match-candidates
 * run): those pairs are settled, so a profile edit doesn't repeat them.
 */
export async function markToldForJob(jobId: string, candidateUserIds: string[]): Promise<void> {
  if (!candidateUserIds.length) return;
  await prisma.jobCandidateMatch.updateMany({
    where: { jobId, candidateId: { in: candidateUserIds }, employerNotifiedAt: null },
    data: { employerNotifiedAt: new Date() },
  });
}
