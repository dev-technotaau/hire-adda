/** Staff analytics, Overview: the whole platform on one page, and what changed. */
import { Prisma } from '@prisma/client';
import { lineOf, tileOf, type Block } from '../blocks';
import { inEither, measure } from '../measure';
import { peopleSeen } from '../../staff-dashboard/people-active';
import type { Period } from '../period';
import { recordsBegan, recordsOf } from '../records';
import { MADE_BY_CANDIDATE } from '../pipeline';
import type { Part } from '../run';
import { realViews } from '../visits';
import { KEEP, type StaffContext } from './context';
import { whatChanged } from './features';

const TITLE = 'The platform at a glance';
const glance = (tiles: Extract<Block, { kind: 'tiles' }>['tiles']): Block => ({
  kind: 'tiles',
  key: 'glance',
  title: TITLE,
  wide: true,
  tiles,
});

async function visits(_c: StaffContext, p: Period): Promise<Block[]> {
  const s = await measure(
    ['visits'] as const,
    Prisma.sql`SELECT 'visits'::text AS "kind", v."createdAt" AS "at", v."sessionId" AS "id" FROM "PageView" v
      WHERE ${realViews(p.before?.from ?? p.from, p.to)} AND ${inEither(Prisma.sql`v."createdAt"`, p)}`,
    p,
    { distinct: true, recordsSince: await recordsBegan('visits') }
  );
  return [
    glance([
      tileOf('visits', 'Visits', s.visits, {
        help: 'Visits someone made. Automated ones are left out.',
        href: '?tab=visitors',
      }),
    ]),
  ];
}

async function growth(_c: StaffContext, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const [leads, seen] = await Promise.all([recordsBegan('leads'), recordsBegan('visits')]);
  const [s, went, active] = await Promise.all([
    measure(
      ['candidates', 'employers', 'applications', 'jobs', 'collected', 'searches'] as const,
      Prisma.sql`
        SELECT CASE WHEN u."role" = 'CANDIDATE' THEN 'candidates' ELSE 'employers' END AS "kind", u."createdAt" AS "at", u."id" AS "id"
        FROM "User" u WHERE u."role" IN ('CANDIDATE', 'EMPLOYER') AND ${during(Prisma.sql`u."createdAt"`)}
        UNION ALL
        SELECT 'applications', a."appliedAt", a."id" FROM "JobApplication" a
        WHERE ${MADE_BY_CANDIDATE} AND ${during(Prisma.sql`a."appliedAt"`)}
        UNION ALL
        SELECT 'jobs', j."createdAt", j."id" FROM "JobPost" j WHERE j."origin" = 'NATIVE' AND ${during(Prisma.sql`j."createdAt"`)}
        UNION ALL
        SELECT 'collected', l."publishedAt", l."id" FROM "ExternalJobLink" l WHERE ${during(Prisma.sql`l."publishedAt"`)}
        UNION ALL
        SELECT 'searches', e."createdAt", e."searchId" FROM "SearchEvent" e
        WHERE e."kind" = 'SEARCH' AND e."query" IS NOT NULL AND ${during(Prisma.sql`e."createdAt"`)}`,
      p,
      { distinct: true, recordsSince: await recordsOf({ searches: 'searches' }) }
    ),
    measure(
      ['went'] as const,
      Prisma.sql`SELECT 'went'::text AS "kind", l."firstAt" AS "at", l."id" AS "id" FROM "ExternalApplyLead" l
        WHERE ${during(Prisma.sql`l."firstAt"`)}`,
      p,
      { distinct: true, recordsSince: leads }
    ),
    measure(
      ['active'] as const,
      Prisma.sql`SELECT 'active'::text AS "kind", x."at", x."id" FROM (${peopleSeen(p.before?.from ?? p.from)}) x`,
      p,
      { distinct: true, recordsSince: seen }
    ),
  ]);
  return [
    glance([
      tileOf('active', 'Members here', active.active, {
        help: 'Different candidates and employers who opened a page while signed in, or did something.',
      }),
      tileOf('candidates', 'New candidates', s.candidates, { href: '?tab=candidates' }),
      tileOf('employers', 'New employers', s.employers, { href: '?tab=employers' }),
      tileOf('jobs', 'Jobs employers made', s.jobs, { href: '?tab=jobs' }),
      tileOf('collected', 'New collected jobs', s.collected, { href: '?tab=engine' }),
      tileOf('applications', 'Applications here', s.applications, { href: '?tab=hiring' }),
      tileOf('went', 'Went to employers’ sites', went.went, {
        help: 'People who left their name and email, then went on to the employer’s own site to apply.',
        href: '?tab=hiring',
      }),
      tileOf('searches', 'Searches with words', s.searches, { href: '?tab=search' }),
    ]),
    {
      kind: 'trend',
      key: 'members',
      title: 'Members joining and coming back',
      series: [
        lineOf('active', 'Here', active.active),
        lineOf('candidates', 'New candidates', s.candidates),
        lineOf('employers', 'New employers', s.employers),
      ],
      empty: { text: 'No member joined or came by in this period.' },
    },
    {
      kind: 'trend',
      key: 'applying',
      title: 'Applying',
      series: [
        lineOf('went', 'On employers’ sites', went.went),
        lineOf('applications', 'On Hire Adda', s.applications),
      ],
      empty: { text: 'Nobody applied in this period.' },
    },
  ];
}

