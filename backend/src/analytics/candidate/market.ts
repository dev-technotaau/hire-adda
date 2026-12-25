/** Candidate analytics, Your market: the jobs that fit, what they ask for and what they pay. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import type { JobPayFields } from '../../services/job-pay';
import { payInsights, type PayRange as Benchmark } from '../../services/pay-insights.service';
import { stageInsights } from '../../services/stage-insights.service';
import { many, topRows, type Block, type PayRow } from '../blocks';
import { within } from '../measure';
import { areaName, placeOf } from '../names';
import { rangeOfPay } from '../pay';
import type { Period } from '../period';
import type { Part } from '../run';
import { elsewhere, OWN, own, type CandidateContext } from './context';

const inIndia = (n: number) => n.toLocaleString('en-IN');

async function fits(c: CandidateContext): Promise<Block[]> {
  const s = await stageInsights(c.userId);
  if (!s) return [];
  const role = s.role ? `${s.role} jobs` : 'jobs at your level';
  const blocks: Block[] = [];
  const counts: Array<{ key: string; label: string; value: number | null; help?: string }> = [
    {
      key: 'level',
      label: s.stage === 'FRESHER' ? 'Jobs open to freshers' : 'Jobs at your level',
      value: s.stage === 'FRESHER' ? s.counts.fresherFriendly : s.counts.atLevel,
      help: 'Open now, in any role.',
    },
    {
      key: 'notice',
      label: 'Take your notice period',
      value: s.counts.noticeMine,
    },
    {
      key: 'degree',
      label: 'Open to your degree or batch',
      value: s.counts.openToMe,
    },
    {
      key: 'returners',
      label: 'Welcome a career break',
      value: s.counts.returners,
    },
  ];
  const shown = counts.filter((x) => x.value !== null);
  if (shown.length) {
    blocks.push({
      kind: 'tiles',
      key: 'open',
      title: 'Jobs open to you now',
      text: 'Counted over every open job on Hire Adda, not only this period.',
      wide: true,
      tiles: shown.map((x) => ({ ...x, href: '/candidate/jobs' })),
    });
  }
  blocks.push({
    kind: 'bars',
    key: 'skills',
    title: 'Skills employers ask for',
    text: s.skills
      ? `From ${inIndia(s.skills.jobs)} open ${s.skills.roleMatched ? role : 'jobs at your level'}: the share that asks for each.`
      : 'From open jobs in your role.',
    unit: 'percent',
    valueName: 'Share of jobs',
    rows: (s.skills?.top ?? []).map((k) => ({
      label: k.name,
      value: k.share,
      mark: k.have ? 'have' : 'missing',
    })),
    link: { label: 'Edit your skills', href: '/candidate/profile?section=skills' },
    empty: {
      text: 'Add the role you want to your profile, and the skills its jobs ask for show here.',
      action: { label: 'Add it', href: '/candidate/profile?section=preferences' },
    },
  });
  if (s.companies) {
    blocks.push({
      kind: 'bars',
      key: 'companies',
      title: `Companies hiring freshers in ${s.city ?? 'your city'}`,
      text: 'By their open jobs for freshers.',
      valueName: 'Open jobs',
      rows: s.companies.list.map((k) => ({
        label: k.name,
        value: k.openings,
        note: k.following ? 'You follow it' : undefined,
        href: k.slug ? `/companies/${k.slug}` : undefined,
      })),
      empty: { text: 'No company with fresher jobs near you right now.' },
    });
  }
  return blocks;
}

async function matches(c: CandidateContext, p: Period): Promise<Block[]> {
  const [bands, jobs] = await Promise.all([
    prisma.$queryRaw<Array<{ band: number; n: number }>>`
      SELECT LEAST(FLOOR(m."matchScore" * 10), 9)::int AS "band", COUNT(*)::int AS "n"
      FROM "JobCandidateMatch" m
      WHERE m."candidateId" = ${c.userId} AND m."matchScore" IS NOT NULL
        AND ${within(Prisma.sql`m."createdAt"`, p)}
      GROUP BY 1`,
    prisma.$queryRaw<Array<{ location: string; workMode: string | null }>>`
      SELECT j."location", j."workMode"::text AS "workMode"
      FROM "JobCandidateMatch" m JOIN "JobPost" j ON j."id" = m."jobId"
      WHERE m."candidateId" = ${c.userId} AND m."matchScore" >= 0.6
        AND ${within(Prisma.sql`m."createdAt"`, p)}
      LIMIT 1000`,
  ]);
  const of = (from: number, to: number) =>
    bands.filter((b) => b.band >= from && b.band < to).reduce((s, b) => s + b.n, 0);
  const places = new Map<string, number>();
  for (const j of jobs) {
    const name = placeOf(j.location);
    places.set(name, (places.get(name) ?? 0) + 1);
  }
  const empty = {
    text: 'No new match in this period. More skills and more places on your profile bring more.',
    action: { label: 'See all your matches', href: '/candidate/recommendations' },
  };
  return [
    {
      kind: 'columns',
      key: 'bands',
      title: 'How well new jobs matched you',
      text: 'Jobs found for you in this period, by match out of 100.',
      valueName: 'Jobs',
      rows: bands.length
        ? [
            { label: 'Under 50', value: of(0, 5) },
            { label: '50 to 59', value: of(5, 6) },
            { label: '60 to 69', value: of(6, 7) },
            { label: '70 to 79', value: of(7, 8) },
            { label: '80 and over', value: of(8, 10) },
          ]
        : [],
      link: { label: 'Your matches', href: '/candidate/recommendations' },
      empty,
    },
    {
      kind: 'bars',
      key: 'places',
      title: 'Where your matches are',
      text: 'Jobs that match you at 60 or more, by place.',
      valueName: 'Jobs',
      rows: topRows(
        [...places].map(([label, value]) => ({ label, value })),
        8
      ),
      total: jobs.length,
      empty,
    },
  ];
}

/** Rupees a year they expect or earn, as far as it can be compared */
async function theirPay(c: CandidateContext) {
  const [row] = await prisma.$queryRaw<
    Array<{ min: number | null; max: number | null; currency: string }>
  >`
    SELECT "expectedSalaryMin"::float8 AS "min", "expectedSalaryMax"::float8 AS "max",
           "salaryCurrency" AS "currency"
    FROM "CandidateProfile" WHERE "userId" = ${c.userId}`;
  if (!row || (row.currency ?? 'INR').toUpperCase() !== 'INR') return null;
  const low = row.min ?? row.max;
  const high = row.max ?? row.min;
  return low && high && low > 0 ? { low, high } : null;
}

