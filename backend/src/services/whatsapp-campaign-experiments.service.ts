import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { reportingTz } from './whatsapp-reporting-tz';

/**
 * What a broadcast campaign learns about itself, beyond its delivery funnel.
 *
 * - A control group: a share of the audience, chosen at random at launch, is
 *   held back (recipient status HELD_OUT) and never sent. Afterwards their
 *   replies, forms and sales are compared with those of the people who got the
 *   message: the difference is what the campaign itself caused (its lift),
 *   which a funnel alone cannot tell apart from what people would have done
 *   anyway.
 * - Each person at their best hour: every recipient gets a send time within a
 *   day of the launch, at the hour they usually read our messages or write to
 *   us (from the last 120 days), kept between 9:00 and 21:00 in the reporting
 *   time zone. People with no history get the audience's best hour. The worker
 *   leaves a recipient whose time has not come PENDING, and the recovery cron
 *   batches it once it has.
 *
 * Broadcasts only: a drip times its own steps, and an A/B test decides between
 * variants on a sample that has to go out together.
 */

/** The largest share of an audience that may be held back */
export const HOLDOUT_MAX_PERCENT = 50;
/** Send hours are kept to the day, in the reporting time zone */
const EARLIEST_HOUR = 9;
const LATEST_HOUR = 21;
/** How far back a person's habits are read */
const HISTORY_DAYS = 120;
/** Reads and replies needed before an hour counts as someone's own */
const MIN_EVENTS = 2;

const clampHour = (h: number) => Math.min(LATEST_HOUR, Math.max(EARLIEST_HOUR, h));

/** Hold back `percent` of the campaign's pending recipients, at random. Returns how many. */
export async function holdOutControlGroup(campaignId: string, percent: number): Promise<number> {
  const pct = Math.min(HOLDOUT_MAX_PERCENT, Math.max(0, Math.round(percent)));
  if (!pct) return 0;
  const pending = await prisma.waCampaignRecipient.count({
    where: { campaignId, status: 'PENDING' },
  });
  const size = Math.floor((pending * pct) / 100);
  if (size <= 0) return 0;
  return prisma.$executeRaw`
    UPDATE "WaCampaignRecipient" SET "status" = 'HELD_OUT'
    WHERE "id" IN (
      SELECT "id" FROM "WaCampaignRecipient"
      WHERE "campaignId" = ${campaignId} AND "status" = 'PENDING'
      ORDER BY random()
      LIMIT ${size}
    )
  `;
}

/**
 * The hours (0–23, reporting time zone) when the audience reads and writes
 * most, best first: from inbound messages and the reads of our own.
 */
async function engagementByHour(
  tz: string,
  sinceDays: number,
  campaignId?: string
): Promise<Array<{ hour: number; n: number }>> {
  const audience = campaignId
    ? Prisma.sql`AND m."contactId" IN (SELECT "contactId" FROM "WaCampaignRecipient" WHERE "campaignId" = ${campaignId})`
    : Prisma.empty;
  const rows = await prisma.$queryRaw<Array<{ hour: number; n: bigint }>>(Prisma.sql`
    SELECT EXTRACT(HOUR FROM e.ts AT TIME ZONE 'UTC' AT TIME ZONE ${tz})::int AS hour, count(*) AS n
    FROM (
      SELECT CASE WHEN m."direction" = 'INBOUND' THEN m."createdAt" ELSE m."readAt" END AS ts
      FROM "WaMessage" m
      WHERE m."createdAt" > now() - make_interval(days => ${sinceDays}::int)
        AND (m."direction" = 'INBOUND' OR m."readAt" IS NOT NULL)
        ${audience}
    ) e
    WHERE e.ts IS NOT NULL
    GROUP BY 1
    ORDER BY 2 DESC
  `);
  return rows.map((r) => ({ hour: r.hour, n: Number(r.n) }));
}

