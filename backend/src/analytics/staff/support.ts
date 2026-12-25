/** Staff analytics, Support and trust: who writes to us, how fast we answer, and what our checks decide. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { lineOf, many, percentOf, plain, tileOf, type Block } from '../blocks';
import { inEither, measure, nowAndBefore, within, type Counted } from '../measure';
import type { Period } from '../period';
import type { Part } from '../run';
import { KEEP, namedRows, type StaffContext } from './context';

const REAL = Prisma.sql`NOT t."isSpam" AND t."mergedIntoId" IS NULL`;

interface Speed {
  firstReply: number | null;
  solved: number | null;
  late: number;
  answered: number;
  happy: number;
  rated: number;
}

async function speedOf(from: Date, to: Date): Promise<Speed> {
  const [row] = await prisma.$queryRaw<Speed[]>`
    SELECT ((PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM t."firstResponseAt" - t."createdAt")))
              / 3600)::float8 AS "firstReply",
           (SELECT ((PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM t."resolvedAt" - t."createdAt"))) / 3600)::float8
            FROM "SupportTicket" t WHERE ${REAL} AND t."resolvedAt" >= ${from} AND t."resolvedAt" < ${to}) AS "solved",
           (COUNT(*) FILTER (WHERE t."firstResponseBreachedAt" IS NOT NULL))::int AS "late", COUNT(*)::int AS "answered",
           (SELECT COUNT(*)::int FROM "SupportTicket" t WHERE t."satisfaction"::text = 'SATISFIED'
             AND t."satisfactionAt" >= ${from} AND t."satisfactionAt" < ${to}) AS "happy",
           (SELECT COUNT(*)::int FROM "SupportTicket" t WHERE t."satisfaction" IS NOT NULL
             AND t."satisfactionAt" >= ${from} AND t."satisfactionAt" < ${to}) AS "rated"
    FROM "SupportTicket" t
    WHERE ${REAL} AND t."firstResponseAt" >= ${from} AND t."firstResponseAt" < ${to}`;
  return row ?? { firstReply: null, solved: null, late: 0, answered: 0, happy: 0, rated: 0 };
}

async function tickets(_c: StaffContext, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const group = (label: Prisma.Sql) => prisma.$queryRaw<Counted[]>`
    SELECT ${label} AS "label", ${nowAndBefore(Prisma.sql`t."createdAt"`, p)}
    FROM "SupportTicket" t WHERE ${REAL} AND ${during(Prisma.sql`t."createdAt"`)} GROUP BY 1 ORDER BY 2 DESC LIMIT 20`;
  const [s, now, before, [open], categories, sources] = await Promise.all([
    measure(
      ['opened', 'solved', 'messages', 'enquiries'] as const,
      Prisma.sql`
        SELECT 'opened'::text AS "kind", t."createdAt" AS "at", 1 AS "n" FROM "SupportTicket" t
        WHERE ${REAL} AND ${during(Prisma.sql`t."createdAt"`)}
        UNION ALL
        SELECT 'solved', t."resolvedAt", 1 FROM "SupportTicket" t WHERE ${REAL} AND ${during(Prisma.sql`t."resolvedAt"`)}
        UNION ALL
        SELECT 'messages', m."createdAt", 1 FROM "ContactMessage" m WHERE m."ticketId" IS NULL AND ${during(Prisma.sql`m."createdAt"`)}
        UNION ALL
        SELECT 'enquiries', h."createdAt", 1 FROM "HiringEnquiry" h WHERE h."status" <> 'SPAM' AND ${during(Prisma.sql`h."createdAt"`)}`,
      p
    ),
    speedOf(p.from, p.to),
    p.before ? speedOf(p.before.from, p.before.to) : null,
    prisma.$queryRaw<Array<{ open: number; days: number | null }>>`
      SELECT COUNT(*)::int AS "open",
             (EXTRACT(EPOCH FROM ${p.now}::timestamp - MIN(t."createdAt")) / 86400)::float8 AS "days"
      FROM "SupportTicket" t WHERE ${REAL} AND t."status" IN ('OPEN', 'IN_PROGRESS', 'AWAITING_REPLY')`,
    group(Prisma.sql`t."category"::text`),
    group(Prisma.sql`t."source"`),
  ]);
  return [
    {
      kind: 'tiles',
      key: 'tickets',
      title: 'Support',
      wide: true,
      link: { label: 'Open tickets', href: '/admin/tickets' },
      tiles: [
        tileOf('opened', 'Tickets opened', s.opened, { good: undefined }),
        tileOf('solved', 'Solved', s.solved),
        {
          key: 'open',
          label: 'Open now',
          value: open.open,
          note:
            open.days === null
              ? undefined
              : `The oldest for ${many(Math.max(1, Math.floor(open.days)), 'day')}`,
          href: '/admin/tickets',
        },
        {
          key: 'firstReply',
          label: 'Typical first reply',
          value: now.firstReply,
          before: before?.firstReply ?? null,
          unit: 'hours',
          good: 'down',
          note: now.answered
            ? `${now.late} of ${now.answered} were late`
            : 'None answered in this period',
        },
        {
          key: 'solvedIn',
          label: 'Typical time to solve',
          value: now.solved,
          before: before?.solved ?? null,
          unit: 'hours',
          good: 'down',
        },
        {
          key: 'happy',
          label: 'Satisfied with the answer',
          value: percentOf(now.happy, now.rated),
          before: before ? percentOf(before.happy, before.rated) : null,
          unit: 'percent',
          good: 'up',
          note: now.rated
            ? `${now.happy} of ${now.rated} who told us`
            : 'Nobody rated us in this period',
        },
        tileOf('messages', 'Contact messages', s.messages, {
          good: undefined,
          href: '/super-admin/support/contact-messages',
        }),
        tileOf('enquiries', 'Hiring enquiries', s.enquiries, {
          href: '/super-admin/hiring-enquiries',
        }),
      ],
    },
    {
      kind: 'trend',
      key: 'over',
      title: 'Tickets over time',
      wide: true,
      series: [lineOf('opened', 'Opened', s.opened), lineOf('solved', 'Solved', s.solved)],
      empty: { text: 'No ticket was opened or solved in this period.' },
    },
    {
      kind: 'bars',
      key: 'categories',
      title: 'What tickets are about',
      valueName: 'Tickets',
      rows: namedRows(categories, plain),
      empty: { text: 'No ticket in this period.' },
    },
    {
      kind: 'bars',
      key: 'sources',
      title: 'How they reach us',
      valueName: 'Tickets',
      rows: namedRows(sources, (x) => plain(x.toUpperCase().replace(/[^A-Z0-9]+/g, '_')), 8),
      empty: { text: 'No ticket in this period.' },
    },
  ];
}

interface Check {
  what: string;
  permission: string;
  href: string;
  /** Rows of ("arrived", "decided", "good"): `good`, decided in the asker's favour */
  rows: Prisma.Sql;
}

