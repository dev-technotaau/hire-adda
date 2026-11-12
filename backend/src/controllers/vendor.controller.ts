import type { Request, Response, NextFunction } from 'express';
import type { VendorLeadStatus } from '@prisma/client';
import * as vendorService from '../services/vendor.service';
import { AppError, BadRequestError } from '../exceptions';
import { companyOwnerIdOf } from '../services/employer-context.service';
import { trackServerEvent } from '../tracking/ingest';

/**
 * Vendor Connect is the company's: its vendor profile, lead inbox, requests
 * and reviews live on the company's account (its owner's), whoever on the
 * team (vendors.manage) works them.
 */
const actingId = (req: Request): string =>
  companyOwnerIdOf(req.employerContext ?? null, req.user!.id);

/** A body list of strings, or undefined (anything else in it is dropped). */
const strings = (value: unknown): string[] | undefined =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string').slice(0, 50)
    : undefined;

// ── Vendor's own profile ──

export const getMyProfile = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const profile = await vendorService.getMyProfile(actingId(req));
    res.status(200).json({ status: 'success', data: profile });
  } catch (err) {
    next(err);
  }
};

export const upsertMyProfile = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const profile = await vendorService.createOrUpdateProfile(actingId(req), req.body);
    res.status(200).json({ status: 'success', data: profile });
  } catch (err) {
    next(err);
  }
};

export const uploadLogo = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    if (!req.file) throw new AppError('No file uploaded', 400);
    const profile = await vendorService.uploadLogo(actingId(req), req.file);
    res.status(200).json({ status: 'success', data: { logo: profile.logo } });
  } catch (err) {
    next(err);
  }
};

export const setPublicFlag = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const isPublic = Boolean(req.body?.isPublic);
    const profile = await vendorService.setPublicFlag(actingId(req), isPublic);
    res.status(200).json({ status: 'success', data: profile });
  } catch (err) {
    next(err);
  }
};

// ── Vendor lead inbox ──

export const listMyLeads = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const status = req.query.status as VendorLeadStatus | undefined;
    const page = req.query.page ? Number(req.query.page) : 1;
    const limit = req.query.limit ? Number(req.query.limit) : 20;
    const result = await vendorService.listMyLeads(actingId(req), { status, page, limit });
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

// ── Employer-side: requests this employer sent to vendors ──

export const listSentLeads = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const statusRaw = String(req.query.status ?? '').toUpperCase();
    const status = ['PENDING', 'RESPONDED', 'ACCEPTED', 'DECLINED', 'EXPIRED'].includes(statusRaw)
      ? (statusRaw as VendorLeadStatus)
      : undefined;
    const result = await vendorService.listSentLeads(actingId(req), {
      status,
      page: req.query.page ? Number(req.query.page) : 1,
      limit: req.query.limit ? Number(req.query.limit) : 20,
    });
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

/** "Did you hire through them?" — the employer's answer for an accepted request. */
export const recordHireOutcome = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const answer = String(req.body?.answer ?? '').toUpperCase();
    if (!['HIRED', 'NOT_HIRED', 'NOT_YET'].includes(answer)) {
      throw new BadRequestError('answer must be HIRED, NOT_HIRED or NOT_YET');
    }
    const result = await vendorService.recordHireOutcome({
      employerUserId: actingId(req),
      actorUserId: req.user.id,
      leadId: String(req.params.id ?? ''),
      answer: answer as vendorService.HireAnswer,
    });
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

// ── Vendor job board — other employers' postings with contact details ──

export const listJobBoard = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const engagementRaw = String(req.query.engagement ?? '');
    const engagement = ['new', 'contacted', 'saved'].includes(engagementRaw)
      ? (engagementRaw as 'new' | 'contacted' | 'saved')
      : 'all';
    const sortRaw = String(req.query.sortBy ?? '');
    const sortBy = ['newest', 'salary'].includes(sortRaw)
      ? (sortRaw as 'newest' | 'salary')
      : 'relevance';
    const result = await vendorService.listJobBoard({
      userId: actingId(req),
      keyword: req.query.keyword as string | undefined,
      location: req.query.location as string | undefined,
      industry: req.query.industry as string | undefined,
      type: req.query.type as string | undefined,
      workMode: req.query.workMode as string | undefined,
      experienceLevel: req.query.experienceLevel as string | undefined,
      salaryMin: req.query.salaryMin ? Number(req.query.salaryMin) : undefined,
      urgentOnly: req.query.urgentOnly === 'true',
      walkInOnly: req.query.walkInOnly === 'true',
      engagement,
      sortBy,
      page: req.query.page ? Number(req.query.page) : 1,
      limit: req.query.limit ? Number(req.query.limit) : 20,
    });
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

export const revealJobContact = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const jobId = String(req.params.jobId ?? '');
    if (!jobId) throw new BadRequestError('jobId is required');
    const result = await vendorService.revealJobContact({
      userId: actingId(req),
      jobPostId: jobId,
      ipAddress: req.ip,
      userAgent: req.get('user-agent') ?? undefined,
    });
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