async function pay(c: CandidateContext, p: Period): Promise<Block[]> {
  const [market, expected, applied] = await Promise.all([
    payInsights(c.userId),
    theirPay(c),
    prisma.$queryRaw<JobPayFields[]>`
      SELECT j."salaryMin"::float8 AS "salaryMin", j."salaryMax"::float8 AS "salaryMax",
             j."salaryType"::text AS "salaryType", j."currency", j."salaryDisclosed",
             j."descriptionPayMin", j."descriptionPayMax"
      FROM "JobPost" j WHERE j."type"::text <> 'INTERNSHIP' AND j."id" IN (
        SELECT a."jobId" FROM ${OWN} WHERE ${own(c)} AND ${within(Prisma.sql`a."appliedAt"`, p)}
        UNION
        SELECT e."jobPostId" FROM ${elsewhere(c)}
        WHERE e."answer" IS DISTINCT FROM 'NOT_APPLIED' AND ${within(Prisma.sql`e."at"`, p)}
      )`,
  ]);
  const rows: PayRow[] = [];
  const mine = expected && { label: 'You expect', low: expected.low, high: expected.high };
  const mineApplied = rangeOfPay(applied);
  if (mineApplied) {
    rows.push({
      key: 'applied',
      label: 'Jobs you applied to',
      low: mineApplied.low,
      median: mineApplied.median,
      high: mineApplied.high,
      ...(mine ? { mark: mine } : {}),
      note: `${many(mineApplied.jobs, 'job')} that ${mineApplied.jobs === 1 ? 'states its' : 'state their'} pay`,
    });
  }
  const range = (key: string, label: string, r: Benchmark, own = false): PayRow => ({
    key,
    label,
    low: r.low,
    median: r.median,
    high: r.high,
    note: `From ${many(r.jobs, 'open job')}`,
    ...(own && market?.premium?.position
      ? {
          mark: {
            label: market.premium.position.basis === 'CURRENT' ? 'Your pay now' : 'You expect',
            low: market.premium.position.pay,
          },
        }
      : {}),
  });
  if (market?.benchmark) {
    const b = market.benchmark;
    const what =
      b.scope === 'AREA_LEVEL' ? areaName(b.area ?? 'Your area') : (market.role ?? 'Your role');
    rows.push(
      range(
        'market',
        `${what}, ${market.level}${b.scope === 'ROLE_LEVEL_CITY' && market.city ? ` in ${market.city}` : ' across India'}`,
        b,
        true
      )
    );
  }
  for (const r of market?.premium?.byPlace ?? []) {
    // The benchmark itself is one of these places
    if (
      market?.benchmark &&
      r.median === market.benchmark.median &&
      r.jobs === market.benchmark.jobs
    ) {
      continue;
    }
    rows.push(range(`place-${r.place}`, r.place, r, true));
  }
  const sizes = market?.premium?.bySize ?? [];
  const blocks: Block[] = [
    {
      kind: 'pay',
      key: 'pay',
      title: 'Pay',
      text: 'The middle half of what jobs pay a year: a quarter pay less than the bar, a quarter more.',
      wide: true,
      rows,
      ...(market?.enabled && !market.premium
        ? {
            link: {
              label: 'Pay by city and company size, with Premium',
              href: '/pricing/candidate',
            },
          }
        : {}),
      empty: {
        text: 'Add your role to your profile to see what it pays, or apply to jobs that state their pay.',
        action: { label: 'Add your role', href: '/candidate/profile?section=preferences' },
      },
    },
  ];
  if (sizes.length) {
    blocks.push({
      kind: 'pay',
      key: 'sizes',
      title: 'Pay by company size',
      text: `${market?.role ?? 'Your role'}, ${market?.level ?? ''} jobs across India.`,
      wide: true,
      rows: sizes.map((s) => range(`size-${s.size}`, `${s.size} people`, s)),
    });
  }
  return blocks;
}

