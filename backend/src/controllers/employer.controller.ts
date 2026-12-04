import type { Request, Response, NextFunction } from 'express';
import { employerService } from '../services/employer.service';
import { candidateService } from '../services/candidate.service';
import { AppError } from '../middleware/error';

// ... (existing imports)

/**
 * Search Candidates
 */
export const searchCandidates = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const q = req.query;
    const filters = {
      keyword: typeof q.keyword === 'string' ? q.keyword : undefined,
      keywordScope: typeof q.keywordScope === 'string' ? (q.keywordScope as any) : undefined,
      excludeKeywords:
        typeof q.excludeKeywords === 'string'
          ? q.excludeKeywords
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined,
      location: typeof q.location === 'string' ? q.location.slice(0, 1000) : undefined,
      // The picked places' ids, aligned with location's entries (services/places)
      place: typeof q.place === 'string' ? q.place.slice(0, 1000) : undefined,
      // A city's or state's search with those open to anywhere in India too
      panIndia: q.panIndia === 'true' ? true : undefined,
      // Places to leave out, "|"-separated: a place's name holds commas
      // ("Pune, Maharashtra"), so they never split one (services/places)
      excludeLocation:
        typeof q.excludeLocation === 'string'
          ? q.excludeLocation
              .slice(0, 1000)
              .split('|')
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined,
      experienceMin: q.experienceMin ? Number(q.experienceMin) : undefined,
      experienceMax: q.experienceMax ? Number(q.experienceMax) : undefined,
      // Operator-aware skills (`,` AND, `|` OR, `!` NOT) — backwards
      // compatible with bare comma-separated lists (legacy URLs still work).
      ...(typeof q.skills === 'string'
        ? (() => {
            const { parseMultiValue, hasOperatorChars } =
              // eslint-disable-next-line @typescript-eslint/no-require-imports
              require('../lib/operator-parser') as {
                parseMultiValue: (s: string) => {
                  must: string[];
                  should: string[];
                  mustNot: string[];
                  op: 'AND' | 'OR';
                };
                hasOperatorChars: (s: string) => boolean;
              };
            if (!hasOperatorChars(q.skills)) {
              return {
                skills: q.skills
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
              };
            }
            const parsed = parseMultiValue(q.skills);
            return { skillsBool: parsed };
          })()
        : {}),
      salaryMin: q.salaryMin ? Number(q.salaryMin) : undefined,
      salaryMax: q.salaryMax ? Number(q.salaryMax) : undefined,
      salaryCurrency: typeof q.salaryCurrency === 'string' ? q.salaryCurrency : undefined,
      includeSalaryNotDisclosed:
        q.includeSalaryNotDisclosed === 'true'
          ? true
          : q.includeSalaryNotDisclosed === 'false'
            ? false
            : undefined,
      workStatus: typeof q.workStatus === 'string' ? (q.workStatus as any) : undefined,
      noticePeriod: typeof q.noticePeriod === 'string' ? (q.noticePeriod as any) : undefined,
      servingNoticePeriod:
        q.servingNoticePeriod === 'true'
          ? true
          : q.servingNoticePeriod === 'false'
            ? false
            : undefined,
      gender: typeof q.gender === 'string' ? (q.gender as any) : undefined,
      willingToRelocate:
        q.willingToRelocate === 'true' ? true : q.willingToRelocate === 'false' ? false : undefined,
      preferredWorkMode:
        typeof q.preferredWorkMode === 'string' ? (q.preferredWorkMode as any) : undefined,
      preferredJobType:
        typeof q.preferredJobType === 'string' ? (q.preferredJobType as any) : undefined,
      lastActiveWithin: typeof q.lastActiveWithin === 'string' ? q.lastActiveWithin : undefined,
      currentIndustry: typeof q.currentIndustry === 'string' ? q.currentIndustry : undefined,
      currentCompany: typeof q.currentCompany === 'string' ? q.currentCompany : undefined,
      excludeCompany:
        typeof q.excludeCompany === 'string'
          ? q.excludeCompany
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined,
      designation: typeof q.designation === 'string' ? q.designation : undefined,
      department: typeof q.department === 'string' ? q.department : undefined,
      ageMin: q.ageMin ? Number(q.ageMin) : undefined,
      ageMax: q.ageMax ? Number(q.ageMax) : undefined,
      hasCareerBreak:
        q.hasCareerBreak === 'true' ? true : q.hasCareerBreak === 'false' ? false : undefined,
      hasResume: q.hasResume === 'true' ? true : q.hasResume === 'false' ? false : undefined,
      verifiedMobile:
        q.verifiedMobile === 'true' ? true : q.verifiedMobile === 'false' ? false : undefined,
      verifiedEmail:
        q.verifiedEmail === 'true' ? true : q.verifiedEmail === 'false' ? false : undefined,
      // Only candidates whose identity check stands (candidate-trust.ts)
      idVerified: q.idVerified === 'true' ? true : undefined,
      registeredAfter: typeof q.registeredAfter === 'string' ? q.registeredAfter : undefined,
      modifiedAfter: typeof q.modifiedAfter === 'string' ? q.modifiedAfter : undefined,
      education: typeof q.education === 'string' ? q.education : undefined,
      certifications: typeof q.certifications === 'string' ? q.certifications : undefined,
      disabilityType: typeof q.disabilityType === 'string' ? (q.disabilityType as any) : undefined,
      openToWork: typeof q.openToWork === 'string' ? (q.openToWork as any) : undefined,
      category: typeof q.category === 'string' ? (q.category as any) : undefined,
      isVeteran: q.isVeteran === 'true' ? 'true' : undefined,
      careerBreakType:
        typeof q.careerBreakType === 'string' ? (q.careerBreakType as any) : undefined,
      keywordOperator:
        typeof q.keywordOperator === 'string' ? (q.keywordOperator as any) : undefined,
      itSkill: typeof q.itSkill === 'string' ? q.itSkill : undefined,
      workPermit: typeof q.workPermit === 'string' ? q.workPermit : undefined,
      educationLevel: typeof q.educationLevel === 'string' ? q.educationLevel : undefined,
      experienceLevel: typeof q.experienceLevel === 'string' ? q.experienceLevel : undefined,
      highestEducationLevel:
        typeof q.highestEducationLevel === 'string' ? q.highestEducationLevel : undefined,
      drivingLicenseType:
        typeof q.drivingLicenseType === 'string' ? q.drivingLicenseType : undefined,
      functionalArea: typeof q.functionalArea === 'string' ? q.functionalArea : undefined,
      latitude: q.latitude ? Number(q.latitude) : undefined,
      longitude: q.longitude ? Number(q.longitude) : undefined,
      radiusKm: q.radiusKm ? Number(q.radiusKm) : undefined,
      page: q.page ? Number(q.page) : 1,
      limit: q.limit ? Number(q.limit) : 20,
      sortBy: typeof q.sortBy === 'string' ? (q.sortBy as any) : undefined,
    };

    // "Best fit for <job>": one of the company's own jobs (else ignored)
    let rankForJob: string | undefined;
    let rankedJob: {
      id: string;
      matchPriorities: string[];
      isPremium: boolean;
      isFeatured: boolean;
    } | null = null;
    if (typeof q.rankForJob === 'string' && /^[0-9a-f-]{36}$/i.test(q.rankForJob)) {
      const { default: prisma } = await import('../config/prisma');
      const { companyAccessWhere } = await import('../services/employer-context.service');
      rankedJob = await prisma.jobPost.findFirst({
        where: { id: q.rankForJob, company: companyAccessWhere(req.user.id) },
        select: { id: true, matchPriorities: true, isPremium: true, isFeatured: true },
      });
      rankForJob = rankedJob?.id;
    }

    // The CV search's match tools (20 Nov 2026), as the plan allows: the
    // lowest match on every CV plan; every must-have skill with Advanced
    // Filters (CV Pro, Enterprise); close fits with feature.close_fits. Asked
    // for without the plan, a tool is left out and named in `matchFiltersLocked`.
    const { employerHolds, activeHiringPriorities } = await import('../matching/engine');
    const { getActiveEntitlementsForUser } = await import('../services/entitlement.service');
    const minMatchAsked = Number(q.minMatch);
    const mustHavesAsked = q.mustHaves === 'true';
    const closeFitsAsked = q.closeFits === 'true';
    const matchFiltersLocked: string[] = [];
    let mustHaves = false;
    let closeFits = false;
    if (mustHavesAsked || closeFitsAsked) {
      const snapshot = await getActiveEntitlementsForUser(req.user.id).catch(() => null);
      const advanced = Boolean(
        snapshot?.features['feature.advanced_filters'] ||
        snapshot?.features['feature.search_unlimited']
      );
      if (mustHavesAsked) {
        if (advanced) mustHaves = true;
        else matchFiltersLocked.push('mustHaves');
      }
      if (closeFitsAsked) {
        if (await employerHolds(req.user.id, 'closeFits')) closeFits = true;
        else matchFiltersLocked.push('closeFits');
      }
    }
    const matchFilters = {
      minMatch:
        Number.isFinite(minMatchAsked) && minMatchAsked >= 40 && minMatchAsked <= 95
          ? Math.round(minMatchAsked)
          : undefined,
      // Both read one job: without one picked, they wait for it
      mustHaves: mustHaves && Boolean(rankForJob),
      closeFits: closeFits && Boolean(rankForJob),
    };
    // The picked job's hiring priorities lean its best-fit order, when the plan has them
    const hiringPriorities = rankedJob
      ? await activeHiringPriorities(req.user.id, rankedJob).catch(() => [])
      : [];

    const result = await candidateService.searchCandidates(
      filters.keyword || '',
      filters,
      req.user.id,
      req.user.role,
      {
        correct: true,
        rankForJob,
        // With no job picked, the best-match order follows the company's live jobs
        rankForEmployer: req.user.role === 'EMPLOYER' ? req.user.id : undefined,
        matchFilters,
        hiringPriorities,
      }
    );

    const total = result.pagination?.total ?? result.candidates.length;
    const pg = result.pagination ?? { total, page: 1, limit: total || 20, pages: 1 };

    // Each candidate's best match among the company's live jobs, with the job
    // (matching/engine.ts). Best-effort: the results go without it on failure
    // (Ranked for one job, they carry that job's match already.)
    const { bestJobMatches } = await import('../matching/engine');
    const candidates = result.candidates as Array<{ id: string } & Record<string, unknown>>;
    const best = await bestJobMatches(
      req.user.id,
      candidates.filter((c) => !c.match).map((c) => c.id)
    ).catch(() => null);
    const items = best
      ? candidates.map((c) => {
          const found = best.get(c.id);
          return found ? { ...c, match: found.match, matchedJob: found.job } : c;
        })
      : candidates;

    res.status(200).json({
      status: 'success',
      data: {
        items,
        total: pg.total,
        page: pg.page,
        limit: pg.limit,
        totalPages: pg.pages,
        hasMore: pg.page < pg.pages,
        // "Showing results for…": the words as corrected or loosened
        ...('search' in result && result.search ? { search: result.search } : {}),
        // What the location box was read as, and the chips' counts
        ...('places' in result && result.places ? { places: result.places } : {}),
        // Found nothing: what the words find with none of the filters (search insights)
        ...('wordsAlone' in result && typeof result.wordsAlone === 'number'
          ? { wordsAlone: result.wordsAlone }
          : {}),
        facets: result.facets || {},
        // The match tools: kept from the first results (how many read), and
        // which ones the plan doesn't have
        ...('matchFiltered' in result && result.matchFiltered
          ? { matchFiltered: result.matchFiltered }
          : {}),
        ...(matchFiltersLocked.length ? { matchFiltersLocked } : {}),
        ...(hiringPriorities.length ? { hiringPriorities } : {}),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get current employer's company profile
 */
export const getMyCompany = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const profile = await employerService.getProfile(req.user.id);

    res.status(200).json({
      status: 'success',
      data: profile,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /employers/me/preview — the company's page as candidates see it
 * (Company profile → Preview as candidate): the public page's own data,
 * fresh, whether or not the page is public just now.
 */
export const getMyCompanyPreview = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { getCompanyPreview } = await import('../services/public-companies.service');
    res.status(200).json({ status: 'success', data: await getCompanyPreview(req.user.id) });
  } catch (error) {
    next(error);
  }
};

/** GET /employers/me/preview/jobs — the preview's Jobs tab (the public tab's filters). */
export const getMyCompanyPreviewJobs = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const q = req.query;
    const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
    const count = (v: unknown) => {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined;
    };
    const { getCompanyPreviewJobs } = await import('../services/public-companies.service');
    const data = await getCompanyPreviewJobs(req.user.id, {
      jobType: text(q.jobType),
      workMode: text(q.workMode),
      location: text(q.location),
      experienceLevel: text(q.experienceLevel),
      department: text(q.department),
      page: count(q.page),
      limit: count(q.limit),
    });
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};

/**
 * Get public company profile by company ID (no auth required)
 */
export const getPublicCompany = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const profile = await employerService.getPublicProfile(id);

    res.status(200).json({
      status: 'success',
      data: profile,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Update company profile
 */
export const updateMyCompany = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    // The employer's own save: the company must have an account type (as onboarding asks)
    const profile = await employerService.updateProfile(req.user.id, req.body, {
      requireAccountType: true,
    });

    res.status(200).json({
      status: 'success',
      data: profile,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Upload Company Logo
 */
export const uploadLogo = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    if (!req.file) {
      throw new AppError('No file uploaded', 400);
    }

    const profile = await employerService.uploadLogo(req.user.id, req.file);

    res.status(200).json({
      status: 'success',
      message: 'Company logo uploaded successfully',
      data: {
        logo: profile.logo,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Remove Company Logo
 */
export const removeLogo = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    await employerService.removeLogo(req.user.id);

    res.status(200).json({
      status: 'success',
      message: 'Company logo removed successfully',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Upload Cover Image
 */
export const uploadCoverImage = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    if (!req.file) {
      throw new AppError('Cover image file required', 400);
    }

    const coverImage = await employerService.uploadCoverImage(req.user.id, req.file);

    res.status(200).json({
      status: 'success',
      message: 'Cover image uploaded successfully',
      data: { coverImage },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Remove Cover Image
 */
export const removeCoverImage = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    await employerService.removeCoverImage(req.user.id);

    res.status(200).json({
      status: 'success',
      message: 'Cover image removed successfully',
    });
  } catch (error) {
    next(error);
  }
};

// ── Office photos (12 Nov 2026): the company page's Gallery ──────────────

/** GET /employers/me/office-photos: the photos, and what an upload may be */
export const listOfficePhotos = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { listOfficePhotos: list } = await import('../services/company-office-photos.service');
    res.status(200).json({ status: 'success', data: await list(req.user.id) });
  } catch (error) {
    next(error);
  }
};

/** POST /employers/me/office-photos: one photo (multipart `photo`) with its caption and place */
export const addOfficePhoto = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { addOfficePhoto: add } = await import('../services/company-office-photos.service');
    const data = await add(req.user.id, req.file, {
      caption: req.body?.caption,
      location: req.body?.location,
    });
    res.status(201).json({ status: 'success', message: 'Photo added', data });
  } catch (error) {
    next(error);
  }
};

/** PATCH /employers/me/office-photos/:photoId: its caption or place */
export const updateOfficePhoto = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { updateOfficePhoto: update } = await import('../services/company-office-photos.service');
    const data = await update(req.user.id, req.params.photoId as string, {
      caption: req.body?.caption,
      location: req.body?.location,
    });
    res.status(200).json({ status: 'success', message: 'Photo updated', data });
  } catch (error) {
    next(error);
  }
};

/** PATCH /employers/me/office-photos/order: the photos in a new order */
export const reorderOfficePhotos = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { reorderOfficePhotos: reorder } =
      await import('../services/company-office-photos.service');
    const data = await reorder(req.user.id, req.body.ids as string[]);
    res.status(200).json({ status: 'success', message: 'Photos reordered', data });
  } catch (error) {
    next(error);
  }
};

/** DELETE /employers/me/office-photos/:photoId */
export const removeOfficePhoto = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { removeOfficePhoto: remove } = await import('../services/company-office-photos.service');
    const data = await remove(req.user.id, req.params.photoId as string);
    res.status(200).json({ status: 'success', message: 'Photo removed', data });
  } catch (error) {
    next(error);
  }
};

/**
 * Get Profile Views (who viewed my company profile)
 */
export const getProfileViews = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { profileViewService } = await import('../services/profile-view.service');
    const page = req.query.page ? Number(req.query.page) : 1;
    const limit = req.query.limit ? Number(req.query.limit) : 10;
    // The company page's views are recorded under its owner's account
    const { companyOwnerIdOf } = await import('../services/employer-context.service');
    const result = await profileViewService.getProfileViews(
      companyOwnerIdOf(req.employerContext ?? null, req.user.id),
      page,
      limit
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};

/**
 * Get Engagement Metrics
 */
export const getEngagementMetrics = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const data = await employerService.getEngagementMetrics(req.user.id);
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};

