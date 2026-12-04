import { Prisma } from '@prisma/client';
import logger from '../config/logger';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import type { Who } from './guard';
import { addDays, dateColumn, indiaDay } from './india-time';
import { remember } from './memo';
import type { Tx } from './store';
import { visibleWhere } from './visible';

/**
 * The posts' counts (docs/community-feed/PLAN.md 7.6).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Each count is in two places: the post's total, and its count for the day
 * (in India). They always change together, with atomic SQL, so two at once
 * can't lose one. It's raw SQL so a post's "last changed" time stays as it
 * was: a view isn't a change.
 *
 * Views collect in Redis and are saved every minute. Unique visitors are
 * estimated there too, with a compact counter (HyperLogLog) for each post
 * and day that's deleted after two days. Everything else goes straight to
 * the database. Bots and staff never count.
 */

/** Each count: its column on the post, and on its day */
const COLUMNS = {
  views: 'viewCount',
  visitors: 'visitorCount',
  useful: 'usefulCount',
  notUseful: 'notUsefulCount',
  shares: 'shareCount',
  shareOpens: 'shareOpenCount',
  contacts: 'contactCount',
  calls: 'callCount',
  whatsapps: 'whatsappCount',
  emails: 'emailCount',
  applies: 'applyCount',
  links: 'linkCount',
  votes: 'pollVoterCount',
  reports: 'reportCount',
} as const;

export type CountKey = keyof typeof COLUMNS;
export type Counts = Partial<Record<CountKey, number>>;

const KEYS = Object.keys(COLUMNS) as CountKey[];

/**
 * Add to some posts' totals and their counts for a day, in the caller's
 * transaction. Less than nothing takes away, but never below zero. A post
 * that's gone is left out.
 */
export async function addCounts(
  tx: Tx,
  day: string,
  posts: Array<{ id: string; counts: Counts }>
): Promise<void> {
  const keys = KEYS.filter((key) => posts.some((p) => p.counts[key]));
  if (keys.length === 0) return;
  const name = (column: string) => Prisma.raw(`"${column}"`);
  const rows = Prisma.join(
    posts.map(
      (p) =>
        Prisma.sql`(${p.id}::text, ${Prisma.join(
          keys.map((key) => Prisma.sql`${p.counts[key] ?? 0}::int`)
        )})`
    )
  );
  const added = Prisma.sql`(VALUES ${rows}) AS v("id", ${Prisma.join(keys.map(name))})`;

  // The post first, then its day, always in this order: two at once wait, and never block each other
  await tx.$executeRaw`
    UPDATE "CommunityPost" AS p
    SET ${Prisma.join(
      keys.map((key) => {
        const total = name(COLUMNS[key]);
        return Prisma.sql`${total} = GREATEST(0, p.${total} + v.${name(key)})`;
      })
    )}
    FROM ${added}
    WHERE p."id" = v."id"`;
  await tx.$executeRaw`
    INSERT INTO "CommunityPostDaily" AS d ("postId", "day", ${Prisma.join(keys.map(name))})
    SELECT p."id", ${dateColumn(day)}::date, ${Prisma.join(
      keys.map((key) => Prisma.sql`v.${name(key)}`)
    )}
    FROM ${added} JOIN "CommunityPost" p ON p."id" = v."id"
    ON CONFLICT ("postId", "day") DO UPDATE SET ${Prisma.join(
      keys.map(
        (key) => Prisma.sql`${name(key)} = GREATEST(0, d.${name(key)} + EXCLUDED.${name(key)})`
      )
    )}`;
}

/** Add to one post's counts for today. */
export const countNow = (
  tx: Tx,
  postId: string,
  counts: Counts,
  now: Date = new Date()
): Promise<void> => addCounts(tx, indiaDay(now), [{ id: postId, counts }]);

// ── Views and clicks ──────────────────────────────────────────────────

