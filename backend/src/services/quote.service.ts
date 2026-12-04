/**
 * Quote intake + custom plan offer flow, for CV Enterprise and (27 Nov 2026)
 * Assisted Hiring: a quote's `kind` (docs/assisted-hiring-quotes/PLAN.md).
 *
 *   1. Employer (or a guest) submits a quote request (/billing/quote, or
 *      /billing/quote/assisted-hiring with the roles they hire for)
 *   2. The customer is told it arrived; all super-admins are notified across
 *      channels (email, WA, push, in-app)
 *   3. Super-admin reviews the queue, contacts the employer
 *   4. Super-admin builds a custom plan offer — creates a hidden Plan +
 *      CustomPlanOffer row. CV Enterprise: price, validity, CV unlocks, seats,
 *      search (enterpriseOfferFeatures). Assisted Hiring: price, the service's
 *      days, and the roles with the candidates promised for each
 *      (assistedHiringOfferFeatures)
 *   5. The offer reaches the employer on every channel; a guest is emailed it
 *   6. Employer accepts → backend creates a normal Order against the hidden
 *      Plan → standard Razorpay checkout takes over. Paying an Assisted Hiring
 *      offer opens its request, with the offer's roles
 *   7. An offer ends unpaid at its expiry (accept, checkout and payment refuse
 *      it after; the daily sweep expires it and reminds a day before)
 */