/**
 * Give each pending recipient its send time: the next occurrence, within a day,
 * of their own best hour (else the audience's). Returns how many were timed
 * and the audience's hour (null when there is no history at all: all go now).
 */
export async function assignBestSendTimes(
  campaignId: string
): Promise<{ timed: number; audienceHour: number | null }> {
  const tz = await reportingTz();
  const audience = await engagementByHour(tz, HISTORY_DAYS, campaignId);
  const audienceHour = audience.length ? clampHour(audience[0].hour) : null;
  // Each recipient's own hour where they have enough history; the audience's otherwise
  const fallback = audienceHour === null ? Prisma.sql`NULL::int` : Prisma.sql`${audienceHour}::int`;
  const timed = await prisma.$executeRaw(Prisma.sql`
    WITH hours AS (
      SELECT m."contactId",
             EXTRACT(HOUR FROM (CASE WHEN m."direction" = 'INBOUND' THEN m."createdAt" ELSE m."readAt" END)
                     AT TIME ZONE 'UTC' AT TIME ZONE ${tz})::int AS h,
             count(*) AS n
      FROM "WaMessage" m
      JOIN "WaCampaignRecipient" r ON r."contactId" = m."contactId"
      WHERE r."campaignId" = ${campaignId} AND r."status" = 'PENDING'
        AND m."createdAt" > now() - make_interval(days => ${HISTORY_DAYS}::int)
        AND (m."direction" = 'INBOUND' OR m."readAt" IS NOT NULL)
      GROUP BY 1, 2
    ),
    own AS (
      SELECT DISTINCT ON ("contactId") "contactId", h
      FROM hours WHERE n >= ${MIN_EVENTS}::int
      ORDER BY "contactId", n DESC, h
    ),
    pick AS (
      SELECT r."id",
             -- GREATEST/LEAST skip NULLs, so no history at all stays NULL (send now)
             CASE WHEN COALESCE(o.h, ${fallback}) IS NULL THEN NULL
                  ELSE LEAST(${LATEST_HOUR}::int, GREATEST(${EARLIEST_HOUR}::int, COALESCE(o.h, ${fallback})))
             END AS h
      FROM "WaCampaignRecipient" r
      LEFT JOIN own o ON o."contactId" = r."contactId"
      WHERE r."campaignId" = ${campaignId} AND r."status" = 'PENDING'
    ),
    local_now AS (SELECT (now() AT TIME ZONE ${tz}) AS t)
    UPDATE "WaCampaignRecipient" r
    SET "sendAt" = (
      CASE
        WHEN date_trunc('day', ln.t) + make_interval(hours => p.h::int) > ln.t
          THEN date_trunc('day', ln.t) + make_interval(hours => p.h::int)
        ELSE date_trunc('day', ln.t) + interval '1 day' + make_interval(hours => p.h::int)
      END
    ) AT TIME ZONE ${tz} AT TIME ZONE 'UTC'
    FROM pick p, local_now ln
    WHERE r."id" = p."id" AND p.h IS NOT NULL
  `);
  return { timed, audienceHour };
}

