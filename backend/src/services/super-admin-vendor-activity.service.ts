/**
 * Super-admin vendor activity (22 Nov 2026), read-only:
 *
 *   - every hiring request employers sent to vendors (the vendor's inbound,
 *     the employer's outbound), with where its hire follow-up stands;
 *   - every employer a vendor connected with (the vendor's outbound, the
 *     employer's inbound), with the source and the team member who did it;
 *   - one employer's side of both, and of its own vendor profile if it has one;
 *   - the hire follow-up as numbers (vendor-follow-up.ts), and a vendor's
 *     employer connects this cycle.
 *
 * The list and employer routes need `vendors.view` and `vendors.leads`: every
 * row names both the employer and the vendor. Requests and connects are kept
 * on the company owner's account (vendor.controller `actingId`), so an
 * employer is looked up through its company.
 */
import { TeamMemberStatus, type Prisma, type VendorLeadStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import { NotFoundError } from '../exceptions';
import { listOrderBy, type ListSort } from '../utils/list-sort';
import { getActiveEntitlementsForUser } from './entitlement.service';
import {
  FOLLOW_UP_STATES,
  FOLLOW_UP_WHERE,
  followUpStateOf,
  funnelFromCounts,
  type FollowUpFunnel,
  type FollowUpState,
} from './vendor-follow-up';

/** Where a connection came from (VendorEmployerConnect.source) */
export const CONNECT_SOURCES = ['MARKETPLACE', 'JOB_BOARD', 'BACKFILL'] as const;
export type ConnectSource = (typeof CONNECT_SOURCES)[number];

const MAX_PAGE_SIZE = 100;
/** The latest few shown on an employer's page; the activity page has the rest */
const EMPLOYER_RECENT = 20;

function paging(page?: number, limit?: number): { page: number; limit: number; skip: number } {
  const p = Math.max(1, Math.floor(Number(page) || 1));
  const l = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(Number(limit) || 25)));
  return { page: p, limit: l, skip: (p - 1) * l };
}

/** A from–to window on a date column; a side left out is open */
function dateWindow(from?: Date, to?: Date): Prisma.DateTimeFilter | undefined {
  if (!from && !to) return undefined;
  return { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
}

// =====================================================================
// The hire follow-up, as numbers
// =====================================================================

/** Where the accepted requests matching `where` stand in the follow-up */
export async function followUpFunnel(
  where: Prisma.VendorLeadWhereInput = {}
): Promise<FollowUpFunnel> {
  const counts = await Promise.all(
    FOLLOW_UP_STATES.map((state) =>
      prisma.vendorLead.count({ where: { AND: [where, FOLLOW_UP_WHERE[state]] } })
    )
  );
  return funnelFromCounts(
    Object.fromEntries(FOLLOW_UP_STATES.map((state, i) => [state, counts[i]])) as Record<
      FollowUpState,
      number
    >
  );
}

/** A vendor company's employer connects this cycle; null when it holds none (no plan) */
export async function connectUsageOf(
  vendorUserId: string
): Promise<{ total: number; used: number; remaining: number } | null> {
  const snapshot = await getActiveEntitlementsForUser(vendorUserId).catch(() => null);
  const pool = snapshot?.resources.VENDOR_LEAD;
  if (!pool) return null;
  return {
    total: pool.totalAllocated,
    used: pool.totalConsumed,
    remaining: Math.max(0, pool.totalRemaining),
  };
}

// =====================================================================
// Requests: employers → vendors
// =====================================================================

export interface VendorRequestListArgs {
  /** Words in the requirement, the vendor's name, the employer's email or company, or the job */
  q?: string;
  status?: VendorLeadStatus;
  followUp?: FollowUpState;
  /** The vendor it went to */
  vendorProfileId?: string;
  /** The employer account that sent it (a company owner) */
  employerUserId?: string;
  /** The sending employer's company */
  companyId?: string;
  /** Sent on or after / on or before */
  from?: Date;
  to?: Date;
  sort?: ListSort;
  page?: number;
  limit?: number;
}

const REQUEST_SELECT = {
  id: true,
  status: true,
  requirementText: true,
  responseText: true,
  // The reply-to details the employer typed into the request
  contactEmail: true,
  contactPhone: true,
  createdAt: true,
  respondedAt: true,
  expiresAt: true,
  hireOutcome: true,
  hireOutcomeAt: true,
  hireVoidedAt: true,
  followUpAt: true,
  followUpSentAt: true,
  followUpCount: true,
  jobPost: { select: { id: true, title: true, slug: true } },
  vendorProfile: { select: { id: true, slug: true, businessName: true, isVerified: true } },
  employer: {
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      companyProfile: { select: { id: true, companyName: true, slug: true } },
    },
  },
} satisfies Prisma.VendorLeadSelect;

type RequestRow = Prisma.VendorLeadGetPayload<{ select: typeof REQUEST_SELECT }>;

/** A request as staff see it: where its follow-up stands beside it */
function toRequestItem(row: RequestRow) {
  return { ...row, followUp: followUpStateOf(row) };
}