/** What people who applied to the same jobs number: how crowded the choice is */
async function competition(c: CandidateContext, p: Period): Promise<Block> {
  const rows = await prisma.$queryRaw<
    Array<{ id: string; title: string; others: number; score: number | null }>
  >`
    SELECT j."id", j."title", (COUNT(o."id"))::int AS "others", a."matchScore" AS "score"
    FROM ${OWN} JOIN "JobPost" j ON j."id" = a."jobId"
    LEFT JOIN "JobApplication" o ON o."jobId" = a."jobId" AND o."id" <> a."id" AND o."status" <> 'WITHDRAWN'
    WHERE ${own(c)} AND ${within(Prisma.sql`a."appliedAt"`, p)}
    GROUP BY j."id", j."title", a."matchScore", a."appliedAt"
    ORDER BY a."appliedAt" DESC LIMIT 10`;
  // How many applied is only ever told as a band, on the job page too
  const band = (n: number) =>
    n === 0 ? 'You are the first' : n < 10 ? 'Under 10' : n < 50 ? '10 to 50' : 'Over 50';
  return {
    kind: 'table',
    key: 'competition',
    title: 'How crowded your choices are',
    text: 'Other people who applied on Hire Adda to the same jobs.',
    columns: [
      { key: 'job', label: 'Job' },
      { key: 'others', label: 'Others applied' },
      { key: 'score', label: 'Your match', unit: 'score' },
    ],
    rows: rows.map((r) => ({
      job: r.title,
      href: `/candidate/jobs/${r.id}`,
      others: band(r.others),
      score: r.score,
    })),
    empty: { text: 'Shows for jobs you applied to on Hire Adda in this period.' },
  };
}

export const MARKET: Array<Part<CandidateContext>> = [
  { key: 'fits', title: 'Jobs open to you now', load: fits },
  { key: 'pay', title: 'Pay', load: pay },
  { key: 'matches', title: 'How well new jobs matched you', load: matches },
  { key: 'competition', title: 'How crowded your choices are', load: competition },
];