/** The hours the audience reads and writes most, and the week's busiest slots */
export async function getBestSendTimes(days = 90) {
  const tz = await reportingTz();
  const n = Math.min(365, Math.max(7, Math.round(days)));
  const [byHour, slots] = await Promise.all([
    engagementByHour(tz, n),
    prisma.$queryRaw<Array<{ dow: number; hour: number; n: bigint }>>(Prisma.sql`
      SELECT EXTRACT(DOW FROM e.ts AT TIME ZONE 'UTC' AT TIME ZONE ${tz})::int AS dow,
             EXTRACT(HOUR FROM e.ts AT TIME ZONE 'UTC' AT TIME ZONE ${tz})::int AS hour,
             count(*) AS n
      FROM (
        SELECT CASE WHEN "direction" = 'INBOUND' THEN "createdAt" ELSE "readAt" END AS ts
        FROM "WaMessage"
        WHERE "createdAt" > now() - make_interval(days => ${n}::int)
          AND ("direction" = 'INBOUND' OR "readAt" IS NOT NULL)
      ) e
      WHERE e.ts IS NOT NULL
      GROUP BY 1, 2
      ORDER BY 3 DESC
      LIMIT 5
    `),
  ]);
  const hours = Array.from({ length: 24 }, (_, h) => byHour.find((r) => r.hour === h)?.n ?? 0);
  return {
    timeZone: tz,
    days: n,
    /** Reads and replies in each hour of the day, 0–23 */
    hours,
    /** The best hours within the send window (9:00–21:00), best first */
    bestHours: byHour
      .filter((r) => r.hour >= EARLIEST_HOUR && r.hour <= LATEST_HOUR)
      .slice(0, 3)
      .map((r) => r.hour),
    /** The week's busiest weekday-and-hour slots (0 = Sunday) */
    topSlots: slots.map((s) => ({ dow: s.dow, hour: s.hour, count: Number(s.n) })),
  };
}

// ── Lift ──

export interface LiftMetric {
  key: 'replied' | 'formed' | 'converted';
  label: string;
  treatment: { count: number; rate: number };
  control: { count: number; rate: number };
  /** Treatment rate minus control rate, in percentage points */
  upliftPoints: number;
  /** How much higher the treatment rate is, relative to the control (null when the control is 0) */
  liftPercent: number | null;
  /** Two-proportion z score */
  z: number | null;
  /** up / down when |z| ≥ 1.96 with enough people in each group, else unclear */
  verdict: 'up' | 'down' | 'unclear';
}

const METRIC_LABEL: Record<LiftMetric['key'], string> = {
  replied: 'Wrote to you',
  formed: 'Filled a form',
  converted: 'Bought',
};

/** The comparison of one metric between the two groups */
export function compareRates(
  key: LiftMetric['key'],
  t: { count: number; size: number },
  c: { count: number; size: number }
): LiftMetric {
  const rt = t.size ? t.count / t.size : 0;
  const rc = c.size ? c.count / c.size : 0;
  const pooled = t.size + c.size ? (t.count + c.count) / (t.size + c.size) : 0;
  const se = t.size && c.size ? Math.sqrt(pooled * (1 - pooled) * (1 / t.size + 1 / c.size)) : 0;
  const z = se > 0 ? (rt - rc) / se : null;
  const enough = t.size >= 30 && c.size >= 30;
  return {
    key,
    label: METRIC_LABEL[key],
    treatment: { count: t.count, rate: rt },
    control: { count: c.count, rate: rc },
    upliftPoints: Math.round((rt - rc) * 10_000) / 100,
    liftPercent: rc > 0 ? Math.round(((rt - rc) / rc) * 1000) / 10 : null,
    z: z === null ? null : Math.round(z * 100) / 100,
    verdict: z !== null && enough && Math.abs(z) >= 1.96 ? (z > 0 ? 'up' : 'down') : 'unclear',
  };
}

/**
 * A campaign's experiments: its control group and what the campaign changed
 * against it over `days` from the launch, and how many recipients are still
 * waiting for their best hour.
 */