/** Everything our team decides, each behind its own page's permission */
const CHECKS: Check[] = [
  {
    what: 'Company verification',
    permission: 'verifications.employer.view',
    href: '/admin/verifications',
    rows: Prisma.sql`SELECT v."createdAt" AS "arrived", v."reviewedAt" AS "decided", v."status" = 'APPROVED' AS "good"
      FROM "VerificationRequest" v WHERE v."type" = 'GST'`,
  },
  {
    what: 'ID and past job checks',
    permission: 'verifications.candidate.view',
    href: '/admin/verifications',
    rows: Prisma.sql`SELECT v."createdAt" AS "arrived", v."reviewedAt" AS "decided", v."status" = 'APPROVED' AS "good"
      FROM "VerificationRequest" v WHERE v."type" IN ('IDENTITY', 'EMPLOYMENT')`,
  },
  {
    what: 'Jobs before they go live',
    permission: 'jobs.listing.view',
    href: '/super-admin/jobs',
    rows: Prisma.sql`SELECT r."submittedAt" AS "arrived", r."decidedAt" AS "decided", r."decision" = 'APPROVED' AS "good"
      FROM "JobReview" r WHERE r."decision" IS DISTINCT FROM 'WITHDRAWN'`,
  },
  {
    what: 'Company claims',
    permission: 'company_claims.view',
    href: '/super-admin/company-claims',
    rows: Prisma.sql`SELECT c."createdAt" AS "arrived", c."reviewedAt" AS "decided",
             c."status" IN ('APPROVED', 'COMPLETED') AS "good" FROM "CompanyClaim" c`,
  },
  {
    what: 'Look-alike companies',
    permission: 'company_integrity.view',
    href: '/super-admin/company-integrity',
    rows: Prisma.sql`SELECT i."createdAt" AS "arrived", i."decidedAt" AS "decided", NULL::boolean AS "good"
      FROM "CompanyIdentityCase" i`,
  },
  {
    what: 'Company reviews held back',
    permission: 'reviews.view',
    href: '/super-admin/reviews',
    rows: Prisma.sql`SELECT r."createdAt" AS "arrived", r."moderatedAt" AS "decided", r."status" = 'APPROVED' AS "good"
      FROM "CompanyReview" r WHERE r."status" IN ('PENDING', 'FLAGGED') OR r."moderatedAt" IS NOT NULL`,
  },
  {
    what: 'Reported jobs',
    permission: 'external_jobs.reports.view',
    href: '/super-admin/external-jobs/reports',
    rows: Prisma.sql`SELECT r."createdAt" AS "arrived", r."handledAt" AS "decided", r."status" = 'ACTIONED' AS "good"
      FROM "JobReport" r`,
  },
  {
    what: 'Refund requests',
    permission: 'billing.refunds.view',
    href: '/super-admin/billing/refunds',
    rows: Prisma.sql`SELECT q."createdAt" AS "arrived", q."reviewedAt" AS "decided", q."status"::text = 'APPROVED' AS "good"
      FROM "RefundRequest" q`,
  },
];

