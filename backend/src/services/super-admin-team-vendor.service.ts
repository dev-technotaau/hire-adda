/**
 * Super-admin oversight for the Vendor surfaces (employer teams moved to
 * super-admin-teams.service.ts).
 *
 * Read-side: list + drill-in views for monitoring across the platform.
 * Write-side: toggle vendor verified flag, override vendor public
 * visibility, moderate (delete) vendor reviews.
 *
 * All mutations write AuditLog entries (entity = the object being
 * mutated, performedBy = req.user.id from the controller).
 *
 * Plan-feature scoping is intentionally NOT applied here — super-admin
 * sees everything regardless of plan state. Routes are gated by
 * `restrictTo(Role.SUPER_ADMIN)` at the express layer.
 */
import { prisma } from '../config/prisma';
import type { VendorLeadStatus } from '@prisma/client';
import { TeamMemberStatus, VendorHireOutcome, type Prisma } from '@prisma/client';
import { BadRequestError, NotFoundError } from '../exceptions';
import { COUNTED_HIRE } from './vendor.service';
import logger from '../config/logger';
import { listOrderBy, type ListSort } from '../utils/list-sort';

// =====================================================================
// Audit helper — keeps AuditLog writes consistent + non-fatal.
// =====================================================================

async function writeAudit(args: {
  action: string;
  entity: string;
  entityId?: string;
  performedBy: string;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    const { AuditService } = await import('./audit.service');
    await AuditService.log({
      action: args.action,
      entity: args.entity,
      entityId: args.entityId,
      performedBy: args.performedBy,
      details: args.details ?? {},
    });
  } catch (err) {
    logger.warn(`Audit log write failed: ${args.action}`, {
      err: err instanceof Error ? err.message : err,
    });
  }
}

// =====================================================================
// VENDORS
// =====================================================================

export interface ListVendorsArgs {
  query?: string;
  isVerified?: boolean;
  /** The vendor's own visibility switch */
  isPublic?: boolean;
  /** Hidden by staff */
  hiddenByAdmin?: boolean;
  hasActiveSub?: boolean;
  /** A column picked in the table header */
  sort?: ListSort;
  page?: number;
  limit?: number;
}

