/** Employer analytics, Services: Assisted Hiring, recruitment agencies, and the company's own systems. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { percentOf, plain, tileOf, type Block } from '../blocks';
import { inEither, measure, within } from '../measure';
import type { Period } from '../period';
import { recordsBegan } from '../records';
import type { Part } from '../run';
import { idleVisits } from '../../tracking/real-visits';
import { byOurPeople, type EmployerReportContext } from './context';

type C = EmployerReportContext;

async function assisted(c: C, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const profiles = Prisma.sql`"AssistedHiringMatchedProfile" m
    JOIN "AssistedHiringRequest" q ON q."id" = m."requestId" WHERE q."companyId" = ${c.companyId}`;
  const [s, requests] = await Promise.all([
    measure(
      ['asked', 'delivered', 'interested', 'hired'] as const,
      Prisma.sql`
        SELECT 'asked'::text AS "kind", q."createdAt" AS "at", q."id" AS "id" FROM "AssistedHiringRequest" q
        WHERE q."companyId" = ${c.companyId} AND ${during(Prisma.sql`q."createdAt"`)}
        UNION ALL
        SELECT 'delivered', m."deliveredAt", m."id" FROM ${profiles} AND ${during(Prisma.sql`m."deliveredAt"`)}
        UNION ALL
        SELECT 'interested', m."employerStatusAt", m."id" FROM ${profiles}
          AND m."employerStatus"::text IN ('INTERESTED', 'HIRED') AND ${during(Prisma.sql`m."employerStatusAt"`)}
        UNION ALL
        SELECT 'hired', m."employerStatusAt", m."id" FROM ${profiles}
          AND m."employerStatus"::text = 'HIRED' AND ${during(Prisma.sql`m."employerStatusAt"`)}`,
      p,
      { distinct: true }
    ),
    prisma.$queryRaw<
      Array<{
        id: string;
        role: string;
        status: string;
        at: Date;
        delivered: number;
        open: number;
        rating: number | null;
      }>
    >`
      SELECT q."id", q."roleTitle" AS "role", q."status"::text AS "status", q."createdAt" AS "at",
             (COUNT(m."id") FILTER (WHERE m."deliveredAt" IS NOT NULL))::int AS "delivered",
             (COUNT(m."id") FILTER (WHERE m."deliveredAt" IS NOT NULL AND m."employerStatus" IS NULL))::int AS "open",
             q."employerRating"::float8 AS "rating"
      FROM "AssistedHiringRequest" q LEFT JOIN "AssistedHiringMatchedProfile" m ON m."requestId" = q."id"
      WHERE q."companyId" = ${c.companyId}
      GROUP BY q."id" ORDER BY q."createdAt" DESC LIMIT 10`,
  ]);
  const empty = {
    text: 'You haven’t used Assisted Hiring. Our specialists find and screen candidates for you.',
    action: { label: 'Ask for a quote', href: '/billing/quote/assisted-hiring' },
  };
  if (!requests.length) {
    return [
      { kind: 'table', key: 'assisted', title: 'Assisted Hiring', columns: [], rows: [], empty },
    ];
  }
  return [
    {
      kind: 'tiles',
      key: 'assisted',
      title: 'Assisted Hiring',
      wide: true,
      link: { label: 'Open Assisted Hiring', href: '/employer/assisted-hiring' },
      tiles: [
        tileOf('asked', 'Requests', s.asked),
        tileOf('delivered', 'Candidates delivered', s.delivered),
        tileOf('interested', 'You were interested in', s.interested),
        tileOf('hired', 'Hired', s.hired),
      ],
    },
    {
      kind: 'table',
      key: 'assistedRequests',
      title: 'Your Assisted Hiring requests',
      columns: [
        { key: 'role', label: 'Role' },
        { key: 'status', label: 'Stage', pill: true },
        { key: 'delivered', label: 'Delivered', unit: 'count' },
        { key: 'open', label: 'Waiting for your word', unit: 'count' },
        { key: 'at', label: 'Asked', date: true },
      ],
      rows: requests.map((r) => ({
        role: r.role,
        href: `/employer/assisted-hiring/${r.id}`,
        status: plain(r.status),
        statusTone:
          r.status === 'COMPLETED' ? 'good' : r.status === 'CANCELLED' ? 'neutral' : 'warning',
        delivered: r.delivered,
        open: r.open,
        at: r.at.toISOString(),
      })),
    },
  ];
}

async function agencies(c: C, p: Period): Promise<Block[]> {
  const [profile] = await prisma.$queryRaw<Array<{ id: string; slug: string }>>`
    SELECT v."id", v."slug" FROM "VendorProfile" v WHERE v."userId" = ${c.ownerUserId} LIMIT 1`;
  const during = (at: Prisma.Sql) => inEither(at, p);
  const blocks: Block[] = [];
  const s = await measure(
    ['sent', 'answered', 'hired', 'received', 'replied', 'won', 'connects'] as const,
    Prisma.sql`
      SELECT 'sent'::text AS "kind", l."createdAt" AS "at", l."id" AS "id" FROM "VendorLead" l
      WHERE ${byOurPeople(Prisma.sql`l."employerId"`, c)} AND ${during(Prisma.sql`l."createdAt"`)}
      UNION ALL
      SELECT 'answered', l."respondedAt", l."id" FROM "VendorLead" l
      WHERE ${byOurPeople(Prisma.sql`l."employerId"`, c)} AND ${during(Prisma.sql`l."respondedAt"`)}
      UNION ALL
      SELECT 'hired', l."hireOutcomeAt", l."id" FROM "VendorLead" l
      WHERE ${byOurPeople(Prisma.sql`l."employerId"`, c)} AND l."hireOutcome" = 'HIRED' AND ${during(Prisma.sql`l."hireOutcomeAt"`)}
      UNION ALL
      SELECT 'received', l."createdAt", l."id" FROM "VendorLead" l
      WHERE l."vendorProfileId" = ${profile?.id ?? ''} AND ${during(Prisma.sql`l."createdAt"`)}
      UNION ALL
      SELECT 'replied', l."respondedAt", l."id" FROM "VendorLead" l
      WHERE l."vendorProfileId" = ${profile?.id ?? ''} AND ${during(Prisma.sql`l."respondedAt"`)}
      UNION ALL
      SELECT 'won', l."hireOutcomeAt", l."id" FROM "VendorLead" l
      WHERE l."vendorProfileId" = ${profile?.id ?? ''} AND l."hireOutcome" = 'HIRED' AND l."hireVoidedAt" IS NULL
        AND ${during(Prisma.sql`l."hireOutcomeAt"`)}
      UNION ALL
      SELECT 'connects', k."createdAt", k."id" FROM "VendorEmployerConnect" k
      WHERE k."vendorUserId" = ${c.ownerUserId} AND ${during(Prisma.sql`k."createdAt"`)}`,
    p,
    { distinct: true }
  );
  if (profile) {
    const path = `/vendors/${profile.slug}`;
    const among = Prisma.sql`SELECT x."sessionId" FROM "PageView" x WHERE x."path" = ${path} AND ${during(Prisma.sql`x."createdAt"`)}`;
    const visits = await measure(
      ['visits'] as const,
      Prisma.sql`
        SELECT 'visits'::text AS "kind", v."createdAt" AS "at", v."sessionId" AS "id" FROM "PageView" v
        WHERE v."path" = ${path} AND ${during(Prisma.sql`v."createdAt"`)}
          AND (v."userId" IS NULL OR NOT ${byOurPeople(Prisma.sql`v."userId"`, c)})
          AND v."sessionId" NOT IN (${idleVisits(p.before?.from ?? p.from, p.to, among)})`,
      p,
      { distinct: true, recordsSince: await recordsBegan('visits') }
    );
    blocks.push({
      kind: 'tiles',
      key: 'agency',
      title: 'Your agency’s listing',
      text: 'What Vendor Connect brought you.',
      wide: true,
      link: { label: 'Vendor Connect', href: '/employer/vendor' },
      tiles: [
        tileOf('visits', 'Visits to your listing', visits.visits),
        tileOf('received', 'Requests from employers', s.received, {
          href: '/employer/vendor/leads',
        }),
        tileOf('replied', 'Answered by you', s.replied),
        tileOf('won', 'Hires confirmed', s.won),
        tileOf('connects', 'Employers unlocked', s.connects, {
          href: '/employer/vendor/employers',
        }),
      ],
    });
  }
  const used = s.sent.now + (s.sent.before ?? 0) + s.answered.now + s.hired.now > 0;
  if (used) {
    blocks.push({
      kind: 'tiles',
      key: 'agencyRequests',
      title: 'Requests you sent to agencies',
      wide: true,
      tiles: [
        tileOf('sent', 'Sent', s.sent),
        tileOf('answered', 'Answered', s.answered),
        tileOf('hired', 'You hired through them', s.hired),
      ],
    });
  }
  if (!blocks.length) {
    blocks.push({
      kind: 'table',
      key: 'agencyRequests',
      title: 'Recruitment agencies',
      columns: [],
      rows: [],
      empty: {
        text: 'You haven’t asked a recruitment agency yet.',
        action: { label: 'Find an agency', href: '/vendors' },
      },
    });
  }
  return blocks;
}

async function systems(c: C, p: Period): Promise<Block[]> {
  const [s, hooks, [more], boards] = await Promise.all([
    measure(
      ['sent', 'failed'] as const,
      Prisma.sql`
        SELECT 'sent'::text AS "kind", d."createdAt" AS "at", d."id" AS "id" FROM "WebhookDelivery" d
        WHERE d."companyId" = ${c.companyId} AND NOT d."isTest" AND d."success" AND ${inEither(Prisma.sql`d."createdAt"`, p)}
        UNION ALL
        SELECT 'failed', d."createdAt", d."id" FROM "WebhookDelivery" d
        WHERE d."companyId" = ${c.companyId} AND NOT d."isTest" AND d."status" = 'FAILED' AND ${inEither(Prisma.sql`d."createdAt"`, p)}`,
      p,
      { distinct: true }
    ),
    prisma.$queryRaw<
      Array<{
        url: string;
        on: boolean;
        sent: number;
        failed: number;
        last: Date | null;
        since: Date | null;
      }>
    >`
      SELECT split_part(regexp_replace(w."url", '^https?://', ''), '/', 1) AS "url", w."isActive" AS "on",
             (COUNT(d."id") FILTER (WHERE d."success"))::int AS "sent",
             (COUNT(d."id") FILTER (WHERE d."status" = 'FAILED'))::int AS "failed",
             w."lastSuccessAt" AS "last", w."failingSince" AS "since"
      FROM "WebhookEndpoint" w
      LEFT JOIN "WebhookDelivery" d ON d."webhookId" = w."id" AND NOT d."isTest" AND ${within(Prisma.sql`d."createdAt"`, p)}
      WHERE w."companyId" = ${c.companyId}
      GROUP BY w."id" ORDER BY w."createdAt" LIMIT 10`,
    prisma.$queryRaw<Array<{ keys: number; lastUsed: Date | null }>>`
      SELECT COUNT(*)::int AS "keys", MAX(k."lastUsedAt") AS "lastUsed" FROM "ApiKey" k
      WHERE k."companyId" = ${c.companyId} AND k."revokedAt" IS NULL`,
    prisma.$queryRaw<Array<{ name: string; status: string; jobs: number; last: Date | null }>>`
      SELECT COALESCE(b."displayName", s."displayName") AS "name", b."status"::text AS "status",
             (SELECT COUNT(*)::int FROM "ExternalJobLink" l WHERE l."boardId" = b."id" AND l."state" = 'ACTIVE') AS "jobs",
             b."lastSuccessAt" AS "last"
      FROM "JobSourceBoard" b JOIN "JobSource" s ON s."id" = b."sourceId"
      WHERE b."companyId" = ${c.companyId} AND b."connectedBy" IS NOT NULL
      ORDER BY b."lastSuccessAt" DESC NULLS LAST LIMIT 10`,
  ]);
  const blocks: Block[] = [];
  if (!hooks.length && !more.keys && !boards.length) {
    return [
      {
        kind: 'table',
        key: 'systems',
        title: 'Your own systems',
        columns: [],
        rows: [],
        empty: {
          text: 'No hiring software is connected. Your jobs can come from it, and applicants can go to it.',
          action: { label: 'Connect it', href: '/employer/ats-connections' },
        },
      },
    ];
  }
  const all = s.sent.now + s.failed.now;
  blocks.push({
    kind: 'tiles',
    key: 'systems',
    title: 'Your own systems',
    wide: true,
    tiles: [
      tileOf('sent', 'Messages delivered', s.sent, {
        note: all ? `${Math.round(percentOf(s.sent.now, all) ?? 0)}% of those sent` : undefined,
        help: 'Webhook messages your systems accepted.',
      }),
      tileOf('failed', 'Messages given up on', s.failed, { good: 'down' }),
      {
        key: 'keys',
        label: 'API keys in use',
        value: more.keys,
        note: more.lastUsed ? undefined : 'None used yet',
      },
      {
        key: 'synced',
        label: 'Jobs synced from your software',
        value: boards.reduce((n, b) => n + b.jobs, 0),
      },
    ],
  });
  if (hooks.length) {
    blocks.push({
      kind: 'table',
      key: 'hooks',
      title: 'Webhooks',
      columns: [
        { key: 'url', label: 'Goes to' },
        { key: 'state', label: 'State', pill: true },
        { key: 'sent', label: 'Delivered', unit: 'count' },
        { key: 'failed', label: 'Given up', unit: 'count' },
        { key: 'last', label: 'Last accepted', date: true },
      ],
      rows: hooks.map((h) => ({
        url: h.url,
        state: !h.on ? 'Off' : h.since ? 'Failing' : 'Working',
        stateTone: !h.on ? 'neutral' : h.since ? 'critical' : 'good',
        sent: h.sent,
        failed: h.failed,
        last: h.last?.toISOString() ?? null,
      })),
    });
  }
  if (boards.length) {
    blocks.push({
      kind: 'table',
      key: 'boards',
      title: 'Job boards you connected',
      link: { label: 'Open connections', href: '/employer/ats-connections' },
      columns: [
        { key: 'name', label: 'Board' },
        { key: 'state', label: 'State' },
        { key: 'jobs', label: 'Jobs live', unit: 'count' },
        { key: 'last', label: 'Last read', date: true },
      ],
      rows: boards.map((b) => ({
        name: b.name,
        state: plain(b.status),
        jobs: b.jobs,
        last: b.last?.toISOString() ?? null,
      })),
    });
  }
  return blocks;
}

export const SERVICES: Array<Part<C>> = [
  {
    key: 'assisted',
    title: 'Assisted Hiring',
    can: (c) => c.may('services.manage'),
    load: assisted,
  },
  {
    key: 'agencies',
    title: 'Recruitment agencies',
    can: (c) => c.may('vendors.manage'),
    load: agencies,
  },
  {
    key: 'systems',
    title: 'Your own systems',
    can: (c) => c.may('integrations.manage'),
    load: systems,
  },
];
