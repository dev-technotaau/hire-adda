/**
 * Jobs from companies without the Verified badge are checked by staff before
 * they go live (10 Nov 2026).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A company is verified when it has the Verified badge
 * (CompanyProfile.isVerified): an approved GST verification for a registered
 * business, identity verification for an individual or proprietor, or a
 * completed company claim. Its jobs go live as soon as they're posted, and it
 * can schedule them, as before.
 *
 * Without the badge, a job the employer puts live waits for staff instead
 * (status PENDING_REVIEW; each time it is sent is a JobReview row):
 *  - posting a job, publishing a draft, or reopening a closed or expired job
 *    sends it (job.service.ts). Scheduling is refused, because nobody knows
 *    when it will be approved. A scheduled job that comes due after the badge
 *    is gone is sent instead of published (scheduled-publish.worker.ts);
 *  - the employer picks how many days the job stays live (and, optionally,
 *    when applications close) instead of dates: the days count from the
 *    approval, as does the paid period of the job credit that sending it
 *    spent;
 *  - staff approve it: it goes live with everything posting a job live sets
 *    off (alerts, followers, search engines), and the employer is told. Or
 *    they send it back with a reason: it becomes a draft, the employer is
 *    told why, and the credit goes back. The employer can also take it back
 *    while it waits, which works the same;
 *  - the company getting verified puts every job it has waiting live.
 *
 * Staff work the queue from Jobs → Waiting for review (GET
 * /admin/jobs/review-queue), with a sidebar counter (nav-counters
 * `jobsToReview`) and a notification per job (a staff work item).
 */
import { JobReviewDecision, JobStatus, Role } from '@prisma/client';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { publishEvent } from '../kafka/producer';
import { KafkaTopics } from '../kafka/topics';
import { changed, recordSystemChanges } from '../audit/system-changes';
import { JobCloseReason, statusChangePatch } from '../utils/job-publish';
import { consumeResource, returnConsumption } from './entitlement.service';
import { staffGrantPatch, withinPaidPeriod, type JobPlanRules } from './job-credit';
import { canWorkIn, companyAccessWhere } from './employer-context.service';
import { notificationService } from './notification.service';
import { settleWorkItem, workItem } from './staff-work-items';
import { talentMatchingService } from './talent-matching.service';
import { jobOwnBenefitItems } from './benefits-catalog';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The most days anyone may ask a job to stay live (plans usually allow less). */
export const MAX_LIVE_DAYS = 365;

/** Whether a company's jobs go to staff before they go live. */
export function needsReview(company: { isVerified: boolean }): boolean {
  return !company.isVerified;
}

/** The migration that added PENDING_REVIEW (and the JobReview table). */
const REVIEW_MIGRATION = '20261110090000_job_review';
/** How long after it the rule starts: past the canary and a quick rollback. */
const SETTLE_MS = 30 * 60 * 1000;
/** undefined: not read yet; null: the rule is on; a time: on from then */
let reviewLiveAfter: number | null | undefined;

/**
 * Whether jobs may be sent to review yet. CD applies the migration before the
 * new pods roll out, and the old pods keep serving through the canary (and
 * again after a rollback). An old pod that reads a job whose status its
 * Prisma client doesn't know throws, so no job is put in PENDING_REVIEW until
 * 30 minutes after the migration finished: until then, a company that isn't
 * verified posts as before. Once on, it stays on for the process. Where the
 * migration isn't recorded (a database set up some other way) or can't be
 * read, the rule is on.
 */
export async function reviewIsLive(now: number = Date.now()): Promise<boolean> {
  if (reviewLiveAfter === undefined) {
    try {
      const rows = await prisma.$queryRaw<Array<{ finished_at: Date | null }>>`
        SELECT "finished_at" FROM "_prisma_migrations"
        WHERE "migration_name" = ${REVIEW_MIGRATION} AND "rolled_back_at" IS NULL
        ORDER BY "finished_at" DESC NULLS LAST
        LIMIT 1`;
      const finished = rows[0]?.finished_at;
      reviewLiveAfter = finished ? new Date(finished).getTime() + SETTLE_MS : null;
    } catch (err) {
      logger.warn('Job review: migration time not read; the review rule is on', {
        err: err instanceof Error ? err.message : err,
      });
      reviewLiveAfter = null;
    }
  }
  if (reviewLiveAfter !== null && now >= reviewLiveAfter) reviewLiveAfter = null;
  return reviewLiveAfter === null;
}

/**
 * A company that isn't verified, once the rule is on (`reviewIsLive`): its
 * jobs go to staff before they go live, and it can't schedule.
 */
