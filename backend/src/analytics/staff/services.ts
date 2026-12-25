/** Staff analytics, Hiring services: Assisted Hiring, recruitment agencies, company teams and connected systems. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { followUpFunnel } from '../../services/super-admin-vendor-activity.service';
import { lineOf, many, percentOf, plain, tileOf, type Block } from '../blocks';
import { inEither, measure, within } from '../measure';
import type { Period } from '../period';
import type { Part } from '../run';
import { KEEP, type StaffContext } from './context';

async function assisted(_c: StaffContext, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const profiles = Prisma.sql`"AssistedHiringMatchedProfile" m`;
  const [s, [now], stages] = await Promise.all([
    measure(
      ['asked', 'delivered', 'liked', 'hired', 'done'] as const,
      Prisma.sql`
        SELECT 'asked'::text AS "kind", q."createdAt" AS "at", 1 AS "n" FROM "AssistedHiringRequest" q WHERE ${during(Prisma.sql`q."createdAt"`)}
        UNION ALL
        SELECT 'delivered', m."deliveredAt", 1 FROM ${profiles} WHERE ${during(Prisma.sql`m."deliveredAt"`)}
        UNION ALL
        SELECT 'liked', m."employerStatusAt", 1 FROM ${profiles}
        WHERE m."employerStatus"::text IN ('INTERESTED', 'HIRED') AND ${during(Prisma.sql`m."employerStatusAt"`)}
        UNION ALL
        SELECT 'hired', m."employerStatusAt", 1 FROM ${profiles}
        WHERE m."employerStatus"::text = 'HIRED' AND ${during(Prisma.sql`m."employerStatusAt"`)}
        UNION ALL
        SELECT 'done', q."completedAt", 1 FROM "AssistedHiringRequest" q WHERE ${during(Prisma.sql`q."completedAt"`)}`,
      p
    ),
    prisma.$queryRaw<Array<{ days: number | null; rating: number | null; ratings: number }>>`
      SELECT ((PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM q."deliveredAt" - q."createdAt"))
                FILTER (WHERE ${within(Prisma.sql`q."deliveredAt"`, p)})) / 86400)::float8 AS "days",
             AVG(q."employerRating")::float8 AS "rating", COUNT(q."employerRating")::int AS "ratings"
      FROM "AssistedHiringRequest" q`,
    prisma.$queryRaw<Array<{ status: string; n: number }>>`
      SELECT q."status"::text AS "status", COUNT(*)::int AS "n" FROM "AssistedHiringRequest" q GROUP BY 1 ORDER BY 2 DESC`,
  ]);
  return [
    {
      kind: 'tiles',
      key: 'assisted',
      title: 'Assisted Hiring',
      wide: true,
      link: { label: 'Requests', href: '/super-admin/assisted-hiring' },
      tiles: [
        tileOf('asked', 'Requests', s.asked),
        {
          key: 'waiting',
          label: 'Waiting for us now',
          value: stages.find((r) => r.status === 'PENDING')?.n ?? 0,
        },
        tileOf('delivered', 'Candidates delivered', s.delivered),
        tileOf('liked', 'The employer was interested', s.liked, {
          note: s.delivered.now
            ? `${Math.round(percentOf(s.liked.now, s.delivered.now) ?? 0)}% of those delivered`
            : undefined,
        }),
        tileOf('hired', 'Hired', s.hired),
        tileOf('done', 'Requests completed', s.done),
        {
          key: 'days',
          label: 'Typical time to the first candidates',
          value: now.days,
          unit: 'days',
          note: now.days === null ? 'None delivered in this period' : undefined,
        },
        {
          key: 'rating',
          label: 'Rated by employers',
          value: now.rating,
          unit: 'rating',
          note: now.ratings ? `${now.ratings} so far` : 'Nobody has rated us yet',
        },
      ],
    },
    {
      kind: 'split',
      key: 'assistedNow',
      title: 'Every Assisted Hiring request by stage',
      valueName: 'Requests',
      parts: stages.map((r) => ({ key: r.status, label: plain(r.status), value: r.n })),
      empty: { text: 'No request yet.' },
    },
  ];
}

async function agencies(_c: StaffContext, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const [s, [now], top, followUps, sources] = await Promise.all([
    measure(
      ['joined', 'sent', 'answered', 'hired', 'connects', 'reviews'] as const,
      Prisma.sql`
        SELECT 'joined'::text AS "kind", v."createdAt" AS "at", 1 AS "n" FROM "VendorProfile" v WHERE ${during(Prisma.sql`v."createdAt"`)}
        UNION ALL SELECT 'sent', l."createdAt", 1 FROM "VendorLead" l WHERE ${during(Prisma.sql`l."createdAt"`)}
        UNION ALL SELECT 'answered', l."respondedAt", 1 FROM "VendorLead" l WHERE ${during(Prisma.sql`l."respondedAt"`)}
        UNION ALL SELECT 'hired', l."hireOutcomeAt", 1 FROM "VendorLead" l
          WHERE l."hireOutcome" = 'HIRED' AND l."hireVoidedAt" IS NULL AND ${during(Prisma.sql`l."hireOutcomeAt"`)}
        UNION ALL SELECT 'connects', k."createdAt", 1 FROM "VendorEmployerConnect" k WHERE ${during(Prisma.sql`k."createdAt"`)}
        UNION ALL SELECT 'reviews', r."createdAt", 1 FROM "VendorReview" r WHERE ${during(Prisma.sql`r."createdAt"`)}`,
      p
    ),
    prisma.$queryRaw<
      Array<{
        all: number;
        verified: number;
        hidden: number;
        listed: number;
        subscribed: number;
        rating: number | null;
        hours: number | null;
      }>
    >`
      SELECT COUNT(*)::int AS "all", (COUNT(*) FILTER (WHERE v."isVerified"))::int AS "verified",
             (COUNT(*) FILTER (WHERE v."hiddenByAdminAt" IS NOT NULL))::int AS "hidden",
             -- As the directory has it (vendor.service LISTED): switched on, not hidden, the company verified
             (COUNT(*) FILTER (WHERE v."isPublic" AND v."hiddenByAdminAt" IS NULL AND EXISTS (
               SELECT 1 FROM "CompanyProfile" k WHERE k."userId" = v."userId" AND k."isVerified")))::int AS "listed",
             (SELECT COUNT(DISTINCT e."userId")::int FROM "Entitlement" e JOIN "PlanFeature" f ON f."planId" = e."planId"
              WHERE e."status" = 'ACTIVE' AND e."validUntil" > ${p.now}
                AND f."key" = 'feature.vendor_listing' AND f."included") AS "subscribed",
             (SELECT AVG(r."rating")::float8 FROM "VendorReview" r) AS "rating",
             (SELECT (PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM l."respondedAt" - l."createdAt")) / 3600)::float8
              FROM "VendorLead" l WHERE ${within(Prisma.sql`l."respondedAt"`, p)}) AS "hours"
      FROM "VendorProfile" v`,
    prisma.$queryRaw<
      Array<{ id: string; name: string; leads: number; answered: number; hired: number }>
    >`
      SELECT v."id", v."businessName" AS "name", COUNT(l."id")::int AS "leads",
             COUNT(l."respondedAt")::int AS "answered",
             (COUNT(l."id") FILTER (WHERE l."hireOutcome" = 'HIRED' AND l."hireVoidedAt" IS NULL))::int AS "hired"
      FROM "VendorProfile" v JOIN "VendorLead" l ON l."vendorProfileId" = v."id" AND ${within(Prisma.sql`l."createdAt"`, p)}
      GROUP BY v."id" ORDER BY 3 DESC LIMIT 10`,
    followUpFunnel(),
    prisma.$queryRaw<Array<{ source: string; n: number }>>`
      SELECT k."source", COUNT(*)::int AS "n" FROM "VendorEmployerConnect" k
      WHERE ${within(Prisma.sql`k."createdAt"`, p)} GROUP BY 1`,
  ]);
  const from = (source: string) => sources.find((r) => r.source === source)?.n ?? 0;
  const open = followUps.counts.WAITING + followUps.counts.NOT_YET;
  const answers = [
    followUps.hireRate === null
      ? null
      : `${Math.round(followUps.hireRate * 100)}% of those who answered hired`,
    open ? `${many(open, 'answer')} to come` : null,
  ].filter(Boolean);
  return [
    {
      kind: 'tiles',
      key: 'agencies',
      title: 'Recruitment agencies',
      wide: true,
      link: { label: 'Agencies', href: '/super-admin/vendors' },
      tiles: [
        tileOf('joined', 'New agencies', s.joined, {
          note: `${now.all} in all, ${now.verified} verified`,
        }),
        {
          key: 'subscribed',
          label: 'With Vendor Connect now',
          value: now.subscribed,
        },
        {
          key: 'listed',
          label: 'Listed for employers now',
          value: now.listed,
          note: now.hidden ? `${now.hidden} hidden by us` : undefined,
        },
        tileOf('sent', 'Requests from employers', s.sent, {
          href: '/super-admin/vendors/activity',
        }),
        tileOf('answered', 'Answered', s.answered),
        {
          key: 'hours',
          label: 'Typical time to an answer',
          value: now.hours,
          unit: 'hours',
          note: now.hours === null ? 'None answered in this period' : undefined,
        },
        tileOf('hired', 'Hires through an agency', s.hired, {
          note: answers.length ? answers.join(', ') : undefined,
          help: 'What employers answer when we ask them 30 days after an agency accepts.',
        }),
        tileOf('connects', 'Employers unlocked', s.connects, {
          note: s.connects.now
            ? `${from('MARKETPLACE')} from Find Employers, ${from('JOB_BOARD')} from the job board`
            : undefined,
        }),
        tileOf('reviews', 'Reviews of agencies', s.reviews, {
          note: now.rating === null ? undefined : `${now.rating.toFixed(1)} out of 5 on average`,
        }),
      ],
    },
    {
      kind: 'table',
      key: 'topAgencies',
      title: 'Agencies asked most',
      columns: [
        { key: 'name', label: 'Agency' },
        { key: 'leads', label: 'Requests', unit: 'count' },
        { key: 'answered', label: 'Answered', unit: 'percent' },
        { key: 'hired', label: 'Hires', unit: 'count' },
      ],
      rows: top.map((r) => ({
        name: r.name,
        leads: r.leads,
        answered: percentOf(r.answered, r.leads),
        hired: r.hired,
      })),
      empty: { text: 'No agency was asked in this period.' },
    },
  ];
}

async function teams(_c: StaffContext, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const [s, [now], roles, spenders] = await Promise.all([
    measure(
      ['invited', 'joined', 'asked'] as const,
      Prisma.sql`
        SELECT 'invited'::text AS "kind", m."invitedAt" AS "at", 1 AS "n" FROM "EmployerTeamMember" m WHERE ${during(Prisma.sql`m."invitedAt"`)}
        UNION ALL SELECT 'joined', m."joinedAt", 1 FROM "EmployerTeamMember" m WHERE ${during(Prisma.sql`m."joinedAt"`)}
        UNION ALL SELECT 'asked', q."createdAt", 1 FROM "CompanyJoinRequest" q WHERE ${during(Prisma.sql`q."createdAt"`)}`,
      p
    ),
    prisma.$queryRaw<Array<{ companies: number; members: number; here: number; asked: number }>>`
      SELECT COUNT(DISTINCT m."companyId")::int AS "companies", COUNT(*)::int AS "members",
             (COUNT(*) FILTER (WHERE m."lastActiveAt" >= ${p.from}))::int AS "here",
             (SELECT COUNT(*)::int FROM "EmployerTeamMember" i
              WHERE i."status" = 'PENDING' AND i."inviteExpiresAt" > ${p.now}) AS "asked"
      FROM "EmployerTeamMember" m WHERE m."status" = 'ACTIVE'`,
    prisma.$queryRaw<Array<{ role: string; n: number }>>`
      SELECT m."role"::text AS "role", COUNT(*)::int AS "n" FROM "EmployerTeamMember" m
      WHERE m."status" = 'ACTIVE' GROUP BY 1 ORDER BY 2 DESC`,
    // By whose plan it was, whoever in the company used it
    prisma.$queryRaw<
      Array<{ name: string; unlocks: number; jobs: number; results: number; people: number }>
    >`
      SELECT k."companyName" AS "name",
             COALESCE(-SUM(l."delta") FILTER (WHERE r."unit" = 'CV_UNLOCK'), 0)::int AS "unlocks",
             COALESCE(-SUM(l."delta") FILTER (WHERE r."unit" = 'JOB_POST'), 0)::int AS "jobs",
             COALESCE(-SUM(l."delta") FILTER (WHERE r."unit" = 'SEARCH_RESULT'), 0)::int AS "results",
             COUNT(DISTINCT l."userId")::int AS "people"
      FROM "ResourceLedger" l JOIN "EntitlementResource" r ON r."id" = l."entitlementResourceId"
      JOIN "Entitlement" e ON e."id" = r."entitlementId" JOIN "CompanyProfile" k ON k."userId" = e."userId"
      WHERE l."reason" = 'CONSUME' AND ${within(Prisma.sql`l."createdAt"`, p)}
      GROUP BY k."id" ORDER BY 2 DESC, 3 DESC, 4 DESC LIMIT 10`,
  ]);
  return [
    {
      kind: 'tiles',
      key: 'teams',
      title: 'Company teams',
      wide: true,
      link: { label: 'Teams', href: '/super-admin/teams' },
      tiles: [
        { key: 'companies', label: 'Companies with a team', value: now.companies },
        {
          key: 'members',
          label: 'Team members',
          value: now.members,
          note: `${now.here} here in this period`,
        },
        tileOf('invited', 'Invitations sent', s.invited, {
          note: now.asked ? `${now.asked} not answered yet` : undefined,
        }),
        tileOf('joined', 'Joined', s.joined),
        tileOf('asked', 'Asked to join', s.asked),
      ],
    },
    {
      kind: 'split',
      key: 'roles',
      title: 'Team members by role',
      valueName: 'Members',
      parts: roles.map((r) => ({ key: r.role, label: plain(r.role), value: r.n })),
      empty: { text: 'No company has a team yet.' },
    },
    {
      kind: 'table',
      key: 'spenders',
      title: 'Companies that use their plans most',
      text: 'Credits used in this period, by everyone in the company.',
      columns: [
        { key: 'name', label: 'Company' },
        { key: 'unlocks', label: 'CV unlocks', unit: 'count' },
        { key: 'jobs', label: 'Job posts', unit: 'count' },
        { key: 'results', label: 'CV search results', unit: 'count' },
        { key: 'people', label: 'People', unit: 'count' },
      ],
      rows: spenders.map((r) => ({ ...r })),
      empty: { text: 'No company used a credit in this period.' },
    },
  ];
}

async function systems(_c: StaffContext, p: Period): Promise<Block[]> {
  const [s, [now]] = await Promise.all([
    measure(
      ['delivered', 'failed'] as const,
      Prisma.sql`
        SELECT CASE WHEN d."success" THEN 'delivered' ELSE 'failed' END AS "kind", d."createdAt" AS "at", 1 AS "n"
        FROM "WebhookDelivery" d WHERE NOT d."isTest" AND (d."success" OR d."status" = 'FAILED') AND ${inEither(Prisma.sql`d."createdAt"`, p)}`,
      p
    ),
    prisma.$queryRaw<Array<{ hooks: number; failing: number; keys: number; boards: number }>>`
      SELECT (SELECT COUNT(*)::int FROM "WebhookEndpoint" w WHERE w."isActive") AS "hooks",
             (SELECT COUNT(*)::int FROM "WebhookEndpoint" w WHERE w."isActive" AND w."failingSince" IS NOT NULL) AS "failing",
             (SELECT COUNT(*)::int FROM "ApiKey" k WHERE k."revokedAt" IS NULL) AS "keys",
             (SELECT COUNT(*)::int FROM "JobSourceBoard" b WHERE b."connectedBy" IS NOT NULL) AS "boards"`,
  ]);
  return [
    {
      kind: 'tiles',
      key: 'systems',
      title: 'Employers’ own systems',
      wide: true,
      link: { label: 'Webhooks and API', href: '/super-admin/webhooks' },
      tiles: [
        {
          key: 'hooks',
          label: 'Webhooks switched on',
          value: now.hooks,
          note: now.failing ? `${now.failing} failing now` : undefined,
        },
        tileOf('delivered', 'Messages delivered', s.delivered),
        tileOf('failed', 'Messages given up on', s.failed, { good: 'down' }),
        { key: 'keys', label: 'API keys', value: now.keys },
        { key: 'boards', label: 'Job boards employers connected', value: now.boards },
      ],
    },
    {
      kind: 'trend',
      key: 'messages',
      title: 'Webhook messages over time',
      series: [
        lineOf('delivered', 'Delivered', s.delivered),
        lineOf('failed', 'Given up on', s.failed),
      ],
      empty: { text: 'No webhook message in this period.' },
    },
  ];
}

const NEEDS = {
  assisted: 'assisted_hiring.view',
  agencies: 'vendors.analytics',
  teams: 'teams.view',
  systems: 'integrations.view',
} as const;

export const SERVICES: Array<Part<StaffContext>> = [
  {
    key: 'assisted',
    title: 'Assisted Hiring',
    can: (c) => c.can(NEEDS.assisted),
    keep: KEEP.events,
    load: assisted,
  },
  {
    key: 'agencies',
    title: 'Recruitment agencies',
    can: (c) => c.can(NEEDS.agencies),
    keep: KEEP.events,
    load: agencies,
  },
  {
    key: 'teams',
    title: 'Company teams',
    can: (c) => c.can(NEEDS.teams),
    keep: KEEP.events,
    load: teams,
  },
  {
    key: 'systems',
    title: 'Employers’ own systems',
    can: (c) => c.can(NEEDS.systems),
    keep: KEEP.events,
    load: systems,
  },
];

/** The tab shows for anyone who sees one of its parts */
export const canServices = async (c: StaffContext): Promise<boolean> => {
  for (const permission of Object.values(NEEDS)) if (await c.can(permission)) return true;
  return false;
};
