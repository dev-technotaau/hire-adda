import type { Request, Response, NextFunction } from 'express';
import { QuoteKind, type QuoteRequestStatus } from '@prisma/client';
import * as QuoteService from '../services/quote.service';
import { success, created, noContent } from '../utils/response';
import { commitIdempotency } from '../middleware/idempotency-key';
import { billingUserIdOf } from '../middleware/billing-account';
import { trackServerEvent } from '../tracking/ingest';
import {
  offerRolesSchema,
  type AssistedHiringRequirements,
  type OfferRole,
} from '../services/assisted-hiring-roles';

/** The Assisted Hiring quote form (routes/quote.routes.ts assistedHiringSubmitSchema) */
interface AssistedHiringSubmitBody extends AssistedHiringRequirements {
  companyName: string;
  contactPerson: string;
  designation?: string;
  email: string;
  phone: string;
  employeeRange?: string;
  budgetRange?: string;
  additionalNotes?: string;
}

interface SubmitBody {
  companyName: string;
  contactPerson: string;
  designation?: string;
  email: string;
  phone: string;
  employeeRange?: string;
  hiringNeed?: string;
  requiredCvCount?: number;
  validityDays?: number;
  expectedSeats?: number;
  currentToolStack?: string;
  budgetRange?: string;
  additionalNotes?: string;
}

interface CreateOfferBody {
  basePricePaise: number;
  validityDays: number;
  /** Left out when `cvUnlocksUnlimited` (23 Nov 2026) */
  cvUnlocks?: number;
  cvUnlocksUnlimited?: boolean;
  /** The price includes GST (default) or GST is added on top (23 Nov 2026) */
  gstInclusive?: boolean;
  seats?: number;
  /** Search results the offer sells; null or left out: unlimited */
  searchResults?: number | null;
  /** CV Enterprise extras to leave out (23 Nov 2026) */
  extras?: QuoteService.OfferExtras;
  customerNote?: string;
  internalNote?: string;
  features?: Record<string, unknown>;
  resources?: Record<string, unknown>;
  /** Assisted Hiring (27 Nov 2026): the roles it sells */
  hiringRoles?: OfferRole[];
  expiresAt?: string;
}

// =====================================================================
// User-facing
// =====================================================================

/**
 * The account a quote goes on: none for a guest (the public pricing page),
 * the company's owner for a team member, else the caller.
 */
async function quoteAccountOf(req: Request): Promise<string | null> {
  if (!req.user) return null;
  const { companyOwnerIdOf, getEmployerContext } =
    await import('../services/employer-context.service');
  return companyOwnerIdOf(
    req.user.role === 'EMPLOYER' ? await getEmployerContext(req.user.id) : null,
    req.user.id
  );
}

export const submitQuote = async (
  req: Request<unknown, unknown, SubmitBody>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const quote = await QuoteService.submitQuote({
      // Guests submit from the public pricing page (req.user is undefined);
      // authenticated callers attach their id.
      // A team member asks on the company's account (its owner's)
      userId: await quoteAccountOf(req as Request),
      submittedById: req.user?.id ?? null,
      companyName: req.body.companyName,
      contactPerson: req.body.contactPerson,
      designation: req.body.designation,
      email: req.body.email,
      phone: req.body.phone,
      employeeRange: req.body.employeeRange,
      hiringNeed: req.body.hiringNeed,
      requiredCvCount: req.body.requiredCvCount,
      validityDays: req.body.validityDays,
      expectedSeats: req.body.expectedSeats,
      currentToolStack: req.body.currentToolStack,
      budgetRange: req.body.budgetRange,
      additionalNotes: req.body.additionalNotes,
      ipAddress: req.ip,
      userAgent: req.get('user-agent') ?? undefined,
    });
    // Conversion: a lead from the custom quote form (src/tracking)
    void trackServerEvent(
      req.user?.id ?? null,
      { name: 'generate_lead', params: { kind: 'quote' } },
      { subject: 'quote', dedupeKey: `generate_lead:quote:${quote.id}` }
    );
    const body = {
      success: true as const,
      data: { id: quote.id, status: quote.status },
      message: 'Quote received — our team will reach out within 24 hours',
    };
    await commitIdempotency(req as Request, 201, body);
    res.status(201).json(body);
  } catch (err) {
    next(err);
  }
};

/**
 * The Assisted Hiring quote form (27 Nov 2026): the contact details, the
 * roles and the timeline. Guests and signed-in employers, as the CV one.
 */
