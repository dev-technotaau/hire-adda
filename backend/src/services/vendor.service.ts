/**
 * Vendor Connect — an EMPLOYER capability, not a separate role.
 *
 * Any employer who pays for the `VENDOR_CONNECT` plan (₹199/mo) gains
 * vendor powers on top of their employer account: they receive hiring
 * requirements from other employers, appear in the public vendor
 * directory, and can browse other employers' job postings with direct
 * employer contact details (the vendor job board).
 *
 * Models:
 *   - VendorProfile : business profile, services, locations, public flag
 *                     (one per user — keyed on the employer's userId)
 *   - VendorLead    : a lead routed from an employer (or scraped from a
 *                     JobPost). Vendor responds → status RESPONDED.
 *
 * Plan-gating: receiving leads + the job board require
 * `feature.vendor_leads`. Public listing only shows vendors who have an
 * active VENDOR_CONNECT entitlement (we filter at query time).
 */
import { prisma } from '../config/prisma';
import {
  JobStatus,
  ResourceLedgerReason,
  VendorHireOutcome,
  VendorLeadStatus,
  type VendorProfile,
  type VendorLead,
} from '@prisma/client';
import { AppError, NotFoundError, BadRequestError, ConflictError } from '../exceptions';
import { consumeResource, getActiveEntitlementsForUser } from './entitlement.service';
import { AuditService } from './audit.service';
import { relevanceOf } from './vendor-matching';
import { resolveIndiaPlace } from '../ingest/geo/india-places';
import { districtOf, placeLevelOf, placeNamesWithin } from '../ingest/geo/india-districts';
import logger from '../config/logger';

const DAY_MS = 86_400_000;

/**
 * In the directory and in matching: the vendor's own switch is on and Hire
 * Adda staff haven't hidden it. A staff hide is its own column, so the
 * vendor's switch can't undo it (before 4 Nov 2026 both used `isPublic`).
 */
const LISTED = { isPublic: true, hiddenByAdminAt: null } as const;

/** The vendor's own view of its profile leaves out which staff member hid it. */
const OWNER_OMIT = { hiddenByAdminBy: true } as const;
export type OwnVendorProfile = Omit<VendorProfile, 'hiddenByAdminBy'>;

/** "Did you hire through them?" is asked this long after the vendor accepts, and again after a "not yet". */
export const HIRE_FOLLOW_UP_DAYS = 30;
/** Asked at most this many times for one request. */
const MAX_FOLLOW_UPS = 3;
/** Auto-match sends to at most this many vendors (the preview's own cap). */
const MAX_MATCHED_VENDORS = 10;

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 60);
}

async function findUniqueSlug(base: string): Promise<string> {
  const slug = slugify(base) || `vendor-${Date.now().toString(36)}`;
  let candidate = slug;
  let i = 1;
  while (await prisma.vendorProfile.findUnique({ where: { slug: candidate } })) {
    candidate = `${slug}-${i}`;
    i += 1;
    if (i > 100) {
      candidate = `${slug}-${Date.now().toString(36)}`;
      break;
    }
  }
  return candidate;
}

export interface CreateVendorProfileInput {
  businessName: string;
  description?: string;
  logo?: string;
  website?: string;
  contactEmail: string;
  contactPhone: string;
  services?: string[];
  industries?: string[];
  locations?: string[];
  yearsInBusiness?: number;
  teamSize?: number;
}

export async function createOrUpdateProfile(
  userId: string,
  input: CreateVendorProfileInput
): Promise<OwnVendorProfile> {
  if (!input.businessName?.trim()) {
    throw new BadRequestError('businessName is required');
  }
  if (!input.contactEmail?.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input.contactEmail)) {
    throw new BadRequestError('Valid contactEmail is required');
  }
  if (!input.contactPhone?.trim()) {
    throw new BadRequestError('contactPhone is required');
  }

  const existing = await prisma.vendorProfile.findUnique({ where: { userId } });
  if (existing) {
    return prisma.vendorProfile.update({
      where: { id: existing.id },
      omit: OWNER_OMIT,
      data: {
        businessName: input.businessName.trim(),
        description: input.description?.trim() ?? null,
        logo: input.logo ?? null,
        website: input.website?.trim() ?? null,
        contactEmail: input.contactEmail.trim().toLowerCase(),
        contactPhone: input.contactPhone.trim(),
        services: input.services ?? [],
        industries: input.industries ?? [],
        locations: input.locations ?? [],
        yearsInBusiness: input.yearsInBusiness ?? null,
        teamSize: input.teamSize ?? null,
      },
    });
  }
  const slug = await findUniqueSlug(input.businessName);
  return prisma.vendorProfile.create({
    omit: OWNER_OMIT,
    data: {
      userId,
      slug,
      businessName: input.businessName.trim(),
      description: input.description?.trim() ?? null,
      logo: input.logo ?? null,
      website: input.website?.trim() ?? null,
      contactEmail: input.contactEmail.trim().toLowerCase(),
      contactPhone: input.contactPhone.trim(),
      services: input.services ?? [],
      industries: input.industries ?? [],
      locations: input.locations ?? [],
      yearsInBusiness: input.yearsInBusiness ?? null,
      teamSize: input.teamSize ?? null,
    },
  });
}

export async function getMyProfile(userId: string): Promise<OwnVendorProfile | null> {
  return prisma.vendorProfile.findUnique({ where: { userId }, omit: OWNER_OMIT });
}

/**
 * Upload a logo image, run it through Cloudinary's `companyLogo` preset
 * (400×400 fit, auto quality, auto format), and persist the resulting
 * URL on the vendor profile. Old logo is deleted from Cloudinary best-
 * effort to avoid orphaned assets.
 */
export async function uploadLogo(
  userId: string,
  file: Express.Multer.File
): Promise<OwnVendorProfile> {
  const { uploadImage, uploadOptions, deleteImage, extractPublicId } =
    await import('../config/cloudinary');
  const existing = await prisma.vendorProfile.findUnique({
    where: { userId },
    select: { id: true, logo: true },
  });
  const result = await uploadImage(file.buffer, uploadOptions.companyLogo);

  if (existing?.logo) {
    const oldId = extractPublicId(existing.logo);
    if (oldId) void deleteImage(oldId).catch(() => {});
  }

  if (existing) {
    return prisma.vendorProfile.update({
      where: { id: existing.id },
      omit: OWNER_OMIT,
      data: { logo: result.secure_url },
    });
  }
  // No profile yet — caller should hit `createOrUpdateProfile` first.
  // Throw rather than silently creating a malformed row.
  throw new BadRequestError('Set up your business profile before uploading a logo.');
}

export async function setPublicFlag(userId: string, isPublic: boolean): Promise<OwnVendorProfile> {
  const existing = await prisma.vendorProfile.findUnique({ where: { userId } });
  if (!existing) throw new NotFoundError('Vendor profile not found');
  // Hidden by staff: only they list it again. Turning its own switch off still works.
  if (isPublic && existing.hiddenByAdminAt) {
    throw new AppError(
      `Hire Adda has hidden your profile from the directory${
        existing.hiddenByAdminReason ? `: ${existing.hiddenByAdminReason}` : ''
      }. Contact support to have it listed again.`,
      409,
      'VENDOR_HIDDEN_BY_ADMIN'
    );
  }
  return prisma.vendorProfile.update({
    where: { id: existing.id },
    omit: OWNER_OMIT,
    data: { isPublic },
  });
}

// --- Public directory ---

/**
 * Vendors covering a place, by the places they name: a city by its name; a
 * district or a state by any of its towns (a state by its own name too).
 * "Pan India" isn't any one place: those vendors are on the directory itself.
 */
function vendorPlaceCondition(place: string): { has: string } | { hasSome: string[] } {
  const level = placeLevelOf(place);
  if (level.level === 'district') {
    return { hasSome: [...placeNamesWithin({ district: level.district })] };
  }
  if (level.level === 'state') {
    return { hasSome: [...placeNamesWithin({ state: level.state }), level.state] };
  }
  return { has: place };
}

/**
 * The vendor directory's place pages and how many vendors each lists, for the
 * sitemap: every place a listed vendor names as written, and the districts
 * ("Pune District") and states those are in.
 */
