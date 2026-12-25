/** Staff analytics, Messages: what we send by email, WhatsApp, SMS and on the site, and what gets through. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { lineOf, percentOf, plain, tileOf, type Block } from '../blocks';
import { inEither, measure, nowAndBefore, within, type Counted } from '../measure';
import type { Period } from '../period';
import type { Part } from '../run';
import { KEEP, namedRows, type StaffContext } from './context';

async function notices(_c: StaffContext, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const members = Prisma.sql`"Notification" n JOIN "User" u ON u."id" = n."userId" AND u."role" IN ('CANDIDATE', 'EMPLOYER')`;
  const [s, categories] = await Promise.all([
    measure(
      ['sent', 'read'] as const,
      Prisma.sql`
        SELECT 'sent'::text AS "kind", n."createdAt" AS "at", 1 AS "n" FROM ${members} WHERE ${during(Prisma.sql`n."createdAt"`)}
        UNION ALL
        SELECT 'read', n."createdAt", 1 FROM ${members} WHERE n."isRead" AND ${during(Prisma.sql`n."createdAt"`)}`,
      p
    ),
    prisma.$queryRaw<Array<{ category: string | null; sent: number; read: number }>>`
      SELECT n."category", COUNT(*)::int AS "sent", (COUNT(*) FILTER (WHERE n."isRead"))::int AS "read"
      FROM ${members} WHERE ${within(Prisma.sql`n."createdAt"`, p)}
      GROUP BY 1 ORDER BY 2 DESC LIMIT 15`,
  ]);
  return [
    {
      kind: 'tiles',
      key: 'channels',
      title: 'What we send',
      wide: true,
      tiles: [
        tileOf('notices', 'Notices on the site', s.sent, {
          note: s.sent.now
            ? `${Math.round(percentOf(s.read.now, s.sent.now) ?? 0)}% read`
            : undefined,
          help: 'To candidates and employers, in the bell.',
        }),
      ],
    },
    {
      kind: 'table',
      key: 'notices',
      title: 'Notices by what they are about',
      text: 'To candidates and employers. Many are read by email or WhatsApp instead.',
      columns: [
        { key: 'about', label: 'About' },
        { key: 'sent', label: 'Sent', unit: 'count' },
        { key: 'read', label: 'Read', unit: 'percent' },
      ],
      rows: categories.map((r) => ({
        about: r.category ? plain(r.category.toUpperCase()) : 'Other',
        sent: r.sent,
        read: percentOf(r.read, r.sent),
      })),
      empty: { text: 'No notice was sent in this period.' },
    },
  ];
}

async function email(_c: StaffContext, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const recipients = Prisma.sql`"EmailCampaignRecipient" r WHERE NOT r."isSeed"`;
  const [s, [now], reasons] = await Promise.all([
    measure(
      ['notices', 'campaign', 'opened', 'clicked', 'bounced', 'left'] as const,
      Prisma.sql`
        -- This log holds the notices to employers whose jobs we collect, nothing else
        SELECT 'notices'::text AS "kind", l."createdAt" AS "at", 1 AS "n"
        FROM "EmailSendLog" l WHERE ${during(Prisma.sql`l."createdAt"`)}
        UNION ALL
        SELECT 'campaign', r."sentAt", 1 FROM ${recipients} AND ${during(Prisma.sql`r."sentAt"`)}
        UNION ALL
        SELECT 'opened', r."openedAt", 1 FROM ${recipients} AND ${during(Prisma.sql`r."openedAt"`)}
        UNION ALL
        SELECT 'clicked', r."clickedAt", 1 FROM ${recipients} AND ${during(Prisma.sql`r."clickedAt"`)}
        UNION ALL
        SELECT 'bounced', e."createdAt", 1 FROM "EmailEvent" e WHERE e."eventType" = 'BOUNCE' AND ${during(Prisma.sql`e."createdAt"`)}
        UNION ALL
        SELECT 'left', c."unsubscribedAt", 1 FROM "EmailContact" c WHERE ${during(Prisma.sql`c."unsubscribedAt"`)}`,
      p
    ),
    prisma.$queryRaw<Array<{ contacts: number; blocked: number }>>`
      SELECT (SELECT COUNT(*)::int FROM "EmailContact") AS "contacts",
             (SELECT COUNT(*)::int FROM "EmailSuppression") AS "blocked"`,
    prisma.$queryRaw<Counted[]>`
      SELECT COALESCE(e."bounceType", 'Not known') AS "label", ${nowAndBefore(Prisma.sql`e."createdAt"`, p)}
      FROM "EmailEvent" e WHERE e."eventType" = 'BOUNCE' AND ${during(Prisma.sql`e."createdAt"`)}
      GROUP BY 1 ORDER BY 2 DESC LIMIT 6`,
  ]);
  const link = { label: 'Email analytics', href: '/super-admin/email/analytics' };
  const blocks: Block[] = [
    {
      kind: 'tiles',
      key: 'channels',
      title: 'What we send',
      wide: true,
      tiles: [
        tileOf('campaign', 'Campaign emails', s.campaign, {
          note: s.campaign.now
            ? `${Math.round(percentOf(s.opened.now, s.campaign.now) ?? 0)}% opened, ${Math.round(percentOf(s.clicked.now, s.campaign.now) ?? 0)}% clicked`
            : undefined,
          help: 'Codes, alerts and receipts we send by ourselves aren’t recorded one by one, so they can’t be counted here.',
          href: '/super-admin/email/analytics',
        }),
        tileOf('employerNotices', 'Notices to listed employers', s.notices, {
          help: 'Emails to employers whose jobs we collect from their careers sites.',
          href: '/super-admin/external-jobs/notices',
        }),
        tileOf('bounced', 'Emails returned', s.bounced, {
          good: 'down',
          note: reasons[0]?.value
            ? `Mostly ${plain(reasons[0].label ?? '').toLowerCase()}`
            : undefined,
        }),
        tileOf('left', 'Unsubscribed', s.left, {
          good: 'down',
          note: `${now.contacts.toLocaleString('en-IN')} contacts, ${now.blocked.toLocaleString('en-IN')} blocked`,
        }),
      ],
    },
    {
      kind: 'trend',
      key: 'email',
      title: 'Emails over time',
      link,
      text: 'Campaigns, and notices to employers whose jobs we collect.',
      series: [
        lineOf('campaign', 'Campaigns', s.campaign),
        lineOf('notices', 'Notices', s.notices),
      ],
      empty: { text: 'No campaign or notice was sent in this period.' },
    },
  ];
  return blocks;
}

async function whatsapp(_c: StaffContext, p: Period): Promise<Block[]> {
  // Older messages are pruned, their daily counts are kept: the days of both, once each
  const at = Prisma.sql`(d."date"::timestamp - INTERVAL '330 minutes')`;
  const recent = Prisma.sql`m."createdAt"`;
  const during = (x: Prisma.Sql) => inEither(x, p);
  const [s, categories] = await Promise.all([
    measure(
      ['sent', 'delivered', 'received', 'failed'] as const,
      Prisma.sql`
        SELECT x."kind", x."at", x."n"::float8 AS "n" FROM (
          SELECT 'sent'::text AS "kind", ${at} AS "at", d."messages" AS "n" FROM "WaMessageDaily" d WHERE d."direction" = 'OUTBOUND'
          UNION ALL SELECT 'delivered', ${at}, d."delivered" FROM "WaMessageDaily" d WHERE d."direction" = 'OUTBOUND'
          UNION ALL SELECT 'failed', ${at}, d."failed" FROM "WaMessageDaily" d WHERE d."direction" = 'OUTBOUND'
          UNION ALL SELECT 'received', ${at}, d."messages" FROM "WaMessageDaily" d WHERE d."direction" = 'INBOUND'
          UNION ALL
          SELECT k."kind", m."createdAt", 1 FROM "WaMessage" m
          CROSS JOIN LATERAL (VALUES
            ('sent', m."direction" = 'OUTBOUND'),
            ('delivered', m."direction" = 'OUTBOUND' AND m."status" IN ('DELIVERED', 'READ')),
            ('failed', m."direction" = 'OUTBOUND' AND m."status" = 'FAILED'),
            ('received', m."direction" = 'INBOUND')
          ) AS k("kind", "yes")
          WHERE k."yes" AND ${during(recent)}
            AND NOT EXISTS (SELECT 1 FROM "WaMessageDaily" d
                            WHERE d."date" = (((m."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date))
        ) x WHERE ${during(Prisma.sql`x."at"`)}`,
      p
    ),
    prisma.$queryRaw<Counted[]>`
      SELECT COALESCE(m."templateCategory"::text, 'Reply in a chat') AS "label", ${nowAndBefore(recent, p)}
      FROM "WaMessage" m WHERE m."direction" = 'OUTBOUND' AND ${during(recent)}
      GROUP BY 1 ORDER BY 2 DESC LIMIT 6`,
  ]);
  return [
    {
      kind: 'tiles',
      key: 'channels',
      title: 'What we send',
      wide: true,
      tiles: [
        tileOf('whatsapp', 'WhatsApp sent', s.sent, {
          note: s.sent.now
            ? `${Math.round(percentOf(s.delivered.now, s.sent.now) ?? 0)}% delivered`
            : undefined,
          href: '/super-admin/whatsapp/analytics',
        }),
        tileOf('received', 'WhatsApp received', s.received, { href: '/super-admin/whatsapp' }),
      ],
    },
    {
      kind: 'trend',
      key: 'whatsapp',
      title: 'WhatsApp over time',
      link: { label: 'WhatsApp analytics', href: '/super-admin/whatsapp/analytics' },
      series: [
        lineOf('sent', 'Sent', s.sent),
        lineOf('received', 'Received', s.received),
        lineOf('failed', 'Failed', s.failed),
      ],
      empty: { text: 'No WhatsApp message in this period.' },
    },
    {
      kind: 'bars',
      key: 'categories',
      title: 'WhatsApp by kind',
      valueName: 'Messages',
      rows: namedRows(categories, plain, 6),
      empty: { text: 'No WhatsApp message was sent in this period.' },
    },
  ];
}

async function reach(_c: StaffContext, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const [s, [now]] = await Promise.all([
    measure(
      ['sms', 'optedOut'] as const,
      Prisma.sql`
        SELECT 'sms'::text AS "kind", m."createdAt" AS "at", 1 AS "n" FROM "SmsMessage" m WHERE ${during(Prisma.sql`m."createdAt"`)}
        UNION ALL
        SELECT 'optedOut', c."optOutAt", 1 FROM "WaContact" c WHERE ${during(Prisma.sql`c."optOutAt"`)}`,
      p
    ),
    prisma.$queryRaw<
      Array<{ members: number; email: number; mobile: number; whatsapp: number; push: number }>
    >`
      SELECT COUNT(*)::int AS "members", (COUNT(*) FILTER (WHERE u."isEmailVerified"))::int AS "email",
             (COUNT(*) FILTER (WHERE u."isMobileVerified"))::int AS "mobile",
             (COUNT(*) FILTER (WHERE u."isWhatsappVerified"))::int AS "whatsapp",
             (COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM "PushSubscription" x WHERE x."userId" = u."id")
                OR EXISTS (SELECT 1 FROM "DeviceToken" t WHERE t."userId" = u."id")))::int AS "push"
      FROM "User" u WHERE u."role" IN ('CANDIDATE', 'EMPLOYER')`,
  ]);
  return [
    {
      kind: 'tiles',
      key: 'channels',
      title: 'What we send',
      wide: true,
      tiles: [
        tileOf('sms', 'SMS sent', s.sms, { good: undefined }),
        tileOf('optedOut', 'Stopped our WhatsApp', s.optedOut, { good: 'down' }),
      ],
    },
    {
      kind: 'bars',
      key: 'reach',
      title: 'How members can be reached',
      text: `Of ${now.members.toLocaleString('en-IN')} candidates and employers, those with each channel confirmed.`,
      valueName: 'Members',
      total: now.members,
      rows: [
        { label: 'Email', value: now.email },
        { label: 'WhatsApp', value: now.whatsapp },
        { label: 'Mobile number', value: now.mobile },
        { label: 'Browser or app notifications', value: now.push },
      ].sort((a, b) => b.value - a.value),
      empty: { text: 'No members yet.' },
    },
  ];
}

export const MESSAGES: Array<Part<StaffContext>> = [
  {
    key: 'email',
    title: 'Email',
    can: (c) => c.can('email.analytics.view'),
    keep: KEEP.events,
    load: email,
  },
  {
    key: 'whatsapp',
    title: 'WhatsApp',
    can: (c) => c.can('whatsapp.analytics.view'),
    keep: KEEP.events,
    load: whatsapp,
  },
  {
    key: 'notices',
    title: 'Notices on the site',
    can: (c) => c.can('analytics.overview'),
    keep: KEEP.events,
    load: notices,
  },
  {
    key: 'reach',
    title: 'How members can be reached',
    can: (c) => c.can('analytics.overview'),
    keep: KEEP.events,
    load: reach,
  },
];
