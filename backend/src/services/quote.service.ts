/**
 * CV Enterprise quote intake + custom plan offer flow.
 *
 *   1. Employer submits a quote request (form on /billing/quote)
 *   2. All super-admins are notified across channels (email, WA, push, in-app)
 *   3. Super-admin reviews the queue, contacts the employer
 *   4. Super-admin builds a custom plan offer (price + validity + cv unlocks
 *      + seats + features) — creates a hidden Plan + CustomPlanOffer row.
 *      The hidden Plan carries CV Enterprise's features (enterpriseOfferFeatures)
 *   5. Offer link is emailed to the employer
 *   6. Employer accepts → backend creates a normal Order against the hidden
 *      Plan → standard Razorpay checkout takes over
 */
import { randomBytes } from 'crypto';
import { prisma } from '../config/prisma';
import {
  Prisma,
  QuoteRequestStatus,
  CustomPlanOfferStatus,
  EntitlementStatus,
  PlanCategory,
  PlanBillingCycle,
  PlanFeatureKind,
  PlanStatus,
  Role,
  type QuoteRequest,
  type CustomPlanOffer,
  type Plan,
} from '@prisma/client';
import { env } from '../config/env';
import { AppError, NotFoundError, ConflictError, BadRequestError } from '../exceptions';
import logger from '../config/logger';
import { workItem } from './staff-work-items';
import { istDate, istTime } from '../utils/ist-time';

/** A JSON column as an object (empty when it holds anything else) */
function jsonObject(value: Prisma.JsonValue | null | undefined): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** The GST CV Enterprise offers are sold with (their plan's gstRatePercent) */
const OFFER_GST_PERCENT = 18;

/** What the customer pays for an offer: its price, or its price plus GST when GST is added on top */
export function offerTotalPaise(basePricePaise: number, gstInclusive: boolean): number {
  return gstInclusive
    ? basePricePaise
    : basePricePaise + Math.round((basePricePaise * OFFER_GST_PERCENT) / 100);
}

/**
 * An offer the customer can still act on: sent, or accepted but not paid.
 * Sending a newer offer, withdrawing it, or rejecting the quote ends it.
 */
function isLiveOffer(offer: Pick<CustomPlanOffer, 'status' | 'acceptedOrderId'>): boolean {
  return (
    offer.status === CustomPlanOfferStatus.SENT ||
    (offer.status === CustomPlanOfferStatus.ACCEPTED && !offer.acceptedOrderId)
  );
}

// =====================================================================
// Submit a quote (employer-facing)
// =====================================================================

export interface SubmitQuoteInput {
  // Nullable — guests submit from the public pricing page without an
  // account. Only authenticated callers attach their userId.
  userId: string | null;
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
  ipAddress?: string;
  userAgent?: string;
}

export async function submitQuote(input: SubmitQuoteInput): Promise<QuoteRequest> {
  const slaDueAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24h SLA

  const quote = await prisma.quoteRequest.create({
    data: {
      userId: input.userId,
      companyName: input.companyName,
      contactPerson: input.contactPerson,
      designation: input.designation ?? null,
      email: input.email,
      phone: input.phone,
      employeeRange: input.employeeRange ?? null,
      hiringNeed: input.hiringNeed ?? null,
      requiredCvCount: input.requiredCvCount ?? null,
      validityDays: input.validityDays ?? null,
      expectedSeats: input.expectedSeats ?? null,
      currentToolStack: input.currentToolStack ?? null,
      budgetRange: input.budgetRange ?? null,
      additionalNotes: input.additionalNotes ?? null,
      status: QuoteRequestStatus.NEW,
      slaDueAt,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
    },
  });

  // Fan out notifications to super-admins (best-effort; never block quote creation)
  await notifySuperAdminsOfQuote(quote).catch((err) => {
    logger.error('Quote notification fan-out failed', err);
  });

  logger.info('Quote submitted', {
    quoteId: quote.id,
    userId: input.userId,
    companyName: input.companyName,
  });
  return quote;
}

async function notifySuperAdminsOfQuote(quote: QuoteRequest): Promise<void> {
  const superAdmins = await prisma.user.findMany({
    where: { role: Role.SUPER_ADMIN, isActive: true, isSuspended: false },
    select: { id: true },
  });
  if (superAdmins.length === 0) return;
  // Through the billing notifications (QUOTE_RECEIVED): in-app, push, the
  // email and WhatsApp `billing_quote_received`. Until 11 Nov 2026 it listed
  // email and WhatsApp here and sent neither.
  const { sendBillingNotification } = await import('./billing-notification.service');
  for (const admin of superAdmins) {
    await sendBillingNotification({
      userId: admin.id,
      kind: 'QUOTE_RECEIVED',
      refType: 'QUOTE',
      refId: quote.id,
      title: `New CV Enterprise quote: ${quote.companyName}`,
      message: `${quote.contactPerson} (${quote.email}) wants ${quote.requiredCvCount ?? 'custom'} CV access. Respond by ${quote.slaDueAt ? istTime(quote.slaDueAt) : 'within 24 hours'}.`,
      link: `/super-admin/billing/quotes/${quote.id}`,
      metadata: {
        ...workItem('quote', quote.id),
        companyName: quote.companyName,
        contactPerson: quote.contactPerson,
        contactEmail: quote.email,
        contactPhone: quote.phone,
        hiringNeed: quote.hiringNeed ?? '',
        cvCount: quote.requiredCvCount ?? 0,
      },
    }).catch((err) => logger.error('Quote notification failed', { adminId: admin.id, err }));
  }
}

// =====================================================================
// User reads
// =====================================================================

/** An offer as its customer reads it: the plan's inclusions, never what staff wrote for staff */
const USER_OFFER_INCLUDE = {
  plan: {
    select: {
      code: true,
      features: {
        where: { included: true },
        orderBy: { displayOrder: 'asc' },
        select: { label: true },
      },
    },
  },
} satisfies Prisma.CustomPlanOfferInclude;

type UserOfferRow = Prisma.CustomPlanOfferGetPayload<{ include: typeof USER_OFFER_INCLUDE }>;

/**
 * An offer for its customer (23 Nov 2026): what it includes, the note our team
 * wrote them, and whether it was paid, replaced or withdrawn. Staff's internal
 * note, who sent it and the raw metadata stay out.
 */
function toUserOffer(offer: UserOfferRow) {
  const meta = jsonObject(offer.metadata);
  const { plan, metadata: _metadata, createdById: _createdById, ...rest } = offer;
  return {
    ...rest,
    totalPaise: offerTotalPaise(offer.basePricePaise, offer.gstInclusive),
    customerNote: typeof meta.customerNote === 'string' ? meta.customerNote : null,
    inclusions: plan?.features.map((f) => f.label) ?? [],
    paid: Boolean(offer.acceptedOrderId),
    replaced: typeof meta.replacedById === 'string',
    withdrawn: typeof meta.withdrawnAt === 'string',
    // Checkout takes it once accepted (and not paid yet)
    planCode:
      offer.status === CustomPlanOfferStatus.ACCEPTED && !offer.acceptedOrderId
        ? (plan?.code ?? null)
        : null,
  };
}

/**
 * A quote for its customer: what they asked, its status and our offers. The
 * rejection reason staff gave is theirs to read; the IP address, browser,
 * assignee and staff notes are not.
 */
function toUserQuote(quote: QuoteRequest & { offers: UserOfferRow[] }): Omit<
  QuoteRequest,
  'ipAddress' | 'userAgent' | 'assignedToId' | 'metadata'
> & {
  rejectionReason: string | null;
  offers: ReturnType<typeof toUserOffer>[];
} {
  const meta = jsonObject(quote.metadata);
  const {
    ipAddress: _ip,
    userAgent: _ua,
    assignedToId: _assignee,
    metadata: _metadata,
    offers,
    ...rest
  } = quote;
  return {
    ...rest,
    rejectionReason:
      quote.status === QuoteRequestStatus.REJECTED && typeof meta.rejectionReason === 'string'
        ? meta.rejectionReason
        : null,
    offers: offers.map(toUserOffer),
  };
}

export async function listQuotesForUser(userId: string) {
  const quotes = await prisma.quoteRequest.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    include: {
      offers: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: USER_OFFER_INCLUDE,
      },
    },
  });
  return quotes.map(toUserQuote);
}

