/**
 * How far applications got, and how long it took (24 Dec 2026).
 *
 * The old funnels counted where applications stand today: someone shortlisted
 * and then turned down was only "Rejected", and one hired had never been
 * shortlisted. These read every stage an application has been at
 * (ApplicationStage) and count the furthest.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import type { Block, Empty } from './blocks';

/**
 * The stages in order, as employers move applicants through them. Turned down
 * means looked at; withdrawn says nothing about the employer. Hire Adda has no
 * interview step (the owner's decision, 11 Nov 2026): the status is only left
 * in the schema, and an old row with it was selected.
 */
export const stageRank = (status: Prisma.Sql): Prisma.Sql => Prisma.sql`(CASE ${status}::text
  WHEN 'VIEWED' THEN 1 WHEN 'REJECTED' THEN 1 WHEN 'SHORTLISTED' THEN 2 WHEN 'SELECTED' THEN 3
  WHEN 'INTERVIEW_SCHEDULED' THEN 3 WHEN 'OFFERED' THEN 4 WHEN 'HIRED' THEN 5 ELSE 0 END)`;

/** Applications the employer made itself from the CV database (services/application-origin.ts) */
export const MADE_BY_EMPLOYER = Prisma.sql`COALESCE(a."source", '') IN ('EMPLOYER_SHORTLISTED', 'EMPLOYER_SELECTED')`;
export const MADE_BY_CANDIDATE = Prisma.sql`COALESCE(a."source", '') NOT IN ('EMPLOYER_SHORTLISTED', 'EMPLOYER_SELECTED')`;

export interface Reached {
  sent: number;
  viewed: number;
  shortlisted: number;
  selected: number;
  offered: number;
  hired: number;
  rejected: number;
  withdrawn: number;
}

/** Each application's furthest stage, for the applications `a` a condition keeps: ("id", "rank") */
export const furthest = (from: Prisma.Sql, where: Prisma.Sql): Prisma.Sql => Prisma.sql`
  SELECT a."id", a."status", a."appliedAt", a."viewedAt", a."matchScore", a."jobId",
         GREATEST(${stageRank(Prisma.sql`a."status"`)},
                  COALESCE(MAX(${stageRank(Prisma.sql`s."status"`)}), 0),
                  CASE WHEN a."viewedAt" IS NULL THEN 0 ELSE 1 END) AS "rank"
  FROM ${from} LEFT JOIN "ApplicationStage" s ON s."applicationId" = a."id"
  WHERE ${where}
  GROUP BY a."id", a."status", a."appliedAt", a."viewedAt", a."matchScore", a."jobId"`;

export async function reachedOf(from: Prisma.Sql, where: Prisma.Sql): Promise<Reached> {
  const at = (rank: number) => Prisma.sql`(COUNT(*) FILTER (WHERE f."rank" >= ${rank}::int))::int`;
  const [row] = await prisma.$queryRaw<Reached[]>`
    SELECT COUNT(*)::int AS "sent", ${at(1)} AS "viewed", ${at(2)} AS "shortlisted",
           ${at(3)} AS "selected", ${at(4)} AS "offered", ${at(5)} AS "hired",
           (COUNT(*) FILTER (WHERE f."status" = 'REJECTED'))::int AS "rejected",
           (COUNT(*) FILTER (WHERE f."status" = 'WITHDRAWN'))::int AS "withdrawn"
    FROM (${furthest(from, where)}) f`;
  return (
    row ?? {
      sent: 0,
      viewed: 0,
      shortlisted: 0,
      selected: 0,
      offered: 0,
      hired: 0,
      rejected: 0,
      withdrawn: 0,
    }
  );
}

/** The funnel of applications sent in the period: each step counts those that got at least so far */
export function funnelBlock(
  r: Reached,
  o: {
    key: string;
    title: string;
    text: string;
    empty: Empty;
    /** Steps before the application itself (the job page opened) */
    first?: Array<{ label: string; value: number; note?: string }>;
    sentLabel?: string;
  }
): Block {
  const { key, title, text, empty, first = [], sentLabel = 'Applications sent' } = o;
  return {
    kind: 'funnel',
    key,
    title,
    text,
    empty,
    steps:
      r.sent === 0 && first.every((s) => s.value === 0)
        ? []
        : [
            ...first,
            { label: sentLabel, value: r.sent },
            { label: 'Looked at', value: r.viewed },
            { label: 'Shortlisted', value: r.shortlisted },
            { label: 'Selected', value: r.selected },
            { label: 'Offer', value: r.offered },
            { label: 'Hired', value: r.hired },
          ],
  };
}

