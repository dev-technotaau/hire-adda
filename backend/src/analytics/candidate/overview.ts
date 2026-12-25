/** Candidate analytics, Overview: the search at a glance, and what to do next. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { lineOf, many, tileOf, type Block, type Step } from '../blocks';
import { inEither, measure, sumOf, within } from '../measure';
import type { Period } from '../period';
import { recordsOf } from '../records';
import { funnelBlock, MADE_BY_CANDIDATE, reachedOf, stageRank } from '../pipeline';
import type { Part } from '../run';
import { elsewhere, jobsOpened, OWN, own, profileOpened, type CandidateContext } from './context';

const KINDS = [
  'here',
  'elsewhere',
  'opened',
  'looked',
  'viewed',
  'shortlisted',
  'selected',
  'offer',
  'matches',
  'saved',
] as const;

/** The first time each of their applications reached a stage */
const reachedStage = (c: CandidateContext, kind: string, rank: number, p: Period) => Prisma.sql`
  SELECT ${kind}::text AS "kind", r."at", r."id" FROM (
    SELECT a."id", MIN(s."at") AS "at"
    FROM ${OWN} JOIN "ApplicationStage" s ON s."applicationId" = a."id"
    WHERE ${own(c)} AND ${stageRank(Prisma.sql`s."status"`)} >= ${rank}::int
    GROUP BY a."id"
  ) r WHERE ${inEither(Prisma.sql`r."at"`, p)}`;

async function atAGlance(c: CandidateContext, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const s = await measure(
    KINDS,
    Prisma.sql`
      SELECT 'here'::text AS "kind", a."appliedAt" AS "at", a."id" AS "id"
      FROM ${OWN} WHERE ${own(c)} AND ${MADE_BY_CANDIDATE} AND ${during(Prisma.sql`a."appliedAt"`)}
      UNION ALL
      SELECT 'elsewhere', e."at", e."jobPostId" FROM ${elsewhere(c)}
      WHERE e."answer" IS DISTINCT FROM 'NOT_APPLIED' AND ${during(Prisma.sql`e."at"`)}
      UNION ALL
      SELECT 'opened', o."at", o."id" FROM (${jobsOpened(c, during)}) o
      UNION ALL
      SELECT 'looked', w."at", COALESCE(w."companyId", w."viewerId") FROM (${profileOpened(c, during)}) w
      UNION ALL
      SELECT 'viewed', a."viewedAt", a."id"
      FROM ${OWN} WHERE ${own(c)} AND ${MADE_BY_CANDIDATE} AND ${during(Prisma.sql`a."viewedAt"`)}
      UNION ALL ${reachedStage(c, 'shortlisted', 2, p)}
      UNION ALL ${reachedStage(c, 'selected', 3, p)}
      UNION ALL ${reachedStage(c, 'offer', 4, p)}
      UNION ALL
      SELECT 'matches', m."createdAt", m."id" FROM "JobCandidateMatch" m
      WHERE m."candidateId" = ${c.userId} AND m."matchScore" >= 0.7 AND ${during(Prisma.sql`m."createdAt"`)}
      UNION ALL
      SELECT 'saved', b."createdAt", b."id" FROM "SavedJob" b
      WHERE b."userId" = ${c.userId} AND ${during(Prisma.sql`b."createdAt"`)}`,
    p,
    {
      distinct: true,
      recordsSince: await recordsOf({
        elsewhere: 'leads',
        opened: 'visits',
        looked: 'profileViews',
        viewed: 'looks',
      }),
    }
  );
  const applications = sumOf(s.here, s.elsewhere);
  return [
    {
      kind: 'tiles',
      key: 'glance',
      title: 'At a glance',
      wide: true,
      tiles: [
        tileOf('applications', 'Applications', applications, {
          note:
            applications.now > 0
              ? `${s.here.now} here, ${s.elsewhere.now} on employers’ sites`
              : 'None sent in this period',
          help: 'Jobs you applied to on Hire Adda, and jobs whose own site you went to from here to apply. Leave out one you didn’t apply to by answering “Did you apply?” on your Applications page.',
          href: '/candidate/applications',
        }),
        tileOf('opened', 'Jobs you opened', s.opened, {
          // Reading fewer jobs is no failing: a change, not good or bad news
          good: undefined,
          help: 'Different job pages you opened while signed in.',
        }),
        tileOf('looked', 'Employers who opened your profile', s.looked, {
          help: 'Different companies. One company is counted once, however often it looks.',
          href: '?tab=visibility',
        }),
        tileOf('viewed', 'Applications looked at', s.viewed, {
          help: 'Applications on Hire Adda the employer opened for the first time. Employers’ own sites don’t tell us.',
          href: '?tab=applications',
        }),
        tileOf('shortlisted', 'Times shortlisted', s.shortlisted, {
          help: 'Applications that were shortlisted, and jobs an employer added you to from its candidate search.',
        }),
        tileOf('selected', 'Times selected', s.selected, {
          help: 'Applications where the employer chose you from its shortlist.',
        }),
        tileOf('offer', 'Offers', s.offer),
        tileOf('matches', 'Strong job matches', s.matches, {
          help: 'New jobs that match your profile at 70 or more out of 100, found when a job was posted or you changed your profile.',
          href: '/candidate/recommendations',
        }),
      ],
    },
    {
      kind: 'trend',
      key: 'activity',
      title: 'Your search over time',
      text: 'Applications you sent, employers who opened your profile, and jobs you saved.',
      wide: true,
      series: [
        lineOf('applications', 'Applications', applications),
        lineOf('looked', 'Employers who looked', s.looked),
        lineOf('saved', 'Jobs saved', s.saved),
      ],
      empty: {
        text: 'Nothing yet in this period. Apply to a job or save one, and it shows here.',
        action: { label: 'Find jobs', href: '/candidate/jobs' },
      },
    },
  ];
}

