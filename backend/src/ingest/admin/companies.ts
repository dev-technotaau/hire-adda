import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import {
  CompanyClaimStatus,
  CompanyMatchStatus,
  CompanyOrigin,
  ExternalJobState,
  JobOrigin,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { AppError } from '../../middleware/error';
import { SEARCH_TAGS, bumpTags, companySlugTag } from '../../services/cache-tags';
import { companyUrl } from '../../services/indexnow.service';
import { addCompanyAlias, ownsAsRegisteredEmployer } from '../companies/resolve';
import { ExternalCloseReason, closeRecord } from '../persist/lifecycle';
import { countsBy, csvList, pageArgs, paged, tableSort } from './util';
import { listOrderBy } from '../../utils/list-sort';
import { readTitle } from '../pipeline/title';

/**
 * The Companies page (free-routes §3.18, task 1.16): company profiles the
 * engine created, their aliases and visibility, merging one into a
 * registered employer's own profile (moving aliases, boards and follows),
 * registrations that matched one, and the sales leads (external jobs of
 * registered employers, which are suppressed).
 */

export const companyFilterSchema = z.object({
  q: z.string().trim().max(200).optional(),
  claimStatus: csvList(z.nativeEnum(CompanyClaimStatus)).optional(),
  hidden: z.enum(['yes', 'no']).optional(),
  merged: z.enum(['yes', 'no']).default('no'),
  sort: z.enum(['jobs', 'name', 'created']).default('jobs'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export async function listCompanies(f: z.infer<typeof companyFilterSchema>) {
  const p = pageArgs(f);
  const where: Prisma.CompanyProfileWhereInput = {
    origin: CompanyOrigin.EXTERNAL,
    ...(f.claimStatus?.length ? { claimStatus: { in: f.claimStatus } } : {}),
    ...(f.hidden ? { publicSearchable: f.hidden === 'no' } : {}),
    mergedIntoId: f.merged === 'yes' ? { not: null } : null,
    ...(f.q
      ? {
          OR: [
            { companyName: { contains: f.q, mode: 'insensitive' } },
            { primaryDomain: { contains: f.q.toLowerCase() } },
            { slug: { contains: f.q.toLowerCase() } },
          ],
        }
      : {}),
  };
  const usual: Prisma.CompanyProfileOrderByWithRelationInput[] =
    f.sort === 'name'
      ? [{ companyName: 'asc' }]
      : f.sort === 'created'
        ? [{ createdAt: 'desc' }]
        : [{ externalJobLinks: { _count: 'desc' } }, { companyName: 'asc' }];
  // A column picked in the table header wins over `sort`
  const orderBy = listOrderBy<Prisma.CompanyProfileOrderByWithRelationInput>(
    tableSort(f),
    {
      company: (o) => ({ companyName: o }),
      claim: (o) => ({ claimStatus: o }),
      liveJobs: (o) => ({ externalJobLinks: { _count: o } }),
      boards: (o) => ({ sourceBoards: { _count: o } }),
      aliases: (o) => ({ aliases: { _count: o } }),
      followers: (o) => ({ followers: { _count: o } }),
      createdAt: (o) => ({ createdAt: o }),
    },
    usual,
    (o) => ({ id: o })
  );
  const [rows, total] = await Promise.all([
    prisma.companyProfile.findMany({
      where,
      orderBy,
      skip: p.skip,
      take: p.take,
      select: {
        id: true,
        companyName: true,
        slug: true,
        logo: true,
        website: true,
        primaryDomain: true,
        claimStatus: true,
        publicSearchable: true,
        mergedIntoId: true,
        createdAt: true,
        _count: {
          select: { aliases: true, sourceBoards: true, followers: true, registrationMatches: true },
        },
      },
    }),
    prisma.companyProfile.count({ where }),
  ]);
  const live = rows.length
    ? countsBy(
        await prisma.externalJobLink.groupBy({
          by: ['companyId'],
          where: { companyId: { in: rows.map((r) => r.id) }, state: ExternalJobState.ACTIVE },
          _count: { _all: true },
        }),
        'companyId'
      )
    : {};
  return paged(
    rows.map((r) => ({ ...r, liveJobs: live[r.id] ?? 0 })),
    total,
    p
  );
}

export async function companyDetail(id: string) {
  const company = await prisma.companyProfile.findUnique({
    where: { id },
    select: {
      id: true,
      userId: true,
      companyName: true,
      slug: true,
      logo: true,
      logoVariants: true,
      coverImage: true,
      externalBranding: true,
      website: true,
      industry: true,
      companySize: true,
      headquarters: true,
      primaryDomain: true,
      origin: true,
      claimStatus: true,
      publicSearchable: true,
      mergedIntoId: true,
      mergedInto: { select: { id: true, companyName: true, slug: true } },
      createdAt: true,
      aliases: { orderBy: { createdAt: 'desc' } },
      sourceBoards: {
        select: {
          id: true,
          boardKey: true,
          displayName: true,
          status: true,
          source: { select: { key: true, displayName: true } },
        },
      },
      registrationMatches: { orderBy: { createdAt: 'desc' }, take: 20 },
      _count: { select: { followers: true, reviews: true } },
    },
  });
  if (!company) throw new AppError('Company not found', 404);
  const [records, recentJobs] = await Promise.all([
    prisma.externalJobLink.groupBy({
      by: ['state'],
      where: { companyId: id },
      _count: { _all: true },
    }),
    prisma.externalJobLink.findMany({
      where: { companyId: id },
      orderBy: { lastChangedAt: 'desc' },
      take: 20,
      select: {
        id: true,
        title: true,
        state: true,
        city: true,
        jobPostId: true,
        source: { select: { key: true } },
      },
    }),
  ]);
  return {
    ...company,
    records: countsBy(records, 'state'),
    recentJobs: recentJobs.map((r) => ({
      ...r,
      displayTitle: readTitle(r.title, { companyName: company.companyName }).title,
    })),
  };
}

export const aliasCreateSchema = z.object({
  kind: z.enum(['NAME', 'DOMAIN', 'SOURCE_REF']),
  value: z.string().trim().min(2).max(300),
});

export async function addAlias(
  companyId: string,
  input: z.infer<typeof aliasCreateSchema>,
  actorId: string
) {
  const company = await prisma.companyProfile.findUnique({
    where: { id: companyId },
    select: { id: true },
  });
  if (!company) throw new AppError('Company not found', 404);
  await addCompanyAlias(companyId, input.kind, input.value, actorId);
  return prisma.companyAlias.findMany({ where: { companyId }, orderBy: { createdAt: 'desc' } });
}

export async function removeAlias(companyId: string, aliasId: string) {
  const res = await prisma.companyAlias.deleteMany({ where: { id: aliasId, companyId } });
  if (res.count === 0) throw new AppError('Alias not found', 404);
  return { removed: true };
}

export const companyVisibilitySchema = z.object({ hidden: z.boolean() });

/** Hide or show an unclaimed profile in the directory and search. */
export async function setCompanyHidden(id: string, hidden: boolean) {
  const company = await prisma.companyProfile.findUnique({
    where: { id },
    select: { origin: true, slug: true, userId: true },
  });
  if (!company) throw new AppError('Company not found', 404);
  // A claimed profile has an owner now: its page is theirs (company claims).
  if (company.origin !== CompanyOrigin.EXTERNAL || company.userId) {
    throw new AppError('Only an unclaimed profile the engine created is managed here', 409);
  }
  const updated = await prisma.companyProfile.update({
    where: { id },
    // Shown again, an unclaimed page is indexed like any company page.
    data: { publicSearchable: !hidden, seoIndexable: !hidden },
  });
  await bumpTags([SEARCH_TAGS.employers, ...(company.slug ? [companySlugTag(company.slug)] : [])]);
  // Search engines recrawl it: gone (404) or back.
  const { queueIndexNow } = await import('../seo/ramp');
  await queueIndexNow([companyUrl(company.slug)]);
  return updated;
}

// ── Logo and cover (companies/branding.ts) ─────────────────────────────

export const brandingPartParams = z.object({
  id: z.string().uuid(),
  part: z.enum(['logo', 'cover']),
});

export {
  refetchCompanyBranding,
  removeCompanyBranding,
  replaceCompanyBranding,
} from '../companies/branding';

export const mergeCompanySchema = z.object({
  intoId: z.string().uuid(),
  /** The employer opted in to having its external jobs on its page (master §7.4); otherwise they are suppressed as leads */
  attachJobs: z.boolean().default(false),
  note: z.string().trim().max(1000).optional(),
});

/**
 * Merge an unclaimed profile into another company (normally the registered
 * employer's own): aliases, boards, follows, reviews and notices move; its
 * external jobs move too, or are suppressed as sales leads when the target
 * has an owner who hasn't opted in. The old profile points at the new one.
 */
export async function mergeCompany(
  fromId: string,
  input: z.infer<typeof mergeCompanySchema>,
  actorId: string
) {
  if (fromId === input.intoId) throw new AppError('Pick a different company', 400);
  const [from, into] = await Promise.all([
    prisma.companyProfile.findUnique({ where: { id: fromId } }),
    prisma.companyProfile.findUnique({ where: { id: input.intoId } }),
  ]);
  if (!from || !into) throw new AppError('Company not found', 404);
  if (from.origin !== CompanyOrigin.EXTERNAL || from.userId) {
    throw new AppError('Only an unclaimed profile the engine created can be merged away', 409);
  }
  if (from.mergedIntoId) throw new AppError('This profile was already merged', 409);
  if (into.mergedIntoId) {
    throw new AppError('The target was itself merged into another company', 409);
  }
  // A company claimed from an engine-made profile keeps listings, as the profile did.
  const owned = ownsAsRegisteredEmployer(into);

  // Live jobs of a registered employer that hasn't opted in: suppressed (leads).
  let suppressed = 0;
  if (owned && !input.attachJobs) {
    const live = await prisma.externalJobLink.findMany({
      where: {
        companyId: fromId,
        state: { in: [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP] },
      },
    });
    for (const link of live) {
      await closeRecord({
        link,
        reason: ExternalCloseReason.NATIVE_EMPLOYER,
        state: ExternalJobState.SUPPRESSED,
        actorId,
        note: 'Merged into a registered employer that has not opted in',
        feed: false,
      });
      suppressed++;
    }
  }

  let reviewsMoved = 0;
  await prisma.$transaction(async (tx) => {
    // Aliases: move them (kind+value is unique, so no duplicates can arise).
    await tx.companyAlias.updateMany({
      where: { companyId: fromId },
      data: { companyId: input.intoId },
    });
    await tx.jobSourceBoard.updateMany({
      where: { companyId: fromId },
      data: { companyId: input.intoId },
    });
    await tx.employerNotice.updateMany({
      where: { companyId: fromId },
      data: { companyId: input.intoId },
    });
    await tx.externalJobLink.updateMany({
      where: { companyId: fromId },
      data: { companyId: input.intoId },
    });
    await tx.jobPost.updateMany({
      where: { companyId: fromId, origin: JobOrigin.EXTERNAL },
      data: { companyId: input.intoId },
    });
    // Follows: one per candidate and company, so followers of both keep one.
    const follows = await tx.companyFollow.findMany({
      where: { companyId: fromId },
      select: { id: true, userId: true },
    });
    if (follows.length) {
      const already = new Set(
        (
          await tx.companyFollow.findMany({
            where: { companyId: input.intoId, userId: { in: follows.map((f) => f.userId) } },
            select: { userId: true },
          })
        ).map((f) => f.userId)
      );
      const move = follows.filter((f) => !already.has(f.userId)).map((f) => f.id);
      const drop = follows.filter((f) => already.has(f.userId)).map((f) => f.id);
      if (move.length) {
        await tx.companyFollow.updateMany({
          where: { id: { in: move } },
          data: { companyId: input.intoId },
        });
      }
      if (drop.length) await tx.companyFollow.deleteMany({ where: { id: { in: drop } } });
    }
    // Reviews: one per reviewer (account or device) and company. A reviewer
    // who already reviewed the surviving company keeps that review; their
    // review of the merged profile goes, with its votes and reports.
    const reviews = await tx.companyReview.findMany({
      where: { companyId: fromId },
      select: { id: true, userId: true, fingerprintHash: true },
    });
    if (reviews.length) {
      const reviewers = reviews.flatMap((r) => (r.userId ? [r.userId] : []));
      const existing = await tx.companyReview.findMany({
        where: {
          companyId: input.intoId,
          OR: [
            ...(reviewers.length ? [{ userId: { in: reviewers } }] : []),
            { fingerprintHash: { in: reviews.map((r) => r.fingerprintHash) } },
          ],
        },
        select: { userId: true, fingerprintHash: true },
      });
      const takenUsers = new Set(existing.flatMap((r) => (r.userId ? [r.userId] : [])));
      const takenDevices = new Set(existing.map((r) => r.fingerprintHash));
      const clash = (r: (typeof reviews)[number]) =>
        (r.userId !== null && takenUsers.has(r.userId)) || takenDevices.has(r.fingerprintHash);
      const move = reviews.filter((r) => !clash(r)).map((r) => r.id);
      const drop = reviews.filter(clash).map((r) => r.id);
      if (move.length) {
        await tx.companyReview.updateMany({
          where: { id: { in: move } },
          data: { companyId: input.intoId },
        });
      }
      if (drop.length) await tx.companyReview.deleteMany({ where: { id: { in: drop } } });
      reviewsMoved = move.length;
    }
    await tx.companyRegistrationMatch.updateMany({
      where: { unclaimedCompanyId: fromId, status: CompanyMatchStatus.OPEN },
      data: {
        status: CompanyMatchStatus.MERGED,
        decidedBy: actorId,
        decidedAt: new Date(),
        note: input.note ?? null,
      },
    });
    await tx.companyProfile.update({
      where: { id: fromId },
      data: { mergedIntoId: input.intoId, publicSearchable: false },
    });
    if (!into.primaryDomain && from.primaryDomain) {
      await tx.companyProfile.update({
        where: { id: input.intoId },
        data: { primaryDomain: from.primaryDomain },
      });
    }
  });
  // Both companies' ratings follow the reviews that moved.
  const { enqueueReviewAggregateRefresh } = await import('../../jobs/review-aggregate.queue');
  await enqueueReviewAggregateRefresh(input.intoId, 'company-merge');
  await enqueueReviewAggregateRefresh(fromId, 'company-merge');
  // The old name and domain keep resolving to the surviving company.
  await addCompanyAlias(input.intoId, 'NAME', from.companyName, actorId);
  if (from.primaryDomain) {
    await addCompanyAlias(input.intoId, 'DOMAIN', from.primaryDomain, actorId);
  }
  await bumpTags([
    SEARCH_TAGS.employers,
    SEARCH_TAGS.jobs,
    ...(from.slug ? [companySlugTag(from.slug)] : []),
    ...(into.slug ? [companySlugTag(into.slug)] : []),
  ]);
  logger.info(
    `Company ${fromId} merged into ${input.intoId} by ${actorId} (${suppressed} job(s) suppressed as leads, ${reviewsMoved} review(s) moved)`
  );
  return { merged: true, suppressed, reviewsMoved };
}

// ── Registration matches ───────────────────────────────────────────────

export const matchFilterSchema = z.object({
  status: csvList(z.nativeEnum(CompanyMatchStatus)).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export async function listRegistrationMatches(f: z.infer<typeof matchFilterSchema>) {
  const p = pageArgs(f);
  const where: Prisma.CompanyRegistrationMatchWhereInput = {
    status: { in: f.status?.length ? f.status : [CompanyMatchStatus.OPEN] },
  };
  const [rows, total] = await Promise.all([
    prisma.companyRegistrationMatch.findMany({
      where,
      orderBy: listOrderBy<Prisma.CompanyRegistrationMatchOrderByWithRelationInput>(
        tableSort(f),
        {
          unclaimed: (o) => ({ unclaimedCompany: { companyName: o } }),
          matchedOn: (o) => [{ matchedBy: o }, { matchedValue: o }],
          createdAt: (o) => ({ createdAt: o }),
        },
        { createdAt: 'desc' },
        (o) => ({ id: o })
      ),
      skip: p.skip,
      take: p.take,
      include: {
        unclaimedCompany: {
          select: { id: true, companyName: true, slug: true, primaryDomain: true },
        },
      },
    }),
    prisma.companyRegistrationMatch.count({ where }),
  ]);
  const employers = await prisma.companyProfile.findMany({
    where: { id: { in: rows.map((r) => r.companyId).filter((id): id is string => Boolean(id)) } },
    select: { id: true, companyName: true, slug: true, website: true, isVerified: true },
  });
  const byId = new Map(employers.map((e) => [e.id, e]));
  return paged(
    rows.map((r) => ({
      ...r,
      employerCompany: r.companyId ? (byId.get(r.companyId) ?? null) : null,
    })),
    total,
    p
  );
}

export const matchDecisionSchema = z.object({
  decision: z.enum(['merge', 'dismiss']),
  attachJobs: z.boolean().default(false),
  note: z.string().trim().max(1000).optional(),
});

export async function decideRegistrationMatch(
  id: string,
  input: z.infer<typeof matchDecisionSchema>,
  actorId: string
) {
  const match = await prisma.companyRegistrationMatch.findUnique({ where: { id } });
  if (!match) throw new AppError('Match not found', 404);
  if (match.status !== CompanyMatchStatus.OPEN) {
    throw new AppError('This match was already decided', 409);
  }
  if (input.decision === 'dismiss') {
    return prisma.companyRegistrationMatch.update({
      where: { id },
      data: {
        status: CompanyMatchStatus.DISMISSED,
        decidedBy: actorId,
        decidedAt: new Date(),
        note: input.note ?? null,
      },
    });
  }
  if (!match.companyId) {
    throw new AppError("The employer hasn't created its company profile yet", 409);
  }
  return mergeCompany(
    match.unclaimedCompanyId,
    { intoId: match.companyId, attachJobs: input.attachJobs, note: input.note },
    actorId
  );
}

// ── Sales leads (master §7.4) ──────────────────────────────────────────

/** Registered employers whose jobs the engine found elsewhere (suppressed). */
export async function salesLeads(page: { page: number; limit: number }) {
  const p = pageArgs(page);
  const groups = await prisma.externalJobLink.groupBy({
    by: ['companyId'],
    where: { closedReason: ExternalCloseReason.NATIVE_EMPLOYER, companyId: { not: null } },
    _count: { _all: true },
    _max: { lastSeenAt: true },
    orderBy: { _count: { companyId: 'desc' } },
    skip: p.skip,
    take: p.take,
  });
  const totalRows = await prisma.externalJobLink.groupBy({
    by: ['companyId'],
    where: { closedReason: ExternalCloseReason.NATIVE_EMPLOYER, companyId: { not: null } },
  });
  const companies = await prisma.companyProfile.findMany({
    where: { id: { in: groups.map((g) => g.companyId!) } },
    select: { id: true, companyName: true, slug: true, userId: true, website: true },
  });
  const byId = new Map(companies.map((c) => [c.id, c]));
  return paged(
    groups.map((g) => ({
      company: byId.get(g.companyId!) ?? null,
      jobs: g._count._all,
      lastSeenAt: g._max.lastSeenAt,
    })),
    totalRows.length,
    p
  );
}
