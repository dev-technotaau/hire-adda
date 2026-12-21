import type { Request, Response, NextFunction } from 'express';
import path from 'path';
import { Role } from '@prisma/client';
import { candidateService } from '../services/candidate.service';
import { candidateAnalyticsService } from '../services/candidate-analytics.service';
import { AppError } from '../middleware/error';
import { assertPermission, hasPermission } from '../middleware/require-permission';
import { startResumeFlow } from '../jobs/resume-flow';
import {
  finishResumeParse,
  getResumeParseQuota as getResumeParseQuotaForUser,
  reserveResumeParse,
} from '../services/resume-parse-quota.service';
import prisma from '../config/prisma';

/**
 * Get current user's candidate profile
 */
export const getMyProfile = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const profile = await candidateService.getProfile(req.user.id);

    res.status(200).json({
      status: 'success',
      data: profile,
    });
  } catch (error) {
    // If profile doesn't exist yet, return empty object or specific message?
    // Service throws 404 if not found.
    // For /me endpoint, it might be better to return null or create one?
    // For now, let's bubble up the 404 from service.
    next(error);
  }
};

/**
 * Update candidate profile
 */
export const updateMyProfile = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const profile = await candidateService.updateProfile(req.user.id, req.body);

    res.status(200).json({
      status: 'success',
      data: profile,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Upload Resume
 */
export const uploadResume = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    if (!req.file) {
      throw new AppError('No file uploaded', 400);
    }

    const profile = await candidateService.uploadResume(req.user.id, req.file);

    res.status(200).json({
      status: 'success',
      message: 'Resume uploaded successfully',
      data: {
        resume: profile.resume,
        resumeOriginalName: profile.resumeOriginalName,
        resumeSize: profile.resumeSize,
        resumeMimeType: profile.resumeMimeType,
        resumeUploadedAt: profile.resumeUploadedAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Upload Profile Image/Avatar
 */
export const uploadAvatar = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    if (!req.file) {
      throw new AppError('No file uploaded', 400);
    }

    const profile = await candidateService.uploadProfileImage(req.user.id, req.file);

    res.status(200).json({
      status: 'success',
      message: 'Avatar uploaded successfully',
      data: {
        profileImage: profile.profileImage,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Remove Profile Image/Avatar
 */
export const removeAvatar = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    await candidateService.removeProfileImage(req.user.id);

    res.status(200).json({
      status: 'success',
      message: 'Avatar removed successfully',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Delete Resume (uploaded and/or generated)
 */
export const deleteResume = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    // Optional query param to specify which resume to delete: uploaded, generated, or both (default)
    const resumeType = (req.query.type as 'uploaded' | 'generated' | 'both') || 'both';

    if (!['uploaded', 'generated', 'both'].includes(resumeType)) {
      throw new AppError('Invalid resume type. Must be: uploaded, generated, or both', 400);
    }

    await candidateService.deleteResume(req.user.id, resumeType);

    res.status(200).json({
      status: 'success',
      message: 'Resume deleted successfully',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get Profile Completeness (Candidate)
 */
/** The cards for the candidate's career stage (services/stage-insights.service.ts). */
export const getStageInsights = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { stageInsights } = await import('../services/stage-insights.service');
    const data = await stageInsights(req.user.id);
    if (!data) throw new AppError('Candidate profile not found', 404);
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};

/** What their menus show besides the links everyone has (candidate-menu.service.ts). */
export const getMenu = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { candidateMenu } = await import('../services/candidate-menu.service');
    res.status(200).json({ status: 'success', data: await candidateMenu(req.user.id) });
  } catch (error) {
    next(error);
  }
};

/** First-job interview prep (FP4): their family's and the HR round's questions, and an intro draft. */
export const getInterviewPrep = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { interviewPrep } = await import('../services/career-content.service');
    const family = typeof req.query.family === 'string' ? req.query.family.slice(0, 40) : null;
    res.status(200).json({ status: 'success', data: await interviewPrep(req.user.id, family) });
  } catch (error) {
    next(error);
  }
};

/** A project brief for each skill asked (FP2): ?skills=SQL,Excel; null without the toolkit. */
export const getProjectBriefs = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { projectBriefsFor } = await import('../services/career-content.service');
    const skills =
      typeof req.query.skills === 'string'
        ? req.query.skills
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 20)
        : [];
    res.status(200).json({ status: 'success', data: await projectBriefsFor(req.user.id, skills) });
  } catch (error) {
    next(error);
  }
};

/** Pay for the candidate's role and level (services/pay-insights.service.ts). */
export const getPayInsights = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { payInsights } = await import('../services/pay-insights.service');
    const data = await payInsights(req.user.id);
    if (!data) throw new AppError('Candidate profile not found', 404);
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};

export const getProfileCompleteness = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    // Version 2 (27 Nov 2026): read, and the stored copy put right if it
    // drifted (it never touches the profile's updatedAt)
    const { refreshProfileCompleteness } = await import('../services/profile-completeness');
    const completeness = await refreshProfileCompleteness(req.user.id);
    res.status(200).json({ status: 'success', data: completeness });
  } catch (error) {
    next(error);
  }
};

/**
 * Get Candidate Dashboard
 */
export const getDashboard = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const dashboard = await candidateService.getCandidateDashboard(req.user.id);
    res.status(200).json({ status: 'success', data: dashboard });
  } catch (error) {
    next(error);
  }
};