export async function listVendors(args: ListVendorsArgs = {}) {
  const page = Math.max(1, Math.floor(args.page ?? 1));
  const limit = Math.min(100, Math.max(1, Math.floor(args.limit ?? 25)));
  const skip = (page - 1) * limit;
  const where: Prisma.VendorProfileWhereInput = {};
  if (args.query?.trim()) {
    where.OR = [
      { businessName: { contains: args.query.trim(), mode: 'insensitive' } },
      { contactEmail: { contains: args.query.trim(), mode: 'insensitive' } },
      { slug: { contains: args.query.trim(), mode: 'insensitive' } },
    ];
  }
  if (typeof args.isVerified === 'boolean') where.isVerified = args.isVerified;
  if (typeof args.isPublic === 'boolean') where.isPublic = args.isPublic;
  if (typeof args.hiddenByAdmin === 'boolean') {
    where.hiddenByAdminAt = args.hiddenByAdmin ? { not: null } : null;
  }

  // Active-sub filter — pre-resolve userIds with feature.vendor_listing.
  let userIdFilter: string[] | null = null;
  if (typeof args.hasActiveSub === 'boolean') {
    const active = await prisma.entitlement.findMany({
      where: {
        status: 'ACTIVE',
        validUntil: { gt: new Date() },
        plan: { features: { some: { key: 'feature.vendor_listing', included: true } } },
      },
      select: { userId: true },
      distinct: ['userId'],
    });
    userIdFilter = active.map((r) => r.userId);
    if (args.hasActiveSub) {
      where.userId = { in: userIdFilter };
    } else {
      where.userId = { notIn: userIdFilter };
    }
  }

  const [items, total] = await prisma.$transaction([
    prisma.vendorProfile.findMany({
      where,
      orderBy: listOrderBy<Prisma.VendorProfileOrderByWithRelationInput>(
        args.sort,
        {
          vendor: (o) => ({ businessName: o }),
          email: (o) => ({ contactEmail: o }),
          verified: (o) => ({ isVerified: o }),
          leads: (o) => ({ leads: { _count: o } }),
          reviews: (o) => ({ reviews: { _count: o } }),
          createdAt: (o) => ({ createdAt: o }),
        },
        [{ isVerified: 'desc' }, { updatedAt: 'desc' }],
        (o) => ({ id: o })
      ),
      skip,
      take: limit,
      select: {
        id: true,
        slug: true,
        userId: true,
        businessName: true,
        contactEmail: true,
        contactPhone: true,
        logo: true,
        isVerified: true,
        isPublic: true,
        hiddenByAdminAt: true,
        hiddenByAdminReason: true,
        createdAt: true,
        services: true,
        locations: true,
        user: { select: { email: true } },
      },
    }),
    prisma.vendorProfile.count({ where }),
  ]);

  // Per-vendor stats — leads, reviews, recorded hires — one batched query each.
  const ids = items.map((v) => v.id);
  const [leadAgg, reviewAgg, placementAgg] = await Promise.all([
    prisma.vendorLead.groupBy({
      by: ['vendorProfileId'],
      where: { vendorProfileId: { in: ids } },
      _count: { _all: true },
    }),
    prisma.vendorReview.groupBy({
      by: ['vendorProfileId'],
      where: { vendorProfileId: { in: ids } },
      _avg: { rating: true },
      _count: { _all: true },
    }),
    prisma.vendorLead.groupBy({
      by: ['vendorProfileId'],
      where: { vendorProfileId: { in: ids }, ...COUNTED_HIRE },
      _count: { _all: true },
    }),
  ]);

  const leadMap = new Map(leadAgg.map((r) => [r.vendorProfileId, r._count._all]));
  const placementMap = new Map(placementAgg.map((r) => [r.vendorProfileId, r._count._all]));
  const reviewMap = new Map(
    reviewAgg.map((r) => [r.vendorProfileId, { avg: r._avg.rating ?? null, count: r._count._all }])
  );

  // Compute active-sub flag if not already filtered (so the table can
  // show a badge column unconditionally).
  let activeSet: Set<string>;
  if (userIdFilter) {
    activeSet = new Set(userIdFilter);
  } else {
    const rows = await prisma.entitlement.findMany({
      where: {
        userId: { in: items.map((v) => v.userId) },
        status: 'ACTIVE',
        validUntil: { gt: new Date() },
        plan: { features: { some: { key: 'feature.vendor_listing', included: true } } },
      },
      select: { userId: true },
      distinct: ['userId'],
    });
    activeSet = new Set(rows.map((r) => r.userId));
  }

  const enriched = items.map((v) => ({
    ...v,
    leadCount: leadMap.get(v.id) ?? 0,
    placements: placementMap.get(v.id) ?? 0,
    avgRating: reviewMap.get(v.id)?.avg ?? null,
    reviewCount: reviewMap.get(v.id)?.count ?? 0,
    hasActiveSub: activeSet.has(v.userId),
  }));

  return {
    items: enriched,
    pagination: { total, page, limit, pages: Math.ceil(total / limit) || 1 },
  };
}

