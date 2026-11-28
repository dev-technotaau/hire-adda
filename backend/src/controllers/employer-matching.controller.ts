/**
 * The employer job plans' matching (20 Nov 2026; matching/employer-coach.ts,
 * hiring-priorities.ts, benchmark.ts): the job coach on a job and while
 * writing one, close fits, a job's hiring priorities, how it compares, and
 * the breakdown of an applicant or a candidate against a job.
 *
 * Each answer says itself what the plan gets (engine.ts employerMay: the
 * job was posted on a plan with it, or the account holds it now), so none is
 * a plan gate: a free plan gets a preview where there is one (the coach's
 * headline, an applicant's top reasons) and `locked` otherwise.
 */
import type { Request, Response, NextFunction } from 'express';
import prisma from '../config/prisma';
import { AppError } from '../middleware/error';
import { companyAccessWhere, findAccessibleCompany } from '../services/employer-context.service';
import { getContactVisibilitySet } from '../services/cv-unlock.service';
import { DISCOVERABLE_CANDIDATE } from '../services/candidate-visibility';
import { blocksCompany } from '../utils/blocked-companies';
import {
  activeHiringPriorities,
  breakdownFor,
  employerMay,
  jobCoachFor,
  jobTier,
  leanCloseFits,
} from '../matching/engine';
import {
  JOB_MATCH_SELECT,
  jobFeaturesFromDraft,
  jobFeaturesFromRow,
  type JobDraftFields,
} from '../matching/features';
import { breakdownPreview, jobCoachPreview } from '../matching/employer-coach';
import {
  HIRING_PRIORITY_OPTIONS,
  MAX_HIRING_PRIORITIES,
  cleanHiringPriorities,
} from '../matching/hiring-priorities';
import { jobBenchmark } from '../matching/benchmark';

/** One of the company's jobs, with what matching reads and its plan. */
async function ownJob(userId: string, jobId: string) {
  const job = await prisma.jobPost.findFirst({
    where: { id: jobId, company: companyAccessWhere(userId) },
    select: { ...JOB_MATCH_SELECT, status: true, matchPriorities: true },
  });
  if (!job) throw new AppError('Job not found', 404, 'JOB_NOT_FOUND');
  return job;
}

/**
 * GET /api/v1/recommendations/employer/jobs/:jobId/coach
 * The job coach: how many people employers may find fit the job, what rules
 * out most of those who fit on role and skills, the changes that would reach
 * more of them, what people in the role have and ask. A plan without it
 * gets the headline (what limits the job most) and how many changes help.
 */