/**
 * List available resume templates (free + premium). Frontend picker uses
 * this to render the gallery and decide which cards are locked behind the
 * `feature.candidate_ai_resume_premium` upsell.
 */
export const listResumeTemplates = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { resumeGenerator } = await import('../services/resume-generator.service');
    const templates = resumeGenerator.listTemplates();
    res.status(200).json({ status: 'success', data: templates });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /candidates/me/resume/readiness: the resume checkup (resume-checkup.ts)
 * in the candidate's default design, the one the profile page's Generate
 * uses: what the resume has, what it can't be made without, and what would
 * make it stronger.
 */
export const getResumeReadiness = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const userId = req.user.id;
    const [{ loadInputs }, { resumeCheckup }, { normalizeDesign }] = await Promise.all([
      import('../services/resume-builder.service'),
      import('../services/resume-checkup'),
      import('../services/resume-design'),
    ]);
    const [inputs, saved] = await Promise.all([
      loadInputs(userId),
      // Read only: a candidate who never opened the builder has no design yet
      // (the template's defaults: nothing hidden)
      prisma.resumeDesign.findFirst({
        where: { userId, isDefault: true },
        select: { settings: true },
      }),
    ]);
    const design = saved ? normalizeDesign(saved.settings) : null;
    res.status(200).json({ status: 'success', data: resumeCheckup(inputs, design) });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /candidates/me/resume/templates/previews
 * Every template with the made-up candidate, for the gallery's cards: the
 * HTML, or for a candidate without Premium a small picture of each Premium
 * template (its HTML is the template itself: services/resume-raster.ts).
 * Not counted as a preview opened (the cards load with the page).
 */
export const getResumeTemplatePreviews = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { resumeGenerator } = await import('../services/resume-generator.service');
    const premium = await resumeGenerator.hasPremium(req.user.id);
    const previews: Record<string, unknown> = {};
    for (const t of resumeGenerator.listTemplates()) {
      previews[t.id] = await resumeGenerator.sample(t.id, { premium, size: 'card' });
    }
    res.setHeader('Cache-Control', 'private, max-age=600');
    res.status(200).json({ status: 'success', data: previews });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /candidates/me/resume/templates/:templateId/preview
 * One template with the made-up candidate (never their own data), opened to
 * look at before choosing: counted for the resume insights page.
 */
export const getResumeTemplatePreview = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const userId = req.user.id;
    const { resumeGenerator } = await import('../services/resume-generator.service');
    const { getResumeTemplate } = await import('../config/resume-templates');
    const asked = String(req.params.templateId ?? '').toLowerCase();
    const template = getResumeTemplate(asked);
    if (template.id !== asked) throw new AppError('No such resume template', 404, 'NOT_FOUND');
    const premium = await resumeGenerator.hasPremium(userId);
    // A picture of a Premium template for a candidate without Premium
    const sample = await resumeGenerator.sample(template.id, { premium, size: 'full' });
    const { recordPreviewOpened } = await import('../services/resume-insights.service');
    void recordPreviewOpened(userId, template.id, premium).catch(() => undefined);
    res.status(200).json({ status: 'success', data: { template, ...sample } });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /candidates/me/resume/use-generated { designId? }: a generated PDF as
 * the profile resume, the one employers and new applications get: the PDF of
 * the version named (each version keeps its own since 26 Nov 2026), else the
 * latest generated one.
 */
