/**
 * Job shares (10 Nov 2026): every job link someone shared, and what followed.
 *
 * A share button (a job card, a job page) makes a 10-character code in the
 * browser, puts it in the link (`/jobs/{slug}?ref={code}`) and reports it
 * here (POST /public/job-shares, type SHARE). The shared job's page reports
 * each open (type OPEN), and a sign-in after one links the person's earlier
 * opens to their account (type CLAIM). What they did next is read from the
 * records themselves, so a report can't make it up: applications
 * (JobApplication), saves (SavedJob) and apply click-outs to the employer's
 * site (JobOutboundClick), within 30 days of their open.
 *
 * Who is known:
 * - The sharer: their account when signed in; a guest by a monthly anonymous
 *   id (ingest/privacy anonIdFor, the one apply click-outs use).
 * - Whoever opened: their account when signed in, else the same anonymous
 *   id. Nothing is kept in their browser unless they accepted analytics
 *   cookies (then a token links a later sign-up). Declined analytics or Do
 *   Not Track: counted, never identified.
 * - The sharer opening their own link is left out of every count.
 *
 * Read at /super-admin/job-shares (permission `analytics.shares`), and as
 * share counts beside visits on the employer and admin job pages and the
 * external jobs pages. Counts come from this table, never a JobPost column:
 * a JobPost write would re-sync the job to search.
 */
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { anonIdFor, uaClass } from '../ingest/privacy';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Opens and sign-ins are kept this long; the shares and their open counts stay */
export const JOB_SHARE_EVENT_TTL_DAYS = 730;
/** A share sheet closed without sharing is kept this long */
const CANCELLED_SHARE_TTL_DAYS = 180;
/** What someone does this soon after opening a shared link followed from it */
export const SHARE_FOLLOW_UP_DAYS = 30;
/** Applying to another job this soon after opening one counts as going on to apply */
const OTHER_APPLY_DAYS = 14;
/** Opens of one link by one person this close together are one open (a reload) */
const REPEAT_OPEN_MS = 30 * 60 * 1000;
/** A sign-in links to a guest's open by their anonymous id only this soon after it */
const ANON_LINK_MS = 2 * 60 * 60 * 1000;
/** Links one person can make for one job in an hour; more is a script */
const SHARES_PER_JOB_HOUR = 20;

export const JOB_SHARE_CHANNELS = [
  'WHATSAPP',
  'LINKEDIN',
  'X',
  'FACEBOOK',
  'TELEGRAM',
  'EMAIL',
  'COPY_LINK',
  'NATIVE',
] as const;
export type JobShareChannel = (typeof JOB_SHARE_CHANNELS)[number];

/** Where the share button was */
export const JOB_SHARE_SURFACES = [
  'JOB_PAGE',
  'CANDIDATE_JOB_PAGE',
  'EMPLOYER_JOB_PAGE',
  'JOB_CARD',
  'CANDIDATE_JOB_CARD',
  'HOME',
  'COMPANY_PAGE',
  'SIMILAR_JOBS',
  'SAVED_JOBS',
  'RECOMMENDATIONS',
  'DASHBOARD',
  'JOB_ALERTS',
  'MAP',
  'VENDOR_JOBS',
  'EMPLOYER_JOBS',
  'EMPLOYER_PROFILE',
  'OTHER',
] as const;

const SHARER_ROLES = ['CANDIDATE', 'EMPLOYER', 'ADMIN', 'SUPER_ADMIN'] as const;

// ═══════════════════════════════════════════════════════════════════════
// Recording what the share buttons and shared pages report
// ═══════════════════════════════════════════════════════════════════════

const code = z.string().regex(/^[A-Za-z0-9]{10}$/);
const token = z.string().uuid();
/**
 * What the person's browser allows: FULL (accepted analytics cookies),
 * BASIC (not asked yet) or ANONYMOUS (declined, or Do Not Track).
 */
const tracking = z.enum(['FULL', 'BASIC', 'ANONYMOUS']).default('BASIC');

export const jobShareBeaconSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('SHARE'),
    code,
    jobId: z.string().uuid(),
    channel: z.enum(JOB_SHARE_CHANNELS),
    surface: z
      .string()
      .max(40)
      .transform((s) => ((JOB_SHARE_SURFACES as readonly string[]).includes(s) ? s : 'OTHER')),
    /** The device's share sheet was closed without sharing */
    cancelled: z.boolean().optional(),
    tracking,
    /**
     * The tokens of the shared links this browser opened lately (kept only
     * with analytics consent); the one for this job marks a re-share
     */
    viaTokens: z.array(token).max(10).optional(),
  }),
  z.object({
    type: z.literal('OPEN'),
    code,
    tracking,
    token: token.optional(),
    /** The browser made this link itself */
    self: z.boolean().optional(),
    referrer: z.string().max(500).optional(),
  }),
  z.object({
    type: z.literal('CLAIM'),
    tracking,
    tokens: z.array(token).max(20).optional(),
  }),
]);
export type JobShareBeacon = z.infer<typeof jobShareBeaconSchema>;

/** Who sent a report, from the request (never from the report itself). */
export interface ShareReporter {
  userId?: string | null;
  role?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

/** Store what a share button or shared page reported. Robots and link previews are nobody. */
export async function recordJobShareBeacon(
  beacon: JobShareBeacon,
  who: ShareReporter
): Promise<void> {
  const ua = uaClass(who.userAgent);
  if (ua === 'bot' || ua === 'prefetch') return;
  if (beacon.type === 'SHARE') return recordShare(beacon, who);
  if (beacon.type === 'OPEN') return recordOpen(beacon, who, ua);
  return linkOpensToAccount(beacon, who);
}

type ShareBeacon = Extract<JobShareBeacon, { type: 'SHARE' }>;
type OpenBeacon = Extract<JobShareBeacon, { type: 'OPEN' }>;
type ClaimBeacon = Extract<JobShareBeacon, { type: 'CLAIM' }>;

async function recordShare(b: ShareBeacon, who: ShareReporter): Promise<void> {
  const job = await prisma.jobPost.findUnique({ where: { id: b.jobId }, select: { id: true } });
  if (!job) return;
  const tracked = b.tracking !== 'ANONYMOUS';
  const device = tracked ? anonIdFor(who.ip, who.userAgent) : null;
  const userId = who.userId ?? null;
  const sharerAnonId = userId ? null : device;
  if (userId || sharerAnonId) {
    const recent = await prisma.jobShare.count({
      where: {
        jobId: b.jobId,
        createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) },
        ...(userId ? { sharerId: userId } : { sharerAnonId }),
      },
    });
    if (recent >= SHARES_PER_JOB_HOUR) return;
  }
  const parentId = b.cancelled
    ? null
    : await arrivedThrough(b.jobId, {
        userId,
        anonId: device,
        tokens: b.tracking === 'FULL' ? (b.viaTokens ?? []) : [],
      });
  try {
    await prisma.jobShare.create({
      data: {
        code: b.code,
        jobId: b.jobId,
        sharerId: userId,
        sharerRole: userId ? who.role || null : null,
        sharerAnonId,
        channel: b.channel,
        surface: b.surface,
        status: b.cancelled ? 'CANCELLED' : 'SHARED',
        parentId,
      },
    });
  } catch (error) {
    // The code is taken (a report sent twice): the first one stands
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return;
    throw error;
  }
}

/**
 * The shared link this person opened for the same job before passing it on:
 * by account or the token their browser kept (30 days), or by anonymous id
 * (2 hours: people on one connection with the same browser share that id).
 */