export async function getVendorDetail(vendorProfileId: string) {
  const v = await prisma.vendorProfile.findUnique({
    where: { id: vendorProfileId },
    include: {
      user: {
        select: { id: true, email: true, firstName: true, lastName: true, avatar: true },
      },
    },
  });
  if (!v) throw new NotFoundError('Vendor not found');

  const [leads, reviews, sub, statusGroups, hires] = await Promise.all([
    prisma.vendorLead.findMany({
      where: { vendorProfileId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        jobPost: { select: { id: true, title: true } },
        employer: { select: { id: true, email: true, firstName: true, lastName: true } },
      },
    }),
    prisma.vendorReview.findMany({
      where: { vendorProfileId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        reviewer: { select: { id: true, email: true, firstName: true, lastName: true } },
      },
    }),
    prisma.entitlement.findFirst({
      where: {
        userId: v.userId,
        status: 'ACTIVE',
        validUntil: { gt: new Date() },
        plan: { features: { some: { key: 'feature.vendor_listing', included: true } } },
      },
      select: { id: true, validUntil: true, plan: { select: { name: true, code: true } } },
    }),
    // Every lead's status, not only the 50 listed
    prisma.vendorLead.groupBy({
      by: ['status'],
      where: { vendorProfileId },
      _count: { _all: true },
    }),
    // Every hire an employer recorded through this vendor, removed ones included
    prisma.vendorLead.findMany({
      where: { vendorProfileId, hireOutcome: VendorHireOutcome.HIRED },
      orderBy: { hireOutcomeAt: 'desc' },
      take: 100,
      select: {
        id: true,
        respondedAt: true,
        hireOutcomeAt: true,
        followUpCount: true,
        hireVoidedAt: true,
        hireVoidedBy: true,
        hireVoidReason: true,
        jobPost: { select: { id: true, title: true, slug: true } },
        employer: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            companyProfile: { select: { id: true, companyName: true } },
          },
        },
      },
    }),
  ]);

  const leadCounts = Object.fromEntries(
    statusGroups.map((g) => [g.status, g._count._all])
  ) as Record<VendorLeadStatus, number>;
  const ratingStats = reviews.length
    ? {
        avg: reviews.reduce((s, r) => s + r.rating, 0) / reviews.length,
        count: reviews.length,
      }
    : { avg: null, count: 0 };

  // Job-board activity by this vendor: contact reveals (VENDOR_LEAD spends,
  // each audited) + saved postings. Surfaces the new capability for
  // super-admin oversight alongside received leads + reviews.
  const [revealRows, revealCount, savedCount, placements] = await Promise.all([
    prisma.resourceLedger.findMany({
      where: { userId: v.userId, refType: 'VENDOR_LEAD', reason: 'CONSUME' },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { refId: true, createdAt: true },
    }),
    prisma.resourceLedger.count({
      where: { userId: v.userId, refType: 'VENDOR_LEAD', reason: 'CONSUME' },
    }),
    prisma.savedVendorJob.count({ where: { vendorUserId: v.userId } }),
    // Hires employers recorded through this vendor (the follow-up's "yes"), not removed
    prisma.vendorLead.count({ where: { vendorProfileId, ...COUNTED_HIRE } }),
  ]);
  const revealJobIds = revealRows.map((r) => r.refId).filter((id): id is string => Boolean(id));
  const revealJobs = revealJobIds.length
    ? await prisma.jobPost.findMany({
        where: { id: { in: revealJobIds } },
        select: { id: true, title: true, slug: true, company: { select: { companyName: true } } },
      })
    : [];
  const revealJobMap = new Map(revealJobs.map((j) => [j.id, j]));
  const contactReveals = revealRows.map((r) => {
    const j = r.refId ? revealJobMap.get(r.refId) : undefined;
    return {
      jobPostId: r.refId,
      jobTitle: j?.title ?? null,
      jobSlug: j?.slug ?? null,
      companyName: j?.company?.companyName ?? null,
      revealedAt: r.createdAt,
    };
  });

  return {
    vendor: v,
    leads,
    reviews,
    leadCounts,
    ratingStats,
    activeSubscription: sub,
    contactReveals,
    revealCount,
    savedCount,
    placements,
    hires: await withStaffNames(hires),
  };
}

/** Name the staff member who removed each hire. */
async function withStaffNames<T extends { hireVoidedBy: string | null }>(
  rows: T[]
): Promise<Array<T & { hireVoidedByName: string | null }>> {
  const ids = [...new Set(rows.map((r) => r.hireVoidedBy).filter((id): id is string => !!id))];
  const staff = ids.length
    ? await prisma.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, email: true, firstName: true, lastName: true },
      })
    : [];
  const nameOf = new Map(
    staff.map((u) => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.email])
  );
  return rows.map((r) => ({
    ...r,
    hireVoidedByName: r.hireVoidedBy ? (nameOf.get(r.hireVoidedBy) ?? null) : null,
  }));
}

