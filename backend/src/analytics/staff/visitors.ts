/** Staff analytics, Visitors: the visits someone made, as Conversions counts them. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { PAGE_TYPE_LABEL } from '../../tracking/visits/classify';
import { VIEW_SOURCE } from '../../tracking/visits/sql';
import { lineOf, percentOf, tileOf, type Block } from '../blocks';
import { inEither, measure, nowAndBefore, weekHour, within, type Counted } from '../measure';
import { DEVICES, placeOf, sourceName } from '../names';
import type { Period } from '../period';
import { onRecord } from '../records';
import type { Part } from '../run';
import { realViews } from '../visits';
import { KEEP, namedRows, totalOf, type StaffContext } from './context';

const can = (c: StaffContext) => c.can('analytics.conversions');
/** The page views of both periods, by someone */
const views = (p: Period) =>
  Prisma.sql`${realViews(p.before?.from ?? p.from, p.to)} AND ${inEither(Prisma.sql`v."createdAt"`, p)}`;
const link = { label: 'Open Conversions', href: '/super-admin/conversions' };
/** Each part's load, with the period before only where its visits are on record */
const recorded =
  <T>(load: (p: Period) => Promise<T>) =>
  async (_c: StaffContext, p: Period): Promise<T> =>
    load(await onRecord(p, 'visits'));

async function traffic(p: Period): Promise<Block[]> {
  const [s, [q]] = await Promise.all([
    measure(
      ['visits', 'signedIn', 'jobs', 'companies'] as const,
      Prisma.sql`
        WITH r AS MATERIALIZED (
          SELECT v."createdAt" AS "at", v."sessionId", v."userId", v."pageType" FROM "PageView" v WHERE ${views(p)}
        )
        SELECT 'visits'::text AS "kind", r."at", r."sessionId" AS "id" FROM r
        UNION ALL SELECT 'signedIn', r."at", r."sessionId" FROM r WHERE r."userId" IS NOT NULL
        UNION ALL SELECT 'jobs', r."at", r."sessionId" FROM r WHERE r."pageType" = 'job'
        UNION ALL SELECT 'companies', r."at", r."sessionId" FROM r WHERE r."pageType" LIKE 'company%'`,
      p,
      { distinct: true }
    ),
    prisma.$queryRaw<
      Array<{
        pages: number | null;
        seconds: number | null;
        engaged: number;
        visits: number;
        india: number;
        lcp: number | null;
      }>
    >`
      WITH r AS (
        SELECT v."sessionId", COUNT(*) AS "pages", SUM(v."activeMs") AS "ms",
               BOOL_OR(v."country" = 'IN') AS "india",
               PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY v."lcpMs") AS "lcp"
        FROM "PageView" v WHERE ${realViews(p.from, p.to)} GROUP BY 1
      )
      SELECT AVG(r."pages")::float8 AS "pages",
             (PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY r."ms") / 1000)::float8 AS "seconds",
             (COUNT(*) FILTER (WHERE r."pages" >= 2 OR r."ms" >= 10000))::int AS "engaged",
             COUNT(*)::int AS "visits", (COUNT(*) FILTER (WHERE r."india"))::int AS "india",
             (PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY r."lcp") / 1000)::float8 AS "lcp"
      FROM r`,
  ]);
  return [
    {
      kind: 'tiles',
      key: 'traffic',
      title: 'Visitors',
      text: 'Visits someone made: automated ones are left out, as in Conversions.',
      wide: true,
      link,
      tiles: [
        tileOf('visits', 'Visits', s.visits),
        tileOf('signedIn', 'Signed-in visits', s.signedIn),
        tileOf('jobs', 'Visits that opened a job', s.jobs),
        tileOf('companies', 'Visits that opened a company', s.companies),
        {
          key: 'engaged',
          label: 'Stayed or read on',
          value: percentOf(q.engaged, q.visits),
          unit: 'percent',
          note: '2 pages or more, or 10 seconds in use',
        },
        {
          key: 'pages',
          label: 'Pages a visit',
          value: q.pages === null ? null : Math.round(q.pages * 10) / 10,
        },
        { key: 'seconds', label: 'Typical time in use', value: q.seconds, unit: 'seconds' },
        {
          key: 'india',
          label: 'From India',
          value: percentOf(q.india, q.visits),
          unit: 'percent',
          note: q.lcp ? `Pages show in ${q.lcp.toFixed(1)} s for 3 in 4 visits` : undefined,
        },
      ],
    },
    {
      kind: 'trend',
      key: 'visits',
      title: 'Visits over time',
      wide: true,
      series: [lineOf('visits', 'Visits', s.visits), lineOf('jobs', 'Opened a job', s.jobs)],
      empty: { text: 'No visits on record for this period.' },
    },
  ];
}

const bySession = (label: Prisma.Sql, p: Period, top = 60) => prisma.$queryRaw<Counted[]>`
  SELECT ${label} AS "label", ${nowAndBefore(Prisma.sql`v."createdAt"`, p, Prisma.sql`DISTINCT v."sessionId"`)}
  FROM "PageView" v WHERE ${views(p)}
  GROUP BY 1 ORDER BY 2 DESC LIMIT ${top}::int`;