export async function campaignExperiment(campaignId: string, days = 7) {
  const campaign = await prisma.waCampaign.findUnique({
    where: { id: campaignId },
    select: { id: true, startedAt: true, holdoutPercent: true, sendTimeOptimization: true },
  });
  if (!campaign) throw new AppError('Campaign not found', 404, 'WA_CAMPAIGN_NOT_FOUND');
  const window = Math.min(90, Math.max(1, Math.round(days)));
  const [heldOut, waiting, nextSend] = await Promise.all([
    prisma.waCampaignRecipient.count({ where: { campaignId, status: 'HELD_OUT' } }),
    prisma.waCampaignRecipient.count({
      where: { campaignId, status: 'PENDING', sendAt: { gt: new Date() } },
    }),
    prisma.waCampaignRecipient.findFirst({
      where: { campaignId, status: 'PENDING', sendAt: { gt: new Date() } },
      orderBy: { sendAt: 'asc' },
      select: { sendAt: true },
    }),
  ]);
  const base = {
    holdoutPercent: campaign.holdoutPercent,
    sendTimeOptimization: campaign.sendTimeOptimization,
    heldOut,
    waitingForBestHour: waiting,
    nextSendAt: nextSend?.sendAt ?? null,
  };
  if (!campaign.startedAt || heldOut === 0) return { ...base, lift: null };

  const from = campaign.startedAt;
  const to = new Date(from.getTime() + window * 86_400_000);
  const rows = await prisma.$queryRaw<
    Array<{
      grp: string;
      size: bigint;
      replied: bigint;
      formed: bigint;
      converted: bigint;
    }>
  >(Prisma.sql`
    SELECT CASE WHEN r."status" = 'HELD_OUT' THEN 'control' ELSE 'treatment' END AS grp,
      count(*) AS size,
      count(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM "WaMessage" m
        WHERE m."contactId" = r."contactId" AND m."direction" = 'INBOUND'
          AND m."createdAt" >= ${from} AND m."createdAt" < ${to}
      )) AS replied,
      count(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM "WaFlowResponse" f
        WHERE f."contactId" = r."contactId" AND f."submittedAt" >= ${from} AND f."submittedAt" < ${to}
      )) AS formed,
      count(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM "WaConversion" v
        WHERE v."contactId" = r."contactId"
          AND COALESCE(v."occurredAt", v."createdAt") >= ${from}
          AND COALESCE(v."occurredAt", v."createdAt") < ${to}
      ) OR EXISTS (
        SELECT 1 FROM "WaMessage" o
        WHERE o."contactId" = r."contactId" AND o."direction" = 'INBOUND' AND o."type" = 'ORDER'
          AND o."createdAt" >= ${from} AND o."createdAt" < ${to}
      )) AS converted
    FROM "WaCampaignRecipient" r
    WHERE r."campaignId" = ${campaignId}
      AND r."status" IN ('SENT', 'DELIVERED', 'READ', 'HELD_OUT')
    GROUP BY 1
  `);
  // What each group's purchases were worth, in the same window
  const values = await prisma.$queryRaw<Array<{ grp: string; value: bigint | null }>>(Prisma.sql`
    SELECT CASE WHEN r."status" = 'HELD_OUT' THEN 'control' ELSE 'treatment' END AS grp,
           COALESCE(sum(v."valuePaise"), 0) AS value
    FROM "WaCampaignRecipient" r
    JOIN "WaConversion" v ON v."contactId" = r."contactId"
    WHERE r."campaignId" = ${campaignId}
      AND r."status" IN ('SENT', 'DELIVERED', 'READ', 'HELD_OUT')
      AND COALESCE(v."occurredAt", v."createdAt") >= ${from}
      AND COALESCE(v."occurredAt", v."createdAt") < ${to}
    GROUP BY 1
  `);
  const pickGroup = (name: string) => {
    const r = rows.find((x) => x.grp === name);
    return {
      size: Number(r?.size ?? 0),
      replied: Number(r?.replied ?? 0),
      formed: Number(r?.formed ?? 0),
      converted: Number(r?.converted ?? 0),
      valuePaise: Number(values.find((x) => x.grp === name)?.value ?? 0),
    };
  };
  const t = pickGroup('treatment');
  const c = pickGroup('control');
  const metric = (key: LiftMetric['key']) =>
    compareRates(key, { count: t[key], size: t.size }, { count: c[key], size: c.size });
  return {
    ...base,
    lift: {
      from,
      to,
      days: window,
      /** Still counting: the window has not closed yet */
      open: to.getTime() > Date.now(),
      treatment: { size: t.size, valuePaise: t.valuePaise },
      control: { size: c.size, valuePaise: c.valuePaise },
      metrics: [metric('replied'), metric('formed'), metric('converted')],
    },
  };
}
