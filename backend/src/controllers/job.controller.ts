import type { Request, Response, NextFunction } from 'express';
import { jobService } from '../services/job.service';
import { employerSummary } from '../services/public-jobs.service';
import { revealHrContact as revealHrContactForJob } from '../services/recruiter-contact.service';
import { AppError } from '../middleware/error';
import { picksOf } from '../lib/filter-picks';
import { benefitPicks } from '../services/job-benefit-filter';
import type { JobStatus, ApplicationStatus } from '@prisma/client';
import { hasMatchFilters, holdsPremium, type SearchMatchFilters } from '../matching/engine';

/** Convert service result to standard PaginatedData shape */
function toPaginatedData<T>(
  items: T[],
  pagination?: { total: number; page: number; limit: number; pages: number }
) {
  const total = pagination?.total ?? items.length;
  const page = pagination?.page ?? 1;
  const limit = pagination?.limit ?? (items.length || 10);
  const totalPages = pagination?.pages ?? 1;
  return { items, total, page, limit, totalPages, hasMore: page < totalPages };
}

/**
 * Create a new job
 */
export const createJob = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const result = await jobService.createJob(req.user.id, req.body);

    res.status(201).json({
      status: 'success',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get a single job
 */
export const getJob = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const job = await jobService.getJob(req.params.id as string, req.user);

    res.status(200).json({
      status: 'success',
      data: { job },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Search jobs
 */
export const searchJobs = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const q = req.query;
    const filters = {
      keyword: typeof q.keyword === 'string' ? q.keyword : undefined,
      location: typeof q.location === 'string' ? q.location.slice(0, 1000) : undefined,
      // The picked places' ids, aligned with location's entries (services/places)
      place: typeof q.place === 'string' ? q.place.slice(0, 1000) : undefined,
      // A city's or state's search with the India-wide jobs too
      panIndia: q.panIndia === 'true' ? true : undefined,
      type: q.type as any,
      industry: typeof q.industry === 'string' ? q.industry : undefined,
      department: typeof q.department === 'string' ? q.department : undefined,
      salaryMin: q.salaryMin ? Number(q.salaryMin) : undefined,
      salaryMax: q.salaryMax ? Number(q.salaryMax) : undefined,
      experience: typeof q.experience === 'string' ? q.experience : undefined,
      experienceLevel:
        typeof q.experienceLevel === 'string' ? (q.experienceLevel as any) : undefined,
      educationRequired:
        typeof q.educationRequired === 'string' ? (q.educationRequired as any) : undefined,
      isRemote: q.isRemote === 'true' ? true : undefined,
      workMode: typeof q.workMode === 'string' ? (q.workMode as any) : undefined,
      shiftType: typeof q.shiftType === 'string' ? (q.shiftType as any) : undefined,
      companyType: typeof q.companyType === 'string' ? q.companyType : undefined,
      companySize: typeof q.companySize === 'string' ? q.companySize : undefined,
      postedAfter: typeof q.postedAfter === 'string' ? q.postedAfter : undefined,
      postedBefore: typeof q.postedBefore === 'string' ? q.postedBefore : undefined,
      tags: typeof q.tags === 'string' ? q.tags.split(',') : undefined,
      urgencyLevel: typeof q.urgencyLevel === 'string' ? (q.urgencyLevel as any) : undefined,
      isFeatured: q.isFeatured === 'true' ? true : undefined,
      isWalkIn: yesNo(q.isWalkIn),
      sortBy: typeof q.sortBy === 'string' ? (q.sortBy as any) : undefined,
      latitude: q.latitude ? Number(q.latitude) : undefined,
      longitude: q.longitude ? Number(q.longitude) : undefined,
      radiusKm: q.radiusKm ? Number(q.radiusKm) : undefined,
      page: q.page ? Number(q.page) : 1,
      limit: q.limit ? Number(q.limit) : 10,
      // Enterprise filters
      functionalArea: typeof q.functionalArea === 'string' ? (q.functionalArea as any) : undefined,
      noticePeriodPreference:
        typeof q.noticePeriodPreference === 'string'
          ? (picksOf(q.noticePeriodPreference).picked as any)
          : undefined,
      isPwdFriendly: yesNo(q.isPwdFriendly),
      visaSponsorshipAvailable: yesNo(q.visaSponsorshipAvailable),
      genderPreference:
        typeof q.genderPreference === 'string' ? (q.genderPreference as any) : undefined,
      diversityTags:
        typeof q.diversityTags === 'string' ? picksOf(q.diversityTags).picked : undefined,
      postingVisibility:
        typeof q.postingVisibility === 'string' ? (q.postingVisibility as any) : undefined,
      // "Easy apply on Hire Adda": jobs that take applications here (task 2.8)
      easyApply: q.easyApply === 'true' ? true : undefined,
      origin:
        q.origin === 'NATIVE' || q.origin === 'EXTERNAL'
          ? (q.origin as 'NATIVE' | 'EXTERNAL')
          : undefined,
      // The Company filter: a company's id (the service checks its shape)
      employer: typeof q.employer === 'string' ? q.employer.slice(0, 64) : undefined,
      // Benefits (28 Nov 2026): the picks, and with benefitsMine the
      // candidate's own list (services/job-benefit-filter.ts)
      benefits: await benefitPicks(
        q.benefits,
        q.benefitsMine === 'true' && req.user?.role === 'CANDIDATE' ? req.user.id : undefined
      ),
    };

    // Career-stage lists (docs/candidate-career-stage/STAGE-FEATURES.md):
    // fresher-friendly, at my level, welcomes a career break, walk-ins not yet
    // over, accepts my notice period, open to my batch/degree/field
    const { stageSearchFilters } = await import('../services/stage-insights.service');
    Object.assign(
      filters,
      await stageSearchFilters(q, req.user?.role === 'CANDIDATE' ? req.user.id : undefined)
    );

    // A signed-in candidate's best-match order fits their profile, unless
    // they turned it off (?personalized=false)
    const personalizeFor =
      req.user?.role === 'CANDIDATE' && q.personalized !== 'false' ? req.user.id : undefined;
    // Candidate Premium's match filters (20 Nov 2026): the lowest match, only
    // jobs they qualify for, jobs one step away. Asked for without the plan,
    // the search runs without them and says so (`matchFiltersLocked`).
    let matchFilters: SearchMatchFilters | undefined;
    let matchFiltersLocked = false;
    const minMatch = Number(q.minMatch);
    const asked: SearchMatchFilters = {
      ...(Number.isFinite(minMatch) &&
        minMatch > 0 && { minMatch: Math.min(95, Math.round(minMatch)) }),
      ...(q.qualifyOnly === 'true' && { qualifyOnly: true }),
      ...(q.oneStep === 'true' && { oneStep: true }),
    };
    if (req.user?.role === 'CANDIDATE' && hasMatchFilters(asked)) {
      if (await holdsPremium(req.user.id, 'searchFilters')) matchFilters = asked;
      else matchFiltersLocked = true;
    }
    const result = await jobService.searchJobs(filters, {
      correct: true,
      personalizeFor,
      nameCompanies: true,
      // Each job's match for a signed-in candidate, in any order
      matchFor: req.user?.role === 'CANDIDATE' ? req.user.id : undefined,
      matchFilters,
    });

    res.status(200).json({
      status: 'success',
      data: {
        ...toPaginatedData(result.jobs, result.pagination),
        // "Showing results for…": the words as corrected or loosened
        ...('search' in result && result.search ? { search: result.search } : {}),
        // What the location box was read as, and the chips' counts
        ...('places' in result && result.places ? { places: result.places } : {}),
        ...('related' in result && result.related ? { related: result.related } : {}),
        ...('personalized' in result && result.personalized ? { personalized: true } : {}),
        // The listed company the words name, with its open jobs ("… has no open jobs right now")
        ...('namedCompany' in result && result.namedCompany
          ? { namedCompany: result.namedCompany }
          : {}),
        // Found nothing: what the words find with no filter (search insights)
        ...('wordsAlone' in result && typeof result.wordsAlone === 'number'
          ? { wordsAlone: result.wordsAlone }
          : {}),
        // Premium match filters: how many results they read, or that they need the plan
        ...('matchFiltered' in result && result.matchFiltered
          ? { matchFiltered: result.matchFiltered }
          : {}),
        ...(matchFiltersLocked ? { matchFiltersLocked: true } : {}),
        facets: result.facets || {},
        // The Company filter's chip names the company, also on a link opened afresh
        ...(filters.employer ? { employer: await employerSummary(filters.employer) } : {}),
      },
    });
  } catch (error) {
    next(error);
  }
};

/** A sidebar's yes-or-no filter: "No Walk-in" is a choice too. Anything else asks for neither. */
function yesNo(value: unknown): boolean | undefined {
  if (value === 'true') return true;
  return value === 'false' ? false : undefined;
}

/**
 * Apply to a job
 */
export const applyToJob = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const { coverLetter, screeningAnswers } = req.body;
    const jobId = req.params.id as string;

    const application = await jobService.applyToJob(
      req.user.id,
      jobId,
      coverLetter,
      screeningAnswers
    );

    res.status(201).json({
      status: 'success',
      message: 'Application submitted successfully',
      data: { application },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get Job Applications (Employer)
 */
export const getJobApplications = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const page = req.query.page ? Number(req.query.page) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    const status = req.query.status as ApplicationStatus | undefined;
    // Newest first, oldest first, or best match (every plan, 20 Nov 2026)
    const sortBy =
      req.query.sortBy === 'match' || req.query.sortBy === 'oldest'
        ? (req.query.sortBy as 'match' | 'oldest')
        : 'newest';
    const data = await jobService.getJobApplications(
      req.user.id,
      req.params.id as string,
      page,
      limit,
      status,
      sortBy
    );

    res.status(200).json({
      status: 'success',
      data,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get Single Application Detail
 */
export const getApplicationDetail = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const application = await jobService.getApplicationById(
      req.user.id,
      req.params.applicationId as string,
      req.user.role
    );
    res.status(200).json({ status: 'success', data: application });
  } catch (error) {
    next(error);
  }
};

/**
 * Update Application Status (Employer)
 */
/**
 * PATCH /jobs/:id/offline-hires — employer records hires made off-platform.
 * Vacancy fill = HIRED applications + this count, so this is what lets a job
 * filled by a walk-in or referral close correctly.
 */
export const updateOfflineHires = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }
    const { offlineHiresCount } = req.body;
    const updated = await jobService.updateOfflineHires(
      req.user.id,
      req.params.id as string,
      offlineHiresCount
    );
    res.status(200).json({
      status: 'success',
      message: 'Offline hires updated',
      data: { job: updated },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/jobs/:id/hr-contact
 * "Call HR" / "WhatsApp HR": reveals the recruiter's number to a candidate on a
 * paid plan. Logged and rate-limited — see recruiter-contact.service.
 */
export const revealHrContact = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }
    const contact = await revealHrContactForJob({
      userId: req.user.id,
      jobId: req.params.id as string,
      channel: req.body.channel,
      ipAddress: req.ip,
      userAgent: req.get('user-agent') ?? undefined,
    });
    res.status(200).json({ status: 'success', data: contact });
  } catch (error) {
    next(error);
  }
};

export const updateApplicationStatus = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const { status, rejectionReason } = req.body;
    const updated = await jobService.updateApplicationStatus(
      req.user.id,
      req.params.applicationId as string,
      status,
      rejectionReason
    );

    res.status(200).json({
      status: 'success',
      message: 'Application status updated',
      data: { application: updated },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get Applied Jobs (Candidate)
 */
export const getAppliedJobIds = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }
    const data = await jobService.getAppliedJobIds(req.user.id);
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};

export const getAppliedJobs = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const page = req.query.page ? Number(req.query.page) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    const status = req.query.status as ApplicationStatus | undefined;
    const data = await jobService.getAppliedJobs(req.user.id, page, limit, status);

    res.status(200).json({
      status: 'success',
      data,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Save a job, or take it off the saved list (Candidate): `{ saved }` says
 * which; without it, the other way round from now.
 */
export const toggleSaveJob = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const result = await jobService.toggleSaveJob(
      req.user.id,
      req.params.id as string,
      req.body?.saved
    );

    res.status(200).json({
      status: 'success',
      message: result.saved ? 'Job saved' : 'Job removed from saved',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Every saved job's id (Candidate)
 */
export const getSavedJobIds = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }
    const data = await jobService.getSavedJobIds(req.user.id);
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};

/**
 * Get Saved Jobs (Candidate)
 */
export const getSavedJobs = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const page = req.query.page ? Number(req.query.page) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    const data = await jobService.getSavedJobs(req.user.id, page, limit);

    res.status(200).json({
      status: 'success',
      data,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Withdraw Application (Candidate)
 */
export const withdrawApplication = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const application = await jobService.withdrawApplication(
      req.user.id,
      req.params.applicationId as string
    );
    res
      .status(200)
      .json({ status: 'success', message: 'Application withdrawn', data: { application } });
  } catch (error) {
    next(error);
  }
};

/**
 * Get Employer's Posted Jobs
 */
export const getMyJobs = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { status, page, limit } = req.query;
    const result = await jobService.getEmployerJobs(req.user.id, {
      status: status as JobStatus | undefined,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
    res
      .status(200)
      .json({ status: 'success', data: toPaginatedData(result.jobs, result.pagination) });
  } catch (error) {
    next(error);
  }
};

/**
 * Update a Job Post (Employer)
 */
export const updateJob = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const job = await jobService.updateJob(req.user.id, req.params.id as string, req.body);
    res.status(200).json({ status: 'success', data: { job } });
  } catch (error) {
    next(error);
  }
};

/**
 * Deactivate a Job Post (Employer)
 */
export const deactivateJob = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const job = await jobService.deactivateJob(req.user.id, req.params.id as string);
    res.status(200).json({ status: 'success', message: 'Job deactivated', data: { job } });
  } catch (error) {
    next(error);
  }
};