export async function goesToReview(company: { isVerified: boolean }): Promise<boolean> {
  if (!needsReview(company)) return false;
  return reviewIsLive();
}

/** 400: scheduling is for verified companies. */
export function schedulingNeedsVerification(): AppError {
  return new AppError(
    "Scheduling is for verified companies. Your company isn't verified yet, so the job goes to our team first and goes live as soon as it's approved. Verify your company (GST, or identity for an individual or proprietor) to schedule jobs and post them without review.",
    400,
    'SCHEDULING_NEEDS_VERIFICATION'
  );
}

/** Whole days from `from` until `date`, rounded up; null for no date, or an unreadable or past one. */
export function daysUntil(
  date: string | Date | null | undefined,
  from: Date = new Date()
): number | null {
  if (!date) return null;
  const at = new Date(date);
  if (Number.isNaN(at.getTime()) || at <= from) return null;
  return Math.ceil((at.getTime() - from.getTime()) / DAY_MS);
}

/** What a job sent for review asks for: days from its approval. */
export interface ReviewDays {
  /** Days it stays live; null: as long as its paid time allows */
  liveDays: number | null;
  /** Days until applications close; null: when it expires */
  deadlineDays: number | null;
}

/**
 * The days a job sent for review asks for, from the form's day pickers or,
 * from an older form, the dates it sent (counted from now). The live days
 * stay within `maxDays` (what its paid time allows; null: no limit); the
 * application deadline within the live days, where the same number is the
 * same as none (applications close when it expires).
 */
export function reviewDaysFrom(
  input: {
    liveDays?: number | null;
    deadlineDays?: number | null;
    expiresAt?: string | Date | null;
    applicationDeadline?: string | Date | null;
  },
  maxDays: number | null,
  now: Date = new Date()
): ReviewDays {
  const cap = Math.max(1, Math.min(maxDays ?? MAX_LIVE_DAYS, MAX_LIVE_DAYS));
  const live = input.liveDays ?? daysUntil(input.expiresAt, now);
  const liveDays = live == null ? null : Math.max(1, Math.min(Math.floor(live), cap));
  const deadlineCap = liveDays ?? cap;
  const deadline = input.deadlineDays ?? daysUntil(input.applicationDeadline, now);
  const deadlineDays =
    deadline == null ? null : Math.max(1, Math.min(Math.floor(deadline), deadlineCap));
  return {
    liveDays,
    deadlineDays: deadlineDays != null && deadlineDays >= deadlineCap ? null : deadlineDays,
  };
}

/**
 * When a job approved at `at` is paid for, until when it stays live, and when
 * its applications close:
 * - a credit spent on sending it pays from the approval, for the days the
 *   plan gave when it was sent;
 * - otherwise its own paid period goes on if it is still running; if it ran
 *   out while the job waited (or never was), the approval grants one, as
 *   staff putting a job live always do (job-credit.ts);
 * - it stays live the days asked for, within the paid period; with none
 *   asked, to the end of the paid period;
 * - applications close the days asked for after the approval, or when it
 *   expires; a deadline it already had stays if it still falls in between.
 */
export function liveTimesAt(
  review: {
    liveDays: number | null;
    deadlineDays: number | null;
    creditLedgerId: string | null;
    paidDays: number | null;
  },
  job: {
    jobCreditAt: Date | null;
    paidUntil: Date | null;
    expiresAt: Date | null;
    applicationDeadline: Date | null;
  },
  at: Date
): {
  jobCreditAt: Date | null;
  paidUntil: Date | null;
  expiresAt: Date | null;
  applicationDeadline: Date | null;
} {
  const plus = (days: number) => new Date(at.getTime() + days * DAY_MS);
  const wanted = review.liveDays != null ? plus(review.liveDays) : null;

  let jobCreditAt = job.jobCreditAt;
  let paidUntil = job.paidUntil;
  if (review.creditLedgerId) {
    jobCreditAt = at;
    paidUntil = review.paidDays != null ? plus(review.paidDays) : null;
  } else if (!withinPaidPeriod(job, at)) {
    const grant = staffGrantPatch(job, wanted, at);
    if (grant.jobCreditAt) jobCreditAt = grant.jobCreditAt;
    if (grant.paidUntil !== undefined) paidUntil = grant.paidUntil;
  }

  const expiresAt = wanted
    ? paidUntil && wanted > paidUntil
      ? paidUntil
      : wanted
    : (paidUntil ?? (job.expiresAt && job.expiresAt > at ? job.expiresAt : null));

  let applicationDeadline: Date | null = null;
  if (review.deadlineDays != null) {
    const deadline = plus(review.deadlineDays);
    applicationDeadline = expiresAt && deadline > expiresAt ? expiresAt : deadline;
  } else if (
    job.applicationDeadline &&
    job.applicationDeadline > at &&
    (!expiresAt || job.applicationDeadline <= expiresAt)
  ) {
    applicationDeadline = job.applicationDeadline;
  }
  return { jobCreditAt, paidUntil, expiresAt, applicationDeadline };
}

