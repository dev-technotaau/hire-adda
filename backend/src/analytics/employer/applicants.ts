/** Employer analytics, Applicants: how fast they are answered, how far they get, and who they are. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import type { JobPayFields } from '../../services/job-pay';
import { many, percentOf, plain, topRows, type Block } from '../blocks';
import { indiaTime, within } from '../measure';
import { EDUCATION, NOTICE, placeOf, stageName } from '../names';
import { rangeOfPay } from '../pay';
import type { Period } from '../period';
import { covers, recordsBegan } from '../records';
import {
  byMatchBand,
  MADE_BY_CANDIDATE,
  MADE_BY_EMPLOYER,
  MATCH_BANDS,
  reachedOf,
  timesOf,
} from '../pipeline';
import type { Part } from '../run';
import { COMPANYS, ofCompany, type EmployerReportContext } from './context';

type C = EmployerReportContext;
const received = (c: C, p: Period) =>
  Prisma.sql`${ofCompany(c)} AND ${MADE_BY_CANDIDATE} AND ${within(Prisma.sql`a."appliedAt"`, p)}`;

async function speed(c: C, p: Period): Promise<Block> {
  const earlier = p.before
    ? Prisma.sql`${ofCompany(c)} AND ${MADE_BY_CANDIDATE} AND a."appliedAt" >= ${p.before.from} AND a."appliedAt" < ${p.before.to}`
    : Prisma.sql`FALSE`;
  const [r, b, t, tb] = await Promise.all([
    reachedOf(COMPANYS, received(c, p)),
    reachedOf(COMPANYS, earlier),
    timesOf(COMPANYS, ofCompany(c), p.from, p.to),
    p.before ? timesOf(COMPANYS, ofCompany(c), p.before.from, p.before.to) : null,
  ]);
  const compared = p.before !== null;
  const looked = covers(p, await recordsBegan('looks'));
  return {
    kind: 'tiles',
    key: 'speed',
    title: 'How you answer applicants',
    text: 'Applications received in this period, and how fast your team moved.',
    wide: true,
    tiles: [
      {
        key: 'received',
        label: 'Received',
        value: r.sent,
        before: compared ? b.sent : null,
        good: 'up',
      },
      {
        key: 'seen',
        label: 'Looked at',
        value: percentOf(r.viewed, r.sent),
        before: looked ? percentOf(b.viewed, b.sent) : null,
        unit: 'percent',
        good: 'up',
        note: r.sent ? `${r.viewed} of ${r.sent}` : undefined,
      },
      {
        key: 'forward',
        label: 'Shortlisted or further',
        value: percentOf(r.shortlisted, r.sent),
        before: compared ? percentOf(b.shortlisted, b.sent) : null,
        unit: 'percent',
        note: r.sent ? `${r.shortlisted} of ${r.sent}` : undefined,
      },
      {
        key: 'hired',
        label: 'Hired',
        value: percentOf(r.hired, r.sent),
        before: compared ? percentOf(b.hired, b.sent) : null,
        unit: 'percent',
        note: r.sent ? `${r.hired} of ${r.sent}` : undefined,
      },
      {
        key: 'firstLook',
        label: 'Typical time to a first look',
        value: t.toFirstLook,
        before: looked ? (tb?.toFirstLook ?? null) : null,
        unit: 'hours',
        good: 'down',
        note: t.firstLooks ? many(t.firstLooks, 'application') : 'None opened in this period',
        help: 'The middle one: half your applicants were looked at sooner, half later.',
      },
      {
        key: 'toShortlist',
        label: 'Typical time to shortlist',
        value: t.toShortlist,
        before: tb?.toShortlist ?? null,
        unit: 'days',
        good: 'down',
        note: t.shortlists ? many(t.shortlists, 'applicant') : 'None shortlisted in this period',
      },
      {
        key: 'toHire',
        label: 'Typical time to hire',
        value: t.toHire,
        before: tb?.toHire ?? null,
        unit: 'days',
        good: 'down',
        note: t.hires ? many(t.hires, 'hire') : 'No hire in this period',
        help: 'From the application to the day you marked the person hired.',
      },
      {
        key: 'withdrawn',
        label: 'Withdrew themselves',
        value: r.withdrawn,
        before: compared ? b.withdrawn : null,
        good: 'down',
      },
    ],
  };
}

const MOVES = ['VIEWED', 'SHORTLISTED', 'SELECTED', 'OFFERED', 'HIRED', 'REJECTED'] as const;

async function pipeline(c: C, p: Period): Promise<Block[]> {
  const [now, moves] = await Promise.all([
    prisma.$queryRaw<Array<{ status: string; n: number }>>`
      SELECT a."status"::text AS "status", COUNT(*)::int AS "n"
      FROM ${COMPANYS} WHERE ${ofCompany(c)} AND j."status" = 'OPEN' GROUP BY 1`,
    prisma.$queryRaw<Array<{ status: string; n: number }>>`
      SELECT s."status"::text AS "status", COUNT(DISTINCT a."id")::int AS "n"
      FROM ${COMPANYS} JOIN "ApplicationStage" s ON s."applicationId" = a."id"
      WHERE ${ofCompany(c)} AND ${within(Prisma.sql`s."at"`, p)} GROUP BY 1`,
  ]);
  const of = (rows: typeof now, status: string) => rows.find((r) => r.status === status)?.n ?? 0;
  const moved = MOVES.map((s) => ({ label: stageName(s), value: of(moves, s) }));
  return [
    {
      kind: 'columns',
      key: 'moves',
      title: 'What your team did',
      text: 'Applicants moved to each stage in this period, whenever they applied.',
      valueName: 'Applicants',
      rows: moved.some((m) => m.value > 0) ? moved : [],
      empty: { text: 'No applicant was moved in this period.' },
    },
    {
      kind: 'split',
      key: 'now',
      title: 'Applicants of your open jobs now',
      text: 'By their stage today, whenever they applied.',
      valueName: 'Applicants',
      parts: ['APPLIED', ...MOVES, 'WITHDRAWN']
        .map((s) => ({
          key: s,
          label: s === 'APPLIED' ? 'Not looked at' : stageName(s),
          value: of(now, s),
        }))
        .filter((x) => x.value > 0),
      link: { label: 'Open applicants', href: '/employer/applications' },
      empty: { text: 'Your open jobs have no applicant yet.' },
    },
  ];
}

async function waiting(c: C, p: Period): Promise<Block> {
  const rows = await prisma.$queryRaw<
    Array<{ id: string; title: string; unseen: number; undecided: number; oldest: Date }>
  >`
    SELECT j."id", j."title", (COUNT(*) FILTER (WHERE a."status" = 'APPLIED'))::int AS "unseen",
           COUNT(*)::int AS "undecided", MIN(a."appliedAt") AS "oldest"
    FROM ${COMPANYS}
    WHERE ${ofCompany(c)} AND j."status" = 'OPEN' AND a."status" IN ('APPLIED', 'VIEWED')
    GROUP BY 1, 2 ORDER BY MIN(a."appliedAt") LIMIT 10`;
  return {
    kind: 'table',
    key: 'waiting',
    title: 'Jobs whose applicants wait the longest',
    text: 'Open jobs with people nobody has shortlisted or turned down yet.',
    columns: [
      { key: 'job', label: 'Job' },
      { key: 'undecided', label: 'Waiting', unit: 'count' },
      { key: 'unseen', label: 'Not looked at', unit: 'count' },
      { key: 'days', label: 'Oldest', unit: 'days' },
    ],
    rows: rows.map((r) => ({
      job: r.title,
      href: `/employer/jobs/${r.id}/applications`,
      undecided: r.undecided,
      unseen: r.unseen,
      days: Math.floor((p.now.getTime() - r.oldest.getTime()) / 86_400_000),
    })),
    empty: { text: 'Every applicant of your open jobs has an answer.' },
  };
}

async function matchBands(c: C): Promise<Block> {
  const rows = await byMatchBand(COMPANYS, Prisma.sql`${ofCompany(c)} AND ${MADE_BY_CANDIDATE}`);
  return {
    kind: 'table',
    key: 'bands',
    title: 'Do you pick the best matches?',
    text: 'All applications so far, by how well the person matched the job.',
    columns: [
      { key: 'band', label: 'Match out of 100' },
      { key: 'sent', label: 'Applicants', unit: 'count' },
      { key: 'viewed', label: 'Looked at', unit: 'percent' },
      { key: 'forward', label: 'Shortlisted', unit: 'percent' },
    ],
    rows: MATCH_BANDS.flatMap((b) => {
      const r = rows.find((x) => x.band === b.key);
      return r
        ? [
            {
              band: b.label,
              sent: r.sent,
              viewed: percentOf(r.viewed, r.sent),
              forward: percentOf(r.forward, r.sent),
            },
          ]
        : [];
    }),
    empty: { text: 'Shows once applicants have a match score.' },
  };
}

interface Applicant {
  id: string;
  years: number | null;
  city: string | null;
  notice: string | null;
  education: string | null;
  payMin: number | null;
  payMax: number | null;
  currency: string | null;
}

const YEARS: Array<[string, number, number]> = [
  ['Fresher', 0, 0.5],
  ['Up to 2 years', 0.5, 2],
  ['2 to 5 years', 2, 5],
  ['5 to 10 years', 5, 10],
  ['Over 10 years', 10, 100],
];

async function who(c: C, p: Period): Promise<Block[]> {
  const [people, jobs] = await Promise.all([
    prisma.$queryRaw<Applicant[]>`
      SELECT DISTINCT ON (q."id") q."id", q."experienceYears"::float8 AS "years",
             COALESCE(NULLIF(TRIM(q."city"), ''), q."currentLocation") AS "city",
             q."noticePeriod"::text AS "notice", q."highestEducationLevel"::text AS "education",
             q."expectedSalaryMin"::float8 AS "payMin", q."expectedSalaryMax"::float8 AS "payMax",
             q."salaryCurrency" AS "currency"
      FROM ${COMPANYS} JOIN "CandidateProfile" q ON q."id" = a."candidateId"
      WHERE ${received(c, p)} LIMIT 5000`,
    prisma.$queryRaw<JobPayFields[]>`
      SELECT j."salaryMin"::float8 AS "salaryMin", j."salaryMax"::float8 AS "salaryMax",
             j."salaryType"::text AS "salaryType", j."currency", j."salaryDisclosed",
             j."descriptionPayMin", j."descriptionPayMax"
      FROM "JobPost" j WHERE ${ofCompany(c)} AND j."id" IN (
        SELECT a."jobId" FROM "JobApplication" a WHERE ${within(Prisma.sql`a."appliedAt"`, p)}
      )`,
  ]);
  const total = people.length;
  const empty = { text: 'Shows who applies once applications arrive in this period.' };
  const tally = (of: (a: Applicant) => string | null) => {
    const by = new Map<string, number>();
    for (const a of people) {
      const v = of(a);
      if (v) by.set(v, (by.get(v) ?? 0) + 1);
    }
    return [...by].map(([label, value]) => ({ label, value }));
  };
  const blocks: Block[] = [
    {
      kind: 'columns',
      key: 'experience',
      title: 'Experience of applicants',
      text: 'Different people who applied in this period.',
      valueName: 'Applicants',
      rows: total
        ? YEARS.map(([label, from, to]) => ({
            label,
            value: people.filter((a) => (a.years ?? 0) >= from && (a.years ?? 0) < to).length,
          }))
        : [],
      empty,
    },
    {
      kind: 'bars',
      key: 'places',
      title: 'Where applicants live',
      valueName: 'Applicants',
      rows: topRows(
        tally((a) => a.city && placeOf(a.city)),
        8
      ),
      total,
      empty,
    },
    {
      kind: 'bars',
      key: 'notice',
      title: 'How soon they can join',
      text: 'Their notice period, as they state it.',
      valueName: 'Applicants',
      rows: topRows(
        tally((a) => a.notice && (NOTICE[a.notice] ?? plain(a.notice))),
        8
      ),
      total,
      empty,
    },
    {
      kind: 'bars',
      key: 'education',
      title: 'Their education',
      valueName: 'Applicants',
      rows: topRows(
        tally((a) => a.education && (EDUCATION[a.education] ?? plain(a.education))),
        8
      ),
      total,
      empty,
    },
  ];
  const wanted = rangeOfPay(
    people.map((a) => ({
      salaryMin: a.payMin,
      salaryMax: a.payMax,
      salaryType: 'ANNUAL',
      currency: a.currency,
    })),
    // Fewer, and it would say what one person asks for
    5
  );
  const offered = rangeOfPay(jobs);
  if (wanted) {
    blocks.push({
      kind: 'pay',
      key: 'pay',
      title: 'What they expect and what you offer',
      text: 'The middle half, in rupees a year.',
      wide: true,
      rows: [
        {
          key: 'wanted',
          label: 'Applicants expect',
          low: wanted.low,
          median: wanted.median,
          high: wanted.high,
          note: `${many(wanted.jobs, 'applicant')} who say so`,
        },
        ...(offered
          ? [
              {
                key: 'offered',
                label: 'Your jobs offer',
                low: offered.low,
                median: offered.median,
                high: offered.high,
                note: `${many(offered.jobs, 'job')} with pay`,
              },
            ]
          : []),
      ],
    });
  }
  return blocks;
}

/** The skills the company's open jobs ask for, and how many of the period's applicants list each */
async function skills(c: C, p: Period): Promise<Block> {
  const rows = await prisma.$queryRaw<
    Array<{ skill: string; jobs: number; have: number; people: number }>
  >`
    WITH asked AS (
      SELECT LOWER(TRIM(k."skill")) AS "key", (ARRAY_AGG(TRIM(k."skill")))[1] AS "skill",
             COUNT(DISTINCT j."id")::int AS "jobs"
      FROM "JobPost" j CROSS JOIN LATERAL unnest(j."skillsRequired") AS k("skill")
      WHERE ${ofCompany(c)} AND j."status" = 'OPEN' AND TRIM(k."skill") <> ''
      GROUP BY 1 ORDER BY 3 DESC, 1 LIMIT 10
    ),
    who AS MATERIALIZED (
      SELECT DISTINCT q."id", LOWER(TRIM(h."skill")) AS "key"
      FROM ${COMPANYS} JOIN "CandidateProfile" q ON q."id" = a."candidateId"
      LEFT JOIN LATERAL unnest(q."skills") AS h("skill") ON TRUE
      WHERE ${received(c, p)}
    )
    SELECT s."skill", s."jobs",
           (SELECT COUNT(*)::int FROM who w WHERE w."key" = s."key") AS "have",
           (SELECT COUNT(DISTINCT w."id")::int FROM who w) AS "people"
    FROM asked s ORDER BY s."jobs" DESC, s."skill"`;
  return {
    kind: 'table',
    key: 'skills',
    title: 'Skills your jobs ask for',
    text: 'In your open jobs, and how many of this period’s applicants list each.',
    columns: [
      { key: 'skill', label: 'Skill' },
      { key: 'jobs', label: 'Jobs', unit: 'count' },
      { key: 'have', label: 'Applicants who have it', unit: 'percent' },
    ],
    rows: rows.map((r) => ({
      skill: r.skill,
      jobs: r.jobs,
      have: percentOf(r.have, r.people),
    })),
    empty: { text: 'Your open jobs name no skill. Naming a few brings applicants who have them.' },
  };
}

