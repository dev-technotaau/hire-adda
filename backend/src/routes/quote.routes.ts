import { Router } from 'express';
import { z } from 'zod';
import * as QuoteController from '../controllers/quote.controller';
import { protect, optionalAuth } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requirePermission } from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import { Role, QuoteKind, QuoteRequestStatus } from '@prisma/client';
import { validate } from '../validators/validate';
import { audit } from '../middleware/audit';
import { requireIdempotencyKey } from '../middleware/idempotency-key';
import { verifyTurnstile } from '../middleware/turnstile';
import { billingAccount } from '../middleware/billing-account';
import { quoteSubmitLimiter } from '../middleware/rate-limit';
import {
  assistedHiringRequirementsSchema,
  offerRolesSchema,
} from '../services/assisted-hiring-roles';
import { rupeeBudgetSchema } from '../schemas/assisted-hiring.schema';

/** Who is asking: the same on both quote forms */
const contactSchema = z.object({
  companyName: z.string().min(2).max(160),
  contactPerson: z.string().min(2).max(160),
  designation: z.string().max(120).optional(),
  email: z.string().email().max(255),
  phone: z.string().min(6).max(20),
  employeeRange: z.string().max(60).optional(),
  budgetRange: z.string().max(120).optional(),
  additionalNotes: z.string().max(2000).optional(),
});

const submitSchema = contactSchema.extend({
  hiringNeed: z.string().max(2000).optional(),
  requiredCvCount: z.number().int().min(1).max(100000).optional(),
  validityDays: z.number().int().min(1).max(365).optional(),
  expectedSeats: z.number().int().min(1).max(1000).optional(),
  currentToolStack: z.string().max(500).optional(),
});

/**
 * The Assisted Hiring quote form (27 Nov 2026): the contact details, the
 * roles (title, vacancies, level, CTC band, where, how, experience, skills,
 * a note) and the hiring timeline (assisted-hiring-roles.ts)
 */
const assistedHiringSubmitSchema = contactSchema
  .extend(assistedHiringRequirementsSchema.shape)
  .extend({ budgetRange: rupeeBudgetSchema });

/** An offer's roles in a query string (the offer modal's feature preview), as JSON */
const rolesQuery = z
  .string()
  .max(12_000)
  .transform((value, ctx) => {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      ctx.addIssue({ code: 'custom', message: 'roles must be JSON' });
      return z.NEVER;
    }
  })
  .pipe(offerRolesSchema);

const idParamsSchema = z.object({ id: z.string().uuid() });
const offerIdParamsSchema = z.object({ offerId: z.string().uuid() });

const createOfferSchema = z
  .object({
    basePricePaise: z.number().int().min(100),
    validityDays: z.number().int().min(1).max(730),
    // A number of CV unlocks, or none when they're unlimited (23 Nov 2026)
    cvUnlocks: z.number().int().min(1).max(1_000_000).optional(),
    cvUnlocksUnlimited: z.boolean().optional(),
    // The price includes GST (default, as before) or GST is added on top (23 Nov 2026)
    gstInclusive: z.boolean().optional(),
    seats: z.number().int().min(1).max(1000).optional(),
    // CV database search results the offer sells (22 Nov 2026): a number, or
    // null (or left out, as every offer before this) for unlimited
    searchResults: z.number().int().min(1).max(100_000_000).nullable().optional(),
    // CV Enterprise extras to leave out (23 Nov 2026); each on unless false
    extras: z
      .object({
        bulkDownload: z.boolean().optional(),
        webhooksApi: z.boolean().optional(),
        dedicatedSupport: z.boolean().optional(),
      })
      .optional(),
    // Shown to the customer on their offer and in the email / staff only (23 Nov 2026)
    customerNote: z.string().max(2000).optional(),
    internalNote: z.string().max(2000).optional(),
    features: z.record(z.string(), z.unknown()).optional(),
    resources: z.record(z.string(), z.unknown()).optional(),
    // Assisted Hiring (27 Nov 2026): the roles it sells, each with the
    // candidates it promises (the quote's kind decides which fields count)
    hiringRoles: offerRolesSchema.optional(),
    expiresAt: z.string().datetime().optional(),
  })
  .refine(
    (v) =>
      v.cvUnlocksUnlimited === true ||
      typeof v.cvUnlocks === 'number' ||
      (v.hiringRoles?.length ?? 0) > 0,
    {
      message: 'Give a number of CV unlocks (or make them unlimited), or the roles it covers',
      path: ['cvUnlocks'],
    }
  );