// ── The job credit ───────────────────────────────────────────────────────

const NO_CREDIT =
  'Sending this job to our team uses 1 job credit, and none are left on your plan. Buy a job plan to continue.';

/**
 * Spend the job credit that sending a job for review takes. Its CONSUME row's
 * id comes back, to give the credit back if the job isn't approved (null: it
 * couldn't be found). 402 JOB_CREDIT_REQUIRED without a job plan or a credit.
 */
export async function spendReviewCredit(
  userId: string,
  rules: Pick<JobPlanRules, 'canPost'>,
  job: { id: string; title: string }
): Promise<string | null> {
  if (!rules.canPost) throw new AppError(NO_CREDIT, 402, 'JOB_CREDIT_REQUIRED');
  try {
    await consumeResource({
      userId,
      unit: 'JOB_POST',
      amount: 1,
      refType: 'JOB_POST',
      refId: job.id,
      notes: `Job sent for review: ${job.title}`,
    });
  } catch (err) {
    if ((err as { statusCode?: number }).statusCode === 402) {
      throw new AppError(NO_CREDIT, 402, 'JOB_CREDIT_REQUIRED');
    }
    throw err;
  }
  const row = await prisma.resourceLedger.findFirst({
    where: { refType: 'JOB_POST', refId: job.id, reason: 'CONSUME' },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  return row?.id ?? null;
}

/** Give back the credit a review's sending spent (once); whether it went back. */
async function giveCreditBack(
  review: { id: string; creditLedgerId: string | null },
  jobTitle: string,
  why: string
): Promise<boolean> {
  if (!review.creditLedgerId) return false;
  try {
    return await returnConsumption({
      consumeLedgerId: review.creditLedgerId,
      refType: 'JOB_REVIEW',
      refId: review.id,
      notes: `Job ${why}: ${jobTitle}`,
    });
  } catch (err) {
    logger.error('Job review: the job credit was not given back', {
      reviewId: review.id,
      err: err instanceof Error ? err.message : err,
    });
    return false;
  }
}

// ── Who hears about it ───────────────────────────────────────────────────

/**
 * The company's owner, and the team member who posted it while they can work
 * in the company and see its jobs (a seat the plan no longer covers, or a
 * suspended one, isn't told).
 */
export async function employerRecipients(job: {
  companyId: string;
  createdById: string | null;
  company: { userId: string | null };
}): Promise<string[]> {
  const out = new Set<string>();
  if (job.company.userId) out.add(job.company.userId);
  if (
    job.createdById &&
    !out.has(job.createdById) &&
    (await canWorkIn(job.createdById, job.companyId, 'jobs.view'))
  ) {
    out.add(job.createdById);
  }
  return [...out];
}

/** Staff who decide job reviews: super-admins and admins who may approve jobs. */
async function jobReviewers(): Promise<Array<{ id: string; role: Role }>> {
  const staff = await prisma.user.findMany({
    where: { role: { in: [Role.ADMIN, Role.SUPER_ADMIN] }, isActive: true, isSuspended: false },
    select: { id: true, role: true },
  });
  const { permissionService } = await import('./permission.service');
  const out: Array<{ id: string; role: Role }> = [];
  for (const person of staff) {
    const allowed = await permissionService
      .can(person.id, person.role, 'jobs.moderation.approve')
      .catch(() => false);
    if (allowed) out.push(person);
  }
  return out;
}

/** The staff queue page, for this reviewer's dashboard. */
const queueLink = (role: Role) =>
  `${role === Role.SUPER_ADMIN ? '/super-admin/jobs' : '/admin/jobs'}?tab=review`;

/** A job came in for review: staff are told (a work item), and so is the employer. */
async function announceSent(
  reviewId: string,
  job: {
    id: string;
    title: string;
    companyId: string;
    createdById: string | null;
    company: { userId: string | null; companyName: string };
  },
  opts: { scheduled?: boolean; resent?: boolean } = {}
): Promise<void> {
  try {
    const reviewers = await jobReviewers();
    const what = opts.scheduled
      ? 'scheduled job came due'
      : opts.resent
        ? 'job was sent again'
        : 'job was posted';
    for (const reviewer of reviewers) {
      await notificationService
        .send({
          userId: reviewer.id,
          title: 'Job waiting for review',
          message: `${job.company.companyName}'s ${what}: "${job.title}". The company isn't verified, so it goes live once someone approves it.`,
          category: 'admin',
          link: queueLink(reviewer.role),
          metadata: { jobId: job.id, ...workItem('job-review', reviewId) },
          channels: ['in_app', 'fcm', 'web_push'],
        })
        .catch(() => {});
    }
  } catch (err) {
    logger.warn('Job review: staff not told about a job waiting for review', {
      jobId: job.id,
      err: err instanceof Error ? err.message : err,
    });
  }
  for (const userId of await employerRecipients(job).catch(() => [])) {
    notificationService
      .notifyJobSentForReview(userId, job.title, job.id, { scheduled: opts.scheduled })
      .catch(() => {});
  }
}

/**
 * What a job going live after review sets off, as posting one live does
 * (job.service `_persistNewJob`): candidate matching, followers, search
 * engines, the job.posted event and Cloud Talent. Search and the cached pages
 * follow the database by themselves.
 */
function announceLive(job: {
  id: string;
  slug: string | null;
  companyId: string;
  title: string;
  description: string;
  location: string;
  publicSearchable: boolean;
  skillsRequired: string[];
  salaryMin: Prisma.Decimal | null;
  salaryMax: Prisma.Decimal | null;
  industry: string | null;
  type: string;
  workMode: string | null;
  experienceLevel: string | null;
  currency: string;
  company: { companyName: string };
}): void {
  import('../jobs/matching.queue')
    .then(({ matchingQueue }) => matchingQueue.add('match-candidates', { jobId: job.id }))
    .catch((err: unknown) => logger.error('Failed to enqueue matching for a reviewed job', err));
  if (job.publicSearchable) {
    import('../jobs/follower-notify.queue')
      .then(({ enqueueFollowerNotify }) =>
        enqueueFollowerNotify({ companyId: job.companyId, jobId: job.id })
      )
      .catch(() => {});
    import('./indexnow.service')
      .then(({ notifyJobChanged }) => notifyJobChanged(job.slug))
      .catch(() => {});
  }
  publishEvent(KafkaTopics.JOB_POSTED, job.id, {
    jobId: job.id,
    companyId: job.companyId,
    title: job.title,
    skills: job.skillsRequired ?? [],
    salary_min: job.salaryMin ? Number(job.salaryMin) : null,
    salary_max: job.salaryMax ? Number(job.salaryMax) : null,
    industry: job.industry ?? null,
    location: job.location ?? null,
    reviewed: true,
  }).catch(() => {});
  talentMatchingService
    .syncJobToTalent({
      id: job.id,
      title: job.title,
      description: job.description,
      location: job.location,
      company: { id: job.companyId, companyName: job.company.companyName },
      skills: job.skillsRequired ?? [],
      jobType: job.type,
      workMode: job.workMode,
      experienceLevel: job.experienceLevel,
      industry: job.industry,
      salaryMin: job.salaryMin ? Number(job.salaryMin) : null,
      salaryMax: job.salaryMax ? Number(job.salaryMax) : null,
      currency: job.currency,
    })
    .catch(() => {});
}

// ── Sending a job for review ─────────────────────────────────────────────

/**
 * Open a review for a job that has just moved to PENDING_REVIEW, in the same
 * transaction. A review still open from before (there shouldn't be one) is
 * closed as withdrawn, so a job has one open review at most.
 */
export async function openReview(
  db: Prisma.TransactionClient,
  args: {
    jobId: string;
    submittedById: string | null;
    days: ReviewDays;
    creditLedgerId: string | null;
    paidDays: number | null;
  }
) {
  await db.jobReview.updateMany({
    where: { jobId: args.jobId, decision: null },
    data: { decision: JobReviewDecision.WITHDRAWN, decidedAt: new Date() },
  });
  return db.jobReview.create({
    data: {
      jobId: args.jobId,
      submittedById: args.submittedById,
      liveDays: args.days.liveDays,
      deadlineDays: args.days.deadlineDays,
      creditLedgerId: args.creditLedgerId,
      paidDays: args.creditLedgerId ? args.paidDays : null,
    },
  });
}

/**
 * After a job was sent (posted, published or reopened by an employer whose
 * company isn't verified): staff and the employer are told. The job row and
 * its review are written by the caller (job.service).
 */
export async function afterSentForReview(
  reviewId: string,
  jobId: string,
  opts: { resent?: boolean } = {}
): Promise<void> {
  const job = await prisma.jobPost.findUnique({
    where: { id: jobId },
    select: {
      id: true,
      title: true,
      companyId: true,
      createdById: true,
      company: { select: { userId: true, companyName: true } },
    },
  });
  if (job) await announceSent(reviewId, job, opts);
}

/**
 * The days a job's open review asks for, changed by the employer while it
 * waits: within what its credit pays for (or its own paid time).
 */
export async function updateOpenReviewDays(
  jobId: string,
  input: {
    liveDays?: number | null;
    deadlineDays?: number | null;
    expiresAt?: string | Date | null;
    applicationDeadline?: string | Date | null;
  },
  job: { paidUntil: Date | null },
  planValidityDays: number | null
): Promise<void> {
  const review = await prisma.jobReview.findFirst({
    where: { jobId, decision: null },
    orderBy: { submittedAt: 'desc' },
    select: { id: true, liveDays: true, deadlineDays: true, creditLedgerId: true, paidDays: true },
  });
  if (!review) return;
  const asked =
    input.liveDays !== undefined ||
    input.deadlineDays !== undefined ||
    input.expiresAt !== undefined ||
    input.applicationDeadline !== undefined;
  if (!asked) return;
  const maxDays = review.creditLedgerId
    ? review.paidDays
    : (daysUntil(job.paidUntil) ?? planValidityDays);
  // The days picked; else the date sent (from now); else what it asked before
  const pick = (
    days: number | null | undefined,
    date: string | Date | null | undefined,
    kept: number | null
  ) => (days !== undefined ? days : date !== undefined ? daysUntil(date) : kept);
  const days = reviewDaysFrom(
    {
      liveDays: pick(input.liveDays, input.expiresAt, review.liveDays),
      deadlineDays: pick(input.deadlineDays, input.applicationDeadline, review.deadlineDays),
    },
    maxDays
  );
  await prisma.jobReview.update({ where: { id: review.id }, data: days });
}

/**
 * A scheduled job came due after its company lost the Verified badge (or
 * before this rule, never had it): it goes to staff instead of going live.
 * Its credit was spent when it was scheduled, so its own paid period stands;
 * the expiry it was given becomes the days it asks for. Returns whether it
 * was sent (false: someone else moved it first).
 */
export async function sendDueScheduledJobToReview(jobId: string): Promise<boolean> {
  const job = await prisma.jobPost.findUnique({
    where: { id: jobId },
    select: {
      id: true,
      status: true,
      expiresAt: true,
      applicationDeadline: true,
      paidUntil: true,
      company: { select: { userId: true } },
    },
  });
  if (!job || job.status !== JobStatus.DRAFT) return false;
  const now = new Date();
  const days = reviewDaysFrom(
    { expiresAt: job.expiresAt, applicationDeadline: job.applicationDeadline },
    daysUntil(job.paidUntil, now),
    now
  );
  const review = await prisma.$transaction(async (tx) => {
    const moved = await tx.jobPost.updateMany({
      where: { id: jobId, status: JobStatus.DRAFT },
      data: { status: JobStatus.PENDING_REVIEW, scheduledPublishAt: null },
    });
    if (moved.count === 0) return null;
    return openReview(tx, {
      jobId,
      submittedById: null,
      days,
      creditLedgerId: null,
      paidDays: null,
    });
  });
  if (!review) return false;
  await recordSystemChanges('JOB_SENT_TO_REVIEW', 'JobPost', [
    {
      entityId: jobId,
      subjectId: job.company?.userId ?? null,
      changes: changed('status', JobStatus.DRAFT, JobStatus.PENDING_REVIEW),
    },
  ]);
  const full = await prisma.jobPost.findUnique({
    where: { id: jobId },
    select: {
      id: true,
      title: true,
      companyId: true,
      createdById: true,
      company: { select: { userId: true, companyName: true } },
    },
  });
  if (full) await announceSent(review.id, full, { scheduled: true });
  return true;
}

// ── Deciding ─────────────────────────────────────────────────────────────

const NOT_IN_REVIEW = () =>
  new AppError(
    "This job isn't waiting for review any more: someone may have just decided it, or the employer took it back.",
    409,
    'JOB_NOT_IN_REVIEW'
  );

/** The job's open review (the newest without a decision), or null. */
function openReviewOf(jobId: string) {
  return prisma.jobReview.findFirst({
    where: { jobId, decision: null },
    orderBy: { submittedAt: 'desc' },
  });
}

const DECIDE_SELECT = {
  id: true,
  title: true,
  slug: true,
  status: true,
  origin: true,
  companyId: true,
  createdById: true,
  publicSearchable: true,
  jobCreditAt: true,
  paidUntil: true,
  expiresAt: true,
  applicationDeadline: true,
  description: true,
  location: true,
  skillsRequired: true,
  salaryMin: true,
  salaryMax: true,
  industry: true,
  type: true,
  workMode: true,
  experienceLevel: true,
  currency: true,
  company: {
    select: { id: true, companyName: true, integrityStatus: true, userId: true, isVerified: true },
  },
} satisfies Prisma.JobPostSelect;

/**
 * Approve a job waiting for review: it goes live now, for the days asked
 * (job credit and paid period as `liveTimesAt` says), with everything posting
 * a job live sets off, and the employer is told. `actorId` null: the system
 * (the company got verified). 409 when it isn't waiting any more, or when its
 * company is held or restricted (Company Integrity decides those).
 */
export async function approveJobReview(
  jobId: string,
  actor: { userId: string | null; note?: string | null; auto?: boolean }
) {
  const job = await prisma.jobPost.findUnique({ where: { id: jobId }, select: DECIDE_SELECT });
  if (!job) throw new AppError('Job not found', 404, 'JOB_NOT_FOUND');
  if (job.status !== JobStatus.PENDING_REVIEW) throw NOT_IN_REVIEW();
  const { assertAdminCanPublish } = await import('./company-integrity.service');
  assertAdminCanPublish(job.company);

  const review = await openReviewOf(jobId);
  const now = new Date();
  const times = liveTimesAt(
    review ?? { liveDays: null, deadlineDays: null, creditLedgerId: null, paidDays: null },
    job,
    now
  );
  // Live now: its first time stamps publishedAt; a closed job's closure clears
  const statusPatch = await statusChangePatch(jobId, JobStatus.OPEN, JobCloseReason.BY_ADMIN);

  const updated = await prisma.$transaction(async (tx) => {
    const moved = await tx.jobPost.updateMany({
      where: { id: jobId, status: JobStatus.PENDING_REVIEW },
      data: { status: JobStatus.OPEN, ...statusPatch, ...times },
    });
    if (moved.count === 0) throw NOT_IN_REVIEW();
    if (review) {
      await tx.jobReview.update({
        where: { id: review.id },
        data: {
          decision: JobReviewDecision.APPROVED,
          decidedAt: now,
          decidedById: actor.userId,
          note: actor.note?.trim() || null,
          autoApproved: Boolean(actor.auto),
        },
      });
    }
    return tx.jobPost.findUniqueOrThrow({ where: { id: jobId } });
  });

  announceLive(job);
  for (const userId of await employerRecipients(job).catch(() => [])) {
    notificationService.notifyJobPosted(userId, job.title, job.id).catch(() => {});
  }
  if (review) settleWorkItem('job-review', review.id);
  // The company's webhooks (job.posted goes with announceLive)
  void import('./webhooks/emit')
    .then(({ emitJobEvent }) =>
      emitJobEvent('job.review_approved', jobId, {
        review: {
          decision: 'APPROVED',
          note: actor.note?.trim() || null,
          auto: Boolean(actor.auto),
        },
      })
    )
    .catch(() => {});
  return updated;
}

/**
 * Don't approve a job waiting for review: it goes back to the employer as a
 * draft with the reason, and the credit sending it spent goes back. 409 when
 * it isn't waiting any more.
 */
export async function rejectJobReview(jobId: string, actorId: string, reason: string) {
  const note = reason.trim();
  const job = await prisma.jobPost.findUnique({ where: { id: jobId }, select: DECIDE_SELECT });
  if (!job) throw new AppError('Job not found', 404, 'JOB_NOT_FOUND');
  if (job.status !== JobStatus.PENDING_REVIEW) throw NOT_IN_REVIEW();
  const review = await openReviewOf(jobId);
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const moved = await tx.jobPost.updateMany({
      where: { id: jobId, status: JobStatus.PENDING_REVIEW },
      data: { status: JobStatus.DRAFT },
    });
    if (moved.count === 0) throw NOT_IN_REVIEW();
    if (review) {
      await tx.jobReview.update({
        where: { id: review.id },
        data: {
          decision: JobReviewDecision.REJECTED,
          decidedAt: now,
          decidedById: actorId,
          note,
        },
      });
    }
    return tx.jobPost.findUniqueOrThrow({ where: { id: jobId } });
  });

  const creditReturned = review ? await giveCreditBack(review, job.title, 'not approved') : false;
  publishEvent(KafkaTopics.ADMIN_JOB_REJECTED, jobId, {
    jobId,
    status: JobStatus.DRAFT,
    review: true,
  }).catch(() => {});
  for (const userId of await employerRecipients(job).catch(() => [])) {
    notificationService
      .notifyJobNotApproved(userId, job.title, job.id, note, { creditReturned })
      .catch(() => {});
  }
  if (review) settleWorkItem('job-review', review.id);
  void import('./webhooks/emit')
    .then(({ emitJobEvent }) =>
      emitJobEvent('job.review_rejected', jobId, {
        review: { decision: 'REJECTED', reason: note, creditReturned },
      })
    )
    .catch(() => {});
  return updated;
}