export const EVENT_TYPES = ['view', 'call', 'whatsapp', 'email', 'apply', 'link'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

const CLICK: Record<Exclude<EventType, 'view'>, CountKey> = {
  call: 'calls',
  whatsapp: 'whatsapps',
  email: 'emails',
  apply: 'applies',
  link: 'links',
};

const viewsKey = (day: string) => `community:views:${day}`;
const visitorsKey = (day: string, postId: string) => `community:visitors:${day}:${postId}`;
const VIEWS_SECONDS = 3 * 24 * 3600;
const VISITORS_SECONDS = 2 * 24 * 3600;

/** The most one browser, and one address, can add in an hour. More than any person does. */
const PER_HOUR = {
  views: { browser: 600, address: 12_000 },
  clicks: { browser: 120, address: 3_000 },
  shares: { browser: 60, address: 1_500 },
  opens: { browser: 120, address: 3_000 },
} as const;

/**
 * Take some of an hour's allowance, and say whether it was there. If Redis
 * can't say, it was: the counts are only a guide (PLAN.md 8).
 */
export async function spend(kind: keyof typeof PER_HOUR, who: Who, n: number): Promise<boolean> {
  if (redis.status !== 'ready') return true;
  const limits = PER_HOUR[kind];
  const counters: Array<[key: string, most: number]> = [
    [`community:spent:${kind}:b:${who.browser}`, limits.browser],
    ...(who.ipKey
      ? [[`community:spent:${kind}:a:${who.ipKey}`, limits.address] as [string, number]]
      : []),
  ];
  try {
    const run = redis.multi();
    for (const [key] of counters) {
      run.incrby(key, n);
      // Only from its first use, so the hour isn't started again each time
      run.expire(key, 3600, 'NX');
    }
    const results = (await run.exec()) ?? [];
    return counters.every(([, most], i) => Number(results[i * 2]?.[1] ?? 0) <= most);
  } catch (err) {
    logger.warn('Community feed: an hourly limit was not checked', {
      kind,
      err: err instanceof Error ? err.message : err,
    });
    return true;
  }
}

/** Every post visitors can see now: only these are counted. */
async function liveIds(): Promise<ReadonlySet<string>> {
  return remember('live-ids', 60, async () => {
    const rows = await prisma.communityPost.findMany({
      where: visibleWhere,
      select: { id: true },
      take: 50_000,
    });
    return new Set(rows.map((r) => r.id));
  });
}

/**
 * Count views and clicks from a page. Each kind counts once for each post in
 * a request, and only for live posts. It never fails: what can't be counted
 * just isn't.
 */
export async function recordEvents(
  events: Array<{ id: string; type: EventType }>,
  who: Who,
  now: Date = new Date()
): Promise<void> {
  if (!who.person || who.staff || redis.status !== 'ready') return;
  try {
    const live = await liveIds();
    const views = new Set<string>();
    const clicks = new Map<string, Counts>();
    for (const { id, type } of events) {
      if (!live.has(id)) continue;
      if (type === 'view') views.add(id);
      else clicks.set(id, { ...clicks.get(id), [CLICK[type]]: 1 });
    }
    const day = indiaDay(now);

    if (views.size > 0 && (await spend('views', who, views.size))) {
      const run = redis.multi();
      for (const id of views) {
        run.hincrby(viewsKey(day), id, 1);
        run.pfadd(visitorsKey(day, id), who.browser);
        run.expire(visitorsKey(day, id), VISITORS_SECONDS);
      }
      run.expire(viewsKey(day), VIEWS_SECONDS);
      await run.exec();
    }
    if (clicks.size > 0 && (await spend('clicks', who, clicks.size))) {
      // One at a time: each is its own small change
      for (const [id, counts] of clicks) {
        await prisma.$transaction((tx) => addCounts(tx, day, [{ id, counts }]));
      }
    }
  } catch (err) {
    logger.warn('Community feed: some views or clicks were not counted', {
      err: err instanceof Error ? err.message : err,
    });
  }
}

const PER_SAVE = 200;

/**
 * Save the views collected since the last minute (the scheduler). They're
 * taken from Redis in one step, so views that arrive meanwhile wait for the
 * next run. If saving fails, they go back.
 */
export async function saveCounts(now: Date = new Date()): Promise<{ views: number }> {
  if (redis.status !== 'ready') return { views: 0 };
  const today = indiaDay(now);
  let views = 0;
  // Yesterday's last minute is saved just after midnight
  for (const day of [addDays(today, -1), today]) {
    const taken = await redis.multi().hgetall(viewsKey(day)).del(viewsKey(day)).exec();
    const counts = (taken?.[0]?.[1] ?? {}) as Record<string, string>;
    const posts = Object.entries(counts)
      .map(([id, n]) => ({ id, views: Number(n) }))
      .filter((p) => p.views > 0)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    for (let at = 0; at < posts.length; at += PER_SAVE) {
      const some = posts.slice(at, at + PER_SAVE);
      try {
        await saveViews(day, some);
        views += some.reduce((sum, p) => sum + p.views, 0);
      } catch (err) {
        logger.warn('Community feed: views were not saved; they’re kept for the next run', {
          err: err instanceof Error ? err.message : err,
        });
        const back = redis.multi();
        for (const p of some) back.hincrby(viewsKey(day), p.id, p.views);
        back.expire(viewsKey(day), VIEWS_SECONDS);
        await back.exec().catch(() => undefined);
      }
    }
  }
  return { views };
}

/** Some posts' views, and what they bring their day's visitors up to. */
async function saveViews(day: string, posts: Array<{ id: string; views: number }>): Promise<void> {
  const run = redis.multi();
  posts.forEach((p) => run.pfcount(visitorsKey(day, p.id)));
  const estimates = (await run.exec()) ?? [];
  await prisma.$transaction(async (tx) => {
    const saved = await tx.communityPostDaily.findMany({
      where: { postId: { in: posts.map((p) => p.id) }, day: dateColumn(day) },
      select: { postId: true, visitors: true },
    });
    const before = new Map(saved.map((d) => [d.postId, d.visitors]));
    await addCounts(
      tx,
      day,
      posts.map((p, i) => {
        // An estimate can come out a little lower than the last one
        const visitors = Number(estimates[i]?.[1] ?? 0) - (before.get(p.id) ?? 0);
        return { id: p.id, counts: { views: p.views, visitors: Math.max(0, visitors) } };
      })
    );
  });
}