/**
 * Staff remove a hire an employer recorded through a vendor: a fake one (an
 * employer account answering for its own vendor) or a mistaken one. It no
 * longer counts on the vendor's profile or in matching, and the employer can't
 * change the answer. The vendor is told.
 */
export async function voidPlacement(args: {
  superAdminUserId: string;
  leadId: string;
  reason: string;
}) {
  const lead = await prisma.vendorLead.findUnique({
    where: { id: args.leadId },
    select: {
      id: true,
      vendorProfileId: true,
      hireOutcome: true,
      hireVoidedAt: true,
      vendorProfile: { select: { userId: true, businessName: true } },
    },
  });
  if (!lead) throw new NotFoundError('Request not found');
  if (lead.hireOutcome !== VendorHireOutcome.HIRED) {
    throw new BadRequestError('No hire is recorded for this request');
  }
  if (lead.hireVoidedAt) throw new BadRequestError('This hire was already removed');
  const reason = args.reason.trim();
  await prisma.vendorLead.update({
    where: { id: lead.id },
    data: { hireVoidedAt: new Date(), hireVoidedBy: args.superAdminUserId, hireVoidReason: reason },
  });
  void writeAudit({
    action: 'SUPER_ADMIN_VENDOR_HIRE_REMOVED',
    entity: 'VendorLead',
    entityId: lead.id,
    performedBy: args.superAdminUserId,
    details: { vendorProfileId: lead.vendorProfileId, reason },
  });
  void (async () => {
    const { notificationService } = await import('./notification.service');
    await notificationService.send({
      userId: lead.vendorProfile.userId,
      title: 'A recorded hire was removed',
      message: `Hire Adda removed a hire recorded through ${lead.vendorProfile.businessName}: ${reason}. It no longer counts on your profile.`,
      category: 'vendor_placement',
      link: '/employer/vendor/leads',
      channels: ['in_app', 'fcm', 'web_push'],
    });
  })().catch((err) =>
    logger.warn('Vendor hire removal notice failed', {
      leadId: lead.id,
      err: err instanceof Error ? err.message : err,
    })
  );
  return { removed: true };
}

/** Staff put back a hire they removed by mistake. */
export async function restorePlacement(args: { superAdminUserId: string; leadId: string }) {
  const lead = await prisma.vendorLead.findUnique({
    where: { id: args.leadId },
    select: { id: true, vendorProfileId: true, hireVoidedAt: true, hireVoidReason: true },
  });
  if (!lead) throw new NotFoundError('Request not found');
  if (!lead.hireVoidedAt) throw new BadRequestError('This hire was not removed');
  await prisma.vendorLead.update({
    where: { id: lead.id },
    data: { hireVoidedAt: null, hireVoidedBy: null, hireVoidReason: null },
  });
  void writeAudit({
    action: 'SUPER_ADMIN_VENDOR_HIRE_RESTORED',
    entity: 'VendorLead',
    entityId: lead.id,
    performedBy: args.superAdminUserId,
    details: { vendorProfileId: lead.vendorProfileId, removedFor: lead.hireVoidReason },
  });
  return { restored: true };
}

export async function setVendorVerified(args: {
  superAdminUserId: string;
  vendorProfileId: string;
  isVerified: boolean;
}) {
  const updated = await prisma.vendorProfile.update({
    where: { id: args.vendorProfileId },
    data: { isVerified: args.isVerified },
  });
  void writeAudit({
    action: args.isVerified ? 'SUPER_ADMIN_VENDOR_VERIFIED' : 'SUPER_ADMIN_VENDOR_UNVERIFIED',
    entity: 'VendorProfile',
    entityId: updated.id,
    performedBy: args.superAdminUserId,
    details: { slug: updated.slug, businessName: updated.businessName },
  });
  return updated;
}

/**
 * Staff hide (or list again) a vendor. The hide is its own column
 * (`hiddenByAdminAt`), so the vendor's own visibility switch (`isPublic`)
 * can't undo it; listing again clears only the hide, and the vendor's own
 * choice stands. Before 4 Nov 2026 this flipped `isPublic`, which the vendor
 * could turn back on the next minute.
 */
