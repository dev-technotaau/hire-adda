/** Candidate analytics, Applications: what became of them, how fast, and which do best. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { companyNameForCandidate } from '../../services/public-sanitiser';
import { many, percentOf, plain, topRows, type Block } from '../blocks';
import { indiaTime, within } from '../measure';
import { areaName, placeOf, stageName } from '../names';
import type { Period } from '../period';
import { covers, recordsBegan } from '../records';
import {
  byMatchBand,
  furthest,
  MADE_BY_CANDIDATE,
  MATCH_BANDS,
  reachedOf,
  timesOf,
} from '../pipeline';
import type { Part } from '../run';
import { elsewhere, OWN, own, type CandidateContext } from './context';

const DAY = 86_400_000;
const sentIn = (c: CandidateContext, p: Period) =>
  Prisma.sql`${own(c)} AND ${MADE_BY_CANDIDATE} AND ${within(Prisma.sql`a."appliedAt"`, p)}`;

async function results(c: CandidateContext, p: Period): Promise<Block[]> {
  const sentBefore = p.before
    ? Prisma.sql`${own(c)} AND ${MADE_BY_CANDIDATE} AND a."appliedAt" >= ${p.before.from} AND a."appliedAt" < ${p.before.to}`
    : Prisma.sql`FALSE`;
  const mine = Prisma.sql`${own(c)}`;
  const [r, b, t, tb, [now]] = await Promise.all([
    reachedOf(OWN, sentIn(c, p)),
    reachedOf(OWN, sentBefore),
    timesOf(OWN, mine, p.from, p.to),
    p.before ? timesOf(OWN, mine, p.before.from, p.before.to) : null,
    prisma.$queryRaw<Array<{ waiting: number; added: number; match: number | null }>>`
      SELECT (COUNT(*) FILTER (WHERE a."status" IN ('APPLIED', 'VIEWED') AND ${MADE_BY_CANDIDATE}))::int AS "waiting",
             (COUNT(*) FILTER (WHERE NOT ${MADE_BY_CANDIDATE} AND ${within(Prisma.sql`a."appliedAt"`, p)}))::int AS "added",
             (AVG(COALESCE(a."appliedMatchScore", a."matchScore"))
                FILTER (WHERE ${MADE_BY_CANDIDATE} AND ${within(Prisma.sql`a."appliedAt"`, p)}))::float8 AS "match"
      FROM ${OWN} WHERE ${own(c)}`,
  ]);
  const compared = p.before !== null;
  const looked = covers(p, await recordsBegan('looks'));
  return [
    {
      kind: 'tiles',
      key: 'results',
      title: 'What became of your applications',
      text: 'Applications you sent on Hire Adda in this period.',
      wide: true,
      tiles: [
        {
          key: 'sent',
          label: 'Sent',
          value: r.sent,
          before: compared ? b.sent : null,
          good: 'up',
        },
        {
          key: 'seen',
          label: 'Looked at by the employer',
          value: percentOf(r.viewed, r.sent),
          before: looked ? percentOf(b.viewed, b.sent) : null,
          unit: 'percent',
          good: 'up',
          note: r.sent ? `${r.viewed} of ${r.sent}` : 'None sent in this period',
        },
        {
          key: 'forward',
          label: 'Shortlisted or further',
          value: percentOf(r.shortlisted, r.sent),
          before: compared ? percentOf(b.shortlisted, b.sent) : null,
          unit: 'percent',
          good: 'up',
          note: r.sent ? `${r.shortlisted} of ${r.sent}` : undefined,
        },
        {
          key: 'firstLook',
          label: 'Typical wait for a first look',
          value: t.toFirstLook,
          before: looked ? (tb?.toFirstLook ?? null) : null,
          unit: 'hours',
          good: 'down',
          note: t.firstLooks
            ? `Half were opened sooner (${many(t.firstLooks, 'application')})`
            : 'None were opened in this period',
        },
        {
          key: 'waiting',
          label: 'Waiting for an answer now',
          value: now.waiting,
          note: 'Whenever you sent them',
          href: '/candidate/applications?tab=applied',
        },
        {
          key: 'match',
          label: 'Average match with those jobs',
          value: now.match,
          unit: 'score',
          note: now.match === null ? 'No application with a match score yet' : undefined,
          help: 'How well your profile matched each job on the day you applied, out of 100.',
        },
        {
          key: 'added',
          label: 'Jobs employers added you to',
          value: now.added,
          help: 'An employer found you in the candidate search and put you on its shortlist without you applying.',
        },
        {
          key: 'withdrawn',
          label: 'Withdrawn by you',
          value: r.withdrawn,
          before: compared ? b.withdrawn : null,
        },
      ],
    },
  ];
}

async function standing(c: CandidateContext, p: Period): Promise<Block> {
  const rows = await prisma.$queryRaw<Array<{ status: string; n: number }>>`
    SELECT a."status"::text AS "status", COUNT(*)::int AS "n"
    FROM ${OWN} WHERE ${sentIn(c, p)} GROUP BY 1 ORDER BY 2 DESC`;
  return {
    kind: 'split',
    key: 'standing',
    title: 'Where they stand now',
    text: 'Applications you sent in this period, by their stage today.',
    valueName: 'Applications',
    parts: rows.map((r) => ({ key: r.status, label: stageName(r.status), value: r.n })),
    empty: {
      text: 'No applications on Hire Adda in this period.',
      action: { label: 'Find jobs', href: '/candidate/jobs' },
    },
  };
}

async function matchBands(c: CandidateContext): Promise<Block> {
  // Over everything they have sent: one period rarely has enough to tell
  const rows = await byMatchBand(OWN, Prisma.sql`${own(c)} AND ${MADE_BY_CANDIDATE}`);
  return {
    kind: 'table',
    key: 'bands',
    title: 'Do better matches do better?',
    text: 'All your applications so far, by how well you matched the job.',
    columns: [
      { key: 'band', label: 'Match out of 100' },
      { key: 'sent', label: 'Sent', unit: 'count' },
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
    empty: { text: 'Shows once your applications have a match score.' },
  };
}

interface JobRow {
  id: string;
  title: string;
  isConfidential: boolean;
  companyName: string;
  status: string;
  at: Date;
}

async function waitingLongest(c: CandidateContext, p: Period): Promise<Block> {
  const rows = await prisma.$queryRaw<JobRow[]>`
    SELECT a."id", j."title", j."isConfidential", k."companyName", a."status"::text AS "status",
           a."appliedAt" AS "at"
    FROM ${OWN} JOIN "JobPost" j ON j."id" = a."jobId" JOIN "CompanyProfile" k ON k."id" = j."companyId"
    WHERE ${own(c)} AND ${MADE_BY_CANDIDATE}
      AND a."status" NOT IN ('REJECTED', 'WITHDRAWN', 'HIRED')
    ORDER BY a."appliedAt" LIMIT 10`;
  return {
    kind: 'table',
    key: 'waiting',
    title: 'Open the longest',
    text: 'Applications without a final answer, the oldest first.',
    link: { label: 'All applications', href: '/candidate/applications' },
    columns: [
      { key: 'job', label: 'Job' },
      { key: 'company', label: 'Company' },
      { key: 'stage', label: 'Stage', pill: true },
      { key: 'at', label: 'Applied', date: true },
      { key: 'days', label: 'Waiting', unit: 'days' },
    ],
    rows: rows.map((r) => ({
      job: r.title,
      href: `/candidate/applications/${r.id}`,
      company: companyNameForCandidate({
        isConfidential: r.isConfidential,
        company: { companyName: r.companyName },
      }),
      stage: stageName(r.status),
      stageTone: r.status === 'APPLIED' ? 'neutral' : 'good',
      at: r.at.toISOString(),
      days: Math.floor((p.now.getTime() - r.at.getTime()) / DAY),
    })),
    empty: { text: 'No application of yours is waiting for an answer.' },
  };
}

async function onEmployersSites(c: CandidateContext, p: Period): Promise<Block> {
  const rows = await prisma.$queryRaw<
    Array<Omit<JobRow, 'status'> & { status: string; answer: string | null }>
  >`
    SELECT j."id", j."title", j."isConfidential", k."companyName", j."status"::text AS "status",
           e."at", e."answer"
    FROM ${elsewhere(c)} JOIN "JobPost" j ON j."id" = e."jobPostId"
    JOIN "CompanyProfile" k ON k."id" = j."companyId"
    WHERE ${within(Prisma.sql`e."at"`, p)}
    ORDER BY e."at" DESC LIMIT 10`;
  return {
    kind: 'table',
    key: 'elsewhere',
    title: 'Applied on employers’ own sites',
    text: 'Jobs whose own site you went to from Hire Adda. We only know what you tell us about them.',
    link: { label: 'Tell us about them', href: '/candidate/applications?tab=elsewhere' },
    columns: [
      { key: 'job', label: 'Job' },
      { key: 'company', label: 'Company' },
      { key: 'answer', label: 'You said', pill: true },
      { key: 'open', label: 'Job now', pill: true },
      { key: 'at', label: 'Went there', date: true },
    ],
    rows: rows.map((r) => ({
      job: r.title,
      href: `/candidate/jobs/${r.id}`,
      company: companyNameForCandidate({
        isConfidential: r.isConfidential,
        company: { companyName: r.companyName },
      }),
      answer:
        r.answer === 'APPLIED'
          ? 'Applied'
          : r.answer === 'NOT_APPLIED'
            ? 'Didn’t apply'
            : 'Nothing yet',
      answerTone: r.answer === 'APPLIED' ? 'good' : r.answer === null ? 'warning' : 'neutral',
      open: r.status === 'OPEN' ? 'Open' : 'Closed',
      openTone: r.status === 'OPEN' ? 'good' : 'neutral',
      at: r.at.toISOString(),
    })),
    empty: { text: 'You didn’t go to an employer’s own site from here in this period.' },
  };
}

/** The jobs applied to, here and on employers' sites, in the period */
const appliedJobs = (c: CandidateContext, p: Period) => Prisma.sql`(
  SELECT a."jobId", a."appliedAt" AS "at" FROM ${OWN} WHERE ${sentIn(c, p)}
  UNION ALL
  SELECT e."jobPostId", e."at" FROM ${elsewhere(c)}
  WHERE e."answer" IS DISTINCT FROM 'NOT_APPLIED' AND ${within(Prisma.sql`e."at"`, p)}
) x`;