async function arrivedThrough(
  jobId: string,
  who: { userId: string | null; anonId: string | null; tokens: string[] }
): Promise<string | null> {
  const now = Date.now();
  const recent: Prisma.JobShareEventWhereInput[] = [];
  if (who.userId) recent.push({ userId: who.userId });
  if (who.tokens.length) recent.push({ visitorToken: { in: who.tokens } });
  const tries: Prisma.JobShareEventWhereInput[] = [];
  if (recent.length) {
    tries.push({ OR: recent, createdAt: { gte: new Date(now - SHARE_FOLLOW_UP_DAYS * DAY_MS) } });
  }
  if (who.anonId) {
    tries.push({ anonId: who.anonId, createdAt: { gte: new Date(now - ANON_LINK_MS) } });
  }
  for (const where of tries) {
    const open = await prisma.jobShareEvent.findFirst({
      where: { ...where, kind: 'OPEN', self: false, share: { jobId } },
      orderBy: { createdAt: 'desc' },
      select: { shareId: true },
    });
    if (open) return open.shareId;
  }
  return null;
}

const OWN_HOST = /(^|\.)hireadda\.in$|^localhost$/i;

/** The site a link was opened from, without the path; none for our own pages. */
function referrerHostOf(referrer: string | undefined): string | null {
  if (!referrer) return null;
  try {
    const host = new URL(referrer.includes('://') ? referrer : `https://${referrer}`).hostname
      .toLowerCase()
      .replace(/^www\./, '');
    if (!host || host.length > 120 || OWN_HOST.test(host)) return null;
    return host;
  } catch {
    return null;
  }
}

async function recordOpen(
  b: OpenBeacon,
  who: ShareReporter,
  ua: 'mobile' | 'desktop'
): Promise<void> {
  const share = await prisma.jobShare.findUnique({
    where: { code: b.code },
    select: { id: true, sharerId: true, sharerAnonId: true, firstOpenedAt: true },
  });
  if (!share) return;
  const device = anonIdFor(who.ip, who.userAgent);
  const tracked = b.tracking !== 'ANONYMOUS';
  const userId = tracked ? (who.userId ?? null) : null;
  const anonId = tracked && !who.userId ? device : null;
  const visitorToken = b.tracking === 'FULL' ? (b.token ?? null) : null;
  // Compared, never kept, for someone who declined analytics
  const self =
    b.self === true ||
    (!!who.userId && who.userId === share.sharerId) ||
    (!!device && device === share.sharerAnonId);
  const now = new Date();
  const person: Prisma.JobShareEventWhereInput | null = userId
    ? { userId }
    : anonId
      ? { anonId }
      : visitorToken
        ? { visitorToken }
        : null;
  if (person) {
    const repeat = await prisma.jobShareEvent.findFirst({
      where: {
        ...person,
        shareId: share.id,
        kind: 'OPEN',
        createdAt: { gte: new Date(now.getTime() - REPEAT_OPEN_MS) },
      },
      select: { id: true },
    });
    if (repeat) return;
  }
  await prisma.jobShareEvent.create({
    data: {
      shareId: share.id,
      kind: 'OPEN',
      userId,
      anonId,
      visitorToken,
      self,
      device: ua,
      referrerHost: referrerHostOf(b.referrer),
      createdAt: now,
    },
  });
  if (!self) {
    await prisma.jobShare.update({
      where: { id: share.id },
      data: {
        openCount: { increment: 1 },
        lastOpenedAt: now,
        ...(share.firstOpenedAt ? {} : { firstOpenedAt: now }),
      },
    });
  }
}

/**
 * A sign-in (or sign-up) after opening shared links as a guest: those opens
 * become theirs, and each link gets one SIGNED_UP (the account is newer than
 * the open) or SIGNED_IN. The sharer finding their own link is marked so and
 * leaves the counts.
 */
async function linkOpensToAccount(b: ClaimBeacon, who: ShareReporter): Promise<void> {
  const userId = who.userId;
  if (!userId || b.tracking === 'ANONYMOUS') return;
  const now = Date.now();
  const ways: Prisma.JobShareEventWhereInput[] = [];
  if (b.tracking === 'FULL' && b.tokens?.length) {
    ways.push({
      visitorToken: { in: b.tokens },
      createdAt: { gte: new Date(now - SHARE_FOLLOW_UP_DAYS * DAY_MS) },
    });
  }
  const device = anonIdFor(who.ip, who.userAgent);
  if (device) ways.push({ anonId: device, createdAt: { gte: new Date(now - ANON_LINK_MS) } });
  if (ways.length === 0) return;

  const opens = await prisma.jobShareEvent.findMany({
    where: { kind: 'OPEN', userId: null, OR: ways },
    select: {
      id: true,
      shareId: true,
      self: true,
      createdAt: true,
      share: { select: { sharerId: true } },
    },
    orderBy: { createdAt: 'asc' },
    take: 100,
  });
  if (opens.length === 0) return;
  const own = opens.filter((o) => o.share.sharerId === userId);
  const theirs = opens.filter((o) => o.share.sharerId !== userId);

  await prisma.$transaction(async (tx) => {
    if (theirs.length) {
      await tx.jobShareEvent.updateMany({
        where: { id: { in: theirs.map((o) => o.id) } },
        data: { userId },
      });
    }
    if (own.length) {
      await tx.jobShareEvent.updateMany({
        where: { id: { in: own.map((o) => o.id) } },
        data: { userId, self: true },
      });
      // They were counted as someone else's opens
      const counted = new Map<string, number>();
      for (const o of own) if (!o.self) counted.set(o.shareId, (counted.get(o.shareId) ?? 0) + 1);
      for (const [shareId, n] of counted) {
        await tx.$executeRaw`
          UPDATE "JobShare" SET "openCount" = GREATEST(0, "openCount" - ${n}::int) WHERE id = ${shareId}`;
      }
    }
  });

  const firstOpen = new Map<string, Date>();
  for (const o of theirs) {
    if (!o.self && !firstOpen.has(o.shareId)) firstOpen.set(o.shareId, o.createdAt);
  }
  if (firstOpen.size === 0) return;
  const [user, already] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true } }),
    prisma.jobShareEvent.findMany({
      where: {
        shareId: { in: [...firstOpen.keys()] },
        userId,
        kind: { in: ['SIGNED_UP', 'SIGNED_IN'] },
      },
      select: { shareId: true },
    }),
  ]);
  const done = new Set(already.map((e) => e.shareId));
  const rows = [...firstOpen]
    .filter(([shareId]) => !done.has(shareId))
    .map(([shareId, openedAt]) => ({
      shareId,
      // A minute's grace: the account and the open can be stamped out of order
      kind:
        user && user.createdAt.getTime() >= openedAt.getTime() - 60_000
          ? ('SIGNED_UP' as const)
          : ('SIGNED_IN' as const),
      userId,
    }));
  if (rows.length) await prisma.jobShareEvent.createMany({ data: rows });
}

/** Rows past their keeping time (the search-history sweep). */
export async function purgeOldJobShareData(
  now = new Date()
): Promise<{ events: number; cancelled: number }> {
  const [events, cancelled] = await Promise.all([
    prisma.jobShareEvent.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - JOB_SHARE_EVENT_TTL_DAYS * DAY_MS) } },
    }),
    prisma.jobShare.deleteMany({
      where: {
        status: 'CANCELLED',
        createdAt: { lt: new Date(now.getTime() - CANCELLED_SHARE_TTL_DAYS * DAY_MS) },
      },
    }),
  ]);
  return { events: events.count, cancelled: cancelled.count };
}