export async function getQuoteForUser(quoteId: string, userId: string) {
  const quote = await prisma.quoteRequest.findFirst({
    where: { id: quoteId, userId },
    include: {
      offers: { orderBy: { createdAt: 'desc' }, include: USER_OFFER_INCLUDE },
    },
  });
  if (!quote) throw new NotFoundError('Quote request not found');
  return toUserQuote(quote);
}

// =====================================================================
// Super-admin reads + actions
// =====================================================================

export async function listQuotesAdmin(args: {
  status?: QuoteRequestStatus;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<{ items: QuoteRequest[]; total: number }> {
  const page = Math.max(1, args.page ?? 1);
  const limit = Math.min(100, Math.max(1, args.limit ?? 50));
  const where: Prisma.QuoteRequestWhereInput = {};
  if (args.status) where.status = args.status;
  if (args.search) {
    where.OR = [
      { companyName: { contains: args.search, mode: 'insensitive' } },
      { email: { contains: args.search, mode: 'insensitive' } },
      { contactPerson: { contains: args.search, mode: 'insensitive' } },
    ];
  }
  const [items, total] = await prisma.$transaction([
    prisma.quoteRequest.findMany({
      where,
      orderBy: [{ status: 'asc' }, { slaDueAt: 'asc' }],
      take: limit,
      skip: (page - 1) * limit,
      include: { user: { select: { email: true, firstName: true, lastName: true } } },
    }),
    prisma.quoteRequest.count({ where }),
  ]);
  return { items, total };
}

const STAFF_PERSON = { id: true, email: true, firstName: true, lastName: true } as const;

/**
 * A quote for staff (23 Nov 2026): everything the customer sent, who on the
 * team has it, the account behind it (its company, verification and plans
 * now) and every offer with what staff wrote on it. A guest quote also names
 * the employer account that uses its email, if there is one, to link.
 */
export async function getQuoteAdmin(quoteId: string) {
  const quote = await prisma.quoteRequest.findUnique({
    where: { id: quoteId },
    include: {
      offers: {
        orderBy: { createdAt: 'desc' },
        include: {
          plan: { select: { id: true, code: true, status: true } },
          createdBy: { select: STAFF_PERSON },
        },
      },
      user: {
        select: {
          ...STAFF_PERSON,
          role: true,
          isActive: true,
          isSuspended: true,
          companyProfile: {
            select: { id: true, companyName: true, slug: true, isVerified: true },
          },
        },
      },
      assignedTo: { select: STAFF_PERSON },
    },
  });
  if (!quote) throw new NotFoundError('Quote not found');

  const [accountPlans, matchingAccount] = await Promise.all([
    quote.userId
      ? prisma.entitlement.findMany({
          where: {
            userId: quote.userId,
            status: EntitlementStatus.ACTIVE,
            validUntil: { gt: new Date() },
          },
          orderBy: { validUntil: 'asc' },
          select: {
            id: true,
            validUntil: true,
            plan: { select: { name: true, code: true, category: true } },
          },
        })
      : Promise.resolve([]),
    quote.userId
      ? Promise.resolve(null)
      : prisma.user.findFirst({
          where: { email: { equals: quote.email, mode: 'insensitive' }, role: Role.EMPLOYER },
          select: { ...STAFF_PERSON, isEmailVerified: true },
        }),
  ]);

  return { ...quote, accountPlans, matchingAccount };
}

/** Hire Adda staff who can take a quote (the Assign picker) */
export async function listQuoteAssignees() {
  return prisma.user.findMany({
    where: {
      role: { in: [Role.ADMIN, Role.SUPER_ADMIN] },
      isActive: true,
      isSuspended: false,
    },
    orderBy: [{ firstName: 'asc' }, { email: 'asc' }],
    select: { ...STAFF_PERSON, role: true },
  });
}

/**
 * Give a quote to a staff member, or take it off them (null). A new quote
 * moves to "in review"; one further along keeps its status (before 23 Nov
 * 2026 assigning set "in review" whatever it was).
 */
export async function assignQuote(
  quoteId: string,
  assignedToId: string | null
): Promise<QuoteRequest> {
  const quote = await prisma.quoteRequest.findUnique({
    where: { id: quoteId },
    select: { status: true },
  });
  if (!quote) throw new NotFoundError('Quote not found');
  if (assignedToId) {
    const staff = await prisma.user.findFirst({
      where: {
        id: assignedToId,
        role: { in: [Role.ADMIN, Role.SUPER_ADMIN] },
        isActive: true,
        isSuspended: false,
      },
      select: { id: true },
    });
    if (!staff) throw new BadRequestError('Assign the quote to an active Hire Adda staff member');
  }
  return prisma.quoteRequest.update({
    where: { id: quoteId },
    data: {
      assignedToId,
      ...(assignedToId && quote.status === QuoteRequestStatus.NEW
        ? { status: QuoteRequestStatus.IN_REVIEW }
        : {}),
    },
  });
}

/** A staff note on the quote's record (never shown to the customer) */
function withStaffNote(
  metadata: Prisma.JsonValue | null,
  note: { kind: string; text?: string | null; by?: string | null }
): Prisma.InputJsonValue {
  const meta = jsonObject(metadata);
  const notes = Array.isArray(meta.staffNotes) ? meta.staffNotes : [];
  return {
    ...meta,
    staffNotes: [
      ...notes,
      {
        kind: note.kind,
        text: note.text?.trim() || null,
        by: note.by ?? null,
        at: new Date().toISOString(),
      },
    ],
  } as Prisma.InputJsonValue;
}

/**
 * Mark the customer contacted. The customer's own notes stay as they wrote
 * them: before 23 Nov 2026 this overwrote "Anything else we should know?"
 * with the staff note. A quote further along keeps its status.
 */
export async function markQuoteContacted(
  quoteId: string,
  notes?: string,
  actorId?: string
): Promise<QuoteRequest> {
  const quote = await prisma.quoteRequest.findUnique({
    where: { id: quoteId },
    select: { status: true, metadata: true },
  });
  if (!quote) throw new NotFoundError('Quote not found');
  const early =
    quote.status === QuoteRequestStatus.NEW || quote.status === QuoteRequestStatus.IN_REVIEW;
  return prisma.quoteRequest.update({
    where: { id: quoteId },
    data: {
      ...(early ? { status: QuoteRequestStatus.CONTACTED } : {}),
      contactedAt: new Date(),
      metadata: withStaffNote(quote.metadata, { kind: 'contacted', text: notes, by: actorId }),
    },
  });
}

/**
 * Reject a quote. The reason is kept for the customer to read (their quote
 * page shows it) and their own notes stay as written (before 23 Nov 2026 the
 * reason overwrote them). Offers they could still accept end with it, and a
 * quote already accepted or paid can't be rejected.
 */
export async function rejectQuote(
  quoteId: string,
  reason?: string,
  actorId?: string
): Promise<QuoteRequest> {
  const quote = await prisma.quoteRequest.findUnique({
    where: { id: quoteId },
    include: { offers: true },
  });
  if (!quote) throw new NotFoundError('Quote not found');
  if (
    quote.status === QuoteRequestStatus.ACCEPTED ||
    quote.status === QuoteRequestStatus.CONVERTED
  ) {
    throw new ConflictError(
      'The customer has accepted an offer on this quote. Withdraw the offer first.'
    );
  }
  const now = new Date();
  return prisma.$transaction(async (tx) => {
    for (const offer of quote.offers.filter(isLiveOffer)) {
      await endOffer(tx, offer, {
        withdrawnAt: now.toISOString(),
        withdrawnById: actorId ?? null,
        withdrawnReason: 'Quote rejected',
      });
    }
    const meta = withStaffNote(quote.metadata, { kind: 'rejected', text: reason, by: actorId });
    return tx.quoteRequest.update({
      where: { id: quoteId },
      data: {
        status: QuoteRequestStatus.REJECTED,
        metadata: {
          ...jsonObject(meta as Prisma.JsonValue),
          rejectionReason: reason?.trim() || null,
          rejectedAt: now.toISOString(),
        } as Prisma.InputJsonValue,
      },
    });
  });
}

/**
 * End an offer the customer could still act on: it expires (no new status,
 * so code running during a release reads it), the note says why, and its
 * plan is archived so checkout refuses it.
 */
async function endOffer(
  tx: Prisma.TransactionClient,
  offer: Pick<CustomPlanOffer, 'id' | 'planId' | 'metadata'>,
  why: Record<string, unknown>
): Promise<void> {
  await tx.customPlanOffer.update({
    where: { id: offer.id },
    data: {
      status: CustomPlanOfferStatus.EXPIRED,
      metadata: { ...jsonObject(offer.metadata), ...why } as Prisma.InputJsonValue,
    },
  });
  if (offer.planId) {
    await tx.plan.update({
      where: { id: offer.planId },
      data: { status: PlanStatus.ARCHIVED },
    });
  }
}

// =====================================================================
// Custom plan offers
// =====================================================================

/** The public CV Enterprise plan: what an offer sells, priced per company. */
const ENTERPRISE_TEMPLATE_CODE = 'CVDB_ENTERPRISE';

/**
 * What an offer sets itself rather than copying from CV Enterprise: a number
 * of unlocks (its CV_UNLOCK), never unlimited ones; and its search results, a
 * number or unlimited (22 Nov 2026). The public plan keeps
 * `feature.search_unlimited`, labelled "Custom Search Quota", so the plan
 * granted as it is (super-admin "Grant plan") still searches unmetered.
 */
const NOT_ON_OFFERS = new Set([
  'feature.cv_unlock_unlimited',
  'feature.cv_unlock',
  'feature.search_unlimited',
  'feature.search_result',
]);

type OfferFeature = Omit<Prisma.PlanFeatureCreateWithoutPlanInput, 'id'>;

/** CV Enterprise's features as seed-plans.ts defines them, for a database without the plan. */
const ENTERPRISE_FEATURES_FALLBACK: OfferFeature[] = [
  { key: 'feature.cv_db_access', label: 'CV Database Access', displayOrder: 5 },
  { key: 'feature.search_unlimited', label: 'Custom Search Quota', displayOrder: 20 },
  { key: 'feature.multi_seat', label: 'Team accounts with roles & permissions', displayOrder: 30 },
  { key: 'feature.bulk_download', label: 'Bulk CV Download', displayOrder: 40 },
  { key: 'feature.webhooks_api', label: 'Webhooks & API', displayOrder: 45 },
  { key: 'feature.dedicated_support', label: 'Dedicated Support', displayOrder: 50 },
  { key: 'feature.contact_sales', label: 'Contact Sales Team', displayOrder: 60 },
].map((f) => ({ ...f, kind: PlanFeatureKind.BOOLEAN, included: true }));

/**
 * The features of an offer's plan (11 Nov 2026): CV Enterprise's, as that
 * plan stands (database access, every filter, team seats, bulk download,
 * webhooks & API, support), except what the offer sets itself:
 * - its unlocks: `cvUnlocks` of them, shown as a countable feature;
 * - its search results (22 Nov 2026): `searchResults` of them, shown as a
 *   countable feature with a SEARCH_RESULT pool (as CV Lite and Pro), or
 *   unlimited when null (`feature.search_unlimited`, as every offer before).
 * Advanced filters are listed on every offer: until then an offer's came only
 * with unlimited search, which an offer with a number no longer has.
 * Entitlements read a plan's features (planGate, seatCovered), and before 11
 * Nov an offer's plan had none: a company that paid one couldn't search the CV
 * database, unlock contacts, add its team or download in bulk. An offer of one
 * seat is a single-user plan.
 */
/**
 * CV Enterprise extras an offer can leave out (23 Nov 2026): each is on unless
 * set to false, as every offer before had all three.
 */
export interface OfferExtras {
  bulkDownload?: boolean;
  webhooksApi?: boolean;
  dedicatedSupport?: boolean;
}

/** The plan feature each extra is */
const EXTRA_FEATURE_KEYS: Record<keyof OfferExtras, string> = {
  bulkDownload: 'feature.bulk_download',
  webhooksApi: 'feature.webhooks_api',
  dedicatedSupport: 'feature.dedicated_support',
};

/** The extras an offer includes, each true or false */
export function offerExtras(extras: OfferExtras | null | undefined): Required<OfferExtras> {
  return {
    bulkDownload: extras?.bulkDownload !== false,
    webhooksApi: extras?.webhooksApi !== false,
    dedicatedSupport: extras?.dedicatedSupport !== false,
  };
}

export async function enterpriseOfferFeatures(args: {
  cvUnlocks: number;
  seats: number;
  /** Search results the offer sells; null: unlimited */
  searchResults?: number | null;
  /** Unlimited CV unlocks (23 Nov 2026): `feature.cv_unlock_unlimited` instead of a number */
  cvUnlocksUnlimited?: boolean;
  /** Extras left out (23 Nov 2026); all included by default */
  extras?: OfferExtras | null;
}): Promise<OfferFeature[]> {
  const template = await prisma.plan.findUnique({
    where: { code: ENTERPRISE_TEMPLATE_CODE },
    select: { features: { orderBy: { displayOrder: 'asc' } } },
  });
  const base: OfferFeature[] = template?.features.length
    ? template.features.map((f) => ({
        key: f.key,
        label: f.label,
        kind: f.kind,
        countableLimit: f.countableLimit,
        enumValue: f.enumValue,
        textValue: f.textValue,
        included: f.included,
        displayOrder: f.displayOrder,
        description: f.description,
      }))
    : ENTERPRISE_FEATURES_FALLBACK;
  const seats = Math.max(1, Math.floor(args.seats));
  const extras = offerExtras(args.extras);
  const leftOut = new Set(
    (Object.keys(EXTRA_FEATURE_KEYS) as (keyof OfferExtras)[])
      .filter((k) => !extras[k])
      .map((k) => EXTRA_FEATURE_KEYS[k])
  );
  const features = base
    .filter((f) => !NOT_ON_OFFERS.has(f.key) && !leftOut.has(f.key))
    .map((f) =>
      f.key !== 'feature.multi_seat'
        ? f
        : seats > 1
          ? { ...f, label: `Team accounts for ${seats} people, with roles & permissions` }
          : { ...f, key: 'feature.single_seat', label: 'Single User Access' }
    );
  features.push(
    args.cvUnlocksUnlimited
      ? {
          // What planGate, the contact paywall and the unlock button read as unlimited
          key: 'feature.cv_unlock_unlimited',
          label: 'Unlimited CV Unlocks',
          kind: PlanFeatureKind.BOOLEAN,
          included: true,
          displayOrder: 10,
        }
      : {
          key: 'feature.cv_unlock',
          label: `Access to ${args.cvUnlocks.toLocaleString('en-IN')} Database CVs`,
          kind: PlanFeatureKind.COUNTABLE,
          countableLimit: args.cvUnlocks,
          included: true,
          displayOrder: 10,
        }
  );
  const searchResults = offerSearchResults(args.searchResults);
  features.push(
    searchResults === null
      ? {
          key: 'feature.search_unlimited',
          label: 'Unlimited Search Results',
          kind: PlanFeatureKind.BOOLEAN,
          included: true,
          displayOrder: 20,
        }
      : {
          // Also the most a single search lists (candidate.service getSearchResultCap)
          key: 'feature.search_result',
          label: `${searchResults.toLocaleString('en-IN')} Search Results`,
          kind: PlanFeatureKind.COUNTABLE,
          countableLimit: searchResults,
          included: true,
          displayOrder: 20,
        }
  );
  if (!features.some((f) => f.key === 'feature.advanced_filters')) {
    features.push({
      key: 'feature.advanced_filters',
      label: 'Advanced Filters',
      kind: PlanFeatureKind.BOOLEAN,
      included: true,
      displayOrder: 25,
    });
  }
  return features;
}

/** An offer's search results: a whole number of them, or null for unlimited. */
function offerSearchResults(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return Math.max(1, Math.floor(value));
}

export interface CreateOfferInput {
  quoteRequestId: string;
  basePricePaise: number;
  validityDays: number;
  /** A number of CV unlocks; ignored (0) when `cvUnlocksUnlimited` */
  cvUnlocks: number;
  /** Unlimited CV unlocks (23 Nov 2026) */
  cvUnlocksUnlimited?: boolean;
  /** The price includes GST (the default, as before) or GST is added on top (23 Nov 2026) */
  gstInclusive?: boolean;
  seats?: number;
  /** CV database search results the offer sells; null or left out: unlimited */
  searchResults?: number | null;
  /** Extras left out (23 Nov 2026); all included by default */
  extras?: OfferExtras;
  /** Shown to the customer on their offer and in the email (23 Nov 2026) */
  customerNote?: string;
  /** For Hire Adda staff only (23 Nov 2026) */
  internalNote?: string;
  features?: Prisma.InputJsonValue;
  resources?: Prisma.InputJsonValue;
  expiresAt?: Date | null;
  createdById: string;
}

/** A quote that's finished takes no new offers */
const CLOSED_QUOTE_STATUSES: QuoteRequestStatus[] = [
  QuoteRequestStatus.REJECTED,
  QuoteRequestStatus.CONVERTED,
  QuoteRequestStatus.WITHDRAWN,
];

/**
 * The hidden plan's code: per offer since 23 Nov 2026, so a revised offer on
 * the same quote gets its own plan (the code was the quote's alone, and a
 * second offer failed on the unique code).
 */
function offerPlanCode(quoteId: string): { code: string; slug: string } {
  const quotePart = quoteId.slice(0, 8);
  const offerPart = randomBytes(3).toString('hex');
  return {
    code: `ENT_${quotePart.toUpperCase()}_${offerPart.toUpperCase()}`,
    slug: `enterprise-${quotePart}-${offerPart}`,
  };
}

export async function createCustomPlanOffer(
  input: CreateOfferInput
): Promise<{ offer: CustomPlanOffer; plan: Plan; replaced: number }> {
  const quote = await prisma.quoteRequest.findUnique({
    where: { id: input.quoteRequestId },
    include: { user: { select: { id: true } }, offers: true },
  });
  if (!quote) throw new NotFoundError('Quote not found');
  if (CLOSED_QUOTE_STATUSES.includes(quote.status)) {
    throw new ConflictError(`This quote is ${quote.status.toLowerCase()}: it takes no new offers.`);
  }

  const expiresAt =
    input.expiresAt ??
    new Date(Date.now() + env.BILLING_CUSTOM_OFFER_EXPIRY_DAYS * 24 * 60 * 60 * 1000);

  const cvUnlocksUnlimited = Boolean(input.cvUnlocksUnlimited);
  const cvUnlocks = cvUnlocksUnlimited ? 0 : Math.max(1, Math.floor(input.cvUnlocks));
  const gstInclusive = input.gstInclusive !== false;
  const seats = input.seats ?? 1;
  const extras = offerExtras(input.extras);
  // Search results: a number the super-admin set, or unlimited (22 Nov 2026)
  const searchResults = offerSearchResults(input.searchResults);
  const features = await enterpriseOfferFeatures({
    cvUnlocks,
    cvUnlocksUnlimited,
    seats,
    searchResults,
    extras,
  });
  const customerNote = input.customerNote?.trim() || null;
  const internalNote = input.internalNote?.trim() || null;
  // Offers the customer could still act on: this one replaces them
  const toReplace = quote.offers.filter(isLiveOffer);

  const create = async (codes: { code: string; slug: string }) =>
    prisma.$transaction(async (tx) => {
      // Create a hidden, custom Plan that the user-only Order will reference
      const plan = await tx.plan.create({
        data: {
          code: codes.code,
          slug: codes.slug,
          name: `Enterprise — ${quote.companyName}`,
          category: PlanCategory.EMPLOYER_CV_ENTERPRISE_CUSTOM,
          billingCycle: PlanBillingCycle.ONE_TIME,
          status: PlanStatus.ACTIVE,
          basePricePaise: input.basePricePaise,
          currency: 'INR',
          gstRatePercent: OFFER_GST_PERCENT,
          gstInclusive,
          hsnCode: '998314',
          validityDays: input.validityDays,
          isCustom: true,
          requiresQuote: false, // accepted offer leads directly to checkout
          isPublic: false,
          displayOrder: 999,
          shortDescription: `Custom Enterprise plan for ${quote.companyName}`,
          createdById: input.createdById,
          metadata: {
            quoteRequestId: quote.id,
            cvUnlocks,
            cvUnlocksUnlimited,
            seats,
            searchResults,
            extras,
          } as Prisma.InputJsonValue,
          // Resource entries — added via createMany. A number of search results
          // is a SEARCH_RESULT pool, spent per new candidate seen as on CV Lite
          // and Pro (search-metering.ts); unlimited has none and isn't metered.
          // Unlimited CV unlocks have no pool either (feature.cv_unlock_unlimited).
          resources: {
            create: [
              ...(cvUnlocksUnlimited ? [] : [{ unit: 'CV_UNLOCK' as const, quantity: cvUnlocks }]),
              { unit: 'SEAT', quantity: seats },
              ...(searchResults !== null
                ? [{ unit: 'SEARCH_RESULT' as const, quantity: searchResults }]
                : []),
            ],
          },
          // What the company may do with it: CV Enterprise's features
          features: { create: features },
        },
      });

      const offer = await tx.customPlanOffer.create({
        data: {
          quoteRequestId: quote.id,
          planId: plan.id,
          basePricePaise: input.basePricePaise,
          validityDays: input.validityDays,
          cvUnlocks,
          cvUnlocksUnlimited,
          gstInclusive,
          seats,
          searchResults,
          features: input.features ?? Prisma.JsonNull,
          resources: input.resources ?? Prisma.JsonNull,
          status: CustomPlanOfferStatus.SENT,
          expiresAt,
          createdById: input.createdById,
          metadata: {
            extras,
            customerNote,
            internalNote,
            ...(toReplace.length ? { replaces: toReplace.map((o) => o.id) } : {}),
          } as Prisma.InputJsonValue,
        },
      });

      // Only the newest offer can be accepted: the ones before it end here
      const replacedAt = new Date().toISOString();
      for (const old of toReplace) {
        await endOffer(tx, old, { replacedById: offer.id, replacedAt });
      }

      await tx.quoteRequest.update({
        where: { id: quote.id },
        data: { status: QuoteRequestStatus.NEGOTIATING },
      });

      return { plan, offer };
    });

  let result: { plan: Plan; offer: CustomPlanOffer };
  try {
    result = await create(offerPlanCode(quote.id));
  } catch (err) {
    // The random part of the code clashed (one in millions): once more
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
    result = await create(offerPlanCode(quote.id));
  }

  // Notify the employer if the quote was submitted by a logged-in user.
  // Guest quotes have no account to ping — the sales team contacts them
  // out-of-band via the email/phone captured on the form, and the offer
  // reaches them when the quote is linked to their account.
  if (quote.userId) {
    notifyEmployerOfOffer(quote.userId, result.offer, result.plan, quote.companyName).catch((err) =>
      logger.error('Custom offer notification failed', err)
    );
  } else {
    logger.info('Skipping offer notification — guest quote has no userId', { quoteId: quote.id });
  }

  logger.info('Custom plan offer created', {
    offerId: result.offer.id,
    planId: result.plan.id,
    quoteId: quote.id,
    pricePaise: input.basePricePaise,
    gstInclusive,
    cvUnlocksUnlimited,
    replaced: toReplace.length,
  });

  return { ...result, replaced: toReplace.length };
}

/**
 * Withdraw an offer the customer could still act on (23 Nov 2026): it
 * expires with a note saying who withdrew it and why, and its plan is
 * archived so checkout refuses it. A quote whose accepted offer this was goes
 * back to negotiating.
 */
export async function withdrawOffer(args: {
  offerId: string;
  actorId: string;
  reason?: string;
}): Promise<CustomPlanOffer> {
  const offer = await prisma.customPlanOffer.findUnique({
    where: { id: args.offerId },
    include: { quoteRequest: { select: { id: true, status: true } } },
  });
  if (!offer) throw new NotFoundError('Offer not found');
  if (!isLiveOffer(offer)) {
    throw new ConflictError(
      offer.acceptedOrderId
        ? 'This offer has been paid for: it can no longer be withdrawn.'
        : `This offer is ${offer.status.toLowerCase()} already.`
    );
  }
  await prisma.$transaction(async (tx) => {
    await endOffer(tx, offer, {
      withdrawnAt: new Date().toISOString(),
      withdrawnById: args.actorId,
      withdrawnReason: args.reason?.trim() || null,
    });
    if (offer.quoteRequest.status === QuoteRequestStatus.ACCEPTED) {
      await tx.quoteRequest.update({
        where: { id: offer.quoteRequestId },
        data: { status: QuoteRequestStatus.NEGOTIATING },
      });
    }
  });
  logger.info('Custom plan offer withdrawn', { offerId: offer.id, by: args.actorId });
  return prisma.customPlanOffer.findUniqueOrThrow({ where: { id: offer.id } });
}

/**
 * The customer's offer, through the billing notifications (CUSTOM_PLAN_OFFER):
 * in-app, push, the offer email and WhatsApp `billing_custom_quote_ready`.
 * Until 11 Nov 2026 it listed email and WhatsApp here and sent neither.
 */
async function notifyEmployerOfOffer(
  userId: string,
  offer: CustomPlanOffer,
  plan: Plan,
  companyName: string
): Promise<void> {
  const { sendBillingNotification } = await import('./billing-notification.service');
  const meta = jsonObject(offer.metadata);
  const customerNote = typeof meta.customerNote === 'string' ? meta.customerNote : null;
  const totalPaise = offerTotalPaise(offer.basePricePaise, offer.gstInclusive);
  // What the plan includes, as the customer's offer card lists it (the offer
  // still goes out without the list if it can't be read)
  let inclusions: string[] = [];
  try {
    inclusions = (
      await prisma.planFeature.findMany({
        where: { planId: plan.id, included: true },
        orderBy: { displayOrder: 'asc' },
        select: { label: true },
      })
    ).map((f) => f.label);
  } catch (err) {
    logger.warn('Offer inclusions unavailable for the notification', {
      offerId: offer.id,
      err: err instanceof Error ? err.message : err,
    });
  }
  const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN')}`;
  const price = offer.gstInclusive
    ? rupees(offer.basePricePaise)
    : `${rupees(offer.basePricePaise)} + GST (${rupees(totalPaise)} in all)`;
  await sendBillingNotification({
    userId,
    kind: 'CUSTOM_PLAN_OFFER',
    refType: 'OFFER',
    refId: offer.id,
    title: 'Your enterprise plan offer is ready',
    message: `Custom plan for ${price} · ${offer.cvUnlocksUnlimited ? 'unlimited CV unlocks' : `${offer.cvUnlocks} CV unlocks`} · ${offer.searchResults === null ? 'unlimited search' : `${offer.searchResults.toLocaleString('en-IN')} search results`} · ${offer.validityDays} days validity. Accept and pay anytime before ${offer.expiresAt ? istDate(offer.expiresAt) : '7 days'}.`,
    link: `/billing/quote/${offer.quoteRequestId}`,
    metadata: {
      offerId: offer.id,
      planCode: plan.code,
      companyName,
      // What they pay (GST included either way); the price before GST beside it
      totalPaise,
      basePricePaise: offer.basePricePaise,
      gstInclusive: offer.gstInclusive,
      validityDays: offer.validityDays,
      cvUnlocks: offer.cvUnlocks,
      cvUnlocksUnlimited: offer.cvUnlocksUnlimited,
      seats: offer.seats,
      // null: unlimited (the email says so)
      searchResults: offer.searchResults,
      inclusions,
      ...(customerNote ? { customerNote } : {}),
      ...(offer.expiresAt ? { offerExpiresAt: offer.expiresAt.toISOString() } : {}),
    },
  });
}

export async function acceptOffer(args: {
  offerId: string;
  userId: string;
}): Promise<{ planCode: string }> {
  const offer = await prisma.customPlanOffer.findUnique({
    where: { id: args.offerId },
    include: { quoteRequest: true, plan: true },
  });
  if (!offer) throw new NotFoundError('Offer not found');
  if (offer.quoteRequest.userId !== args.userId) {
    throw new AppError('Offer does not belong to you', 403, 'FORBIDDEN');
  }
  if (offer.status !== CustomPlanOfferStatus.SENT) {
    throw new BadRequestError(`Offer is ${offer.status.toLowerCase()} — cannot be accepted`);
  }
  if (offer.expiresAt && offer.expiresAt < new Date()) {
    await prisma.customPlanOffer.update({
      where: { id: offer.id },
      data: { status: CustomPlanOfferStatus.EXPIRED },
    });
    throw new BadRequestError('Offer has expired');
  }
  if (!offer.plan) throw new ConflictError('Offer has no linked plan — contact support');
  // Replaced by a newer offer, withdrawn or its quote closed (23 Nov 2026)
  if (
    offer.plan.status !== PlanStatus.ACTIVE ||
    CLOSED_QUOTE_STATUSES.includes(offer.quoteRequest.status)
  ) {
    throw new BadRequestError('This offer is no longer available. Please check your latest offer.');
  }

  await prisma.customPlanOffer.update({
    where: { id: offer.id },
    data: { status: CustomPlanOfferStatus.ACCEPTED, acceptedAt: new Date() },
  });
  await prisma.quoteRequest.update({
    where: { id: offer.quoteRequestId },
    data: { status: QuoteRequestStatus.ACCEPTED },
  });

  return { planCode: offer.plan.code };
}

// =====================================================================
// Checkout of an accepted offer (23 Nov 2026)
// =====================================================================

/**
 * An accepted offer's plan, for its checkout page. The plan is hidden, so the
 * public plan-by-code route never returned it and checkout showed "Plan not
 * found" (until 23 Nov 2026). Only the quote's company, after accepting.
 */
export async function getOfferPlanForUser(code: string, userId: string) {
  const offer = await prisma.customPlanOffer.findFirst({
    where: {
      plan: { code, isCustom: true },
      quoteRequest: { userId },
      status: CustomPlanOfferStatus.ACCEPTED,
      acceptedOrderId: null,
    },
    select: { planId: true, plan: { select: { status: true } } },
  });
  if (!offer?.planId || offer.plan?.status !== PlanStatus.ACTIVE) {
    throw new NotFoundError('Plan not found');
  }
  const { getPlanDtoById } = await import('./plan.service');
  const plan = await getPlanDtoById(offer.planId);
  if (!plan) throw new NotFoundError('Plan not found');
  return plan;
}

/**
 * Before an order for a custom offer's plan: only the company the offer was
 * made to, once it accepted it, and only once. Before 23 Nov 2026 any account
 * that knew the plan's code could buy it. A custom plan that came from no
 * offer is left to the usual rules.
 */
export async function assertOfferPlanPurchasable(planId: string, userId: string): Promise<void> {
  const offer = await prisma.customPlanOffer.findFirst({
    where: { planId },
    select: {
      status: true,
      acceptedOrderId: true,
      quoteRequest: { select: { userId: true } },
    },
  });
  if (!offer) return;
  if (offer.quoteRequest.userId !== userId) {
    throw new AppError('This plan was made for another company.', 403, 'FORBIDDEN');
  }
  if (offer.status !== CustomPlanOfferStatus.ACCEPTED) {
    throw new BadRequestError('Accept the offer on your quote page before paying for it.');
  }
  if (offer.acceptedOrderId) {
    throw new ConflictError('This offer has been paid for already.');
  }
}

/**
 * A custom offer's plan was paid (entitlement.service grantEntitlementForOrder):
 * the offer keeps its order and the quote is converted, so staff and the
 * customer see it paid. Idempotent; it never fails the grant.
 */
export async function markOfferPaid(planId: string, orderId: string): Promise<void> {
  const offer = await prisma.customPlanOffer.findFirst({
    where: { planId },
    select: { id: true, quoteRequestId: true, acceptedOrderId: true, acceptedAt: true },
  });
  if (!offer || offer.acceptedOrderId) return;
  await prisma.$transaction([
    prisma.customPlanOffer.update({
      where: { id: offer.id },
      data: {
        acceptedOrderId: orderId,
        status: CustomPlanOfferStatus.ACCEPTED,
        acceptedAt: offer.acceptedAt ?? new Date(),
      },
    }),
    prisma.quoteRequest.update({
      where: { id: offer.quoteRequestId },
      data: { status: QuoteRequestStatus.CONVERTED },
    }),
  ]);
  logger.info('Custom plan offer paid', { offerId: offer.id, orderId });
}

// =====================================================================
// Guest quotes ↔ accounts (23 Nov 2026)
// =====================================================================

/**
 * Give guest quotes to an account: the quote shows on its quote page and its
 * offer can be accepted there (it needs the account the quote is on). Kept on
 * the company owner, as every quote is. The account hears of an offer
 * waiting, which a guest never could.
 */
async function attachQuotes(
  quoteIds: string[],
  userId: string,
  via: 'signup' | 'staff',
  actorId: string | null
): Promise<number> {
  if (quoteIds.length === 0) return 0;
  const { resolveBillingUserId } = await import('./entitlement.service');
  const ownerId = await resolveBillingUserId(userId);
  const { count } = await prisma.quoteRequest.updateMany({
    where: { id: { in: quoteIds }, userId: null },
    data: { userId: ownerId },
  });
  if (count === 0) return 0;

  const { AuditService } = await import('./audit.service');
  void AuditService.log({
    action: 'QUOTE_ACCOUNT_LINKED',
    entity: 'QuoteRequest',
    entityId: quoteIds.length === 1 ? quoteIds[0] : undefined,
    performedBy: actorId,
    details: { quoteIds, userId: ownerId, via },
  });

  // An offer waiting on a linked quote reaches its new owner now
  const quotes = await prisma.quoteRequest.findMany({
    where: { id: { in: quoteIds }, userId: ownerId },
    include: { offers: { orderBy: { createdAt: 'desc' }, include: { plan: true } } },
  });
  for (const quote of quotes) {
    const live = quote.offers.find(
      (o) => o.status === CustomPlanOfferStatus.SENT && o.plan?.status === PlanStatus.ACTIVE
    );
    if (live?.plan) {
      notifyEmployerOfOffer(ownerId, live, live.plan, quote.companyName).catch((err) =>
        logger.error('Linked-quote offer notification failed', err)
      );
    }
  }
  logger.info('Guest quotes linked to an account', { count, userId: ownerId, via });
  return count;
}

/**
 * When an employer signs up (their email confirmed: auth.service verifyEmail,
 * or a Google or LinkedIn sign-up), the quotes they sent as a guest with that
 * email become theirs. Never throws.
 */
export async function linkGuestQuotesToUser(userId: string, email: string): Promise<number> {
  try {
    const quotes = await prisma.quoteRequest.findMany({
      where: { userId: null, email: { equals: email.trim(), mode: 'insensitive' } },
      select: { id: true },
    });
    return await attachQuotes(
      quotes.map((q) => q.id),
      userId,
      'signup',
      userId
    );
  } catch (err) {
    logger.warn('Linking guest quotes failed', {
      userId,
      err: err instanceof Error ? err.message : err,
    });
    return 0;
  }
}

/**
 * Staff link a guest quote to an employer account by its email (the quote
 * page's "Link to account"). A quote already on an account isn't moved.
 */
export async function linkQuoteToAccount(args: {
  quoteId: string;
  email: string;
  actorId: string;
}): Promise<{ userId: string }> {
  const quote = await prisma.quoteRequest.findUnique({
    where: { id: args.quoteId },
    select: { id: true, userId: true },
  });
  if (!quote) throw new NotFoundError('Quote not found');
  if (quote.userId) throw new ConflictError('This quote is on an account already.');
  const user = await prisma.user.findFirst({
    where: { email: { equals: args.email.trim(), mode: 'insensitive' }, role: Role.EMPLOYER },
    select: { id: true, isActive: true },
  });
  if (!user) throw new NotFoundError('No employer account uses that email.');
  if (!user.isActive) throw new BadRequestError('That employer account is closed.');
  await attachQuotes([quote.id], user.id, 'staff', args.actorId);
  const linked = await prisma.quoteRequest.findUniqueOrThrow({
    where: { id: quote.id },
    select: { userId: true },
  });
  return { userId: linked.userId! };
}

// AppError re-export keeps imports tidy
export { AppError };