const checkPart = (check: Check, i: number): Part<StaffContext> => ({
  key: `check-${i}`,
  title: check.what,
  can: (c) => c.can(check.permission),
  keep: KEEP.events,
  load: async (_c, p) => {
    const [r] = await prisma.$queryRaw<
      Array<{
        arrived: number;
        decided: number;
        good: number | null;
        waiting: number;
        hours: number | null;
        oldest: number | null;
      }>
    >`
      SELECT (COUNT(*) FILTER (WHERE ${within(Prisma.sql`k."arrived"`, p)}))::int AS "arrived",
             (COUNT(*) FILTER (WHERE ${within(Prisma.sql`k."decided"`, p)}))::int AS "decided",
             (COUNT(*) FILTER (WHERE k."good" AND ${within(Prisma.sql`k."decided"`, p)}))::int AS "good",
             (COUNT(*) FILTER (WHERE k."decided" IS NULL))::int AS "waiting",
             ((PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM k."decided" - k."arrived"))
               FILTER (WHERE ${within(Prisma.sql`k."decided"`, p)})) / 3600)::float8 AS "hours",
             (EXTRACT(EPOCH FROM ${p.now}::timestamp - MIN(k."arrived") FILTER (WHERE k."decided" IS NULL)) / 86400)::float8 AS "oldest"
      FROM (${check.rows}) k`;
    return {
      kind: 'table',
      key: 'checks',
      title: 'What our team checks and decides',
      text: 'Arrived and decided in this period; waiting is as of now.',
      wide: true,
      columns: [
        { key: 'what', label: 'Check' },
        { key: 'arrived', label: 'Arrived', unit: 'count' },
        { key: 'decided', label: 'Decided', unit: 'count' },
        { key: 'approved', label: 'Approved', unit: 'percent' },
        { key: 'hours', label: 'Typical time', unit: 'hours' },
        { key: 'waiting', label: 'Waiting now', unit: 'count' },
        { key: 'oldest', label: 'Oldest', unit: 'days' },
      ],
      rows: [
        {
          what: check.what,
          href: check.href,
          arrived: r.arrived,
          decided: r.decided,
          approved: r.decided && r.good !== null ? percentOf(r.good, r.decided) : null,
          hours: r.hours,
          waiting: r.waiting,
          oldest: r.oldest === null ? null : Math.floor(r.oldest),
        },
      ],
    };
  },
});

export const SUPPORT: Array<Part<StaffContext>> = [
  {
    key: 'tickets',
    title: 'Support',
    can: (c) => c.can('support.analytics'),
    keep: KEEP.events,
    load: tickets,
  },
  ...CHECKS.map(checkPart),
];

/** The tab shows for anyone who sees one of its parts */
export const canSupport = async (c: StaffContext): Promise<boolean> => {
  for (const key of ['support.analytics', ...CHECKS.map((x) => x.permission)]) {
    if (await c.can(key)) return true;
  }
  return false;
};