export const useGeneratedResume = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const asked = (req.body as { designId?: unknown } | undefined)?.designId;
    const designId = typeof asked === 'string' && asked ? asked : null;

    const profile = await prisma.candidateProfile.findUnique({ where: { userId: req.user.id } });
    let url = profile?.generatedResumeUrl ?? null;
    if (designId) {
      const version = await prisma.resumeDesign.findFirst({
        where: { id: designId, userId: req.user.id },
        select: { generatedUrl: true },
      });
      if (!version) throw new AppError('Resume design not found', 404, 'NOT_FOUND');
      url = version.generatedUrl;
    }
    if (!profile || !url) {
      throw new AppError('No generated resume found: make a PDF first', 400, 'NO_GENERATED_RESUME');
    }

    await prisma.candidateProfile.update({
      where: { userId: req.user.id },
      data: {
        resume: url,
        resumeOriginalName: 'Generated Resume.pdf',
        resumeSize: null,
        resumeMimeType: 'application/pdf',
        resumeUploadedAt: new Date(),
      },
    });
    const { refreshProfileCompletenessLater } = await import('../services/profile-completeness');
    refreshProfileCompletenessLater(req.user.id);

    // The resume it replaces goes, unless something still holds it: an
    // application sent with it, or a version (its PDF stays in the list)
    if (profile.resume && profile.resume !== url) {
      const { deleteResumeFileUnlessSent } = await import('../services/resume-file-retention');
      void deleteResumeFileUnlessSent(profile.id, profile.resume);
    }

    // Counted for the resume insights page, with the template it was made in
    const { recordResumeEvent, lastGeneratedTemplate } =
      await import('../services/resume-insights.service');
    const userId = req.user.id;
    void lastGeneratedTemplate(userId)
      .then((templateId) => recordResumeEvent({ userId, action: 'USE_GENERATED', templateId }))
      .catch(() => undefined);

    res.status(200).json({
      status: 'success',
      message: 'Generated resume set as profile resume',
      data: { resume: url },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get Candidate Public Profile (Employer viewing candidate)
 */
export const getCandidateProfile = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const candidateUserId = req.params.id as string;

    // Reading a candidate's record is `users.candidates.profile.view`; seeing
    // their phone/email is the separate, `sensitive` `.contact` key — the same
    // split already applied to employers (`users.employers.company.contact`)
    // and to the resume download two handlers below. Previously BOTH came free
    // with the ADMIN role, so a help-desk admin could harvest the contact
    // details of every candidate on the platform.
    const isAdmin = req.user.role === Role.ADMIN;
    if (isAdmin) await assertPermission(req, 'users.candidates.profile.view');

    const profile = await candidateService.getCandidatePublicProfile(candidateUserId, {
      id: req.user.id,
      role: req.user.role,
      privileged: isAdmin
        ? await hasPermission(req, 'users.candidates.profile.contact')
        : undefined,
    });

    // Track profile view
    try {
      const { profileViewService } = await import('../services/profile-view.service');
      await profileViewService.trackView(req.user.id, candidateUserId, 'CANDIDATE_PROFILE');
    } catch {
      /* non-critical */
    }

    res.status(200).json({ status: 'success', data: profile });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /candidates/me/employer-view?contact=locked|visible — the candidate's
 * own profile as an employer's page shows it: with the contact locked (an
 * employer in the CV database) or visible (one who unlocked it, or one they
 * applied to). Counts no profile view.
 */
export const getEmployerViewPreview = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const data = await candidateService.getEmployerViewPreview(req.user.id, {
      contactUnlocked: req.query.contact === 'visible',
    });
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};

