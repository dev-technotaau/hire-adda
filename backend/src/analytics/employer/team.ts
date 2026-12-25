/** Employer analytics, Team and plan: who does what, and what the plans' credits went on. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { many, plain, tileOf, type Block } from '../blocks';
import { inEither, measure, within } from '../measure';
import { CREDITS } from '../names';
import type { Period } from '../period';
import type { Part } from '../run';
import type { EmployerReportContext } from './context';

type C = EmployerReportContext;
const DAY = 86_400_000;

interface MemberRow {
  id: string;
  name: string | null;
  email: string;
  role: string;
  state: string;
  last: Date | null;
  jobs: number;
  moved: number;
  opened: number;
  unlocked: number;
  resumes: number;
  searches: number;
}

async function people(c: C, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => within(at, p);
  const rows = await prisma.$queryRaw<MemberRow[]>`
    WITH team AS (
      SELECT ${c.ownerUserId}::text AS "id", 'OWNER'::text AS "role", 'ACTIVE'::text AS "state", NULL::timestamp AS "last"
      UNION ALL
      SELECT m."userId", m."role"::text, m."status"::text, m."lastActiveAt" FROM "EmployerTeamMember" m
      WHERE m."companyId" = ${c.companyId} AND m."userId" IS NOT NULL AND m."userId" <> ${c.ownerUserId}
        AND m."status" IN ('ACTIVE', 'SUSPENDED')
    )
    SELECT t."id", NULLIF(CONCAT_WS(' ', NULLIF(TRIM(u."firstName"), ''), NULLIF(TRIM(u."lastName"), '')), '') AS "name", u."email",
           t."role", t."state", COALESCE(t."last", u."lastActiveAt") AS "last",
           (SELECT COUNT(*)::int FROM "JobPost" j WHERE j."companyId" = ${c.companyId} AND j."createdById" = t."id"
             AND ${during(Prisma.sql`j."createdAt"`)}) AS "jobs",
           (SELECT COUNT(DISTINCT l."entityId")::int FROM "AuditLog" l WHERE l."performedBy" = t."id"
             AND l."action" IN ('APPLICATION_STATUS_UPDATE', 'APPLICATION_SHORTLIST', 'APPLICATION_SELECT')
             AND COALESCE(l."outcome", 'SUCCESS') = 'SUCCESS' AND ${during(Prisma.sql`l."createdAt"`)}) AS "moved",
           (SELECT COUNT(DISTINCT w."profileUserId")::int FROM "ProfileView" w WHERE w."viewerId" = t."id"
             AND ${during(Prisma.sql`w."createdAt"`)}) AS "opened",
           (SELECT COUNT(*)::int FROM "ResourceLedger" g WHERE g."userId" = t."id" AND g."refType" = 'CV_UNLOCK'
             AND g."reason" = 'CONSUME' AND ${during(Prisma.sql`g."createdAt"`)}) AS "unlocked",
           (SELECT COUNT(*)::int FROM "CvDownload" d WHERE d."userId" = t."id" AND d."companyId" = ${c.companyId}
             AND ${during(Prisma.sql`d."createdAt"`)}) AS "resumes",
           (SELECT COUNT(DISTINCT e."searchId")::int FROM "SearchEvent" e WHERE e."userId" = t."id"
             AND e."surface" = 'CANDIDATES' AND e."kind" = 'SEARCH' AND ${during(Prisma.sql`e."createdAt"`)}) AS "searches"
    FROM team t JOIN "User" u ON u."id" = t."id"
    ORDER BY (t."role" = 'OWNER') DESC, 6 DESC NULLS LAST LIMIT 100`;
  const here = rows.filter((r) => r.last && r.last >= p.from).length;
  return [
    {
      kind: 'tiles',
      key: 'people',
      title: 'Your team',
      wide: true,
      tiles: [
        { key: 'members', label: 'People on the team', value: rows.length, href: '/employer/team' },
        {
          key: 'here',
          label: 'Here in this period',
          value: here,
          note: `${rows.length - here} not seen since it began`,
        },
        {
          key: 'moved',
          label: 'Applicants moved',
          value: rows.reduce((s, r) => s + r.moved, 0),
          help: 'Shortlisted, turned down or moved to another stage by someone in your team.',
        },
        { key: 'jobs', label: 'Jobs made', value: rows.reduce((s, r) => s + r.jobs, 0) },
      ],
    },
    {
      kind: 'table',
      key: 'members',
      title: 'Who does what',
      text: 'Each person’s work in this period.',
      wide: true,
      link: { label: 'Team activity', href: '/employer/team/activity' },
      columns: [
        { key: 'name', label: 'Person' },
        { key: 'role', label: 'Role' },
        { key: 'jobs', label: 'Jobs made', unit: 'count' },
        { key: 'moved', label: 'Applicants moved', unit: 'count' },
        { key: 'searches', label: 'CV searches', unit: 'count' },
        { key: 'opened', label: 'Profiles opened', unit: 'count' },
        { key: 'unlocked', label: 'Contacts unlocked', unit: 'count' },
        { key: 'resumes', label: 'Resumes', unit: 'count' },
        { key: 'last', label: 'Last here', date: true },
      ],
      rows: rows.map((r) => ({
        name: r.name ?? r.email,
        role: r.state === 'SUSPENDED' ? `${plain(r.role)}, suspended` : plain(r.role),
        jobs: r.jobs,
        moved: r.moved,
        searches: r.searches,
        opened: r.opened,
        unlocked: r.unlocked,
        resumes: r.resumes,
        last: r.last?.toISOString() ?? null,
      })),
      empty: { text: 'Nobody works in your company here yet.' },
    },
  ];
}

async function credits(c: C, p: Period): Promise<Block[]> {
  const [pools, used] = await Promise.all([
    prisma.$queryRaw<Array<{ plan: string; unit: string; all: number; used: number; until: Date }>>`
      SELECT pl."name" AS "plan", r."unit"::text AS "unit", (r."allocated" + r."carriedForward")::int AS "all",
             r."consumed"::int AS "used", e."validUntil" AS "until"
      FROM "EntitlementResource" r JOIN "Entitlement" e ON e."id" = r."entitlementId"
      JOIN "Plan" pl ON pl."id" = e."planId"
      WHERE e."userId" = ${c.ownerUserId} AND e."status" = 'ACTIVE' AND e."validUntil" > ${p.now}
        AND r."allocated" + r."carriedForward" > 0
      ORDER BY e."validUntil", 1, 2 LIMIT 40`,
    measure(
      ['CV_UNLOCK', 'JOB_POST', 'SEARCH_RESULT', 'VENDOR_LEAD'] as const,
      Prisma.sql`
        SELECT r."unit"::text AS "kind", l."createdAt" AS "at", -l."delta" AS "n"
        FROM "ResourceLedger" l JOIN "EntitlementResource" r ON r."id" = l."entitlementResourceId"
        JOIN "Entitlement" e ON e."id" = r."entitlementId"
        WHERE e."userId" = ${c.ownerUserId} AND l."reason" = 'CONSUME' AND ${inEither(Prisma.sql`l."createdAt"`, p)}`,
      p
    ),
  ]);
  return [
    {
      kind: 'tiles',
      key: 'used',
      title: 'Credits used',
      wide: true,
      tiles: [
        tileOf('jobs', 'Job posts', used.JOB_POST, { good: undefined }),
        tileOf('unlocks', 'CV unlocks', used.CV_UNLOCK, { good: undefined }),
        tileOf('results', 'CV search results', used.SEARCH_RESULT, { good: undefined }),
        ...(used.VENDOR_LEAD.now || used.VENDOR_LEAD.before
          ? [tileOf('connects', 'Employer connects', used.VENDOR_LEAD, { good: undefined })]
          : []),
      ],
      link: { label: 'Credits and usage', href: '/billing/credits' },
    },
    {
      kind: 'table',
      key: 'pools',
      title: 'What your plans still hold',
      text: 'Unused credits end with their plan.',
      columns: [
        { key: 'what', label: 'Credits' },
        { key: 'plan', label: 'Plan' },
        { key: 'left', label: 'Left', unit: 'count' },
        { key: 'share', label: 'Used', unit: 'percent' },
        { key: 'until', label: 'Until', date: true },
      ],
      rows: pools.map((r) => ({
        what: CREDITS[r.unit] ?? plain(r.unit),
        plan: r.plan,
        left: Math.max(0, r.all - r.used),
        share: Math.min(100, (r.used / r.all) * 100),
        until: r.until.toISOString(),
      })),
      empty: {
        text: 'No plan with credits is running.',
        action: { label: 'See the plans', href: '/pricing/employer' },
      },
    },
  ];
}

async function spending(c: C, p: Period): Promise<Block[]> {
  const [s, plans] = await Promise.all([
    measure(
      ['paid', 'orders'] as const,
      Prisma.sql`
        SELECT 'paid'::text AS "kind", o."paidAt" AS "at", o."totalPaise"::float8 AS "n" FROM "Order" o
        WHERE o."userId" = ${c.ownerUserId} AND ${inEither(Prisma.sql`o."paidAt"`, p)}
        UNION ALL
        SELECT 'orders', o."paidAt", 1 FROM "Order" o
        WHERE o."userId" = ${c.ownerUserId} AND ${inEither(Prisma.sql`o."paidAt"`, p)}`,
      p
    ),
    prisma.$queryRaw<Array<{ name: string; until: Date; from: Date }>>`
      SELECT pl."name", e."validUntil" AS "until", e."validFrom" AS "from"
      FROM "Entitlement" e JOIN "Plan" pl ON pl."id" = e."planId"
      WHERE e."userId" = ${c.ownerUserId} AND e."status" = 'ACTIVE' AND e."validUntil" > ${p.now}
      ORDER BY e."validUntil" LIMIT 10`,
  ]);
  return [
    {
      kind: 'table',
      key: 'plans',
      title: 'Your plans',
      text: s.paid.now
        ? `${many(s.orders.now, 'payment')} in this period: ₹${Math.round(s.paid.now / 100).toLocaleString('en-IN')}, GST included.`
        : 'Nothing was paid in this period.',
      link: { label: 'Orders', href: '/billing/orders' },
      columns: [
        { key: 'plan', label: 'Plan' },
        { key: 'from', label: 'Since', date: true },
        { key: 'until', label: 'Until', date: true },
        { key: 'left', label: 'Left', unit: 'days' },
      ],
      rows: plans.map((r) => ({
        plan: r.name,
        from: r.from.toISOString(),
        until: r.until.toISOString(),
        left: Math.max(0, Math.ceil((r.until.getTime() - p.now.getTime()) / DAY)),
      })),
      empty: {
        text: 'No plan is running.',
        action: { label: 'See the plans', href: '/pricing/employer' },
      },
    },
  ];
}

export const TEAM: Array<Part<C>> = [
  { key: 'people', title: 'Your team', can: (c) => c.may('team.view'), load: people },
  {
    key: 'credits',
    title: 'Credits used',
    // As the Team page's own usage report asks (team.service getTeamUsage)
    can: (c) => c.may('billing.view') || c.may('team.manage'),
    load: credits,
  },
  { key: 'plans', title: 'Your plans', can: (c) => c.may('billing.view'), load: spending },
];
