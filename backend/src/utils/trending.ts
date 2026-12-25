import redis from '../config/redis';
import prisma from '../config/prisma';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Job views are tallied an hour at a time, each hour dropped a day later.
 *
 * It was one tally whose 24-hour expiry every view re-armed, so it never
 * expired: "last 24 hours" was every view since the tally began, and the same
 * old jobs trended for good.
 */
const hourKey = (at: number) => `trending:jobs:${Math.floor(at / HOUR_MS)}`;
const HOUR_KEPT_S = 25 * 60 * 60;
/** The last 24 hours added up, kept while the lists that ask for it are cached */
const LAST_DAY_KEY = 'trending:jobs:last-24h';

/**
 * Track a job view in this hour's tally.
 */
export async function trackJobView(jobId: string, now = Date.now()): Promise<void> {
  const key = hourKey(now);
  await redis.zincrby(key, 1, jobId);
  await redis.expire(key, HOUR_KEPT_S);
}

/**
 * Get trending jobs (most viewed in last 24h).
 * Returns array of { jobId, score } sorted by score desc.
 */
export async function getTrendingJobs(
  limit = 10,
  now = Date.now()
): Promise<Array<{ jobId: string; score: number }>> {
  const hours = Array.from({ length: 24 }, (_, i) => hourKey(now - i * HOUR_MS));
  await redis.zunionstore(LAST_DAY_KEY, hours.length, ...hours);
  await redis.expire(LAST_DAY_KEY, 60);
  const results = await redis.zrevrange(LAST_DAY_KEY, 0, limit - 1, 'WITHSCORES');
  const items: Array<{ jobId: string; score: number }> = [];
  for (let i = 0; i < results.length; i += 2) {
    items.push({ jobId: results[i], score: parseFloat(results[i + 1]) });
  }
  return items;
}

/**
 * Trending job searches: the terms the most people searched in the last 24
 * hours. `score` is the number of different people (signed-in users or guest
 * sessions) who searched the term.
 *
 * Read from SearchHistory, which records only searches people make (the search
 * bar and the homepage search), not page renders or crawlers. It keeps one row
 * per person per search and bumps `lastSeenAt` when they run it again, so a
 * row seen in the window means that person searched the term in it.
 *
 * This used to be a Redis tally bumped by every job search the site ran,
 * including each SEO landing-page render, and every bump re-armed its 24-hour
 * expiry, so it never expired: "last 24h" was really "since the tally began".
 */
export async function getTrendingSearches(
  limit = 10,
  now = new Date()
): Promise<Array<{ query: string; score: number }>> {
  const since = new Date(now.getTime() - DAY_MS);
  const rows = await prisma.$queryRaw<Array<{ query: string; people: bigint }>>`
    SELECT lower(trim(query)) AS query,
           count(DISTINCT coalesce("userId", "sessionId")) AS people
    FROM "SearchHistory"
    WHERE "searchType" = 'JOB'
      AND query IS NOT NULL
      AND length(trim(query)) >= 2
      AND "lastSeenAt" >= ${since}
    GROUP BY lower(trim(query))
    ORDER BY people DESC, query ASC
    LIMIT ${limit}
  `;
  return rows.map((r) => ({ query: r.query, score: Number(r.people) }));
}
