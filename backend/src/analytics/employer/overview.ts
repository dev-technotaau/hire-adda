/** Employer analytics, Overview: hiring at a glance, and what needs the team now. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { lineOf, many, tileOf, type Block, type Step } from '../blocks';
import { inEither, measure, within } from '../measure';
import type { Period } from '../period';
import { covers, recordsBegan, recordsOf } from '../records';
import { funnelBlock, MADE_BY_CANDIDATE, reachedOf, stageRank, timesOf } from '../pipeline';
import type { Part } from '../run';
import { companyViewsCte, jobViewsCte } from '../visits';
import { COMPANYS, ofCompany, type EmployerReportContext } from './context';

type C = EmployerReportContext;

const PEOPLE = [
  'applications',
  'went',
  'viewed',
  'shortlisted',
  'selected',
  'hired',
  'followers',
] as const;

const reachedStage = (c: C, kind: string, rank: number, p: Period) => Prisma.sql`
  SELECT ${kind}::text AS "kind", r."at", r."id" FROM (
    SELECT a."id", MIN(s."at") AS "at"
    FROM ${COMPANYS} JOIN "ApplicationStage" s ON s."applicationId" = a."id"
    WHERE ${ofCompany(c)} AND ${stageRank(Prisma.sql`s."status"`)} >= ${rank}::int
    GROUP BY a."id"
  ) r WHERE ${inEither(Prisma.sql`r."at"`, p)}`;

/** Visits to the job pages and to the company page */
const visitsOf = async (c: C, p: Period) => {
  const since = await recordsBegan('visits');
  return Promise.all([
    measure(
      ['jobs'] as const,
      Prisma.sql`WITH ${jobViewsCte(c.companyId, c.ownPeople, p)}
        SELECT 'jobs'::text AS "kind", v."at", v."sessionId" AS "id" FROM jv v`,
      p,
      { distinct: true, recordsSince: since }
    ),
    c.slug
      ? measure(
          ['page'] as const,
          Prisma.sql`WITH ${companyViewsCte(c.slug, c.ownPeople, p)}
            SELECT 'page'::text AS "kind", v."at", v."sessionId" AS "id" FROM cv v`,
          p,
          { distinct: true, recordsSince: since }
        )
      : null,
  ]);
};