export async function setVendorVisibility(args: {
  superAdminUserId: string;
  vendorProfileId: string;
  /** false: hide it; true: lift the staff hide */
  isPublic: boolean;
  reason?: string;
}) {
  const existing = await prisma.vendorProfile.findUnique({
    where: { id: args.vendorProfileId },
    select: { id: true, hiddenByAdminAt: true },
  });
  if (!existing) throw new NotFoundError('Vendor not found');
  const reason = args.reason?.trim() || null;
  const updated = await prisma.vendorProfile.update({
    where: { id: existing.id },
    data: args.isPublic
      ? { hiddenByAdminAt: null, hiddenByAdminBy: null, hiddenByAdminReason: null }
      : {
          // Hiding again keeps the first time, and takes a new reason if given.
          hiddenByAdminAt: existing.hiddenByAdminAt ?? new Date(),
          hiddenByAdminBy: args.superAdminUserId,
          ...(reason || !existing.hiddenByAdminAt ? { hiddenByAdminReason: reason } : {}),
        },
  });
  void writeAudit({
    action: args.isPublic ? 'SUPER_ADMIN_VENDOR_UNHIDE' : 'SUPER_ADMIN_VENDOR_FORCE_HIDE',
    entity: 'VendorProfile',
    entityId: updated.id,
    performedBy: args.superAdminUserId,
    details: {
      slug: updated.slug,
      businessName: updated.businessName,
      reason,
      vendorOwnSetting: updated.isPublic ? 'public' : 'hidden',
    },
  });
  return updated;
}

export async function moderateDeleteReview(args: {
  superAdminUserId: string;
  reviewId: string;
  reason?: string;
}): Promise<void> {
  const row = await prisma.vendorReview.findUnique({ where: { id: args.reviewId } });
  if (!row) throw new NotFoundError('Review not found');
  await prisma.vendorReview.delete({ where: { id: row.id } });
  void writeAudit({
    action: 'SUPER_ADMIN_VENDOR_REVIEW_DELETED',
    entity: 'VendorReview',
    entityId: row.id,
    performedBy: args.superAdminUserId,
    details: {
      vendorProfileId: row.vendorProfileId,
      reviewerId: row.reviewerId,
      rating: row.rating,
      hadText: Boolean(row.text),
      reason: args.reason ?? null,
    },
  });
}

// =====================================================================
// ANALYTICS — combined teams + vendors metrics for the SA dashboard.
// =====================================================================