export const saveJob = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const jobId = String(req.params.jobId ?? '');
    if (!jobId) throw new BadRequestError('jobId is required');
    const result = await vendorService.saveJobToBoard(actingId(req), jobId);
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

export const unsaveJob = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const jobId = String(req.params.jobId ?? '');
    if (!jobId) throw new BadRequestError('jobId is required');
    const result = await vendorService.unsaveJobFromBoard(actingId(req), jobId);
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

export const respondToLead = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const leadId = String(req.params.id ?? '');
    const status = String(req.body?.status ?? '').toUpperCase();
    if (!['RESPONDED', 'ACCEPTED', 'DECLINED'].includes(status)) {
      throw new BadRequestError('status must be RESPONDED, ACCEPTED, or DECLINED');
    }
    const lead = await vendorService.respondToLead({
      userId: actingId(req),
      leadId,
      status: status as 'RESPONDED' | 'ACCEPTED' | 'DECLINED',
      responseText: req.body?.responseText,
    });
    res.status(200).json({ status: 'success', data: lead });
  } catch (err) {
    next(err);
  }
};

// ── Public directory ──

export const listPublic = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await vendorService.listPublicVendors({
      service: req.query.service as string | undefined,
      location: req.query.location as string | undefined,
      industry: req.query.industry as string | undefined,
      query: req.query.q as string | undefined,
      page: req.query.page ? Number(req.query.page) : 1,
      limit: req.query.limit ? Number(req.query.limit) : 20,
    });
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

export const getPublicBySlug = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const slug = String(req.params.slug ?? '');
    const vendor = await vendorService.getPublicVendorBySlug(slug);
    res.status(200).json({ status: 'success', data: vendor });
  } catch (err) {
    next(err);
  }
};

// ── Reviews ──

export const listReviews = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const slug = String(req.params.slug ?? '');
    const page = req.query.page ? Number(req.query.page) : 1;
    const limit = req.query.limit ? Number(req.query.limit) : 20;
    const result = await vendorService.listReviewsForSlug(slug, page, limit);
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

export const upsertReview = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const slug = String(req.params.slug ?? '');
    const rating = Number(req.body?.rating);
    if (!Number.isFinite(rating)) {
      throw new BadRequestError('rating is required');
    }
    const review = await vendorService.createReview({
      reviewerUserId: actingId(req),
      vendorSlug: slug,
      rating,
      text: typeof req.body?.text === 'string' ? req.body.text : undefined,
    });
    res.status(200).json({ status: 'success', data: review });
  } catch (err) {
    next(err);
  }
};

// ── Employer sends a lead ──

export const matchAndSend = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const result = await vendorService.matchAndSendLead({
      employerUserId: actingId(req),
      requirementText: req.body?.requirementText ?? '',
      contactEmail: req.body?.contactEmail ?? req.user.email ?? '',
      contactPhone: req.body?.contactPhone,
      jobPostId: req.body?.jobPostId,
      services: strings(req.body?.services),
      industries: strings(req.body?.industries),
      locations: strings(req.body?.locations),
      vendorIds: strings(req.body?.vendorIds),
      limit: req.body?.limit ? Number(req.body.limit) : undefined,
    });
    // Conversion: a requirement sent to matching vendors (src/tracking)
    if ((result as { matched?: number }).matched) {
      void trackServerEvent(
        req.user.id,
        {
          name: 'vendor_lead',
          params: { kind: 'matched', vendors: (result as { matched: number }).matched },
        },
        { subject: 'matched' }
      );
    }
    res.status(201).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

export const matchPreview = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const result = await vendorService.previewMatches({
      services: strings(req.body?.services),
      industries: strings(req.body?.industries),
      locations: strings(req.body?.locations),
      limit: req.body?.limit ? Number(req.body.limit) : undefined,
      // The send step skips the employer's own vendor profile, so the preview must too
      excludeUserId: actingId(req),
    });
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
};

export const sendLead = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const slug = String(req.params.slug ?? '');
    const lead = await vendorService.sendLeadToVendor({
      vendorSlug: slug,
      employerUserId: actingId(req),
      requirementText: req.body?.requirementText ?? '',
      contactEmail: req.body?.contactEmail ?? req.user.email ?? '',
      contactPhone: req.body?.contactPhone,
      jobPostId: req.body?.jobPostId,
    });
    // Conversion: an employer's lead to a vendor (src/tracking)
    void trackServerEvent(
      req.user.id,
      { name: 'vendor_lead', params: { kind: 'direct' } },
      { subject: 'direct', dedupeKey: `vendor_lead:${(lead as { id: string }).id}` }
    );
    res.status(201).json({ status: 'success', data: lead });
  } catch (err) {
    next(err);
  }
};
