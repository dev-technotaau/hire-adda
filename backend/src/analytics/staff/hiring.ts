/** Staff analytics, Applications: here and on employers' own sites, how fast they are answered and what follows. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { lineOf, many, percentOf, plain, tileOf, type Block } from '../blocks';
import { inEither, measure, nowAndBefore, weekHour, within, type Counted } from '../measure';
import { areaName, stageName } from '../names';
import type { Period } from '../period';
import { onRecord, recordsBegan } from '../records';
import {
  byMatchBand,
  funnelBlock,
  MADE_BY_CANDIDATE,
  MADE_BY_EMPLOYER,
  MATCH_BANDS,
  reachedOf,
  timesOf,
} from '../pipeline';
import type { Part } from '../run';
import { KEEP, namedRows, totalOf, type StaffContext } from './context';

const can = (c: StaffContext) => c.can('analytics.applications');
const ALL = Prisma.sql`"JobApplication" a`;
const sent = (p: Period) =>
  Prisma.sql`${MADE_BY_CANDIDATE} AND ${within(Prisma.sql`a."appliedAt"`, p)}`;

async function flow(_c: StaffContext, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const [leadsBegan, t, tb, r, [now]] = await Promise.all([
    recordsBegan('leads'),
    timesOf(ALL, Prisma.sql`TRUE`, p.from, p.to),
    p.before ? timesOf(ALL, Prisma.sql`TRUE`, p.before.from, p.before.to) : null,
    reachedOf(ALL, sent(p)),
    prisma.$queryRaw<Array<{ waiting: number }>>`
      SELECT COUNT(*)::int AS "waiting" FROM "JobApplication" a JOIN "JobPost" j ON j."id" = a."jobId"
      WHERE a."status" = 'APPLIED' AND j."status" = 'OPEN'`,
  ]);
  const [here, went] = await Promise.all([
    measure(
      ['here', 'added'] as const,
      Prisma.sql`
        SELECT CASE WHEN ${MADE_BY_EMPLOYER} THEN 'added' ELSE 'here' END AS "kind", a."appliedAt" AS "at", 1 AS "n"
        FROM ${ALL} WHERE ${during(Prisma.sql`a."appliedAt"`)}`,
      p
    ),
    measure(
      ['went'] as const,
      Prisma.sql`SELECT 'went'::text AS "kind", l."firstAt" AS "at", 1 AS "n" FROM "ExternalApplyLead" l
        WHERE ${during(Prisma.sql`l."firstAt"`)}`,
      p,
      { recordsSince: leadsBegan }
    ),
  ]);
  return [
    {
      kind: 'tiles',
      key: 'flow',
      title: 'Applications',
      wide: true,
      link: { label: 'All applications', href: '/admin/applications' },
      tiles: [
        tileOf('here', 'Sent on Hire Adda', here.here),
        tileOf('went', 'Went to apply on employers’ sites', went.went, {
          help: 'People who left their name and email, then went on to the employer’s own site. Once for each job.',
          href: '/super-admin/external-jobs/applicants',
        }),
        tileOf('added', 'Added by employers', here.added, {
          help: 'People an employer shortlisted from the CV database without them applying.',
        }),
        {
          key: 'seen',
          label: 'Looked at by the employer',
          value: percentOf(r.viewed, r.sent),
          unit: 'percent',
          note: r.sent
            ? `${r.viewed} of ${r.sent} sent in this period`
            : 'None sent in this period',
        },
        {
          key: 'firstLook',
          label: 'Typical time to a first look',
          value: t.toFirstLook,
          before: tb?.toFirstLook ?? null,
          unit: 'hours',
          good: 'down',
          note: t.firstLooks ? many(t.firstLooks, 'application') : 'None opened in this period',
        },
        {
          key: 'toHire',
          label: 'Typical time to hire',
          value: t.toHire,
          before: tb?.toHire ?? null,
          unit: 'days',
          good: 'down',
          note: t.hires ? many(t.hires, 'hire') : 'No hire in this period',
        },
        {
          key: 'waiting',
          label: 'Not looked at, now',
          value: now.waiting,
          note: 'For jobs still open',
        },
        {
          key: 'withdrawn',
          label: 'Withdrawn',
          value: r.withdrawn,
        },
      ],
    },
    {
      kind: 'trend',
      key: 'over',
      title: 'Applying over time',
      wide: true,
      series: [
        lineOf('went', 'On employers’ sites', went.went),
        lineOf('here', 'On Hire Adda', here.here),
      ],
      empty: { text: 'Nobody applied in this period.' },
    },
  ];
}

async function pipeline(_c: StaffContext, p: Period): Promise<Block[]> {
  const [r, bands, statuses] = await Promise.all([
    reachedOf(ALL, sent(p)),
    byMatchBand(ALL, MADE_BY_CANDIDATE),
    prisma.$queryRaw<Array<{ status: string; n: number }>>`
      SELECT a."status"::text AS "status", COUNT(*)::int AS "n" FROM ${ALL} GROUP BY 1 ORDER BY 2 DESC`,
  ]);
  return [
    funnelBlock(r, {
      key: 'funnel',
      title: 'From applying to a hire',
      text: 'Applications sent on Hire Adda in this period: how far each has got by now.',
      empty: { text: 'No application was sent on Hire Adda in this period.' },
    }),
    {
      kind: 'split',
      key: 'now',
      title: 'Every application by its stage today',
      valueName: 'Applications',
      parts: statuses.map((s) => ({ key: s.status, label: stageName(s.status), value: s.n })),
      empty: { text: 'No application yet.' },
    },
    {
      kind: 'table',
      key: 'bands',
      title: 'Do better matches do better?',
      text: 'All applications so far, by the match score.',
      columns: [
        { key: 'band', label: 'Match out of 100' },
        { key: 'sent', label: 'Applications', unit: 'count' },
        { key: 'viewed', label: 'Looked at', unit: 'percent' },
        { key: 'forward', label: 'Shortlisted', unit: 'percent' },
      ],
      rows: MATCH_BANDS.flatMap((b) => {
        const x = bands.find((row) => row.band === b.key);
        return x
          ? [
              {
                band: b.label,
                sent: x.sent,
                viewed: percentOf(x.viewed, x.sent),
                forward: percentOf(x.forward, x.sent),
              },
            ]
          : [];
      }),
      empty: { text: 'No application has a match score yet.' },
    },
  ];
}

/** Where the Apply button was (ingest/outbound.ts), in the words of the Applicants page */
const PRESSED: Record<string, string> = {
  card: 'Job card',
  detail: 'Job page',
  recommendation: 'Recommendations',
  company_page: 'Company page',
  alert_email: 'Job alert email',
  digest: 'Digest email',
  compare: 'Compare',
  saved: 'Saved jobs',
  other: 'Other',
};