async function sources(p: Period): Promise<Block> {
  const rows = namedRows(await bySession(VIEW_SOURCE, p), sourceName);
  return {
    kind: 'bars',
    key: 'sources',
    title: 'Where they come from',
    text: 'The site or app a visit came from.',
    valueName: 'Visits',
    rows,
    total: totalOf(rows),
    link: { label: 'Traffic sources', href: '/super-admin/conversions?tab=sources' },
    empty: { text: 'No visits in this period.' },
  };
}

async function places(p: Period): Promise<Block[]> {
  const [cities, states] = await Promise.all([
    bySession(Prisma.sql`CASE WHEN v."country" = 'IN' THEN v."city" END`, p),
    bySession(Prisma.sql`CASE WHEN v."country" = 'IN' THEN v."region" END`, p),
  ]);
  const known = (rows: Counted[]) =>
    namedRows(
      rows.filter((r) => r.label),
      placeOf
    );
  return [
    {
      kind: 'bars',
      key: 'cities',
      title: 'Cities',
      text: 'Visits from India, as far as the connection tells.',
      valueName: 'Visits',
      rows: known(cities),
      empty: { text: 'No visits from India in this period.' },
    },
    {
      kind: 'bars',
      key: 'states',
      title: 'States',
      valueName: 'Visits',
      rows: known(states),
      empty: { text: 'No visits from India in this period.' },
    },
  ];
}

/** One device a visit: two were in two hands at once, and added up to more visits than there were */
const byDevice = (p: Period) => prisma.$queryRaw<Counted[]>`
  SELECT s."device" AS "label", ${nowAndBefore(Prisma.sql`s."at"`, p)}
  FROM (
    SELECT MIN(v."device") AS "device", MIN(v."createdAt") AS "at"
    FROM "PageView" v WHERE ${views(p)} GROUP BY v."sessionId", (v."createdAt" >= ${p.from})
  ) s GROUP BY 1 ORDER BY 2 DESC`;

async function pages(p: Period): Promise<Block[]> {
  const labels = PAGE_TYPE_LABEL as Record<string, string>;
  const [kinds, landed, devices] = await Promise.all([
    bySession(Prisma.sql`v."pageType"`, p),
    prisma.$queryRaw<Array<{ path: string; value: number; before: number | null; stayed: number }>>`
      SELECT v."path", ${nowAndBefore(Prisma.sql`v."createdAt"`, p, Prisma.sql`DISTINCT v."sessionId"`)},
             (COUNT(DISTINCT v."sessionId") FILTER (WHERE v."nextPath" IS NOT NULL AND ${within(Prisma.sql`v."createdAt"`, p)}))::int AS "stayed"
      FROM "PageView" v WHERE ${views(p)} AND v."entry"
      GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
    byDevice(p),
  ]);
  return [
    {
      kind: 'bars',
      key: 'kinds',
      title: 'What they open',
      text: 'Visits that opened at least one page of the kind.',
      valueName: 'Visits',
      rows: namedRows(kinds, (k) => labels[k] ?? k),
      empty: { text: 'No visits in this period.' },
    },
    {
      kind: 'split',
      key: 'devices',
      title: 'On what',
      valueName: 'Visits',
      parts: namedRows(devices, (d) => DEVICES[d] ?? d).map((r) => ({
        key: r.label,
        label: r.label,
        value: r.value,
      })),
      empty: { text: 'No visits in this period.' },
    },
    {
      kind: 'table',
      key: 'landed',
      title: 'Where visits begin',
      text: 'The first page of a visit, and how many went on to another.',
      wide: true,
      link: { label: 'Landing pages', href: '/super-admin/conversions?tab=landing' },
      columns: [
        { key: 'page', label: 'Page' },
        { key: 'value', label: 'Visits', unit: 'count' },
        ...(p.before ? [{ key: 'before', label: 'Before', unit: 'count' as const }] : []),
        { key: 'on', label: 'Went on', unit: 'percent' },
      ],
      rows: landed
        .filter((r) => r.value > 0)
        .map((r) => ({
          page: r.path,
          href: r.path,
          value: r.value,
          before: r.before,
          on: percentOf(r.stayed, r.value),
        })),
      empty: { text: 'No visits in this period.' },
    },
  ];
}

async function hours(p: Period): Promise<Block> {
  const cells = await prisma.$queryRaw<Array<{ dow: number; hour: number; value: number }>>`
    SELECT ${weekHour(Prisma.sql`v."createdAt"`)}, COUNT(DISTINCT v."sessionId")::int AS "value"
    FROM "PageView" v WHERE ${realViews(p.from, p.to)} GROUP BY 1, 2`;
  return {
    kind: 'hours',
    key: 'hours',
    title: 'When they come',
    text: 'Visits by day and hour, India time.',
    valueName: 'Visits',
    wide: true,
    cells,
    empty: { text: 'No visits in this period.' },
  };
}

export const VISITORS: Array<Part<StaffContext>> = [
  { key: 'traffic', title: 'Visitors', can, keep: KEEP.heavy, load: recorded(traffic) },
  { key: 'sources', title: 'Where they come from', can, keep: KEEP.heavy, load: recorded(sources) },
  { key: 'pages', title: 'What they open', can, keep: KEEP.heavy, load: recorded(pages) },
  { key: 'places', title: 'Cities and states', can, keep: KEEP.heavy, load: recorded(places) },
  { key: 'hours', title: 'When they come', can, keep: KEEP.heavy, load: recorded(hours) },
];
