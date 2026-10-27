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
import { TeamMemberStatus, type Prisma } from '@prisma/client';
import { NotFoundError } from '../exceptions';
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
  isPublic?: boolean;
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
        createdAt: true,
        services: true,
        locations: true,
        user: { select: { email: true } },
      },
    }),
    prisma.vendorProfile.count({ where }),
  ]);

  // Per-vendor stats — leads + reviews — single batched aggregate query.
  const ids = items.map((v) => v.id);
  const [leadAgg, reviewAgg] = await Promise.all([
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
  ]);

  const leadMap = new Map(leadAgg.map((r) => [r.vendorProfileId, r._count._all]));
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

  const [leads, reviews, sub] = await Promise.all([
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
  ]);

  const leadCounts = leads.reduce<Record<VendorLeadStatus, number>>(
    (acc, l) => {
      acc[l.status] = (acc[l.status] ?? 0) + 1;
      return acc;
    },
    {} as Record<VendorLeadStatus, number>
  );
  const ratingStats = reviews.length
    ? {
        avg: reviews.reduce((s, r) => s + r.rating, 0) / reviews.length,
        count: reviews.length,
      }
    : { avg: null, count: 0 };

  // Job-board activity by this vendor: contact reveals (VENDOR_LEAD spends,
  // each audited) + saved postings. Surfaces the new capability for
  // super-admin oversight alongside received leads + reviews.
  const [revealRows, revealCount, savedCount] = await Promise.all([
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
  };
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

export async function setVendorVisibility(args: {
  superAdminUserId: string;
  vendorProfileId: string;
  isPublic: boolean;
  reason?: string;
}) {
  const updated = await prisma.vendorProfile.update({
    where: { id: args.vendorProfileId },
    data: { isPublic: args.isPublic },
  });
  void writeAudit({
    action: args.isPublic ? 'SUPER_ADMIN_VENDOR_UNHIDE' : 'SUPER_ADMIN_VENDOR_FORCE_HIDE',
    entity: 'VendorProfile',
    entityId: updated.id,
    performedBy: args.superAdminUserId,
    details: {
      slug: updated.slug,
      businessName: updated.businessName,
      reason: args.reason ?? null,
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
    prisma.vendorProfile.count({ where: { isPublic: true } }),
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

  const topVendorIds = topVendors.map((r) => r.vendorProfileId);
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
    },
  };
}