/**
 * Take a job back while it waits for review (job-review.service.ts): a draft
 * again, and the job credit sending it spent goes back.
 */
export const withdrawJobReview = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { withdrawJobReview: withdraw } = await import('../services/job-review.service');
    const { job, creditReturned } = await withdraw(req.user.id, req.params.id as string);
    res.status(200).json({
      status: 'success',
      message: 'Job taken back from review',
      data: { job, creditReturned },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Clone/Duplicate a Job Post (Employer)
 */
export const cloneJob = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const job = await jobService.cloneJob(req.user.id, req.params.id as string);
    res.status(201).json({ status: 'success', data: { job } });
  } catch (error) {
    next(error);
  }
};

/**
 * Shortlist a candidate for a job (Employer)
 */
export const shortlistCandidateForJob = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { jobId } = req.body;
    if (!jobId) throw new AppError('jobId is required', 400);
    const { application, cvUnlock } = await jobService.shortlistCandidateForJob(
      req.user.id,
      req.params.candidateId as string,
      jobId
    );
    // Whether it spent a CV unlock, in its audit entry (APPLICATION_SHORTLIST)
    res.locals.auditDetails = { cvUnlockUsed: cvUnlock.used };
    res.status(200).json({
      status: 'success',
      message: 'Candidate shortlisted',
      data: { application, cvUnlock },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Select a candidate for a job (Employer)
 */
export const selectCandidateForJob = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { jobId } = req.body;
    if (!jobId) throw new AppError('jobId is required', 400);
    const { application, cvUnlock } = await jobService.selectCandidateForJob(
      req.user.id,
      req.params.candidateId as string,
      jobId
    );
    // Whether it spent a CV unlock, in its audit entry (APPLICATION_SELECT)
    res.locals.auditDetails = { cvUnlockUsed: cvUnlock.used };
    res.status(200).json({
      status: 'success',
      message: 'Candidate selected',
      data: { application, cvUnlock },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get all applications across employer's jobs (Employer)
 */
export const getAllEmployerApplications = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const q = req.query;
    const result = await jobService.getAllEmployerApplications(req.user.id, {
      status: typeof q.status === 'string' ? (q.status as ApplicationStatus) : undefined,
      jobId: typeof q.jobId === 'string' ? q.jobId : undefined,
      candidateId: typeof q.candidateId === 'string' ? q.candidateId : undefined,
      search: typeof q.search === 'string' ? q.search : undefined,
      sortBy:
        typeof q.sortBy === 'string' && ['newest', 'oldest', 'matchScore'].includes(q.sortBy)
          ? (q.sortBy as 'newest' | 'oldest' | 'matchScore')
          : undefined,
      page: q.page ? Number(q.page) : undefined,
      limit: q.limit ? Number(q.limit) : undefined,
    });
    res
      .status(200)
      .json({ status: 'success', data: toPaginatedData(result.applications, result.pagination) });
  } catch (error) {
    next(error);
  }
};
