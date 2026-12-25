/** Staff analytics, Collected jobs: what the external jobs engine brings, closes and sends on. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { indiaDay } from '../../community/india-time';
import { codeMasterOn } from '../../ingest/engine';
import { getGlobalSettings } from '../../ingest/policy/global-settings';
import { lineOf, many, plain, tileOf, type Block, type Step } from '../blocks';
import { groupName } from '../groups';
import { inEither, measure, within } from '../measure';
import type { Period } from '../period';
import { recordsOf } from '../records';
import type { Part } from '../run';
import { KEEP, type StaffContext } from './context';

const can = (c: StaffContext) => c.can('external_jobs.overview.view');
/** A daily figure's day as the moment it begins in India */
const DAY_AT = Prisma.sql`(d."day"::timestamp - INTERVAL '330 minutes')`;

async function collected(_c: StaffContext, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const [settings, on, s, [now]] = await Promise.all([
    getGlobalSettings(),
    codeMasterOn(),
    measure(
      ['added', 'closed', 'updated', 'held', 'runs', 'failed', 'applied'] as const,
      Prisma.sql`
        SELECT 'added'::text AS "kind", l."publishedAt" AS "at", 1::float8 AS "n" FROM "ExternalJobLink" l WHERE ${during(Prisma.sql`l."publishedAt"`)}
        UNION ALL
        SELECT 'closed', l."closedAt", 1 FROM "ExternalJobLink" l WHERE ${during(Prisma.sql`l."closedAt"`)}
        UNION ALL
        SELECT k."kind", ${DAY_AT}, k."n" FROM "JobSourceDailyStat" d
        CROSS JOIN LATERAL (VALUES ('updated', d."updatedJobs"), ('held', d."held"), ('runs', d."runs"), ('failed', d."failedRuns")) AS k("kind", "n")
        WHERE ${during(DAY_AT)}
        UNION ALL
        SELECT 'applied', a."firstAt", 1 FROM "ExternalApplyLead" a WHERE ${during(Prisma.sql`a."firstAt"`)}`,
      p,
      { recordsSince: await recordsOf({ applied: 'leads' }) }
    ),
    prisma.$queryRaw<
      Array<{ live: number; companies: number; review: number; last: Date | null; boards: number }>
    >`
      SELECT (COUNT(*) FILTER (WHERE l."state" = 'ACTIVE'))::int AS "live",
             (COUNT(DISTINCT l."companyId") FILTER (WHERE l."state" = 'ACTIVE'))::int AS "companies",
             (COUNT(*) FILTER (WHERE l."state" = 'HELD'))::int AS "review",
             MAX(l."publishedAt") AS "last",
             (SELECT COUNT(*)::int FROM "JobSourceBoard" b WHERE b."status"::text = 'ACTIVE') AS "boards"
      FROM "ExternalJobLink" l`,
  ]);
  const day = (at: Date) => groupName(indiaDay(at), 'day');
  const items: Step[] = [];
  if (!on || settings.state !== 'RUNNING') {
    const since = settings.stateChangedAt ? new Date(settings.stateChangedAt) : null;
    items.push({
      key: 'state',
      tone: 'warning',
      title: on
        ? `The engine is ${plain(settings.state).toLowerCase()}${since ? ` since ${day(since)}` : ''}`
        : 'The engine is switched off in the code',
      text: now.last
        ? `The last new job went live on ${day(now.last)}. Jobs already here stay up.`
        : 'No job has gone live yet.',
      action: { label: 'Open the engine', href: '/super-admin/external-jobs' },
    });
  }
  return [
    ...(items.length
      ? [{ kind: 'steps' as const, key: 'state', title: 'State of the engine', wide: true, items }]
      : []),
    {
      kind: 'tiles',
      key: 'collected',
      title: 'Collected jobs',
      wide: true,
      link: { label: 'External jobs analytics', href: '/super-admin/external-jobs/analytics' },
      tiles: [
        {
          key: 'live',
          label: 'Live now',
          value: now.live,
          note: `From ${many(now.companies, 'company', 'companies')}`,
          href: '/super-admin/external-jobs/jobs',
        },
        tileOf('added', 'Went live', s.added),
        tileOf('closed', 'Closed', s.closed, { good: undefined }),
        tileOf('updated', 'Updated', s.updated, { good: undefined }),
        tileOf('applied', 'People sent on to apply', s.applied, {
          href: '/super-admin/external-jobs/applicants',
        }),
        tileOf('runs', 'Reads of job boards', s.runs, {
          good: undefined,
          note: `${many(now.boards, 'board')} switched on`,
        }),
        tileOf('failed', 'Reads that failed', s.failed, { good: 'down' }),
        tileOf('held', 'Held for a look', s.held, {
          good: undefined,
          note: now.review ? `${now.review.toLocaleString('en-IN')} waiting now` : undefined,
          href: '/super-admin/external-jobs/review',
        }),
      ],
    },
    {
      kind: 'trend',
      key: 'over',
      title: 'Going live and closing',
      wide: true,
      series: [lineOf('added', 'Went live', s.added), lineOf('closed', 'Closed', s.closed)],
      empty: { text: 'No collected job went live or closed in this period.' },
    },
  ];
}