export interface Times {
  /** Hours, the middle one of all: half were quicker, half slower */
  toFirstLook: number | null;
  firstLooks: number;
  /** Days */
  toShortlist: number | null;
  shortlists: number;
  toHire: number | null;
  hires: number;
}

/**
 * How long the first look, the shortlist and the hire took, for candidates'
 * own applications that reached them between two moments.
 */
export async function timesOf(
  from: Prisma.Sql,
  where: Prisma.Sql,
  start: Date,
  end: Date
): Promise<Times> {
  const middle = (seconds: Prisma.Sql, only: Prisma.Sql, unit: number) =>
    Prisma.sql`(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM ${seconds}) / ${unit}::float8)
      FILTER (WHERE ${only}))::float8`;
  const reached = (column: Prisma.Sql) => Prisma.sql`${column} >= ${start} AND ${column} < ${end}`;
  const [row] = await prisma.$queryRaw<Times[]>`
    WITH t AS (
      SELECT a."appliedAt", a."viewedAt", a."hiredAt",
             (SELECT MIN(s."at") FROM "ApplicationStage" s
              WHERE s."applicationId" = a."id" AND ${stageRank(Prisma.sql`s."status"`)} >= 2) AS "shortlistedAt"
      FROM ${from} WHERE ${where} AND ${MADE_BY_CANDIDATE}
    )
    SELECT ${middle(Prisma.sql`t."viewedAt" - t."appliedAt"`, reached(Prisma.sql`t."viewedAt"`), 3_600)} AS "toFirstLook",
           (COUNT(*) FILTER (WHERE ${reached(Prisma.sql`t."viewedAt"`)}))::int AS "firstLooks",
           ${middle(Prisma.sql`t."shortlistedAt" - t."appliedAt"`, reached(Prisma.sql`t."shortlistedAt"`), 86_400)} AS "toShortlist",
           (COUNT(*) FILTER (WHERE ${reached(Prisma.sql`t."shortlistedAt"`)}))::int AS "shortlists",
           ${middle(Prisma.sql`t."hiredAt" - t."appliedAt"`, reached(Prisma.sql`t."hiredAt"`), 86_400)} AS "toHire",
           (COUNT(*) FILTER (WHERE ${reached(Prisma.sql`t."hiredAt"`)}))::int AS "hires"
    FROM t`;
  return (
    row ?? {
      toFirstLook: null,
      firstLooks: 0,
      toShortlist: null,
      shortlists: 0,
      toHire: null,
      hires: 0,
    }
  );
}

/** Match scores in four bands, strongest first */
export const MATCH_BANDS = [
  { key: 'strong', label: '80 and over', from: 80, to: 101 },
  { key: 'good', label: '60 to 79', from: 60, to: 80 },
  { key: 'fair', label: '40 to 59', from: 40, to: 60 },
  { key: 'weak', label: 'Under 40', from: 0, to: 40 },
] as const;

export interface BandRow {
  band: string;
  sent: number;
  viewed: number;
  forward: number;
}

/** What became of applications by how well they matched the job when sent */
export async function byMatchBand(from: Prisma.Sql, where: Prisma.Sql): Promise<BandRow[]> {
  const cases = Prisma.join(
    MATCH_BANDS.map((b) => Prisma.sql`WHEN f."matchScore" >= ${b.from}::int THEN ${b.key}`),
    ' '
  );
  return prisma.$queryRaw<BandRow[]>`
    SELECT CASE ${cases} END AS "band", COUNT(*)::int AS "sent",
           (COUNT(*) FILTER (WHERE f."rank" >= 1))::int AS "viewed",
           (COUNT(*) FILTER (WHERE f."rank" >= 2))::int AS "forward"
    FROM (${furthest(from, where)}) f
    WHERE f."matchScore" IS NOT NULL
    GROUP BY 1`;
}
