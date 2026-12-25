/** Staff analytics, Community: the feed's posts, readers and contacts, as its Insights page counts them. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { lineOf, plain, tileOf, topRows, type Block } from '../blocks';
import { inEither, measure, within } from '../measure';
import { placeOf } from '../names';
import type { Period } from '../period';
import type { Part } from '../run';
import { KEEP, type StaffContext } from './context';

const can = (c: StaffContext) => c.can('community.insights.view');
const link = { label: 'Open Community insights', href: '/super-admin/community/insights' };
/** A daily count's day as the moment it begins in India */
const DAY_AT = Prisma.sql`(d."day"::timestamp - INTERVAL '330 minutes')`;

async function feed(_c: StaffContext, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const daily = (kind: string, column: string) => Prisma.sql`
    SELECT ${kind}::text AS "kind", ${DAY_AT} AS "at", d.${Prisma.raw(`"${column}"`)}::float8 AS "n"
    FROM "CommunityPostDaily" d WHERE ${during(DAY_AT)}`;
  const [s, ways, [now]] = await Promise.all([
    measure(
      ['views', 'contacts', 'useful', 'notUseful', 'shares', 'opens', 'reports', 'posts'] as const,
      Prisma.join(
        [
          daily('views', 'views'),
          daily('contacts', 'contacts'),
          daily('useful', 'useful'),
          daily('notUseful', 'notUseful'),
          daily('shares', 'shares'),
          daily('opens', 'shareOpens'),
          daily('reports', 'reports'),
          Prisma.sql`SELECT 'posts', c."publishedAt", 1 FROM "CommunityPost" c WHERE ${during(Prisma.sql`c."publishedAt"`)}`,
        ],
        ' UNION ALL '
      ),
      p
    ),
    prisma.$queryRaw<
      Array<{ calls: number; whatsapps: number; emails: number; applies: number; links: number }>
    >`
      SELECT COALESCE(SUM(d."calls"), 0)::int AS "calls", COALESCE(SUM(d."whatsapps"), 0)::int AS "whatsapps",
             COALESCE(SUM(d."emails"), 0)::int AS "emails", COALESCE(SUM(d."applies"), 0)::int AS "applies",
             COALESCE(SUM(d."links"), 0)::int AS "links"
      FROM "CommunityPostDaily" d WHERE ${within(DAY_AT, p)}`,
    prisma.$queryRaw<Array<{ shown: number; waiting: number }>>`
      SELECT (COUNT(*) FILTER (WHERE c."status"::text = 'PUBLISHED'))::int AS "shown",
             (SELECT COUNT(*)::int FROM "CommunityReport" r WHERE r."status"::text = 'OPEN') AS "waiting"
      FROM "CommunityPost" c`,
  ]);
  const w = ways[0];
  return [
    {
      kind: 'tiles',
      key: 'feed',
      title: 'Community feed',
      wide: true,
      link,
      tiles: [
        tileOf('posts', 'Posts published', s.posts, {
          note: `${now.shown.toLocaleString('en-IN')} on the feed now`,
        }),
        tileOf('views', 'Views', s.views),
        tileOf('contacts', 'Contact details opened', s.contacts, {
          help: 'Taps on Show contact in a post. What people did with them is counted on its own, below.',
        }),
        tileOf('shares', 'Shared', s.shares, {
          note: s.opens.now ? `Opened ${s.opens.now.toLocaleString('en-IN')} times` : undefined,
        }),
        tileOf('useful', 'Marked useful', s.useful, {
          note: s.notUseful.now ? `${s.notUseful.now} not useful` : undefined,
        }),
        tileOf('reports', 'Reported', s.reports, {
          good: 'down',
          note: now.waiting ? `${now.waiting} waiting for a decision` : undefined,
          href: '/super-admin/community/reports',
        }),
      ],
    },
    {
      kind: 'trend',
      key: 'over',
      title: 'Reading over time',
      series: [
        lineOf('views', 'Views', s.views),
        lineOf('contacts', 'Contact details opened', s.contacts),
      ],
      empty: { text: 'Nobody read a post in this period.' },
    },
    {
      kind: 'bars',
      key: 'ways',
      title: 'How people get in touch',
      text: 'Taps on each way, and on the links in posts.',
      valueName: 'Taps',
      rows: topRows(
        [
          { label: 'WhatsApp', value: w?.whatsapps ?? 0 },
          { label: 'Call', value: w?.calls ?? 0 },
          { label: 'Email', value: w?.emails ?? 0 },
          { label: 'Apply link', value: w?.applies ?? 0 },
          { label: 'Other link', value: w?.links ?? 0 },
        ].filter((r) => r.value > 0)
      ),
      empty: { text: 'Nobody tapped a number, an email or a link in a post in this period.' },
    },
  ];
}

async function posts(_c: StaffContext, p: Period): Promise<Block[]> {
  const [top, places] = await Promise.all([
    prisma.$queryRaw<
      Array<{
        id: string;
        number: number;
        headline: string;
        type: string;
        views: number;
        contacts: number;
        shares: number;
      }>
    >`
      SELECT c."id", c."number", c."headline", c."type"::text AS "type",
             SUM(d."views")::int AS "views", SUM(d."contacts")::int AS "contacts", SUM(d."shares")::int AS "shares"
      FROM "CommunityPostDaily" d JOIN "CommunityPost" c ON c."id" = d."postId"
      WHERE ${within(DAY_AT, p)} GROUP BY c."id" HAVING SUM(d."views") > 0
      ORDER BY SUM(d."contacts") DESC, SUM(d."views") DESC LIMIT 10`,
    prisma.$queryRaw<Array<{ place: string; n: number }>>`
      SELECT x."place", COUNT(*)::int AS "n"
      FROM "CommunityPost" c CROSS JOIN LATERAL unnest(c."places") AS x("place")
      WHERE ${within(Prisma.sql`c."publishedAt"`, p)} GROUP BY 1 ORDER BY 2 DESC LIMIT 40`,
  ]);
  const by = new Map<string, number>();
  for (const r of places) {
    const name = placeOf(r.place);
    by.set(name, (by.get(name) ?? 0) + r.n);
  }
  return [
    {
      kind: 'table',
      key: 'top',
      title: 'Posts whose contact details were opened most',
      wide: true,
      columns: [
        { key: 'post', label: 'Post' },
        { key: 'type', label: 'Kind' },
        { key: 'views', label: 'Views', unit: 'count' },
        { key: 'contacts', label: 'Contact opened', unit: 'count' },
        { key: 'shares', label: 'Shares', unit: 'count' },
      ],
      rows: top.map((r) => ({
        post: r.headline || `Post ${r.number}`,
        href: `/super-admin/community/posts/${r.id}`,
        type: plain(r.type),
        views: r.views,
        contacts: r.contacts,
        shares: r.shares,
      })),
      empty: { text: 'No post was read in this period.' },
    },
    {
      kind: 'bars',
      key: 'places',
      title: 'Where the published posts hire',
      valueName: 'Posts',
      rows: topRows(
        [...by].map(([label, value]) => ({ label, value })),
        8
      ),
      empty: { text: 'No post was published in this period.' },
    },
  ];
}

export const COMMUNITY: Array<Part<StaffContext>> = [
  { key: 'feed', title: 'Community feed', can, keep: KEEP.events, load: feed },
  { key: 'posts', title: 'Posts', can, keep: KEEP.events, load: posts },
];