import { randomBytes } from 'crypto';
import { prisma } from '../config/prisma';
import {
  Prisma,
  QuoteKind,
  QuoteRequestStatus,
  CustomPlanOfferStatus,
  EntitlementStatus,
  PlanCategory,
  PlanBillingCycle,
  PlanFeatureKind,
  PlanStatus,
  ResourceUnit,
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
import { toE164 } from '../utils/phone';
import {
  HIRING_TIMELINE_LABEL,
  customerOfferRoles,
  levelForBand,
  offerRolesFromQuote,
  profileRule,
  readOfferRoles,
  readRequirements,
  requirementsSummary,
  roleDetail,
  rolesPhrase,
  totalProfiles,
  totalVacancies,
  type AssistedHiringRequirements,
  type OfferRole,
} from './assisted-hiring-roles';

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

/**
 * An offer past its expiry (27 Nov 2026). Until then an accepted offer could
 * be opened at checkout and paid after its expiry date, for either kind: only
 * accepting checked it.
 */
function isPastExpiry(offer: Pick<CustomPlanOffer, 'expiresAt'>, now = new Date()): boolean {
  return Boolean(offer.expiresAt && offer.expiresAt.getTime() <= now.getTime());
}

/** The days an Assisted Hiring offer's service runs by default (the settings say) */
async function assistedHiringDefaults() {
  const { getAssistedHiringSettings } = await import('./assisted-hiring-settings.service');
  return getAssistedHiringSettings();
}

/**
 * How many candidates a role usually gets, by its level and vacancies (30 Nov
 * 2026): the quote form says the number an offer would suggest. It had its
 * own copy of the figures, which Settings never changed.
 */
export async function assistedHiringProfileRule() {
  const { delivery } = await assistedHiringDefaults();
  return profileRule(delivery);
}

// =====================================================================
// Submit a quote (employer-facing)
// =====================================================================

export interface SubmitQuoteInput {
  // Nullable — guests submit from the public pricing page without an
  // account. Only authenticated callers attach their userId.
  userId: string | null;
  /** Who sent it, when signed in (a team member asks on its owner's account, `userId`) */
  submittedById?: string | null;
  /** CV Enterprise unless said (27 Nov 2026) */
  kind?: QuoteKind;
  /** Assisted Hiring: the roles and the rest of its form */
  requirements?: AssistedHiringRequirements;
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
  const kind = input.kind ?? QuoteKind.CV_ENTERPRISE;
  const requirements = kind === QuoteKind.ASSISTED_HIRING ? (input.requirements ?? null) : null;
  if (kind === QuoteKind.ASSISTED_HIRING && !requirements?.roles.length) {
    throw new BadRequestError('Add at least one role you are hiring for.');
  }

  const quote = await prisma.quoteRequest.create({
    data: {
      kind,
      userId: input.userId,
      companyName: input.companyName,
      contactPerson: input.contactPerson,
      designation: input.designation ?? null,
      email: input.email,
      phone: input.phone,
      employeeRange: input.employeeRange ?? null,
      // An Assisted Hiring quote's roles in a line each, for the list and
      // anything that reads only the text
      hiringNeed: requirements ? requirementsSummary(requirements) : (input.hiringNeed ?? null),
      requiredCvCount: requirements ? null : (input.requiredCvCount ?? null),
      validityDays: requirements ? null : (input.validityDays ?? null),
      expectedSeats: requirements ? null : (input.expectedSeats ?? null),
      currentToolStack: requirements ? null : (input.currentToolStack ?? null),
      budgetRange: input.budgetRange ?? null,
      additionalNotes: input.additionalNotes ?? null,
      ...(requirements
        ? {
            requirements: requirements as unknown as Prisma.InputJsonValue,
            rolesCount: requirements.roles.length,
            totalVacancies: totalVacancies(requirements.roles),
          }
        : {}),
      status: QuoteRequestStatus.NEW,
      slaDueAt,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      ...(input.submittedById && input.submittedById !== input.userId
        ? { metadata: { submittedById: input.submittedById } }
        : {}),
    },
  });

  // Fan out notifications to super-admins (best-effort; never block quote creation)
  await notifySuperAdminsOfQuote(quote).catch((err) => {
    logger.error('Quote notification fan-out failed', err);
  });
  // The customer hears it arrived (27 Nov 2026: they heard nothing before)
  const { confirmQuoteReceived } = await import('./quote-notify');
  await confirmQuoteReceived(quote, { submittedById: input.submittedById ?? null });

  logger.info('Quote submitted', {
    quoteId: quote.id,
    kind,
    userId: input.userId,
    companyName: input.companyName,
    ...(requirements ? { roles: quote.rolesCount, vacancies: quote.totalVacancies } : {}),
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
  // email and WhatsApp `billing_quote_received` (an Assisted Hiring quote:
  // its own email and `assisted_hiring_quote_submitted`, the renderer reads
  // `kind`). Until 11 Nov 2026 it listed email and WhatsApp here and sent
  // neither.
  const { sendBillingNotification } = await import('./billing-notification.service');
  const respondBy = quote.slaDueAt ? istTime(quote.slaDueAt) : 'within 24 hours';
  const requirements =
    quote.kind === QuoteKind.ASSISTED_HIRING ? readRequirements(quote.requirements) : null;
  const what = requirements
    ? {
        title: `New Assisted Hiring quote: ${quote.companyName}`,
        message: `${quote.contactPerson} (${quote.email}) is hiring for ${rolesPhrase(requirements.roles)}: ${totalVacancies(requirements.roles)} ${totalVacancies(requirements.roles) === 1 ? 'vacancy' : 'vacancies'} in all. Respond by ${respondBy}.`,
        extra: {
          kind: QuoteKind.ASSISTED_HIRING,
          // What the email lists (small: the full form stays on the quote)
          roles: requirements.roles.map((r) => ({
            title: r.title,
            vacancies: r.vacancies,
            detail: roleDetail(r) || null,
          })),
          timeline: HIRING_TIMELINE_LABEL[requirements.hiringTimeline],
          ...(quote.slaDueAt ? { respondBy: quote.slaDueAt.toISOString() } : {}),
        },
      }
    : {
        title: `New CV Enterprise quote: ${quote.companyName}`,
        message: `${quote.contactPerson} (${quote.email}) wants ${quote.requiredCvCount ?? 'custom'} CV access. Respond by ${respondBy}.`,
        extra: {
          kind: QuoteKind.CV_ENTERPRISE,
          hiringNeed: quote.hiringNeed ?? '',
          cvCount: quote.requiredCvCount ?? 0,
        },
      };
  for (const admin of superAdmins) {
    await sendBillingNotification({
      userId: admin.id,
      kind: 'QUOTE_RECEIVED',
      refType: 'QUOTE',
      refId: quote.id,
      title: what.title,
      message: what.message,
      link: `/super-admin/billing/quotes/${quote.id}`,
      metadata: {
        ...workItem('quote', quote.id),
        companyName: quote.companyName,
        contactPerson: quote.contactPerson,
        contactEmail: quote.email,
        contactPhone: quote.phone,
        ...what.extra,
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
  // Ended at its expiry while unpaid (27 Nov 2026): the sweep marks it, and
  // until it runs the page reads the date
  const lapsed =
    !offer.acceptedOrderId &&
    (typeof meta.expiredAt === 'string' ||
      ((offer.status === CustomPlanOfferStatus.SENT ||
        offer.status === CustomPlanOfferStatus.ACCEPTED) &&
        isPastExpiry(offer)));
  return {
    ...rest,
    status: lapsed ? CustomPlanOfferStatus.EXPIRED : offer.status,
    totalPaise: offerTotalPaise(offer.basePricePaise, offer.gstInclusive),
    customerNote: typeof meta.customerNote === 'string' ? meta.customerNote : null,
    inclusions: plan?.features.map((f) => f.label) ?? [],
    // Assisted Hiring (27 Nov 2026): the roles it sells, each with its candidates
    hiringRoles: customerOfferRoles(offer.hiringRoles),
    paid: Boolean(offer.acceptedOrderId),
    replaced: typeof meta.replacedById === 'string',
    withdrawn: typeof meta.withdrawnAt === 'string',
    expired: lapsed,
    // Checkout takes it once accepted (and not paid yet, nor past its expiry)
    planCode:
      offer.status === CustomPlanOfferStatus.ACCEPTED && !offer.acceptedOrderId && !lapsed
        ? (plan?.code ?? null)
        : null,
  };
}

/**
 * A quote for its customer: what they asked, its status and our offers. The
 * rejection reason staff gave is theirs to read; the IP address, browser,
 * assignee and staff notes are not.
 */
/** The Assisted Hiring request a paid quote opened (the newest, should there be more) */
const USER_REQUEST_SELECT = {
  orderBy: { createdAt: 'desc' as const },
  take: 1,
  select: { id: true, status: true, expiresAt: true },
};

type UserQuoteRow = QuoteRequest & {
  offers: UserOfferRow[];
  assistedHiringRequests: Array<{ id: string; status: string; expiresAt: Date | null }>;
};

function toUserQuote(quote: UserQuoteRow): Omit<
  QuoteRequest,
  'ipAddress' | 'userAgent' | 'assignedToId' | 'metadata' | 'requirements'
> & {
  rejectionReason: string | null;
  requirements: AssistedHiringRequirements | null;
  assistedHiringRequest: { id: string; status: string; expiresAt: Date | null } | null;
  offers: ReturnType<typeof toUserOffer>[];
} {
  const meta = jsonObject(quote.metadata);
  const {
    ipAddress: _ip,
    userAgent: _ua,
    assignedToId: _assignee,
    metadata: _metadata,
    requirements: _requirements,
    assistedHiringRequests,
    offers,
    ...rest
  } = quote;
  return {
    ...rest,
    rejectionReason:
      quote.status === QuoteRequestStatus.REJECTED && typeof meta.rejectionReason === 'string'
        ? meta.rejectionReason
        : null,
    // Assisted Hiring (27 Nov 2026): the roles they asked for, and the request
    // their paid offer opened
    requirements:
      quote.kind === QuoteKind.ASSISTED_HIRING ? readRequirements(quote.requirements) : null,
    assistedHiringRequest: assistedHiringRequests[0] ?? null,
    offers: offers.map(toUserOffer),
  };
}

export async function listQuotesForUser(userId: string, kind?: QuoteKind) {
  const quotes = await prisma.quoteRequest.findMany({
    where: { userId, ...(kind ? { kind } : {}) },
    orderBy: { createdAt: 'desc' },
    include: {
      offers: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: USER_OFFER_INCLUDE,
      },
      assistedHiringRequests: USER_REQUEST_SELECT,
    },
  });
  return quotes.map(toUserQuote);
}

export async function getQuoteForUser(quoteId: string, userId: string) {
  const quote = await prisma.quoteRequest.findFirst({
    where: { id: quoteId, userId },
    include: {
      offers: { orderBy: { createdAt: 'desc' }, include: USER_OFFER_INCLUDE },
      assistedHiringRequests: USER_REQUEST_SELECT,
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
  /** CV Enterprise or Assisted Hiring (27 Nov 2026); both when left out */
  kind?: QuoteKind;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<{ items: QuoteRequest[]; total: number }> {
  const page = Math.max(1, args.page ?? 1);
  const limit = Math.min(100, Math.max(1, args.limit ?? 50));
  const where: Prisma.QuoteRequestWhereInput = {};
  if (args.status) where.status = args.status;
  if (args.kind) where.kind = args.kind;
  if (args.search) {
    where.OR = [
      { companyName: { contains: args.search, mode: 'insensitive' } },
      { email: { contains: args.search, mode: 'insensitive' } },
      { contactPerson: { contains: args.search, mode: 'insensitive' } },
      // What they hire for (an Assisted Hiring quote's roles are in it, 27 Nov 2026)
      { hiringNeed: { contains: args.search, mode: 'insensitive' } },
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
      // The Assisted Hiring requests its paid offers opened (27 Nov 2026)
      assistedHiringRequests: {
        orderBy: { createdAt: 'desc' },
        select: { id: true, status: true, createdAt: true, expiresAt: true, offerId: true },
      },
    },
  });
  if (!quote) throw new NotFoundError('Quote not found');

  // Assisted Hiring: the form read back, and the roles a new offer starts
  // from (each with the candidates the settings suggest)
  const requirements =
    quote.kind === QuoteKind.ASSISTED_HIRING ? readRequirements(quote.requirements) : null;
  const assisted =
    quote.kind === QuoteKind.ASSISTED_HIRING
      ? await (async () => {
          const settings = await assistedHiringDefaults();
          return {
            suggestedRoles: offerRolesFromQuote(requirements, settings.delivery),
            defaultValidityDays: settings.defaults.validityDays,
            profileRule: profileRule(settings.delivery),
          };
        })()
      : null;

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
      : (async () =>
          (await prisma.user.findFirst({
            where: { email: { equals: quote.email, mode: 'insensitive' }, role: Role.EMPLOYER },
            select: { ...STAFF_PERSON, isEmailVerified: true },
          })) ??
          // …or the one whose verified mobile is the quote's phone (27 Nov 2026)
          employerWithVerifiedPhone(quote.phone))(),
  ]);

  return {
    ...quote,
    requirements,
    offers: quote.offers.map((o) => ({ ...o, hiringRoles: readOfferRoles(o.hiringRoles) })),
    assisted,
    accountPlans,
    matchingAccount,
  };
}

/** The employer account whose verified mobile (or WhatsApp) number is `phone` */
async function employerWithVerifiedPhone(phone: string | null | undefined) {
  const e164 = toE164(phone);
  if (!e164) return null;
  // Numbers are kept as typed at sign-up, mostly E.164; the bare national
  // form covers the rest
  const national = e164.startsWith('+91') ? e164.slice(3) : null;
  const forms = [e164, e164.slice(1), ...(national ? [national, `0${national}`] : [])];
  const user = await prisma.user.findFirst({
    where: {
      role: Role.EMPLOYER,
      isActive: true,
      OR: [
        { isMobileVerified: true, mobileNumber: { in: forms } },
        { isWhatsappVerified: true, whatsappNumber: { in: forms } },
        // WhatsApp verified on the mobile number itself
        { isWhatsappVerified: true, whatsappNumber: null, mobileNumber: { in: forms } },
      ],
    },
    select: { ...STAFF_PERSON, isEmailVerified: true },
  });
  return user;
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

// =====================================================================
// Assisted Hiring offers (27 Nov 2026)
// =====================================================================

/** The public Assisted Hiring plan: an offer includes what it lists */
const ASSISTED_HIRING_TEMPLATE_CODE = 'ASSIST_HIRING';

/** What an Assisted Hiring offer sets itself rather than copying from the plan */
const AH_SET_BY_OFFER = new Set([
  'feature.role_support',
  'feature.matched_profiles',
  'feature.assistance_validity',
  'feature.more_profiles',
  'feature.candidate_export',
]);

/** Listed first, before the roles */
const AH_HEAD = ['feature.assisted_hiring', 'feature.requirement_call'];

/** The plan's features as seed-plans.ts defines them, for a database without it */
const AH_FEATURES_FALLBACK: OfferFeature[] = [
  { key: 'feature.assisted_hiring', label: 'Assisted Hiring Service' },
  { key: 'feature.requirement_call', label: 'Requirement Discussion Call' },
  { key: 'feature.post_setup_assist', label: 'Optional job post on Hire Adda (never required)' },
  { key: 'feature.fast_sourcing', label: 'Fast Candidate Sourcing' },
  { key: 'feature.whatsapp_support', label: 'WhatsApp Support' },
].map((f, i) => ({
  ...f,
  kind: PlanFeatureKind.BOOLEAN,
  included: true,
  displayOrder: (i + 1) * 10,
}));

const howMany = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

/**
 * The features of an Assisted Hiring offer's plan: the public plan's (the
 * service, the call, support), and what the offer itself sells: its roles
 * (in all, and one line each with its vacancies and candidates), the
 * candidates in all, more on request, exporting them, and its days. The plan
 * lists them; nothing reads them as limits (the request holds the roles).
 */
export async function assistedHiringOfferFeatures(args: {
  roles: OfferRole[];
  validityDays: number;
}): Promise<OfferFeature[]> {
  const [template, settings] = await Promise.all([
    prisma.plan.findUnique({
      where: { code: ASSISTED_HIRING_TEMPLATE_CODE },
      select: { features: { orderBy: { displayOrder: 'asc' } } },
    }),
    assistedHiringDefaults(),
  ]);
  const base: OfferFeature[] = template?.features.length
    ? template.features
        .filter((f) => f.included && !AH_SET_BY_OFFER.has(f.key))
        .map((f) => ({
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
    : AH_FEATURES_FALLBACK;
  const roles = args.roles;
  const vacancies = totalVacancies(roles);
  const profiles = totalProfiles(roles);
  const days = Math.max(1, Math.floor(args.validityDays));
  const boolean = (key: string, label: string): OfferFeature => ({
    key,
    label,
    kind: PlanFeatureKind.BOOLEAN,
    included: true,
    displayOrder: 0,
  });
  const ordered: OfferFeature[] = [
    ...base.filter((f) => AH_HEAD.includes(f.key)),
    {
      key: 'feature.role_support',
      label: `Hiring for ${howMany(roles.length, 'role')}, ${howMany(vacancies, 'vacancy', 'vacancies')}`,
      kind: PlanFeatureKind.COUNTABLE,
      countableLimit: roles.length,
      included: true,
      displayOrder: 0,
    },
    ...roles.map((r, i) =>
      boolean(
        `feature.hiring_role.${i + 1}`,
        `${r.title}: ${howMany(r.vacancies, 'vacancy', 'vacancies')}, ${howMany(r.profilesCommitted, 'matched candidate')}`
      )
    ),
    {
      key: 'feature.matched_profiles',
      label: `${howMany(profiles, 'matched candidate')} in all, delivered on Hire Adda`,
      kind: PlanFeatureKind.COUNTABLE,
      countableLimit: profiles,
      included: true,
      displayOrder: 0,
    },
    ...(settings.delivery.allowMoreRequest
      ? [boolean('feature.more_profiles', 'Ask once per role for more candidates')]
      : []),
    boolean('feature.candidate_export', 'View, download and export every candidate'),
    ...base.filter((f) => !AH_HEAD.includes(f.key)),
    {
      key: 'feature.assistance_validity',
      label: `${howMany(days, 'Day')} Assistance`,
      kind: PlanFeatureKind.COUNTABLE,
      countableLimit: days,
      included: true,
      displayOrder: 0,
    },
  ];
  // In the order listed (the template's own numbers would interleave the roles)
  return ordered.map((f, i) => ({ ...f, displayOrder: (i + 1) * 5 }));
}

/** An Assisted Hiring offer's hidden plan code, per offer as CV Enterprise's */
function assistedHiringPlanCode(quoteId: string): { code: string; slug: string } {
  const quotePart = quoteId.slice(0, 8);
  const offerPart = randomBytes(3).toString('hex');
  return {
    code: `AH_${quotePart.toUpperCase()}_${offerPart.toUpperCase()}`,
    slug: `assisted-hiring-${quotePart}-${offerPart}`,
  };
}

/**
 * Check an Assisted Hiring offer's roles against the settings (at most the
 * candidates a role may promise: Settings → Assisted Hiring → Candidates per
 * role) and the quote (a brief starts from one of its roles, or blank).
 */
async function checkOfferRoles(
  roles: OfferRole[] | undefined,
  requirements: AssistedHiringRequirements | null
): Promise<OfferRole[]> {
  if (!roles?.length) {
    throw new BadRequestError('Add the roles this offer covers, each with its candidates.');
  }
  const { delivery } = await assistedHiringDefaults();
  const over = roles.find((r) => r.profilesCommitted > delivery.maxProfilesPerRole);
  if (over) {
    throw new BadRequestError(
      `${over.title}: a role can promise at most ${delivery.maxProfilesPerRole} candidates (Settings → Assisted Hiring).`
    );
  }
  const asked = requirements?.roles.length ?? 0;
  const lost = roles.find((r) => typeof r.quoteRole === 'number' && r.quoteRole >= asked);
  if (lost) {
    throw new BadRequestError(
      `${lost.title}: its brief starts from a role that isn't on the quote. Reload the page and try again.`
    );
  }
  return roles.map((r) => ({
    title: r.title.trim(),
    vacancies: r.vacancies,
    // As its band suggests when left blank, as the roles the team adds
    level: r.level ?? levelForBand(r.ctcBand),
    ctcBand: r.ctcBand ?? null,
    profilesCommitted: r.profilesCommitted,
    // Left out only by a page from before it was asked (30 Nov 2026)
    ...(r.quoteRole === undefined ? {} : { quoteRole: r.quoteRole }),
  }));
}

/** The longest an Assisted Hiring offer's service may run */
const AH_MAX_VALIDITY_DAYS = 60;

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
  /**
   * Assisted Hiring (27 Nov 2026): the roles it sells, each with the
   * candidates it promises and the quote's role its brief starts from.
   * Required on an Assisted Hiring quote; the CV fields above are ignored
   * there
   */
  hiringRoles?: OfferRole[];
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
  if (expiresAt.getTime() <= Date.now()) {
    throw new BadRequestError('The offer has to stay open until a date still to come.');
  }

  // An Assisted Hiring quote sells roles and candidates (27 Nov 2026)
  if (quote.kind === QuoteKind.ASSISTED_HIRING) {
    return createAssistedHiringOffer(quote, input, expiresAt);
  }
  if (!input.cvUnlocksUnlimited && !(Number.isFinite(input.cvUnlocks) && input.cvUnlocks > 0)) {
    throw new BadRequestError('Give a number of CV unlocks, or make them unlimited.');
  }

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

  // The employer hears of it: an account on every channel; a guest by email
  // to the quote's address, with the way to sign up for it (27 Nov 2026:
  // until then a guest heard nothing, and the offer waited for staff to link
  // the quote to an account)
  tellCustomerOfOffer(quote, result.offer, result.plan);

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
 * An Assisted Hiring offer (27 Nov 2026): its price, the days its service
 * runs once paid, and its roles, each with the candidates it promises. Like
 * CV Enterprise's it is a hidden plan of its own, in the Assisted Hiring
 * category, so paying it opens a request (assisted-hiring.service
 * createRequestFromOrder) with these roles; its MATCHED_PROFILE_EMAIL
 * credits are the candidates promised in all. It replaces the quote's live
 * offer as CV Enterprise's do.
 */
async function createAssistedHiringOffer(
  quote: QuoteRequest & { offers: CustomPlanOffer[] },
  input: CreateOfferInput,
  expiresAt: Date
): Promise<{ offer: CustomPlanOffer; plan: Plan; replaced: number }> {
  const roles = await checkOfferRoles(input.hiringRoles, readRequirements(quote.requirements));
  const validityDays = Math.floor(input.validityDays);
  if (!(validityDays >= 1 && validityDays <= AH_MAX_VALIDITY_DAYS)) {
    throw new BadRequestError(
      `An Assisted Hiring offer runs 1 to ${AH_MAX_VALIDITY_DAYS} days once paid.`
    );
  }
  const gstInclusive = input.gstInclusive !== false;
  const features = await assistedHiringOfferFeatures({ roles, validityDays });
  const profiles = totalProfiles(roles);
  const customerNote = input.customerNote?.trim() || null;
  const internalNote = input.internalNote?.trim() || null;
  const toReplace = quote.offers.filter(isLiveOffer);

  const create = async (codes: { code: string; slug: string }) =>
    prisma.$transaction(async (tx) => {
      const plan = await tx.plan.create({
        data: {
          code: codes.code,
          slug: codes.slug,
          name: `Assisted Hiring — ${quote.companyName}`.slice(0, 190),
          category: PlanCategory.EMPLOYER_ASSISTED_HIRING,
          billingCycle: PlanBillingCycle.ONE_TIME,
          status: PlanStatus.ACTIVE,
          basePricePaise: input.basePricePaise,
          currency: 'INR',
          gstRatePercent: OFFER_GST_PERCENT,
          gstInclusive,
          hsnCode: '998314',
          validityDays,
          isCustom: true,
          requiresQuote: false, // accepted offer leads directly to checkout
          isPublic: false,
          displayOrder: 999,
          shortDescription: `Assisted Hiring for ${quote.companyName}: ${rolesPhrase(roles)}`.slice(
            0,
            480
          ),
          createdById: input.createdById,
          metadata: {
            quoteRequestId: quote.id,
            kind: QuoteKind.ASSISTED_HIRING,
            // The customer's checkout reads the plan
            hiringRoles: customerOfferRoles(roles),
          } as unknown as Prisma.InputJsonValue,
          // The candidates promised, drawn one per delivered candidate
          // (assisted-hiring.service consumeForDelivery)
          resources: {
            create: [{ unit: ResourceUnit.MATCHED_PROFILE_EMAIL, quantity: profiles }],
          },
          features: { create: features },
        },
      });

      const offer = await tx.customPlanOffer.create({
        data: {
          quoteRequestId: quote.id,
          planId: plan.id,
          basePricePaise: input.basePricePaise,
          validityDays,
          cvUnlocks: 0,
          cvUnlocksUnlimited: false,
          gstInclusive,
          seats: 1,
          searchResults: null,
          hiringRoles: roles as unknown as Prisma.InputJsonValue,
          features: input.features ?? Prisma.JsonNull,
          resources: input.resources ?? Prisma.JsonNull,
          status: CustomPlanOfferStatus.SENT,
          expiresAt,
          createdById: input.createdById,
          metadata: {
            customerNote,
            internalNote,
            ...(toReplace.length ? { replaces: toReplace.map((o) => o.id) } : {}),
          } as Prisma.InputJsonValue,
        },
      });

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
    result = await create(assistedHiringPlanCode(quote.id));
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
    result = await create(assistedHiringPlanCode(quote.id));
  }

  tellCustomerOfOffer(quote, result.offer, result.plan);

  logger.info('Assisted Hiring offer created', {
    offerId: result.offer.id,
    planId: result.plan.id,
    quoteId: quote.id,
    pricePaise: input.basePricePaise,
    gstInclusive,
    roles: roles.length,
    profiles,
    replaced: toReplace.length,
  });
  return { ...result, replaced: toReplace.length };
}

/** What an offer's plan includes, as its customer reads it ([] if it can't be read) */
async function offerInclusions(planId: string, offerId: string): Promise<string[]> {
  try {
    return (
      await prisma.planFeature.findMany({
        where: { planId, included: true },
        orderBy: { displayOrder: 'asc' },
        select: { label: true },
      })
    ).map((f) => f.label);
  } catch (err) {
    logger.warn('Offer inclusions unavailable for the notification', {
      offerId,
      err: err instanceof Error ? err.message : err,
    });
    return [];
  }
}

/**
 * Tell the customer of a new offer, without waiting: the account the quote
 * is on through the billing notifications, a guest by email.
 */
function tellCustomerOfOffer(
  quote: Pick<QuoteRequest, 'id' | 'kind' | 'userId' | 'email' | 'contactPerson' | 'companyName'>,
  offer: CustomPlanOffer,
  plan: Plan
): void {
  if (quote.userId) {
    notifyEmployerOfOffer(quote.userId, offer, plan, quote.companyName, quote.kind).catch((err) =>
      logger.error('Custom offer notification failed', err)
    );
    return;
  }
  void (async () => {
    const meta = jsonObject(offer.metadata);
    const { emailGuestOffer } = await import('./quote-notify');
    await emailGuestOffer(
      quote,
      { ...offer, totalPaise: offerTotalPaise(offer.basePricePaise, offer.gstInclusive) },
      {
        inclusions: await offerInclusions(plan.id, offer.id),
        customerNote: typeof meta.customerNote === 'string' ? meta.customerNote : null,
      }
    );
  })().catch((err) => logger.error('Guest offer email failed', err));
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
  companyName: string,
  kind: QuoteKind = QuoteKind.CV_ENTERPRISE
): Promise<void> {
  const { sendBillingNotification } = await import('./billing-notification.service');
  const meta = jsonObject(offer.metadata);
  const customerNote = typeof meta.customerNote === 'string' ? meta.customerNote : null;
  const totalPaise = offerTotalPaise(offer.basePricePaise, offer.gstInclusive);
  // What the plan includes, as the customer's offer card lists it (the offer
  // still goes out without the list if it can't be read)
  const inclusions = await offerInclusions(plan.id, offer.id);
  const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN')}`;
  const price = offer.gstInclusive
    ? rupees(offer.basePricePaise)
    : `${rupees(offer.basePricePaise)} + GST (${rupees(totalPaise)} in all)`;
  // An Assisted Hiring offer (27 Nov 2026): its roles and candidates, the
  // days its service runs
  if (kind === QuoteKind.ASSISTED_HIRING) {
    const roles = customerOfferRoles(offer.hiringRoles);
    await sendBillingNotification({
      userId,
      kind: 'CUSTOM_PLAN_OFFER',
      refType: 'OFFER',
      refId: offer.id,
      title: 'Your Assisted Hiring offer is ready',
      message: `${price} · ${howMany(roles.length, 'role')}, ${howMany(totalVacancies(roles), 'vacancy', 'vacancies')} · ${howMany(totalProfiles(roles), 'matched candidate')} · ${offer.validityDays} days of service. Accept and pay by ${offer.expiresAt ? istDate(offer.expiresAt) : 'the date on your quote'}.`,
      link: `/billing/quote/${offer.quoteRequestId}`,
      metadata: {
        kind: QuoteKind.ASSISTED_HIRING,
        offerId: offer.id,
        planCode: plan.code,
        companyName,
        totalPaise,
        basePricePaise: offer.basePricePaise,
        gstInclusive: offer.gstInclusive,
        validityDays: offer.validityDays,
        hiringRoles: roles,
        inclusions,
        ...(customerNote ? { customerNote } : {}),
        ...(offer.expiresAt ? { offerExpiresAt: offer.expiresAt.toISOString() } : {}),
      },
    });
    return;
  }
  await sendBillingNotification({
    userId,
    kind: 'CUSTOM_PLAN_OFFER',
    refType: 'OFFER',
    refId: offer.id,
    title: 'Your enterprise plan offer is ready',
    message: `Custom plan for ${price} · ${offer.cvUnlocksUnlimited ? 'unlimited CV unlocks' : `${offer.cvUnlocks} CV unlocks`} · ${offer.searchResults === null ? 'unlimited search' : `${offer.searchResults.toLocaleString('en-IN')} search results`} · ${offer.validityDays} days validity. Accept and pay anytime before ${offer.expiresAt ? istDate(offer.expiresAt) : '7 days'}.`,
    link: `/billing/quote/${offer.quoteRequestId}`,
    metadata: {
      kind: QuoteKind.CV_ENTERPRISE,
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
  if (isPastExpiry(offer)) {
    // It ends now as the sweep would end it: archived plan, quote negotiating
    await expireOffer(offer, offer.quoteRequest.status);
    throw new AppError(
      `This offer ended on ${istDate(offer.expiresAt!)}. Ask us for a new one on your quote page.`,
      410,
      'OFFER_EXPIRED'
    );
  }
  if (!offer.plan) throw new ConflictError('Offer has no linked plan — contact support');
  // Replaced by a newer offer, withdrawn or its quote closed (23 Nov 2026)
  if (
    offer.plan.status !== PlanStatus.ACTIVE ||
    CLOSED_QUOTE_STATUSES.includes(offer.quoteRequest.status)
  ) {
    throw new BadRequestError('This offer is no longer available. Please check your latest offer.');
  }

  // Only while it is still SENT and its plan live: a withdraw or a newer offer
  // landing at the same moment wins (27 Nov 2026: it was read, then written)
  const accepted = await prisma.$transaction(async (tx) => {
    const { count } = await tx.customPlanOffer.updateMany({
      where: {
        id: offer.id,
        status: CustomPlanOfferStatus.SENT,
        plan: { is: { status: PlanStatus.ACTIVE } },
      },
      data: { status: CustomPlanOfferStatus.ACCEPTED, acceptedAt: new Date() },
    });
    if (count === 0) return false;
    await tx.quoteRequest.update({
      where: { id: offer.quoteRequestId },
      data: { status: QuoteRequestStatus.ACCEPTED },
    });
    return true;
  });
  if (!accepted) {
    throw new BadRequestError('This offer is no longer available. Please check your latest offer.');
  }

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
    select: { planId: true, expiresAt: true, plan: { select: { status: true } } },
  });
  if (!offer?.planId || offer.plan?.status !== PlanStatus.ACTIVE) {
    throw new NotFoundError('Plan not found');
  }
  // Checkout refuses an offer past its expiry (27 Nov 2026: it opened, and
  // could be paid, until the sweep or staff ended it)
  if (isPastExpiry(offer)) {
    throw new AppError(
      `This offer ended on ${istDate(offer.expiresAt!)}. Ask us for a new one on your quote page.`,
      410,
      'OFFER_EXPIRED'
    );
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
      expiresAt: true,
      quoteRequest: { select: { userId: true } },
    },
  });
  if (!offer) return;
  if (offer.quoteRequest.userId !== userId) {
    throw new AppError('This plan was made for another company.', 403, 'FORBIDDEN');
  }
  if (offer.acceptedOrderId) {
    throw new ConflictError('This offer has been paid for already.');
  }
  // Past its expiry no new order is made for it (27 Nov 2026). An order made
  // before then is still honoured when it is paid.
  if (isPastExpiry(offer)) {
    throw new AppError(
      `This offer ended on ${istDate(offer.expiresAt!)}. Ask us for a new one on your quote page.`,
      410,
      'OFFER_EXPIRED'
    );
  }
  if (offer.status !== CustomPlanOfferStatus.ACCEPTED) {
    throw new BadRequestError('Accept the offer on your quote page before paying for it.');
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
    select: {
      id: true,
      quoteRequestId: true,
      acceptedOrderId: true,
      acceptedAt: true,
      status: true,
      metadata: true,
      quoteRequest: { select: { id: true, kind: true, companyName: true, assignedToId: true } },
    },
  });
  if (!offer) return;
  if (offer.acceptedOrderId) {
    // A second payment for one offer (two checkouts open at once): it is kept
    // and granted as paid, and the team hears of it to refund one
    if (offer.acceptedOrderId !== orderId) {
      await tellStaffOfOddOfferPayment(offer.quoteRequest, offer.id, orderId, 'paid-twice');
    }
    return;
  }
  // Staff had replaced or withdrawn it while a checkout was open (an order
  // made before its expiry is honoured by design; this one is told too)
  const meta = jsonObject(offer.metadata);
  const endedByStaff =
    offer.status === CustomPlanOfferStatus.EXPIRED &&
    (typeof meta.replacedById === 'string' || typeof meta.withdrawnAt === 'string');
  const marked = await prisma.$transaction(async (tx) => {
    const { count } = await tx.customPlanOffer.updateMany({
      where: { id: offer.id, acceptedOrderId: null },
      data: {
        acceptedOrderId: orderId,
        status: CustomPlanOfferStatus.ACCEPTED,
        acceptedAt: offer.acceptedAt ?? new Date(),
      },
    });
    if (count === 0) return false;
    await tx.quoteRequest.update({
      where: { id: offer.quoteRequestId },
      data: { status: QuoteRequestStatus.CONVERTED },
    });
    // Any other offer still open on the quote ends: it can't be paid as well
    const others = await tx.customPlanOffer.findMany({
      where: {
        quoteRequestId: offer.quoteRequestId,
        id: { not: offer.id },
        acceptedOrderId: null,
        status: { in: [CustomPlanOfferStatus.SENT, CustomPlanOfferStatus.ACCEPTED] },
      },
      select: { id: true, planId: true, metadata: true },
    });
    const endedAt = new Date().toISOString();
    for (const other of others) {
      await endOffer(tx, other, { replacedById: offer.id, replacedAt: endedAt, paidInstead: true });
    }
    return true;
  });
  if (!marked) return;
  logger.info('Custom plan offer paid', { offerId: offer.id, orderId, endedByStaff });
  if (endedByStaff) {
    await tellStaffOfOddOfferPayment(offer.quoteRequest, offer.id, orderId, 'ended');
  }
}

/**
 * A payment staff should look at (27 Nov 2026): on an offer they had replaced
 * or withdrawn, or a second one for an offer already paid. Both are granted
 * as paid (the money was taken); the quote's owner on the team, or every
 * super admin when nobody has it, hears of it to sort it out or refund it.
 */
async function tellStaffOfOddOfferPayment(
  quote: { id: string; kind: QuoteKind; companyName: string; assignedToId: string | null },
  offerId: string,
  orderId: string,
  why: 'ended' | 'paid-twice'
): Promise<void> {
  try {
    const people = quote.assignedToId
      ? [quote.assignedToId]
      : (
          await prisma.user.findMany({
            where: { role: Role.SUPER_ADMIN, isActive: true, isSuspended: false },
            select: { id: true },
          })
        ).map((u) => u.id);
    const { notificationService } = await import('./notification.service');
    for (const userId of people) {
      await notificationService.send({
        userId,
        title:
          why === 'ended'
            ? `Paid after it ended: ${quote.companyName}`
            : `Offer paid twice: ${quote.companyName}`,
        message:
          why === 'ended'
            ? 'A payment came in for an offer that had been replaced or withdrawn, from a checkout opened before. It was honoured and any newer offer ended. Check what they bought.'
            : 'A second payment came in for an offer already paid (two checkouts open at once). Both were granted: refund one if they did not mean to buy twice.',
        type: 'WARNING',
        category: 'billing',
        link: `/super-admin/billing/quotes/${quote.id}`,
        metadata: { quoteRequestId: quote.id, offerId, orderId, why },
        channels: ['in_app'],
      });
    }
  } catch (err) {
    logger.warn('Odd offer payment notice failed', {
      offerId,
      orderId,
      err: err instanceof Error ? err.message : err,
    });
  }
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
  via: 'signup' | 'signin' | 'phone' | 'staff',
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
      (o) =>
        o.status === CustomPlanOfferStatus.SENT &&
        o.plan?.status === PlanStatus.ACTIVE &&
        !isPastExpiry(o)
    );
    if (live?.plan) {
      notifyEmployerOfOffer(ownerId, live, live.plan, quote.companyName, quote.kind).catch((err) =>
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
export async function linkGuestQuotesToUser(
  userId: string,
  email: string,
  via: 'signup' | 'signin' = 'signup'
): Promise<number> {
  try {
    const quotes = await prisma.quoteRequest.findMany({
      where: { userId: null, email: { equals: email.trim(), mode: 'insensitive' } },
      select: { id: true },
    });
    return await attachQuotes(
      quotes.map((q) => q.id),
      userId,
      via,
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
 * At every sign-in (utils/sign-in-checks, 27 Nov 2026): an employer whose
 * email is confirmed gets the quotes sent as a guest with it, as a sign-up
 * does. The guest emails say "Already have one? Sign in with that email", and
 * until now only a sign-up linked them. Never throws.
 */
export async function linkGuestQuotesOnSignIn(userId: string): Promise<number> {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, role: true, isEmailVerified: true, isActive: true, isSuspended: true },
    });
    if (
      !user ||
      user.role !== Role.EMPLOYER ||
      !user.isEmailVerified ||
      !user.isActive ||
      user.isSuspended
    ) {
      return 0;
    }
    return await linkGuestQuotesToUser(userId, user.email, 'signin');
  } catch (err) {
    logger.warn('Linking guest quotes at sign-in failed', {
      userId,
      err: err instanceof Error ? err.message : err,
    });
    return 0;
  }
}

/** How far back a verified number looks for the guest quotes it typed */
const PHONE_LINK_LOOKBACK_DAYS = 180;

/**
 * When an employer verifies a mobile or WhatsApp number (27 Nov 2026), the
 * guest quotes that typed it become theirs, offers included, as an email does
 * on sign-up. The number is proven by its code, so only its owner gets them.
 * A company name is never matched: anyone can type one. Never throws.
 */
export async function linkGuestQuotesByPhone(userId: string, phone: string | null | undefined) {
  try {
    const e164 = toE164(phone);
    if (!e164) return 0;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, isActive: true, isSuspended: true },
    });
    if (!user || user.role !== Role.EMPLOYER || !user.isActive || user.isSuspended) return 0;
    // Phones are kept as typed on the form, so they are compared normalised
    const since = new Date(Date.now() - PHONE_LINK_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
    const guests = await prisma.quoteRequest.findMany({
      where: { userId: null, createdAt: { gte: since } },
      select: { id: true, phone: true },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });
    const ids = guests.filter((q) => toE164(q.phone) === e164).map((q) => q.id);
    return await attachQuotes(ids, userId, 'phone', userId);
  } catch (err) {
    logger.warn('Linking guest quotes by phone failed', {
      userId,
      err: err instanceof Error ? err.message : err,
    });
    return 0;
  }
}

// =====================================================================
// Offers ending (27 Nov 2026)
// =====================================================================

/** The daily sweep reminds of an offer ending within this long */
const EXPIRY_REMINDER_AHEAD_MS = 36 * 60 * 60 * 1000;
/**
 * An offer that ended longer ago than this is ended without telling anyone:
 * the sweep's first run would otherwise send "your offer has ended" for
 * offers weeks old (27 Nov 2026)
 */
const EXPIRY_NOTICE_WITHIN_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * End an offer at its expiry: expired (noted, so its page says why), its plan
 * archived so checkout refuses it, and a quote that had accepted it back to
 * negotiating. True when this call ended it (a paid or ended one is left).
 */
async function expireOffer(
  offer: Pick<CustomPlanOffer, 'id' | 'planId' | 'quoteRequestId' | 'metadata'>,
  quoteStatus: QuoteRequestStatus,
  now = new Date()
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.customPlanOffer.updateMany({
      where: {
        id: offer.id,
        acceptedOrderId: null,
        status: { in: [CustomPlanOfferStatus.SENT, CustomPlanOfferStatus.ACCEPTED] },
      },
      data: {
        status: CustomPlanOfferStatus.EXPIRED,
        metadata: {
          ...jsonObject(offer.metadata),
          expiredAt: now.toISOString(),
        } as Prisma.InputJsonValue,
      },
    });
    if (count === 0) return false;
    if (offer.planId) {
      await tx.plan.update({ where: { id: offer.planId }, data: { status: PlanStatus.ARCHIVED } });
    }
    if (quoteStatus === QuoteRequestStatus.ACCEPTED) {
      await tx.quoteRequest.updateMany({
        where: { id: offer.quoteRequestId, status: QuoteRequestStatus.ACCEPTED },
        data: { status: QuoteRequestStatus.NEGOTIATING },
      });
    }
    return true;
  });
}

const SWEEP_QUOTE_SELECT = {
  id: true,
  kind: true,
  userId: true,
  email: true,
  contactPerson: true,
  companyName: true,
  status: true,
  assignedToId: true,
} as const;

/**
 * The daily offer sweep (jobs/billing-reminder.worker.ts): an offer the
 * customer can still act on is reminded of once when it ends within a day
 * and a half, and ended once it is past its expiry, with a notice to the
 * customer and to whoever on the team has the quote. Both kinds. Each offer
 * is claimed before its notice goes, so a sweep run twice sends once.
 */
export async function sweepCustomOffers(
  now = new Date()
): Promise<{ reminded: number; expired: number }> {
  const { remindOfferExpiring, tellOfferExpired } = await import('./quote-notify');
  let reminded = 0;
  let expired = 0;
  const openStatuses = [CustomPlanOfferStatus.SENT, CustomPlanOfferStatus.ACCEPTED];

  const ending = await prisma.customPlanOffer.findMany({
    where: {
      status: { in: openStatuses },
      acceptedOrderId: null,
      expiresAt: { gt: now, lte: new Date(now.getTime() + EXPIRY_REMINDER_AHEAD_MS) },
      plan: { status: PlanStatus.ACTIVE },
      quoteRequest: { status: { notIn: CLOSED_QUOTE_STATUSES } },
    },
    include: { quoteRequest: { select: SWEEP_QUOTE_SELECT } },
    orderBy: { expiresAt: 'asc' },
    take: 500,
  });
  for (const offer of ending) {
    // Claimed by writing the mark: a second run finds it there
    const claimed = await prisma.$executeRaw`
      UPDATE "CustomPlanOffer"
      SET "metadata" = (CASE WHEN jsonb_typeof("metadata") = 'object' THEN "metadata" ELSE '{}'::jsonb END)
                       || jsonb_build_object('expiryReminderAt', ${now.toISOString()}::text),
          "updatedAt" = NOW()
      WHERE "id" = ${offer.id}
        AND (jsonb_typeof("metadata") IS DISTINCT FROM 'object'
             OR ("metadata"->>'expiryReminderAt') IS NULL)`;
    if (claimed === 0) continue;
    await remindOfferExpiring(offer.quoteRequest, {
      ...offer,
      totalPaise: offerTotalPaise(offer.basePricePaise, offer.gstInclusive),
    });
    reminded += 1;
  }

  const lapsed = await prisma.customPlanOffer.findMany({
    where: { status: { in: openStatuses }, acceptedOrderId: null, expiresAt: { lte: now } },
    include: { quoteRequest: { select: SWEEP_QUOTE_SELECT } },
    orderBy: { expiresAt: 'asc' },
    take: 500,
  });
  for (const offer of lapsed) {
    if (!(await expireOffer(offer, offer.quoteRequest.status, now))) continue;
    expired += 1;
    if (CLOSED_QUOTE_STATUSES.includes(offer.quoteRequest.status)) continue;
    const stale =
      offer.expiresAt !== null &&
      now.getTime() - offer.expiresAt.getTime() > EXPIRY_NOTICE_WITHIN_MS;
    if (stale) continue;
    await tellOfferExpired(offer.quoteRequest, offer);
    await tellAssigneeOfferExpired(offer.quoteRequest, offer.id).catch(() => {});
  }
  if (reminded || expired) logger.info('Custom offers swept', { reminded, expired });
  return { reminded, expired };
}

/** Whoever on the team has the quote hears its offer ended unpaid (in-app) */
async function tellAssigneeOfferExpired(
  quote: { id: string; kind: QuoteKind; companyName: string; assignedToId: string | null },
  offerId: string
): Promise<void> {
  if (!quote.assignedToId) return;
  const { notificationService } = await import('./notification.service');
  await notificationService.send({
    userId: quote.assignedToId,
    title: `Offer ended unpaid: ${quote.companyName}`,
    message: `The ${quote.kind === QuoteKind.ASSISTED_HIRING ? 'Assisted Hiring' : 'CV Enterprise'} offer reached its expiry before it was paid. Send a new one if they are still interested.`,
    type: 'WARNING',
    category: 'billing',
    link: `/super-admin/billing/quotes/${quote.id}`,
    metadata: { quoteRequestId: quote.id, offerId },
    channels: ['in_app'],
  });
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