export async function getAnalytics() {
  const now = new Date();

  const [
    totalCompanies,
    companiesWithSeats,
    activeSeats,
    pendingInvites,
    totalVendors,
    verifiedVendors,
    publicVendors,
    leadsByStatus,
    reviewsAgg,
    activeVendorListingUsers,
    topTeams,
    topVendors,
    totalLeadReveals,
    hiddenByAdmin,
    totalPlacements,
    topHires,
  ] = await Promise.all([
    prisma.companyProfile.count(),
    prisma.companyProfile.count({
      where: { teamMembers: { some: { status: TeamMemberStatus.ACTIVE } } },
    }),
    prisma.employerTeamMember.count({ where: { status: TeamMemberStatus.ACTIVE } }),
    prisma.employerTeamMember.count({
      where: { status: TeamMemberStatus.PENDING, inviteExpiresAt: { gt: now } },
    }),
    prisma.vendorProfile.count(),
    prisma.vendorProfile.count({ where: { isVerified: true } }),
    // Public = the vendor's switch on and no staff hide
    prisma.vendorProfile.count({ where: { isPublic: true, hiddenByAdminAt: null } }),
    prisma.vendorLead.groupBy({
      by: ['status'],
      _count: { _all: true },
    }),
    prisma.vendorReview.aggregate({
      _avg: { rating: true },
      _count: { _all: true },
    }),
    prisma.entitlement.findMany({
      where: {
        status: 'ACTIVE',
        validUntil: { gt: now },
        plan: { features: { some: { key: 'feature.vendor_listing', included: true } } },
      },
      select: { userId: true },
      distinct: ['userId'],
    }),
    // Top-10 teams by 30-day consumption.
    prisma.resourceLedger.groupBy({
      by: ['userId'],
      where: {
        reason: 'CONSUME',
        delta: { lt: 0 },
        createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) },
      },
      _sum: { delta: true },
      orderBy: { _sum: { delta: 'asc' } }, // most negative = highest consumption
      take: 10,
    }),
    // Top-10 vendors by lead volume.
    prisma.vendorLead.groupBy({
      by: ['vendorProfileId'],
      _count: { _all: true },
      orderBy: { _count: { vendorProfileId: 'desc' } },
      take: 10,
    }),
    // Total job-board contact reveals (VENDOR_LEAD spends) platform-wide.
    prisma.resourceLedger.count({ where: { refType: 'VENDOR_LEAD', reason: 'CONSUME' } }),
    prisma.vendorProfile.count({ where: { hiddenByAdminAt: { not: null } } }),
    // Hires employers recorded through vendors (the follow-up's "yes"), not removed
    prisma.vendorLead.count({ where: COUNTED_HIRE }),
    // Top-10 vendors by recorded hires
    prisma.vendorLead.groupBy({
      by: ['vendorProfileId'],
      where: COUNTED_HIRE,
      _count: { _all: true },
      orderBy: { _count: { vendorProfileId: 'desc' } },
      take: 10,
    }),
  ]);

  // Hydrate the top-10 lists with names/emails for nice display.
  const topTeamUserIds = topTeams.map((r) => r.userId);
  const teamUsers = topTeamUserIds.length
    ? await prisma.user.findMany({
        where: { id: { in: topTeamUserIds } },
        select: { id: true, email: true, firstName: true, lastName: true },
      })
    : [];
  const teamUserMap = new Map(teamUsers.map((u) => [u.id, u]));

  const topVendorIds = [...new Set([...topVendors, ...topHires].map((r) => r.vendorProfileId))];
  const vendorMeta = topVendorIds.length
    ? await prisma.vendorProfile.findMany({
        where: { id: { in: topVendorIds } },
        select: { id: true, slug: true, businessName: true, isVerified: true },
      })
    : [];
  const vendorMetaMap = new Map(vendorMeta.map((v) => [v.id, v]));

  return {
    teams: {
      totalCompanies,
      companiesWithMultiSeat: companiesWithSeats,
      activeSeats,
      pendingInvites,
      topByConsumption: topTeams.map((r) => {
        const u = teamUserMap.get(r.userId);
        return {
          userId: r.userId,
          email: u?.email ?? 'unknown',
          name: u
            ? [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.email
            : 'unknown',
          consumed: Math.abs(r._sum.delta ?? 0),
        };
      }),
    },
    vendors: {
      totalVendors,
      verifiedVendors,
      publicVendors,
      activeSubscriptions: activeVendorListingUsers.length,
      avgRating: reviewsAgg._avg.rating ?? null,
      reviewCount: reviewsAgg._count._all,
      totalLeadReveals,
      hiddenByAdmin,
      totalPlacements,
      leadsByStatus: Object.fromEntries(
        leadsByStatus.map((r) => [r.status, r._count._all])
      ) as Record<string, number>,
      topByLeads: topVendors.map((r) => {
        const v = vendorMetaMap.get(r.vendorProfileId);
        return {
          vendorProfileId: r.vendorProfileId,
          slug: v?.slug ?? '',
          businessName: v?.businessName ?? 'unknown',
          isVerified: v?.isVerified ?? false,
          leadCount: r._count._all,
        };
      }),
      topByHires: topHires.map((r) => {
        const v = vendorMetaMap.get(r.vendorProfileId);
        return {
          vendorProfileId: r.vendorProfileId,
          slug: v?.slug ?? '',
          businessName: v?.businessName ?? 'unknown',
          isVerified: v?.isVerified ?? false,
          hires: r._count._all,
        };
      }),
    },
  };
}