export const submitAssistedHiringQuote = async (
  req: Request<unknown, unknown, AssistedHiringSubmitBody>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { roles, hiringTimeline, industry, companyWebsite, companyCity } = req.body;
    const quote = await QuoteService.submitQuote({
      kind: QuoteKind.ASSISTED_HIRING,
      userId: await quoteAccountOf(req as Request),
      submittedById: req.user?.id ?? null,
      requirements: { roles, hiringTimeline, industry, companyWebsite, companyCity },
      companyName: req.body.companyName,
      contactPerson: req.body.contactPerson,
      designation: req.body.designation,
      email: req.body.email,
      phone: req.body.phone,
      employeeRange: req.body.employeeRange,
      budgetRange: req.body.budgetRange,
      additionalNotes: req.body.additionalNotes,
      ipAddress: req.ip,
      userAgent: req.get('user-agent') ?? undefined,
    });
    // Conversion: a lead from the Assisted Hiring quote form (src/tracking)
    void trackServerEvent(
      req.user?.id ?? null,
      { name: 'generate_lead', params: { kind: 'assisted_hiring_quote' } },
      { subject: 'quote', dedupeKey: `generate_lead:quote:${quote.id}` }
    );
    const body = {
      success: true as const,
      data: {
        id: quote.id,
        status: quote.status,
        kind: quote.kind,
        slaDueAt: quote.slaDueAt,
      },
      message: 'Quote received — our team will send you an offer within 24 hours',
    };
    await commitIdempotency(req as Request, 201, body);
    res.status(201).json(body);
  } catch (err) {
    next(err);
  }
};

/**
 * How many candidates a role usually gets, for the Assisted Hiring quote form
 * (30 Nov 2026). Public as the form is: only the settings' numbers.
 */
export const assistedHiringProfileRule = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    success(res, await QuoteService.assistedHiringProfileRule(), 'Candidates per role');
  } catch (err) {
    next(err);
  }
};

export const listMyQuotes = async (
  req: Request<unknown, unknown, unknown, { kind?: QuoteKind }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const quotes = await QuoteService.listQuotesForUser(
      billingUserIdOf(req as Request),
      req.query.kind
    );
    success(res, quotes, 'Quotes fetched');
  } catch (err) {
    next(err);
  }
};

export const getMyQuote = async (
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const quote = await QuoteService.getQuoteForUser(req.params.id, billingUserIdOf(req));
    success(res, quote, 'Quote fetched');
  } catch (err) {
    next(err);
  }
};

export const acceptOffer = async (
  req: Request<{ offerId: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await QuoteService.acceptOffer({
      offerId: req.params.offerId,
      userId: billingUserIdOf(req),
    });
    success(res, result, 'Offer accepted — proceed to checkout');
  } catch (err) {
    next(err);
  }
};

/** An accepted offer's plan for its checkout page (23 Nov 2026) */
export const getOfferPlan = async (
  req: Request<{ code: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const plan = await QuoteService.getOfferPlanForUser(req.params.code, billingUserIdOf(req));
    success(res, plan, 'Plan fetched');
  } catch (err) {
    next(err);
  }
};

// =====================================================================
// Super-admin
// =====================================================================

export const listQuotesAdmin = async (
  req: Request<
    unknown,
    unknown,
    unknown,
    {
      status?: QuoteRequestStatus;
      kind?: QuoteKind;
      search?: string;
      page?: number;
      limit?: number;
    }
  >,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await QuoteService.listQuotesAdmin({
      status: req.query.status,
      kind: req.query.kind,
      search: req.query.search,
      page: req.query.page,
      limit: req.query.limit,
    });
    res.status(200).json({
      success: true,
      data: {
        items: result.items,
        total: result.total,
        page: req.query.page ?? 1,
        limit: req.query.limit ?? 50,
      },
      message: 'Quotes fetched',
    });
  } catch (err) {
    next(err);
  }
};

export const getQuoteAdmin = async (
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const quote = await QuoteService.getQuoteAdmin(req.params.id);
    success(res, quote, 'Quote fetched');
  } catch (err) {
    next(err);
  }
};

export const assignQuote = async (
  req: Request<{ id: string }, unknown, { assignedToId: string | null }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const quote = await QuoteService.assignQuote(req.params.id, req.body.assignedToId);
    success(res, quote, req.body.assignedToId ? 'Quote assigned' : 'Quote unassigned');
  } catch (err) {
    next(err);
  }
};

/** Staff who can take a quote (the Assign picker) */
export const listQuoteAssignees = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    success(res, await QuoteService.listQuoteAssignees(), 'Assignees fetched');
  } catch (err) {
    next(err);
  }
};