async function funnel(c: CandidateContext, p: Period): Promise<Block> {
  const [reached, [opened]] = await Promise.all([
    reachedOf(
      OWN,
      Prisma.sql`${own(c)} AND ${MADE_BY_CANDIDATE} AND ${within(Prisma.sql`a."appliedAt"`, p)}`
    ),
    prisma.$queryRaw<Array<{ n: number }>>`
      SELECT COUNT(DISTINCT o."id")::int AS "n"
      FROM (${jobsOpened(c, (at) => within(at, p))}) o`,
  ]);
  return funnelBlock(reached, {
    key: 'funnel',
    title: 'From a job page to an offer',
    text: 'Your applications on Hire Adda from this period: how far each has got by now.',
    first: opened?.n && reached.sent ? [{ label: 'Jobs you opened', value: opened.n }] : [],
    empty: {
      text: 'You haven’t applied on Hire Adda in this period. Employers’ own sites don’t tell us what happens after you apply there.',
      action: { label: 'Find jobs', href: '/candidate/jobs' },
    },
  });
}

interface Waiting {
  waiting: number;
  unanswered: number;
  requests: number;
  closing: number;
  alerts: number;
  offers: number;
  matches: number;
}

const DAY = 86_400_000;

/** What would help most now, worked out from their own records; at most five */
async function nextSteps(c: CandidateContext, p: Period): Promise<Block> {
  const now = p.now;
  const [w] = await prisma.$queryRaw<Waiting[]>`
    SELECT
      (SELECT COUNT(*)::int FROM ${OWN} WHERE ${own(c)} AND ${MADE_BY_CANDIDATE}
        AND a."status" IN ('APPLIED', 'VIEWED') AND a."appliedAt" < ${new Date(now.getTime() - 14 * DAY)}) AS "waiting",
      (SELECT COUNT(*)::int FROM ${elsewhere(c)} WHERE e."answer" IS NULL) AS "unanswered",
      (SELECT COUNT(*)::int FROM "CandidateConnectRequest" r
        WHERE r."candidateUserId" = ${c.userId} AND r."status" = 'PENDING') AS "requests",
      (SELECT COUNT(*)::int FROM "SavedJob" b JOIN "JobPost" j ON j."id" = b."jobId"
        WHERE b."userId" = ${c.userId} AND j."status" = 'OPEN'
          AND LEAST(j."expiresAt", j."applicationDeadline") BETWEEN ${now} AND ${new Date(now.getTime() + 3 * DAY)}
          AND NOT EXISTS (SELECT 1 FROM ${OWN} WHERE a."jobId" = j."id" AND ${own(c)})) AS "closing",
      (SELECT COUNT(*)::int FROM "JobAlert" l
        WHERE l."userId" = ${c.userId} AND l."isActive" AND l."frequency" <> 'OFF') AS "alerts",
      (SELECT COUNT(*)::int FROM ${OWN} WHERE ${own(c)} AND a."status" = 'OFFERED') AS "offers",
      (SELECT COUNT(*)::int FROM "JobCandidateMatch" m JOIN "JobPost" j ON j."id" = m."jobId"
        WHERE m."candidateId" = ${c.userId} AND m."matchScore" >= 0.7 AND j."status" = 'OPEN'
          AND NOT EXISTS (SELECT 1 FROM ${OWN} WHERE a."jobId" = j."id" AND ${own(c)})
          AND NOT EXISTS (SELECT 1 FROM "DismissedRecommendation" d
                          WHERE d."userId" = ${c.userId} AND d."jobId" = j."id")) AS "matches"`;
  const steps: Step[] = [];
  const add = (step: Step | false) => step && steps.push(step);
  const applications = { label: 'Open Applications', href: '/candidate/applications' };

  add(
    w.offers > 0 && {
      key: 'offers',
      tone: 'good',
      title: w.offers === 1 ? 'You have an offer' : `You have ${w.offers} offers`,
      text: 'Open the application for the details, and reply to the employer.',
      action: applications,
    }
  );
  add(
    w.requests > 0 && {
      key: 'requests',
      tone: 'good',
      title: `${many(w.requests, 'employer')} ${w.requests === 1 ? 'asks' : 'ask'} to connect`,
      text: 'They can see your name and contact only if you accept.',
      action: { label: 'See the requests', href: '/candidate/connect-requests' },
    }
  );
  add(
    c.completeness < 100 && {
      key: 'profile',
      tone: c.completeness < 60 ? 'warning' : 'neutral',
      title: `Your profile is ${c.completeness}% complete`,
      text: c.hasResume
        ? 'Employers search by skills, place and experience. What’s missing can’t be found.'
        : 'Add a resume first: it goes with every application you send.',
      action: { label: 'Complete it', href: '/candidate/profile' },
    }
  );
  add(
    (c.visibility === 'PRIVATE' || !c.resumeSearchable) && {
      key: 'hidden',
      tone: 'warning',
      title: 'Employers can’t find you',
      text: 'Your profile is hidden from their candidate search. They see it only when you apply.',
      action: { label: 'Change who sees you', href: '/candidate/settings' },
    }
  );
  add(
    w.closing > 0 && {
      key: 'closing',
      tone: 'warning',
      title: `${many(w.closing, 'saved job')} ${w.closing === 1 ? 'closes' : 'close'} within 3 days`,
      text: 'You saved them and haven’t applied yet.',
      action: { label: 'Open saved jobs', href: '/candidate/saved-jobs' },
    }
  );
  add(
    w.matches > 0 && {
      key: 'matches',
      tone: 'neutral',
      title: `${many(w.matches, 'strong match', 'strong matches')} you haven’t applied to`,
      text: 'Open jobs that match your profile at 70 or more out of 100.',
      action: { label: 'See your matches', href: '/candidate/recommendations' },
    }
  );
  add(
    w.unanswered > 0 && {
      key: 'unanswered',
      tone: 'neutral',
      title: `Did you apply to ${many(w.unanswered, 'job')} on employers’ sites?`,
      text: 'Tell us, and your numbers here will be right.',
      action: { label: 'Answer', href: '/candidate/applications?tab=elsewhere' },
    }
  );
  add(
    w.waiting > 0 && {
      key: 'waiting',
      tone: 'neutral',
      title: `${many(w.waiting, 'application')} without an answer for over 2 weeks`,
      text: 'Don’t wait for these: apply to similar jobs meanwhile.',
      action: applications,
    }
  );
  add(
    Boolean(c.hasResume && c.resumeAt && now.getTime() - c.resumeAt.getTime() > 180 * DAY) && {
      key: 'resume',
      tone: 'neutral',
      title: 'Your resume is over 6 months old',
      text: 'Bring it up to date, or make a new one from your profile.',
      action: { label: 'Open Resume Builder', href: '/candidate/resume-builder' },
    }
  );
  add(
    w.alerts === 0 && {
      key: 'alerts',
      tone: 'neutral',
      title: 'No job alert is on',
      text: 'Get new jobs for your search by email, WhatsApp or notification.',
      action: { label: 'Create an alert', href: '/candidate/job-alerts' },
    }
  );
  return {
    kind: 'steps',
    key: 'next',
    title: 'What to do next',
    text: 'From your profile, applications and saved jobs, the most useful first.',
    items: steps.slice(0, 5),
    empty: { text: 'Nothing is waiting for you. Keep applying to jobs that match you.' },
  };
}

export const OVERVIEW: Array<Part<CandidateContext>> = [
  { key: 'glance', title: 'At a glance', load: atAGlance },
  { key: 'funnel', title: 'From a job page to an offer', load: funnel },
  { key: 'next', title: 'What to do next', load: nextSteps },
];