/**
 * The employer takes a job back while it waits: a draft again, and the credit
 * sending it spent goes back. 404 outside their company; 409 when it isn't
 * waiting any more.
 */
export async function withdrawJobReview(userId: string, jobId: string) {
  const job = await prisma.jobPost.findFirst({
    where: { id: jobId, company: companyAccessWhere(userId) },
    select: { id: true, title: true, status: true },
  });
  if (!job) throw new AppError('Job not found or access denied', 404);
  if (job.status !== JobStatus.PENDING_REVIEW) throw NOT_IN_REVIEW();
  const review = await openReviewOf(jobId);

  const updated = await prisma.$transaction(async (tx) => {
    const moved = await tx.jobPost.updateMany({
      where: { id: jobId, status: JobStatus.PENDING_REVIEW },
      data: { status: JobStatus.DRAFT },
    });
    if (moved.count === 0) throw NOT_IN_REVIEW();
    if (review) {
      await tx.jobReview.update({
        where: { id: review.id },
        data: { decision: JobReviewDecision.WITHDRAWN, decidedAt: new Date() },
      });
    }
    return tx.jobPost.findUniqueOrThrow({ where: { id: jobId } });
  });
  const creditReturned = review ? await giveCreditBack(review, job.title, 'taken back') : false;
  if (review) settleWorkItem('job-review', review.id);
  return { job: updated, creditReturned };
}