export async function listVendorLandings(): Promise<Array<{ name: string; count: number }>> {
  const eligibleUserIds = await getUsersWithActiveVendorListing();
  if (eligibleUserIds.length === 0) return [];
  const vendors = await prisma.vendorProfile.findMany({
    where: { ...LISTED, userId: { in: eligibleUserIds } },
    select: { locations: true },
  });
  const counts = new Map<string, number>();
  for (const { locations } of vendors) {
    const places = new Set<string>();
    for (const name of locations) {
      const place = resolveIndiaPlace(name);
      // A place in India only: "Pan India" names none.
      if (!place?.city && !place?.state) continue;
      places.add(name);
      const district = districtOf(place.city, place.state);
      if (district) places.add(`${district.name} District`);
      if (place.state && !resolveIndiaPlace(place.state)?.city) places.add(place.state);
    }
    for (const place of places) counts.set(place, (counts.get(place) ?? 0) + 1);
  }
  return [...counts].map(([name, count]) => ({ name, count }));
}

export interface ListPublicArgs {
  service?: string;
  location?: string;
  industry?: string;
  query?: string;
  page?: number;
  limit?: number;
}

export async function listPublicVendors(args: ListPublicArgs = {}) {
  const page = Math.max(1, Math.floor(args.page ?? 1));
  const limit = Math.min(50, Math.max(1, Math.floor(args.limit ?? 20)));
  const skip = (page - 1) * limit;

  // Vendor visibility requires:
  //   1. The vendor has flipped their profile public, AND
  //   2. They have an active VENDOR_CONNECT entitlement (feature.vendor_listing).
  // Without both, lapsed subscribers would stay in the directory forever.
  const eligibleUserIds = await getUsersWithActiveVendorListing();
  if (eligibleUserIds.length === 0) {
    return { items: [], pagination: { total: 0, page, limit, pages: 1 } };
  }

  const where: Record<string, unknown> = {
    ...LISTED,
    userId: { in: eligibleUserIds },
  };
  if (args.service) where.services = { has: args.service };
  if (args.location) where.locations = vendorPlaceCondition(args.location);
  if (args.industry) where.industries = { has: args.industry };
  if (args.query) {
    where.OR = [
      { businessName: { contains: args.query, mode: 'insensitive' } },
      { description: { contains: args.query, mode: 'insensitive' } },
    ];
  }
  const [items, total] = await prisma.$transaction([
    prisma.vendorProfile.findMany({
      where,
      orderBy: [{ isVerified: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: limit,
      select: {
        id: true,
        slug: true,
        businessName: true,
        description: true,
        logo: true,
        website: true,
        services: true,
        industries: true,
        locations: true,
        yearsInBusiness: true,
        teamSize: true,
        isVerified: true,
      },
    }),
    prisma.vendorProfile.count({ where }),
  ]);

  // Rating aggregates and recorded hires per card — one batched query each.
  const ids = items.map((i) => i.id);
  const [ratingStats, placements] = await Promise.all([
    getRatingStats(ids),
    getPlacementCounts(ids),
  ]);
  const enriched = items.map((i) => ({
    ...i,
    avgRating: ratingStats.get(i.id)?.avgRating ?? null,
    reviewCount: ratingStats.get(i.id)?.reviewCount ?? 0,
    placements: placements.get(i.id) ?? 0,
  }));

  return {
    items: enriched,
    pagination: { total, page, limit, pages: Math.ceil(total / limit) || 1 },
  };
}

/**
 * Returns the set of vendor userIds with an active VENDOR_CONNECT entitlement
 * (`feature.vendor_listing`). One indexed query — cheap to call per
 * directory request.
 */
async function getUsersWithActiveVendorListing(): Promise<string[]> {
  const rows = await prisma.entitlement.findMany({
    where: {
      status: 'ACTIVE',
      validUntil: { gt: new Date() },
      plan: {
        features: {
          some: { key: 'feature.vendor_listing', included: true },
        },
      },
    },
    select: { userId: true },
    distinct: ['userId'],
  });
  return rows.map((r) => r.userId);
}

export async function getPublicVendorBySlug(slug: string) {
  const v = await prisma.vendorProfile.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
      userId: true,
      businessName: true,
      description: true,
      logo: true,
      website: true,
      contactEmail: true,
      contactPhone: true,
      services: true,
      industries: true,
      locations: true,
      yearsInBusiness: true,
      teamSize: true,
      isVerified: true,
      isPublic: true,
      hiddenByAdminAt: true,
    },
  });
  if (!v || !v.isPublic || v.hiddenByAdminAt) throw new NotFoundError('Vendor not found');

  // Same active-subscription check as the listing endpoint — direct
  // slug visits would otherwise bypass the entitlement filter.
  const eligibleUserIds = await getUsersWithActiveVendorListing();
  if (!eligibleUserIds.includes(v.userId)) {
    throw new NotFoundError('Vendor not found');
  }

  // Rating aggregate (stars) and recorded hires for the public page.
  const [stats, placements] = await Promise.all([
    getRatingStats([v.id]),
    getPlacementCounts([v.id]),
  ]);
  const { hiddenByAdminAt: _hidden, ...profile } = v;
  return {
    ...profile,
    avgRating: stats.get(v.id)?.avgRating ?? null,
    reviewCount: stats.get(v.id)?.reviewCount ?? 0,
    placements: placements.get(v.id) ?? 0,
  };
}

// --- Leads (vendor inbox) ---

export async function listMyLeads(
  userId: string,
  args: { status?: VendorLeadStatus; page?: number; limit?: number } = {}
) {
  const profile = await prisma.vendorProfile.findUnique({ where: { userId } });
  if (!profile) throw new NotFoundError('Set up your vendor profile first');
  const page = Math.max(1, Math.floor(args.page ?? 1));
  const limit = Math.min(50, Math.max(1, Math.floor(args.limit ?? 20)));
  const skip = (page - 1) * limit;
  const where: Record<string, unknown> = { vendorProfileId: profile.id };
  if (args.status) where.status = args.status;
  const [items, total] = await prisma.$transaction([
    prisma.vendorLead.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
      // Which staff member removed a hire stays with staff
      omit: { hireVoidedBy: true },
      include: {
        jobPost: { select: { id: true, title: true, location: true } },
        employer: {
          select: { id: true, firstName: true, lastName: true, email: true },
        },
      },
    }),
    prisma.vendorLead.count({ where }),
  ]);
  // Hires employers recorded against this vendor (all time, whatever the filter)
  const placements = (await getPlacementCounts([profile.id])).get(profile.id) ?? 0;
  return {
    items,
    placements,
    pagination: { total, page, limit, pages: Math.ceil(total / limit) || 1 },
  };
}

export async function respondToLead(args: {
  userId: string;
  leadId: string;
  status: 'RESPONDED' | 'ACCEPTED' | 'DECLINED';
  responseText?: string;
}): Promise<VendorLead> {
  const profile = await prisma.vendorProfile.findUnique({ where: { userId: args.userId } });
  if (!profile) throw new NotFoundError('Vendor profile not found');
  const lead = await prisma.vendorLead.findFirst({
    where: { id: args.leadId, vendorProfileId: profile.id },
  });
  if (!lead) throw new NotFoundError('Lead not found');
  if (lead.status !== VendorLeadStatus.PENDING) {
    throw new ConflictError('This lead has already been answered.');
  }
  const now = new Date();
  const updated = await prisma.vendorLead.update({
    where: { id: lead.id },
    data: {
      status: args.status as VendorLeadStatus,
      responseText: args.responseText ?? null,
      respondedAt: now,
      // An accepted request: a month on, the employer is asked whether they hired through it.
      ...(args.status === 'ACCEPTED'
        ? { followUpAt: new Date(now.getTime() + HIRE_FOLLOW_UP_DAYS * DAY_MS) }
        : {}),
    },
  });

  // Close the loop: notify the requesting employer that their hiring
  // requirement got a vendor response (best-effort, multi-channel).
  void notifyEmployerOfLeadResponse(updated.id, profile.businessName).catch((err) =>
    logger.warn('vendor lead-response notification failed', {
      leadId: updated.id,
      err: err instanceof Error ? err.message : err,
    })
  );

  return updated;
}