// ═══════════════════════════════════════════════════════════════════════
// Share counts beside views (employer and admin job pages, external jobs)
// ═══════════════════════════════════════════════════════════════════════

/** The `_count` select for a job's shares (made, not a share sheet closed). */
export const SHARED_COUNT = { where: { status: 'SHARED' as const } };

/** How many times each job was shared. */
export async function shareCountsFor(jobIds: string[]): Promise<Map<string, number>> {
  if (jobIds.length === 0) return new Map();
  const rows = await prisma.jobShare.groupBy({
    by: ['jobId'],
    where: { jobId: { in: jobIds }, status: 'SHARED' },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.jobId, r._count._all]));
}

// ═══════════════════════════════════════════════════════════════════════
// The period and the shares asked about
// ═══════════════════════════════════════════════════════════════════════

const instant = z.preprocess(
  (v) => (v === '' || v === null ? undefined : v),
  z
    .string()
    .max(40)
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Not a date')
    .optional()
);
const allOr = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess(
    (v) => (v === '' || v === null ? undefined : v),
    z.enum(['ALL', ...values]).optional()
  );

export const jobSharesQuerySchema = z.object({
  from: instant,
  to: instant,
  channel: allOr(JOB_SHARE_CHANNELS),
  surface: allOr(JOB_SHARE_SURFACES),
  role: allOr([...SHARER_ROLES, 'GUEST'] as const),
  origin: allOr(['NATIVE', 'EXTERNAL'] as const),
  jobId: z.preprocess((v) => (v === '' ? undefined : v), z.string().uuid().optional()),
  sharerId: z.preprocess((v) => (v === '' ? undefined : v), z.string().uuid().optional()),
  limit: z.coerce.number().int().min(5).max(100).optional(),
});
export type JobSharesQuery = z.infer<typeof jobSharesQuerySchema>;

export const jobShareListQuerySchema = jobSharesQuerySchema.extend({
  status: z.enum(['SHARED', 'CANCELLED']).optional(),
  q: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() || undefined : v),
    z.string().max(120).optional()
  ),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
  pageSize: z.coerce.number().int().min(5).max(100).optional(),
});
export type JobShareListQuery = z.infer<typeof jobShareListQuerySchema>;

export interface JobSharesScope {
  from: Date;
  to: Date;
  channel: string | null;
  surface: string | null;
  role: string | null;
  origin: 'NATIVE' | 'EXTERNAL' | null;
  jobId: string | null;
  sharerId: string | null;
  limit: number;
}

const pick = (v: string | undefined) => (v && v !== 'ALL' ? v : null);

/** The period asked for (the last 30 days by default) and the filters. */
export function jobSharesScopeOf(q: Partial<JobSharesQuery>, now = new Date()): JobSharesScope {
  const to = q.to ? new Date(q.to) : now;
  const from = q.from ? new Date(q.from) : new Date(to.getTime() - 30 * DAY_MS);
  const [a, b] = from <= to ? [from, to] : [to, from];
  return {
    from: a,
    to: b,
    channel: pick(q.channel),
    surface: pick(q.surface),
    role: pick(q.role),
    origin: pick(q.origin) as JobSharesScope['origin'],
    jobId: q.jobId ?? null,
    sharerId: q.sharerId ?? null,
    limit: q.limit ?? 25,
  };
}

/** The shares of a scope (`s` JobShare joined to `j` JobPost). */
function shareWhere(scope: JobSharesScope, status: 'SHARED' | 'CANCELLED' = 'SHARED'): Prisma.Sql {
  const parts: Prisma.Sql[] = [
    Prisma.sql`s."createdAt" >= ${scope.from} AND s."createdAt" <= ${scope.to}`,
    Prisma.sql`s.status = ${status}::"JobShareStatus"`,
  ];
  if (scope.channel) parts.push(Prisma.sql`s.channel = ${scope.channel}`);
  if (scope.surface) parts.push(Prisma.sql`s.surface = ${scope.surface}`);
  if (scope.role === 'GUEST') parts.push(Prisma.sql`s."sharerId" IS NULL`);
  else if (scope.role) parts.push(Prisma.sql`s."sharerRole" = ${scope.role}`);
  if (scope.origin) parts.push(Prisma.sql`j.origin = ${scope.origin}::"JobOrigin"`);
  if (scope.jobId) parts.push(Prisma.sql`s."jobId" = ${scope.jobId}`);
  if (scope.sharerId) parts.push(Prisma.sql`s."sharerId" = ${scope.sharerId}`);
  return Prisma.join(parts, ' AND ');
}

const FOLLOW_UP = Prisma.raw(`interval '${SHARE_FOLLOW_UP_DAYS} days'`);
const OTHER_APPLY = Prisma.raw(`interval '${OTHER_APPLY_DAYS} days'`);

/**
 * The CTEs every read starts from: `sh` the shares, `op` each person's first
 * open of each (not the sharer, and only people we can follow), and what
 * followed within 30 days: `ap` applications, `co` apply click-outs to the
 * employer's site, `sv` saves; `ao` applications to other jobs (14 days).
 */
function followUps(scope: JobSharesScope): Prisma.Sql {
  return Prisma.sql`
    sh AS (
      SELECT s.id, s."jobId", s."sharerId", s."sharerAnonId", s."sharerRole", s.channel,
             s.surface, s."openCount", s."parentId", s."createdAt", j.origin::text AS origin
      FROM "JobShare" s JOIN "JobPost" j ON j.id = s."jobId"
      WHERE ${shareWhere(scope)}
    ),
    op AS (
      SELECT e."shareId", sh."jobId", e."userId", e."anonId", min(e."createdAt") AS at
      FROM "JobShareEvent" e JOIN sh ON sh.id = e."shareId"
      WHERE e.kind = 'OPEN' AND NOT e.self AND (e."userId" IS NOT NULL OR e."anonId" IS NOT NULL)
      GROUP BY e."shareId", sh."jobId", e."userId", e."anonId"
    ),
    ap AS (
      SELECT DISTINCT op."shareId", a.id AS app_id
      FROM op
      JOIN "CandidateProfile" cp ON cp."userId" = op."userId"
      JOIN "JobApplication" a ON a."candidateId" = cp.id AND a."jobId" = op."jobId"
       AND a."appliedAt" >= op.at AND a."appliedAt" < op.at + ${FOLLOW_UP}
    ),
    co AS (
      SELECT DISTINCT op."shareId", coalesce(c."userId", c."anonId") || ':' || c."jobPostId" AS click_who
      FROM op
      JOIN "JobOutboundClick" c ON c."jobPostId" = op."jobId" AND c.outcome = 'REDIRECTED'
       AND c."createdAt" >= op.at AND c."createdAt" < op.at + ${FOLLOW_UP}
       AND (c."userId" = op."userId" OR (c."userId" IS NULL AND c."anonId" = op."anonId"))
    ),
    sv AS (
      SELECT DISTINCT op."shareId", v.id AS save_id
      FROM op
      JOIN "SavedJob" v ON v."userId" = op."userId" AND v."jobId" = op."jobId"
       AND v."createdAt" >= op.at AND v."createdAt" < op.at + ${FOLLOW_UP}
    ),
    ao AS (
      SELECT DISTINCT op."shareId", a.id AS app_id
      FROM op
      JOIN "CandidateProfile" cp ON cp."userId" = op."userId"
      JOIN "JobApplication" a ON a."candidateId" = cp.id AND a."jobId" <> op."jobId"
       AND a."appliedAt" >= op.at AND a."appliedAt" < op.at + ${OTHER_APPLY}
    )`;
}