async function money(_c: StaffContext, p: Period): Promise<Block> {
  const s = await measure(
    ['taken'] as const,
    Prisma.sql`SELECT 'taken'::text AS "kind", y."capturedAt" AS "at", y."capturedPaise"::float8 AS "n" FROM "Payment" y
      WHERE y."status"::text IN ('CAPTURED', 'REFUNDED', 'PARTIALLY_REFUNDED') AND ${inEither(Prisma.sql`y."capturedAt"`, p)}`,
    p
  );
  return glance([
    tileOf('taken', 'Payments taken', s.taken, { unit: 'paise', href: '?tab=money' }),
  ]);
}

async function support(_c: StaffContext, p: Period): Promise<Block> {
  const s = await measure(
    ['tickets'] as const,
    Prisma.sql`SELECT 'tickets'::text AS "kind", t."createdAt" AS "at", 1 AS "n" FROM "SupportTicket" t
      WHERE NOT t."isSpam" AND t."mergedIntoId" IS NULL AND ${inEither(Prisma.sql`t."createdAt"`, p)}`,
    p
  );
  return glance([
    tileOf('tickets', 'Support tickets', s.tickets, { good: undefined, href: '?tab=support' }),
  ]);
}

async function agents(_c: StaffContext, p: Period): Promise<Block> {
  const s = await measure(
    ['asked'] as const,
    Prisma.sql`SELECT 'asked'::text AS "kind", date_trunc('hour', e."at") AS "at", COUNT(*) AS "n" FROM "AgentEvent" e
      WHERE e."agentKind" IN ('ai_assistant', 'ai_search') AND ${inEither(Prisma.sql`e."at"`, p)} GROUP BY 2`,
    p,
    { recordsSince: await recordsBegan('agents') }
  );
  return glance([
    tileOf('asked', 'Pages read by AI for someone', s.asked, {
      help: 'By AI assistants and AI search. Training crawlers are left out.',
      href: '?tab=agents',
    }),
  ]);
}

const overview = (c: StaffContext) => c.can('analytics.overview');

export const OVERVIEW: Array<Part<StaffContext>> = [
  {
    key: 'visits',
    title: 'Visits',
    can: (c) => c.can('analytics.conversions'),
    keep: KEEP.heavy,
    load: visits,
  },
  { key: 'growth', title: TITLE, can: overview, keep: KEEP.events, load: growth },
  {
    key: 'money',
    title: 'Payments taken',
    can: (c) => c.can('billing.dashboard'),
    keep: KEEP.events,
    load: money,
  },
  {
    key: 'support',
    title: 'Support tickets',
    can: (c) => c.can('support.analytics'),
    keep: KEEP.events,
    load: support,
  },
  {
    key: 'agents',
    title: 'AI agents',
    can: (c) => c.can('analytics.agents'),
    keep: KEEP.heavy,
    load: agents,
  },
  {
    key: 'changed',
    title: 'What changed most',
    can: overview,
    keep: KEEP.events,
    load: (_c, p) => whatChanged(p),
  },
];