async function origin(c: C, p: Period): Promise<Block> {
  const [row] = await prisma.$queryRaw<
    Array<{ applied: number; added: number; appliedHired: number; addedHired: number }>
  >`
    SELECT (COUNT(*) FILTER (WHERE ${MADE_BY_CANDIDATE}))::int AS "applied",
           (COUNT(*) FILTER (WHERE ${MADE_BY_EMPLOYER}))::int AS "added",
           (COUNT(*) FILTER (WHERE ${MADE_BY_CANDIDATE} AND a."status" = 'HIRED'))::int AS "appliedHired",
           (COUNT(*) FILTER (WHERE ${MADE_BY_EMPLOYER} AND a."status" = 'HIRED'))::int AS "addedHired"
    FROM ${COMPANYS} WHERE ${ofCompany(c)} AND ${within(Prisma.sql`a."appliedAt"`, p)}`;
  return {
    kind: 'table',
    key: 'origin',
    title: 'Applied, or found by you',
    text: 'People in your pipeline from this period, by who made the first step.',
    columns: [
      { key: 'how', label: 'How they came' },
      { key: 'people', label: 'People', unit: 'count' },
      { key: 'hired', label: 'Hired', unit: 'count' },
    ],
    rows:
      row.applied + row.added > 0
        ? [
            { how: 'They applied', people: row.applied, hired: row.appliedHired },
            {
              how: 'You added them from the CV database',
              people: row.added,
              hired: row.addedHired,
            },
          ]
        : [],
    empty: { text: 'Nobody joined your pipeline in this period.' },
  };
}