async function where(c: CandidateContext, p: Period): Promise<Block[]> {
  const jobs = await prisma.$queryRaw<
    Array<{ location: string; workMode: string | null; type: string; level: string | null }>
  >`
    SELECT j."location", j."workMode"::text AS "workMode", j."type"::text AS "type",
           j."experienceLevel"::text AS "level"
    FROM ${appliedJobs(c, p)} JOIN "JobPost" j ON j."id" = x."jobId"`;
  const tally = (values: Array<string | null>) => {
    const by = new Map<string, number>();
    for (const v of values) if (v) by.set(v, (by.get(v) ?? 0) + 1);
    return topRows(
      [...by].map(([label, value]) => ({ label, value })),
      8
    );
  };
  const empty = { text: 'Shows the places and kinds of jobs once you have applied to some.' };
  return [
    {
      kind: 'bars',
      key: 'places',
      title: 'Where you apply',
      text: 'The places of the jobs you applied to, here and on employers’ sites.',
      valueName: 'Applications',
      rows: tally(jobs.map((j) => placeOf(j.location))),
      total: jobs.length,
      empty,
    },
    {
      kind: 'bars',
      key: 'kinds',
      title: 'Kinds of jobs you apply to',
      text: 'Work mode and level, as the jobs state them.',
      valueName: 'Applications',
      rows: topRows(
        [
          ...tally(jobs.map((j) => j.workMode && plain(j.workMode))),
          ...tally(jobs.map((j) => j.level && `${plain(j.level)} level`)),
        ],
        8
      ),
      total: jobs.length,
      empty,
    },
  ];
}