export const markQuoteContacted = async (
  req: Request<{ id: string }, unknown, { notes?: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const quote = await QuoteService.markQuoteContacted(
      req.params.id,
      req.body.notes,
      req.user!.id
    );
    success(res, quote, 'Quote marked as contacted');
  } catch (err) {
    next(err);
  }
};

export const rejectQuote = async (
  req: Request<{ id: string }, unknown, { reason?: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const quote = await QuoteService.rejectQuote(req.params.id, req.body.reason, req.user!.id);
    success(res, quote, 'Quote rejected');
  } catch (err) {
    next(err);
  }
};

/** What an offer's plan would include (the offer modal's summary, 23 Nov 2026) */
export const offerFeatures = async (
  req: Request<
    unknown,
    unknown,
    unknown,
    {
      cvUnlocks?: number;
      cvUnlocksUnlimited?: 'true' | 'false';
      seats?: number;
      searchResults?: number;
      bulkDownload?: 'true' | 'false';
      webhooksApi?: 'true' | 'false';
      dedicatedSupport?: 'true' | 'false';
    }
  >,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const q = req.query;
    const features = await QuoteService.enterpriseOfferFeatures({
      cvUnlocks: Number(q.cvUnlocks ?? 0),
      cvUnlocksUnlimited: q.cvUnlocksUnlimited === 'true',
      seats: Number(q.seats ?? 1),
      searchResults: q.searchResults === undefined ? null : Number(q.searchResults),
      extras: {
        bulkDownload: q.bulkDownload !== 'false',
        webhooksApi: q.webhooksApi !== 'false',
        dedicatedSupport: q.dedicatedSupport !== 'false',
      },
    });
    const labels = [...features]
      .filter((f) => f.included !== false)
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))
      .map((f) => f.label);
    success(res, labels, 'Offer features');
  } catch (err) {
    next(err);
  }
};

/**
 * What an Assisted Hiring offer's plan would include (27 Nov 2026): the same
 * list the plan is made with, for the offer modal's summary
 */
export const assistedHiringOfferFeatures = async (
  req: Request<unknown, unknown, unknown, { roles?: unknown; validityDays?: number }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    // The route parsed the roles; a raw string is read the same way
    const raw = req.query.roles;
    const roles = offerRolesSchema.parse(typeof raw === 'string' ? JSON.parse(raw) : raw);
    const features = await QuoteService.assistedHiringOfferFeatures({
      roles,
      validityDays: Number(req.query.validityDays ?? 5),
    });
    success(
      res,
      features.map((f) => f.label),
      'Offer features'
    );
  } catch (err) {
    next(err);
  }
};

/** Withdraw an offer the customer could still accept (23 Nov 2026) */
export const withdrawOffer = async (
  req: Request<{ offerId: string }, unknown, { reason?: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const offer = await QuoteService.withdrawOffer({
      offerId: req.params.offerId,
      actorId: req.user!.id,
      reason: req.body.reason,
    });
    success(res, offer, 'Offer withdrawn');
  } catch (err) {
    next(err);
  }
};

/** Link a guest quote to the employer account that uses an email (23 Nov 2026) */
export const linkQuoteAccount = async (
  req: Request<{ id: string }, unknown, { email: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await QuoteService.linkQuoteToAccount({
      quoteId: req.params.id,
      email: req.body.email,
      actorId: req.user!.id,
    });
    success(res, result, 'Quote linked to the account');
  } catch (err) {
    next(err);
  }
};

export const createOffer = async (
  req: Request<{ id: string }, unknown, CreateOfferBody>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await QuoteService.createCustomPlanOffer({
      quoteRequestId: req.params.id,
      basePricePaise: req.body.basePricePaise,
      validityDays: req.body.validityDays,
      cvUnlocks: req.body.cvUnlocks ?? 0,
      cvUnlocksUnlimited: req.body.cvUnlocksUnlimited,
      gstInclusive: req.body.gstInclusive,
      seats: req.body.seats,
      searchResults: req.body.searchResults ?? null,
      extras: req.body.extras,
      customerNote: req.body.customerNote,
      internalNote: req.body.internalNote,
      features: req.body.features as never,
      resources: req.body.resources as never,
      hiringRoles: req.body.hiringRoles,
      expiresAt: req.body.expiresAt ? new Date(req.body.expiresAt) : null,
      createdById: req.user!.id,
    });
    created(
      res,
      {
        offerId: result.offer.id,
        planCode: result.plan.code,
        planId: result.plan.id,
        expiresAt: result.offer.expiresAt,
        // Offers it replaced (the customer can accept only this one now)
        replaced: result.replaced,
      },
      'Custom plan offer created'
    );
  } catch (err) {
    next(err);
  }
};

// guard re-export
export { noContent };