async function atAGlance(c: C, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const [[visits, page], s, times, before, [now]] = await Promise.all([
    visitsOf(c, p),
    measure(
      PEOPLE,
      Prisma.sql`
        SELECT 'applications'::text AS "kind", a."appliedAt" AS "at", a."id" AS "id"
        FROM ${COMPANYS} WHERE ${ofCompany(c)} AND ${MADE_BY_CANDIDATE} AND ${during(Prisma.sql`a."appliedAt"`)}
        UNION ALL
        SELECT 'went', l."firstAt", l."id"
        FROM "ExternalApplyLead" l JOIN "JobPost" j ON j."id" = l."jobPostId"
        WHERE ${ofCompany(c)} AND ${during(Prisma.sql`l."firstAt"`)}
        UNION ALL
        SELECT 'viewed', a."viewedAt", a."id"
        FROM ${COMPANYS} WHERE ${ofCompany(c)} AND ${MADE_BY_CANDIDATE} AND ${during(Prisma.sql`a."viewedAt"`)}
        UNION ALL ${reachedStage(c, 'shortlisted', 2, p)}
        UNION ALL ${reachedStage(c, 'selected', 3, p)}
        UNION ALL ${reachedStage(c, 'hired', 5, p)}
        UNION ALL
        SELECT 'followers', f."createdAt", f."id" FROM "CompanyFollow" f
        WHERE f."companyId" = ${c.companyId} AND ${during(Prisma.sql`f."createdAt"`)}`,
      p,
      { distinct: true, recordsSince: await recordsOf({ went: 'leads', viewed: 'looks' }) }
    ),
    timesOf(COMPANYS, ofCompany(c), p.from, p.to),
    p.before ? timesOf(COMPANYS, ofCompany(c), p.before.from, p.before.to) : null,
    prisma.$queryRaw<Array<{ open: number; posted: number; followers: number }>>`
      SELECT (SELECT COUNT(*)::int FROM "JobPost" j WHERE ${ofCompany(c)} AND j."status" = 'OPEN') AS "open",
             (SELECT COUNT(*)::int FROM "JobPost" j WHERE ${ofCompany(c)} AND j."publishedAt" IS NOT NULL
               AND ${within(Prisma.sql`j."publishedAt"`, p)}) AS "posted",
             (SELECT COUNT(*)::int FROM "CompanyFollow" f WHERE f."companyId" = ${c.companyId}) AS "followers"`,
  ]);
  return [
    {
      kind: 'tiles',
      key: 'glance',
      title: 'At a glance',
      wide: true,
      tiles: [
        tileOf('visits', 'Visits to your jobs', visits.jobs, {
          help: 'People who opened one of your job pages. Your own team, our staff and automated visits aren’t counted.',
          href: c.may('jobs.view') ? '?tab=jobs' : undefined,
        }),
        tileOf('applications', 'Applications', s.applications, {
          note: s.went.now ? `${s.went.now} more went to your own site to apply` : undefined,
          help: 'Sent on Hire Adda by candidates. People you added from the CV database aren’t counted here.',
          href: c.may('applications.view') ? '?tab=applicants' : undefined,
        }),
        tileOf('shortlisted', 'Shortlisted', s.shortlisted, {
          help: 'Applicants and people from the CV database who got this far for the first time.',
        }),
        tileOf('selected', 'Selected', s.selected, {
          help: 'People your team chose from its shortlist.',
        }),
        tileOf('hired', 'Hired', s.hired),
        {
          key: 'firstLook',
          label: 'Typical time to a first look',
          value: times.toFirstLook,
          before: covers(p, await recordsBegan('looks')) ? (before?.toFirstLook ?? null) : null,
          unit: 'hours',
          good: 'down',
          note: times.firstLooks
            ? `Half were opened sooner (${many(times.firstLooks, 'application')})`
            : 'No application opened in this period',
        },
        {
          key: 'open',
          label: 'Jobs open now',
          value: now.open,
          note: now.posted
            ? `${many(now.posted, 'job')} went live in this period`
            : 'None went live in this period',
          href: '/employer/jobs',
        },
        tileOf('followers', 'New followers', s.followers, {
          note: `${now.followers.toLocaleString('en-IN')} in all`,
          href: '/employer/followers',
        }),
      ],
    },
    {
      kind: 'trend',
      key: 'interest',
      title: 'Interest over time',
      text: 'Visits to your job pages and to your company page.',
      series: [
        lineOf('jobs', 'Job pages', visits.jobs),
        ...(page ? [lineOf('page', 'Company page', page.page)] : []),
      ],
      empty: {
        text: 'No visits in this period.',
        action: { label: 'Post a job', href: '/employer/jobs/new' },
      },
    },
    {
      kind: 'trend',
      key: 'hiring',
      title: 'Applicants over time',
      text: 'Applications received, and applicants shortlisted.',
      series: [
        lineOf('applications', 'Applications', s.applications),
        lineOf('shortlisted', 'Shortlisted', s.shortlisted),
      ],
      empty: {
        text: 'No applications in this period.',
        action: { label: 'Search the CV database', href: '/employer/candidates' },
      },
    },
  ];
}

async function funnel(c: C, p: Period): Promise<Block> {
  const [reached, [visits], pressed] = await Promise.all([
    reachedOf(
      COMPANYS,
      Prisma.sql`${ofCompany(c)} AND ${MADE_BY_CANDIDATE} AND ${within(Prisma.sql`a."appliedAt"`, p)}`
    ),
    prisma.$queryRaw<Array<{ n: number }>>`
      WITH ${jobViewsCte(c.companyId, c.ownPeople, { ...p, before: null })}
      SELECT COUNT(DISTINCT v."sessionId")::int AS "n" FROM jv v`,
    prisma.$queryRaw<Array<{ n: number }>>`
      SELECT COUNT(DISTINCT COALESCE(e."sessionId", e."id"))::int AS "n"
      FROM "TrackingEvent" e JOIN "JobPost" j ON j."id" = e."props"->>'jobId'
      WHERE e."name" = 'job_apply_click' AND ${within(Prisma.sql`e."createdAt"`, p)} AND ${ofCompany(c)}`,
  ]);
  return funnelBlock(reached, {
    key: 'funnel',
    title: 'From a visit to a hire',
    text: 'This period’s visits and applications: how far each applicant has got by now.',
    sentLabel: 'Applications',
    first: visits?.n
      ? [
          { label: 'Visits to your jobs', value: visits.n },
          { label: 'Pressed Apply', value: pressed[0]?.n ?? 0, note: 'Visits, not people' },
        ]
      : [],
    empty: {
      text: 'No visits or applications in this period.',
      action: { label: 'Post a job', href: '/employer/jobs/new' },
    },
  });
}