async function whenYouApply(c: CandidateContext, p: Period): Promise<Block> {
  const cells = await prisma.$queryRaw<Array<{ dow: number; hour: number; value: number }>>`
    SELECT EXTRACT(ISODOW FROM ${indiaTime(Prisma.sql`x."at"`)})::int AS "dow",
           EXTRACT(HOUR FROM ${indiaTime(Prisma.sql`x."at"`)})::int AS "hour", COUNT(*)::int AS "value"
    FROM ${appliedJobs(c, p)} GROUP BY 1, 2`;
  return {
    kind: 'hours',
    key: 'when',
    title: 'When you apply',
    text: 'Day and hour, India time, here and on employers’ sites.',
    valueName: 'Applications',
    wide: true,
    cells,
    empty: { text: 'Shows once you have applied to a job in this period.' },
  };
}

async function bestResults(c: CandidateContext): Promise<Block> {
  const rows = await prisma.$queryRaw<
    Array<{ area: string | null; sent: number; forward: number }>
  >`
    SELECT j."functionalArea"::text AS "area", COUNT(*)::int AS "sent",
           (COUNT(*) FILTER (WHERE f."rank" >= 2))::int AS "forward"
    FROM (${furthest(OWN, Prisma.sql`${own(c)} AND ${MADE_BY_CANDIDATE}`)}) f
    JOIN "JobPost" j ON j."id" = f."jobId"
    GROUP BY 1 ORDER BY 3 DESC, 2 DESC LIMIT 6`;
  return {
    kind: 'table',
    key: 'areas',
    title: 'Which kind of work answers you',
    text: 'All your applications so far, by the job’s area.',
    columns: [
      { key: 'area', label: 'Area' },
      { key: 'sent', label: 'Sent', unit: 'count' },
      { key: 'forward', label: 'Shortlisted', unit: 'percent' },
    ],
    rows: rows.map((r) => ({
      area: r.area ? areaName(r.area) : 'Not stated',
      sent: r.sent,
      forward: percentOf(r.forward, r.sent),
    })),
    empty: { text: 'Shows once you have applied on Hire Adda.' },
  };
}

export const APPLICATIONS: Array<Part<CandidateContext>> = [
  { key: 'results', title: 'What became of your applications', load: results },
  { key: 'standing', title: 'Where they stand now', load: standing },
  { key: 'bands', title: 'Do better matches do better?', load: matchBands },
  { key: 'waiting', title: 'Open the longest', load: waitingLongest },
  { key: 'elsewhere', title: 'Applied on employers’ own sites', load: onEmployersSites },
  { key: 'where', title: 'Where you apply', load: where },
  { key: 'areas', title: 'Which kind of work answers you', load: bestResults },
  { key: 'when', title: 'When you apply', load: whenYouApply },
];
