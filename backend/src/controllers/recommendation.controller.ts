import { companyAccessWhere, findAccessibleCompany } from '../services/employer-context.service';
import type { Request, Response, NextFunction } from 'express';
import { talentMatchingService } from '../services/talent-matching.service';
import { sanitiseJobForCandidate } from '../services/public-sanitiser';
import { AppError } from '../middleware/error';
import prisma from '../config/prisma';
import { EXTERNAL_JOB_INCLUDE, externalJobBlock } from '../ingest/job-page';
import { jobSurfaceWhere } from '../ingest/surface-scope';
import { getContactVisibilitySet } from '../services/cv-unlock.service';
import { blocksCompany } from '../utils/blocked-companies';
import {
  CANDIDATE_CARD_SELECT,
  DISCOVERABLE_CANDIDATE,
  toCandidateCard,
  withContactPaywall,
} from '../services/candidate-visibility';
import { meterCandidateResults } from '../services/search-metering';
import { ExperienceLevel, JobType, WorkMode } from '@prisma/client';
import { enumFilter } from '../utils/enum-filter';

/**
 * GET /api/v1/recommendations/jobs
 * AI-recommended jobs for the authenticated candidate.
 * Supports pagination, filters, and excludes dismissed recommendations.
 */
export const getRecommendedJobs = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);

    const page = req.query.page ? Number(req.query.page) : 1;
    const limit = req.query.limit ? Number(req.query.limit) : 20;
    // Checked before any work is done
    const workMode = enumFilter(req.query.workMode, WorkMode, 'work mode');
    const jobType = enumFilter(req.query.type, JobType, 'job type');
    const experienceLevel = enumFilter(
      req.query.experienceLevel,
      ExperienceLevel,
      'experience level'
    );

    const profile = await prisma.candidateProfile.findUnique({
      where: { userId: req.user.id },
      select: {
        skills: true,
        currentRole: true,
        currentLocation: true,
        experienceYears: true,
        preferredWorkMode: true,
        preferredIndustries: true,
        preferredJobType: true,
        experienceLevel: true,
        highestEducationLevel: true,
        noticePeriod: true,
        expectedSalaryMin: true,
        expectedSalaryMax: true,
      },
    });

    if (!profile) {
      res.status(200).json({
        status: 'success',
        data: { items: [], total: 0, page, limit, totalPages: 0, hasMore: false },
      });
      return;
    }

    // Get dismissed job IDs for this user
    const dismissed = await prisma.dismissedRecommendation.findMany({
      where: { userId: req.user.id },
      select: { jobId: true },
    });
    const dismissedIds = new Set(dismissed.map((d) => d.jobId));

    const recommendations = await talentMatchingService.getAIRecommendedJobs({
      ...profile,
      expectedSalaryMin: profile.expectedSalaryMin ? Number(profile.expectedSalaryMin) : null,
      expectedSalaryMax: profile.expectedSalaryMax ? Number(profile.expectedSalaryMax) : null,
    });

    if (recommendations.length === 0) {
      res.status(200).json({
        status: 'success',
        data: { items: [], total: 0, page, limit, totalPages: 0, hasMore: false },
      });
      return;
    }

    // Filter out dismissed and fetch full job details
    const filteredRecs = recommendations.filter((r) => !dismissedIds.has(r.jobId));
    const jobIds = filteredRecs.map((r) => r.jobId);

    // Build Prisma where clause with optional filters. External jobs only where
    // their source allows recommendations, whichever engine suggested them.
    const whereClause: Record<string, unknown> = {
      id: { in: jobIds },
      status: 'OPEN',
      AND: [await jobSurfaceWhere('recommendations')],
    };
    if (workMode) whereClause.workMode = workMode;
    if (jobType) whereClause.type = jobType;
    if (experienceLevel) whereClause.experienceLevel = experienceLevel;

    const jobs = await prisma.jobPost.findMany({
      where: whereClause,
      include: {
        // An external job's source and apply route (it's applied to on the employer's site).
        ...EXTERNAL_JOB_INCLUDE,
        company: { select: { companyName: true, logo: true, claimStatus: true } },
      },
    });

    // Internal contacts stripped; a confidential posting hides its employer.
    const jobsWithScores = jobs.map((row) => {
      const { source: _source, externalLink: _externalLink, ...job } = row;
      return sanitiseJobForCandidate({
        ...job,
        external: externalJobBlock(row),
        matchScore: filteredRecs.find((r) => r.jobId === job.id)?.matchScore || 0,
      });
    });

    jobsWithScores.sort((a, b) => b.matchScore - a.matchScore);

    // Paginate
    const total = jobsWithScores.length;
    const totalPages = Math.ceil(total / limit);
    const start = (page - 1) * limit;
    const paginatedJobs = jobsWithScores.slice(start, start + limit);

    res.status(200).json({
      status: 'success',
      data: {
        items: paginatedJobs,
        total,
        page,
        limit,
        totalPages,
        hasMore: page < totalPages,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/recommendations/jobs/:jobId/dismiss
 * Dismiss a job recommendation for the authenticated candidate.
 */
export const dismissRecommendation = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);

    const jobId = req.params.jobId as string;

    // Verify job exists
    const job = await prisma.jobPost.findUnique({ where: { id: jobId }, select: { id: true } });
    if (!job) throw new AppError('Job not found', 404, 'JOB_NOT_FOUND');

    await prisma.dismissedRecommendation.upsert({
      where: { userId_jobId: { userId: req.user.id, jobId } },
      create: { userId: req.user.id, jobId },
      update: {},
    });

    res.status(200).json({ status: 'success', message: 'Recommendation dismissed' });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/recommendations/candidates/:jobId
 * AI-recommended candidates for a specific job (employer view).
 */
export const getRecommendedCandidates = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);

    const jobId = req.params.jobId as string;

    const job = await prisma.jobPost.findFirst({
      where: { id: jobId, company: companyAccessWhere(req.user.id) },
      select: {
        status: true,
        title: true,
        skillsRequired: true,
        location: true,
        experienceMin: true,
        experienceMax: true,
        industry: true,
        workMode: true,
        experienceLevel: true,
        educationRequired: true,
        type: true,
        company: { select: { companyName: true } },
      },
    });

    if (!job) {
      throw new AppError('Job not found', 404, 'JOB_NOT_FOUND');
    }
    // Matches are for a live job: a draft, closed or expired one has none
    if (job.status !== 'OPEN') {
      res.status(200).json({ status: 'success', data: [] });
      return;
    }

    const recommendations = await talentMatchingService.getAIRecommendedCandidates({
      title: job.title,
      skills: job.skillsRequired,
      location: job.location,
      experienceMin: job.experienceMin,
      experienceMax: job.experienceMax,
      industry: job.industry,
      workMode: job.workMode,
      experienceLevel: job.experienceLevel,
      educationRequired: job.educationRequired,
      type: job.type,
    });

    if (recommendations.length === 0) {
      res.status(200).json({ status: 'success', data: [] });
      return;
    }

    // Fetch full candidate profiles for the recommended IDs
    const candidateIds = recommendations.map((r) => r.candidateId);
    const scoreMap = new Map(recommendations.map((r) => [r.candidateId, r.matchScore]));

    const [profiles, applied] = await Promise.all([
      prisma.candidateProfile.findMany({
        // Only accounts that are live (a deactivated or suspended one can't be
        // contacted) and that employers may find: not private, resume search on
        where: { id: { in: candidateIds }, ...DISCOVERABLE_CANDIDATE },
        select: {
          id: true,
          userId: true,
          headline: true,
          currentRole: true,
          currentCompany: true,
          experienceYears: true,
          skills: true,
          currentLocation: true,
          blockedCompanies: true,
          user: { select: { firstName: true, lastName: true } },
        },
      }),
      // Already in this job's applicants
      prisma.jobApplication.findMany({
        where: { jobId, candidateId: { in: candidateIds } },
        select: { candidateId: true },
      }),
    ]);
    const appliedIds = new Set(applied.map((a) => a.candidateId));
    // Nor anyone who asked to be kept away from this company
    const candidates = profiles.filter(
      (c) =>
        !appliedIds.has(c.id) && !blocksCompany(c.blockedCompanies ?? [], job.company?.companyName)
    );

    // Whose contacts the company already has (unlocked, applied to another of
    // its jobs, or delivered by Assisted Hiring): the job page offers an
    // unlock, paid from the plan's CV unlocks, only for the rest
    const { all, visible } = await getContactVisibilitySet(
      req.user.id,
      candidates.map((c) => c.userId)
    );

    const enriched = candidates.map((c) => ({
      id: c.id,
      userId: c.userId,
      headline: c.headline,
      currentRole: c.currentRole,
      currentCompany: c.currentCompany,
      experienceYears: c.experienceYears,
      skills: c.skills,
      currentLocation: c.currentLocation,
      matchScore: scoreMap.get(c.id) || 0,
      contactUnlocked: all || visible.has(c.userId),
      user: c.user ? { firstName: c.user.firstName, lastName: c.user.lastName } : undefined,
    }));

    enriched.sort((a, b) => b.matchScore - a.matchScore);

    res.status(200).json({
      status: 'success',
      data: enriched,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/recommendations/candidates
 * "Recommended for you" on the Find Candidates page: candidates matching the
 * employer's recent open jobs. Part of the CV database: the route checks the
 * plan, as the search's does.
 *
 * Sent like a search result (9 Nov 2026): the fields the cards show, with
 * `contactUnlocked`, and the email and phones only when the company may see
 * them (cv-unlock.service getContactVisibilitySet: unlocked, applied to one
 * of its jobs, delivered by Assisted Hiring, or an unlimited-unlock plan).
 * Live accounts only, and never anyone who blocked the company. Before, it
 * sent whole profiles, contacts included, to any employer with an open job,
 * and the cards offered those contacts without an unlock.
 */
export const getRecommendedCandidatesForEmployer = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);

    const limit = Math.min(Number(req.query.limit) || 10, 20);

    // Get employer's company
    const company = await findAccessibleCompany(req.user.id, {
      id: true,
      industry: true,
      companyName: true,
    });

    if (!company) {
      res.status(200).json({ status: 'success', data: [] });
      return;
    }

    // Get recent open jobs
    const recentJobs = await prisma.jobPost.findMany({
      where: { companyId: company.id, status: 'OPEN' },
      take: 5,
      orderBy: { createdAt: 'desc' },
      select: {
        skillsRequired: true,
        location: true,
        workMode: true,
        type: true,
      },
    });

    if (recentJobs.length === 0) {
      res.status(200).json({ status: 'success', data: [] });
      return;
    }

    // Aggregate skills from all recent jobs
    const allSkills = recentJobs.flatMap((j) => (j.skillsRequired as string[]) || []);
    const aggregatedSkills = [...new Set(allSkills)];

    // Get most common location and work mode
    const locationCounts = new Map<string, number>();
    const workModeCounts = new Map<string, number>();

    for (const job of recentJobs) {
      if (job.location) {
        locationCounts.set(job.location, (locationCounts.get(job.location) || 0) + 1);
      }
      if (job.workMode) {
        workModeCounts.set(job.workMode, (workModeCounts.get(job.workMode) || 0) + 1);
      }
    }

    const mostCommonLocation =
      locationCounts.size > 0
        ? [...locationCounts.entries()].sort((a, b) => b[1] - a[1])[0][0]
        : null;
    const mostCommonWorkMode =
      workModeCounts.size > 0
        ? [...workModeCounts.entries()].sort((a, b) => b[1] - a[1])[0][0]
        : null;

    const recommendations = await talentMatchingService.getAIRecommendedCandidates({
      title: 'Aggregated from recent jobs',
      skills: aggregatedSkills,
      location: mostCommonLocation,
      industry: company.industry,
      workMode: mostCommonWorkMode as any,
    });

    if (recommendations.length === 0) {
      res.status(200).json({ status: 'success', data: [] });
      return;
    }

    const scoreMap = new Map(recommendations.map((r) => [r.candidateId, r.matchScore]));

    // Every match (the service returns at most 20), so the ones left out
    // below don't leave the list short
    const profiles = await prisma.candidateProfile.findMany({
      // Only accounts that are live (a deactivated or suspended one can't be
      // contacted) and that employers may find: not private, resume search on
      where: {
        id: { in: recommendations.map((r) => r.candidateId) },
        ...DISCOVERABLE_CANDIDATE,
      },
      select: CANDIDATE_CARD_SELECT,
    });

    const shown = profiles
      // Nor anyone who asked to be kept away from this company
      .filter((c) => !blocksCompany(c.blockedCompanies ?? [], company.companyName))
      .map((c) => ({ ...c, matchScore: scoreMap.get(c.id) || 0 }))
      .sort((a, b) => b.matchScore - a.matchScore)
      .slice(0, limit);

    // Search results, as the search uses them (search-metering.ts): each new
    // candidate shown uses one; past what's left they're left out
    const metered = await meterCandidateResults(
      req.user.id,
      shown,
      (c) => c.userId,
      (n) => `Recommended candidates — ${n} new result(s) charged`
    );
    // The contact paywall, as on search results (fails closed), then what a
    // card shows (candidate-visibility.ts)
    const data = (await withContactPaywall(req.user.id, metered)).map(toCandidateCard);

    res.status(200).json({
      status: 'success',
      data,
    });
  } catch (error) {
    next(error);
  }
};