/**
 * The company just got verified (a verification approved, or a company claim
 * completed): every job it has waiting goes live, as a verified company's
 * would have. Never throws; returns how many went live.
 */
export async function releaseJobsAwaitingReview(companyId: string): Promise<number> {
  let released = 0;
  try {
    const waiting = await prisma.jobPost.findMany({
      where: { companyId, status: JobStatus.PENDING_REVIEW },
      select: { id: true, company: { select: { userId: true } } },
    });
    for (const job of waiting) {
      try {
        await approveJobReview(job.id, {
          userId: null,
          auto: true,
          note: 'The company was verified, so the job went live without review.',
        });
        released++;
        await recordSystemChanges('JOB_REVIEW_AUTO_APPROVED', 'JobPost', [
          {
            entityId: job.id,
            subjectId: job.company?.userId ?? null,
            changes: changed('status', JobStatus.PENDING_REVIEW, JobStatus.OPEN),
          },
        ]);
      } catch (err) {
        logger.warn('Job review: a waiting job did not go live after verification', {
          jobId: job.id,
          err: err instanceof Error ? err.message : err,
        });
      }
    }
  } catch (err) {
    logger.warn('Job review: waiting jobs not released after verification', {
      companyId,
      err: err instanceof Error ? err.message : err,
    });
  }
  return released;
}