/** Opens by anyone but the sharer, with who opened (anonymous opens count once each). */
const OPENS = Prisma.sql`
  oe AS (
    SELECT e."shareId", e.id, e."createdAt",
           coalesce(e."userId", e."anonId", e."visitorToken", e.id) AS who
    FROM "JobShareEvent" e JOIN sh ON sh.id = e."shareId"
    WHERE e.kind = 'OPEN' AND NOT e.self
  )`;

const num = (v: unknown): number => {
  if (typeof v === 'number') return v;
  if (typeof v === 'bigint') return Number(v);
  if (v instanceof Prisma.Decimal) return v.toNumber();
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const isoOf = (v: unknown): string | null =>
  v === null || v === undefined
    ? null
    : v instanceof Date
      ? v.toISOString()
      : new Date(String(v)).toISOString();
const share = (part: number, whole: number) => (whole > 0 ? Math.min(1, part / whole) : null);

// ═══════════════════════════════════════════════════════════════════════
// The overview
// ═══════════════════════════════════════════════════════════════════════

export interface ShareBreakdownRow {
  key: string;
  shares: number;
  opens: number;
  openedShares: number;
  applied: number;
  clickedOut: number;
}

export interface JobSharesSummary {
  from: string;
  to: string;
  /** Links shared (a share sheet closed without sharing isn't one) */
  shares: number;
  /** Different people who shared (accounts, and guests by anonymous id) */
  sharers: number;
  /** Share sheets opened and closed without sharing */
  cancelled: number;
  /** Opens by anyone but the sharer */
  opens: number;
  /** Different people who opened (anonymous opens count once each) */
  people: number;
  /** Links opened at least once */
  openedShares: number;
  openRate: number | null;
  /** Accounts made after opening a link */
  signedUp: number;
  /** Signed in after opening a link as a guest */
  signedIn: number;
  /** Applications to the shared job within 30 days of opening it */
  applied: number;
  /** People who went to the employer's site to apply (external jobs) */
  clickedOut: number;
  saved: number;
  /** Applications to other jobs within 14 days of opening a shared one */
  appliedElsewhere: number;
  /** Links made by people who arrived through a shared link */
  reshares: number;
  byDay: Array<{ day: string; shares: number; opens: number }>;
  byChannel: ShareBreakdownRow[];
  bySurface: ShareBreakdownRow[];
  byRole: ShareBreakdownRow[];
  byOrigin: ShareBreakdownRow[];
}

export async function jobSharesSummary(scope: JobSharesScope): Promise<JobSharesSummary> {
  const ctes = followUps(scope);
  const [totalsRows, cancelledRows, sharesByDay, opensByDay, breakdown] = await Promise.all([
    prisma.$queryRaw<Array<Record<string, unknown>>>`
      WITH ${ctes}, ${OPENS}
      SELECT
        (SELECT count(*) FROM sh) AS shares,
        (SELECT count(DISTINCT coalesce("sharerId", "sharerAnonId", id)) FROM sh) AS sharers,
        (SELECT count(*) FROM oe) AS opens,
        (SELECT count(DISTINCT who) FROM oe) AS people,
        (SELECT count(DISTINCT "shareId") FROM oe) AS opened_shares,
        (SELECT count(*) FROM "JobShareEvent" e JOIN sh ON sh.id = e."shareId"
          WHERE e.kind = 'SIGNED_UP') AS signed_up,
        (SELECT count(*) FROM "JobShareEvent" e JOIN sh ON sh.id = e."shareId"
          WHERE e.kind = 'SIGNED_IN') AS signed_in,
        (SELECT count(DISTINCT app_id) FROM ap) AS applied,
        (SELECT count(DISTINCT click_who) FROM co) AS clicked_out,
        (SELECT count(DISTINCT save_id) FROM sv) AS saved,
        (SELECT count(DISTINCT app_id) FROM ao) AS applied_elsewhere,
        (SELECT count(*) FROM "JobShare" c JOIN sh ON sh.id = c."parentId"
          WHERE c.status = 'SHARED') AS reshares`,
    prisma.$queryRaw<Array<{ n: unknown }>>`
      SELECT count(*) AS n FROM "JobShare" s JOIN "JobPost" j ON j.id = s."jobId"
      WHERE ${shareWhere(scope, 'CANCELLED')}`,
    prisma.$queryRaw<Array<{ day: string; n: unknown }>>`
      SELECT to_char((s."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day,
             count(*) AS n
      FROM "JobShare" s JOIN "JobPost" j ON j.id = s."jobId"
      WHERE ${shareWhere(scope)}
      GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw<Array<{ day: string; n: unknown }>>`
      WITH sh AS (
        SELECT s.id FROM "JobShare" s JOIN "JobPost" j ON j.id = s."jobId" WHERE ${shareWhere(scope)}
      )
      SELECT to_char((e."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day,
             count(*) AS n
      FROM "JobShareEvent" e JOIN sh ON sh.id = e."shareId"
      WHERE e.kind = 'OPEN' AND NOT e.self AND e."createdAt" <= ${scope.to}
      GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw<Array<Record<string, unknown>>>`
      WITH ${ctes}, ${OPENS},
      per AS (
        SELECT sh.id, sh.channel, sh.surface, coalesce(sh."sharerRole", 'GUEST') AS role, sh.origin,
               coalesce(o.n, 0) AS opens, coalesce(a.n, 0) AS applied, coalesce(c.n, 0) AS clicked_out
        FROM sh
        LEFT JOIN (SELECT "shareId", count(*) AS n FROM oe GROUP BY 1) o ON o."shareId" = sh.id
        LEFT JOIN (SELECT "shareId", count(DISTINCT app_id) AS n FROM ap GROUP BY 1) a
          ON a."shareId" = sh.id
        LEFT JOIN (SELECT "shareId", count(DISTINCT click_who) AS n FROM co GROUP BY 1) c
          ON c."shareId" = sh.id
      )
      SELECT channel, surface, role, origin,
             GROUPING(channel) AS g_channel, GROUPING(surface) AS g_surface,
             GROUPING(role) AS g_role, GROUPING(origin) AS g_origin,
             count(*) AS shares, coalesce(sum(opens), 0) AS opens,
             count(*) FILTER (WHERE opens > 0) AS opened_shares,
             coalesce(sum(applied), 0) AS applied, coalesce(sum(clicked_out), 0) AS clicked_out
      FROM per
      GROUP BY GROUPING SETS ((channel), (surface), (role), (origin))`,
  ]);

  const t: Record<string, unknown> = totalsRows[0] ?? {};
  const shares = num(t.shares);
  const openedShares = num(t.opened_shares);

  const days = new Map<string, { shares: number; opens: number }>();
  for (const r of sharesByDay) days.set(r.day, { shares: num(r.n), opens: 0 });
  for (const r of opensByDay) {
    const d = days.get(r.day) ?? { shares: 0, opens: 0 };
    d.opens = num(r.n);
    days.set(r.day, d);
  }

  const rowOf = (key: string, r: Record<string, unknown>): ShareBreakdownRow => ({
    key,
    shares: num(r.shares),
    opens: num(r.opens),
    openedShares: num(r.opened_shares),
    applied: num(r.applied),
    clickedOut: num(r.clicked_out),
  });
  const set = (column: 'channel' | 'surface' | 'role' | 'origin') =>
    breakdown
      // GROUPING() is 0 for the column the row is grouped by
      .filter((r) => num(r[`g_${column}`]) === 0)
      .map((r) => rowOf(String(r[column] ?? 'OTHER'), r))
      .sort((a, b) => b.shares - a.shares || b.opens - a.opens);

  return {
    from: scope.from.toISOString(),
    to: scope.to.toISOString(),
    shares,
    sharers: num(t.sharers),
    cancelled: num(cancelledRows[0]?.n),
    opens: num(t.opens),
    people: num(t.people),
    openedShares,
    openRate: share(openedShares, shares),
    signedUp: num(t.signed_up),
    signedIn: num(t.signed_in),
    applied: num(t.applied),
    clickedOut: num(t.clicked_out),
    saved: num(t.saved),
    appliedElsewhere: num(t.applied_elsewhere),
    reshares: num(t.reshares),
    byDay: [...days.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, v]) => ({ day, ...v })),
    byChannel: set('channel'),
    bySurface: set('surface'),
    byRole: set('role'),
    byOrigin: set('origin'),
  };
}

// ═══════════════════════════════════════════════════════════════════════
// The most shared jobs and the people who share most
// ═══════════════════════════════════════════════════════════════════════

export interface TopSharedJob {
  jobId: string;
  title: string;
  company: string | null;
  origin: string;
  status: string;
  slug: string | null;
  shares: number;
  opens: number;
  people: number;
  applied: number;
  clickedOut: number;
  saved: number;
}

export interface TopSharer {
  userId: string;
  name: string;
  email: string;
  role: string;
  shares: number;
  opens: number;
  people: number;
  applied: number;
  clickedOut: number;
}

export interface JobSharesLists {
  jobs: TopSharedJob[];
  sharers: TopSharer[];
}

export async function jobSharesLists(scope: JobSharesScope): Promise<JobSharesLists> {
  const ctes = followUps(scope);
  // Each total grouped once and joined (a subquery per job or person would
  // rescan the follow-ups for every one of them)
  const [jobRows, sharerRows] = await Promise.all([
    prisma.$queryRaw<Array<Record<string, unknown>>>`
      WITH ${ctes}, ${OPENS},
      g AS (SELECT "jobId" AS id, count(*) AS shares FROM sh GROUP BY 1),
      o AS (
        SELECT sh."jobId" AS id, count(*) AS opens, count(DISTINCT oe.who) AS people
        FROM oe JOIN sh ON sh.id = oe."shareId" GROUP BY 1
      ),
      a AS (SELECT sh."jobId" AS id, count(DISTINCT app_id) AS n FROM ap JOIN sh ON sh.id = ap."shareId" GROUP BY 1),
      c AS (SELECT sh."jobId" AS id, count(DISTINCT click_who) AS n FROM co JOIN sh ON sh.id = co."shareId" GROUP BY 1),
      v AS (SELECT sh."jobId" AS id, count(DISTINCT save_id) AS n FROM sv JOIN sh ON sh.id = sv."shareId" GROUP BY 1)
      SELECT g.id, g.shares, coalesce(o.opens, 0) AS opens, coalesce(o.people, 0) AS people,
             coalesce(a.n, 0) AS applied, coalesce(c.n, 0) AS clicked_out, coalesce(v.n, 0) AS saved
      FROM g
      LEFT JOIN o ON o.id = g.id
      LEFT JOIN a ON a.id = g.id
      LEFT JOIN c ON c.id = g.id
      LEFT JOIN v ON v.id = g.id
      ORDER BY g.shares DESC, coalesce(o.opens, 0) DESC, g.id
      LIMIT ${scope.limit}`,
    prisma.$queryRaw<Array<Record<string, unknown>>>`
      WITH ${ctes}, ${OPENS},
      g AS (
        SELECT "sharerId" AS id, count(*) AS shares FROM sh WHERE "sharerId" IS NOT NULL GROUP BY 1
      ),
      o AS (
        SELECT sh."sharerId" AS id, count(*) AS opens, count(DISTINCT oe.who) AS people
        FROM oe JOIN sh ON sh.id = oe."shareId" WHERE sh."sharerId" IS NOT NULL GROUP BY 1
      ),
      a AS (
        SELECT sh."sharerId" AS id, count(DISTINCT app_id) AS n
        FROM ap JOIN sh ON sh.id = ap."shareId" WHERE sh."sharerId" IS NOT NULL GROUP BY 1
      ),
      c AS (
        SELECT sh."sharerId" AS id, count(DISTINCT click_who) AS n
        FROM co JOIN sh ON sh.id = co."shareId" WHERE sh."sharerId" IS NOT NULL GROUP BY 1
      )
      SELECT g.id, g.shares, coalesce(o.opens, 0) AS opens, coalesce(o.people, 0) AS people,
             coalesce(a.n, 0) AS applied, coalesce(c.n, 0) AS clicked_out
      FROM g
      LEFT JOIN o ON o.id = g.id
      LEFT JOIN a ON a.id = g.id
      LEFT JOIN c ON c.id = g.id
      ORDER BY g.shares DESC, coalesce(o.opens, 0) DESC, g.id
      LIMIT ${scope.limit}`,
  ]);

  const jobIds = jobRows.map((r) => String(r.id));
  const userIds = sharerRows.map((r) => String(r.id));
  const [jobs, users] = await Promise.all([
    jobIds.length
      ? prisma.jobPost.findMany({
          where: { id: { in: jobIds } },
          select: {
            id: true,
            title: true,
            slug: true,
            status: true,
            origin: true,
            isConfidential: true,
            company: { select: { companyName: true } },
          },
        })
      : Promise.resolve([]),
    userIds.length
      ? prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, firstName: true, lastName: true, email: true, role: true },
        })
      : Promise.resolve([]),
  ]);
  const jobById = new Map(jobs.map((j) => [j.id, j]));
  const userById = new Map(users.map((u) => [u.id, u]));

  return {
    jobs: jobRows.flatMap((r) => {
      const job = jobById.get(String(r.id));
      if (!job) return [];
      return [
        {
          jobId: job.id,
          title: job.title,
          company: job.company?.companyName ?? null,
          origin: job.origin,
          status: job.status,
          slug: job.slug ?? null,
          shares: num(r.shares),
          opens: num(r.opens),
          people: num(r.people),
          applied: num(r.applied),
          clickedOut: num(r.clicked_out),
          saved: num(r.saved),
        },
      ];
    }),
    sharers: sharerRows.flatMap((r) => {
      const user = userById.get(String(r.id));
      if (!user) return [];
      return [
        {
          userId: user.id,
          name: nameOf(user),
          email: user.email,
          role: user.role,
          shares: num(r.shares),
          opens: num(r.opens),
          people: num(r.people),
          applied: num(r.applied),
          clickedOut: num(r.clicked_out),
        },
      ];
    }),
  };
}