const listQuerySchema = z.object({
  status: z.enum(QuoteRequestStatus).optional(),
  // CV Enterprise or Assisted Hiring (27 Nov 2026)
  kind: z.enum(QuoteKind).optional(),
  search: z.string().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

// User-facing
const userRouter = Router();
// Quote SUBMIT is intentionally public — enterprise "Contact Sales"
// flows must work for guests browsing the pricing page. The controller
// stores req.user?.id (or null for guests). The other user-facing
// routes below (/me, /me/:id, /offers/:offerId/accept) still require
// auth and therefore sit BELOW the `userRouter.use(protect)` line.
userRouter.post(
  '/',
  // A signed-in employer's quote is the company's (27 Nov 2026: without this
  // no route set req.user, so every quote was saved as a guest's)
  optionalAuth,
  // 6 an hour per IP or account (27 Nov 2026): each emails every super-admin
  quoteSubmitLimiter,
  requireIdempotencyKey(),
  // Turnstile CAPTCHA — required for all callers (guest + authed). Token
  // is read from the `cf-turnstile-response` header, matching the pattern
  // used by /auth/login + /auth/register. The middleware is a no-op when
  // CF_TURNSTILE_SECRET_KEY is unset in dev, so local testing isn't
  // blocked. Placed BEFORE schema validation to fail-fast on bot traffic
  // without spending DB capacity on Zod parsing.
  verifyTurnstile,
  validate({ body: submitSchema }),
  audit('SUBMIT_QUOTE_REQUEST', 'QuoteRequest'), // audit is a no-op when req.user is undefined
  QuoteController.submitQuote
);
// The Assisted Hiring quote (27 Nov 2026): public as the one above, for
// guests and signed-in employers, behind the same limit and CAPTCHA
userRouter.post(
  '/assisted-hiring',
  optionalAuth,
  quoteSubmitLimiter,
  requireIdempotencyKey(),
  verifyTurnstile,
  validate({ body: assistedHiringSubmitSchema }),
  audit('SUBMIT_ASSISTED_HIRING_QUOTE', 'QuoteRequest'),
  QuoteController.submitAssistedHiringQuote
);
// How many candidates a role usually gets (30 Nov 2026): what that form shows
// as its level and vacancies are chosen. Public as the form, numbers only
userRouter.get('/assisted-hiring/candidates', QuoteController.assistedHiringProfileRule);
userRouter.use(protect);
// The company's billing for a team member (billing.view to read, billing.manage to change)
userRouter.use(billingAccount());
userRouter.get(
  '/me',
  validate({ query: z.object({ kind: z.enum(QuoteKind).optional() }) }),
  QuoteController.listMyQuotes
);
userRouter.get('/me/:id', validate({ params: idParamsSchema }), QuoteController.getMyQuote);
userRouter.post(
  '/offers/:offerId/accept',
  validate({ params: offerIdParamsSchema }),
  audit('ACCEPT_CUSTOM_PLAN_OFFER', 'CustomPlanOffer'),
  QuoteController.acceptOffer
);
// An accepted offer's plan for its checkout (23 Nov 2026): the plan is hidden,
// so the public plan-by-code route doesn't return it
userRouter.get(
  '/offer-plans/:code',
  validate({ params: z.object({ code: z.string().min(3).max(64) }) }),
  QuoteController.getOfferPlan
);

// Super-admin
const superAdminRouter = Router();
superAdminRouter.use(protect, restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
superAdminRouter.use(trackAdminActivity);
superAdminRouter.get(
  '/',
  requirePermission('billing.quotes.view'),
  validate({ query: listQuerySchema }),
  QuoteController.listQuotesAdmin
);
// Staff who can take a quote, for the Assign picker (23 Nov 2026). Before
// `/:id`, which would read "assignees" as an id.
superAdminRouter.get(
  '/assignees',
  requirePermission('billing.quotes.respond'),
  QuoteController.listQuoteAssignees
);
// What an offer's plan would include, for the offer modal's summary (23 Nov
// 2026): the same list the plan is made with. Read-only.
superAdminRouter.get(
  '/offer-features',
  requirePermission('billing.quotes.convert'),
  validate({
    query: z.object({
      cvUnlocks: z.coerce.number().int().min(0).max(1_000_000).default(0),
      cvUnlocksUnlimited: z.enum(['true', 'false']).optional(),
      seats: z.coerce.number().int().min(1).max(1000).default(1),
      searchResults: z.coerce.number().int().min(1).max(100_000_000).optional(),
      bulkDownload: z.enum(['true', 'false']).optional(),
      webhooksApi: z.enum(['true', 'false']).optional(),
      dedicatedSupport: z.enum(['true', 'false']).optional(),
    }),
  }),
  QuoteController.offerFeatures
);
// …an Assisted Hiring offer's (27 Nov 2026): its roles (JSON) and its days.
// Read-only, before `/:id`
superAdminRouter.get(
  '/offer-features/assisted-hiring',
  requirePermission('billing.quotes.convert'),
  validate({
    query: z.object({
      roles: rolesQuery,
      validityDays: z.coerce.number().int().min(1).max(60).default(5),
    }),
  }),
  QuoteController.assistedHiringOfferFeatures
);
// Withdraw an offer the customer could still accept (23 Nov 2026)
superAdminRouter.post(
  '/offers/:offerId/withdraw',
  requirePermission('billing.quotes.convert'),
  validate({
    params: offerIdParamsSchema,
    body: z.object({ reason: z.string().max(1000).optional() }),
  }),
  audit('WITHDRAW_CUSTOM_PLAN_OFFER', 'CustomPlanOffer'),
  QuoteController.withdrawOffer
);
superAdminRouter.get(
  '/:id',
  requirePermission('billing.quotes.view'),
  validate({ params: idParamsSchema }),
  QuoteController.getQuoteAdmin
);
superAdminRouter.post(
  '/:id/assign',
  requirePermission('billing.quotes.respond'),
  validate({
    params: idParamsSchema,
    // null takes it off whoever has it (23 Nov 2026)
    body: z.object({ assignedToId: z.string().uuid().nullable() }),
  }),
  audit('ASSIGN_QUOTE', 'QuoteRequest'),
  QuoteController.assignQuote
);
// Link a guest quote to the employer account using an email (23 Nov 2026)
superAdminRouter.post(
  '/:id/link-account',
  requirePermission('billing.quotes.respond'),
  validate({
    params: idParamsSchema,
    body: z.object({ email: z.string().email().max(255) }),
  }),
  audit('LINK_QUOTE_ACCOUNT', 'QuoteRequest'),
  QuoteController.linkQuoteAccount
);
superAdminRouter.post(
  '/:id/contacted',
  requirePermission('billing.quotes.respond'),
  validate({
    params: idParamsSchema,
    body: z.object({ notes: z.string().max(2000).optional() }),
  }),
  audit('MARK_QUOTE_CONTACTED', 'QuoteRequest'),
  QuoteController.markQuoteContacted
);
superAdminRouter.post(
  '/:id/reject',
  requirePermission('billing.quotes.respond'),
  validate({
    params: idParamsSchema,
    body: z.object({ reason: z.string().max(2000).optional() }),
  }),
  audit('REJECT_QUOTE', 'QuoteRequest'),
  QuoteController.rejectQuote
);
superAdminRouter.post(
  '/:id/offers',
  requirePermission('billing.quotes.convert'),
  validate({ params: idParamsSchema, body: createOfferSchema }),
  audit('CREATE_CUSTOM_PLAN_OFFER', 'CustomPlanOffer'),
  QuoteController.createOffer
);

export { userRouter as quoteUserRouter, superAdminRouter as quoteSuperAdminRouter };
export default userRouter;