async function notifyEmployerOfLeadResponse(
  leadId: string,
  vendorBusinessName: string
): Promise<void> {
  const lead = await prisma.vendorLead.findUnique({
    where: { id: leadId },
    include: {
      employer: { select: { id: true, email: true, firstName: true } },
      jobPost: { select: { title: true } },
    },
  });
  if (!lead?.employer) return;
  const { env } = await import('../config/env');
  const { notificationService } = await import('./notification.service');
  const verb =
    lead.status === VendorLeadStatus.ACCEPTED
      ? 'accepted'
      : lead.status === VendorLeadStatus.DECLINED
        ? 'declined'
        : 'responded to';
  const roleRef = lead.jobPost?.title ? ` for ${lead.jobPost.title}` : '';
  const inboxUrl = `${env.FRONTEND_URL ?? 'https://hireadda.in'}/employer/vendor/requests`;
  const { vendorLeadResponseEmail } = await import('../templates/email/vendor');
  const tmpl = vendorLeadResponseEmail({
    vendorName: vendorBusinessName,
    verb,
    jobTitle: lead.jobPost?.title ?? null,
    responseText: lead.responseText,
    requestsUrl: inboxUrl,
  });
  await notificationService.send({
    userId: lead.employer.id,
    title: `${vendorBusinessName} ${verb} your hiring request`,
    message: `${vendorBusinessName} has ${verb} your hiring requirement${roleRef}.${
      lead.responseText ? ` "${lead.responseText.slice(0, 160)}"` : ''
    }`,
    category: 'vendor_lead_response',
    link: inboxUrl,
    channels: ['in_app', 'email', 'fcm', 'web_push'],
    emailOptions: {
      to: lead.employer.email,
      subject: tmpl.subject,
      html: tmpl.html,
      text: tmpl.text,
    },
  });
  const { vendorLeadResponseWhatsapp } = await import('../templates/whatsapp');
  await notificationService
    .sendWhatsappTemplate(
      lead.employer.id,
      vendorLeadResponseWhatsapp(
        lead.jobPost?.title ?? 'your role',
        vendorBusinessName,
        verb,
        inboxUrl
      ),
      { category: 'vendor_lead_response', method: 'notifyEmployerOfLeadResponse' }
    )
    .catch(() => {});
}

/**
 * Employer-side view of the round trip: the hiring requirements THIS
 * employer has sent to vendors, with each vendor's response. Available to
 * any employer (sending a lead is not gated by the vendor capability).
 */
export async function listSentLeads(
  employerUserId: string,
  args: { status?: VendorLeadStatus; page?: number; limit?: number } = {}
) {
  const page = Math.max(1, Math.floor(args.page ?? 1));
  const limit = Math.min(50, Math.max(1, Math.floor(args.limit ?? 20)));
  const skip = (page - 1) * limit;
  const where: Record<string, unknown> = { employerId: employerUserId };
  if (args.status) where.status = args.status;
  const [items, total] = await prisma.$transaction([
    prisma.vendorLead.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
      // Which staff member removed a hire stays with staff
      omit: { hireVoidedBy: true },
      include: {
        jobPost: { select: { id: true, title: true, slug: true } },
        vendorProfile: {
          select: { id: true, slug: true, businessName: true, logo: true, isVerified: true },
        },
      },
    }),
    prisma.vendorLead.count({ where }),
  ]);
  // Status tallies across ALL of this employer's sent leads (ignores the
  // current status filter so the tab counts stay stable). Kept out of the
  // $transaction tuple above — groupBy's _count typing collapses there.
  const statusGroups = await prisma.vendorLead.groupBy({
    by: ['status'],
    where: { employerId: employerUserId },
    _count: { _all: true },
    orderBy: { status: 'asc' },
  });
  const counts = Object.fromEntries(statusGroups.map((g) => [g.status, g._count._all])) as Record<
    string,
    number
  >;
  // Which of these vendors the employer has reviewed: after a hire the page asks for one.
  const vendorIds = [...new Set(items.map((l) => l.vendorProfileId))];
  const reviewed = new Set(
    vendorIds.length
      ? (
          await prisma.vendorReview.findMany({
            where: { reviewerId: employerUserId, vendorProfileId: { in: vendorIds } },
            select: { vendorProfileId: true },
          })
        ).map((r) => r.vendorProfileId)
      : []
  );
  return {
    items: items.map((l) => ({ ...l, reviewed: reviewed.has(l.vendorProfileId) })),
    counts,
    pagination: { total, page, limit, pages: Math.ceil(total / limit) || 1 },
  };
}

// --- The follow-up: "Did you hire through them?" ---

/** What the employer answers; "not yet" asks again a month later. */
export type HireAnswer = 'HIRED' | 'NOT_HIRED' | 'NOT_YET';

/**
 * The employer says whether an accepted request ended in a hire. A hire is a
 * placement for the vendor (its profile shows the count, the vendor is told);
 * the page then asks for a review. The answer can be changed later.
 */
export async function recordHireOutcome(args: {
  employerUserId: string;
  /** Who clicked (the owner or a team member), for the audit trail */
  actorUserId: string;
  leadId: string;
  answer: HireAnswer;
}) {
  const lead = await prisma.vendorLead.findFirst({
    where: { id: args.leadId, employerId: args.employerUserId },
    include: {
      vendorProfile: { select: { id: true, slug: true, businessName: true } },
    },
  });
  if (!lead) throw new NotFoundError('Request not found');
  if (lead.status !== VendorLeadStatus.ACCEPTED) {
    throw new ConflictError(
      'You can tell us about a hire once the recruitment partner has accepted your request.'
    );
  }
  // Staff removed this hire (fake or mistaken): only they change it now.
  if (lead.hireVoidedAt) {
    throw new ConflictError(
      'Hire Adda has reviewed the hire recorded for this request. Contact support to change it.'
    );
  }
  const now = new Date();
  const hiredBefore = lead.hireOutcome === VendorHireOutcome.HIRED;
  const updated = await prisma.vendorLead.update({
    where: { id: lead.id },
    data:
      args.answer === 'NOT_YET'
        ? {
            hireOutcome: null,
            hireOutcomeAt: null,
            followUpAt:
              lead.followUpCount >= MAX_FOLLOW_UPS
                ? null
                : new Date(now.getTime() + HIRE_FOLLOW_UP_DAYS * DAY_MS),
          }
        : {
            hireOutcome:
              args.answer === 'HIRED' ? VendorHireOutcome.HIRED : VendorHireOutcome.NOT_HIRED,
            hireOutcomeAt: now,
            followUpAt: null,
          },
  });
  void AuditService.log({
    action: 'VENDOR_HIRE_OUTCOME',
    entity: 'VendorLead',
    entityId: lead.id,
    performedBy: args.actorUserId,
    details: {
      vendorProfileId: lead.vendorProfileId,
      answer: args.answer,
      previous: lead.hireOutcome,
    },
  });
  if (args.answer === 'HIRED' && !hiredBefore) {
    void notifyVendorOfPlacement(lead.id).catch((err) =>
      logger.warn('vendor placement notification failed', {
        leadId: lead.id,
        err: err instanceof Error ? err.message : err,
      })
    );
  }
  let review: { slug: string; businessName: string; reviewed: boolean } | null = null;
  if (args.answer === 'HIRED') {
    const existing = await prisma.vendorReview.findUnique({
      where: {
        vendorProfileId_reviewerId: {
          vendorProfileId: lead.vendorProfileId,
          reviewerId: args.employerUserId,
        },
      },
      select: { id: true },
    });
    review = {
      slug: lead.vendorProfile.slug,
      businessName: lead.vendorProfile.businessName,
      reviewed: Boolean(existing),
    };
  }
  return { lead: updated, review };
}

/**
 * Ask employers whose request a vendor accepted a month ago whether they hired
 * through it (daily, see jobs/vendor-lead-expiry.queue.ts). A request accepted
 * before the follow-up existed has no date: it is due a month after the
 * vendor's answer. Each request is claimed before it is asked, so a retry or a
 * second worker never asks twice.
 */