/** Everyone who went to apply on an employer's own site: from where, to where, for what */
async function elsewhere(_c: StaffContext, asked: Period): Promise<Block[]> {
  const p = await onRecord(asked, 'leads');
  const at = Prisma.sql`l."firstAt"`;
  const from = Prisma.sql`"ExternalApplyLead" l JOIN "JobPost" j ON j."id" = l."jobPostId"`;
  const group = (label: Prisma.Sql, more: Prisma.Sql = Prisma.empty) => prisma.$queryRaw<Counted[]>`
    SELECT ${label} AS "label", ${nowAndBefore(at, p)}
    FROM ${from} ${more} WHERE ${inEither(at, p)} GROUP BY 1 ORDER BY 2 DESC LIMIT 30`;
  const [companies, areas, surfaces, kinds, answers] = await Promise.all([
    group(
      Prisma.sql`k."companyName"`,
      Prisma.sql`JOIN "CompanyProfile" k ON k."id" = j."companyId"`
    ),
    group(Prisma.sql`j."functionalArea"::text`),
    group(Prisma.sql`l."surface"`),
    group(Prisma.sql`l."kind"`),
    prisma.$queryRaw<Counted[]>`
      SELECT m."status"::text AS "label", COUNT(*)::int AS "value", NULL::int AS "before"
      FROM "ExternalApplication" m WHERE ${within(Prisma.sql`m."firstClickAt"`, p)} GROUP BY 1`,
  ]);
  const empty = { text: 'Nobody went to an employer’s own site in this period.' };
  const said = namedRows(
    answers,
    (x) =>
      x === 'APPLIED' ? 'Applied' : x === 'NOT_APPLIED' ? 'Didn’t apply' : 'Not answered yet',
    3
  );
  return [
    {
      kind: 'bars',
      key: 'companies',
      title: 'Companies people go to apply at',
      valueName: 'People',
      rows: namedRows(companies),
      empty,
    },
    {
      kind: 'bars',
      key: 'areas',
      title: 'Kind of work they apply for',
      valueName: 'People',
      rows: namedRows(areas, areaName, 10, 'Not stated'),
      empty,
    },
    {
      kind: 'bars',
      key: 'surfaces',
      title: 'Where they pressed Apply',
      text: `${totalOf(namedRows(kinds)).toLocaleString('en-IN')} in all, ${(
        kinds.find((k) => k.label === 'CANDIDATE')?.value ?? 0
      ).toLocaleString('en-IN')} of them signed in.`,
      valueName: 'People',
      rows: namedRows(surfaces, (x) => PRESSED[x] ?? plain(x), 8),
      empty,
    },
    {
      kind: 'split',
      key: 'answers',
      title: '“Did you apply?”',
      text: 'What signed-in candidates told us afterwards.',
      valueName: 'Jobs',
      parts: said.map((r) => ({ key: r.label, label: r.label, value: r.value })),
      empty: { text: 'No signed-in candidate went to an employer’s site in this period.' },
    },
  ];
}

async function hours(_c: StaffContext, p: Period): Promise<Block> {
  const cells = await prisma.$queryRaw<Array<{ dow: number; hour: number; value: number }>>`
    SELECT ${weekHour(Prisma.sql`x."at"`)}, COUNT(*)::int AS "value"
    FROM (
      SELECT a."appliedAt" AS "at" FROM ${ALL} WHERE ${sent(p)}
      UNION ALL
      SELECT l."firstAt" FROM "ExternalApplyLead" l WHERE ${within(Prisma.sql`l."firstAt"`, p)}
    ) x GROUP BY 1, 2`;
  return {
    kind: 'hours',
    key: 'hours',
    title: 'When people apply',
    text: 'Here and on employers’ sites, by day and hour, India time.',
    valueName: 'Applications',
    wide: true,
    cells,
    empty: { text: 'Nobody applied in this period.' },
  };
}

export const HIRING: Array<Part<StaffContext>> = [
  { key: 'flow', title: 'Applications', can, keep: KEEP.events, load: flow },
  { key: 'pipeline', title: 'From applying to a hire', can, keep: KEEP.events, load: pipeline },
  { key: 'elsewhere', title: 'On employers’ own sites', can, keep: KEEP.events, load: elsewhere },
  { key: 'hours', title: 'When people apply', can, keep: KEEP.events, load: hours },
];
