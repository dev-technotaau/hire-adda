/** Staff analytics, Money: what is paid, for which plans, and what falls away on the way. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { lineOf, many, percentOf, plain, tileOf, type Block } from '../blocks';
import { inEither, measure, nowAndBefore, sumNowAndBefore, within, type Counted } from '../measure';
import { CREDITS } from '../names';
import type { Period } from '../period';
import type { Part } from '../run';
import { KEEP, namedRows, type StaffContext } from './context';

const can = (c: StaffContext) => c.can('billing.dashboard');

async function takings(_c: StaffContext, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const [s, buyers, [now]] = await Promise.all([
    measure(
      ['taken', 'orders', 'refunded', 'saved', 'started'] as const,
      Prisma.sql`
        SELECT 'taken'::text AS "kind", y."capturedAt" AS "at", y."capturedPaise"::float8 AS "n" FROM "Payment" y
        WHERE y."status"::text IN ('CAPTURED', 'REFUNDED', 'PARTIALLY_REFUNDED') AND ${during(Prisma.sql`y."capturedAt"`)}
        UNION ALL
        SELECT 'orders', o."paidAt", 1 FROM "Order" o WHERE ${during(Prisma.sql`o."paidAt"`)}
        UNION ALL
        SELECT 'saved', o."paidAt", o."discountPaise" FROM "Order" o WHERE ${during(Prisma.sql`o."paidAt"`)}
        UNION ALL
        SELECT 'started', o."createdAt", 1 FROM "Order" o WHERE ${during(Prisma.sql`o."createdAt"`)}
        UNION ALL
        SELECT 'refunded', r."processedAt", r."amountPaise" FROM "Refund" r
        WHERE r."status" = 'PROCESSED' AND ${during(Prisma.sql`r."processedAt"`)}`,
      p
    ),
    measure(
      ['buyers'] as const,
      Prisma.sql`SELECT 'buyers'::text AS "kind", o."paidAt" AS "at", COALESCE(o."userId", o."buyerEmail", o."id") AS "id"
        FROM "Order" o WHERE ${during(Prisma.sql`o."paidAt"`)}`,
      p,
      { distinct: true }
    ),
    prisma.$queryRaw<Array<{ plans: number; ending: number; subscriptions: number }>>`
      SELECT COUNT(*)::int AS "plans",
             (COUNT(*) FILTER (WHERE e."validUntil" <= ${new Date(p.now.getTime() + 30 * 86_400_000)}))::int AS "ending",
             (SELECT COUNT(*)::int FROM "Subscription" s WHERE s."status" IN ('ACTIVE', 'AUTHENTICATED')) AS "subscriptions"
      FROM "Entitlement" e JOIN "Plan" l ON l."id" = e."planId"
      WHERE e."status" = 'ACTIVE' AND e."validUntil" > ${p.now} AND l."basePricePaise" > 0`,
  ]);
  const average = s.orders.now ? s.taken.now / s.orders.now : null;
  return [
    {
      kind: 'tiles',
      key: 'takings',
      title: 'Money',
      wide: true,
      link: { label: 'Financial Centre', href: '/super-admin/billing' },
      tiles: [
        tileOf('taken', 'Payments taken', s.taken, {
          unit: 'paise',
          help: 'GST included, before refunds.',
        }),
        tileOf('orders', 'Orders paid', s.orders, { href: '/super-admin/billing/orders' }),
        tileOf('buyers', 'Customers who paid', buyers.buyers),
        {
          key: 'average',
          label: 'Average order',
          value: average,
          before: s.orders.before ? (s.taken.before ?? 0) / s.orders.before : null,
          unit: 'paise',
          good: 'up',
          note: average === null ? 'No order paid in this period' : undefined,
        },
        {
          key: 'finished',
          label: 'Orders started that were paid',
          value: percentOf(s.orders.now, s.started.now),
          unit: 'percent',
          note: many(s.started.now, 'order') + ' started',
        },
        tileOf('refunded', 'Refunded', s.refunded, { unit: 'paise', good: 'down' }),
        tileOf('saved', 'Given as discounts', s.saved, { unit: 'paise', good: undefined }),
        {
          key: 'plans',
          label: 'Paid plans running',
          value: now.plans,
          note: `${now.ending} end within 30 days, ${many(now.subscriptions, 'subscription')}`,
        },
      ],
    },
    {
      kind: 'trend',
      key: 'over',
      title: 'Payments over time',
      unit: 'paise',
      wide: true,
      series: [lineOf('taken', 'Payments taken', s.taken)],
      empty: { text: 'No payment in this period.' },
    },
  ];
}

async function plans(_c: StaffContext, p: Period): Promise<Block[]> {
  const paid = Prisma.sql`o."paidAt"`;
  const [bought, methods, failures, running] = await Promise.all([
    prisma.$queryRaw<Array<{ plan: string; orders: number; value: number; before: number | null }>>`
      SELECT l."name" AS "plan", (COUNT(*) FILTER (WHERE ${within(paid, p)}))::int AS "orders",
             ${sumNowAndBefore(paid, p, Prisma.sql`o."totalPaise"`)}
      FROM "Order" o JOIN "Plan" l ON l."id" = o."planId" WHERE ${inEither(paid, p)}
      GROUP BY 1 ORDER BY 3 DESC LIMIT 12`,
    prisma.$queryRaw<Counted[]>`
      SELECT y."method"::text AS "label", ${nowAndBefore(Prisma.sql`y."capturedAt"`, p)}
      FROM "Payment" y WHERE ${inEither(Prisma.sql`y."capturedAt"`, p)} GROUP BY 1 ORDER BY 2 DESC`,
    prisma.$queryRaw<Counted[]>`
      SELECT COALESCE(y."errorDescription", y."errorCode", 'No reason given') AS "label", ${nowAndBefore(Prisma.sql`y."createdAt"`, p)}
      FROM "Payment" y WHERE y."status" = 'FAILED' AND ${inEither(Prisma.sql`y."createdAt"`, p)}
      GROUP BY 1 ORDER BY 2 DESC LIMIT 8`,
    prisma.$queryRaw<Counted[]>`
      SELECT l."name" AS "label", COUNT(*)::int AS "value", NULL::int AS "before"
      FROM "Entitlement" e JOIN "Plan" l ON l."id" = e."planId"
      WHERE e."status" = 'ACTIVE' AND e."validUntil" > ${p.now} GROUP BY 1 ORDER BY 2 DESC LIMIT 12`,
  ]);
  return [
    {
      kind: 'table',
      key: 'bought',
      title: 'Plans bought',
      columns: [
        { key: 'plan', label: 'Plan' },
        { key: 'orders', label: 'Orders', unit: 'count' },
        { key: 'value', label: 'Paid', unit: 'paise' },
        { key: 'before', label: 'Before', unit: 'paise' },
      ],
      rows: bought.map((r) => ({
        plan: r.plan,
        orders: r.orders,
        value: r.value,
        before: r.before,
      })),
      empty: { text: 'No plan was bought in this period.' },
    },
    {
      kind: 'bars',
      key: 'running',
      title: 'Plans running now',
      text: 'Free ones included.',
      valueName: 'Plans',
      rows: namedRows(running),
      empty: { text: 'No plan is running.' },
    },
    {
      kind: 'bars',
      key: 'methods',
      title: 'How people pay',
      valueName: 'Payments',
      rows: namedRows(methods, plain, 6),
      empty: { text: 'No payment in this period.' },
    },
    {
      kind: 'bars',
      key: 'failures',
      title: 'Why payments failed',
      valueName: 'Payments',
      rows: namedRows(failures, (x) => (x.length > 90 ? `${x.slice(0, 89)}…` : x), 8),
      empty: { text: 'No payment failed in this period.' },
    },
  ];
}

async function more(_c: StaffContext, p: Period): Promise<Block[]> {
  const [credits, coupons, [quotes]] = await Promise.all([
    prisma.$queryRaw<Counted[]>`
      SELECT r."unit"::text AS "label", ${sumNowAndBefore(Prisma.sql`l."createdAt"`, p, Prisma.sql`-l."delta"`)}
      FROM "ResourceLedger" l JOIN "EntitlementResource" r ON r."id" = l."entitlementResourceId"
      WHERE l."reason" = 'CONSUME' AND ${inEither(Prisma.sql`l."createdAt"`, p)} GROUP BY 1 ORDER BY 2 DESC`,
    prisma.$queryRaw<Array<{ code: string; uses: number; saved: number }>>`
      SELECT q."code", COUNT(*)::int AS "uses", COALESCE(SUM(r."discountPaise"), 0)::float8 AS "saved"
      FROM "CouponRedemption" r JOIN "Coupon" q ON q."id" = r."couponId"
      WHERE ${within(Prisma.sql`r."redeemedAt"`, p)} GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
    prisma.$queryRaw<Array<{ asked: number; offered: number; accepted: number }>>`
      SELECT COUNT(*)::int AS "asked",
             (COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM "CustomPlanOffer" f WHERE f."quoteRequestId" = q."id")))::int AS "offered",
             (COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM "CustomPlanOffer" f WHERE f."quoteRequestId" = q."id"
                AND f."acceptedAt" IS NOT NULL)))::int AS "accepted"
      FROM "QuoteRequest" q WHERE ${within(Prisma.sql`q."createdAt"`, p)}`,
  ]);
  return [
    {
      kind: 'bars',
      key: 'credits',
      title: 'Credits used',
      text: 'By everyone, from any plan.',
      valueName: 'Credits',
      rows: namedRows(credits, (x) => CREDITS[x] ?? plain(x)),
      empty: { text: 'No credit was used in this period.' },
    },
    {
      kind: 'funnel',
      key: 'quotes',
      title: 'From a quote to a sale',
      text: 'Quotes asked for in this period.',
      steps: quotes?.asked
        ? [
            { label: 'Asked for a quote', value: quotes.asked },
            { label: 'Got our offer', value: quotes.offered },
            { label: 'Accepted it', value: quotes.accepted },
          ]
        : [],
      link: { label: 'Quotes', href: '/super-admin/billing/quotes' },
      empty: { text: 'Nobody asked for a quote in this period.' },
    },
    {
      kind: 'table',
      key: 'coupons',
      title: 'Coupons used',
      link: { label: 'Coupons', href: '/super-admin/billing/coupons' },
      columns: [
        { key: 'code', label: 'Code' },
        { key: 'uses', label: 'Uses', unit: 'count' },
        { key: 'saved', label: 'Discount given', unit: 'paise' },
      ],
      rows: coupons.map((r) => ({ code: r.code, uses: r.uses, saved: r.saved })),
      empty: { text: 'No coupon was used in this period.' },
    },
  ];
}

export const MONEY: Array<Part<StaffContext>> = [
  { key: 'takings', title: 'Money', can, keep: KEEP.events, load: takings },
  { key: 'plans', title: 'Plans', can, keep: KEEP.events, load: plans },
  { key: 'more', title: 'Credits, quotes and coupons', can, keep: KEEP.events, load: more },
];