// ── Reading ──────────────────────────────────────────────────────────────

/** A review as the employer's and staff's job pages show it. */
export const REVIEW_SUMMARY_SELECT = {
  id: true,
  submittedAt: true,
  liveDays: true,
  deadlineDays: true,
  paidDays: true,
  creditLedgerId: true,
  decision: true,
  decidedAt: true,
  note: true,
  autoApproved: true,
} satisfies Prisma.JobReviewSelect;

type ReviewRow = Prisma.JobReviewGetPayload<{ select: typeof REVIEW_SUMMARY_SELECT }>;

/** The summary sent to clients: whether a credit was spent, not the ledger row. */
export function reviewSummary(row: ReviewRow | null | undefined) {
  if (!row) return null;
  const { creditLedgerId, ...rest } = row;
  return { ...rest, creditSpent: Boolean(creditLedgerId) };
}

/** The job's latest review (open or decided), summarised; null when it never had one. */
export async function latestReviewOf(jobId: string) {
  const row = await prisma.jobReview.findFirst({
    where: { jobId },
    orderBy: { submittedAt: 'desc' },
    select: REVIEW_SUMMARY_SELECT,
  });
  return reviewSummary(row);
}

/** Text without tags, cut to `max` characters (the queue's description preview). */
function plainPreview(html: string | null, max: number): string {
  const text = (html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

const personName = (p: { firstName: string | null; lastName: string | null; email: string }) =>
  [p.firstName, p.lastName].filter(Boolean).join(' ') || p.email;

/**
 * The staff queue: jobs waiting for review, longest-waiting first, with what
 * a reviewer needs on one card (the company and whether it is verified, its
 * account and hiring type, who sent it, the days asked for, earlier
 * decisions, and the job's main facts).
 */
export async function jobReviewQueue(params: { page?: number; limit?: number; q?: string }) {
  const page = Math.max(1, params.page ?? 1);
  const limit = Math.min(50, Math.max(1, params.limit ?? 20));
  const q = params.q?.trim();
  const where: Prisma.JobReviewWhereInput = {
    decision: null,
    job: {
      status: JobStatus.PENDING_REVIEW,
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: 'insensitive' } },
              { company: { companyName: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    },
  };
  const person = { select: { id: true, firstName: true, lastName: true, email: true } } as const;
  const [rows, total] = await prisma.$transaction([
    prisma.jobReview.findMany({
      where,
      orderBy: { submittedAt: 'asc' },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        submittedAt: true,
        liveDays: true,
        deadlineDays: true,
        paidDays: true,
        creditLedgerId: true,
        submittedBy: person,
        job: {
          select: {
            id: true,
            title: true,
            slug: true,
            createdAt: true,
            location: true,
            additionalLocations: true,
            type: true,
            workMode: true,
            department: true,
            industry: true,
            experienceMin: true,
            experienceMax: true,
            salaryMin: true,
            salaryMax: true,
            currency: true,
            salaryType: true,
            salaryDisclosed: true,
            numberOfOpenings: true,
            skillsRequired: true,
            description: true,
            applyMethod: true,
            externalApplyUrl: true,
            isConfidential: true,
            clientCompanyName: true,
            publishedAt: true,
            // The job fields and offer of 28 Nov 2026 (docs/benefits-and-job-fields)
            role: true,
            summary: true,
            benefitItems: true,
            jobPerks: true,
            accommodationProvided: true,
            relocationAssistance: true,
            company: {
              select: {
                id: true,
                companyName: true,
                slug: true,
                logo: true,
                isVerified: true,
                accountType: true,
                hiringType: true,
                integrityStatus: true,
                website: true,
                userId: true,
                user: { select: { email: true } },
              },
            },
            reviews: {
              where: { decision: { not: null } },
              orderBy: { submittedAt: 'desc' },
              take: 5,
              select: {
                id: true,
                decision: true,
                decidedAt: true,
                note: true,
                autoApproved: true,
                decidedBy: person,
              },
            },
          },
        },
      },
    }),
    prisma.jobReview.count({ where }),
  ]);

  return {
    items: rows.map((r) => {
      const {
        description,
        company,
        reviews,
        salaryMin,
        salaryMax,
        benefitItems,
        jobPerks,
        accommodationProvided,
        relocationAssistance,
        ...job
      } = r.job;
      const { user: owner, ...companyRest } = company;
      return {
        reviewId: r.id,
        submittedAt: r.submittedAt,
        liveDays: r.liveDays,
        deadlineDays: r.deadlineDays,
        paidDays: r.paidDays,
        creditSpent: Boolean(r.creditLedgerId),
        submittedBy: r.submittedBy
          ? { id: r.submittedBy.id, name: personName(r.submittedBy), email: r.submittedBy.email }
          : null,
        job: {
          ...job,
          salaryMin: salaryMin ? Number(salaryMin) : null,
          salaryMax: salaryMax ? Number(salaryMax) : null,
          descriptionPreview: plainPreview(description, 400),
          /** What it offers (its own list; benefits-catalog.ts), for the reviewer */
          benefitItems: jobOwnBenefitItems({
            benefitItems,
            jobPerks,
            accommodationProvided,
            relocationAssistance,
          }),
          /** It was live before (a closed or expired job reopened) */
          wasLive: Boolean(job.publishedAt),
        },
        company: { ...companyRest, ownerEmail: owner?.email ?? null },
        earlier: reviews.map((e) => ({
          id: e.id,
          decision: e.decision,
          decidedAt: e.decidedAt,
          note: e.note,
          autoApproved: e.autoApproved,
          decidedBy: e.decidedBy ? personName(e.decidedBy) : null,
        })),
      };
    }),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
    hasMore: page * limit < total,
  };
}