function nameOf(u: { firstName: string | null; lastName: string | null; email: string }): string {
  return [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.email;
}

// ═══════════════════════════════════════════════════════════════════════
// Every shared link, a page at a time
// ═══════════════════════════════════════════════════════════════════════

export interface JobShareRow {
  id: string;
  code: string;
  createdAt: string;
  channel: string;
  surface: string;
  status: string;
  sharer: { id: string; name: string; email: string; role: string } | null;
  /** A guest's anonymous id, shortened (tells guests apart) */
  guestTag: string | null;
  job: {
    id: string;
    title: string;
    company: string | null;
    origin: string;
    status: string;
    slug: string | null;
  };
  opens: number;
  people: number;
  firstOpenedAt: string | null;
  lastOpenedAt: string | null;
  signedUp: number;
  signedIn: number;
  applied: number;
  clickedOut: number;
  saved: number;
  reshares: number;
  /** Made by someone who arrived through another shared link */
  fromShare: boolean;
}

export interface JobShareList {
  items: JobShareRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const SHARE_SORTS: Record<
  string,
  (o: Prisma.SortOrder) => Prisma.JobShareOrderByWithRelationInput
> = {
  createdAt: (o) => ({ createdAt: o }),
  opens: (o) => ({ openCount: o }),
  lastOpenedAt: (o) => ({ lastOpenedAt: { sort: o, nulls: 'last' } }),
  channel: (o) => ({ channel: o }),
  surface: (o) => ({ surface: o }),
};

export async function listJobShares(
  q: Partial<JobShareListQuery>,
  sort: { sortBy: string; sortOrder: 'asc' | 'desc' } | undefined
): Promise<JobShareList> {
  const scope = jobSharesScopeOf(q);
  const page = q.page ?? 1;
  const pageSize = q.pageSize ?? 25;
  const and: Prisma.JobShareWhereInput[] = [
    { createdAt: { gte: scope.from, lte: scope.to } },
    { status: q.status ?? 'SHARED' },
  ];
  if (scope.channel) and.push({ channel: scope.channel });
  if (scope.surface) and.push({ surface: scope.surface });
  if (scope.role === 'GUEST') and.push({ sharerId: null });
  else if (scope.role) and.push({ sharerRole: scope.role });
  if (scope.origin) and.push({ job: { origin: scope.origin } });
  if (scope.jobId) and.push({ jobId: scope.jobId });
  if (scope.sharerId) and.push({ sharerId: scope.sharerId });
  if (q.q) {
    const text = q.q;
    and.push({
      OR: [
        ...(/^[A-Za-z0-9]{10}$/.test(text) ? [{ code: text }] : []),
        { job: { title: { contains: text, mode: 'insensitive' } } },
        { sharer: { email: { contains: text, mode: 'insensitive' } } },
      ],
    });
  }
  const where: Prisma.JobShareWhereInput = { AND: and };
  // A column the list doesn't sort by leaves the newest first; ties fall to the id
  const orderBy: Prisma.JobShareOrderByWithRelationInput[] =
    sort && Object.prototype.hasOwnProperty.call(SHARE_SORTS, sort.sortBy)
      ? [SHARE_SORTS[sort.sortBy](sort.sortOrder), { id: sort.sortOrder }]
      : [{ createdAt: 'desc' }, { id: 'desc' }];

  const [rows, total] = await prisma.$transaction([
    prisma.jobShare.findMany({
      where,
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        code: true,
        createdAt: true,
        channel: true,
        surface: true,
        status: true,
        openCount: true,
        firstOpenedAt: true,
        lastOpenedAt: true,
        parentId: true,
        sharerAnonId: true,
        sharer: { select: { id: true, firstName: true, lastName: true, email: true, role: true } },
        job: {
          select: {
            id: true,
            title: true,
            slug: true,
            status: true,
            origin: true,
            company: { select: { companyName: true } },
          },
        },
        _count: { select: { children: { where: { status: 'SHARED' } } } },
      },
    }),
    prisma.jobShare.count({ where }),
  ]);

  const stats = await perShareStats(rows.map((r) => r.id));
  return {
    items: rows.map((r) => {
      const s = stats.get(r.id);
      return {
        id: r.id,
        code: r.code,
        createdAt: r.createdAt.toISOString(),
        channel: r.channel,
        surface: r.surface,
        status: r.status,
        sharer: r.sharer
          ? { id: r.sharer.id, name: nameOf(r.sharer), email: r.sharer.email, role: r.sharer.role }
          : null,
        guestTag: r.sharer ? null : r.sharerAnonId ? r.sharerAnonId.slice(0, 6) : null,
        job: {
          id: r.job.id,
          title: r.job.title,
          company: r.job.company?.companyName ?? null,
          origin: r.job.origin,
          status: r.job.status,
          slug: r.job.slug ?? null,
        },
        opens: r.openCount,
        people: s?.people ?? 0,
        firstOpenedAt: isoOf(r.firstOpenedAt),
        lastOpenedAt: isoOf(r.lastOpenedAt),
        signedUp: s?.signedUp ?? 0,
        signedIn: s?.signedIn ?? 0,
        applied: s?.applied ?? 0,
        clickedOut: s?.clickedOut ?? 0,
        saved: s?.saved ?? 0,
        reshares: r._count.children,
        fromShare: Boolean(r.parentId),
      };
    }),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

interface PerShare {
  people: number;
  signedUp: number;
  signedIn: number;
  applied: number;
  clickedOut: number;
  saved: number;
}

/** People, sign-ins and what followed, for the shares on a page. */
async function perShareStats(ids: string[]): Promise<Map<string, PerShare>> {
  const out = new Map<string, PerShare>();
  if (ids.length === 0) return out;
  const idList = Prisma.join(ids);
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH op AS (
      SELECT e."shareId", s."jobId", e."userId", e."anonId", min(e."createdAt") AS at
      FROM "JobShareEvent" e JOIN "JobShare" s ON s.id = e."shareId"
      WHERE e."shareId" IN (${idList}) AND e.kind = 'OPEN' AND NOT e.self
        AND (e."userId" IS NOT NULL OR e."anonId" IS NOT NULL)
      GROUP BY e."shareId", s."jobId", e."userId", e."anonId"
    )
    SELECT x.id,
      (SELECT count(DISTINCT coalesce(e."userId", e."anonId", e."visitorToken", e.id))
        FROM "JobShareEvent" e WHERE e."shareId" = x.id AND e.kind = 'OPEN' AND NOT e.self) AS people,
      (SELECT count(*) FROM "JobShareEvent" e WHERE e."shareId" = x.id AND e.kind = 'SIGNED_UP') AS signed_up,
      (SELECT count(*) FROM "JobShareEvent" e WHERE e."shareId" = x.id AND e.kind = 'SIGNED_IN') AS signed_in,
      (SELECT count(DISTINCT a.id) FROM op
        JOIN "CandidateProfile" cp ON cp."userId" = op."userId"
        JOIN "JobApplication" a ON a."candidateId" = cp.id AND a."jobId" = op."jobId"
         AND a."appliedAt" >= op.at AND a."appliedAt" < op.at + ${FOLLOW_UP}
        WHERE op."shareId" = x.id) AS applied,
      (SELECT count(DISTINCT coalesce(c."userId", c."anonId")) FROM op
        JOIN "JobOutboundClick" c ON c."jobPostId" = op."jobId" AND c.outcome = 'REDIRECTED'
         AND c."createdAt" >= op.at AND c."createdAt" < op.at + ${FOLLOW_UP}
         AND (c."userId" = op."userId" OR (c."userId" IS NULL AND c."anonId" = op."anonId"))
        WHERE op."shareId" = x.id) AS clicked_out,
      (SELECT count(DISTINCT v.id) FROM op
        JOIN "SavedJob" v ON v."userId" = op."userId" AND v."jobId" = op."jobId"
         AND v."createdAt" >= op.at AND v."createdAt" < op.at + ${FOLLOW_UP}
        WHERE op."shareId" = x.id) AS saved
    FROM (SELECT unnest(ARRAY[${idList}]::text[]) AS id) x`;
  for (const r of rows) {
    out.set(String(r.id), {
      people: num(r.people),
      signedUp: num(r.signed_up),
      signedIn: num(r.signed_in),
      applied: num(r.applied),
      clickedOut: num(r.clicked_out),
      saved: num(r.saved),
    });
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════════════
// One shared link from start to finish
// ═══════════════════════════════════════════════════════════════════════

export interface ShareOpener {
  key: string;
  /** Their account; null for a guest, or someone who declined analytics */
  user: { id: string; name: string; email: string; role: string } | null;
  /** How we know them: ACCOUNT, GUEST (anonymous id or browser token) or UNKNOWN */
  kind: 'ACCOUNT' | 'GUEST' | 'UNKNOWN';
  guestTag: string | null;
  opens: number;
  firstOpenedAt: string;
  lastOpenedAt: string;
  devices: string[];
  referrers: string[];
  signedUp: boolean;
  signedIn: boolean;
  saved: string | null;
  applied: { at: string; status: string } | null;
  clickedOut: string | null;
  otherApplications: Array<{ jobId: string; title: string; at: string }>;
}

export interface ShareTimelineEntry {
  at: string;
  kind:
    | 'SHARED'
    | 'OPENED'
    | 'OPENED_BY_SHARER'
    | 'SIGNED_UP'
    | 'SIGNED_IN'
    | 'SAVED'
    | 'APPLIED'
    | 'CLICKED_OUT'
    | 'APPLIED_ELSEWHERE'
    | 'RESHARED';
  who: string;
  detail: string | null;
  /** Another share (a re-share) or job the entry is about */
  shareId?: string;
  jobId?: string;
}

export interface JobShareDetail {
  id: string;
  code: string;
  createdAt: string;
  channel: string;
  surface: string;
  status: string;
  sharer: { id: string; name: string; email: string; role: string } | null;
  guestTag: string | null;
  job: {
    id: string;
    title: string;
    slug: string | null;
    status: string;
    origin: string;
    location: string | null;
    company: { id: string; name: string; slug: string | null } | null;
  };
  parent: {
    id: string;
    code: string;
    channel: string;
    createdAt: string;
    sharer: string;
  } | null;
  reshares: Array<{
    id: string;
    code: string;
    channel: string;
    createdAt: string;
    sharer: string;
    opens: number;
  }>;
  totals: {
    opens: number;
    selfOpens: number;
    people: number;
    signedUp: number;
    signedIn: number;
    saved: number;
    applied: number;
    clickedOut: number;
    appliedElsewhere: number;
    reshares: number;
  };
  people: ShareOpener[];
  timeline: ShareTimelineEntry[];
}

const USER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  role: true,
} as const;

export async function jobShareDetail(id: string): Promise<JobShareDetail> {
  const s = await prisma.jobShare.findUnique({
    where: { id },
    include: {
      job: {
        select: {
          id: true,
          title: true,
          slug: true,
          status: true,
          origin: true,
          location: true,
          company: { select: { id: true, companyName: true, slug: true } },
        },
      },
      sharer: { select: USER_SELECT },
      parent: {
        select: {
          id: true,
          code: true,
          channel: true,
          createdAt: true,
          sharerAnonId: true,
          sharer: { select: USER_SELECT },
        },
      },
      children: {
        where: { status: 'SHARED' },
        orderBy: { createdAt: 'asc' },
        take: 200,
        select: {
          id: true,
          code: true,
          channel: true,
          createdAt: true,
          openCount: true,
          sharerAnonId: true,
          sharer: { select: USER_SELECT },
        },
      },
      events: {
        orderBy: { createdAt: 'asc' },
        take: 2000,
        select: {
          id: true,
          kind: true,
          userId: true,
          anonId: true,
          visitorToken: true,
          self: true,
          device: true,
          referrerHost: true,
          createdAt: true,
          user: { select: USER_SELECT },
        },
      },
    },
  });
  if (!s) throw new AppError('Shared link not found', 404);

  const guestLabel = (anonId: string | null) => (anonId ? `Guest ${anonId.slice(0, 6)}` : 'Guest');
  const sharerLabel = (u: typeof s.sharer, anonId: string | null) =>
    u ? nameOf(u) : guestLabel(anonId);

  // Each person who opened it (not the sharer), and how we know them
  const people = new Map<string, ShareOpener & { userId: string | null; anonId: string | null }>();
  let selfOpens = 0;
  for (const e of s.events) {
    if (e.kind !== 'OPEN') continue;
    if (e.self) {
      selfOpens += 1;
      continue;
    }
    const key = e.userId ?? e.anonId ?? e.visitorToken ?? e.id;
    const at = e.createdAt.toISOString();
    const p = people.get(key);
    if (p) {
      p.opens += 1;
      p.lastOpenedAt = at;
      if (e.device && !p.devices.includes(e.device)) p.devices.push(e.device);
      if (e.referrerHost && !p.referrers.includes(e.referrerHost)) p.referrers.push(e.referrerHost);
      if (!p.anonId && e.anonId) p.anonId = e.anonId;
      continue;
    }
    people.set(key, {
      key,
      userId: e.userId,
      anonId: e.anonId,
      user: e.user
        ? { id: e.user.id, name: nameOf(e.user), email: e.user.email, role: e.user.role }
        : null,
      kind: e.userId ? 'ACCOUNT' : e.anonId || e.visitorToken ? 'GUEST' : 'UNKNOWN',
      guestTag: e.userId ? null : e.anonId ? e.anonId.slice(0, 6) : null,
      opens: 1,
      firstOpenedAt: at,
      lastOpenedAt: at,
      devices: e.device ? [e.device] : [],
      referrers: e.referrerHost ? [e.referrerHost] : [],
      signedUp: false,
      signedIn: false,
      saved: null,
      applied: null,
      clickedOut: null,
      otherApplications: [],
    });
  }
  for (const e of s.events) {
    if ((e.kind !== 'SIGNED_UP' && e.kind !== 'SIGNED_IN') || !e.userId) continue;
    const p = people.get(e.userId);
    if (!p) continue;
    if (e.kind === 'SIGNED_UP') p.signedUp = true;
    else p.signedIn = true;
  }

  // What they did next, from the records (within 30 days of their first open)
  const openers = [...people.values()];
  const userIds = [...new Set(openers.map((p) => p.userId).filter((v): v is string => !!v))];
  const anonIds = [...new Set(openers.map((p) => p.anonId).filter((v): v is string => !!v))];
  const firstOpen = Math.min(...openers.map((p) => Date.parse(p.firstOpenedAt)), Date.now());
  const until = new Date(Date.now() + DAY_MS);
  const [applications, saves, clicks, elsewhere] = await Promise.all([
    userIds.length
      ? prisma.jobApplication.findMany({
          where: {
            jobId: s.jobId,
            candidate: { userId: { in: userIds } },
            appliedAt: { gte: new Date(firstOpen), lt: until },
          },
          select: { appliedAt: true, status: true, candidate: { select: { userId: true } } },
        })
      : Promise.resolve([]),
    userIds.length
      ? prisma.savedJob.findMany({
          where: {
            jobId: s.jobId,
            userId: { in: userIds },
            createdAt: { gte: new Date(firstOpen) },
          },
          select: { userId: true, createdAt: true },
        })
      : Promise.resolve([]),
    userIds.length || anonIds.length
      ? prisma.jobOutboundClick.findMany({
          where: {
            jobPostId: s.jobId,
            outcome: 'REDIRECTED',
            createdAt: { gte: new Date(firstOpen) },
            OR: [
              ...(userIds.length ? [{ userId: { in: userIds } }] : []),
              ...(anonIds.length ? [{ userId: null, anonId: { in: anonIds } }] : []),
            ],
          },
          orderBy: { createdAt: 'asc' },
          select: { userId: true, anonId: true, createdAt: true },
        })
      : Promise.resolve([]),
    userIds.length
      ? prisma.jobApplication.findMany({
          where: {
            jobId: { not: s.jobId },
            candidate: { userId: { in: userIds } },
            appliedAt: { gte: new Date(firstOpen), lt: until },
          },
          orderBy: { appliedAt: 'asc' },
          take: 200,
          select: {
            appliedAt: true,
            jobId: true,
            job: { select: { title: true } },
            candidate: { select: { userId: true } },
          },
        })
      : Promise.resolve([]),
  ]);

  const within = (at: Date, from: string, days: number) => {
    const start = Date.parse(from);
    return at.getTime() >= start && at.getTime() < start + days * DAY_MS;
  };
  for (const p of openers) {
    if (p.userId) {
      const app = applications.find(
        (a) =>
          a.candidate.userId === p.userId &&
          within(a.appliedAt, p.firstOpenedAt, SHARE_FOLLOW_UP_DAYS)
      );
      if (app) p.applied = { at: app.appliedAt.toISOString(), status: app.status };
      const saved = saves.find(
        (v) => v.userId === p.userId && within(v.createdAt, p.firstOpenedAt, SHARE_FOLLOW_UP_DAYS)
      );
      if (saved) p.saved = saved.createdAt.toISOString();
      p.otherApplications = elsewhere
        .filter(
          (a) =>
            a.candidate.userId === p.userId &&
            within(a.appliedAt, p.firstOpenedAt, OTHER_APPLY_DAYS)
        )
        .map((a) => ({ jobId: a.jobId, title: a.job.title, at: a.appliedAt.toISOString() }));
    }
    const click = clicks.find(
      (c) =>
        ((p.userId && c.userId === p.userId) || (!c.userId && p.anonId && c.anonId === p.anonId)) &&
        within(c.createdAt, p.firstOpenedAt, SHARE_FOLLOW_UP_DAYS)
    );
    if (click) p.clickedOut = click.createdAt.toISOString();
  }

  // The story in order
  const labelOf = (p: ShareOpener) =>
    p.user ? p.user.name : p.kind === 'GUEST' ? guestLabel(p.guestTag) : 'Someone (not tracked)';
  const timeline: ShareTimelineEntry[] = [
    {
      at: s.createdAt.toISOString(),
      kind: 'SHARED',
      who: sharerLabel(s.sharer, s.sharerAnonId),
      detail: `${s.channel} from ${s.surface}`,
    },
  ];
  for (const e of s.events) {
    const at = e.createdAt.toISOString();
    if (e.kind === 'OPEN') {
      if (e.self) {
        timeline.push({
          at,
          kind: 'OPENED_BY_SHARER',
          who: sharerLabel(s.sharer, s.sharerAnonId),
          detail: null,
        });
        continue;
      }
      const p = people.get(e.userId ?? e.anonId ?? e.visitorToken ?? e.id);
      timeline.push({
        at,
        kind: 'OPENED',
        who: p ? labelOf(p) : 'Someone',
        detail:
          [e.device, e.referrerHost ? `from ${e.referrerHost}` : null]
            .filter(Boolean)
            .join(' · ') || null,
      });
    } else if (e.userId) {
      const p = people.get(e.userId);
      timeline.push({
        at,
        kind: e.kind,
        who: p ? labelOf(p) : e.user ? nameOf(e.user) : 'Someone',
        detail: null,
      });
    }
  }
  for (const p of openers) {
    const who = labelOf(p);
    if (p.saved) timeline.push({ at: p.saved, kind: 'SAVED', who, detail: null });
    if (p.applied) {
      timeline.push({ at: p.applied.at, kind: 'APPLIED', who, detail: p.applied.status });
    }
    if (p.clickedOut) {
      timeline.push({
        at: p.clickedOut,
        kind: 'CLICKED_OUT',
        who,
        detail: "Went to the employer's site to apply",
      });
    }
    for (const a of p.otherApplications) {
      timeline.push({ at: a.at, kind: 'APPLIED_ELSEWHERE', who, detail: a.title, jobId: a.jobId });
    }
  }
  for (const c of s.children) {
    timeline.push({
      at: c.createdAt.toISOString(),
      kind: 'RESHARED',
      who: sharerLabel(c.sharer, c.sharerAnonId),
      detail: `${c.channel} · ${c.openCount} open${c.openCount === 1 ? '' : 's'}`,
      shareId: c.id,
    });
  }
  timeline.sort((a, b) => a.at.localeCompare(b.at));

  const cleanPeople: ShareOpener[] = openers
    .map(({ userId: _u, anonId: _a, ...rest }) => rest)
    .sort((a, b) => a.firstOpenedAt.localeCompare(b.firstOpenedAt));

  return {
    id: s.id,
    code: s.code,
    createdAt: s.createdAt.toISOString(),
    channel: s.channel,
    surface: s.surface,
    status: s.status,
    sharer: s.sharer
      ? { id: s.sharer.id, name: nameOf(s.sharer), email: s.sharer.email, role: s.sharer.role }
      : null,
    guestTag: s.sharer ? null : s.sharerAnonId ? s.sharerAnonId.slice(0, 6) : null,
    job: {
      id: s.job.id,
      title: s.job.title,
      slug: s.job.slug ?? null,
      status: s.job.status,
      origin: s.job.origin,
      location: s.job.location ?? null,
      company: s.job.company
        ? {
            id: s.job.company.id,
            name: s.job.company.companyName,
            slug: s.job.company.slug ?? null,
          }
        : null,
    },
    parent: s.parent
      ? {
          id: s.parent.id,
          code: s.parent.code,
          channel: s.parent.channel,
          createdAt: s.parent.createdAt.toISOString(),
          sharer: sharerLabel(s.parent.sharer, s.parent.sharerAnonId),
        }
      : null,
    reshares: s.children.map((c) => ({
      id: c.id,
      code: c.code,
      channel: c.channel,
      createdAt: c.createdAt.toISOString(),
      sharer: sharerLabel(c.sharer, c.sharerAnonId),
      opens: c.openCount,
    })),
    totals: {
      opens: s.openCount,
      selfOpens,
      people: openers.length,
      signedUp: openers.filter((p) => p.signedUp).length,
      signedIn: openers.filter((p) => p.signedIn).length,
      saved: openers.filter((p) => p.saved).length,
      applied: openers.filter((p) => p.applied).length,
      clickedOut: openers.filter((p) => p.clickedOut).length,
      appliedElsewhere: openers.reduce((n, p) => n + p.otherApplications.length, 0),
      reshares: s.children.length,
    },
    people: cleanPeople,
    timeline,
  };
}

// ═══════════════════════════════════════════════════════════════════════
// One job's shares (the super admin's job page)
// ═══════════════════════════════════════════════════════════════════════

export interface JobShareSummaryForJob extends Omit<
  JobSharesSummary,
  'byDay' | 'bySurface' | 'byRole' | 'byOrigin'
> {
  recent: JobShareRow[];
}

export async function jobShareSummaryForJob(jobId: string): Promise<JobShareSummaryForJob> {
  const exists = await prisma.jobPost.findUnique({ where: { id: jobId }, select: { id: true } });
  if (!exists) throw new AppError('Job not found', 404);
  const scope = jobSharesScopeOf({ jobId, from: new Date(0).toISOString() });
  const [summary, recent] = await Promise.all([
    jobSharesSummary(scope),
    listJobShares({ jobId, from: new Date(0).toISOString(), pageSize: 5 }, undefined),
  ]);
  const { byDay: _d, bySurface: _s, byRole: _r, byOrigin: _o, ...rest } = summary;
  return { ...rest, recent: recent.items };
}