export async function sendHireFollowUps(now = new Date()): Promise<{ asked: number }> {
  const due = {
    status: VendorLeadStatus.ACCEPTED,
    hireOutcome: null,
    OR: [
      { followUpAt: { lte: now } },
      {
        followUpAt: null,
        followUpCount: 0,
        respondedAt: { lte: new Date(now.getTime() - HIRE_FOLLOW_UP_DAYS * DAY_MS) },
      },
    ],
  };
  const leads = await prisma.vendorLead.findMany({
    where: due,
    select: { id: true },
    orderBy: { respondedAt: 'asc' },
    take: 500,
  });
  let asked = 0;
  for (const { id } of leads) {
    const claimed = await prisma.vendorLead.updateMany({
      where: { id, ...due },
      data: { followUpAt: null, followUpSentAt: now, followUpCount: { increment: 1 } },
    });
    if (claimed.count === 0) continue;
    try {
      await notifyEmployerOfHireFollowUp(id);
      asked++;
    } catch (err) {
      logger.warn('vendor hire follow-up failed', {
        leadId: id,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  if (asked > 0) logger.info(`vendor hire follow-up: asked ${asked} employers`);
  return { asked };
}

async function notifyEmployerOfHireFollowUp(leadId: string): Promise<void> {
  const lead = await prisma.vendorLead.findUnique({
    where: { id: leadId },
    include: {
      employer: { select: { id: true, email: true, firstName: true } },
      jobPost: { select: { title: true } },
      vendorProfile: { select: { businessName: true } },
    },
  });
  if (!lead?.employer) return;
  const { env } = await import('../config/env');
  const { notificationService } = await import('./notification.service');
  const { vendorHireFollowUpEmail } = await import('../templates/email/vendor');
  const vendorName = lead.vendorProfile.businessName;
  const requestsUrl = `${env.FRONTEND_URL ?? 'https://hireadda.in'}/employer/vendor/requests?tab=ACCEPTED`;
  const tmpl = vendorHireFollowUpEmail({
    recipientName: lead.employer.firstName ?? undefined,
    vendorName,
    jobTitle: lead.jobPost?.title ?? null,
    requestsUrl,
  });
  await notificationService.send({
    userId: lead.employer.id,
    title: `Did you hire through ${vendorName}?`,
    message: `${vendorName} accepted your hiring request${
      lead.jobPost?.title ? ` for ${lead.jobPost.title}` : ''
    }. Tell us whether you hired through them: it takes one click.`,
    category: 'vendor_hire_followup',
    link: requestsUrl,
    channels: ['in_app', 'email', 'fcm', 'web_push'],
    emailOptions: {
      to: lead.employer.email,
      subject: tmpl.subject,
      html: tmpl.html,
      text: tmpl.text,
    },
  });
}

/** Tell the vendor an employer recorded a hire through it. */
async function notifyVendorOfPlacement(leadId: string): Promise<void> {
  const lead = await prisma.vendorLead.findUnique({
    where: { id: leadId },
    include: {
      jobPost: { select: { title: true } },
      employer: {
        select: {
          firstName: true,
          lastName: true,
          companyProfile: { select: { companyName: true } },
        },
      },
      vendorProfile: {
        select: { slug: true, user: { select: { id: true, email: true, firstName: true } } },
      },
    },
  });
  const vendorUser = lead?.vendorProfile.user;
  if (!lead || !vendorUser) return;
  const { env } = await import('../config/env');
  const { notificationService } = await import('./notification.service');
  const { vendorPlacementEmail } = await import('../templates/email/vendor');
  const employerName =
    lead.employer.companyProfile?.companyName ||
    [lead.employer.firstName, lead.employer.lastName].filter(Boolean).join(' ').trim() ||
    'An employer';
  const base = env.FRONTEND_URL ?? 'https://hireadda.in';
  const leadsUrl = `${base}/employer/vendor/leads`;
  const tmpl = vendorPlacementEmail({
    recipientName: vendorUser.firstName ?? undefined,
    employerName,
    jobTitle: lead.jobPost?.title ?? null,
    leadsUrl,
    profileUrl: `${base}/vendors/${lead.vendorProfile.slug}`,
  });
  await notificationService.send({
    userId: vendorUser.id,
    title: 'A hire through you was recorded',
    message: `${employerName} says they hired through you${
      lead.jobPost?.title ? ` for ${lead.jobPost.title}` : ''
    }. It now counts on your public profile.`,
    category: 'vendor_placement',
    link: leadsUrl,
    channels: ['in_app', 'email', 'fcm', 'web_push'],
    emailOptions: {
      to: vendorUser.email,
      subject: tmpl.subject,
      html: tmpl.html,
      text: tmpl.text,
    },
  });
}

/**
 * A request may link one of the sender's own jobs only: the vendor is shown
 * its title and place, and the requests page links to it. `employerUserId`
 * is the company owner's id (the controller acts as the owner), so a job any
 * of the company's team posted counts.
 */
async function ownJobPostId(employerUserId: string, jobPostId: unknown): Promise<string | null> {
  if (jobPostId === undefined || jobPostId === null || jobPostId === '') return null;
  if (typeof jobPostId !== 'string') throw new BadRequestError('jobPostId must be a job id');
  const job = await prisma.jobPost.findUnique({
    where: { id: jobPostId },
    select: { company: { select: { userId: true } } },
  });
  if (!job || job.company.userId !== employerUserId) {
    throw new BadRequestError('That job isn’t one of your company’s jobs');
  }
  return jobPostId;
}

// --- Employer-side: send a hiring requirement to a vendor ---

export async function sendLeadToVendor(args: {
  vendorSlug: string;
  employerUserId: string;
  requirementText: string;
  contactEmail: string;
  contactPhone?: string;
  jobPostId?: string;
}): Promise<VendorLead> {
  if (!args.requirementText?.trim() || args.requirementText.trim().length < 20) {
    throw new BadRequestError('requirementText must be at least 20 characters');
  }
  const vendor = await prisma.vendorProfile.findUnique({ where: { slug: args.vendorSlug } });
  if (!vendor || !vendor.isPublic || vendor.hiddenByAdminAt) {
    throw new NotFoundError('Vendor not found');
  }
  if (vendor.userId === args.employerUserId) {
    throw new BadRequestError('You cannot send a hiring lead to your own vendor profile');
  }
  const jobPostId = await ownJobPostId(args.employerUserId, args.jobPostId);
  // The receiving vendor must currently hold the Vendor Connect capability,
  // else the lead would land in an inbox they can't open (the directory
  // already hides lapsed vendors, but a stale link could still reach here).
  const vendorEnt = await getActiveEntitlementsForUser(vendor.userId);
  if (!vendorEnt.features['feature.vendor_leads']) {
    throw new BadRequestError('This vendor isn’t accepting hiring requests right now');
  }
  // One open request per (employer, vendor) at a time — prevents spamming
  // the same vendor with duplicate pending requests.
  const existingPending = await prisma.vendorLead.findFirst({
    where: {
      vendorProfileId: vendor.id,
      employerId: args.employerUserId,
      status: VendorLeadStatus.PENDING,
    },
    select: { id: true },
  });
  if (existingPending) {
    throw new ConflictError('You already have a pending request with this vendor');
  }
  const lead = await prisma.vendorLead.create({
    data: {
      vendorProfileId: vendor.id,
      employerId: args.employerUserId,
      requirementText: args.requirementText.trim(),
      contactEmail: args.contactEmail.trim().toLowerCase(),
      contactPhone: args.contactPhone?.trim() ?? null,
      jobPostId,
      expiresAt: new Date(Date.now() + 14 * DAY_MS),
    },
  });

  // Best-effort notify vendor by email so they know to log in.
  void notifyVendorOfNewLead(vendor.id, lead.id).catch((err) =>
    logger.warn('vendor lead email failed', {
      err: err instanceof Error ? err.message : err,
    })
  );
  return lead;
}

async function notifyVendorOfNewLead(vendorProfileId: string, leadId: string): Promise<void> {
  const vendor = await prisma.vendorProfile.findUnique({
    where: { id: vendorProfileId },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          firstName: true,
          whatsappNumber: true,
          mobileNumber: true,
          isWhatsappVerified: true,
        },
      },
    },
  });
  if (!vendor?.user) return;
  const lead = await prisma.vendorLead.findUnique({
    where: { id: leadId },
    include: {
      jobPost: { select: { title: true } },
      employer: { select: { firstName: true, lastName: true } },
    },
  });
  if (!lead) return;
  const { env } = await import('../config/env');
  const { vendorNewLeadEmail } = await import('../templates/email/vendor');
  const { notificationService } = await import('./notification.service');
  const inboxUrl = `${env.FRONTEND_URL ?? 'https://hireadda.in'}/employer/vendor/leads`;
  const employerName =
    [lead.employer?.firstName, lead.employer?.lastName].filter(Boolean).join(' ').trim() ||
    undefined;
  const tmpl = vendorNewLeadEmail({
    recipientName: vendor.user.firstName ?? undefined,
    employerName,
    jobTitle: lead.jobPost?.title ?? undefined,
    requirementPreview: lead.requirementText,
    inboxUrl,
  });
  // Multi-channel fan-out (in-app + push + email) via the central
  // notification service, replacing the prior email-only send. WhatsApp is
  // sent separately below now that the Meta-approved `vendor_new_lead`
  // template exists.
  await notificationService.send({
    userId: vendor.user.id,
    title: 'New hiring lead received',
    message: `${employerName ?? 'A company'} sent you a hiring requirement${
      lead.jobPost?.title ? ` for ${lead.jobPost.title}` : ''
    }.`,
    category: 'vendor_lead',
    link: inboxUrl,
    channels: ['in_app', 'email', 'fcm', 'web_push'],
    emailOptions: {
      to: vendor.user.email,
      subject: tmpl.subject,
      html: tmpl.html,
      text: tmpl.text,
    },
  });

  // Best-effort WhatsApp notify via the Meta-approved `vendor_new_lead`
  // template, through the notification service (verified number, the
  // vendor's WhatsApp setting, inbox opt-outs). Never breaks the lead flow.
  try {
    const { vendorNewLeadWhatsapp } = await import('../templates/whatsapp');
    await notificationService.sendWhatsappTemplate(
      vendor.user.id,
      vendorNewLeadWhatsapp(employerName ?? 'A company', lead.jobPost?.title ?? 'a role', inboxUrl),
      { category: 'vendor_lead', method: 'notifyVendorOfNewLead' }
    );
  } catch (waErr) {
    logger.error('Failed to enqueue WhatsApp vendor_new_lead', waErr);
  }
}

// =====================================================================
// Lead auto-routing — match an employer's requirement to top-N vendors
// =====================================================================

export interface MatchAndSendArgs {
  employerUserId: string;
  requirementText: string;
  contactEmail: string;
  contactPhone?: string;
  jobPostId?: string;
  /** Filter signals — at least one is required for matching to be useful. */
  services?: string[];
  industries?: string[];
  locations?: string[];
  /** Cap on how many vendors receive the lead. Defaults to 3. */
  limit?: number;
  /**
   * If provided, skip matching and send to exactly these vendor profile IDs
   * (still re-validated against the active-subscription filter). Used by
   * the 2-step "preview then confirm" UI so the user-visible ranking
   * matches what actually gets sent.
   */
  vendorIds?: string[];
}

export interface VendorMatchPreview {
  id: string;
  slug: string;
  businessName: string;
  logo: string | null;
  description: string | null;
  services: string[];
  locations: string[];
  industries: string[];
  isVerified: boolean;
  yearsInBusiness: number | null;
  teamSize: number | null;
  /** How well it fits the requirement (vendor-matching.ts); always above zero */
  score: number;
  /** The requested services, places and industries this vendor covers */
  matched: { services: string[]; locations: string[]; industries: string[] };
  /** Hires employers recorded through this vendor */
  placements: number;
}

interface MatchAndSendResult {
  matched: number;
  vendors: Array<{ id: string; slug: string; businessName: string; score: number }>;
}

/**
 * Score vendors against a requirement and return the top-N. Pure read, no
 * side effects: the 2-step UI shows it as the preview, and `matchAndSendLead`
 * calls it when no `vendorIds` are given.
 *
 * Only vendors that cover at least one requested service, place or industry
 * are matched (vendor-matching.ts `relevanceOf`): fit decides the order. The
 * plan's "priority access to new leads" (`feature.vendor_priority_leads`)
 * puts a vendor ahead of an equally good fit without it, then the verified
 * badge, then hires recorded through the vendor. It never makes an unrelated
 * vendor a match: before 4 Nov 2026 it was a +5 that every listed vendor got
 * (they all hold the one plan that grants it), so anyone passed.
 *
 * Vendors must be listed (their switch, no staff hide) and hold an active
 * VENDOR_CONNECT entitlement (as in `listPublicVendors`).
 */
export async function previewMatches(args: {
  services?: string[];
  industries?: string[];
  locations?: string[];
  limit?: number;
  /** Requesting employer — their own vendor profile is never matched. */
  excludeUserId?: string;
}): Promise<{ matches: VendorMatchPreview[] }> {
  const limit = Math.min(MAX_MATCHED_VENDORS, Math.max(1, Math.floor(args.limit ?? 3)));
  const request = {
    services: args.services ?? [],
    locations: args.locations ?? [],
    industries: args.industries ?? [],
  };
  if (!request.services.length && !request.locations.length && !request.industries.length) {
    return { matches: [] };
  }
  let eligibleUserIds = await getUsersWithActiveVendorListing();
  if (args.excludeUserId) {
    eligibleUserIds = eligibleUserIds.filter((id) => id !== args.excludeUserId);
  }
  if (eligibleUserIds.length === 0) {
    return { matches: [] };
  }

  const candidates = await prisma.vendorProfile.findMany({
    where: { ...LISTED, userId: { in: eligibleUserIds } },
    select: {
      id: true,
      slug: true,
      userId: true,
      businessName: true,
      logo: true,
      description: true,
      isVerified: true,
      services: true,
      industries: true,
      locations: true,
      yearsInBusiness: true,
      teamSize: true,
    },
  });

  const fits = candidates
    .map((v) => ({ v, fit: relevanceOf(v, request) }))
    .filter(({ fit }) => fit.score > 0);
  if (fits.length === 0) return { matches: [] };

  const { getUsersWithFeatureAll } = await import('./entitlement.service');
  const [priorityIds, placements] = await Promise.all([
    getUsersWithFeatureAll('feature.vendor_priority_leads').then((ids) => new Set(ids)),
    getPlacementCounts(fits.map(({ v }) => v.id)),
  ]);
  const rank = (v: (typeof candidates)[number]) => [
    priorityIds.has(v.userId) ? 1 : 0,
    v.isVerified ? 1 : 0,
    placements.get(v.id) ?? 0,
  ];

  const matches: VendorMatchPreview[] = fits
    .sort((a, b) => {
      if (b.fit.score !== a.fit.score) return b.fit.score - a.fit.score;
      const ra = rank(a.v);
      const rb = rank(b.v);
      for (let i = 0; i < ra.length; i++) if (rb[i] !== ra[i]) return rb[i]! - ra[i]!;
      return a.v.businessName.localeCompare(b.v.businessName);
    })
    .slice(0, limit)
    .map(({ v, fit }) => {
      // The public preview never carries the vendor's user id.
      const { userId: _userId, ...rest } = v;
      return {
        ...rest,
        score: fit.score,
        matched: fit.matched,
        placements: placements.get(v.id) ?? 0,
      };
    });

  return { matches };
}

export async function matchAndSendLead(args: MatchAndSendArgs): Promise<MatchAndSendResult> {
  if (!args.requirementText?.trim() || args.requirementText.trim().length < 20) {
    throw new BadRequestError('requirementText must be at least 20 characters');
  }
  const jobPostId = await ownJobPostId(args.employerUserId, args.jobPostId);

  // Two paths: explicit `vendorIds` (from the preview-then-confirm UI),
  // or run matching ourselves. Both end up with `scored` of the vendors
  // we'll create leads for.
  let scored: Array<{ id: string; slug: string; businessName: string; score: number }>;

  if (args.vendorIds && args.vendorIds.length > 0) {
    // The preview's vendors, so no more than it can show (a hand-made list
    // could otherwise reach every vendor at once).
    if (args.vendorIds.length > MAX_MATCHED_VENDORS) {
      throw new BadRequestError(`Send to at most ${MAX_MATCHED_VENDORS} vendors at a time`);
    }
    // Re-validate against the active-subscription filter so a stale
    // preview can't slip a lapsed (or since hidden) vendor through.
    const eligibleUserIds = await getUsersWithActiveVendorListing();
    if (eligibleUserIds.length === 0) {
      return { matched: 0, vendors: [] };
    }
    const rows = await prisma.vendorProfile.findMany({
      where: {
        id: { in: args.vendorIds.filter((id): id is string => typeof id === 'string') },
        ...LISTED,
        userId: { in: eligibleUserIds, not: args.employerUserId },
      },
      select: { id: true, slug: true, businessName: true },
    });
    if (rows.length === 0) return { matched: 0, vendors: [] };
    // Score is 0 here — UI already showed it during preview. We still
    // store rows so the create-lead loop has consistent shape.
    scored = rows.map((v) => ({ ...v, score: 0 }));
  } else {
    const { matches } = await previewMatches({
      services: args.services,
      industries: args.industries,
      locations: args.locations,
      limit: args.limit,
      excludeUserId: args.employerUserId,
    });
    if (matches.length === 0) return { matched: 0, vendors: [] };
    scored = matches.map((m) => ({
      id: m.id,
      slug: m.slug,
      businessName: m.businessName,
      score: m.score,
    }));
  }

  // Skip vendors that already have an open request from this employer so a
  // re-run of auto-match doesn't pile up duplicate pending leads.
  if (scored.length > 0) {
    const existing = await prisma.vendorLead.findMany({
      where: {
        employerId: args.employerUserId,
        status: VendorLeadStatus.PENDING,
        vendorProfileId: { in: scored.map((v) => v.id) },
      },
      select: { vendorProfileId: true },
    });
    const already = new Set(existing.map((e) => e.vendorProfileId));
    scored = scored.filter((v) => !already.has(v.id));
    if (scored.length === 0) return { matched: 0, vendors: [] };
  }

  // Create one VendorLead per matched vendor, then fire notification emails.
  const expiresAt = new Date(Date.now() + 14 * DAY_MS);
  const created = await prisma.$transaction(
    scored.map((v) =>
      prisma.vendorLead.create({
        data: {
          vendorProfileId: v.id,
          employerId: args.employerUserId,
          requirementText: args.requirementText.trim(),
          contactEmail: args.contactEmail.trim().toLowerCase(),
          contactPhone: args.contactPhone?.trim() ?? null,
          jobPostId,
          expiresAt,
        },
      })
    )
  );

  // Fire-and-forget email notifications to each vendor.
  void Promise.all(
    created.map((lead, i) =>
      notifyVendorOfNewLead(scored[i].id, lead.id).catch((err) =>
        logger.warn('vendor lead email failed (match-and-send)', {
          vendorProfileId: scored[i].id,
          err: err instanceof Error ? err.message : err,
        })
      )
    )
  );

  return {
    matched: scored.length,
    vendors: scored.map((v) => ({
      id: v.id,
      slug: v.slug,
      businessName: v.businessName,
      score: v.score,
    })),
  };
}

// =====================================================================
// Reviews
// =====================================================================

export interface CreateReviewInput {
  reviewerUserId: string;
  vendorSlug: string;
  rating: number;
  text?: string;
}

/**
 * Create or update an employer's review of a vendor.
 *
 * Eligibility:
 *   - Reviewer must be an employer (controller-level role check).
 *   - One review per (vendor, reviewer) — uniqueness enforced at DB level.
 *
 * Verification:
 *   - We mark `verified=true` when the reviewer has an existing
 *     RESPONDED / ACCEPTED VendorLead with this vendor. This drives a
 *     visual "Verified review" badge in the UI without blocking
 *     unverified reviewers from leaving feedback.
 */
export async function createReview(args: CreateReviewInput) {
  const rating = Math.round(args.rating);
  if (rating < 1 || rating > 5) {
    throw new BadRequestError('Rating must be 1–5');
  }
  const vendor = await prisma.vendorProfile.findUnique({
    where: { slug: args.vendorSlug },
    select: { id: true },
  });
  if (!vendor) throw new NotFoundError('Vendor not found');

  const verifiedLead = await prisma.vendorLead.findFirst({
    where: {
      vendorProfileId: vendor.id,
      employerId: args.reviewerUserId,
      status: { in: [VendorLeadStatus.RESPONDED, VendorLeadStatus.ACCEPTED] },
    },
    select: { id: true },
  });

  return prisma.vendorReview.upsert({
    where: {
      vendorProfileId_reviewerId: {
        vendorProfileId: vendor.id,
        reviewerId: args.reviewerUserId,
      },
    },
    create: {
      vendorProfileId: vendor.id,
      reviewerId: args.reviewerUserId,
      rating,
      text: args.text?.trim() || null,
      verified: Boolean(verifiedLead),
    },
    update: {
      rating,
      text: args.text?.trim() || null,
      verified: Boolean(verifiedLead),
    },
  });
}

export async function listReviewsForSlug(slug: string, page = 1, limit = 20) {
  const vendor = await prisma.vendorProfile.findUnique({
    where: { slug },
    select: { id: true },
  });
  if (!vendor) throw new NotFoundError('Vendor not found');
  const cappedLimit = Math.min(50, Math.max(1, Math.floor(limit)));
  const skip = (Math.max(1, page) - 1) * cappedLimit;
  const [items, total, agg] = await prisma.$transaction([
    prisma.vendorReview.findMany({
      where: { vendorProfileId: vendor.id },
      orderBy: [{ verified: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: cappedLimit,
      include: {
        reviewer: { select: { firstName: true, lastName: true, avatar: true } },
      },
    }),
    prisma.vendorReview.count({ where: { vendorProfileId: vendor.id } }),
    prisma.vendorReview.aggregate({
      where: { vendorProfileId: vendor.id },
      _avg: { rating: true },
      _count: { _all: true },
    }),
  ]);
  // Reviewers who recorded a hire through this vendor: "Hired through Hire Adda".
  const reviewerIds = items.map((r) => r.reviewerId);
  const hiredBy = new Set(
    reviewerIds.length
      ? (
          await prisma.vendorLead.findMany({
            where: {
              vendorProfileId: vendor.id,
              employerId: { in: reviewerIds },
              ...COUNTED_HIRE,
            },
            select: { employerId: true },
          })
        ).map((l) => l.employerId)
      : []
  );
  return {
    items: items.map((r) => ({ ...r, hired: hiredBy.has(r.reviewerId) })),
    pagination: { total, page, limit: cappedLimit, pages: Math.ceil(total / cappedLimit) || 1 },
    avgRating: agg._avg.rating ?? null,
    reviewCount: agg._count._all,
  };
}

/** Quick helper used by the directory list endpoint to add aggregate
 *  stats to each vendor card without an N+1. */
export async function getRatingStats(
  vendorProfileIds: string[]
): Promise<Map<string, { avgRating: number | null; reviewCount: number }>> {
  if (vendorProfileIds.length === 0) return new Map();
  const rows = await prisma.vendorReview.groupBy({
    by: ['vendorProfileId'],
    where: { vendorProfileId: { in: vendorProfileIds } },
    _avg: { rating: true },
    _count: { _all: true },
  });
  const map = new Map<string, { avgRating: number | null; reviewCount: number }>();
  for (const r of rows) {
    map.set(r.vendorProfileId, {
      avgRating: r._avg.rating ?? null,
      reviewCount: r._count._all,
    });
  }
  return map;
}

/**
 * A hire that counts for the vendor: the employer said it hired through them,
 * and Hire Adda staff haven't removed it (super-admin `voidPlacement`).
 */
export const COUNTED_HIRE = {
  hireOutcome: VendorHireOutcome.HIRED,
  hireVoidedAt: null,
} as const;

/** Hires employers recorded through each vendor (requests answered "Yes, we hired"). */
export async function getPlacementCounts(vendorProfileIds: string[]): Promise<Map<string, number>> {
  if (vendorProfileIds.length === 0) return new Map();
  const rows = await prisma.vendorLead.groupBy({
    by: ['vendorProfileId'],
    where: { vendorProfileId: { in: vendorProfileIds }, ...COUNTED_HIRE },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.vendorProfileId, r._count._all]));
}

// =====================================================================
// Vendor job board — other employers' open postings with direct
// employer contact details (the core VENDOR_CONNECT promise: "Receive
// Hiring Requirements from Companies").
// =====================================================================

/** ResourceLedger refType for a job-board contact reveal (1 VENDOR_LEAD). */
const VENDOR_LEAD_REF_TYPE = 'VENDOR_LEAD';

export interface VendorJobBoardArgs {
  /** Requesting employer — their own postings are excluded. */
  userId: string;
  keyword?: string;
  location?: string;
  industry?: string;
  type?: string;
  workMode?: string;
  experienceLevel?: string;
  /** Minimum annual/period salary the posting should reach (matches salaryMax >= value). */
  salaryMin?: number;
  urgentOnly?: boolean;
  walkInOnly?: boolean;
  /**
   * Engagement filter:
   *   - all       : every eligible posting (default)
   *   - new       : not yet contact-revealed
   *   - contacted : already contact-revealed (a VENDOR_LEAD was spent)
   *   - saved     : bookmarked to pitch later
   */
  engagement?: 'all' | 'new' | 'contacted' | 'saved';
  sortBy?: 'relevance' | 'newest' | 'salary';
  page?: number;
  limit?: number;
}

/** Job ids this vendor has already revealed contacts for (free re-reveal). */
async function getRevealedJobIds(userId: string, jobIds: string[]): Promise<Set<string>> {
  if (jobIds.length === 0) return new Set();
  const rows = await prisma.resourceLedger.findMany({
    where: {
      userId,
      refType: VENDOR_LEAD_REF_TYPE,
      refId: { in: jobIds },
      reason: ResourceLedgerReason.CONSUME,
    },
    select: { refId: true },
  });
  const s = new Set<string>();
  for (const r of rows) if (r.refId) s.add(r.refId);
  return s;
}

/** Job ids this vendor has bookmarked. */
async function getSavedJobIds(userId: string, jobIds: string[]): Promise<Set<string>> {
  if (jobIds.length === 0) return new Set();
  const rows = await prisma.savedVendorJob.findMany({
    where: { vendorUserId: userId, jobPostId: { in: jobIds } },
    select: { jobPostId: true },
  });
  return new Set(rows.map((r) => r.jobPostId));
}

/**
 * List OPEN job postings from OTHER employers — the vendor job board.
 *
 * Each row carries `contactRevealed` + `saved` flags. The poster's
 * CompanyProfile contact panel (contactEmail / contactPhone /
 * contactPersonName / contactPersonDesignation) is ONLY embedded once
 * the vendor has revealed it (spent a VENDOR_LEAD via `revealJobContact`)
 * — otherwise `contact` is null. Those four fields are stripped from
 * every public payload by public-sanitiser.ts; this reveal flow is the
 * deliberate, metered + audited exception, gated by `feature.vendor_leads`.
 *
 * Confidential postings are excluded entirely: the employer asked to
 * hide their identity, so surfacing their contact panel would defeat that.
 */
export async function listJobBoard(args: VendorJobBoardArgs) {
  const page = Math.max(1, Math.floor(args.page ?? 1));
  const limit = Math.min(50, Math.max(1, Math.floor(args.limit ?? 20)));
  const skip = (page - 1) * limit;

  const ownCompany = await prisma.companyProfile.findUnique({
    where: { userId: args.userId },
    select: { id: true },
  });

  const where: Record<string, unknown> = {
    status: JobStatus.OPEN,
    postingVisibility: { in: ['PUBLIC', 'BOTH'] },
    isConfidential: false,
    // Jobs employers posted here only: external jobs (other sites' openings)
    // aren't leads to sell (external-jobs-free-routes-scope.md §3.18).
    origin: 'NATIVE',
    ...(ownCompany ? { companyId: { not: ownCompany.id } } : {}),
  };
  if (args.keyword?.trim()) {
    const kw = args.keyword.trim();
    where.OR = [
      { title: { contains: kw, mode: 'insensitive' } },
      { description: { contains: kw, mode: 'insensitive' } },
      { company: { companyName: { contains: kw, mode: 'insensitive' } } },
    ];
  }
  if (args.location?.trim()) {
    where.location = { contains: args.location.trim(), mode: 'insensitive' };
  }
  if (args.industry?.trim()) {
    where.industry = { contains: args.industry.trim(), mode: 'insensitive' };
  }
  if (args.type?.trim()) where.type = args.type.trim();
  if (args.workMode?.trim()) where.workMode = args.workMode.trim();
  if (args.experienceLevel?.trim()) where.experienceLevel = args.experienceLevel.trim();
  if (typeof args.salaryMin === 'number' && args.salaryMin > 0) {
    where.salaryMax = { gte: args.salaryMin };
  }
  if (args.urgentOnly) where.urgencyLevel = 'URGENT';
  if (args.walkInOnly) where.isWalkIn = true;

  // Engagement pre-filter. 'saved' joins SavedVendorJob; 'new'/'contacted'
  // partition on the vendor's revealed-job ledger (bounded set per user).
  if (args.engagement === 'saved') {
    where.savedByVendors = { some: { vendorUserId: args.userId } };
  } else if (args.engagement === 'new' || args.engagement === 'contacted') {
    const revealedRows = await prisma.resourceLedger.findMany({
      where: {
        userId: args.userId,
        refType: VENDOR_LEAD_REF_TYPE,
        reason: ResourceLedgerReason.CONSUME,
      },
      select: { refId: true },
    });
    const revealedIds = revealedRows.map((r) => r.refId).filter((v): v is string => Boolean(v));
    if (args.engagement === 'contacted') {
      // Sentinel keeps the IN list non-empty so "contacted" with nothing
      // revealed yet correctly returns zero rows.
      where.id = { in: revealedIds.length ? revealedIds : ['__none__'] };
    } else {
      where.id = { notIn: revealedIds };
    }
  }

  // "Newest" = went live most recently (publishedAt), as on every job list.
  let orderBy: Record<string, 'asc' | 'desc'>[] = [{ isFeatured: 'desc' }, { publishedAt: 'desc' }];
  if (args.sortBy === 'newest') orderBy = [{ publishedAt: 'desc' }];
  else if (args.sortBy === 'salary') orderBy = [{ salaryMax: 'desc' }, { publishedAt: 'desc' }];

  const [rawItems, total] = await prisma.$transaction([
    prisma.jobPost.findMany({
      where,
      orderBy,
      skip,
      take: limit,
      select: {
        id: true,
        slug: true,
        title: true,
        description: true,
        type: true,
        workMode: true,
        shiftType: true,
        industry: true,
        department: true,
        location: true,
        additionalLocations: true,
        isRemote: true,
        salaryMin: true,
        salaryMax: true,
        currency: true,
        salaryType: true,
        salaryDisclosed: true,
        experienceMin: true,
        experienceMax: true,
        experienceLevel: true,
        skillsRequired: true,
        numberOfOpenings: true,
        urgencyLevel: true,
        isFeatured: true,
        isWalkIn: true,
        applicationDeadline: true,
        expiresAt: true,
        createdAt: true,
        publishedAt: true,
        company: {
          select: {
            id: true,
            slug: true,
            companyName: true,
            logo: true,
            industry: true,
            companyType: true,
            companySize: true,
            isVerified: true,
            city: true,
            state: true,
            // Vendor-only contact panel — only surfaced for REVEALED jobs.
            contactEmail: true,
            contactPhone: true,
            contactPersonName: true,
            contactPersonDesignation: true,
          },
        },
      },
    }),
    prisma.jobPost.count({ where }),
  ]);

  const pageIds = rawItems.map((j) => j.id);
  const [revealedSet, savedSet] = await Promise.all([
    getRevealedJobIds(args.userId, pageIds),
    getSavedJobIds(args.userId, pageIds),
  ]);

  const items = rawItems.map((job) => {
    const revealed = revealedSet.has(job.id);
    const { company, ...rest } = job;
    const {
      contactEmail,
      contactPhone,
      contactPersonName,
      contactPersonDesignation,
      ...companyPublic
    } = company;
    return {
      ...rest,
      company: companyPublic,
      contactRevealed: revealed,
      saved: savedSet.has(job.id),
      // Contacts only after a reveal (paywall + audit). Null otherwise.
      contact: revealed
        ? { contactEmail, contactPhone, contactPersonName, contactPersonDesignation }
        : null,
    };
  });

  return {
    items,
    pagination: { total, page, limit, pages: Math.ceil(total / limit) || 1 },
  };
}

// --- Contact reveal (1 VENDOR_LEAD, deduped + audited) ---

export interface RevealJobContactResult {
  companyName: string;
  contactEmail: string | null;
  contactPhone: string | null;
  contactPersonName: string | null;
  contactPersonDesignation: string | null;
  /** True if already revealed before — no quota consumed. */
  cached: boolean;
}

/**
 * Reveal a posting employer's contact details to a vendor, consuming 1
 * VENDOR_LEAD unit. Idempotent on `(vendorUserId, jobPostId)` via a
 * ResourceLedger row (refType=VENDOR_LEAD) — re-revealing the same job is
 * free. Every fresh reveal writes an audit-log entry so we have a trail
 * of which vendor accessed which employer's contacts.
 *
 * Confidential postings and the vendor's own postings are refused.
 */
export async function revealJobContact(args: {
  userId: string;
  jobPostId: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<RevealJobContactResult> {
  const job = await prisma.jobPost.findUnique({
    where: { id: args.jobPostId },
    select: {
      id: true,
      title: true,
      isConfidential: true,
      origin: true,
      company: {
        select: {
          userId: true,
          companyName: true,
          contactEmail: true,
          contactPhone: true,
          contactPersonName: true,
          contactPersonDesignation: true,
        },
      },
    },
  });
  if (!job) throw new NotFoundError('Job posting not found');
  if (job.origin === 'EXTERNAL') {
    throw new BadRequestError('This job comes from another site: apply through its own page');
  }
  if (job.isConfidential) {
    throw new BadRequestError('This posting is confidential — contact details are not available');
  }
  if (job.company.userId === args.userId) {
    throw new BadRequestError('This is your own posting');
  }

  const contact = {
    companyName: job.company.companyName,
    contactEmail: job.company.contactEmail,
    contactPhone: job.company.contactPhone,
    contactPersonName: job.company.contactPersonName,
    contactPersonDesignation: job.company.contactPersonDesignation,
  };

  // Idempotency — already revealed? No charge.
  const prior = await prisma.resourceLedger.findFirst({
    where: {
      userId: args.userId,
      refType: VENDOR_LEAD_REF_TYPE,
      refId: job.id,
      reason: ResourceLedgerReason.CONSUME,
    },
  });
  if (prior) {
    return { ...contact, cached: true };
  }

  // Consume 1 VENDOR_LEAD when the caller holds the feature via a real
  // entitlement. SUPER_ADMIN reaches here through the route's
  // skipForRoles and has no entitlement — audit only, mirroring the
  // CV-unlock unlimited branch.
  const snapshot = await getActiveEntitlementsForUser(args.userId);
  if (snapshot.features['feature.vendor_leads']) {
    await consumeResource({
      userId: args.userId,
      unit: 'VENDOR_LEAD',
      amount: 1,
      refType: VENDOR_LEAD_REF_TYPE,
      refId: job.id,
      notes: `Revealed employer contact for job ${job.id}`,
      ipAddress: args.ipAddress,
      userAgent: args.userAgent,
    });
  }

  void AuditService.log({
    action: 'VENDOR_JOB_CONTACT_REVEALED',
    entity: 'JobPost',
    entityId: job.id,
    performedBy: args.userId,
    details: { companyUserId: job.company.userId, companyName: job.company.companyName },
    ipAddress: args.ipAddress,
    userAgent: args.userAgent,
  });

  // Transparency heads-up to the posting's owner: a recruitment partner
  // just accessed their contact details and may reach out. Best-effort,
  // and only for real (profiled) vendors — see the guard inside.
  void notifyEmployerOfContactReveal({
    employerUserId: job.company.userId,
    revealerUserId: args.userId,
    jobPostId: job.id,
    jobTitle: job.title,
  }).catch((err) =>
    logger.warn('vendor contact-reveal heads-up failed', {
      jobPostId: job.id,
      err: err instanceof Error ? err.message : err,
    })
  );

  return { ...contact, cached: false };
}

/**
 * Notify a posting's owning employer that a recruitment partner revealed
 * their contact details. Sent only when the revealer has an actual
 * VendorProfile (so super-admins / profile-less callers don't trigger a
 * vague "a recruitment partner…" alert), and respects the employer's
 * notification preferences via the `vendor_contact_revealed` category.
 */
async function notifyEmployerOfContactReveal(args: {
  /** Null for an unclaimed company (external jobs), which has no owner to tell */
  employerUserId: string | null;
  revealerUserId: string;
  jobPostId: string;
  jobTitle: string;
}): Promise<void> {
  if (!args.employerUserId) return;
  const [employer, vendor] = await Promise.all([
    prisma.user.findUnique({
      where: { id: args.employerUserId },
      select: { id: true, email: true, firstName: true },
    }),
    prisma.vendorProfile.findUnique({
      where: { userId: args.revealerUserId },
      select: { businessName: true, slug: true },
    }),
  ]);
  if (!employer || !vendor) return; // no profiled vendor → no heads-up
  const { env } = await import('../config/env');
  const { notificationService } = await import('./notification.service');
  const base = env.FRONTEND_URL ?? 'https://hireadda.in';
  const vendorUrl = `${base}/vendors/${vendor.slug}`;
  const jobRef = args.jobTitle ? ` for "${args.jobTitle}"` : '';
  const { vendorContactRevealedEmail } = await import('../templates/email/vendor');
  const tmpl = vendorContactRevealedEmail({
    vendorName: vendor.businessName,
    jobTitle: args.jobTitle,
    vendorUrl,
    settingsUrl: `${base}/employer/settings?tab=notifications`,
  });
  await notificationService.send({
    userId: employer.id,
    title: 'A recruitment partner viewed your contact details',
    message: `${vendor.businessName} accessed your contact details${jobRef} and may reach out to help you hire.`,
    category: 'vendor_contact_revealed',
    link: vendorUrl,
    channels: ['in_app', 'email', 'fcm', 'web_push'],
    emailOptions: {
      to: employer.email,
      subject: tmpl.subject,
      html: tmpl.html,
      text: tmpl.text,
    },
  });
}

// --- Saved (bookmarked) job-board postings ---

export async function saveJobToBoard(userId: string, jobPostId: string): Promise<{ saved: true }> {
  const job = await prisma.jobPost.findUnique({
    where: { id: jobPostId },
    select: { id: true, company: { select: { userId: true } } },
  });
  if (!job) throw new NotFoundError('Job posting not found');
  if (job.company.userId === userId) {
    throw new BadRequestError('This is your own posting');
  }
  await prisma.savedVendorJob.upsert({
    where: { vendorUserId_jobPostId: { vendorUserId: userId, jobPostId } },
    create: { vendorUserId: userId, jobPostId },
    update: {},
  });
  return { saved: true };
}

export async function unsaveJobFromBoard(
  userId: string,
  jobPostId: string
): Promise<{ saved: false }> {
  await prisma.savedVendorJob.deleteMany({ where: { vendorUserId: userId, jobPostId } });
  return { saved: false };
}

// Re-exports for controllers
export { VendorLeadStatus };
export type { VendorProfile, VendorLead };

// Helper for controllers that need to fail fast if the user isn't a vendor.
export async function ensureHasProfile(userId: string): Promise<VendorProfile> {
  const profile = await prisma.vendorProfile.findUnique({ where: { userId } });
  if (!profile) {
    throw new AppError(
      'Set up your vendor profile before using this feature.',
      400,
      'NO_VENDOR_PROFILE'
    );
  }
  return profile;
}