async function reasons(c: C, p: Period): Promise<Block> {
  const rows = await prisma.$queryRaw<Array<{ reason: string | null; n: number }>>`
    SELECT NULLIF(TRIM(a."rejectionReason"), '') AS "reason", COUNT(*)::int AS "n"
    FROM ${COMPANYS} JOIN LATERAL (
      SELECT MAX(s."at") AS "at" FROM "ApplicationStage" s
      WHERE s."applicationId" = a."id" AND s."status" = 'REJECTED'
    ) r ON TRUE
    WHERE ${ofCompany(c)} AND a."status" = 'REJECTED' AND ${within(Prisma.sql`r."at"`, p)}
    GROUP BY 1 ORDER BY 2 DESC LIMIT 8`;
  return {
    kind: 'bars',
    key: 'reasons',
    title: 'Why people were turned down',
    text: 'The reasons your team wrote. Applicants see the reason you give.',
    valueName: 'Applicants',
    rows: rows.map((r) => ({
      label: r.reason
        ? r.reason.length > 80
          ? `${r.reason.slice(0, 79)}…`
          : r.reason
        : 'No reason given',
      value: r.n,
    })),
    empty: { text: 'Nobody was turned down in this period.' },
  };
}

async function hours(c: C, p: Period): Promise<Block> {
  const cells = await prisma.$queryRaw<Array<{ dow: number; hour: number; value: number }>>`
    SELECT EXTRACT(ISODOW FROM ${indiaTime(Prisma.sql`a."appliedAt"`)})::int AS "dow",
           EXTRACT(HOUR FROM ${indiaTime(Prisma.sql`a."appliedAt"`)})::int AS "hour", COUNT(*)::int AS "value"
    FROM ${COMPANYS} WHERE ${received(c, p)} GROUP BY 1, 2`;
  return {
    kind: 'hours',
    key: 'hours',
    title: 'When applications come in',
    text: 'By day and hour, India time.',
    valueName: 'Applications',
    wide: true,
    cells,
    empty: { text: 'Shows once applications arrive in this period.' },
  };
}

export const APPLICANTS: Array<Part<C>> = [
  { key: 'speed', title: 'How you answer applicants', load: speed },
  { key: 'pipeline', title: 'What your team did', load: pipeline },
  { key: 'waiting', title: 'Jobs whose applicants wait the longest', load: waiting },
  { key: 'bands', title: 'Do you pick the best matches?', load: matchBands },
  { key: 'who', title: 'Who applies', load: who },
  { key: 'skills', title: 'Skills your jobs ask for', load: skills },
  { key: 'origin', title: 'Applied, or found by you', load: origin },
  { key: 'reasons', title: 'Why people were turned down', load: reasons },
  { key: 'hours', title: 'When applications come in', load: hours },
];