/**
 * Get Employer Dashboard Analytics
 */
export const getDashboard = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const analytics = await employerService.getDashboardAnalytics(req.user.id);
    res.status(200).json({ status: 'success', data: analytics });
  } catch (error) {
    next(error);
  }
};

/**
 * Get Employer Analytics (detailed, with date filtering)
 */
export const getAnalytics = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { startDate, endDate, groupBy } = req.query as Record<string, string>;
    const { employerAnalyticsService } = await import('../services/employer-analytics.service');
    const data = await employerAnalyticsService.getAnalytics(req.user.id, {
      startDate,
      endDate,
      groupBy: groupBy as 'day' | 'week' | 'month',
    });
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};

/**
 * Export Employer Analytics as CSV
 */
export const exportAnalytics = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { startDate, endDate } = req.query as Record<string, string>;
    const { employerAnalyticsService } = await import('../services/employer-analytics.service');
    const csv = await employerAnalyticsService.exportAnalyticsCsv(req.user.id, {
      startDate,
      endDate,
    });
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="employer-analytics.csv"');
    res.send(csv);
  } catch (error) {
    next(error);
  }
};

/**
 * Get Company Profile Completeness
 */
export const getProfileCompleteness = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const completeness = await employerService.getProfileCompleteness(req.user.id);
    res.status(200).json({ status: 'success', data: completeness });
  } catch (error) {
    next(error);
  }
};