async function sources(_c: StaffContext, p: Period): Promise<Block> {
  const rows = await prisma.$queryRaw<
    Array<{
      id: string;
      name: string;
      status: string;
      live: number;
      added: number;
      closed: number;
      clicks: number;
      failed: number;
      last: Date | null;
    }>
  >`
    SELECT s."id", s."displayName" AS "name", s."status"::text AS "status",
           (SELECT COUNT(*)::int FROM "ExternalJobLink" l WHERE l."sourceId" = s."id" AND l."state" = 'ACTIVE') AS "live",
           COALESCE(SUM(d."newJobs"), 0)::int AS "added", COALESCE(SUM(d."closedJobs"), 0)::int AS "closed",
           (SELECT COUNT(*)::int FROM "ExternalApplyLead" a JOIN "JobPost" j ON j."id" = a."jobPostId"
             WHERE j."sourceId" = s."id" AND ${within(Prisma.sql`a."firstAt"`, p)}) AS "clicks",
           COALESCE(SUM(d."failedRuns"), 0)::int AS "failed", s."lastSuccessAt" AS "last"
    FROM "JobSource" s LEFT JOIN "JobSourceDailyStat" d ON d."sourceId" = s."id" AND ${within(DAY_AT, p)}
    WHERE s."removedAt" IS NULL
    GROUP BY s."id" ORDER BY 4 DESC, 5 DESC LIMIT 15`;
  return {
    kind: 'table',
    key: 'sources',
    title: 'Where the jobs come from',
    wide: true,
    link: { label: 'Sources', href: '/super-admin/external-jobs/sources' },
    columns: [
      { key: 'name', label: 'Source' },
      { key: 'state', label: 'State', pill: true },
      { key: 'live', label: 'Live', unit: 'count' },
      { key: 'added', label: 'New', unit: 'count' },
      { key: 'closed', label: 'Closed', unit: 'count' },
      { key: 'clicks', label: 'Sent on to apply', unit: 'count' },
      { key: 'failed', label: 'Failed reads', unit: 'count' },
      { key: 'last', label: 'Last read', date: true },
    ],
    rows: rows.map((r) => ({
      name: r.name,
      href: `/super-admin/external-jobs/sources/${r.id}`,
      state: plain(r.status),
      stateTone: r.status === 'ACTIVE' ? 'good' : 'neutral',
      live: r.live,
      added: r.added,
      closed: r.closed,
      clicks: r.clicks,
      failed: r.failed,
      last: r.last?.toISOString() ?? null,
    })),
    empty: { text: 'No source yet.' },
  };
}

export const ENGINE: Array<Part<StaffContext>> = [
  { key: 'collected', title: 'Collected jobs', can, keep: KEEP.heavy, load: collected },
  { key: 'sources', title: 'Where the jobs come from', can, keep: KEEP.heavy, load: sources },
];