/**
 * Get Profile Views (who viewed my profile)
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
    const result = await profileViewService.getProfileViews(req.user.id, page, limit);
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};

/**
 * Search Candidates (Employer only)
 */
export const searchCandidates = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // ── The CV database is a PERMISSION, not a role ──
    // This route admits EMPLOYER and ADMIN. For an employer it is metered and
    // paywalled by their plan; for an ADMIN the service skipped both
    // (`isPrivilegedSearcher`), so role alone let ANY admin — including one
    // holding zero grants — page through every candidate on the platform.
    // Same key the admin user-detail payload already uses for the candidate
    // profile block, so the two surfaces agree. SUPER_ADMIN short-circuits
    // inside `assertPermission`; EMPLOYER never enters this branch.
    if (req.user?.role === Role.ADMIN) {
      await assertPermission(req, 'users.candidates.profile.view');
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
      // Skills — operator-aware parse (`,` AND, `|` OR, `!` NOT). When no
      // operators are present the comma-separated array path stays
      // backwards-compatible with the legacy URL grammar.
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
      // Career stage (27 Nov 2026): freshers or experienced, final-year students,
      // the year they graduate
      careerStage:
        q.careerStage === 'FRESHER' || q.careerStage === 'EXPERIENCED' ? q.careerStage : undefined,
      studying: q.studying === 'true' ? true : undefined,
      graduationYearFrom: /^\d{4}$/.test(String(q.graduationYearMin ?? ''))
        ? Number(q.graduationYearMin)
        : undefined,
      graduationYearTo: /^\d{4}$/.test(String(q.graduationYearMax ?? ''))
        ? Number(q.graduationYearMax)
        : undefined,
      latitude: q.latitude ? Number(q.latitude) : undefined,
      longitude: q.longitude ? Number(q.longitude) : undefined,
      radiusKm: q.radiusKm ? Number(q.radiusKm) : undefined,
      sortBy: typeof q.sortBy === 'string' ? (q.sortBy as any) : undefined,
      page: q.page ? Number(q.page) : 1,
      limit: q.limit ? Number(q.limit) : 10,
    };

    const result = await candidateService.searchCandidates(
      filters.keyword || '',
      filters,
      req.user?.id,
      req.user?.role,
      { correct: true }
    );

    const total = result.pagination?.total ?? result.candidates.length;
    const pg = result.pagination ?? { total, page: 1, limit: total || 10, pages: 1 };

    res.status(200).json({
      status: 'success',
      data: {
        items: result.candidates,
        total: pg.total,
        page: pg.page,
        limit: pg.limit,
        totalPages: pg.pages,
        hasMore: pg.page < pg.pages,
        // "Showing results for…": the words as corrected or loosened
        ...('search' in result && result.search ? { search: result.search } : {}),
        // Found nothing: what the words find with none of the filters (search insights)
        ...('wordsAlone' in result && typeof result.wordsAlone === 'number'
          ? { wordsAlone: result.wordsAlone }
          : {}),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/candidates/me/resume/parse
 * Trigger AI parsing of the current resume. Takes one parse from the monthly
 * quota (resume-parse-quota.service); a parse that fails gives it back.
 */
export const triggerResumeParse = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const profile = await prisma.candidateProfile.findUnique({
      where: { userId: req.user.id },
      select: { id: true, resume: true, resumeOriginalName: true },
    });

    if (!profile?.resume) {
      throw new AppError('No resume uploaded. Please upload a resume first.', 400, 'NO_RESUME');
    }

    const mimeType = profile.resumeOriginalName?.endsWith('.docx')
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : profile.resumeOriginalName?.endsWith('.doc')
        ? 'application/msword'
        : 'application/pdf';

    const { usageId, startedAt, quota } = await reserveResumeParse(req.user.id, { mimeType });

    let flowJobId: string;
    try {
      flowJobId = await startResumeFlow(req.user.id, profile.id, profile.resume, mimeType, usageId);
    } catch (error) {
      // Never queued, so it mustn't use up the month's allowance.
      await finishResumeParse(usageId, 'FAILED', { error: 'The parse could not be queued' });
      throw error;
    }

    res.status(202).json({
      status: 'success',
      message: 'Resume parsing started. You will be notified when complete.',
      // startedAt lets the client tell this parse's result from an earlier one.
      data: { flowJobId, startedAt, quota },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/candidates/me/resume/parse-quota
 * This month's AI resume-parse allowance: limit, used, remaining, reset time.
 */
export const getResumeParseQuota = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }
    const quota = await getResumeParseQuotaForUser(req.user.id);
    res.status(200).json({ status: 'success', data: quota });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/candidates/me/analytics
 * Get candidate analytics & insights.
 */
export const getAnalytics = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { startDate, endDate, groupBy } = req.query as Record<string, string>;
    const data = await candidateAnalyticsService.getAnalytics(req.user.id, {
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
 * GET /api/v1/candidates/me/analytics/export
 * Export candidate analytics as CSV.
 */
export const exportAnalytics = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { startDate, endDate } = req.query as Record<string, string>;
    const csv = await candidateAnalyticsService.exportAnalyticsCsv(req.user.id, {
      startDate,
      endDate,
    });
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="analytics.csv"');
    res.send(csv);
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/candidates/me/resume/parsed
 * Get parsed resume data.
 */
export const getParsedResumeData = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const profile = await prisma.candidateProfile.findUnique({
      where: { userId: req.user.id },
      select: { parsedResumeData: true },
    });

    res.status(200).json({
      status: 'success',
      data: profile?.parsedResumeData || null,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * The resume a caller may have of a candidate (`:id`, a user or profile id),
 * and the application it came with (`?applicationId=`): the checks shared by
 * the link and the file below.
 */
async function resumeFor(req: Request): Promise<{
  candidateUserId: string;
  isSelf: boolean;
  applicationId: string | undefined;
  resumeUrl: string;
}> {
  if (!req.user) throw new AppError('Not authorized', 401);

  // Accept either User.id or CandidateProfile.id — pages link with both
  // forms, and a strict user-id comparison made valid downloads 403.
  const rawCandidateId = req.params.id as string;
  let candidateUserId = rawCandidateId;
  const candidateUser = await prisma.user.findFirst({
    where: { id: rawCandidateId, role: Role.CANDIDATE },
    select: { id: true },
  });
  if (!candidateUser) {
    const prof = await prisma.candidateProfile.findUnique({
      where: { id: rawCandidateId },
      select: { userId: true },
    });
    if (prof) candidateUserId = prof.userId;
  }
  const isSelf = req.user.id === candidateUserId;

  // If not self, must be EMPLOYER or ADMIN
  if (
    !isSelf &&
    req.user.role !== Role.EMPLOYER &&
    req.user.role !== Role.ADMIN &&
    req.user.role !== Role.SUPER_ADMIN
  ) {
    throw new AppError('Not authorized to access this resume', 403);
  }

  // For ADMINS, resume access is a granted permission rather than a
  // property of the role. A resume embeds the candidate's phone, email and
  // address, so `users.candidates.profile.resume` is marked `sensitive` in
  // the registry — it should not come free with any help-desk grant.
  // SUPER_ADMIN short-circuits inside `assertPermission`.
  if (!isSelf && req.user.role === Role.ADMIN) {
    await assertPermission(req, 'users.candidates.profile.resume');
  }

  // For employers, resume access follows the CONTACT PAYWALL — resumes
  // embed the candidate's phone/email, so the same visibility rule
  // applies: the candidate applied to one of your jobs, you spent a CV
  // unlock on them, or your plan has unlimited unlocks. Saving a
  // candidate is free and deliberately does NOT grant resume access.
  if (!isSelf && req.user.role === Role.EMPLOYER) {
    // Never a candidate kept away from this employer (deactivated,
    // suspended or hiding from its company), unless they applied to one
    // of its jobs (candidate-visibility.ts)
    const { assertCandidateOpenTo } = await import('../services/candidate-visibility');
    await assertCandidateOpenTo(req.user.id, candidateUserId);
    // An anonymous candidate's CV names them: only once they accept a
    // request to connect, or for an employer that could see them before
    // (anonymous-profile.service.ts; STAGE-FEATURES §9.4)
    const { assertIdentityOpen } = await import('../services/anonymous-profile.service');
    await assertIdentityOpen(req.user.id, candidateUserId);
    const { canViewContact } = await import('../services/cv-unlock.service');
    const allowed = await canViewContact(req.user.id, candidateUserId);
    if (!allowed) {
      throw new AppError(
        'Unlock this candidate (1 CV unlock) to download their resume.',
        403,
        'RESUME_LOCKED'
      );
    }
  }

  // Determine which resume URL to use — query param `snapshot` for application resume
  const applicationId = req.query.applicationId as string | undefined;
  let resumeUrl: string | null = null;

  if (applicationId) {
    // The resume sent with an application: one of this candidate's, and
    // for an employer one to its own company's job. (Before 9 Nov 2026 any
    // application id was taken, so someone else's resume could be fetched
    // through a candidate the caller could open.)
    const { companyAccessWhere } = await import('../services/employer-context.service');
    const application = await prisma.jobApplication.findFirst({
      where: {
        id: applicationId,
        candidate: { userId: candidateUserId },
        ...(req.user.role === Role.EMPLOYER
          ? { job: { company: companyAccessWhere(req.user.id) } }
          : {}),
      },
      select: { resumeSnapshot: true, candidate: { select: { resume: true } } },
    });
    if (!application) {
      throw new AppError('Application not found', 404, 'APPLICATION_NOT_FOUND');
    }
    resumeUrl = application.resumeSnapshot || application.candidate?.resume || null;
  } else {
    const profile = await prisma.candidateProfile.findFirst({
      where: { userId: candidateUserId },
      select: { resume: true },
    });
    resumeUrl = profile?.resume || null;
  }

  if (!resumeUrl) {
    throw new AppError('No resume found', 404);
  }
  return { candidateUserId, isSelf, applicationId, resumeUrl };
}

/**
 * GET /candidates/:id/resume: a link to the resume. Staff get a 5-minute
 * storage link; the candidate their own file route (/me/resume/file; the
 * resume sent with one of their applications, a storage link as for staff).
 * An employer gets the link to the file route
 * below (through the site's proxy), because every CV an employer takes out
 * carries their company's footer (cv-trace.service); the employer pages
 * fetch that route directly since 26 Nov 2026, so this answer only serves
 * a page still open from before.
 */
export const getResumeDownloadUrl = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { resumeUrl, applicationId, isSelf } = await resumeFor(req);

    // Their own profile resume: the file route, through the site's proxy, not
    // a storage link (R-D5, docs/r2-storage/PLAN.md: those are for staff)
    if (isSelf && !applicationId && req.user!.role === Role.CANDIDATE) {
      res.status(200).json({
        status: 'success',
        data: { url: '/api/proxy/candidates/me/resume/file' },
      });
      return;
    }

    if (req.user!.role === Role.EMPLOYER) {
      const qs = applicationId ? `?applicationId=${encodeURIComponent(applicationId)}` : '';
      res.status(200).json({
        status: 'success',
        data: {
          url: `/api/proxy/candidates/${encodeURIComponent(String(req.params.id))}/resume/file${qs}`,
        },
      });
      return;
    }

    // Extract R2 key and generate signed URL
    const { extractR2KeyFromUrl, getSignedDownloadUrl, r2ObjectMissing } =
      await import('../services/storage.service');
    const key = extractR2KeyFromUrl(resumeUrl);

    if (!key) {
      // Fallback: if URL is not R2 (e.g. Cloudinary legacy), redirect directly
      res.status(200).json({ status: 'success', data: { url: resumeUrl } });
      return;
    }

    // A file no longer in storage is said so, rather than handed out as a link
    // to nothing (19 Nov 2026: four of these went out for one candidate)
    if (await r2ObjectMissing(key)) {
      throw new AppError(
        applicationId
          ? 'The resume sent with this application is no longer available.'
          : "This candidate's resume is no longer available: they may have replaced it.",
        404,
        'RESUME_FILE_MISSING'
      );
    }

    const signedUrl = await getSignedDownloadUrl(key, 300); // 5 minutes
    res.status(200).json({ status: 'success', data: { url: signedUrl } });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /candidates/:id/resume/file (employers): the CV itself, with "Downloaded
 * via Hire Adda by <company> · <date> · Ref <reference>" at the foot of its
 * pages, recorded under that reference (cv-trace.service). Same checks as
 * the link above.
 */
export const getResumeFile = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    if (req.user.role !== Role.EMPLOYER) {
      throw new AppError('This download is for employers', 403, 'FORBIDDEN');
    }
    const { candidateUserId, applicationId, resumeUrl } = await resumeFor(req);
    const [{ handOutCv, companyOf }, candidate] = await Promise.all([
      import('../services/cv-trace.service'),
      prisma.user.findUnique({
        where: { id: candidateUserId },
        select: {
          firstName: true,
          lastName: true,
          candidateProfile: { select: { resumeOriginalName: true } },
        },
      }),
    ]);
    const file = await handOutCv({
      url: resumeUrl,
      company: await companyOf(req.user.id),
      userId: req.user.id,
      candidateUserId,
      candidateName:
        [candidate?.firstName, candidate?.lastName].filter(Boolean).join(' ') || 'Candidate',
      originalName: candidate?.candidateProfile?.resumeOriginalName ?? null,
      applicationId: applicationId ?? null,
      channel: 'dashboard',
    });
    res.setHeader('X-CV-Reference', file.reference);
    const { sendDocument } = await import('../utils/send-document');
    sendDocument(res, file);
  } catch (error) {
    next(error);
  }
};

/**
 * GET /candidates/me/resume/file: the candidate's own resume, through the API
 * (the file is kept private, docs/r2-storage/PLAN.md): the profile resume,
 * or with ?which=generated the latest generated PDF. Shown in place, or saved
 * with ?download=1.
 */
export const getMyResumeFile = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const profile = await prisma.candidateProfile.findUnique({
      where: { userId: req.user.id },
      select: {
        resume: true,
        resumeOriginalName: true,
        resumeMimeType: true,
        generatedResumeUrl: true,
        user: { select: { firstName: true, lastName: true } },
      },
    });
    const url = req.query.which === 'generated' ? profile?.generatedResumeUrl : profile?.resume;
    const { extractR2KeyFromUrl } = await import('../services/storage.service');
    const key = url ? extractR2KeyFromUrl(url) : null;
    if (!profile || !key) {
      throw new AppError('There is no resume on your profile.', 404, 'RESUME_NOT_FOUND');
    }
    // An upload keeps its own name and type; a generated PDF is named for them
    const uploaded = url !== profile.generatedResumeUrl;
    const named =
      [profile.user?.firstName, profile.user?.lastName]
        .filter(Boolean)
        .join('-')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'my';
    const { sendStoredFile } = await import('../utils/send-document');
    await sendStoredFile(
      res,
      uploaded
        ? {
            key,
            fileName: profile.resumeOriginalName || `resume${path.extname(key)}`,
            mimeType: profile.resumeMimeType,
          }
        : { key, fileName: `${named}-resume.pdf`, mimeType: 'application/pdf' },
      req.query.download === '1' ? 'attachment' : 'inline'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * GET /candidates/me/boost — read profile-boost status.
 * Returns eligibility (feature flag), pool size, days remaining,
 * whether a window is currently active, and (if so) its expiry.
 */
export const getMyBoostStatus = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const status = await candidateService.getBoostStatus(req.user.id);
    res.status(200).json({ status: 'success', data: status });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /candidates/me/boost/activate — spend N BOOST_DAYS (default 1)
 * and set/extend the active-until window by N × 24 hours.
 *
 * Body: `{ days?: number }` — integer in [1, daysRemaining]. The service
 * re-validates the value against the live pool so a tampered client
 * can't overdraw.
 */
export const activateMyBoost = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const rawDays = (req.body as { days?: unknown })?.days;
    const days =
      typeof rawDays === 'number'
        ? rawDays
        : typeof rawDays === 'string' && rawDays.trim() !== ''
          ? Number(rawDays)
          : undefined;
    const result = await candidateService.activateProfileBoost(
      req.user.id,
      { days },
      { ipAddress: req.ip, userAgent: req.get('user-agent') ?? undefined }
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};