export type VendorRequestItem = ReturnType<typeof toRequestItem>;

function requestWhere(
  args: VendorRequestListArgs,
  options: { withStatus?: boolean } = {}
): Prisma.VendorLeadWhereInput {
  const and: Prisma.VendorLeadWhereInput[] = [];
  if (options.withStatus !== false && args.status) and.push({ status: args.status });
  if (args.followUp) and.push(FOLLOW_UP_WHERE[args.followUp]);
  if (args.vendorProfileId) and.push({ vendorProfileId: args.vendorProfileId });
  if (args.employerUserId) and.push({ employerId: args.employerUserId });
  if (args.companyId) {
    and.push({ employer: { companyProfile: { is: { id: args.companyId } } } });
  }
  const sent = dateWindow(args.from, args.to);
  if (sent) and.push({ createdAt: sent });
  const q = args.q?.trim();
  if (q) {
    const has = { contains: q, mode: 'insensitive' as const };
    and.push({
      OR: [
        { requirementText: has },
        { vendorProfile: { businessName: has } },
        { employer: { email: has } },
        { employer: { companyProfile: { is: { companyName: has } } } },
        { jobPost: { is: { title: has } } },
      ],
    });
  }
  return and.length > 0 ? { AND: and } : {};
}

/** Every hiring request employers sent to vendors, newest first, filtered and paged */
export async function listVendorRequests(args: VendorRequestListArgs = {}) {
  const { page, limit, skip } = paging(args.page, args.limit);
  const where = requestWhere(args);
  const [rows, total, byStatus] = await Promise.all([
    prisma.vendorLead.findMany({
      where,
      orderBy: listOrderBy<Prisma.VendorLeadOrderByWithRelationInput>(
        args.sort,
        {
          sent: (o) => ({ createdAt: o }),
          status: (o) => ({ status: o }),
          answered: (o) => ({ respondedAt: o }),
          vendor: (o) => ({ vendorProfile: { businessName: o } }),
          employer: (o) => ({ employer: { email: o } }),
        },
        [{ createdAt: 'desc' }, { id: 'desc' }],
        (o) => ({ id: o })
      ),
      skip,
      take: limit,
      select: REQUEST_SELECT,
    }),
    prisma.vendorLead.count({ where }),
    // Each status under the other filters, for the status picker's counts
    prisma.vendorLead.groupBy({
      by: ['status'],
      where: requestWhere(args, { withStatus: false }),
      _count: { _all: true },
    }),
  ]);
  return {
    items: rows.map(toRequestItem),
    statusCounts: Object.fromEntries(byStatus.map((g) => [g.status, g._count._all])) as Record<
      string,
      number
    >,
    pagination: { total, page, limit, pages: Math.ceil(total / limit) || 1 },
  };
}

// =====================================================================
// Connects: vendors → employers
// =====================================================================

export interface VendorConnectListArgs {
  /** Words in the employer's company name, or the vendor's name or email */
  q?: string;
  source?: ConnectSource;
  /** The vendor that connected */
  vendorProfileId?: string;
  /** The employer's company it connected with */
  companyId?: string;
  /** Connected on or after / on or before */
  from?: Date;
  to?: Date;
  sort?: ListSort;
  page?: number;
  limit?: number;
}

const CONNECT_SELECT = {
  id: true,
  source: true,
  createdAt: true,
  actorId: true,
  company: {
    select: {
      id: true,
      companyName: true,
      slug: true,
      isVerified: true,
      openToVendors: true,
      // The employer's account, for its page in Users
      userId: true,
    },
  },
  vendorUser: {
    select: {
      id: true,
      email: true,
      vendorProfile: { select: { id: true, slug: true, businessName: true, isVerified: true } },
    },
  },
} satisfies Prisma.VendorEmployerConnectSelect;

type ConnectRow = Prisma.VendorEmployerConnectGetPayload<{ select: typeof CONNECT_SELECT }>;

/** Name the team member behind each connection (backfilled ones have none) */
async function withActors(rows: ConnectRow[]) {
  const ids = [...new Set(rows.map((r) => r.actorId).filter((id): id is string => Boolean(id)))];
  const users = ids.length
    ? await prisma.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, email: true, firstName: true, lastName: true },
      })
    : [];
  const byId = new Map(users.map((u) => [u.id, u]));
  return rows.map(({ actorId, ...row }) => {
    const actor = actorId ? byId.get(actorId) : undefined;
    return {
      ...row,
      actor: actor
        ? {
            id: actor.id,
            email: actor.email,
            name: [actor.firstName, actor.lastName].filter(Boolean).join(' ').trim() || null,
          }
        : null,
    };
  });
}

export type VendorConnectItem = Awaited<ReturnType<typeof withActors>>[number];