export const getJobCoach = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const job = await ownJob(req.user.id, req.params.jobId as string);
    const [full, { report }] = await Promise.all([
      employerMay(req.user.id, 'coach', job),
      jobCoachFor(jobFeaturesFromRow(job), {
        companyName: job.company?.companyName ?? null,
        companyId: job.companyId,
      }),
    ]);
    res.status(200).json({
      status: 'success',
      data: full ? { coach: report } : { preview: jobCoachPreview(report) },
      meta: { full, tier: jobTier(job) },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/recommendations/employer/job-coach  { …the form's fields, jobId? }
 * The job coach for a job being written (the post and edit forms): the same
 * read over its fields as they stand. With `jobId` (an edit), that job's plan
 * counts too.
 */
export const draftJobCoach = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { jobId, ...draft } = req.body as JobDraftFields & { jobId?: string };
    const [company, job] = await Promise.all([
      findAccessibleCompany(req.user.id, { id: true, companyName: true }),
      jobId
        ? prisma.jobPost.findFirst({
            where: { id: jobId, company: companyAccessWhere(req.user.id) },
            select: { isPremium: true, isFeatured: true },
          })
        : Promise.resolve(null),
    ]);
    if (!company) throw new AppError('Company profile not found', 404);
    if (!draft.title || draft.title.trim().length < 2) {
      res.status(200).json({ status: 'success', data: null, meta: { full: false } });
      return;
    }
    const [full, { report }] = await Promise.all([
      employerMay(req.user.id, 'coach', job),
      jobCoachFor(jobFeaturesFromDraft(draft, jobId ?? 'draft'), {
        companyName: company.companyName,
        companyId: company.id,
        draft: true,
      }),
    ]);
    res.status(200).json({
      status: 'success',
      data: full ? { coach: report } : { preview: jobCoachPreview(report) },
      meta: { full, tier: jobTier(job) },
    });
  } catch (error) {
    next(error);
  }
};

/** Card fields close fits show (as the job page's matched candidates). */
const CLOSE_FIT_CARD_SELECT = {
  id: true,
  userId: true,
  headline: true,
  currentRole: true,
  currentCompany: true,
  experienceYears: true,
  skills: true,
  currentLocation: true,
  user: { select: { firstName: true, lastName: true } },
} as const;

/**
 * GET /api/v1/recommendations/employer/jobs/:jobId/close-fits
 * Close fits for a live job: people it fits a little (35–54%) whom one
 * change to the job would make a good match (60%+), each with that change
 * and the score they'd reach; never its applicants, anyone who keeps the
 * company away or who employers may not find. A plan without them gets
 * how many there are, `locked`.
 */
export const getCloseFits = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const job = await ownJob(req.user.id, req.params.jobId as string);
    // People to contact: a live job's (its plan's CV unlocks are spent on those)
    if (job.status !== 'OPEN') {
      res.status(200).json({ status: 'success', data: { items: [], total: 0 } });
      return;
    }
    const [full, { closeFits }, applied] = await Promise.all([
      employerMay(req.user.id, 'closeFits', job),
      jobCoachFor(jobFeaturesFromRow(job), {
        companyName: job.company?.companyName ?? null,
        companyId: job.companyId,
      }),
      prisma.jobApplication.findMany({ where: { jobId: job.id }, select: { candidateId: true } }),
    ]);
    const appliedIds = new Set(applied.map((a) => a.candidateId));
    const fits = closeFits.filter((f) => !appliedIds.has(f.profileId));
    if (!full) {
      res.status(200).json({
        status: 'success',
        data: { items: [], total: fits.length, locked: true },
      });
      return;
    }
    // In the order the job's hiring priorities lean, when its plan has them
    const priorities = await activeHiringPriorities(req.user.id, job).catch(() => []);
    const ordered = await leanCloseFits(job, fits, priorities).catch(() => fits);
    const shown = ordered.slice(0, 30);
    const cards = shown.length
      ? await prisma.candidateProfile.findMany({
          where: { id: { in: shown.map((f) => f.profileId) }, ...DISCOVERABLE_CANDIDATE },
          select: CLOSE_FIT_CARD_SELECT,
        })
      : [];
    const cardById = new Map(cards.map((c) => [c.id, c]));
    const { all, visible } = await getContactVisibilitySet(
      req.user.id,
      shown.map((f) => f.userId)
    );
    const items = shown
      .map((fit) => {
        const card = cardById.get(fit.profileId);
        if (!card) return null;
        return {
          id: card.id,
          userId: card.userId,
          headline: card.headline,
          currentRole: card.currentRole,
          currentCompany: card.currentCompany,
          experienceYears: card.experienceYears,
          skills: card.skills,
          currentLocation: card.currentLocation,
          matchScore: fit.score,
          projected: fit.projected,
          change: fit.change,
          contactUnlocked: all || visible.has(card.userId),
          user: card.user
            ? { firstName: card.user.firstName, lastName: card.user.lastName }
            : undefined,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
    // Anonymous candidates the employer may not see: the stand-in (anonymous-profile.service.ts)
    const { withIdentityMask } = await import('../services/anonymous-profile.service');
    res.status(200).json({
      status: 'success',
      data: { items: await withIdentityMask(req.user.id, items), total: fits.length },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/recommendations/employer/jobs/:jobId/priorities
 * A job's hiring priorities, the choices, and whether they're in use (the
 * job's plan, or the account's, has hiring priorities).
 */
export const getHiringPriorities = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const job = await ownJob(req.user.id, req.params.jobId as string);
    res.status(200).json({
      status: 'success',
      data: {
        priorities: cleanHiringPriorities(job.matchPriorities),
        options: HIRING_PRIORITY_OPTIONS,
        max: MAX_HIRING_PRIORITIES,
        active: await employerMay(req.user.id, 'priorities', job),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/recommendations/employer/jobs/:jobId/priorities  { priorities: [...] }
 * Save a job's hiring priorities, in order (at most three). Its applicants
 * by best match, matched candidates and the CV search ranked for it lean on
 * them; the match scores stay the same.
 * Audited as JOB_UPDATE on the job (recommendation.routes.ts).
 */
export const setHiringPriorities = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const job = await ownJob(req.user.id, req.params.jobId as string);
    if (!(await employerMay(req.user.id, 'priorities', job))) {
      throw new AppError(
        'Hiring priorities come with the Standard and Premium job plans',
        403,
        'PLAN_REQUIRED'
      );
    }
    const priorities = cleanHiringPriorities((req.body as { priorities?: unknown }).priorities);
    await prisma.jobPost.update({ where: { id: job.id }, data: { matchPriorities: priorities } });
    res.status(200).json({ status: 'success', data: { priorities } });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/recommendations/employer/jobs/:jobId/benchmark
 * How the job compares with similar live jobs at other companies (pay,
 * experience and skills asked, applicant quality, interest), as bands, never
 * counts or names. `locked` without the plan.
 */
export const getJobBenchmark = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const job = await ownJob(req.user.id, req.params.jobId as string);
    if (!(await employerMay(req.user.id, 'benchmark', job))) {
      res.status(200).json({ status: 'success', data: null, meta: { locked: true } });
      return;
    }
    res.status(200).json({ status: 'success', data: await jobBenchmark(job.id) });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/recommendations/employer/applications/:applicationId/breakdown
 * An applicant against the job they applied to: everything the job asks
 * checked, what holds the match down, a verdict, the one change to the job
 * that would lift them most; with the match now and when they applied. A
 * plan without it gets the match, top reasons and main gap.
 */
export const getApplicationBreakdown = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const app = await prisma.jobApplication.findFirst({
      where: {
        id: req.params.applicationId as string,
        job: { company: companyAccessWhere(req.user.id) },
      },
      select: {
        candidateId: true,
        appliedMatchScore: true,
        job: { select: { ...JOB_MATCH_SELECT, matchPriorities: true } },
      },
    });
    if (!app) throw new AppError('Application not found', 404, 'APPLICATION_NOT_FOUND');
    const [full, read] = await Promise.all([
      employerMay(req.user.id, 'breakdown', app.job),
      breakdownFor(app.candidateId, app.job),
    ]);
    if (!read) {
      res.status(200).json({ status: 'success', data: null, meta: { full } });
      return;
    }
    res.status(200).json({
      status: 'success',
      data: {
        // The match when they applied (kept as it was; matchScore follows job edits)
        appliedScore: app.appliedMatchScore === null ? null : Math.round(app.appliedMatchScore),
        ...(full ? { breakdown: read.breakdown } : { preview: breakdownPreview(read.breakdown) }),
      },
      meta: { full, tier: jobTier(app.job) },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/recommendations/employer/candidates/:candidateId/breakdown?jobId=
 * A candidate (profile or user id) against one of the company's jobs: the
 * CV search's profiles and a job's matched candidates. Only people employers
 * may find, or who applied to the company; never anyone who keeps it away.
 */
export const getCandidateBreakdown = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const candidateId = req.params.candidateId as string;
    const jobId = req.query.jobId as string;
    const job = await prisma.jobPost.findFirst({
      where: { id: jobId, company: companyAccessWhere(req.user.id) },
      select: { ...JOB_MATCH_SELECT, matchPriorities: true },
    });
    if (!job) throw new AppError('Job not found', 404, 'JOB_NOT_FOUND');
    const profile = await prisma.candidateProfile.findFirst({
      where: { OR: [{ id: candidateId }, { userId: candidateId }] },
      select: { id: true, blockedCompanies: true },
    });
    const companyName = job.company?.companyName ?? null;
    const findable = profile
      ? (await prisma.candidateProfile.count({
          where: { id: profile.id, ...DISCOVERABLE_CANDIDATE },
        })) > 0 ||
        (await prisma.jobApplication.count({
          where: { candidateId: profile.id, job: { companyId: job.companyId } },
        })) > 0
      : false;
    if (!profile || !findable || blocksCompany(profile.blockedCompanies ?? [], companyName)) {
      throw new AppError('Candidate not found', 404, 'CANDIDATE_NOT_FOUND');
    }
    const [full, read] = await Promise.all([
      employerMay(req.user.id, 'breakdown', job),
      breakdownFor(profile.id, job),
    ]);
    if (!read) {
      res.status(200).json({ status: 'success', data: null, meta: { full } });
      return;
    }
    res.status(200).json({
      status: 'success',
      data: full ? { breakdown: read.breakdown } : { preview: breakdownPreview(read.breakdown) },
      meta: { full, tier: jobTier(job), job: { id: job.id, title: job.title } },
    });
  } catch (error) {
    next(error);
  }
};
