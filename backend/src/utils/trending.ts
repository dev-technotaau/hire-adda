import redis from '../config/redis';
import prisma from '../config/prisma';

const TRENDING_JOBS_KEY = 'trending:jobs:daily';
const TRENDING_TTL = 86400; // 24 hours
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Track a job view in the trending sorted set.
 */
export async function trackJobView(jobId: string): Promise<void> {
  await redis.zincrby(TRENDING_JOBS_KEY, 1, jobId);
  await redis.expire(TRENDING_JOBS_KEY, TRENDING_TTL);
}

/**
 * Get trending jobs (most viewed in last 24h).
 * Returns array of { jobId, score } sorted by score desc.
 */
export async function getTrendingJobs(
  limit = 10
): Promise<Array<{ jobId: string; score: number }>> {
  const results = await redis.zrevrange(TRENDING_JOBS_KEY, 0, limit - 1, 'WITHSCORES');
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