interface Now {
  unseen: number;
  oldestDays: number | null;
  ending: number;
  review: number;
  returned: number;
  drafts: number;
  open: number;
  quiet: number;
  accepted: number;
  delivered: number;
  joins: number;
  unlocksLeft: number | null;
  unlocksUntil: Date | null;
}

const DAY = 86_400_000;

async function needsYou(c: C, p: Period): Promise<Block> {
  const now = p.now;
  const [w] = await prisma.$queryRaw<Now[]>`
    SELECT
      (SELECT COUNT(*)::int FROM ${COMPANYS} WHERE ${ofCompany(c)} AND a."status" = 'APPLIED' AND j."status" = 'OPEN') AS "unseen",
      (SELECT (EXTRACT(EPOCH FROM ${now}::timestamp - MIN(a."appliedAt")) / 86400)::float8
        FROM ${COMPANYS} WHERE ${ofCompany(c)} AND a."status" = 'APPLIED' AND j."status" = 'OPEN') AS "oldestDays",
      (SELECT COUNT(*)::int FROM "JobPost" j WHERE ${ofCompany(c)} AND j."status" = 'OPEN' AND j."origin" = 'NATIVE'
        AND j."expiresAt" BETWEEN ${now} AND ${new Date(now.getTime() + 5 * DAY)}) AS "ending",
      (SELECT COUNT(*)::int FROM "JobPost" j WHERE ${ofCompany(c)} AND j."status" = 'PENDING_REVIEW') AS "review",
      (SELECT COUNT(*)::int FROM "JobPost" j WHERE ${ofCompany(c)} AND j."status" = 'DRAFT'
        AND EXISTS (SELECT 1 FROM "JobReview" r WHERE r."jobId" = j."id" AND r."decision"::text = 'REJECTED')) AS "returned",
      (SELECT COUNT(*)::int FROM "JobPost" j WHERE ${ofCompany(c)} AND j."status" = 'DRAFT') AS "drafts",
      (SELECT COUNT(*)::int FROM "JobPost" j WHERE ${ofCompany(c)} AND j."status" = 'OPEN') AS "open",
      (SELECT COUNT(*)::int FROM "JobPost" j WHERE ${ofCompany(c)} AND j."status" = 'OPEN' AND j."origin" = 'NATIVE'
        AND j."applyMethod" = 'IN_PLATFORM' AND j."publishedAt" < ${new Date(now.getTime() - 7 * DAY)}
        AND NOT EXISTS (SELECT 1 FROM "JobApplication" a WHERE a."jobId" = j."id")) AS "quiet",
      (SELECT COUNT(*)::int FROM "CandidateConnectRequest" r WHERE r."companyId" = ${c.companyId}
        AND r."status" = 'ACCEPTED' AND r."unlockedAt" IS NULL) AS "accepted",
      (SELECT COUNT(*)::int FROM "AssistedHiringMatchedProfile" m JOIN "AssistedHiringRequest" q ON q."id" = m."requestId"
        WHERE q."companyId" = ${c.companyId} AND m."deliveredAt" IS NOT NULL AND m."employerStatus" IS NULL
          AND q."status" <> 'CANCELLED') AS "delivered",
      (SELECT COUNT(*)::int FROM "CompanyJoinRequest" q WHERE q."companyId" = ${c.companyId}
        AND q."status"::text = 'PENDING' AND q."expiresAt" > ${now}) AS "joins",
      (SELECT SUM(r."allocated" + r."carriedForward" - r."consumed")::int
        FROM "EntitlementResource" r JOIN "Entitlement" e ON e."id" = r."entitlementId"
        WHERE e."userId" = ${c.ownerUserId} AND e."status" = 'ACTIVE' AND e."validUntil" > ${now}
          AND r."unit" = 'CV_UNLOCK') AS "unlocksLeft",
      (SELECT MIN(e."validUntil")
        FROM "EntitlementResource" r JOIN "Entitlement" e ON e."id" = r."entitlementId"
        WHERE e."userId" = ${c.ownerUserId} AND e."status" = 'ACTIVE' AND e."validUntil" > ${now}
          AND r."unit" = 'CV_UNLOCK' AND r."allocated" + r."carriedForward" > r."consumed") AS "unlocksUntil"`;
  const steps: Step[] = [];
  const add = (step: Step | false) => step && steps.push(step);
  const days = Math.floor(w.oldestDays ?? 0);
  add(
    w.unseen > 0 && {
      key: 'unseen',
      tone: days >= 3 ? 'warning' : 'good',
      title: `${many(w.unseen, 'applicant')} nobody has looked at`,
      text:
        days >= 1
          ? `The oldest has waited ${many(days, 'day')}.`
          : 'They applied within the last day.',
      ...(c.may('applications.view')
        ? { action: { label: 'Open applicants', href: '/employer/applications' } }
        : {}),
    }
  );
  add(
    w.accepted > 0 && {
      key: 'accepted',
      tone: 'good',
      title: `${many(w.accepted, 'candidate')} accepted your request to connect`,
      text: 'You can see who they are now, and unlock their contact.',
      ...(c.may('candidates.search')
        ? { action: { label: 'See them', href: '/employer/candidates' } }
        : {}),
    }
  );
  add(
    w.delivered > 0 && {
      key: 'delivered',
      tone: 'good',
      title: `${many(w.delivered, 'hand-picked candidate')} waiting for your word`,
      text: 'Tell your hiring specialist who fits, and the next ones will fit better.',
      ...(c.may('services.manage')
        ? { action: { label: 'Open Assisted Hiring', href: '/employer/assisted-hiring' } }
        : {}),
    }
  );
  add(
    w.ending > 0 && {
      key: 'ending',
      tone: 'warning',
      title: `${many(w.ending, 'job')} ${w.ending === 1 ? 'ends' : 'end'} within 5 days`,
      text: 'Look through the applicants before it closes.',
      ...(c.may('jobs.view') ? { action: { label: 'My Jobs', href: '/employer/jobs' } } : {}),
    }
  );
  add(
    w.quiet > 0 && {
      key: 'quiet',
      tone: 'warning',
      title: `${many(w.quiet, 'job')} live for a week without an applicant`,
      text: 'The Jobs tab shows whether people visit. If they do, pay and must-haves are the first to look at.',
      ...(c.may('jobs.view') ? { action: { label: 'Compare your jobs', href: '?tab=jobs' } } : {}),
    }
  );
  add(
    !c.verified && {
      key: 'verify',
      tone: 'warning',
      title: 'Your company isn’t verified',
      text: 'Verified companies’ jobs go live at once and carry the badge. Yours wait for our check.',
      ...(c.may('company.verification')
        ? { action: { label: 'Verify it', href: '/employer/verification' } }
        : {}),
    }
  );
  add(
    w.review > 0 && {
      key: 'review',
      tone: 'neutral',
      title: `${many(w.review, 'job')} waiting for our check`,
      text: 'We tell you as soon as each is live or needs a change.',
    }
  );
  add(
    w.joins > 0 && {
      key: 'joins',
      tone: 'neutral',
      title: `${many(w.joins, 'person', 'people')} asked to join your team`,
      text: 'Approve or decline them on the Team page.',
      ...(c.may('team.invite') ? { action: { label: 'Open Team', href: '/employer/team' } } : {}),
    }
  );
  const left = w.unlocksLeft ?? 0;
  const until = w.unlocksUntil ? Math.ceil((w.unlocksUntil.getTime() - now.getTime()) / DAY) : null;
  add(
    left > 0 &&
      until !== null &&
      until <= 14 && {
        key: 'credits',
        tone: 'warning',
        title: `${many(left, 'CV unlock')} left, the first end in ${many(until, 'day')}`,
        text: 'Unused unlocks end with their plan.',
        ...(c.may('candidates.search')
          ? { action: { label: 'Search the CV database', href: '/employer/candidates' } }
          : {}),
      }
  );
  add(
    w.open === 0 && {
      key: 'none',
      tone: 'neutral',
      title: 'You have no open job',
      text: w.drafts
        ? `${many(w.drafts, 'draft')} can go live when you’re ready.`
        : 'Post one, or search the CV database for people to contact yourself.',
      ...(c.may('jobs.manage')
        ? { action: { label: 'Post a job', href: '/employer/jobs/new' } }
        : {}),
    }
  );
  return {
    kind: 'steps',
    key: 'now',
    title: 'Needs you now',
    text: 'Whatever the period, the most pressing first.',
    items: steps.slice(0, 5),
    empty: { text: 'Nothing is waiting for your team.' },
  };
}

export const OVERVIEW: Array<Part<C>> = [
  { key: 'glance', title: 'At a glance', load: atAGlance },
  { key: 'funnel', title: 'From a visit to a hire', load: funnel },
  { key: 'now', title: 'Needs you now', load: needsYou },
];
