/** Candidate analytics, Who sees you: views, saves and unlocks by employers, and what makes a profile found. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { getProfileCompleteness } from '../../services/profile-completeness';
import { profileViewService } from '../../services/profile-view.service';
import { lineOf, many, tileOf, type Block, type Step } from '../blocks';
import { inEither, measure, within } from '../measure';
import type { Period } from '../period';
import { recordsOf } from '../records';
import type { Part } from '../run';
import { profileOpened, type CandidateContext } from './context';

const KINDS = [
  'views',
  'companies',
  'searches',
  'saved',
  'unlocked',
  'resumes',
  'requests',
] as const;

/**
 * What employers did with the profile. How many, never who: an employer's
 * shortlist and unlocks are its own business, and only the profile's views
 * name companies (profile-view.service.ts, which leaves out the one behind a
 * confidential job).
 */
async function seen(c: CandidateContext, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const s = await measure(
    KINDS,
    Prisma.sql`
      SELECT 'views'::text AS "kind", w."at", w."at"::text || w."viewerId" AS "id"
      FROM (${profileOpened(c, during)}) w
      UNION ALL
      SELECT 'companies', w."at", COALESCE(w."companyId", w."viewerId")
      FROM (${profileOpened(c, during)}) w
      UNION ALL
      SELECT 'searches', e."createdAt", e."searchId" FROM "SearchEvent" e
      WHERE e."resultId" IN (${c.candidateId}, ${c.userId}) AND e."kind" = 'CLICK'
        AND e."surface" = 'CANDIDATES' AND ${during(Prisma.sql`e."createdAt"`)}
      UNION ALL
      SELECT 'saved', b."savedAt", b."employerId" FROM "SavedCandidate" b
      WHERE b."candidateId" = ${c.userId} AND ${during(Prisma.sql`b."savedAt"`)}
      UNION ALL
      SELECT 'unlocked', l."createdAt", l."id" FROM "ResourceLedger" l
      WHERE l."refType" = 'CV_UNLOCK' AND l."refId" = ${c.userId} AND l."reason" = 'CONSUME'
        AND ${during(Prisma.sql`l."createdAt"`)}
      UNION ALL
      SELECT 'resumes', d."createdAt", d."id" FROM "CvDownload" d
      WHERE d."candidateUserId" = ${c.userId} AND d."companyId" IS NOT NULL
        AND ${during(Prisma.sql`d."createdAt"`)}
      UNION ALL
      SELECT 'requests', r."createdAt", r."id" FROM "CandidateConnectRequest" r
      WHERE r."candidateUserId" = ${c.userId} AND ${during(Prisma.sql`r."createdAt"`)}`,
    p,
    {
      distinct: true,
      recordsSince: await recordsOf({
        views: 'profileViews',
        companies: 'profileViews',
        searches: 'searches',
      }),
    }
  );
  return [
    {
      kind: 'tiles',
      key: 'seen',
      title: 'What employers did with your profile',
      wide: true,
      tiles: [
        tileOf('views', 'Profile views', s.views, {
          help: 'Each time an employer opened your profile, at most once a day for each person.',
        }),
        tileOf('companies', 'Different employers', s.companies),
        tileOf('searches', 'Opened from candidate search', s.searches, {
          help: 'Employers who found you in their search results and opened your profile from there.',
        }),
        tileOf('saved', 'Saved you for later', s.saved, {
          help: 'Employers who keep you in their saved candidates. We don’t say who.',
        }),
        tileOf('unlocked', 'Paid to see your contact', s.unlocked, {
          help: 'Employers who used a credit to see your phone and email. Those you applied to see them without one.',
        }),
        tileOf('resumes', 'Resume downloads', s.resumes, {
          help: 'Every download carries the company’s name and a reference, so it can be traced.',
        }),
        tileOf('requests', 'Requests to connect', s.requests, {
          help: 'Sent to anonymous profiles: an employer asks to see who you are.',
          href: '/candidate/connect-requests',
        }),
      ],
    },
    {
      kind: 'trend',
      key: 'views',
      title: 'Profile views over time',
      text: 'Views, and the different employers behind them.',
      wide: true,
      series: [lineOf('views', 'Views', s.views), lineOf('companies', 'Employers', s.companies)],
      empty: {
        text: 'No employer has opened your profile in this period. A complete profile and an application or two bring the first.',
        action: { label: 'Complete your profile', href: '/candidate/profile' },
      },
    },
  ];
}

async function latest(c: CandidateContext): Promise<Block> {
  const { views } = await profileViewService.getProfileViews(c.userId, 1, 30);
  // The company, never the person who looked; our own staff aren't employers
  const rows = views.filter((v) => v.viewer?.role === 'EMPLOYER').slice(0, 10);
  const teams = rows.length
    ? await prisma.$queryRaw<Array<{ userId: string; name: string; slug: string | null }>>`
        SELECT DISTINCT ON (x."userId") x."userId", k."companyName" AS "name",
               CASE WHEN k."publicSearchable" THEN k."slug" END AS "slug"
        FROM (
          SELECT o."userId", o."id" AS "companyId", 0 AS "rank" FROM "CompanyProfile" o
          UNION ALL
          SELECT m."userId", m."companyId", 1 FROM "EmployerTeamMember" m WHERE m."userId" IS NOT NULL
        ) x JOIN "CompanyProfile" k ON k."id" = x."companyId"
        WHERE x."userId" IN (${Prisma.join(rows.map((v) => v.viewerId ?? ''))})
        ORDER BY x."userId", x."rank"`
    : [];
  const byUser = new Map(teams.map((t) => [t.userId, t]));
  return {
    kind: 'table',
    key: 'latest',
    title: 'Who looked last',
    text: 'The company, never the person. One hiring confidentially isn’t named.',
    columns: [
      { key: 'company', label: 'Company' },
      { key: 'at', label: 'When', date: true },
    ],
    rows: rows.map((v) => {
      const team = v.viewerId ? byUser.get(v.viewerId) : undefined;
      return {
        company: v.viewer.companyProfile?.companyName ?? team?.name ?? 'An employer',
        href: team?.slug ? `/companies/${team.slug}` : null,
        at: v.createdAt.toISOString(),
      };
    }),
    empty: { text: 'No employer has opened your profile yet.' },
  };
}