/**
 * Of the candidates picked for an export, the ones the employer may open
 * (candidate-visibility.ts); a 404 when none are left.
 */
async function openCandidateIds(employerUserId: string, ids: string[]): Promise<string[]> {
  const { candidatesOpenTo } = await import('../services/candidate-visibility');
  const open = await candidatesOpenTo(employerUserId, ids);
  const kept = ids.filter((id) => open.has(id));
  if (kept.length === 0) {
    throw new AppError('None of these candidates can be exported.', 404, 'CANDIDATES_NOT_FOUND');
  }
  return kept;
}

/**
 * Bulk Export Candidates (CSV/Excel)
 */
export const bulkExportCandidates = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);

    const { candidateIds, format = 'xlsx' } = req.body;

    if (!candidateIds || !Array.isArray(candidateIds) || candidateIds.length === 0) {
      throw new AppError('candidateIds array is required', 400, 'INVALID_INPUT');
    }

    if (candidateIds.length > 1000) {
      throw new AppError('Maximum 1000 candidates per export', 400, 'LIMIT_EXCEEDED');
    }

    if (!['csv', 'xlsx'].includes(format)) {
      throw new AppError('Format must be csv or xlsx', 400, 'INVALID_FORMAT');
    }

    // Only candidates the employer may open: not ones kept away from it
    // (deactivated, suspended or hiding from its company) unless they
    // applied to one of its jobs (candidate-visibility.ts)
    const exportable = await openCandidateIds(req.user.id, candidateIds);

    // Queue the export job
    const { addDataExportJob } = await import('../jobs/data-export.queue');
    const job = await addDataExportJob({
      userId: req.user.id,
      exportType: 'CANDIDATE_EXPORT',
      format,
      candidateIds: exportable,
      requesterRole: req.user.role,
    });

    res.status(202).json({
      status: 'success',
      message: 'Export queued successfully. You will receive an email when ready.',
      data: { jobId: job.id },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Bulk Export Resumes as ZIP
 */
export const bulkExportResumes = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);

    const { candidateIds } = req.body;

    if (!candidateIds || !Array.isArray(candidateIds) || candidateIds.length === 0) {
      throw new AppError('candidateIds array is required', 400, 'INVALID_INPUT');
    }

    if (candidateIds.length > 100) {
      throw new AppError('Maximum 100 candidates per resume export', 400, 'LIMIT_EXCEEDED');
    }
    // Only candidates the employer may open (see bulkExportCandidates)
    const exportable = await openCandidateIds(req.user.id, candidateIds);

    // Resume access follows the CONTACT PAYWALL — resumes embed the
    // candidate's phone/email, so each candidate must be an applicant of
    // this employer, unlocked via CV_UNLOCK, or covered by an
    // unlimited-unlock plan. (The old check also accepted free saves, and
    // its saved lookup compared employerId against the company id while
    // saves store the user id — a dead branch.)
    // An anonymous candidate's resume names them: only once they accept a
    // request to connect (anonymous-profile.service.ts)
    const { identityHiddenFrom } = await import('../services/anonymous-profile.service');
    const anonymous = await identityHiddenFrom(req.user.id, exportable);
    if (anonymous.size > 0) {
      throw new AppError(
        `${anonymous.size} of these candidates are anonymous. Ask them to connect first: once they accept, you can export their resumes.`,
        409,
        'ANONYMOUS_CANDIDATE'
      );
    }
    const { getContactVisibilitySet } = await import('../services/cv-unlock.service');
    const { all, visible } = await getContactVisibilitySet(req.user.id, exportable);
    const unauthorizedIds = all ? [] : exportable.filter((id: string) => !visible.has(id));
    if (unauthorizedIds.length > 0) {
      throw new AppError(
        `Unlock ${unauthorizedIds.length} candidate(s) before exporting their resumes — resumes contain contact details.`,
        403,
        'UNAUTHORIZED_CANDIDATES'
      );
    }

    // Queue the resume export job
    const { addDataExportJob } = await import('../jobs/data-export.queue');
    const job = await addDataExportJob({
      userId: req.user.id,
      exportType: 'RESUME_EXPORT',
      candidateIds: exportable,
    });

    res.status(202).json({
      status: 'success',
      message: 'Resume export queued. You will receive an email with a download link when ready.',
      data: { jobId: job.id },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get match score between a candidate and job (13-dimension scoring)
 */
export const getCandidateMatchScore = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);

    const candidateId = req.params.candidateId as string;
    const jobId = req.params.jobId as string;

    if (!candidateId || !jobId) {
      throw new AppError('candidateId and jobId are required', 400, 'INVALID_INPUT');
    }

    // The match reads the candidate's places and expected pay: only for one
    // of the company's own jobs and a candidate the employer may open (staff
    // excepted). Before, any job and any candidate id answered.
    if (req.user.role === 'EMPLOYER') {
      const { default: prisma } = await import('../config/prisma');
      const { companyAccessWhere } = await import('../services/employer-context.service');
      const own = await prisma.jobPost.findFirst({
        where: { id: jobId, company: companyAccessWhere(req.user.id) },
        select: { id: true },
      });
      if (!own) throw new AppError('Job not found', 404, 'JOB_NOT_FOUND');
      const { assertCandidateOpenTo } = await import('../services/candidate-visibility');
      await assertCandidateOpenTo(req.user.id, candidateId);
    }

    const { matchingService } = await import('../services/matching.service');
    const matchScore = await matchingService.calculateCandidateJobMatchScore(candidateId, jobId);

    res.json({
      status: 'success',
      data: matchScore,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Candidates like this one (Elasticsearch "more like this"). Part of the CV
 * database, so the route checks its plan, and sent like search results
 * (9 Nov 2026): what a card shows, contacts through the paywall, live
 * accounts only, never a candidate hiding from the company, nor (11 Nov) one
 * whose profile is private or whose resume search is off
 * (candidate-visibility.ts). Before, it sent the raw index documents,
 * contacts included, to any employer.
 */
export const getSimilarCandidates = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);

    const { candidateId } = req.params;
    const limit = Math.min(Number(req.query.limit) || 5, 10);

    if (!candidateId) {
      throw new AppError('candidateId is required', 400, 'INVALID_INPUT');
    }

    const { searchAs } = await import('../config/elasticsearch');
    const { ELASTIC_INDICES } = await import('../constants');
    const { blocksCompanyQuery } = await import('../utils/blocked-companies');
    const { default: prisma } = await import('../config/prisma');
    const visibility = await import('../services/candidate-visibility');

    const companyName = await visibility.companyNameFor(req.user.id);
    const keptAway = blocksCompanyQuery(companyName);

    const result = await searchAs('Similar candidates').search({
      index: ELASTIC_INDICES.CANDIDATES,
      size: limit,
      _source: false,
      query: {
        bool: {
          must: [
            {
              more_like_this: {
                fields: [
                  'skills',
                  'currentRole',
                  'headline',
                  'currentIndustry',
                  'currentLocation',
                  'currentCompany',
                ],
                like: [
                  {
                    _index: ELASTIC_INDICES.CANDIDATES,
                    _id: candidateId,
                  },
                ],
                min_term_freq: 1,
                max_query_terms: 25,
                min_doc_freq: 1,
              },
            },
          ],
          // Nor anyone private or with the resume search off
          must_not: [{ term: { searchable: false } }, ...(keptAway ? [keptAway] : [])],
        },
      },
    });

    // The index's order, the database's current rows
    const ids: string[] = result.hits.hits.map((hit: any) => hit._id);
    const rank = new Map(ids.map((id, i) => [id, i]));
    const rows = ids.length
      ? await prisma.candidateProfile.findMany({
          where: { id: { in: ids }, ...visibility.DISCOVERABLE_CANDIDATE },
          select: visibility.CANDIDATE_CARD_SELECT,
        })
      : [];
    const shown = (
      await visibility.withoutHiddenCandidates(req.user.id, rows, (r) => r.userId, companyName)
    ).sort((x, y) => (rank.get(x.id) ?? 0) - (rank.get(y.id) ?? 0));
    // Search results, as the search uses them (search-metering.ts)
    const { meterCandidateResults } = await import('../services/search-metering');
    const metered = await meterCandidateResults(
      req.user.id,
      shown,
      (r) => r.userId,
      (n) => `Similar candidates — ${n} new result(s) charged`
    );
    // Anonymous candidates the employer may not see: the stand-in (anonymous-profile.service.ts)
    const { withIdentityMask } = await import('../services/anonymous-profile.service');
    const candidates = await withIdentityMask(
      req.user.id,
      (await visibility.withContactPaywall(req.user.id, metered)).map(visibility.toCandidateCard)
    );
    // Each one's best match among the company's live jobs, and the job, as on
    // search results (matching/engine.ts, 20 Nov 2026). Best-effort
    const { bestJobMatches } = await import('../matching/engine');
    const best = await bestJobMatches(
      req.user.id,
      candidates.map((c) => String(c.id))
    ).catch(() => null);
    const data = best
      ? candidates.map((c) => {
          const found = best.get(String(c.id));
          return found ? { ...c, match: found.match, matchedJob: found.job } : c;
        })
      : candidates;

    res.json({
      status: 'success',
      data,
    });
  } catch (error) {
    next(error);
  }
};