function connectWhere(
  args: VendorConnectListArgs,
  options: { withSource?: boolean } = {}
): Prisma.VendorEmployerConnectWhereInput {
  const and: Prisma.VendorEmployerConnectWhereInput[] = [];
  if (options.withSource !== false && args.source) and.push({ source: args.source });
  if (args.vendorProfileId) {
    and.push({ vendorUser: { vendorProfile: { is: { id: args.vendorProfileId } } } });
  }
  if (args.companyId) and.push({ companyId: args.companyId });
  const at = dateWindow(args.from, args.to);
  if (at) and.push({ createdAt: at });
  const q = args.q?.trim();
  if (q) {
    const has = { contains: q, mode: 'insensitive' as const };
    and.push({
      OR: [
        { company: { companyName: has } },
        { vendorUser: { email: has } },
        { vendorUser: { vendorProfile: { is: { businessName: has } } } },
      ],
    });
  }
  return and.length > 0 ? { AND: and } : {};
}

/** Every employer a vendor connected with, newest first, filtered and paged */
export async function listVendorConnects(args: VendorConnectListArgs = {}) {
  const { page, limit, skip } = paging(args.page, args.limit);
  const where = connectWhere(args);
  const [rows, total, bySource] = await Promise.all([
    prisma.vendorEmployerConnect.findMany({
      where,
      orderBy: listOrderBy<Prisma.VendorEmployerConnectOrderByWithRelationInput>(
        args.sort,
        {
          connected: (o) => ({ createdAt: o }),
          source: (o) => ({ source: o }),
          company: (o) => ({ company: { companyName: o } }),
        },
        [{ createdAt: 'desc' }, { id: 'desc' }],
        (o) => ({ id: o })
      ),
      skip,
      take: limit,
      select: CONNECT_SELECT,
    }),
    prisma.vendorEmployerConnect.count({ where }),
    prisma.vendorEmployerConnect.groupBy({
      by: ['source'],
      where: connectWhere(args, { withSource: false }),
      _count: { _all: true },
    }),
  ]);
  return {
    items: await withActors(rows),
    sourceCounts: Object.fromEntries(bySource.map((g) => [g.source, g._count._all])) as Record<
      string,
      number
    >,
    pagination: { total, page, limit, pages: Math.ceil(total / limit) || 1 },
  };
}

// =====================================================================
// One employer's side
// =====================================================================

const COMPANY_SELECT = {
  id: true,
  companyName: true,
  slug: true,
  isVerified: true,
  openToVendors: true,
  userId: true,
} satisfies Prisma.CompanyProfileSelect;

/**
 * An employer's vendor activity, for its page in Users: the requests its
 * company sent vendors (and their follow-ups), the vendors that connected with
 * it, and its own vendor side when the company runs a vendor profile too. A
 * team member sees their company's.
 */
export async function getEmployerVendorActivity(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) throw new NotFoundError('User not found');

  let company = await prisma.companyProfile.findUnique({
    where: { userId },
    select: COMPANY_SELECT,
  });
  let viaTeam = false;
  if (!company) {
    const seat = await prisma.employerTeamMember.findFirst({
      where: { userId, status: TeamMemberStatus.ACTIVE },
      orderBy: { joinedAt: 'desc' },
      select: { company: { select: COMPANY_SELECT } },
    });
    company = seat?.company ?? null;
    viaTeam = Boolean(company);
  }
  if (!company?.userId) {
    return {
      company: null,
      requestsSent: null,
      followUps: null,
      connectedBy: null,
      asVendor: null,
    };
  }
  const ownerId = company.userId;

  const sentWhere: Prisma.VendorLeadWhereInput = { employerId: ownerId };
  const [sentRows, sentTotal, sentByStatus, followUps, connectRows, connectTotal, vendorProfile] =
    await Promise.all([
      prisma.vendorLead.findMany({
        where: sentWhere,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: EMPLOYER_RECENT,
        select: REQUEST_SELECT,
      }),
      prisma.vendorLead.count({ where: sentWhere }),
      prisma.vendorLead.groupBy({
        by: ['status'],
        where: sentWhere,
        _count: { _all: true },
      }),
      followUpFunnel(sentWhere),
      prisma.vendorEmployerConnect.findMany({
        where: { companyId: company.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: EMPLOYER_RECENT,
        select: CONNECT_SELECT,
      }),
      prisma.vendorEmployerConnect.count({ where: { companyId: company.id } }),
      prisma.vendorProfile.findUnique({
        where: { userId: ownerId },
        select: { id: true, slug: true, businessName: true },
      }),
    ]);

  // The company's own vendor side: employers it connected with, requests it received
  const asVendor = vendorProfile
    ? {
        ...vendorProfile,
        connectsMade: await prisma.vendorEmployerConnect.count({
          where: { vendorUserId: ownerId },
        }),
        requestsReceived: await prisma.vendorLead.count({
          where: { vendorProfileId: vendorProfile.id },
        }),
      }
    : null;

  return {
    company: { ...company, viaTeam },
    requestsSent: {
      total: sentTotal,
      byStatus: Object.fromEntries(sentByStatus.map((g) => [g.status, g._count._all])) as Record<
        string,
        number
      >,
      recent: sentRows.map(toRequestItem),
    },
    followUps,
    connectedBy: { total: connectTotal, recent: await withActors(connectRows) },
    asVendor,
  };
}