async function industries(c: CandidateContext, p: Period): Promise<Block> {
  const rows = await prisma.$queryRaw<Array<{ label: string; value: number }>>`
    SELECT COALESCE(NULLIF(TRIM(w."industry"), ''), 'Industry not given') AS "label",
           COUNT(DISTINCT COALESCE(w."companyId", w."viewerId"))::int AS "value"
    FROM (${profileOpened(c, (at) => within(at, p))}) w
    GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 8`;
  return {
    kind: 'bars',
    key: 'industries',
    title: 'Which industries look at you',
    text: 'The employers who opened your profile in this period.',
    valueName: 'Employers',
    rows,
    empty: { text: 'Shows once employers have opened your profile.' },
  };
}

/** What makes a profile found, each done or not, with where to do it */
async function found(c: CandidateContext, p: Period): Promise<Block> {
  const [completeness, [more]] = await Promise.all([
    getProfileCompleteness(c.userId),
    prisma.$queryRaw<Array<{ idVerified: boolean; boosts: number | null }>>`
      SELECT EXISTS (SELECT 1 FROM "VerificationRequest" v
                     WHERE v."userId" = ${c.userId} AND v."type" = 'IDENTITY' AND v."status" = 'APPROVED') AS "idVerified",
             (SELECT SUM(r."allocated" + r."carriedForward" - r."consumed")::int
              FROM "EntitlementResource" r JOIN "Entitlement" e ON e."id" = r."entitlementId"
              WHERE e."userId" = ${c.userId} AND e."status" = 'ACTIVE' AND e."validUntil" > ${p.now}
                AND r."unit" = 'BOOST_DAYS') AS "boosts"`,
  ]);
  const items: Step[] = [];
  const say = (
    key: string,
    done: boolean,
    yes: string,
    no: string,
    text: string,
    action?: Step['action']
  ) =>
    items.push({
      key,
      tone: done ? 'good' : 'warning',
      title: done ? yes : no,
      text,
      ...(done || !action ? {} : { action }),
    });
  const settings = { label: 'Change it', href: '/candidate/settings' };

  say(
    'visible',
    c.visibility !== 'PRIVATE' && c.resumeSearchable,
    'Employers can find you',
    'Employers can’t find you',
    c.visibility === 'PRIVATE'
      ? 'Your profile is private: only employers you apply to see it.'
      : c.resumeSearchable
        ? 'Your profile shows in their candidate search.'
        : 'You turned candidate search off.',
    settings
  );
  const next = completeness?.nextSteps?.[0];
  say(
    'complete',
    c.completeness >= 100,
    'Your profile is complete',
    `Your profile is ${c.completeness}% complete`,
    c.completeness >= 100
      ? 'Every essential is there.'
      : (next?.why ?? 'Employers search by what is on it.'),
    next && {
      label: next.action,
      href: `/candidate/profile?section=${next.section}${next.focus ? `&focus=${next.focus}` : ''}`,
    }
  );
  say(
    'resume',
    c.hasResume,
    'You have a resume here',
    'No resume yet',
    c.hasResume
      ? 'Employers can filter for candidates with one.'
      : 'Employers often filter for candidates with one.',
    { label: 'Make one', href: '/candidate/resume-builder' }
  );
  say(
    'open',
    c.openToWork === 'ACTIVELY_LOOKING' || c.openToWork === 'OPEN_TO_OFFERS',
    'You’re marked open to work',
    'You aren’t marked open to work',
    'Employers filter by it when they need someone soon.',
    { label: 'Set it', href: '/candidate/profile?section=preferences' }
  );
  say(
    'verified',
    more.idVerified,
    'Your ID is verified',
    'Your ID isn’t verified',
    'Employers can ask for ID-verified candidates only.',
    { label: 'Verify it', href: '/candidate/verification' }
  );
  if (!c.mobileVerified) {
    say(
      'mobile',
      false,
      '',
      'Your mobile number isn’t verified',
      'A verified number carries a mark employers can filter by.',
      { label: 'Verify it', href: '/candidate/settings' }
    );
  }
  const boosted = Boolean(c.boostUntil && c.boostUntil > p.now);
  if (boosted || more.boosts) {
    items.push({
      key: 'boost',
      tone: boosted ? 'good' : 'neutral',
      title: boosted ? 'Your Profile Boost is on' : `${many(more.boosts ?? 0, 'boost day')} left`,
      text: boosted
        ? 'You rank higher in employers’ searches while it runs.'
        : 'A boost ranks you higher in employers’ searches for a day.',
      ...(boosted ? {} : { action: { label: 'Boost your profile', href: '/candidate' } }),
    });
  }
  return {
    kind: 'steps',
    key: 'found',
    title: 'What makes you easy to find',
    text: c.anonymous
      ? 'Your profile is anonymous: employers see a stand-in until you accept their request.'
      : 'What employers search and filter by.',
    items,
  };
}

export const VISIBILITY: Array<Part<CandidateContext>> = [
  { key: 'seen', title: 'What employers did with your profile', load: seen },
  { key: 'found', title: 'What makes you easy to find', load: found },
  { key: 'latest', title: 'Who looked last', load: latest },
  { key: 'industries', title: 'Which industries look at you', load: industries },
];
